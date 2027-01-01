// Package api implements the JSON HTTP API under /api.
package api

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"my-expense-report/backend/internal/plaid"
	"my-expense-report/backend/internal/store"
)

const maxBody = 100 << 20

type API struct {
	s *store.Store
	p *plaid.Service
}

// Handler returns a mux with all /api routes registered.
func Handler(s *store.Store, p *plaid.Service) http.Handler {
	a := &API{s, p}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/transactions", a.listTransactions)
	mux.HandleFunc("POST /api/transactions", a.addTransaction)
	mux.HandleFunc("POST /api/transactions/bulk", a.bulkAddTransactions)
	mux.HandleFunc("POST /api/transactions/bulk-delete", a.bulkDelete)
	mux.HandleFunc("POST /api/transactions/bulk-update-category", a.bulkUpdateCategory)
	mux.HandleFunc("POST /api/transactions/bulk-update-amount", a.bulkUpdateAmount)
	mux.HandleFunc("POST /api/transactions/bulk-shift-date", a.bulkShiftDate)
	mux.HandleFunc("PUT /api/transactions/{id}", a.updateTransaction)
	mux.HandleFunc("DELETE /api/transactions/{id}", a.deleteTransaction)

	mux.HandleFunc("GET /api/category-rules", a.listRules)
	mux.HandleFunc("POST /api/category-rules", a.addRule)
	mux.HandleFunc("POST /api/category-rules/bulk", a.bulkAddRules)
	mux.HandleFunc("POST /api/category-rules/{id}/move", a.moveRule)
	mux.HandleFunc("PUT /api/category-rules/{id}", a.updateRule)
	mux.HandleFunc("DELETE /api/category-rules/{id}", a.deleteRule)

	mux.HandleFunc("GET /api/settings", a.getSettings)
	mux.HandleFunc("PUT /api/settings", a.putSettings)

	a.registerPlaid(mux)

	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, "not found")
	})
	return epochGuard(a.s, mux)
}

// epochGuard tags every response with X-Epoch. IDs are assigned at server startup, so a client
// that sends a stale X-Epoch on a mutating request gets 409 and must refetch.
func epochGuard(s *store.Store, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Epoch", s.Epoch())
		if r.Method != http.MethodGet {
			if e := r.Header.Get("X-Epoch"); e != "" && e != s.Epoch() {
				writeError(w, http.StatusConflict, "stale ids: server restarted, refetch")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("write response: %v", err)
	}
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
		return false
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest, "invalid JSON: trailing data")
		return false
	}
	return true
}

func pathID(w http.ResponseWriter, r *http.Request) (int, bool) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id < 1 {
		writeError(w, http.StatusBadRequest, "invalid id")
		return 0, false
	}
	return id, true
}

func storeError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, store.ErrNotFound):
		writeError(w, http.StatusNotFound, "not found")
	case errors.Is(err, store.ErrDuplicate):
		writeError(w, http.StatusConflict, "duplicate rule text")
	default:
		log.Printf("store error: %v", err)
		writeError(w, http.StatusInternalServerError, "internal error")
	}
}

// ---- Transactions ----

func validateTransaction(t *store.Transaction) string {
	if _, err := time.Parse("2006-01-02", t.Date); err != nil {
		return "date must be YYYY-MM-DD"
	}
	t.Name = strings.TrimSpace(t.Name)
	if t.Name == "" {
		return "name is required"
	}
	switch t.Source {
	case "":
		t.Source = store.SourceCSV
	case store.SourceCSV, store.SourceManual:
	default:
		return "source must be csv or manual"
	}
	if t.ImportDate == "" {
		t.ImportDate = time.Now().UTC().Format(time.RFC3339)
	} else if _, err := time.Parse(time.RFC3339, t.ImportDate); err != nil {
		return "importDate must be RFC3339"
	}
	if t.ManualSubcat != nil {
		t.ManualSubcat.CatName = strings.TrimSpace(t.ManualSubcat.CatName)
		t.ManualSubcat.SubcatName = strings.TrimSpace(t.ManualSubcat.SubcatName)
		if t.ManualSubcat.CatName == "" {
			return "manualSubcategory.catName is required"
		}
	}
	return ""
}

func (a *API) listTransactions(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, a.s.Transactions())
}

func (a *API) addTransaction(w http.ResponseWriter, r *http.Request) {
	var t store.Transaction
	if !decode(w, r, &t) {
		return
	}
	if msg := validateTransaction(&t); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	out, err := a.s.AddTransactions([]store.Transaction{t})
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out[0])
}

func (a *API) bulkAddTransactions(w http.ResponseWriter, r *http.Request) {
	var in []store.Transaction
	if !decode(w, r, &in) {
		return
	}
	for i := range in {
		if msg := validateTransaction(&in[i]); msg != "" {
			writeError(w, http.StatusBadRequest, "item "+strconv.Itoa(i)+": "+msg)
			return
		}
	}
	out, err := a.s.AddTransactions(in)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) updateTransaction(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var t store.Transaction
	if !decode(w, r, &t) {
		return
	}
	if msg := validateTransaction(&t); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	out, err := a.s.UpdateTransaction(id, t)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) deleteTransaction(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	if err := a.s.DeleteTransaction(id); err != nil {
		storeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type bulkDeleteReq struct {
	IDs []int `json:"ids"`
}

func (a *API) bulkDelete(w http.ResponseWriter, r *http.Request) {
	var req bulkDeleteReq
	if !decode(w, r, &req) {
		return
	}
	n, err := a.s.DeleteTransactions(req.IDs)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"affected": n})
}

type bulkCategoryReq struct {
	IDs          []int              `json:"ids"`
	ManualSubcat *store.Subcategory `json:"manualSubcategory"` // null clears
}

func (a *API) bulkUpdateCategory(w http.ResponseWriter, r *http.Request) {
	var req bulkCategoryReq
	if !decode(w, r, &req) {
		return
	}
	if req.ManualSubcat != nil {
		req.ManualSubcat.CatName = strings.TrimSpace(req.ManualSubcat.CatName)
		req.ManualSubcat.SubcatName = strings.TrimSpace(req.ManualSubcat.SubcatName)
		if req.ManualSubcat.CatName == "" {
			writeError(w, http.StatusBadRequest, "manualSubcategory.catName is required")
			return
		}
	}
	n, err := a.s.SetManualCategory(req.IDs, req.ManualSubcat)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"affected": n})
}

type bulkAmountReq struct {
	IDs    []int  `json:"ids"`
	Amount *int64 `json:"amount"` // cents; mutually exclusive with negate
	Negate bool   `json:"negate"`
}

func (a *API) bulkUpdateAmount(w http.ResponseWriter, r *http.Request) {
	var req bulkAmountReq
	if !decode(w, r, &req) {
		return
	}
	if req.Negate == (req.Amount != nil) {
		writeError(w, http.StatusBadRequest, "provide exactly one of amount or negate")
		return
	}
	var amt int64
	if req.Amount != nil {
		amt = *req.Amount
	}
	n, err := a.s.EditAmounts(req.IDs, amt, req.Negate)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"affected": n})
}

func (a *API) bulkShiftDate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		IDs  []int `json:"ids"`
		Days int   `json:"days"`
	}
	if !decode(w, r, &req) {
		return
	}
	if req.Days == 0 || req.Days < -366 || req.Days > 366 {
		writeError(w, http.StatusBadRequest, "days must be nonzero and within 366")
		return
	}
	n, err := a.s.ShiftDates(req.IDs, req.Days)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"affected": n})
}

// ---- Rules ----

func validateRule(r *store.Rule) string {
	r.CatName = strings.TrimSpace(r.CatName)
	r.SubcatName = strings.TrimSpace(r.SubcatName)
	r.Text = strings.TrimSpace(r.Text)
	if r.CatName == "" {
		return "catName is required"
	}
	if r.Text == "" {
		return "text is required"
	}
	return ""
}

func (a *API) listRules(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, a.s.Rules())
}

func (a *API) addRule(w http.ResponseWriter, r *http.Request) {
	var rule store.Rule
	if !decode(w, r, &rule) {
		return
	}
	if msg := validateRule(&rule); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	out, err := a.s.AddRule(rule)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) updateRule(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var rule store.Rule
	if !decode(w, r, &rule) {
		return
	}
	if msg := validateRule(&rule); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	out, err := a.s.UpdateRule(id, rule)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) deleteRule(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	if err := a.s.DeleteRule(id); err != nil {
		storeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---- Settings ----

func (a *API) getSettings(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(a.s.Settings())
}

func (a *API) putSettings(w http.ResponseWriter, r *http.Request) {
	var raw json.RawMessage
	if !decode(w, r, &raw) {
		return
	}
	var obj map[string]any
	if err := json.Unmarshal(raw, &obj); err != nil || obj == nil {
		writeError(w, http.StatusBadRequest, "settings must be a JSON object")
		return
	}
	if err := a.s.SetSettings(raw); err != nil {
		storeError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(raw)
}

func (a *API) moveRule(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var req struct {
		To string `json:"to"`
	}
	if !decode(w, r, &req) {
		return
	}
	if req.To != "top" && req.To != "bottom" {
		writeError(w, http.StatusBadRequest, `to must be "top" or "bottom"`)
		return
	}
	if err := a.s.MoveRule(id, req.To); err != nil {
		storeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type bulkRulesReq struct {
	Replace bool         `json:"replace"`
	Rules   []store.Rule `json:"rules"`
}

// bulkAddRules adds rules, skipping duplicate texts. With replace, existing rules are removed first.
func (a *API) bulkAddRules(w http.ResponseWriter, r *http.Request) {
	var req bulkRulesReq
	if !decode(w, r, &req) {
		return
	}
	for i := range req.Rules {
		if msg := validateRule(&req.Rules[i]); msg != "" {
			writeError(w, http.StatusBadRequest, "item "+strconv.Itoa(i)+": "+msg)
			return
		}
	}
	out, err := a.s.AddRules(req.Rules, req.Replace)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}
