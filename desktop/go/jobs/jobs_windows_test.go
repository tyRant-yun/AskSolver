package jobs

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

var limits = Limits{Threads: 4, ReserveThreads: 1, MemoryMiB: 1024, ReserveMiB: 256, VRAMMiB: 1024, MaxActive: 6}

func request(i int) Request {
	return Request{Identity: Identity{WorkspaceID: "alpha", JobID: fmt.Sprintf("00000000-0000-4000-8000-%012d", i), InputSHA256: strings.Repeat("a", 64), Attempt: 1}, Threads: 1, MemoryMiB: 256, Engine: "cpu", Storage: "full"}
}
func gpu(i int) Request { r := request(i); r.Engine = "gpu"; r.VRAMMiB = 1024; return r }
func check(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
func within(t *testing.T) context.Context {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	t.Cleanup(cancel)
	return ctx
}
func openTest(t *testing.T, dir string, worker Worker) *Supervisor {
	t.Helper()
	s, err := Open(dir, limits, worker)
	check(t, err)
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		check(t, s.Close(ctx))
	})
	return s
}
func submit(t *testing.T, s *Supervisor, r Request) Snapshot {
	t.Helper()
	e, err := s.Submit(t.Context(), r)
	check(t, err)
	return e
}
func terminal(t *testing.T, s *Supervisor, k Identity, want string) Snapshot {
	t.Helper()
	var rev uint64
	ctx := within(t)
	for {
		e, err := s.Watch(ctx, k, rev)
		check(t, err)
		if e.Revision <= rev {
			t.Fatal("non-monotonic revision")
		}
		if e.Job.Status != "running" {
			if e.Job.Status != want || e.Job.CanCancel || (e.Job.Output != nil) != (want == "saved") {
				t.Fatalf("unexpected terminal %+v", e)
			}
			return e
		}
		rev = e.Revision
	}
}

func TestQueueIdentityAndReservations(t *testing.T) {
	started := make(chan Request, 8)
	worker := func(ctx context.Context, r Request, _ func() error) (Outcome, error) {
		started <- r
		<-ctx.Done()
		return Outcome{}, ctx.Err()
	}
	dir := t.TempDir()
	s := openTest(t, dir, worker)
	if _, err := Open(dir, limits, worker); !errors.Is(err, ErrJournal) {
		t.Fatal("second writer")
	}
	ctx := within(t)
	next := func(r Request) {
		t.Helper()
		select {
		case got := <-started:
			if r != got {
				t.Fatalf("unexpected launch %+v", got)
			}
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
	}
	for _, r := range []Request{request(9), request(10), gpu(11)} {
		switch r.JobID[len(r.JobID)-1] {
		case '9':
			r.Threads = 4
		case '0':
			r.MemoryMiB = 769
		default:
			r.VRAMMiB++
		}
		if _, err := s.Submit(ctx, r); !errors.Is(err, ErrBudget) {
			t.Fatal("reservation bypass")
		}
	}
	a, b, c := gpu(1), gpu(2), gpu(3)
	b.WorkspaceID = "beta"
	c.WorkspaceID = "gamma"
	submit(t, s, a)
	next(a)
	if submit(t, s, b).Job.Phase != "queued" || submit(t, s, c).Job.Phase != "queued" {
		t.Fatal("GPU overlap")
	}
	d := request(4)
	d.Threads = 3
	if submit(t, s, d).Job.Phase != "queued" {
		t.Fatal("shared CPU quota")
	}
	if submit(t, s, b).Revision != 1 {
		t.Fatal("duplicate queued")
	}
	altered := b
	altered.MemoryMiB++
	if _, err := s.Submit(ctx, altered); !errors.Is(err, ErrConflict) {
		t.Fatal("conflicting duplicate")
	}
	for _, k := range []Identity{{"beta", a.JobID, 1, a.InputSHA256}, {"alpha", a.JobID, 2, a.InputSHA256}, {"alpha", a.JobID, 1, b.JobID}} {
		if _, err := s.Cancel(k); !errors.Is(err, ErrIdentity) {
			t.Fatal("foreign cancel")
		}
	}
	_, err := s.Cancel(b.Identity)
	check(t, err)
	old := terminal(t, s, b.Identity, "cancelled")
	b.Attempt++
	submit(t, s, b)
	replay, err := s.Cancel(old.Request.Identity)
	check(t, err)
	if replay.Revision != old.Revision {
		t.Fatal("stale cancellation")
	}
	_, err = s.Cancel(a.Identity)
	check(t, err)
	next(c)
	_, err = s.Cancel(c.Identity)
	check(t, err)
	next(d)
	_, err = s.Cancel(d.Identity)
	check(t, err)
	next(b)
	check(t, s.Close(ctx))
	terminal(t, s, b.Identity, "cancelled")
	if len(started) != 0 || len(s.List("beta").Jobs) != 1 {
		t.Fatal("duplicate start or projection")
	}
	if _, err = s.Submit(ctx, request(7)); !errors.Is(err, ErrClosed) {
		t.Fatal("accepted after shutdown")
	}
}

func TestProtectedCloseAndReplay(t *testing.T) {
	ready := make(chan struct{})
	release := make(chan struct{})
	dir := t.TempDir()
	worker := func(ctx context.Context, r Request, protect func() error) (Outcome, error) {
		if err := protect(); err != nil {
			return Outcome{}, err
		}
		close(ready)
		select {
		case <-ctx.Done():
			return Outcome{}, ctx.Err()
		case <-release:
			return Outcome{StudyKey: r.InputSHA256}, nil
		}
	}
	s := openTest(t, dir, worker)
	r := request(1)
	submit(t, s, r)
	ctx := within(t)
	select {
	case <-ready:
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	queued := request(2)
	submit(t, s, queued)
	e, err := s.Cancel(r.Identity)
	if !errors.Is(err, ErrProtected) || e.Job.CanCancel || e.Job.CancelRequested {
		t.Fatal("protected cancel")
	}
	stop, cancel := context.WithCancel(ctx)
	cancel()
	if !errors.Is(s.Close(stop), context.Canceled) {
		t.Fatal("premature shutdown")
	}
	terminal(t, s, queued.Identity, "cancelled")
	close(release)
	check(t, s.Close(ctx))
	end := terminal(t, s, r.Identity, "saved")
	end.Job.Output.Key = "changed"
	s2 := openTest(t, dir, worker)
	got := submit(t, s2, r)
	if got.Job.Output == nil || got.Job.Output.Key != r.InputSHA256 {
		t.Fatal("terminal not durable")
	}
	replay, err := s2.Watch(ctx, r.Identity, got.Revision)
	check(t, err)
	if replay.Revision != got.Revision || replay.Job.Status != "saved" {
		t.Fatal("lost terminal")
	}
	check(t, s2.Close(ctx))
	check(t, os.WriteFile(filepath.Join(dir, "jobs.v1"), []byte("truncated"), 0600))
	if _, err := Open(dir, limits, worker); !errors.Is(err, ErrJournal) {
		t.Fatal("forgotten receipts")
	}
}

func TestCancelBlockedHead(t *testing.T) {
	s := openTest(t, t.TempDir(), func(ctx context.Context, _ Request, _ func() error) (Outcome, error) {
		<-ctx.Done()
		return Outcome{}, ctx.Err()
	})
	cpu := request(1)
	cpu.Threads = 2
	submit(t, s, cpu)
	head, small := gpu(2), gpu(3)
	head.Threads = 2 // with CPU running only one thread is available
	if submit(t, s, head).Job.Phase != "queued" || submit(t, s, small).Job.Phase != "queued" {
		t.Fatal("bypassed FIFO")
	}
	_, err := s.Cancel(head.Identity)
	check(t, err)
	got, err := s.Get(small.Identity)
	check(t, err)
	if got.Job.Phase != "running" {
		t.Fatal("eligible successor still waits for unrelated CPU job")
	}
}
