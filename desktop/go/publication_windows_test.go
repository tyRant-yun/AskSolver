//go:build windows && amd64

package integration_test

import (
	"bytes"
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"asksolver.local/jobs"
	"asksolver.local/storage"
)

// Exercise the handoff from a cancelled run to its replacement. There is
// deliberately no solver here. A synthetic archive makes the two sides of the
// durable publication boundary observable without timers or training.
func TestRetryAndReopen(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	root := t.TempDir()
	dataDir, journal := filepath.Join(root, "data"), filepath.Join(root, "queue")
	const ws = "public-study"
	db, err := storage.Create(ctx, dataDir, ws)
	must(err)
	defer db.Close()
	m := storage.Manifest{InputSHA256: storage.Digest([]byte("input")), EngineSHA256: storage.Digest([]byte("fixture"))}
	raw := append(m.SyntheticHeader(), bytes.Repeat([]byte{42}, storage.PageSize)...)
	m.ArchiveBytes, m.SHA256 = int64(len(raw)), storage.Digest(raw)
	req := jobs.Request{Identity: jobs.Identity{WorkspaceID: ws, JobID: "02d5aa14-a6c3-456a-a847-91d92e46b314", Attempt: 1, InputSHA256: m.InputSHA256}, Engine: "cpu", Storage: "policy", Threads: 1, MemoryMiB: 32}
	staged := make(chan string)
	proceed := make(chan struct{})
	worker := func(run context.Context, r jobs.Request, protect func() error) (jobs.Outcome, error) {
		ticket, e := db.Stage(run, m, bytes.NewReader(raw))
		if e != nil {
			return jobs.Outcome{}, e
		}
		select {
		case staged <- ticket:
		case <-ctx.Done():
			return jobs.Outcome{}, ctx.Err()
		}
		select {
		case <-run.Done():
			return jobs.Outcome{}, errors.Join(run.Err(), db.Discard(ctx, ticket))
		case <-ctx.Done():
			return jobs.Outcome{}, ctx.Err()
		case <-proceed:
		}
		if e = protect(); e != nil {
			return jobs.Outcome{}, e
		}
		select {
		case <-ctx.Done():
			return jobs.Outcome{}, ctx.Err()
		case <-proceed:
		}
		return jobs.Outcome{StudyKey: m.SHA256}, db.Publish(run, ticket, m)
	}
	limits := jobs.Limits{Threads: 2, ReserveThreads: 1, MemoryMiB: 64, ReserveMiB: 32, MaxActive: 2}
	pool, err := jobs.Open(journal, limits, worker)
	must(err)
	defer func() { cancel(); pool.Close(context.Background()) }()
	wait := func(k jobs.Identity, expected string) {
		t.Helper()
		var rev uint64
		for {
			event, e := pool.Watch(ctx, k, rev)
			must(e)
			if event.Job.Status == expected || event.Job.Phase == expected && event.Job.Status == "running" {
				return
			}
			if event.Job.Status != "running" {
				t.Fatalf("expected %s, got %+v", expected, event.Job)
			}
			rev = event.Revision
		}
	}
	start := func() string {
		t.Helper()
		_, e := pool.Submit(ctx, req)
		must(e)
		select {
		case id := <-staged:
			return id
		case <-ctx.Done():
			t.Fatal(ctx.Err())
			return ""
		}
	}
	advance := func() {
		t.Helper()
		select {
		case proceed <- struct{}{}:
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
	}
	first := req.Identity
	start()
	_, err = pool.Cancel(first)
	must(err)
	wait(first, "cancelled")
	pending, err := db.Pending(ctx, "", 10)
	must(err)
	if len(pending) != 0 {
		t.Fatal("cancel left unpublished data")
	}
	req.Attempt++
	ticket := start()
	old, err := pool.Cancel(first)
	must(err)
	if old.Job.Status != "cancelled" {
		t.Fatal("stale cancel changed the retry")
	}
	advance()
	wait(req.Identity, "publishing")
	if _, err = pool.Cancel(req.Identity); !errors.Is(err, jobs.ErrProtected) {
		t.Fatalf("unprotected publication: %v", err)
	}
	if _, err = db.ReadPage(ctx, ticket, m, 0); !errors.Is(err, storage.ErrUnavailable) {
		t.Fatalf("early visibility: %v", err)
	}
	advance()
	wait(req.Identity, "saved")
	must(pool.Close(ctx))
	must(db.Close())

	reopened, err := storage.Open(ctx, dataDir, ws)
	must(err)
	defer reopened.Close()
	recovered, err := jobs.Open(journal, limits, worker)
	must(err)
	defer recovered.Close(ctx)
	snap, err := recovered.Get(req.Identity)
	must(err)
	id, err := reopened.FindPublished(ctx, m)
	must(err)
	if id != ticket || snap.Job.Status != "saved" || snap.Job.Output == nil || snap.Job.Output.Key != m.SHA256 {
		t.Fatal("journal and published store disagree")
	}
	page, err := reopened.ReadPage(ctx, id, m, 1)
	must(err)
	if !bytes.Equal(page, raw[storage.PageSize:]) {
		t.Fatal("wrong bytes after reopen")
	}
}
