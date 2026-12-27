//go:build windows && amd64 && !pack

package main

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestRetireOnlyVerifiedSupersededBuilds(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 3072)
	must(t, err)
	ctx := context.Background()
	root := t.TempDir()
	must(t, os.Mkdir(filepath.Join(root, "versions"), 0700))
	s := installation{root: root, key: &key.PublicKey}
	versions := map[int]string{}
	add := func(n int, fail bool) {
		t.Helper()
		p, e := offline(s.key, update(t, key, n))
		must(t, e)
		versions[n] = filepath.Dir(s.app(p.release))
		must(t, s.stage(ctx, nil, p))
		must(t, p.file.Close())
		old := s.Active
		warned := false
		must(t, s.activate(ctx, nil, p.Wire, func(exe string, ready func() error) error {
			if fail && filepath.Dir(exe) == s.app(p.release) {
				return notReady
			}
			return ready()
		}, func() { warned = true }))
		if warned != fail || (fail && old != s.Active) || (!fail && s.Active != p.Wire) {
			t.Fatal("wrong health decision")
		}
	}
	kept := func(n int) {
		t.Helper()
		if _, e := os.Stat(filepath.Join(versions[n], "app", "AskSolver.exe")); e != nil {
			t.Fatalf("lost build %d", n)
		}
	}
	add(1, false)
	add(2, false)
	add(3, true)
	kept(1)
	kept(2)
	kept(3)
	add(4, false)
	if _, e := os.Lstat(versions[1]); !errors.Is(e, os.ErrNotExist) {
		t.Fatal("retained exact obsolete tree")
	}
	kept(2)
	kept(3)
	kept(4)
	// A user's additional file outside app, a changed file inside app
	// and a hard link must each prevent removal of the entire old tree.
	extra := filepath.Join(versions[2], "backup.txt")
	must(t, os.WriteFile(extra, []byte("extra"), 0600))
	add(5, false)
	kept(2)
	changed := filepath.Join(versions[4], "app", "AskSolver.exe")
	must(t, os.WriteFile(changed, []byte("changed"), 0600))
	add(6, false)
	kept(4)
	link := filepath.Join(root, "outside")
	must(t, os.Link(filepath.Join(versions[5], "app", "AskSolver.exe"), link))
	add(7, false)
	kept(5)
	kept(6)
	kept(7)
	for path, value := range map[string]string{extra: "extra", changed: "changed", link: "test-host-5"} {
		actual, e := os.ReadFile(path)
		must(t, e)
		if string(actual) != value {
			t.Fatal("modified foreign data")
		}
	}
	if _, e := s.checked(ctx, s.Active); e != nil {
		t.Fatal(e)
	}
	if _, e := s.checked(ctx, s.Previous); e != nil {
		t.Fatal(e)
	}
}
