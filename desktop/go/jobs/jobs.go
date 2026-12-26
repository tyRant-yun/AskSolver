// Package jobs supervises trusted local workers. It owns no product data.
package jobs

import (
	"context"
	"errors"
	"os"
	"regexp"
	"sort"
	"sync"
	"time"
)

var (
	ErrClosed    = errors.New("jobs: admission closed")
	ErrBudget    = errors.New("jobs: resource limit")
	ErrIdentity  = errors.New("jobs: invalid or stale identity")
	ErrConflict  = errors.New("jobs: conflicting submission")
	ErrProtected = errors.New("jobs: publication protected")
	ErrJournal   = errors.New("jobs: journal unavailable")
	id           = regexp.MustCompile("^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$")
	digest       = regexp.MustCompile("^[a-f0-9]{64}$")
	workspace    = regexp.MustCompile("^[A-Za-z0-9_-]{1,96}$")
)

type Identity struct {
	WorkspaceID string `json:"workspaceId"`
	JobID       string `json:"jobId"`
	Attempt     uint32 `json:"attempt"`
	InputSHA256 string `json:"inputSha256"`
}

type Request struct {
	Identity
	Engine    string `json:"engine"`
	Storage   string `json:"storage"`
	Threads   int    `json:"threads"`
	MemoryMiB int    `json:"memoryMiB"`
	VRAMMiB   int    `json:"vramMiB"`
}

func (r Request) valid() bool {
	switch r.Storage {
	case "policy", "full", "standard", "compact", "rlp":
	default:
		return false
	}
	return workspace.MatchString(r.WorkspaceID) && id.MatchString(r.JobID) && digest.MatchString(r.InputSHA256) && r.Attempt > 0 &&
		r.Threads > 0 && r.MemoryMiB > 0 && (r.Engine == "cpu" && r.VRAMMiB == 0 || r.Engine == "gpu" && r.VRAMMiB > 0)
}

// Row is the strict computeJob projection. Queue is a phase, not another status.
// This slice only returns references to studies, never raw GPU sources.
type Row struct {
	ID              string `json:"id"`
	Engine          string `json:"engine"`
	InputSHA256     string `json:"inputSha256"`
	Storage         string `json:"storage"`
	Status          string `json:"status"`
	StartedAt       int64  `json:"startedAt"`
	UpdatedAt       int64  `json:"updatedAt"`
	Phase           string `json:"phase"`
	PhaseStartedAt  int64  `json:"phaseStartedAt"`
	CanCancel       bool   `json:"canCancel"`
	CancelRequested bool   `json:"cancelRequested"`
	Reason          string `json:"reason,omitempty"`
	Output          *Study `json:"output,omitempty"`
}
type Study struct {
	Kind string `json:"kind"`
	Key  string `json:"key"`
}
type Reply struct {
	Jobs []Row `json:"jobs"`
}

type Snapshot struct {
	Request  Request `json:"request"`
	Revision uint64  `json:"revision"`
	Forced   bool    `json:"forced"`
	Job      Row     `json:"job"`
}

func (s Snapshot) clone() Snapshot {
	if s.Job.Output != nil {
		out := *s.Job.Output
		s.Job.Output = &out
	}
	return s
}

type Limits struct {
	Threads, ReserveThreads int
	MemoryMiB, ReserveMiB   int
	VRAMMiB                 int // one simulated device per supervisor
	MaxActive               int // queued + executing, across all workspaces
}

func (l Limits) valid() bool {
	return l.ReserveThreads >= 1 && l.Threads > l.ReserveThreads && l.ReserveMiB >= 1 && l.MemoryMiB > l.ReserveMiB && l.VRAMMiB >= 0 && l.MaxActive >= 1 && l.MaxActive <= 12
}
func (l Limits) fits(r Request) bool {
	return r.Threads <= l.Threads-l.ReserveThreads && r.MemoryMiB <= l.MemoryMiB-l.ReserveMiB && r.VRAMMiB <= l.VRAMMiB
}

// Worker must drain/reap before returning and obey ctx until protect succeeds.
// protect is the irreversible boundary. Never start publishing if it fails.
type Worker func(ctx context.Context, r Request, protect func() error) (Outcome, error)
type Outcome struct {
	StudyKey string
	Forced   bool
}

type entry struct {
	Snapshot
	cancel  context.CancelFunc
	changed chan struct{}
}

type Supervisor struct {
	mu      sync.Mutex
	limits  Limits
	work    Worker
	entries []*entry // creation order, bounded; includes idempotency receipts
	dir     string
	lock    *os.File
	stopped bool
	fault   error
	done    chan struct{}
}

func (s *Supervisor) find(k Identity) *entry {
	for i := len(s.entries) - 1; i >= 0; i-- {
		e := s.entries[i]
		if e.Request.Identity == k {
			return e
		}
	}
	return nil
}

// Submit's context bounds admission, not the lifetime of a durable request.
func (s *Supervisor) Submit(ctx context.Context, r Request) (Snapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return Snapshot{}, err
	}
	if !r.valid() {
		return Snapshot{}, ErrIdentity
	}
	active := 0
	var prev *entry
	for _, e := range s.entries {
		if e.Request.Identity == r.Identity {
			if e.Request != r {
				return Snapshot{}, ErrConflict
			}
			return e.clone(), s.fault
		}
		if e.Request.WorkspaceID == r.WorkspaceID && e.Request.JobID == r.JobID {
			prev = e
		}
		if e.Job.Status == "running" {
			active++
		}
	}
	if s.stopped {
		return Snapshot{}, ErrClosed
	}
	if prev == nil {
		if r.Attempt != 1 {
			return Snapshot{}, ErrIdentity
		}
	} else {
		prior := prev.Request
		prior.Attempt++
		if prior != r || (prev.Job.Status != "failed" && prev.Job.Status != "cancelled" && prev.Job.Status != "interrupted") {
			return Snapshot{}, ErrConflict
		}
	}
	if active >= s.limits.MaxActive || len(s.entries) >= maxReceipts || !s.limits.fits(r) {
		return Snapshot{}, ErrBudget
	}
	now := time.Now().UnixMilli()
	row := Row{ID: r.JobID, Engine: r.Engine, InputSHA256: r.InputSHA256, Storage: r.Storage, Status: "running", Phase: "queued", StartedAt: now, UpdatedAt: now, PhaseStartedAt: now, CanCancel: true}
	e := &entry{Snapshot: Snapshot{Request: r, Job: row}, changed: make(chan struct{})}
	s.entries = append(s.entries, e)
	s.record(e)
	s.dispatch()
	return e.clone(), s.fault
}
func (s *Supervisor) Get(k Identity) (Snapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	e := s.find(k)
	if e == nil {
		return Snapshot{}, ErrIdentity
	}
	return e.clone(), s.fault
}

// List returns the most recent attempt per job ID in one workspace.
func (s *Supervisor) List(workspaceID string) Reply {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := Reply{Jobs: []Row{}}
	seen := map[string]bool{}
	for i := len(s.entries) - 1; i >= 0; i-- {
		e := s.entries[i]
		if e.Request.WorkspaceID != workspaceID || seen[e.Job.ID] {
			continue
		}
		seen[e.Job.ID] = true
		out.Jobs = append(out.Jobs, e.clone().Job)
	}
	sort.SliceStable(out.Jobs, func(i, j int) bool { return out.Jobs[i].Status == "running" && out.Jobs[j].Status != "running" })
	out.Jobs = out.Jobs[:min(12, len(out.Jobs))]
	return out
}

// Watch long-polls a coalesced snapshot. Terminal receipts always replay,
// even if the subscriber disconnects or falls behind. No subscriber queue.
func (s *Supervisor) Watch(ctx context.Context, k Identity, after uint64) (Snapshot, error) {
	for {
		s.mu.Lock()
		e := s.find(k)
		if e == nil {
			s.mu.Unlock()
			return Snapshot{}, ErrIdentity
		}
		if e.Revision > after || e.Job.Status != "running" || s.fault != nil {
			snap, err := e.clone(), s.fault
			s.mu.Unlock()
			return snap, err
		}
		change := e.changed
		s.mu.Unlock()
		select {
		case <-ctx.Done():
			return Snapshot{}, ctx.Err()
		case <-change:
		}
	}
}

func (s *Supervisor) Cancel(k Identity) (Snapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	e := s.find(k)
	if e == nil {
		return Snapshot{}, ErrIdentity
	}
	if e.Job.Status == "running" && e.Job.Phase == "publishing" {
		return e.clone(), ErrProtected
	}
	s.cancel(e)
	// Removing a blocked FIFO head can admit a smaller successor immediately.
	s.dispatch()
	return e.clone(), s.fault
}
func (s *Supervisor) cancel(e *entry) {
	if e.Job.Status != "running" || !e.Job.CanCancel {
		return
	}
	e.Job.CancelRequested = true
	e.Job.CanCancel = false
	if e.cancel == nil {
		e.Job.Status = "cancelled"
	} else {
		e.cancel()
	}
	s.record(e)
}

// Caller holds mu. Never overlap jobs of one engine or let background work
// spend the interactive reservation. FIFO per engine, across workspaces.
func (s *Supervisor) dispatch() {
	if s.stopped {
		return
	}
	left := s.limits
	busy := map[string]bool{}
	for _, e := range s.entries {
		if e.cancel != nil {
			busy[e.Request.Engine] = true
			left.Threads -= e.Request.Threads
			left.MemoryMiB -= e.Request.MemoryMiB
		}
	}
	for _, e := range s.entries {
		r := e.Request
		if e.Job.Status != "running" || busy[r.Engine] {
			continue
		}
		busy[r.Engine] = true
		if !left.fits(r) {
			continue
		}
		left.Threads -= r.Threads
		left.MemoryMiB -= r.MemoryMiB
		e.Job.Phase = "running"
		s.record(e)
		if s.stopped {
			return
		}
		ctx, cancel := context.WithCancel(context.Background())
		e.cancel = cancel
		go s.execute(ctx, e, r)
	}
}

func (s *Supervisor) protect(ctx context.Context, e *entry) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if ctx.Err() != nil || e.Job.Status != "running" {
		return context.Canceled
	}
	if e.Job.Phase == "publishing" {
		return s.fault
	}
	e.Job.Phase = "publishing"
	e.Job.CanCancel = false
	s.record(e)
	return s.fault
}
func (s *Supervisor) execute(ctx context.Context, e *entry, r Request) {
	var result Outcome
	var err error
	defer func() {
		panicked := recover() != nil
		s.mu.Lock()
		defer s.mu.Unlock()
		e.cancel()
		e.cancel = nil
		e.Job.CanCancel = false
		e.Forced = result.Forced
		switch {
		case e.Job.CancelRequested:
			e.Job.Status = "cancelled"
		case panicked || err != nil || result.Forced || !digest.MatchString(result.StudyKey):
			e.Job.Status = "failed"
			e.Job.Reason = "worker-failed"
			if e.Job.Phase == "publishing" {
				e.Job.Status = "recovery"
				e.Job.Reason = "publication-unconfirmed"
			}
		default:
			e.Job.Status = "saved"
			e.Job.Output = &Study{Kind: "study", Key: result.StudyKey}
		}
		s.record(e)
		s.dispatch()
		s.releaseIfIdle()
	}()
	if err = ctx.Err(); err == nil {
		result, err = s.work(ctx, r, func() error { return s.protect(ctx, e) })
	}
}

// Close stops admission before cancelling anything. Deadlines only bound the
// caller's wait: publication retains its lock until the worker actually exits.
func (s *Supervisor) Close(ctx context.Context) error {
	s.mu.Lock()
	s.stopped = true
	for _, e := range s.entries {
		s.cancel(e)
	}
	s.releaseIfIdle()
	s.mu.Unlock()
	select {
	case <-s.done:
		return s.fault
	case <-ctx.Done():
		return ctx.Err()
	}
}
func (s *Supervisor) releaseIfIdle() {
	if !s.stopped || s.lock == nil {
		return
	}
	for _, e := range s.entries {
		if e.cancel != nil {
			return
		}
	}
	s.lock.Close()
	s.lock = nil
	close(s.done)
}
