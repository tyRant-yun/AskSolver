//go:build windows && amd64

package main

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func crashProfile(t *testing.T, p paths) string {
	t.Helper()
	dir, _, err := newProfile(p)
	if err != nil {
		t.Fatal(err)
	}
	defer dir.Close() // exit without ordinary cleanup
	name := dir.Name()
	if err = os.WriteFile(filepath.Join(name, "cache"), []byte("temporary"), 0600); err != nil {
		t.Fatal(err)
	}
	return name
}

func TestProfileReopen(t *testing.T) {
	p := paths{profiles: t.TempDir(), explicit: true}
	old := crashProfile(t, p)
	// A busy profile cannot be taken over. Retry on the next real launch.
	f, err := os.Open(filepath.Join(old, "cache"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	kept := filepath.Join(p.profiles, ".browser-789")
	if err = os.Mkdir(kept, 0700); err != nil {
		t.Fatal(err)
	}
	other, release, err := newProfile(p)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(old, "cache")); err != nil {
		t.Fatal(err)
	}
	release()
	f.Close()
	p.explicit = false
	_, devClose, err := newProfile(p)
	if err != nil {
		t.Fatal(err)
	}
	devClose()
	if _, err := os.Stat(old); err != nil {
		t.Fatal("development purged another session")
	}
	p.explicit = true
	current, close, err := newProfile(p)
	if err != nil {
		t.Fatal(err)
	}
	close()
	for _, name := range []string{old, other.Name(), current.Name()} {
		if _, err := os.Stat(name); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("profile retained %s: %v", name, err)
		}
	}
	if entries, err := os.ReadDir(p.profiles); err != nil || len(entries) != 1 || entries[0].Name() != filepath.Base(kept) {
		t.Fatalf("unmarked or incomplete cleanup: %v %v", entries, err)
	}
}

func TestProfileReplacement(t *testing.T) {
	p := paths{profiles: t.TempDir(), explicit: true}
	old := crashProfile(t, p)
	if err := os.Rename(old, old+"-retained"); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(old, 0700); err != nil {
		t.Fatal(err)
	}
	// Same spelling, different directory. Even a copied receipt cannot authorize it.
	entries, err := os.ReadDir(old + "-retained")
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		data, err := os.ReadFile(filepath.Join(old+"-retained", entry.Name()))
		if err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(filepath.Join(old, entry.Name()), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	_, cleanup, err := newProfile(p)
	if err != nil {
		t.Fatal(err)
	}
	cleanup()
	for _, name := range []string{old, old + "-retained"} {
		if b, err := os.ReadFile(filepath.Join(name, "cache")); err != nil || string(b) != "temporary" {
			t.Fatalf("profile substitution: %v", err)
		}
	}
}
func TestProfileSubdirectoryLink(t *testing.T) {
	p := paths{profiles: t.TempDir(), explicit: true}
	old := crashProfile(t, p)
	outside := t.TempDir()
	if err := os.WriteFile(filepath.Join(outside, "user"), []byte("preserve"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(old, "link")); err != nil {
		t.Skip(err)
	}
	reapProfiles(p.profiles)
	if b, err := os.ReadFile(filepath.Join(outside, "user")); err != nil || string(b) != "preserve" {
		t.Fatal("external data changed")
	}
	if _, err := os.Stat(old); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("link not unlinked")
	}
}
