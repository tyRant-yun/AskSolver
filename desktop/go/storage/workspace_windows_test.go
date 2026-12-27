//go:build windows && amd64

package storage

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func openDesktopTest(t *testing.T, dir string) *Activity {
	t.Helper()
	a, err := OpenActivity(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := a.Close(); err != nil {
			t.Error(err)
		}
	})
	return a
}

func TestDesktopWorkspaceUpgrade(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "昼夜 β")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	// A pre-workspace database can be opened by old hosts after the upgrade.
	a := openDesktopTest(t, dir)
	if err := a.Save(t.Context(), []byte(`[{"kind":"update"}]`)); err != nil {
		t.Fatal(err)
	}
	if err := a.Close(); err != nil {
		t.Fatal(err)
	}
	a = openDesktopTest(t, dir)
	v, err := a.Workspace()
	if err != nil || v.Theme != "coral" || len(v.Recent) != 0 {
		t.Fatal(v, err)
	}
	if err := a.SetTheme(t.Context(), "obsidian"); err != nil {
		t.Fatal(err)
	}
	for i := 1; i <= 15; i++ {
		if err := a.Visit(t.Context(), fmt.Sprintf("%064x", i), int64(i)); err != nil {
			t.Fatal(err)
		}
	}
	key := fmt.Sprintf("%064x", 8)
	if err := a.Visit(t.Context(), key, 16); err != nil {
		t.Fatal(err)
	}
	v, err = a.Workspace()
	if err != nil || len(v.Recent) != 12 || v.Recent[0].Digest != key || v.Recent[0].At != 16 || v.Recent[11].At != 4 {
		t.Fatal(v, err)
	}
	v.Recent[0].Digest = "path"
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if !errors.Is(a.SetTheme(ctx, "coral"), context.Canceled) || !errors.Is(a.Forget(ctx, key), context.Canceled) {
		t.Fatal("cancelled write")
	}
	if a.SetTheme(t.Context(), "light;") == nil || a.Visit(t.Context(), "path", 12) == nil || a.Visit(t.Context(), key, -1) == nil || a.Visit(t.Context(), strings.Repeat("A", 64), 1) == nil {
		t.Fatal("unchecked values")
	}
	if err := a.Close(); err != nil {
		t.Fatal(err)
	}
	a = openDesktopTest(t, dir)
	if b, e := a.Load(); e != nil || string(b) != `[{"kind":"update"}]` {
		t.Fatal("lost v1", e)
	}
	if v, e := a.db.one("PRAGMA user_version"); e != nil || v != "1" {
		t.Fatal(v, e)
	}
	if v, e := a.Workspace(); e != nil || v.Theme != "obsidian" || v.Recent[0].Digest != key {
		t.Fatal(v, e)
	}
	if err := a.Forget(t.Context(), key); err != nil {
		t.Fatal(err)
	}
	if v, e := LoadWorkspaceBackup(dir); e != nil || len(v.Recent) != 11 || v.Recent[0].At != 15 {
		t.Fatal("forgotten study in backup", v, e)
	}
	if err := a.Close(); err != nil {
		t.Fatal(err)
	}
	if _, e := a.Workspace(); !errors.Is(e, ErrClosed) {
		t.Fatal(e)
	}
	file := filepath.Join(dir, activityName)
	original := []byte("corrupt database")
	if err := os.WriteFile(file, original, 0600); err != nil {
		t.Fatal(err)
	}
	if db, e := OpenActivity(dir); e == nil {
		db.Close()
		t.Fatal("rewrote broken db")
	}
	if v, e := LoadWorkspaceBackup(dir); e != nil || v.Theme != "obsidian" || len(v.Recent) != 11 {
		t.Fatal(v, e)
	}
	if raw, e := os.ReadFile(file); e != nil || !bytes.Equal(raw, original) {
		t.Fatal("rewrote original", e)
	}
	other := t.TempDir()
	backup, e := os.ReadFile(filepath.Join(dir, workspaceBackup))
	if e != nil {
		t.Fatal(e)
	}
	if err := os.WriteFile(filepath.Join(other, workspaceBackup), backup, 0600); err != nil {
		t.Fatal(err)
	}
	if _, e := LoadWorkspaceBackup(other); e == nil {
		t.Fatal("foreign backup")
	}
	if db, e := OpenActivity(other); e == nil {
		db.Close()
		t.Fatal("orphaned backup overwritten")
	}
}

func TestDesktopWorkspaceRejectsNewerState(t *testing.T) {
	dir := t.TempDir()
	a := openDesktopTest(t, dir)
	if err := a.SetTheme(t.Context(), "porcelain"); err != nil {
		t.Fatal(err)
	}
	if err := a.Close(); err != nil {
		t.Fatal(err)
	}
	a = openDesktopTest(t, dir)
	record := makeActivityRecord(a.owner, `{"schema":2,"theme":"coral","recent":[]}`)
	if e := a.db.exec("UPDATE workspace SET body=?,digest=?", record.Body, record.Hash); e != nil {
		t.Fatal(e)
	}
	if _, e := a.Workspace(); e == nil || a.SetTheme(t.Context(), "coral") == nil {
		t.Fatal("overwritten unknown schema")
	}
	if raw, e := a.db.one("SELECT body FROM workspace"); e != nil || raw != record.Body {
		t.Fatal(e)
	}
	if err := a.Save(t.Context(), []byte("[]")); err != nil {
		t.Fatal("history coupled to preferences", err)
	}
	if v, e := LoadWorkspaceBackup(dir); e != nil || v.Theme != "porcelain" {
		t.Fatal(v, e)
	}
}

func TestDesktopWorkspaceConcurrent(t *testing.T) {
	a := openDesktopTest(t, t.TempDir())
	var wg sync.WaitGroup
	for i := 1; i <= 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if e := a.Visit(t.Context(), fmt.Sprintf("%064x", i), int64(i)); e != nil {
				t.Error(e)
			}
			if e := a.SetTheme(t.Context(), "obsidian"); e != nil {
				t.Error(e)
			}
			if e := a.Save(t.Context(), []byte("[]")); e != nil {
				t.Error(e)
			}
		}()
	}
	wg.Wait()
	if w, e := a.Workspace(); e != nil || len(w.Recent) != 8 || w.Theme != "obsidian" {
		t.Fatal(w, e)
	}
}

func TestWorkspaceBackupChecks(t *testing.T) {
	dir := t.TempDir()
	h := openDesktopTest(t, dir)
	if err := h.SetTheme(t.Context(), "obsidian"); err != nil {
		t.Fatal(err)
	}
	if err := h.Close(); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, workspaceBackup)
	b, e := os.ReadFile(path)
	if e != nil {
		t.Fatal(e)
	}
	if err := os.WriteFile(path, bytes.ReplaceAll(b, []byte("obsidian"), []byte("original")), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := LoadWorkspaceBackup(dir); !errors.Is(err, ErrCorrupt) {
		t.Fatal("modified backup", err)
	}
	if err := os.Link(path, filepath.Join(dir, "other")); err != nil {
		t.Fatal(err)
	}
	if _, err := LoadWorkspaceBackup(dir); err == nil {
		t.Fatal("hard linked backup")
	}
	if db, err := OpenActivity(dir); err == nil {
		db.Close()
		t.Fatal("unsafe backup path")
	}
}

func TestDesktopWorkspaceCrash(t *testing.T) {
	if p := os.Getenv("ASKSOLVER_TEST_DESKTOP_CRASH"); p != "" {
		a, err := OpenActivity(p)
		if err != nil {
			t.Fatal(err)
		}
		if e := a.SetTheme(t.Context(), "obsidian"); e != nil {
			t.Fatal(e)
		}
		if e := a.db.exec("BEGIN IMMEDIATE"); e != nil {
			t.Fatal(e)
		}
		if e := a.db.exec("UPDATE workspace SET body='partial'"); e != nil {
			t.Fatal(e)
		}
		os.Exit(19)
	}
	dir := t.TempDir()
	p := exec.CommandContext(t.Context(), os.Args[0], "-test.run=^TestDesktopWorkspaceCrash$")
	p.Env = append(os.Environ(), "ASKSOLVER_TEST_DESKTOP_CRASH="+dir)
	if b, e := p.CombinedOutput(); e == nil || p.ProcessState.ExitCode() != 19 {
		t.Fatal(e, string(b))
	}
	a := openDesktopTest(t, dir)
	if w, e := a.Workspace(); e != nil || w.Theme != "obsidian" {
		t.Fatal(w, e)
	}
}
func TestWorkspaceThemeMigration(t *testing.T) {
	for _, tc := range []struct{ old, want string }{
		{"porcelain", "porcelain"}, {"coral", "coral"}, {"obsidian", "obsidian"},
		{"original", "porcelain"}, {"graphite", "obsidian"}, {"original-night", "obsidian"},
		{"unknown-style", "coral"}, {"", "coral"},
	} {
		t.Run("from_"+tc.old, func(t *testing.T) {
			dir := t.TempDir()
			a := openDesktopTest(t, dir)
			key := strings.Repeat("a", 64)
			if err := a.Visit(t.Context(), key, 1234); err != nil {
				t.Fatal(err)
			}
			if err := a.Save(t.Context(), []byte(`[{"kind":"verify"}]`)); err != nil {
				t.Fatal(err)
			}
			body := fmt.Sprintf(`{"schema":1,"theme":%q,"recent":[{"digest":%q,"at":1234}]}`, tc.old, key)
			old := makeActivityRecord(a.owner, body)
			if e := a.db.exec("UPDATE workspace SET body=?,digest=?", old.Body, old.Hash); e != nil {
				t.Fatal(e)
			}
			got, e := a.Workspace()
			if e != nil || got.Theme != tc.want || len(got.Recent) != 1 || got.Recent[0].Digest != key {
				t.Fatal(got, e)
			}
			if raw, e := a.db.one("SELECT body FROM workspace"); e != nil || raw != body {
				t.Fatal("migration changed source")
			}
			if !ValidTheme(tc.old) && a.SetTheme(t.Context(), tc.old) == nil {
				t.Fatal("legacy write")
			}
			if e := a.Visit(t.Context(), strings.Repeat("b", 64), 3456); e != nil {
				t.Fatal(e)
			}
			if raw, e := a.db.one("SELECT body FROM workspace"); e != nil || !strings.Contains(raw, fmt.Sprintf(`"theme":%q`, tc.old)) {
				t.Fatal("unrelated write changed old choice")
			}
			if err := a.Close(); err != nil {
				t.Fatal(err)
			}
			if w, e := LoadWorkspaceBackup(dir); e != nil || w.Theme != tc.want || len(w.Recent) != 2 {
				t.Fatal("old backup", w, e)
			}
			a = openDesktopTest(t, dir)
			for _, next := range []string{"porcelain", "obsidian", "coral"} {
				if err := a.SetTheme(t.Context(), next); err != nil {
					t.Fatal(err)
				}
				v, e := a.Workspace()
				if e != nil || v.Theme != next || len(v.Recent) != 2 || v.Recent[1].Digest != key || v.Recent[1].At != 1234 {
					t.Fatal(v, e)
				}
			}
			if b, e := a.Load(); e != nil || string(b) != `[{"kind":"verify"}]` {
				t.Fatal("activity altered", e)
			}
		})
	}
}
