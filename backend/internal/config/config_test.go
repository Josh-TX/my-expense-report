package config

import (
	"os"
	"testing"
)

func TestLoad(t *testing.T) {
	t.Setenv("EXPENSE_REPORT_PORT", "4000")
	t.Setenv("EXPENSE_REPORT_DATA_DIR", "/tmp/envdir")

	c, err := Load(nil, "dev")
	if err != nil || c.Port != 4000 || c.DataDir != "/tmp/envdir" {
		t.Fatalf("env: %+v %v", c, err)
	}
	c, err = Load([]string{"-p", "5000", "--data-dir", "/tmp/flagdir"}, "dev")
	if err != nil || c.Port != 5000 || c.DataDir != "/tmp/flagdir" {
		t.Fatalf("flag: %+v %v", c, err)
	}
}

func TestLoadDefaults(t *testing.T) {
	for _, k := range []string{"EXPENSE_REPORT_PORT", "EXPENSE_REPORT_DATA_DIR"} {
		t.Setenv(k, "")
		os.Unsetenv(k)
	}
	c, err := Load(nil, "dev")
	if err != nil || c.Port != 3000 || c.DataDir == "" {
		t.Fatalf("defaults: %+v %v", c, err)
	}
}
