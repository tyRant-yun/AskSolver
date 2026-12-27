//go:build windows && amd64 && nativecef && product

package main

import (
	"context"
	"time"

	"asksolver.local/jobs/activity"
	"asksolver.local/launcher/updates"
)

func (g *gateway) openUpdates(root string) func() {
	var schedule updates.Admission
	if d, ok := g.desktop.(*desktop); ok {
		schedule = d.beginUpdate
	}
	service := updates.NewManaged(root, schedule)
	g.updates = service
	return service.Close
}

// This worker runs inside the host. Only the host may signal completion.
// The updater calls finish after it has closed its files and published or
// discarded its staging directory. Cancellation cannot release a live grant.
func (d *desktop) beginUpdate(ctx context.Context, cancel context.CancelFunc, remaining func() int64) (func(string), error) {
	u := &localUpdate{id: secret()[:32], cancel: cancel, remaining: remaining, wake: make(chan activity.Event, 1)}
	// Streaming hash, one compressor and the authenticated ZIP directory.
	memory := int64(16 << 20)
	req := activity.Request{
		ID: u.id, Kind: "update", Priority: "background", Interruptible: true,
		Budget: &activity.Budget{MinBytes: memory, MaxBytes: &memory, CPUThreads: 1, DiskBytes: remaining()},
	}
	d.mu.Lock()
	now := time.Now().UnixMilli()
	if !d.connected || d.update != nil || d.queue.Submit(req, now) != nil {
		d.mu.Unlock()
		return nil, updates.ErrBusy
	}
	d.update = u
	d.writers.Add(1)
	d.admitLocked(now)
	d.changedLocked()
	d.mu.Unlock()
	var ev activity.Event
	select {
	case ev = <-u.wake:
	case <-ctx.Done():
		d.mu.Lock()
		events, _ := d.queue.Control(u.id, "cancel", time.Now().UnixMilli())
		d.sendLocked(events)
		d.mu.Unlock()
		// Admission may have won the race. Consume its grant and release
		// it through the same completion path as a running cancellation.
		ev = <-u.wake
	}
	release := func(status, reason string) {
		d.mu.Lock()
		now := time.Now().UnixMilli()
		if status != "" {
			d.queue.Finish(u.id, status, reason, now)
		}
		d.update = nil
		if d.connected {
			d.admitLocked(now)
		}
		d.changedLocked()
		d.mu.Unlock()
		d.writers.Done()
	}
	if ev.Action != "start" {
		release("", "")
		switch {
		case ev.Reason == "cancelled":
			return nil, context.Canceled
		case ev.Reason == "disk" && ev.Limit != nil:
			return nil, &updates.SpaceError{Need: ev.Required, Available: ev.Available}
		default:
			return nil, updates.ErrBusy
		}
	}
	return func(phase string) {
		switch phase {
		case "queued":
			release("succeeded", "")
		case "canceled":
			release("cancelled", "")
		case "space":
			release("failed", "disk")
		case "invalid":
			release("failed", "UPDATE_INVALID")
		case "storage":
			release("failed", "UPDATE_STORAGE")
		default:
			release("failed", "UPDATE_DOWNLOAD")
		}
	}, nil
}
