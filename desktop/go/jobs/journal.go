package jobs

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"time"
)

// Bound the prototype journal without forgetting old idempotency keys.
// Refuse more work at capacity until the host has a durable receipt store.
const maxReceipts = 256
const maxJournal = 1 << 20

// Open takes an exclusive lock on a private prototype directory. No work
// is re-enqueued at startup, even when a crash occurred before dispatch.
func Open(dir string, l Limits, work Worker) (*Supervisor, error) {
	if !l.valid() || work == nil {
		return nil, ErrBudget
	}
	if !filepath.IsAbs(dir) {
		return nil, ErrJournal
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	lock, err := acquire(filepath.Join(dir, "jobs.lock"))
	if err != nil {
		return nil, ErrJournal
	}
	s := &Supervisor{dir: dir, lock: lock, limits: l, work: work, done: make(chan struct{})}
	if err = s.restore(); err != nil {
		lock.Close()
		return nil, ErrJournal
	}
	return s, nil
}
func (s *Supervisor) restore() error {
	f, err := os.Open(filepath.Join(s.dir, "jobs.v1"))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	b, err := io.ReadAll(io.LimitReader(f, maxJournal+1))
	f.Close()
	if err != nil || len(b) <= sha256.Size || len(b) > maxJournal {
		return ErrJournal
	}
	data := b[sha256.Size:]
	sum := sha256.Sum256(data)
	if !bytes.Equal(sum[:], b[:sha256.Size]) {
		return ErrJournal
	}
	var rows []Snapshot
	if json.Unmarshal(data, &rows) != nil || rows == nil || len(rows) > maxReceipts {
		return ErrJournal
	}
	dirty := false
	for _, snap := range rows {
		r, j := snap.Request, snap.Job
		if !r.valid() || r.JobID != j.ID || r.InputSHA256 != j.InputSHA256 || r.Engine != j.Engine || r.Storage != j.Storage || s.find(r.Identity) != nil {
			return ErrJournal
		}
		switch j.Status {
		case "running":
			snap.Job.Status = "interrupted"
			snap.Job.Reason = "runtime-restarted"
			if j.Phase == "publishing" {
				snap.Job.Status = "recovery"
				snap.Job.Reason = "publication-unconfirmed"
			}
			snap.Job.CanCancel = false
			snap.Revision++
			snap.Job.UpdatedAt = max(j.UpdatedAt, time.Now().UnixMilli())
			dirty = true
		case "saved":
			if j.Output == nil || j.Output.Kind != "study" || !digest.MatchString(j.Output.Key) {
				return ErrJournal
			}
		case "interrupted", "recovery", "cancelled", "failed":
		default:
			return ErrJournal
		}
		if j.Status != "saved" && j.Output != nil {
			return ErrJournal
		}
		s.entries = append(s.entries, &entry{Snapshot: snap, changed: make(chan struct{})})
	}
	if dirty {
		return s.persist()
	}
	return nil
}
func (s *Supervisor) persist() error {
	rows := make([]Snapshot, len(s.entries))
	for i, e := range s.entries {
		rows[i] = e.Snapshot
	}
	data, err := json.Marshal(rows)
	if err != nil || len(data)+sha256.Size > maxJournal {
		return ErrJournal
	}
	sum := sha256.Sum256(data)
	f, err := os.CreateTemp(s.dir, ".jobs-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(append(sum[:], data...))
	if err == nil {
		err = f.Sync()
	}
	closed := f.Close()
	if err != nil {
		return err
	}
	if closed != nil {
		return closed
	}
	return os.Rename(f.Name(), filepath.Join(s.dir, "jobs.v1"))
}

// Persist before the worker starts or crosses the publication barrier.
// Fail closed if the journal is unavailable. Never release the writer lock
// while a protected worker may still be committing.
func (s *Supervisor) record(e *entry) {
	now := max(time.Now().UnixMilli(), e.Job.UpdatedAt)
	if e.Revision == 0 || e.Job.Phase == "running" && e.Revision == 1 || e.Job.Phase == "publishing" && e.Job.Status == "running" {
		e.Job.PhaseStartedAt = now
	}
	e.Job.UpdatedAt = now
	e.Revision++
	close(e.changed)
	e.changed = make(chan struct{})
	if s.fault != nil || s.persist() == nil {
		return
	}
	s.stopped = true
	s.fault = ErrJournal
	for _, v := range s.entries {
		if v.Job.Status != "running" {
			continue
		}
		if v.cancel == nil {
			v.Job.Status = "interrupted"
			v.Job.CanCancel = false
			v.Job.Reason = "journal-unavailable"
		} else if v.Job.CanCancel {
			v.Job.CancelRequested = true
			v.Job.CanCancel = false
			v.cancel()
		}
		close(v.changed)
		v.changed = make(chan struct{})
	}
	s.releaseIfIdle()
}
