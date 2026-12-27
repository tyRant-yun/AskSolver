//go:build windows && amd64 && nativecef && product

package main

import (
	"context"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"asksolver.local/jobs/activity"
	"asksolver.local/launcher/updates"
)

func TestLocalUpdateOwnsItsGrant(t *testing.T) {
	d := &desktop{queue: activity.New(), connected: true, data: t.TempDir(), events: make(chan activity.Event, 4), dirty: make(chan struct{}, 1), budget: newHostBudget(0)}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	finish, err := d.beginUpdate(ctx, cancel, func() int64 { return 1 << 20 })
	if err != nil {
		t.Fatal(err)
	}
	snap := d.snapshot()
	if len(snap.Tasks) != 1 || snap.Tasks[0].Status != "running" || snap.Tasks[0].Kind != "update" || snap.Headroom.HeldRAM == 0 {
		t.Fatal(snap)
	}
	id := snap.Tasks[0].ID
	if d.accept(runtimeEvent{Op: "finish", Request: activity.Request{ID: id}, Status: "succeeded"}) {
		t.Fatal("foreign completion")
	}
	rec := httptest.NewRecorder()
	d.ServeHTTP(rec, httptest.NewRequest("POST", "/_host/desktop", strings.NewReader(`{"op":"cancel","id":"`+id+`"}`)))
	if rec.Code != 200 || ctx.Err() != context.Canceled || d.snapshot().Tasks[0].Status != "cancelling" || d.snapshot().Headroom.HeldRAM == 0 {
		t.Fatal("released before join")
	}
	finish("canceled")
	if d.update != nil || len(d.events) != 0 || d.snapshot().Tasks[0].Status != "cancelled" || d.snapshot().Headroom.HeldRAM != 0 {
		t.Fatal("leaked task or grant")
	}
	d.writers.Wait()
	_, err = d.beginUpdate(t.Context(), cancel, func() int64 { return 1 << 52 })
	var shortage *updates.SpaceError
	if !errors.As(err, &shortage) || shortage.Available >= shortage.Need || d.update != nil || d.snapshot().Tasks[0].Reason != "disk" {
		t.Fatal("disk refusal", err)
	}
	d.writers.Wait()
}

func TestUpdateQueueStop(t *testing.T) {
	for _, fromPanel := range []bool{false, true} {
		d := &desktop{queue: activity.New(), connected: true, data: t.TempDir(), events: make(chan activity.Event, 4), dirty: make(chan struct{}, 1), budget: newHostBudget(0)}
		ram := int64(1)
		req := activity.Request{ID: strings.Repeat("3", 32), Kind: "cpu", Priority: "normal", Budget: &activity.Budget{CPUThreads: activity.Machine(0, "").Threads, MinBytes: 1, MaxBytes: &ram}}
		if err := d.queue.Submit(req, 1); err != nil {
			t.Fatal(err)
		}
		if len(d.queue.Admit(activity.Machine(0, ""), 1)) != 1 {
			t.Fatal("no CPU work")
		}
		ctx, cancel := context.WithCancel(t.Context())
		result := make(chan error, 1)
		go func() { _, e := d.beginUpdate(ctx, cancel, func() int64 { return 1 }); result <- e }()
		select {
		case <-d.dirty:
		case <-time.After(3 * time.Second):
			t.Fatal("no wait")
		}
		row := d.snapshot().Tasks[0]
		if row.Kind != "update" || row.Status != "queued" {
			t.Fatal(row)
		}
		request := func(op string) {
			w := httptest.NewRecorder()
			d.ServeHTTP(w, httptest.NewRequest("POST", "/_host/desktop", strings.NewReader(`{"op":"`+op+`","id":"`+row.ID+`"}`)))
			if w.Code != 200 {
				t.Fatal(w.Code)
			}
		}
		request("pause")
		if fromPanel {
			cancel()
		} else {
			request("cancel")
		}
		select {
		case err := <-result:
			if !errors.Is(err, context.Canceled) {
				t.Fatal(err)
			}
		case <-time.After(3 * time.Second):
			t.Fatal("cancel did not unblock")
		}
		cancel()
		d.writers.Wait()
		if d.update != nil || len(d.events) != 0 || d.snapshot().Tasks[0].Status != "cancelled" {
			t.Fatal("leaked waiting task")
		}
	}
}
