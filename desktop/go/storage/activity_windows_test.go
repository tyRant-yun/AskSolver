//go:build windows && amd64

package storage

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestActivityHistory(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "库 β")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	h, err := OpenActivity(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer h.Close()
	if b, e := h.Load(); e != nil || string(b) != "[]" {
		t.Fatal(string(b), e)
	}
	if x, e := OpenActivity(dir); e == nil {
		x.Close()
		t.Fatal("second writer admitted")
	}
	value := []byte(` [{"id":"test","status":"running"}]`)
	if err = h.Save(t.Context(), value); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if !errors.Is(h.Save(ctx, []byte("[]")), context.Canceled) {
		t.Fatal("cancelled update committed")
	}
	if h.Save(t.Context(), []byte("{}")) == nil || h.Save(t.Context(), bytes.Repeat([]byte(" "), 1<<20)) == nil {
		t.Fatal("accepted non-history")
	}
	if err = h.Close(); err != nil {
		t.Fatal(err)
	}
	if _, e := h.Load(); !errors.Is(e, ErrClosed) {
		t.Fatal(e)
	}
	b, e := LoadActivityBackup(dir)
	if e != nil || !bytes.Equal(value, b) {
		t.Fatal(e, string(b))
	}
	h2, err := OpenActivity(dir)
	if err != nil {
		t.Fatal(err)
	}
	if b, e = h2.Load(); e != nil || !bytes.Equal(value, b) {
		t.Fatal(e)
	}
	if err = h2.Close(); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(dir, activityName)
	other := t.TempDir()
	for _, name := range []string{activityName, activityBackup} {
		data, e := os.ReadFile(filepath.Join(dir, name))
		if e != nil {
			t.Fatal(e)
		}
		if err := os.WriteFile(filepath.Join(other, name), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	if h, e := OpenActivity(other); e == nil {
		h.Close()
		t.Fatal("accepted foreign state")
	}
	if _, e := LoadActivityBackup(other); e == nil {
		t.Fatal("accepted foreign backup")
	}
	if err = os.WriteFile(file, []byte("damaged"), 0600); err != nil {
		t.Fatal(err)
	}
	if h, e := OpenActivity(dir); e == nil {
		h.Close()
		t.Fatal("rewrote corruption")
	}
	if raw, _ := os.ReadFile(file); string(raw) != "damaged" {
		t.Fatal("lost original")
	}
	if b, e = LoadActivityBackup(dir); e != nil || !bytes.Equal(value, b) {
		t.Fatal(e)
	}
}

func TestActivityRejectsLinkedFiles(t *testing.T) {
	for _, suffix := range []string{"", "-journal", "-wal", "-shm", ".backup"} {
		dir := t.TempDir()
		original := filepath.Join(dir, "original")
		if err := os.WriteFile(original, []byte("immutable"), 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.Link(original, filepath.Join(dir, activityName+suffix)); err != nil {
			t.Fatal(err)
		}
		if h, e := OpenActivity(dir); e == nil {
			h.Close()
			t.Fatal("linked file accepted", suffix)
		}
		if b, _ := os.ReadFile(original); string(b) != "immutable" {
			t.Fatal("changed foreign file")
		}
	}
}
