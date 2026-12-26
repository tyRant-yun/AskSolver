//go:build windows && amd64

package entry

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestIsolatedLink(t *testing.T) {
	dir := t.TempDir()
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "AskSolver.exe"), []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := create(dir, root); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(filepath.Join(dir, "AskSolver.lnk"))
	if err != nil || len(b) < 76 || b[0] != 76 {
		t.Fatal("shell link", err)
	}
	if err = create(dir, root); !errors.Is(err, os.ErrExist) {
		t.Fatal("overwrote desktop item", err)
	}
}
