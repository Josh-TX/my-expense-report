package store

import (
	"encoding/json"
	"errors"
	"log"
	"math"
	"os"
	"path/filepath"
	"time"
)

// FuzzyDateDays: a Plaid transaction is dropped as a duplicate when a csv/manual transaction has the
// same absolute amount and a date within this many days.
const FuzzyDateDays = 2

// PlaidItem is a linked institution. AccessToken must never be sent to the frontend (except via export).
type PlaidItem struct {
	ItemID          string `json:"itemId"`
	AccessToken     string `json:"accessToken"`
	InstitutionName string `json:"institutionName"`
	Cursor          string `json:"cursor"`
	TotalPulled     int    `json:"totalPulled"`
	LastPulledAt    string `json:"lastPulledAt"` // RFC3339; empty if never
	LastError       string `json:"lastError"`
	LastErrorAt     string `json:"lastErrorAt"`
}

// PlaidSync is the result of pulling the sync API: already converted to transactions.
type PlaidSync struct {
	Added    []Transaction
	Modified []Transaction
	Removed  []string
	Cursor   string
}

func (s *Store) loadPlaid() error {
	if err := s.load("plaid-items.json", &s.plaidItems); err != nil {
		return err
	}
	b, err := os.ReadFile(filepath.Join(s.dir, "plaid-secret.json"))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var w struct {
		Secret string `json:"secret"`
	}
	if err := json.Unmarshal(b, &w); err != nil {
		return err
	}
	s.plaidSecret = w.Secret
	return nil
}

func (s *Store) savePlaidItems() error {
	items := s.plaidItems
	if items == nil {
		items = []PlaidItem{}
	}
	b, err := json.MarshalIndent(items, "", " ")
	if err != nil {
		return err
	}
	return s.write("plaid-items.json", b) // temp files are created 0600
}

func (s *Store) PlaidSecret() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.plaidSecret
}

func (s *Store) SetPlaidSecret(secret string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	b, _ := json.Marshal(map[string]string{"secret": secret})
	if err := s.write("plaid-secret.json", b); err != nil {
		return err
	}
	s.plaidSecret = secret
	return nil
}

func (s *Store) PlaidItems() []PlaidItem {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return append([]PlaidItem{}, s.plaidItems...)
}

func (s *Store) PlaidItem(itemID string) (PlaidItem, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, it := range s.plaidItems {
		if it.ItemID == itemID {
			return it, true
		}
	}
	return PlaidItem{}, false
}

// UpsertPlaidItem adds an item. If the itemId exists, only the token and institution name are replaced
// (cursor and metrics are kept).
func (s *Store) UpsertPlaidItem(it PlaidItem) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	prev := s.plaidItems
	next := append([]PlaidItem{}, prev...)
	found := false
	for i := range next {
		if next[i].ItemID == it.ItemID {
			next[i].AccessToken, next[i].InstitutionName = it.AccessToken, it.InstitutionName
			found = true
		}
	}
	if !found {
		next = append(next, PlaidItem{ItemID: it.ItemID, AccessToken: it.AccessToken, InstitutionName: it.InstitutionName})
	}
	s.plaidItems = next
	if err := s.savePlaidItems(); err != nil {
		s.plaidItems = prev
		return err
	}
	return nil
}

// DeletePlaidItem removes the local record only. Its transactions are kept.
func (s *Store) DeletePlaidItem(itemID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	prev := s.plaidItems
	next := make([]PlaidItem, 0, len(prev))
	for _, it := range prev {
		if it.ItemID != itemID {
			next = append(next, it)
		}
	}
	if len(next) == len(prev) {
		return ErrNotFound
	}
	s.plaidItems = next
	if err := s.savePlaidItems(); err != nil {
		s.plaidItems = prev
		return err
	}
	return nil
}

// RecordPlaidError stores a sync failure on the item.
func (s *Store) RecordPlaidError(itemID, msg string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := append([]PlaidItem{}, s.plaidItems...)
	for i := range next {
		if next[i].ItemID == itemID {
			next[i].LastError, next[i].LastErrorAt = msg, time.Now().UTC().Format(time.RFC3339)
		}
	}
	prev := s.plaidItems
	s.plaidItems = next
	if err := s.savePlaidItems(); err != nil {
		s.plaidItems = prev
		log.Printf("record plaid error: %v", err)
	}
}

// ApplyPlaidSync applies a sync result atomically and returns how many transactions were added.
//   - removed: deletes the matching transaction.
//   - modified: overwrites date/name/amount/importFrom, keeping the manual category. Unknown ids are treated as added.
//   - added: skipped when the plaidTransactionId already exists, or when a csv/manual transaction has the same
//     absolute amount within FuzzyDateDays.
func (s *Store) ApplyPlaidSync(itemID string, res PlaidSync) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	prevItems, prevTrxns, prevNext := s.plaidItems, s.trxns.Items, s.trxns.NextID

	removed := make(map[string]bool, len(res.Removed))
	for _, id := range res.Removed {
		removed[id] = true
	}
	next := make([]Transaction, 0, len(prevTrxns)+len(res.Added))
	byPlaidID := map[string]int{}
	nonPlaid := map[int64][]time.Time{}
	for _, t := range prevTrxns {
		if t.Source == SourcePlaid && t.PlaidTxnID != "" {
			if removed[t.PlaidTxnID] {
				continue
			}
			byPlaidID[t.PlaidTxnID] = len(next)
		} else if d, err := time.Parse("2006-01-02", t.Date); err == nil {
			d = d.AddDate(0, 0, -t.DateShift) // match on the source date
			a := int64(math.Abs(float64(t.Amount)))
			nonPlaid[a] = append(nonPlaid[a], d)
		}
		next = append(next, t)
	}

	candidates := append([]Transaction{}, res.Added...)
	for _, m := range res.Modified {
		if i, ok := byPlaidID[m.PlaidTxnID]; ok {
			next[i].Date, next[i].Name, next[i].Amount, next[i].ImportFrom = m.Date, m.Name, m.Amount, m.ImportFrom
			if d, err := time.Parse("2006-01-02", m.Date); err == nil {
				next[i].Date = shiftDate(d, next[i].DateShift) // keep the user's shift
			}
		} else {
			candidates = append(candidates, m)
		}
	}

	added := 0
	now := time.Now().UTC().Format(time.RFC3339)
	for _, t := range candidates {
		if _, ok := byPlaidID[t.PlaidTxnID]; ok {
			continue
		}
		if d, err := time.Parse("2006-01-02", t.Date); err == nil {
			a := int64(math.Abs(float64(t.Amount)))
			dup := false
			for _, od := range nonPlaid[a] {
				if math.Abs(d.Sub(od).Hours()) <= FuzzyDateDays*24 {
					dup = true
					break
				}
			}
			if dup {
				continue
			}
		}
		t.ID = s.trxns.NextID
		s.trxns.NextID++
		t.Source = SourcePlaid
		t.ImportDate = now
		byPlaidID[t.PlaidTxnID] = len(next)
		next = append(next, t)
		added++
	}

	items := append([]PlaidItem{}, prevItems...)
	for i := range items {
		if items[i].ItemID == itemID {
			items[i].Cursor = res.Cursor
			items[i].TotalPulled += added
			items[i].LastPulledAt = now
			items[i].LastError, items[i].LastErrorAt = "", ""
		}
	}
	s.trxns.Items = next
	s.plaidItems = items
	if err := s.saveTrxns(); err != nil {
		s.trxns.Items, s.trxns.NextID, s.plaidItems = prevTrxns, prevNext, prevItems
		return 0, err
	}
	if err := s.savePlaidItems(); err != nil {
		// cursor not persisted; a re-sync is idempotent thanks to plaidTransactionId
		return added, err
	}
	return added, nil
}
