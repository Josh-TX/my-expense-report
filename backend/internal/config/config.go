// Package config parses launch args and environment variables.
package config

import (
	"fmt"
	"os"
	"path/filepath"

	"github.com/alecthomas/kong"
)

type Config struct {
	Port    int              `short:"p" default:"3000" env:"EXPENSE_REPORT_PORT" help:"Port to listen on."`
	DataDir string           `short:"d" env:"EXPENSE_REPORT_DATA_DIR" help:"Data folder (created if missing). Default: <user config dir>/my-expense-report."`
	Version kong.VersionFlag `short:"v" help:"Print version and exit."`
}

// Load parses args (without the program name). Precedence: flag > env > default.
func Load(args []string, version string) (*Config, error) {
	var cfg Config
	parser, err := kong.New(&cfg,
		kong.Name("my-expense-report"),
		kong.Description("Personal expense tracker web server."),
		kong.Vars{"version": version},
	)
	if err != nil {
		return nil, err
	}
	if _, err := parser.Parse(args); err != nil {
		return nil, err
	}
	if cfg.Port < 1 || cfg.Port > 65535 {
		return nil, fmt.Errorf("invalid port %d", cfg.Port)
	}
	if cfg.DataDir == "" {
		base, err := os.UserConfigDir()
		if err != nil {
			return nil, fmt.Errorf("determine default data dir: %w", err)
		}
		cfg.DataDir = filepath.Join(base, "my-expense-report")
	}
	return &cfg, nil
}
