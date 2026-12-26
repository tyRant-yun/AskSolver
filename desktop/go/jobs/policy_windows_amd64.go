package jobs

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sync"
	"sync/atomic"
	"time"
)

var (
	ErrPolicyQuery = errors.New("policy: invalid or unavailable selection")
	ErrStale       = errors.New("policy: obsolete selection")
	card           = regexp.MustCompile("^[2-9TJQKA][cdhs]$")
)

// PolicySource binds the original frozen input separately from both hashes
// of the immutable file. Host paths never appear in selection JSON.
type PolicySource struct {
	Identity
	EvaluatorSHA256      string `json:"evaluatorSha256"`
	FileSHA256           string `json:"fileSha256"`
	ManifestSHA256       string `json:"manifestSha256"`
	PhysicalPolicySHA256 string `json:"physicalPolicySha256"`
	GameID               string `json:"gameId"`
}
type Selection struct {
	Identity
	ManifestSHA256 string `json:"manifestSha256"`
	Revision       uint64 `json:"revision"`
	Path           []any  `json:"path"`
	Seat           int    `json:"seat"`
	Hand           string `json:"hand"`
}
type PolicyHand struct {
	Combo     string     `json:"combo"`
	JointMass float64    `json:"jointMass"`
	Blocked   bool       `json:"blocked"`
	Strategy  []float64  `json:"strategy"`
	EV        *float64   `json:"ev"`
	EQ        *float64   `json:"eq"`
	ActionEV  []*float64 `json:"actionEv"`
}
type PolicyNode struct {
	GameID      string     `json:"gameId"`
	Path        []any      `json:"path"`
	Board       []string   `json:"board"`
	Kind        string     `json:"kind"`
	Actor       *int       `json:"actor"`
	Actions     []string   `json:"actions"`
	Frequencies []float64  `json:"frequencies"`
	ValueStatus string     `json:"valueStatus"`
	EV          []*float64 `json:"ev"`
	EQ          []*float64 `json:"eq"`
}
type PolicyView struct {
	Selection       Selection       `json:"selection"`
	Node            PolicyNode      `json:"node"`
	Rows            [2][]PolicyHand `json:"rows"`
	EvaluatorSHA256 string          `json:"evaluatorSha256,omitempty"`
}

type PolicySession struct {
	root, archive            string
	source                   PolicySource
	guard                    *os.File
	budget                   int
	mu                       sync.Mutex
	current                  *Cursor
	revision                 uint64
	closed                   bool
	once                     sync.Once
	closeErr                 error
	strategy, hybrid         *policyPipe
	strategyGate, hybridGate chan struct{}
}

// Cursor is scoped to one UI selection. Its reference cannot be reconstructed
// from a job ID. Both seats share the same physical action path.
type Cursor struct {
	session   *PolicySession
	selection Selection
	ctx       context.Context
	cancel    context.CancelFunc
	pending   atomic.Bool
	visible   atomic.Bool
}

func OpenPolicy(ctx context.Context, root, archive string, source PolicySource, budgetBytes int) (*PolicySession, error) {
	if !filepath.IsAbs(root) || !filepath.IsAbs(archive) || !workspace.MatchString(source.WorkspaceID) || !id.MatchString(source.JobID) || source.Attempt == 0 {
		return nil, ErrIdentity
	}
	for _, d := range []string{source.InputSHA256, source.ManifestSHA256, source.GameID, source.PhysicalPolicySHA256, source.FileSHA256, source.EvaluatorSHA256} {
		if !digest.MatchString(d) {
			return nil, ErrIdentity
		}
	}
	if budgetBytes <= 0 || budgetBytes > 256<<20 {
		return nil, ErrBudget
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	guard, err := holdArchive(archive)
	if err != nil {
		return nil, ErrIdentity
	}
	s := &PolicySession{root: root, archive: archive, guard: guard, source: source, budget: budgetBytes, strategyGate: make(chan struct{}, 1), hybridGate: make(chan struct{}, 1)}
	ok := false
	defer func() {
		if !ok {
			s.Close()
		}
	}()
	sha, _, err := archiveHash(ctx, archive)
	if err != nil {
		return nil, err
	}
	if sha != source.FileSHA256 {
		return nil, ErrIdentity
	}
	s.strategy, err = openPipe(root, archive, source.ManifestSHA256, "strategy", budgetBytes)
	if err != nil {
		return nil, err
	}
	stop := context.AfterFunc(ctx, s.strategy.stop)
	defer stop()
	if err = s.strategy.hello("strategy"); err != nil {
		return nil, err
	}
	var meta struct {
		GameID, AnalysisProfile, SourceKind, StrategyEncoding string
		Provenance                                            struct {
			InputSHA256, PhysicalPolicySHA256 string
			FrozenSource                      struct{ InputSHA256, PolicySHA256, GameID, Backend string }
		}
	}
	if err = s.strategy.exchange(message{"op": "meta"}, &meta); err != nil {
		return nil, err
	}
	f := meta.Provenance.FrozenSource
	if meta.GameID != source.GameID || meta.AnalysisProfile != "fixed-policy-lazy/1" || meta.SourceKind != "cpu-physical-average/2" || meta.StrategyEncoding != "raw-average-fp32" ||
		f.Backend != "cpu" || f.GameID != source.GameID || f.InputSHA256 != source.InputSHA256 || meta.Provenance.InputSHA256 != source.InputSHA256 ||
		f.PolicySHA256 != source.PhysicalPolicySHA256 || meta.Provenance.PhysicalPolicySHA256 != source.PhysicalPolicySHA256 {
		return nil, ErrIdentity
	}
	if !stop() || ctx.Err() != nil {
		return nil, ctx.Err()
	}
	ok = true
	return s, nil
}

func (s *PolicySession) Close() error {
	s.once.Do(func() {
		s.mu.Lock()
		s.closed = true
		if s.current != nil {
			s.current.cancel()
		}
		s.mu.Unlock()
		s.strategyGate <- struct{}{}
		s.hybridGate <- struct{}{}
		s.closeErr = errors.Join(s.strategy.close(), s.hybrid.close(), s.guard.Close())
		<-s.hybridGate
		<-s.strategyGate
	})
	return s.closeErr
}

func validHand(combo string) bool {
	return len(combo) == 4 && card.MatchString(combo[:2]) && card.MatchString(combo[2:]) && combo[:2] != combo[2:]
}

func (s *PolicySession) Select(q Selection) (*Cursor, error) {
	if q.Identity != s.source.Identity || q.ManifestSHA256 != s.source.ManifestSHA256 {
		return nil, ErrIdentity
	}
	if q.Seat < 0 || q.Seat > 1 || !validHand(q.Hand) || len(q.Path) > 24 || q.Path == nil || q.Revision > 1<<53-1 {
		return nil, ErrPolicyQuery
	}
	q.Path = slices.Clone(q.Path)
	for i, raw := range q.Path {
		switch v := raw.(type) {
		case string:
			if !card.MatchString(v) {
				return nil, ErrPolicyQuery
			}
		case int:
			if v < 0 || v > 65535 {
				return nil, ErrPolicyQuery
			}
		case float64:
			if !(v >= 0 && v <= 65535) || math.Trunc(v) != v {
				return nil, ErrPolicyQuery
			}
			q.Path[i] = int(v)
		default:
			return nil, ErrPolicyQuery
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil, ErrClosed
	}
	if q.Revision <= s.revision {
		return nil, ErrStale
	}
	if s.current != nil {
		s.current.cancel()
	}
	ctx, cancel := context.WithCancel(context.Background())
	c := &Cursor{session: s, selection: q, ctx: ctx, cancel: cancel}
	s.revision = q.Revision
	s.current = c
	return c, nil
}
func (c *Cursor) Current() bool       { return c.ctx.Err() == nil }
func (c *Cursor) ValuesPending() bool { return c.pending.Load() }
func (c *Cursor) Cancel()             { c.cancel() }

type message map[string]any
type rangeReply struct {
	Node       PolicyNode
	Seat       *int
	Rows       []PolicyHand
	Evaluation *struct{ Method, ArchiveSHA256, EvaluatorSHA256 string }
}

func pathKey(path []any) string { b, _ := json.Marshal(path); return string(b) }

func probabilities(v []float64, n int) bool {
	if len(v) != n {
		return false
	}
	sum := 0.0
	for _, p := range v {
		if p < 0 || p > 1 {
			return false
		}
		sum += p
	}
	return math.Abs(sum-1) < 1e-7
}

// Only decision nodes with valid physical hands are exposed in this slice.
func (c *Cursor) validate(r rangeReply, seat int, evaluator string) error {
	q := c.selection
	n := r.Node
	values := evaluator != ""
	if r.Seat == nil || *r.Seat != seat || n.GameID != c.session.source.GameID || pathKey(n.Path) != pathKey(q.Path) {
		return ErrIdentity
	}
	if n.Kind != "decision" || n.Actor == nil || (*n.Actor != 0 && *n.Actor != 1) {
		return ErrPolicyQuery
	}
	if !probabilities(n.Frequencies, len(n.Actions)) || len(n.EV) != 2 || len(n.EQ) != 2 {
		return ErrIdentity
	}
	if values {
		if n.ValueStatus != "ready" || r.Evaluation == nil || r.Evaluation.Method != "fixed-subtree-native/1" || r.Evaluation.ArchiveSHA256 != q.ManifestSHA256 || r.Evaluation.EvaluatorSHA256 != evaluator {
			return ErrIdentity
		}
	} else if n.ValueStatus != "deferred" || r.Evaluation != nil {
		return ErrIdentity
	}
	for i := range n.EV {
		if !values && (n.EV[i] != nil || n.EQ[i] != nil) {
			return ErrIdentity
		}
		if !validEQ(n.EQ[i]) {
			return ErrIdentity
		}
	}
	found := false
	seen := map[string]bool{}
	for _, row := range r.Rows {
		if !validHand(row.Combo) || seen[row.Combo] || row.JointMass < 0 || row.Blocked && row.JointMass > 0 || !validEQ(row.EQ) {
			return ErrIdentity
		}
		seen[row.Combo] = true
		if row.Combo == q.Hand {
			found = true
		}
		if seat == *n.Actor && !row.Blocked && !probabilities(row.Strategy, len(n.Actions)) {
			return ErrIdentity
		}
		if seat != *n.Actor && (row.Strategy != nil || row.ActionEV != nil) {
			return ErrIdentity
		}
		if !values && (row.EV != nil || row.EQ != nil || row.ActionEV != nil) {
			return ErrIdentity
		}
		if values && row.JointMass > 0 {
			if row.EV == nil || n.EV[seat] == nil || n.EQ[seat] != nil && row.EQ == nil {
				return ErrIdentity
			}
			if seat == *n.Actor && (len(row.ActionEV) != len(n.Actions) || slices.Contains(row.ActionEV, nil)) {
				return ErrIdentity
			}
		}
	}
	if seat == q.Seat && !found {
		return ErrPolicyQuery
	}
	return nil
}
func validEQ(v *float64) bool { return v == nil || (*v >= -1e-7 && *v <= 1+1e-7) }

func (c *Cursor) Strategy(ctx context.Context) (PolicyView, error) { return c.read(ctx, false) }
func (c *Cursor) Values(ctx context.Context) (PolicyView, error)   { return c.read(ctx, true) }

func (c *Cursor) read(ctx context.Context, values bool) (PolicyView, error) {
	s := c.session
	gate := s.strategyGate
	if values {
		gate = s.hybridGate
	}
	select {
	case <-ctx.Done():
		return PolicyView{}, ctx.Err()
	case <-c.ctx.Done():
		return PolicyView{}, ErrStale
	case gate <- struct{}{}:
	}
	defer func() { <-gate }()
	if !c.Current() {
		return PolicyView{}, ErrStale
	}
	if err := ctx.Err(); err != nil {
		return PolicyView{}, err
	}
	if values && !c.visible.Load() {
		return PolicyView{}, ErrPolicyQuery
	}
	q := c.selection
	q.Path = slices.Clone(q.Path)
	view := PolicyView{Selection: q}
	var pair [2]rangeReply
	var err error
	if values {
		ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
		defer cancel()
		view.EvaluatorSHA256, err = c.metrics(ctx, &pair)
	} else {
		for seat := range pair {
			if !c.Current() || ctx.Err() != nil {
				break
			}
			err = s.strategy.exchange(message{"op": "range", "path": q.Path, "seat": seat}, &pair[seat])
			if err != nil {
				break
			}
		}
	}
	if !c.Current() {
		return PolicyView{}, ErrStale
	}
	if err != nil {
		return PolicyView{}, err
	}
	if err = ctx.Err(); err != nil {
		return PolicyView{}, err
	}
	for seat, r := range pair {
		if err = c.validate(r, seat, view.EvaluatorSHA256); err != nil {
			return PolicyView{}, err
		}
		view.Rows[seat] = r.Rows
	}
	view.Node = pair[0].Node
	a, _ := json.Marshal(view.Node)
	b, _ := json.Marshal(pair[1].Node)
	if string(a) != string(b) {
		return PolicyView{}, ErrIdentity
	}
	if !c.Current() {
		return PolicyView{}, ErrStale
	}
	c.visible.Store(true)
	return view, nil
}
