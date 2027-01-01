package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"my-expense-report/backend/internal/plaid"
	"my-expense-report/backend/internal/store"
)

// plaidItemView is an item without its access token.
type plaidItemView struct {
	ItemID          string `json:"itemId"`
	InstitutionName string `json:"institutionName"`
	TotalPulled     int    `json:"totalPulled"`
	LastPulledAt    string `json:"lastPulledAt"`
	LastError       string `json:"lastError"`
	LastErrorAt     string `json:"lastErrorAt"`
}

func viewOf(it store.PlaidItem) plaidItemView {
	return plaidItemView{it.ItemID, it.InstitutionName, it.TotalPulled, it.LastPulledAt, it.LastError, it.LastErrorAt}
}

func (a *API) registerPlaid(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/plaid", a.plaidStatus)
	mux.HandleFunc("PUT /api/plaid/secret", a.plaidSetSecret)
	mux.HandleFunc("POST /api/plaid/link-token", a.plaidLinkToken)
	mux.HandleFunc("POST /api/plaid/items", a.plaidAddItem)
	mux.HandleFunc("POST /api/plaid/items/import", a.plaidImportItem)
	mux.HandleFunc("GET /api/plaid/items/{itemId}/export", a.plaidExportItem)
	mux.HandleFunc("DELETE /api/plaid/items/{itemId}", a.plaidDeleteItem)
}

func (a *API) plaidStatus(w http.ResponseWriter, r *http.Request) {
	items := []plaidItemView{}
	for _, it := range a.s.PlaidItems() {
		items = append(items, viewOf(it))
	}
	writeJSON(w, http.StatusOK, map[string]any{"hasSecret": a.s.PlaidSecret() != "", "items": items})
}

func (a *API) plaidSetSecret(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Secret string `json:"secret"`
	}
	if !decode(w, r, &req) {
		return
	}
	req.Secret = strings.TrimSpace(req.Secret)
	if req.Secret == "" {
		writeError(w, http.StatusBadRequest, "secret is required")
		return
	}
	if err := a.s.SetPlaidSecret(req.Secret); err != nil {
		storeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func plaidError(w http.ResponseWriter, err error) {
	var pe *plaid.Error
	switch {
	case errors.Is(err, plaid.ErrNotConfigured):
		writeError(w, http.StatusBadRequest, err.Error())
	case errors.As(err, &pe):
		writeError(w, http.StatusBadGateway, err.Error())
	default:
		storeError(w, err)
	}
}

func (a *API) plaidLinkToken(w http.ResponseWriter, r *http.Request) {
	c, err := a.p.Client()
	if err != nil {
		plaidError(w, err)
		return
	}
	tok, err := c.LinkTokenCreate(r.Context())
	if err != nil {
		plaidError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"linkToken": tok})
}

type plaidAddResp struct {
	Item      plaidItemView `json:"item"`
	Added     int           `json:"added"`
	SyncError string        `json:"syncError,omitempty"`
}

// saveAndSync stores the item, then runs the first sync. A sync failure is reported, not fatal.
func (a *API) saveAndSync(w http.ResponseWriter, it store.PlaidItem) {
	if err := a.s.UpsertPlaidItem(it); err != nil {
		storeError(w, err)
		return
	}
	resp := plaidAddResp{}
	// detached from the request so a closed tab doesn't abort the first sync
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	n, err := a.p.SyncItem(ctx, it.ItemID)
	resp.Added = n
	if err != nil {
		resp.SyncError = err.Error()
	}
	cur, _ := a.s.PlaidItem(it.ItemID)
	resp.Item = viewOf(cur)
	writeJSON(w, http.StatusCreated, resp)
}

func (a *API) plaidAddItem(w http.ResponseWriter, r *http.Request) {
	var req struct {
		PublicToken     string `json:"publicToken"`
		InstitutionName string `json:"institutionName"`
	}
	if !decode(w, r, &req) {
		return
	}
	if req.PublicToken == "" {
		writeError(w, http.StatusBadRequest, "publicToken is required")
		return
	}
	c, err := a.p.Client()
	if err != nil {
		plaidError(w, err)
		return
	}
	access, itemID, err := c.ExchangePublicToken(r.Context(), req.PublicToken)
	if err != nil {
		plaidError(w, err)
		return
	}
	name := strings.TrimSpace(req.InstitutionName)
	if name == "" {
		name = "Unknown institution"
	}
	a.saveAndSync(w, store.PlaidItem{ItemID: itemID, AccessToken: access, InstitutionName: name})
}

// plaidExport is the export/import file format.
type plaidExport struct {
	ItemID          string `json:"itemId"`
	AccessToken     string `json:"accessToken"`
	InstitutionName string `json:"institutionName"`
}

func (a *API) plaidImportItem(w http.ResponseWriter, r *http.Request) {
	var req plaidExport
	if !decode(w, r, &req) {
		return
	}
	if req.ItemID == "" || req.AccessToken == "" {
		writeError(w, http.StatusBadRequest, "itemId and accessToken are required")
		return
	}
	name := strings.TrimSpace(req.InstitutionName)
	if name == "" {
		name = "Unknown institution"
	}
	a.saveAndSync(w, store.PlaidItem{ItemID: req.ItemID, AccessToken: req.AccessToken, InstitutionName: name})
}

func (a *API) plaidExportItem(w http.ResponseWriter, r *http.Request) {
	it, ok := a.s.PlaidItem(r.PathValue("itemId"))
	if !ok {
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	b, _ := json.MarshalIndent(plaidExport{it.ItemID, it.AccessToken, it.InstitutionName}, "", " ")
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Disposition", `attachment; filename="plaid-item.json"`)
	_, _ = w.Write(b)
}

func (a *API) plaidDeleteItem(w http.ResponseWriter, r *http.Request) {
	if err := a.s.DeletePlaidItem(r.PathValue("itemId")); err != nil {
		storeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
