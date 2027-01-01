package plaid

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"math"
	"strings"
	"sync"
	"time"

	"my-expense-report/backend/internal/store"
)

// SyncHour is the local hour of the nightly sync.
const SyncHour = 2

var ErrNotConfigured = errors.New("plaid is not configured: set client id, environment, and secret")

type Service struct {
	st *store.Store
	mu sync.Mutex // one sync at a time
}

func NewService(st *store.Store) *Service { return &Service{st: st} }

// Client builds a client from settings.json (plaidClientId, plaidEnv) and the stored secret.
func (s *Service) Client() (*Client, error) {
	var cfg struct {
		ClientID string `json:"plaidClientId"`
		Env      string `json:"plaidEnv"`
	}
	_ = json.Unmarshal(s.st.Settings(), &cfg)
	secret := s.st.PlaidSecret()
	cfg.ClientID = strings.TrimSpace(cfg.ClientID)
	if cfg.ClientID == "" || secret == "" {
		return nil, ErrNotConfigured
	}
	if cfg.Env == "" {
		cfg.Env = "sandbox"
	}
	return NewClient(cfg.Env, cfg.ClientID, secret)
}

// SyncItem pulls new transactions for one item. Failures are also recorded on the item.
func (s *Service) SyncItem(ctx context.Context, itemID string) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.syncItem(ctx, itemID)
}

func (s *Service) syncItem(ctx context.Context, itemID string) (int, error) {
	item, ok := s.st.PlaidItem(itemID)
	if !ok {
		return 0, store.ErrNotFound
	}
	c, err := s.Client()
	if err != nil {
		return 0, err
	}
	var res store.PlaidSync
	for attempt := 0; ; attempt++ {
		res, err = pull(ctx, c, item)
		var pe *Error
		if errors.As(err, &pe) && pe.Code == "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" && attempt < 3 {
			continue
		}
		break
	}
	if err != nil {
		s.st.RecordPlaidError(itemID, err.Error())
		return 0, err
	}
	n, err := s.st.ApplyPlaidSync(itemID, res)
	if err != nil {
		s.st.RecordPlaidError(itemID, err.Error())
	}
	return n, err
}

// pull pages through /transactions/sync starting at the item's cursor.
func pull(ctx context.Context, c *Client, item store.PlaidItem) (store.PlaidSync, error) {
	res := store.PlaidSync{Cursor: item.Cursor}
	accounts := map[string]SyncAccount{}
	var added, modified []SyncTxn
	for {
		r, err := c.TransactionsSync(ctx, item.AccessToken, res.Cursor)
		if err != nil {
			return res, err
		}
		for _, a := range r.Accounts {
			accounts[a.AccountID] = a
		}
		added = append(added, r.Added...)
		modified = append(modified, r.Modified...)
		for _, x := range r.Removed {
			res.Removed = append(res.Removed, x.TransactionID)
		}
		res.Cursor = r.NextCursor
		if !r.HasMore {
			break
		}
	}
	res.Added = convert(added, item.InstitutionName, accounts)
	res.Modified = convert(modified, item.InstitutionName, accounts)
	return res, nil
}

// convert drops pending transactions. Plaid amounts are positive for money out, which matches the app's
// convention (expenses positive).
func convert(in []SyncTxn, institution string, accounts map[string]SyncAccount) []store.Transaction {
	var out []store.Transaction
	for _, t := range in {
		if t.Pending {
			continue
		}
		name := strings.TrimSpace(t.OriginalDesc)
		if name == "" {
			name = strings.TrimSpace(t.Name)
		}
		if name == "" {
			name = strings.TrimSpace(t.MerchantName)
		}
		from := institution
		if a, ok := accounts[t.AccountID]; ok {
			from += " – " + a.Name
			if a.Mask != "" {
				from += " ••" + a.Mask
			}
		}
		out = append(out, store.Transaction{
			Date: t.Date, Name: name, Amount: int64(math.Round(t.Amount * 100)),
			ImportFrom: from, Source: store.SourcePlaid, PlaidTxnID: t.TransactionID,
		})
	}
	return out
}

// SyncAll syncs every item, continuing past failures.
func (s *Service) SyncAll(ctx context.Context) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, it := range s.st.PlaidItems() {
		n, err := s.syncItem(ctx, it.ItemID)
		if err != nil {
			log.Printf("plaid sync %s: %v", it.InstitutionName, err)
			continue
		}
		log.Printf("plaid sync %s: %d new transactions", it.InstitutionName, n)
	}
}

// nextRun returns the next SyncHour:00 local time strictly after now.
func nextRun(now time.Time) time.Time {
	t := time.Date(now.Year(), now.Month(), now.Day(), SyncHour, 0, 0, 0, now.Location())
	if !t.After(now) {
		t = time.Date(now.Year(), now.Month(), now.Day()+1, SyncHour, 0, 0, 0, now.Location())
	}
	return t
}

// Run blocks, syncing nightly until ctx is done.
func (s *Service) Run(ctx context.Context) {
	for {
		wait := time.Until(nextRun(time.Now()))
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
			s.SyncAll(ctx)
		}
	}
}
