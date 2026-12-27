//go:build windows && amd64 && !pack

package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
)

// retire receives a snapshot taken after a successful health confirmation.
// Only the now-displaced rollback slot is eligible. Never enumerate versions
// to infer ownership: failed builds and repair quarantines are evidence.
func (s installation) retire(ctx context.Context, wire string) {
	old, err := authenticate(s.key, wire)
	if err != nil {
		return
	}
	for _, current := range []string{s.Active, s.Previous, s.Highest} {
		keep, e := authenticate(s.key, current)
		if e != nil || keep.Sequence <= old.Sequence || keep.ZIPHash == old.ZIPHash {
			return
		}
	}
	dir := filepath.Dir(s.app(old))
	parent := filepath.Dir(dir)
	if plain(parent, true) != nil || plain(dir, true) != nil || ctx.Err() != nil {
		return
	}
	holding, err := os.MkdirTemp(parent, ".retiring-")
	if err != nil {
		return
	}
	defer os.Remove(holding)
	target := filepath.Join(holding, "old")
	if os.Rename(dir, target) != nil {
		return
	}
	verified := false
	defer func() {
		// Restore unverified trees in place. Never overwrite a new occupant.
		if !verified {
			if _, e := os.Lstat(dir); os.IsNotExist(e) {
				_ = os.Rename(target, dir)
			}
		}
	}()
	if plain(target, true) != nil {
		return
	}
	children, err := os.ReadDir(target)
	if err != nil || len(children) != 1 || children[0].Name() != "app" {
		return
	}
	app := filepath.Join(target, "app")
	var names []string
	got, err := inventoryNames(ctx, app, nil, nil, &names)
	if err != nil || got != old.Tree || ctx.Err() != nil {
		return
	}
	root, err := os.OpenRoot(target)
	if err != nil {
		return
	}
	defer os.Remove(target)
	defer root.Close()
	// The signed walk included every directory and rejected all hard links
	// and reparse points. Remove only those exact names, children first.
	// New or locked files leave a private remnant; never force a deletion.
	verified = true
	for i := len(names) - 1; i >= 0; i-- {
		name := filepath.FromSlash(strings.TrimSuffix(names[i], "/"))
		if root.Remove(filepath.Join("app", name)) != nil {
			return
		}
	}
	_ = root.Remove("app")
}
