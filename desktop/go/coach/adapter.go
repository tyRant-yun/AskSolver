package coach

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"
)

// StudyTurn is assembled by the host from the authenticated current view,
// never an old transcript. StudyID in Identity is the manifest digest;
// ArchiveSHA256 covers the file bytes. IntentSHA256 binds the approved
// question, assumptions and profile without saving the original text.
type StudyTurn struct {
	Turn
	WorkspaceID, ArchiveSHA256, EvaluatorSHA256, IntentSHA256, Panel string
	Selection                                                        *Selection
	ParentAttempt                                                    string
}
type Selection struct {
	Seat  int
	Board []string
	Combo string
}

// Journal is scoped to a private host namespace. Create must be durable and
// exclusive across processes. An existing or ambiguous reservation is spent.
type Journal interface {
	Create(key string, data []byte) error
	Load(key string) ([]byte, error)
}

// Directory implements a local prototype journal in an existing, host-owned
// private directory. Its filenames are digests, never user or model text.
type Directory struct{ *os.Root }

func (d Directory) Create(key string, data []byte) error {
	if !hexID.MatchString(key) || len(data) > 1024 {
		return errDenied
	}
	f, err := d.OpenFile(key, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if errors.Is(err, os.ErrExist) {
		return ErrBusy
	}
	if err != nil {
		return err
	}
	// Fail closed even if interrupted between create and sync. Never overwrite
	// or remove an uncertain reservation on behalf of a retry.
	if _, err = f.Write(data); err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err != nil {
		return err
	}
	return closeErr
}
func (d Directory) Load(key string) ([]byte, error) {
	if !hexID.MatchString(key) {
		return nil, errDenied
	}
	f, err := d.Open(key)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, 1025))
	if len(b) > 1024 {
		return nil, errMismatch
	}
	return b, err
}

// Adapter owns one foreground Session. The host owns the journal lifetime,
// source authentication and fresh permission checks via Ports.Allowed.
type Adapter struct {
	Session
	Journal Journal
	preview *slot // guarded by Session.mu
}

func (a *Adapter) clearPreview() {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.preview != nil {
		a.preview.cancel(errStale)
		a.preview = nil
	}
}

func (a *Adapter) Invalidate() {
	a.clearPreview()
	a.Session.Invalidate()
}

type checkpoint struct {
	Binding  string `json:"binding"`
	Expires  int64  `json:"expires"`
	Continue bool   `json:"continue"`
}

type recovery struct {
	journal                    Journal
	binding, parent, evaluator string
}

func key(kind, id string) string {
	return digest([]byte("coach/1/" + kind + "/" + strings.ToLower(id)))
}

func bind(j Journal, t StudyTurn, s scope) (*recovery, error) {
	if j == nil || t.Panel != "strategy" || t.WorkspaceID == "" || len(t.WorkspaceID) > 256 || !hexID.MatchString(t.ArchiveSHA256) ||
		!hexID.MatchString(t.IntentSHA256) || !hexID.MatchString(t.EvaluatorSHA256) ||
		s.identity["archiveKind"] != "policy-lossless-1" || s.identity["valueAvailability"] != "deferred" ||
		s.identity["evaluatorSha256"] != nil || t.ParentAttempt != "" && !uuid.MatchString(t.ParentAttempt) {
		return nil, errDenied
	}
	if sel := t.Selection; sel != nil {
		if sel.Seat != s.seat || sel.Combo == "" && len(sel.Board) == 0 ||
			sel.Combo != "" && !s.sameHand(sel.Combo) || sel.Board != nil && !slices.Equal(sel.Board, s.board) {
			return nil, errMismatch
		}
	}
	// The new view revision and child attempt are intentionally transient.
	// Every durable input, including selection presence and value permission,
	// must match. No answer, hole cards, path, prompt or tool reply is stored.
	b, err := json.Marshal([]any{"coach-binding/1", t.WorkspaceID, t.Conversation, t.IntentSHA256, t.Protocol,
		t.AuthorizationScopeSHA256, t.ArchiveSHA256, t.EvaluatorSHA256, s.identity, t.Combo, t.Selection, t.RequireValues})
	if err != nil {
		return nil, errMismatch
	}
	return &recovery{j, digest(b), t.ParentAttempt, t.EvaluatorSHA256}, nil
}

// Bind expiry, mode and source key too: copying or corrupting a record must
// not promote a completed turn to a fresh paid continuation.
func (h *recovery) seal(id string, c checkpoint) string {
	b, _ := json.Marshal([]any{h.binding, id, c.Expires, c.Continue})
	return digest(b)
}
func (h *recovery) validate(resume bool) error {
	if h.parent == "" {
		return errStale
	}
	b, err := h.journal.Load(key("source", h.parent))
	var c checkpoint
	now := time.Now().Unix()
	if err != nil || json.Unmarshal(b, &c) != nil || c.Binding != h.seal(h.parent, c) || c.Expires <= now || c.Expires > now+86400 || resume && !c.Continue {
		return errStale
	}
	return nil
}
func (h *recovery) reserve(t Turn) error {
	if h.parent != "" {
		if err := h.validate(true); err != nil {
			return err
		}
	}
	for _, k := range []string{key("turn", t.Turn), key("attempt", t.Attempt)} {
		if err := h.journal.Create(k, []byte("1")); err != nil {
			return err
		}
	}
	if h.parent != "" {
		return h.journal.Create(key("consumed", h.parent), []byte("1"))
	}
	return nil
}

func (h *recovery) remember(r *run, t termination) (bool, error) {
	if h == nil || t.state == "cancelled" || t.state == "failed" || t.failure == "provider-protocol" || t.code == "INFORMATION_RESTRICTED" || t.code == "EVIDENCE_MISMATCH" {
		return false, nil
	}
	// Only a real, verified combo read can be revisited. In particular a
	// strategy read is not permission to synthesize missing EV or equity.
	if !slices.ContainsFunc(r.verified, func(q Query) bool { return q.Operation == "combo.inspect" }) {
		return false, nil
	}
	resume := t.state != "complete" && (!r.RequireValues || r.ready)
	c := checkpoint{"", time.Now().Add(24 * time.Hour).Unix(), resume}
	c.Binding = h.seal(r.Attempt, c)
	b, _ := json.Marshal(c)
	err := h.journal.Create(key("source", r.Attempt), b)
	return resume && err == nil, err
}

func (s scope) freshCombo(values bool) Query {
	input := s.ref(true)
	if values {
		input["includeValues"] = true
	}
	b, _ := json.Marshal(input)
	return Query{Operation: "combo.inspect", Input: b, IncludeValues: values}
}

// Reopen rechecks the locator and returns a new strategy-only projection.
// It never calls Next, never consumes a retry, and cannot surface old EV/EQ.
// Supply the previous attempt as ParentAttempt and a freshly bound StudyTurn.
func (a *Adapter) Reopen(ctx context.Context, t StudyTurn, p Ports) (Reply, error) {
	ctx, cancel := context.WithCancelCause(ctx)
	preview := &slot{t.Turn.Turn, t.Attempt, cancel}
	a.mu.Lock()
	if a.preview != nil {
		a.preview.cancel(errStale)
	}
	a.preview = preview
	a.mu.Unlock()
	defer func() {
		cancel(nil)
		a.mu.Lock()
		if a.preview == preview {
			a.preview = nil
		}
		a.mu.Unlock()
	}()
	s, err := freeze(t.Turn)
	if err != nil || ctx.Err() != nil || p.Allowed == nil || p.Read == nil || !p.Allowed(ctx) {
		return Reply{}, errDenied
	}
	h, err := bind(a.Journal, t, s)
	if err != nil {
		return Reply{}, err
	}
	if err = h.validate(false); err != nil {
		return Reply{}, err
	}
	s.evaluator = h.evaluator
	q := s.freshCombo(false)
	if ctx.Err() != nil || !p.Allowed(ctx) {
		return Reply{}, errRevoked
	}
	data, err := p.Read(ctx, q)
	if err != nil {
		return Reply{}, errTool
	}
	if ctx.Err() != nil || !p.Allowed(ctx) {
		return Reply{}, errRevoked
	}
	f, err := s.verify(q, data)
	if err != nil {
		return Reply{}, err
	}
	if ctx.Err() != nil || !p.Allowed(ctx) {
		return Reply{}, errRevoked
	}
	return f.reply(q), nil
}

// Run accepts a new explicit request. A child has to reserve its parent
// once, re-read the selected hand and pass verification before Next.
func (a *Adapter) Run(ctx context.Context, w http.ResponseWriter, t StudyTurn, p Ports) (Report, error) {
	a.clearPreview()
	return a.Session.run(ctx, w, t.Turn, p, func(s scope) (*recovery, error) {
		h, err := bind(a.Journal, t, s)
		if err != nil {
			return nil, err
		}
		return h, h.reserve(t.Turn)
	})
}
