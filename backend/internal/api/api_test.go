package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"my-expense-report/backend/internal/plaid"
	"my-expense-report/backend/internal/store"
)

func do(t *testing.T, h http.Handler, method, url, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, url, strings.NewReader(body))
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	return w
}

func TestFlow(t *testing.T) {
	dir := t.TempDir()
	s, err := store.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	h := Handler(s, plaid.NewService(s))

	// rules: normalization + duplicate
	w := do(t, h, "POST", "/api/category-rules", `{"catName":"Food","subcatName":"Groceries","text":"Kroger"}`)
	if w.Code != 201 {
		t.Fatalf("add rule: %d %s", w.Code, w.Body)
	}
	w = do(t, h, "POST", "/api/category-rules", `{"catName":"food","subcatName":"groceries","text":"aldi"}`)
	var r store.Rule
	json.Unmarshal(w.Body.Bytes(), &r)
	if r.CatName != "Food" || r.SubcatName != "Groceries" || r.ID != 2 {
		t.Fatalf("normalize: %+v", r)
	}
	if w = do(t, h, "POST", "/api/category-rules", `{"catName":"x","text":"KROGER"}`); w.Code != 409 {
		t.Fatalf("dup: %d", w.Code)
	}

	// transactions
	w = do(t, h, "POST", "/api/transactions/bulk", `[{"date":"2024-02-03","name":"KROGER #1","amount":-1234},{"date":"2024-02-04","name":"x","amount":500,"manualSubcategory":{"catName":"FOOD","subcatName":"groceries"}}]`)
	if w.Code != 201 {
		t.Fatalf("bulk: %d %s", w.Code, w.Body)
	}
	var out []store.Transaction
	json.Unmarshal(w.Body.Bytes(), &out)
	if len(out) != 2 || out[1].ID != 2 || out[1].ManualSubcat.CatName != "Food" || out[0].ImportDate == "" {
		t.Fatalf("bulk result: %+v", out)
	}
	if w = do(t, h, "POST", "/api/transactions", `{"date":"bad","name":"x","amount":1}`); w.Code != 400 {
		t.Fatalf("bad date: %d", w.Code)
	}
	if w = do(t, h, "POST", "/api/transactions", `{"date":"2024-01-01","name":"x","amount":1,"bogus":1}`); w.Code != 400 {
		t.Fatalf("unknown field: %d", w.Code)
	}
	if w = do(t, h, "DELETE", "/api/transactions/1", ""); w.Code != 204 {
		t.Fatalf("delete: %d", w.Code)
	}
	if w = do(t, h, "DELETE", "/api/transactions/1", ""); w.Code != 404 {
		t.Fatalf("delete again: %d", w.Code)
	}

	// settings
	if w = do(t, h, "GET", "/api/settings", ""); strings.TrimSpace(w.Body.String()) != "{}" {
		t.Fatalf("settings default: %s", w.Body)
	}
	if w = do(t, h, "PUT", "/api/settings", `{"recentMonthCount":12}`); w.Code != 200 {
		t.Fatalf("put settings: %d", w.Code)
	}

	// persistence across reopen; ids reassigned by position, new epoch
	s2, err := store.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(s2.Transactions()) != 1 || len(s2.Rules()) != 2 || string(s2.Settings()) != `{"recentMonthCount":12}` {
		t.Fatal("reload mismatch")
	}
	added, _ := s2.AddTransactions([]store.Transaction{{Date: "2024-01-01", Name: "n"}})
	if added[0].ID != 2 {
		t.Fatalf("ids should be reassigned by position: %d", added[0].ID)
	}
	if s2.Epoch() == s.Epoch() {
		t.Fatal("epoch should change on reopen")
	}
	if w = do(t, Handler(s2, plaid.NewService(s2)), "POST", "/api/transactions/bulk-delete", `{"ids":[1]}`); w.Code != 200 {
		t.Fatalf("no-epoch mutation: %d", w.Code)
	}
	req := httptest.NewRequest("POST", "/api/transactions/bulk-delete", strings.NewReader(`{"ids":[1]}`))
	req.Header.Set("X-Epoch", s.Epoch())
	rec := httptest.NewRecorder()
	Handler(s2, plaid.NewService(s2)).ServeHTTP(rec, req)
	if rec.Code != 409 {
		t.Fatalf("stale epoch: %d", rec.Code)
	}
}

func TestLegacyWrapperLoad(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "transactions.json"), []byte(`{"nextId":9,"items":[{"id":5,"date":"2024-01-01","name":"x","amount":1}]}`), 0o644)
	s, err := store.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if ts := s.Transactions(); len(ts) != 1 || ts[0].ID != 1 {
		t.Fatalf("got %+v", ts)
	}
}

func TestBulk(t *testing.T) {
	s, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	h := Handler(s, plaid.NewService(s))
	do(t, h, "POST", "/api/transactions/bulk", `[{"date":"2024-03-01","name":"a","amount":100},{"date":"2024-03-02","name":"b","amount":200},{"date":"2024-03-03","name":"c","amount":300}]`)

	if w := do(t, h, "POST", "/api/transactions/bulk-update-amount", `{"ids":[1,2],"negate":true}`); w.Code != 200 {
		t.Fatalf("negate: %d %s", w.Code, w.Body)
	}
	if w := do(t, h, "POST", "/api/transactions/bulk-update-amount", `{"ids":[1,2]}`); w.Code != 400 {
		t.Fatalf("neither: %d", w.Code)
	}
	do(t, h, "POST", "/api/transactions/bulk-update-amount", `{"ids":[3],"amount":999}`)
	do(t, h, "POST", "/api/transactions/bulk-update-category", `{"ids":[1,3],"manualSubcategory":{"catName":"hidden","subcatName":"hidden"}}`)
	got := s.Transactions()
	if got[0].Amount != -100 || got[1].Amount != -200 || got[2].Amount != 999 || got[0].ManualSubcat == nil || got[1].ManualSubcat != nil {
		t.Fatalf("bulk edits: %+v", got)
	}
	do(t, h, "POST", "/api/transactions/bulk-update-category", `{"ids":[1],"manualSubcategory":null}`)
	if s.Transactions()[0].ManualSubcat != nil {
		t.Fatal("clear failed")
	}
	w := do(t, h, "POST", "/api/transactions/bulk-delete", `{"ids":[1,3,99]}`)
	if w.Code != 200 || len(s.Transactions()) != 1 {
		t.Fatalf("delete: %d %s", w.Code, w.Body)
	}

	// date shift crosses month boundaries and accumulates
	do(t, h, "POST", "/api/transactions/bulk-shift-date", `{"ids":[2],"days":-2}`)
	do(t, h, "POST", "/api/transactions/bulk-shift-date", `{"ids":[2],"days":-1}`)
	if got := s.Transactions()[0]; got.Date != "2024-02-28" || got.DateShift != -3 {
		t.Fatalf("shift: %+v", got)
	}
	if w := do(t, h, "POST", "/api/transactions/bulk-shift-date", `{"ids":[2],"days":0}`); w.Code != 400 {
		t.Fatalf("zero shift: %d", w.Code)
	}

	// rules: bulk add (skips dupes), move, replace
	w = do(t, h, "POST", "/api/category-rules/bulk", `{"rules":[{"catName":"A","subcatName":"x","text":"one"},{"catName":"A","subcatName":"x","text":"ONE"},{"catName":"B","subcatName":"y","text":"two"}]}`)
	var added []store.Rule
	json.Unmarshal(w.Body.Bytes(), &added)
	if w.Code != 201 || len(added) != 2 {
		t.Fatalf("bulk rules: %d %s", w.Code, w.Body)
	}
	do(t, h, "POST", "/api/category-rules/2/move", `{"to":"top"}`)
	if r := s.Rules(); r[0].Text != "two" || r[1].Text != "one" {
		t.Fatalf("move: %+v", r)
	}
	do(t, h, "POST", "/api/category-rules/bulk", `{"replace":true,"rules":[{"catName":"C","subcatName":"z","text":"three"}]}`)
	if r := s.Rules(); len(r) != 1 || r[0].Text != "three" || r[0].ID != 3 {
		t.Fatalf("replace: %+v", r)
	}
}
