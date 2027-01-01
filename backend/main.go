package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"

	"my-expense-report/backend/internal/api"
	"my-expense-report/backend/internal/config"
	"my-expense-report/backend/internal/plaid"
	"my-expense-report/backend/internal/store"
	"my-expense-report/backend/internal/webui"
)

var version = "dev"

func main() {
	cfg, err := config.Load(os.Args[1:], version)
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(2)
	}
	s, err := store.Open(cfg.DataDir)
	if err != nil {
		log.Fatalf("open data dir %q: %v", cfg.DataDir, err)
	}
	log.Printf("my-expense-report %s, data dir %s", version, cfg.DataDir)

	ps := plaid.NewService(s)
	go ps.Run(context.Background())
	apiH := api.Handler(s, ps)
	ui := webui.Handler()
	mux := http.NewServeMux()
	mux.Handle("/api/", apiH)
	mux.Handle("/", ui)

	addr := fmt.Sprintf(":%d", cfg.Port)
	log.Printf("listening on http://localhost%s", addr)
	if err := http.ListenAndServe(addr, mux); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(strings.TrimSpace(err.Error()))
	}
}
