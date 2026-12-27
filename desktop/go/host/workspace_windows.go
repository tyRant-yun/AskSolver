//go:build windows && amd64

package main

import (
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"time"

	"asksolver.local/storage"
)

// The session's owner and fallback are immutable after start. The database
// serializes writes with receipts. Only the runtime reader touches visitFailed.
type desktopWorkspace struct {
	db          *storage.Activity
	backup      *storage.Workspace
	visitFailed bool
}

func openDesktopWorkspace(db *storage.Activity, data string) desktopWorkspace {
	if db != nil {
		if _, e := db.Workspace(); e == nil {
			return desktopWorkspace{db: db}
		}
	}
	if v, e := storage.LoadWorkspaceBackup(data); e == nil {
		return desktopWorkspace{backup: &v}
	}
	return desktopWorkspace{}
}

func (s *desktopWorkspace) read() (storage.Workspace, string) {
	if s.db != nil {
		if w, e := s.db.Workspace(); e == nil {
			return w, "ready"
		}
	} else if s.backup != nil {
		return *s.backup, "backup"
	}
	return storage.Workspace{Theme: "coral", Recent: []storage.Recent{}}, "offline"
}

// The renderer can access appearance, never an unfiltered navigation history.
func (s *desktopWorkspace) theme(w http.ResponseWriter, r *http.Request, op, value string) {
	if op == "theme" && value != "" || op == "set-theme" && !storage.ValidTheme(value) {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}
	var v storage.Workspace
	var mode string
	if op == "set-theme" {
		if s.db == nil || s.db.SetTheme(r.Context(), value) != nil {
			http.Error(w, "preferences unavailable", http.StatusConflict)
			return
		}
		// Acknowledge this commit, even if another window changes the preference
		// before this response is consumed.
		v.Theme, mode = value, "ready"
	} else {
		v, mode = s.read()
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(struct {
		Mode  string `json:"mode"`
		Theme string `json:"theme"`
	}{mode, v.Theme})
}

type recentReply struct {
	ID      string           `json:"id"`
	Action  string           `json:"action"`
	Mode    string           `json:"mode"`
	Entries []storage.Recent `json:"entries"`
}

var (
	recentID     = regexp.MustCompile("^[0-9a-f]{32}$")
	recentDigest = regexp.MustCompile("^[0-9a-f]{64}$")
)

// Frames arrive in request order on the authenticated private business pipe.
// Keep SQLite and backpressure outside the scheduler mutex. Visits are one-way
// and sent only after the policy response. List and removal always get an ack.
func (d *desktop) recent(ctx context.Context, e runtimeEvent) bool {
	if !recentID.MatchString(e.ID) || e.Op == "recent" && e.Digest != "" || e.Op != "recent" && !recentDigest.MatchString(e.Digest) {
		return false
	}
	s := &d.workspace
	if e.Op == "visit" {
		if s.db != nil {
			s.visitFailed = s.db.Visit(ctx, e.Digest, time.Now().UnixMilli()) != nil
		}
		return true
	}
	failed := e.Op == "forget" && s.db != nil && s.db.Forget(ctx, e.Digest) != nil
	v, mode := s.read()
	if s.visitFailed || failed {
		v.Recent = []storage.Recent{}
		mode = "offline"
	}
	select {
	case d.recents <- recentReply{e.ID, "recent", mode, v.Recent}:
		return true
	case <-ctx.Done():
		return false
	}
}
