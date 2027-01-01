// Package plaid is a minimal Plaid HTTP client plus the nightly transaction sync.
package plaid

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

// Error is a Plaid API error response.
type Error struct {
	Type    string `json:"error_type"`
	Code    string `json:"error_code"`
	Message string `json:"error_message"`
}

func (e *Error) Error() string { return fmt.Sprintf("plaid %s: %s", e.Code, e.Message) }

type Client struct {
	HTTP     *http.Client
	BaseURL  string
	ClientID string
	Secret   string
}

var envURLs = map[string]string{
	"sandbox":    "https://sandbox.plaid.com",
	"production": "https://production.plaid.com",
}

func NewClient(env, clientID, secret string) (*Client, error) {
	base, ok := envURLs[env]
	if !ok {
		return nil, fmt.Errorf("unknown plaid environment %q (use sandbox or production)", env)
	}
	return &Client{HTTP: &http.Client{Timeout: 60 * time.Second}, BaseURL: base, ClientID: clientID, Secret: secret}, nil
}

func (c *Client) post(ctx context.Context, path string, body map[string]any, out any) error {
	body["client_id"], body["secret"] = c.ClientID, c.Secret
	b, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+path, bytes.NewReader(b))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := c.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	data, err := io.ReadAll(res.Body)
	if err != nil {
		return err
	}
	if res.StatusCode != http.StatusOK {
		var pe Error
		if json.Unmarshal(data, &pe) == nil && pe.Code != "" {
			return &pe
		}
		return fmt.Errorf("plaid %s: http %d", path, res.StatusCode)
	}
	return json.Unmarshal(data, out)
}

// CountryCodes used when creating Link tokens.
var CountryCodes = []string{"US"}

func (c *Client) LinkTokenCreate(ctx context.Context) (string, error) {
	var out struct {
		LinkToken string `json:"link_token"`
	}
	err := c.post(ctx, "/link/token/create", map[string]any{
		"client_name":   "My Expense Report",
		"language":      "en",
		"country_codes": CountryCodes,
		"products":      []string{"transactions"},
		"user":          map[string]string{"client_user_id": "local-user"},
	}, &out)
	return out.LinkToken, err
}

func (c *Client) ExchangePublicToken(ctx context.Context, publicToken string) (accessToken, itemID string, err error) {
	var out struct {
		AccessToken string `json:"access_token"`
		ItemID      string `json:"item_id"`
	}
	err = c.post(ctx, "/item/public_token/exchange", map[string]any{"public_token": publicToken}, &out)
	return out.AccessToken, out.ItemID, err
}

type SyncTxn struct {
	TransactionID string  `json:"transaction_id"`
	AccountID     string  `json:"account_id"`
	Amount        float64 `json:"amount"` // dollars, positive = money out
	Date          string  `json:"date"`
	Name          string  `json:"name"`
	MerchantName  string  `json:"merchant_name"`
	OriginalDesc  string  `json:"original_description"`
	Pending       bool    `json:"pending"`
}

type SyncAccount struct {
	AccountID string `json:"account_id"`
	Name      string `json:"name"`
	Mask      string `json:"mask"`
}

type SyncResponse struct {
	Added    []SyncTxn `json:"added"`
	Modified []SyncTxn `json:"modified"`
	Removed  []struct {
		TransactionID string `json:"transaction_id"`
	} `json:"removed"`
	Accounts   []SyncAccount `json:"accounts"`
	NextCursor string        `json:"next_cursor"`
	HasMore    bool          `json:"has_more"`
}

func (c *Client) TransactionsSync(ctx context.Context, accessToken, cursor string) (SyncResponse, error) {
	body := map[string]any{"access_token": accessToken, "count": 500,
		"options": map[string]any{"include_original_description": true}}
	if cursor != "" {
		body["cursor"] = cursor
	}
	var out SyncResponse
	err := c.post(ctx, "/transactions/sync", body, &out)
	return out, err
}
