package plaid

import (
	"testing"
	"time"

	"my-expense-report/backend/internal/store"
)

func TestNextRun(t *testing.T) {
	loc := time.UTC
	got := nextRun(time.Date(2024, 3, 1, 1, 0, 0, 0, loc))
	if !got.Equal(time.Date(2024, 3, 1, 2, 0, 0, 0, loc)) {
		t.Fatal(got)
	}
	got = nextRun(time.Date(2024, 3, 1, 2, 0, 0, 0, loc))
	if !got.Equal(time.Date(2024, 3, 2, 2, 0, 0, 0, loc)) {
		t.Fatal(got)
	}
}

func TestConvertSkipsPendingAndMapsAmounts(t *testing.T) {
	out := convert([]SyncTxn{
		{TransactionID: "a", AccountID: "x", Amount: 12.34, Date: "2024-01-02", Name: "Shop"},
		{TransactionID: "b", Amount: 1, Pending: true},
		{TransactionID: "c", Amount: -50, Date: "2024-01-03", MerchantName: "Pay"},
	}, "Chase", map[string]SyncAccount{"x": {AccountID: "x", Name: "Checking", Mask: "1234"}})
	if len(out) != 2 || out[0].Amount != 1234 || out[0].ImportFrom != "Chase – Checking ••1234" || out[1].Amount != -5000 || out[1].Name != "Pay" {
		t.Fatalf("%+v", out)
	}
}

func TestApplySyncDedupe(t *testing.T) {
	s, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	s.AddTransactions([]store.Transaction{{Date: "2024-01-10", Name: "csv row", Amount: 500, Source: store.SourceCSV}})
	s.UpsertPlaidItem(store.PlaidItem{ItemID: "i", AccessToken: "t", InstitutionName: "B"})
	pt := func(id, date string, amt int64) store.Transaction {
		return store.Transaction{Date: date, Name: id, Amount: amt, PlaidTxnID: id}
	}
	n, err := s.ApplyPlaidSync("i", store.PlaidSync{Cursor: "c1", Added: []store.Transaction{
		pt("p1", "2024-01-12", 500),  // fuzzy dup of csv
		pt("p2", "2024-01-13", 500),  // outside window
		pt("p3", "2024-01-13", 500),  // same-batch plaid rows are not dups of each other
		pt("p4", "2024-01-10", -500), // abs amount matches
	}})
	if err != nil || n != 2 {
		t.Fatalf("n=%d err=%v", n, err)
	}
	// repeat sync: no new rows; modify p2; remove p3
	m := pt("p2", "2024-01-14", 700)
	n, _ = s.ApplyPlaidSync("i", store.PlaidSync{Cursor: "c2", Added: []store.Transaction{pt("p2", "2024-01-13", 500)},
		Modified: []store.Transaction{m}, Removed: []string{"p3"}})
	if n != 0 {
		t.Fatalf("n=%d", n)
	}
	var got []store.Transaction
	for _, x := range s.Transactions() {
		if x.Source == store.SourcePlaid {
			got = append(got, x)
		}
	}
	if len(got) != 1 || got[0].PlaidTxnID != "p2" || got[0].Amount != 700 {
		t.Fatalf("%+v", got)
	}
	it, _ := s.PlaidItem("i")
	if it.Cursor != "c2" || it.TotalPulled != 2 || it.LastPulledAt == "" {
		t.Fatalf("%+v", it)
	}
}
