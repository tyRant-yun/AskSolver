//go:build windows && amd64

package storage

import (
	"context"
	"encoding/json"
	"path/filepath"
	"slices"
)

const (
	workspaceSuffix  = ".workspace.backup"
	maxWorkspaceBody = 4096
	workspaceBackup  = activityName + workspaceSuffix
	recentCount      = 12 // One panel of shortcuts, not a catalog or a limit on studies.
)

// Recent is a navigation hint. Resolve the digest against the current catalog
// and current permissions before displaying it. Never persist a path or title.
type Recent struct {
	Digest string `json:"digest"`
	At     int64  `json:"at"`
}

// Workspace is an independent snapshot of desktop preferences and history.
// It has no authority over publication receipts, training or study contents.
type Workspace struct {
	Schema int      `json:"schema"`
	Theme  string   `json:"theme"`
	Recent []Recent `json:"recent"`
}

// ValidTheme accepts only stable current desktop identifiers for writes.
func ValidTheme(s string) bool {
	switch s {
	case "porcelain", "obsidian", "coral":
		return true
	default:
		return false
	}
}

// Normalize only when reading outside the store. An unrelated visit or
// receipt write must not convert a legacy choice or replace a newer one.
func (w Workspace) display() Workspace {
	switch w.Theme {
	case "original":
		w.Theme = "porcelain"
	case "graphite", "original-night":
		w.Theme = "obsidian"
	default:
		if !ValidTheme(w.Theme) {
			w.Theme = "coral"
		}
	}
	return w
}

func validVisit(v Recent) bool {
	return digestPattern.MatchString(v.Digest) && v.At > 0 && v.At <= 1<<53-1
}

func (r activityRecord) workspace(owner string) (Workspace, error) {
	if r.Owner != owner {
		return Workspace{}, ErrWorkspace
	}
	var v Workspace
	if len(r.Body) > maxWorkspaceBody || r != makeActivityRecord(owner, r.Body) || json.Unmarshal([]byte(r.Body), &v) != nil ||
		v.Schema != 1 || v.Recent == nil || len(v.Recent) > recentCount {
		return Workspace{}, ErrCorrupt
	}
	// This is a private, versioned encoding. Refuse unknown or duplicate fields.
	b, e := json.Marshal(v)
	if e != nil || string(b) != r.Body {
		return Workspace{}, ErrCorrupt
	}
	seen := make(map[string]bool, len(v.Recent))
	for _, item := range v.Recent {
		if !validVisit(item) || seen[item.Digest] {
			return Workspace{}, ErrCorrupt
		}
		seen[item.Digest] = true
	}
	return v, nil
}

// A rollback host must still be able to read and write its own activity table.
// Upgrade in one transaction only after checking the existing database owner.
func (h *Activity) initWorkspace() error {
	count, err := h.db.one("SELECT count(*) FROM sqlite_master WHERE name='workspace'")
	if err != nil || count != "0" {
		return err
	}
	if found, e := activityFile(filepath.Join(h.dir, workspaceBackup)); e != nil || found {
		return ErrCorrupt
	}
	if err := h.db.exec("BEGIN IMMEDIATE"); err != nil {
		return err
	}
	committed := false
	defer func() {
		if !committed {
			_ = h.db.exec("ROLLBACK")
		}
	}()
	if err := h.db.exec("CREATE TABLE workspace (id INTEGER PRIMARY KEY CHECK(id=1), owner TEXT NOT NULL, body TEXT NOT NULL, digest TEXT NOT NULL)"); err != nil {
		return err
	}
	b, err := json.Marshal(Workspace{Schema: 1, Theme: "coral", Recent: []Recent{}})
	if err != nil {
		return err
	}
	r := makeActivityRecord(h.owner, string(b))
	if err := h.db.exec("INSERT INTO workspace VALUES(1,?,?,?)", r.Owner, r.Body, r.Hash); err != nil {
		return err
	}
	if err := h.db.exec("COMMIT"); err != nil {
		return err
	}
	committed = true
	return nil
}

func (h *Activity) workspace() (Workspace, error) {
	if h.db == nil {
		return Workspace{}, ErrClosed
	}
	if err := h.initWorkspace(); err != nil {
		return Workspace{}, err
	}
	rows, err := h.db.query("SELECT owner,body,digest FROM workspace WHERE id=1 LIMIT 2")
	if err != nil {
		return Workspace{}, err
	}
	if len(rows) != 1 || len(rows[0]) != 3 {
		return Workspace{}, ErrCorrupt
	}
	r := rows[0]
	return (activityRecord{r[0], r[1], r[2]}).workspace(h.owner)
}

// Workspace returns a checked copy, performing the additive migration on first use.
func (h *Activity) Workspace() (Workspace, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	v, e := h.workspace()
	if e != nil {
		return Workspace{}, e
	}
	return v.display(), nil
}

func (h *Activity) editWorkspace(ctx context.Context, edit func(*Workspace) bool, forget bool) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return err
	}
	v, err := h.workspace()
	if err != nil {
		return err
	}
	if edit(&v) {
		body, err := json.Marshal(v)
		if err != nil {
			return err
		}
		if len(body) > maxWorkspaceBody {
			return ErrInvalid
		}
		record := makeActivityRecord(h.owner, string(body))
		if err = h.replace(ctx, "UPDATE workspace SET body=?,digest=? WHERE id=1 AND owner=?", record); err != nil {
			return err
		}
		h.workspaceDirty = true
	}
	// Explicit removal also replaces the recovery copy before acknowledging.
	// After a backup failure a retry may only need to complete this second step.
	if forget {
		return h.backupWorkspace()
	}
	return nil
}

// SetTheme changes only the theme. Concurrent visits cannot be lost.
func (h *Activity) SetTheme(ctx context.Context, theme string) error {
	if !ValidTheme(theme) {
		return ErrInvalid
	}
	return h.editWorkspace(ctx, func(w *Workspace) bool {
		if w.Theme == theme {
			return false
		}
		w.Theme = theme
		return true
	}, false)
}

// Visit records the server-approved order, independent of wall clock changes.
func (h *Activity) Visit(ctx context.Context, digest string, at int64) error {
	item := Recent{digest, at}
	if !validVisit(item) {
		return ErrInvalid
	}
	return h.editWorkspace(ctx, func(w *Workspace) bool {
		if len(w.Recent) > 0 && w.Recent[0] == item {
			return false
		}
		items := slices.DeleteFunc(w.Recent, func(v Recent) bool { return v.Digest == digest })
		w.Recent = append([]Recent{item}, items[:min(recentCount-1, len(items))]...)
		return true
	}, false)
}

// Forget removes a shortcut only. It never opens or removes study files.
func (h *Activity) Forget(ctx context.Context, digest string) error {
	if !digestPattern.MatchString(digest) {
		return ErrInvalid
	}
	return h.editWorkspace(ctx, func(w *Workspace) bool {
		n := len(w.Recent)
		w.Recent = slices.DeleteFunc(w.Recent, func(v Recent) bool { return v.Digest == digest })
		return n != len(w.Recent)
	}, true)
}

func (h *Activity) backupWorkspace() error {
	v, e := h.workspace()
	if e != nil {
		return e
	}
	if ok, e := activityFile(filepath.Join(h.dir, workspaceBackup)); e != nil {
		return e
	} else if ok {
		if _, e := LoadWorkspaceBackup(h.dir); e != nil {
			return e
		}
	}
	b, e := json.Marshal(v)
	if e != nil {
		return e
	}
	if err := h.writeBackup(workspaceBackup, b); err != nil {
		return err
	}
	h.workspaceDirty = false
	return nil
}

// LoadWorkspaceBackup checks ownership, digest and schema. The host may show
// the result read-only, without silently restoring a broken database.
func LoadWorkspaceBackup(dir string) (Workspace, error) {
	r, owner, err := readBackup(dir, workspaceBackup)
	if err != nil {
		return Workspace{}, err
	}
	v, e := r.workspace(owner)
	if e != nil {
		return Workspace{}, e
	}
	return v.display(), nil
}
