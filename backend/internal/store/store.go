// Package store persists data as JSON files in a data folder.
// State is held in memory; every mutation is written atomically (temp file + rename).
// Files are bare JSON arrays without IDs; IDs are assigned in file order at startup
// and are only valid for the lifetime of the process (see Epoch).
package store

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

var (
	ErrNotFound  = errors.New("not found")
	ErrDuplicate = errors.New("duplicate")
)

type Subcategory struct {
	CatName    string `json:"catName"`
	SubcatName string `json:"subcatName"`
}

// Transaction: Date is "YYYY-MM-DD", Amount is in cents, ImportDate is RFC3339.
type Transaction struct {
	ID           int          `json:"id"` // runtime only; not persisted
	Date         string       `json:"date"`
	Name         string       `json:"name"`
	Amount       int64        `json:"amount"`
	ImportDate   string       `json:"importDate"`
	ImportFrom   string       `json:"importFrom"`
	Source       string       `json:"source"`                       // SourcePlaid, SourceCSV, or SourceManual
	PlaidTxnID   string       `json:"plaidTransactionId,omitempty"` // only for SourcePlaid
	DateShift    int          `json:"dateShift,omitempty"`          // days the user moved Date from the source date
	ManualSubcat *Subcategory `json:"manualSubcategory,omitempty"`
}

const (
	SourcePlaid  = "plaid"
	SourceCSV    = "csv"
	SourceManual = "manual"
)

type Rule struct {
	ID         int    `json:"id"` // runtime only; not persisted
	CatName    string `json:"catName"`
	SubcatName string `json:"subcatName"`
	Text       string `json:"text"`
}

type collection[T any] struct {
	NextID int // runtime only
	Items  []T
}

// diskTransaction / diskRule are the persisted shapes (no ID).
type diskTransaction struct {
	Date         string       `json:"date"`
	Name         string       `json:"name"`
	Amount       int64        `json:"amount"`
	ImportDate   string       `json:"importDate"`
	ImportFrom   string       `json:"importFrom"`
	Source       string       `json:"source,omitempty"`
	PlaidTxnID   string       `json:"plaidTransactionId,omitempty"`
	DateShift    int          `json:"dateShift,omitempty"` // days the user moved Date from the source date
	ManualSubcat *Subcategory `json:"manualSubcategory,omitempty"`
}

type diskRule struct {
	CatName    string `json:"catName"`
	SubcatName string `json:"subcatName"`
	Text       string `json:"text"`
}

type Store struct {
	mu       sync.RWMutex
	dir      string
	epoch    string
	trxns    collection[Transaction]
	rules    collection[Rule]
	settings json.RawMessage

	plaidItems  []PlaidItem
	plaidSecret string
}

// Open creates dir if missing and loads existing data.
func Open(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	s := &Store{dir: dir, epoch: strconv.FormatInt(time.Now().UnixNano(), 36),
		trxns: collection[Transaction]{NextID: 1}, rules: collection[Rule]{NextID: 1}}
	var dt []diskTransaction
	if err := s.load("transactions.json", &dt); err != nil {
		return nil, err
	}
	for _, d := range dt {
		if d.Source == "" {
			d.Source = SourceCSV // data predating the source field
		}
		s.trxns.Items = append(s.trxns.Items, Transaction{
			ID: s.trxns.NextID, Date: d.Date, Name: d.Name, Amount: d.Amount,
			ImportDate: d.ImportDate, ImportFrom: d.ImportFrom, Source: d.Source, PlaidTxnID: d.PlaidTxnID,
			DateShift: d.DateShift, ManualSubcat: d.ManualSubcat,
		})
		s.trxns.NextID++
	}
	var dr []diskRule
	if err := s.load("category-rules.json", &dr); err != nil {
		return nil, err
	}
	for _, d := range dr {
		s.rules.Items = append(s.rules.Items, Rule{ID: s.rules.NextID, CatName: d.CatName, SubcatName: d.SubcatName, Text: d.Text})
		s.rules.NextID++
	}
	b, err := os.ReadFile(filepath.Join(dir, "settings.json"))
	if err == nil {
		s.settings = b
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	if err := s.loadPlaid(); err != nil {
		return nil, err
	}
	return s, nil
}

// Epoch identifies this process's ID assignment. IDs from a different epoch are stale.
func (s *Store) Epoch() string { return s.epoch }

// load reads a JSON array into v. Also accepts the older {"nextId":..,"items":[..]} wrapper.
func (s *Store) load(name string, v any) error {
	b, err := os.ReadFile(filepath.Join(s.dir, name))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if t := bytes.TrimSpace(b); len(t) == 0 {
		return nil
	} else if t[0] == '{' {
		var w struct {
			Items json.RawMessage `json:"items"`
		}
		if err := json.Unmarshal(t, &w); err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		b = w.Items
		if len(b) == 0 {
			return nil
		}
	}
	if err := json.Unmarshal(b, v); err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	return nil
}

func (s *Store) write(name string, data []byte) error {
	tmp, err := os.CreateTemp(s.dir, name+".tmp*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), filepath.Join(s.dir, name))
}

func (s *Store) saveTrxns() error {
	out := make([]diskTransaction, 0, len(s.trxns.Items))
	for _, t := range s.trxns.Items {
		out = append(out, diskTransaction{t.Date, t.Name, t.Amount, t.ImportDate, t.ImportFrom, t.Source, t.PlaidTxnID, t.DateShift, t.ManualSubcat})
	}
	b, err := json.MarshalIndent(out, "", " ")
	if err != nil {
		return err
	}
	return s.write("transactions.json", b)
}

func (s *Store) saveRules() error {
	out := make([]diskRule, 0, len(s.rules.Items))
	for _, r := range s.rules.Items {
		out = append(out, diskRule{r.CatName, r.SubcatName, r.Text})
	}
	b, err := json.MarshalIndent(out, "", " ")
	if err != nil {
		return err
	}
	return s.write("category-rules.json", b)
}

// normalize rewrites cat/subcat names to the first-seen casing (rules first, then manual subcategories).
// Caller must hold the lock.
func (s *Store) normalize(catName, subcatName string) (string, string) {
	var existing []Subcategory
	for _, r := range s.rules.Items {
		existing = append(existing, Subcategory{r.CatName, r.SubcatName})
	}
	for _, t := range s.trxns.Items {
		if t.ManualSubcat != nil {
			existing = append(existing, *t.ManualSubcat)
		}
	}
	outCat, outSub := catName, subcatName
	catFound := false
	for _, e := range existing {
		if !strings.EqualFold(e.CatName, catName) {
			continue
		}
		if !catFound {
			outCat, catFound = e.CatName, true
		}
		if strings.EqualFold(e.SubcatName, subcatName) {
			return e.CatName, e.SubcatName
		}
	}
	return outCat, outSub
}

// ---- Transactions ----

func (s *Store) Transactions() []Transaction {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return append([]Transaction{}, s.trxns.Items...)
}

// AddTransactions assigns IDs and persists. Returns the stored transactions.
func (s *Store) AddTransactions(in []Transaction) ([]Transaction, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	prev, prevNext := s.trxns.Items, s.trxns.NextID
	out := make([]Transaction, 0, len(in))
	for _, t := range in {
		t.ID = s.trxns.NextID
		s.trxns.NextID++
		if t.ManualSubcat != nil {
			c, sc := s.normalize(t.ManualSubcat.CatName, t.ManualSubcat.SubcatName)
			t.ManualSubcat = &Subcategory{c, sc}
		}
		s.trxns.Items = append(s.trxns.Items, t)
		out = append(out, t)
	}
	if err := s.saveTrxns(); err != nil {
		s.trxns.Items, s.trxns.NextID = prev, prevNext
		return nil, err
	}
	return out, nil
}

func (s *Store) UpdateTransaction(id int, t Transaction) (Transaction, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, old := range s.trxns.Items {
		if old.ID != id {
			continue
		}
		t.ID = id
		t.Source, t.PlaidTxnID, t.DateShift = old.Source, old.PlaidTxnID, old.DateShift
		if t.ManualSubcat != nil {
			c, sc := s.normalize(t.ManualSubcat.CatName, t.ManualSubcat.SubcatName)
			t.ManualSubcat = &Subcategory{c, sc}
		}
		s.trxns.Items[i] = t
		if err := s.saveTrxns(); err != nil {
			s.trxns.Items[i] = old
			return Transaction{}, err
		}
		return t, nil
	}
	return Transaction{}, ErrNotFound
}

func (s *Store) DeleteTransaction(id int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, old := range s.trxns.Items {
		if old.ID != id {
			continue
		}
		prev := s.trxns.Items
		s.trxns.Items = append(append([]Transaction{}, prev[:i]...), prev[i+1:]...)
		if err := s.saveTrxns(); err != nil {
			s.trxns.Items = prev
			return err
		}
		return nil
	}
	return ErrNotFound
}

// DeleteTransactions removes all transactions with the given IDs (unknown IDs ignored). Returns count removed.
func (s *Store) DeleteTransactions(ids []int) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	set := toSet(ids)
	prev := s.trxns.Items
	kept := make([]Transaction, 0, len(prev))
	for _, t := range prev {
		if !set[t.ID] {
			kept = append(kept, t)
		}
	}
	n := len(prev) - len(kept)
	if n == 0 {
		return 0, nil
	}
	s.trxns.Items = kept
	if err := s.saveTrxns(); err != nil {
		s.trxns.Items = prev
		return 0, err
	}
	return n, nil
}

// SetManualCategory sets (or clears when sub is nil) the manual category on the given transactions.
func (s *Store) SetManualCategory(ids []int, sub *Subcategory) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if sub != nil {
		c, sc := s.normalize(sub.CatName, sub.SubcatName)
		sub = &Subcategory{c, sc}
	}
	return s.editTransactions(ids, func(t *Transaction) {
		if sub == nil {
			t.ManualSubcat = nil
		} else {
			cp := *sub
			t.ManualSubcat = &cp
		}
	})
}

// EditAmounts sets amount (cents) on the given transactions, or negates them when negate is true.
func (s *Store) EditAmounts(ids []int, amount int64, negate bool) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.editTransactions(ids, func(t *Transaction) {
		if negate {
			t.Amount = -t.Amount
		} else {
			t.Amount = amount
		}
	})
}

// ShiftDates moves the date of the given transactions by days (negative is earlier).
func (s *Store) ShiftDates(ids []int, days int) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.editTransactions(ids, func(t *Transaction) {
		if d, err := time.Parse("2006-01-02", t.Date); err == nil {
			t.Date = shiftDate(d, days)
			t.DateShift += days
		}
	})
}

func shiftDate(d time.Time, days int) string { return d.AddDate(0, 0, days).Format("2006-01-02") }

// editTransactions applies fn to matching transactions and persists; rolls back on write failure.
func (s *Store) editTransactions(ids []int, fn func(*Transaction)) (int, error) {
	set := toSet(ids)
	prev := s.trxns.Items
	next := append([]Transaction{}, prev...)
	n := 0
	for i := range next {
		if set[next[i].ID] {
			fn(&next[i])
			n++
		}
	}
	if n == 0 {
		return 0, nil
	}
	s.trxns.Items = next
	if err := s.saveTrxns(); err != nil {
		s.trxns.Items = prev
		return 0, err
	}
	return n, nil
}

func toSet(ids []int) map[int]bool {
	m := make(map[int]bool, len(ids))
	for _, id := range ids {
		m[id] = true
	}
	return m
}

// ---- Rules ----

func (s *Store) Rules() []Rule {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return append([]Rule{}, s.rules.Items...)
}

func (s *Store) ruleTextTaken(text string, exceptID int) bool {
	for _, r := range s.rules.Items {
		if r.ID != exceptID && strings.EqualFold(r.Text, text) {
			return true
		}
	}
	return false
}

func (s *Store) AddRule(r Rule) (Rule, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ruleTextTaken(r.Text, 0) {
		return Rule{}, ErrDuplicate
	}
	prev, prevNext := s.rules.Items, s.rules.NextID
	r.ID = s.rules.NextID
	s.rules.NextID++
	r.CatName, r.SubcatName = s.normalize(r.CatName, r.SubcatName)
	s.rules.Items = append(append([]Rule{}, prev...), r)
	if err := s.saveRules(); err != nil {
		s.rules.Items, s.rules.NextID = prev, prevNext
		return Rule{}, err
	}
	return r, nil
}

func (s *Store) UpdateRule(id int, r Rule) (Rule, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, old := range s.rules.Items {
		if old.ID != id {
			continue
		}
		if s.ruleTextTaken(r.Text, id) {
			return Rule{}, ErrDuplicate
		}
		r.ID = id
		r.CatName, r.SubcatName = s.normalize(r.CatName, r.SubcatName)
		s.rules.Items[i] = r
		if err := s.saveRules(); err != nil {
			s.rules.Items[i] = old
			return Rule{}, err
		}
		return r, nil
	}
	return Rule{}, ErrNotFound
}

func (s *Store) DeleteRule(id int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, old := range s.rules.Items {
		if old.ID != id {
			continue
		}
		prev := s.rules.Items
		s.rules.Items = append(append([]Rule{}, prev[:i]...), prev[i+1:]...)
		if err := s.saveRules(); err != nil {
			s.rules.Items = prev
			return err
		}
		return nil
	}
	return ErrNotFound
}

// ---- Settings (opaque JSON object) ----

func (s *Store) Settings() json.RawMessage {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.settings == nil {
		return json.RawMessage("{}")
	}
	return s.settings
}

func (s *Store) SetSettings(raw json.RawMessage) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.write("settings.json", raw); err != nil {
		return err
	}
	s.settings = raw
	return nil
}

// MoveRule moves a rule to the "top" or "bottom" of the evaluation order.
func (s *Store) MoveRule(id int, to string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	idx := -1
	for i, r := range s.rules.Items {
		if r.ID == id {
			idx = i
		}
	}
	if idx < 0 {
		return ErrNotFound
	}
	prev := s.rules.Items
	rule := prev[idx]
	rest := append(append([]Rule{}, prev[:idx]...), prev[idx+1:]...)
	if to == "top" {
		s.rules.Items = append([]Rule{rule}, rest...)
	} else {
		s.rules.Items = append(rest, rule)
	}
	if err := s.saveRules(); err != nil {
		s.rules.Items = prev
		return err
	}
	return nil
}

// AddRules appends many rules at once, skipping those whose text duplicates an existing rule
// (case-insensitive). If replace is true, all existing rules are removed first. Returns rules added.
func (s *Store) AddRules(in []Rule, replace bool) ([]Rule, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	prev, prevNext := s.rules.Items, s.rules.NextID
	if replace {
		s.rules.Items = nil
	}
	items := append([]Rule{}, s.rules.Items...)
	s.rules.Items = items
	out := make([]Rule, 0, len(in))
	for _, r := range in {
		if s.ruleTextTaken(r.Text, 0) {
			continue
		}
		r.ID = s.rules.NextID
		s.rules.NextID++
		r.CatName, r.SubcatName = s.normalize(r.CatName, r.SubcatName)
		s.rules.Items = append(s.rules.Items, r)
		out = append(out, r)
	}
	if err := s.saveRules(); err != nil {
		s.rules.Items, s.rules.NextID = prev, prevNext
		return nil, err
	}
	return out, nil
}
