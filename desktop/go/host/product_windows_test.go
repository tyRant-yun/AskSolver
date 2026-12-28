//go:build windows && amd64 && nativecef && product

package main

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

func TestDataOwnership(t *testing.T) {
	base := t.TempDir()
	if _, _, err := lockData("relative"); err == nil {
		t.Fatal("relative data root accepted")
	}
	p, h, err := lockData(base)
	if err != nil {
		t.Fatal(err)
	}
	if _, other, err := lockData(base); err == nil {
		syscall.CloseHandle(other)
		t.Error("two writers admitted")
	}
	syscall.CloseHandle(h)
	if p.data != filepath.Join(base, "AskSolver", "DesktopV1", "data") || p.profiles != filepath.Dir(p.data) || !p.explicit || !p.firstLaunch {
		t.Fatal("unexpected data domain")
	}
	file := filepath.Join(p.data, "study")
	if err := os.WriteFile(file, []byte("saved"), 0600); err != nil {
		t.Fatal(err)
	}
	p, h, err = lockData(base)
	if err != nil {
		t.Fatal(err)
	}
	defer syscall.CloseHandle(h)
	if p.firstLaunch {
		t.Fatal("existing workspace must not trigger the first-launch welcome")
	}
	if b, err := os.ReadFile(file); err != nil || string(b) != "saved" {
		t.Fatal("did not preserve study")
	}
}
