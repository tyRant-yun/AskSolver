//go:build windows && amd64

package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"asksolver.local/jobs/activity"
	"asksolver.local/storage"
)

const schedulingProtocol = "asksolver-scheduler/1"

// Host-owned work never crosses the business pipe. The buffered channel
// carries exactly one admission decision. An abort only cancels the context.
type localUpdate struct {
	id        string
	cancel    context.CancelFunc
	remaining func() int64
	wake      chan activity.Event
}

// Browser commands can control admitted tasks but cannot submit work.
type desktop struct {
	workspace  desktopWorkspace
	recents    chan recentReply
	adapters   func() []string
	windowPID  atomic.Uint32
	picking    sync.Mutex
	budget     hostBudget
	upload     *incomingUpload
	update     *localUpdate
	writers    sync.WaitGroup
	scan       sync.Mutex
	mu         sync.Mutex
	queue      *activity.Queue
	history    string
	connected  bool
	events     chan activity.Event
	dirty      chan struct{}
	cancel     context.CancelFunc
	done       chan struct{}
	job        uintptr
	root, data string
}

type desktopSnapshot struct {
	Adapters     []string           `json:"adapters,omitempty"`
	NativeImport bool               `json:"nativeImport,omitempty"`
	Protocol     string             `json:"protocol"`
	Connected    bool               `json:"connected"`
	History      string             `json:"history"`
	Tasks        []activity.Row     `json:"tasks"`
	Memory       activity.Memory    `json:"memory"`
	Usage        activity.Usage     `json:"usage"`
	Headroom     *activity.Headroom `json:"headroom,omitempty"`
}

type runtimeEvent struct {
	Digest      string              `json:"digest,omitempty"`
	Upload      *uploadClaim        `json:"upload,omitempty"`
	LimitDetail *activity.LockLimit `json:"limitDetail,omitempty"`
	Quote       *activity.Grant     `json:"quote,omitempty"`
	Budget      *activity.Budget    `json:"budget,omitempty"`
	PID         uint32              `json:"pid,omitempty"`
	Op          string              `json:"op"`
	activity.Request
	Status string `json:"status,omitempty"`
	Reason string `json:"reason,omitempty"`
}

// schedulerPipe owns the upgraded request until the reader and writer release
// their session. The desktop's single close path also cancels the HTTP context.
type schedulerPipe struct {
	io.ReadWriteCloser
	end context.CancelFunc
}

func (p schedulerPipe) Close() error {
	p.end()
	return p.ReadWriteCloser.Close()
}

func (b *backend) startDesktop(ctx context.Context, host, root, data string, job uintptr) (*desktop, error) {
	session, end := context.WithCancel(ctx)
	timer := time.AfterFunc(5*time.Second, end)
	established := false
	defer func() {
		timer.Stop()
		if !established {
			end()
		}
	}()
	req, err := http.NewRequestWithContext(session, "GET", "http://"+host+"/_host/scheduler", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Connection", "Upgrade")
	req.Header.Set("Upgrade", schedulingProtocol)
	req.Header.Set("X-Host-Internal", b.key)
	res, err := b.transport.RoundTrip(req)
	if err != nil {
		return nil, err
	}
	wire, ok := res.Body.(io.ReadWriteCloser)
	if !ok || res.StatusCode != 101 || !single(res.Header, "Connection", "Upgrade") || !single(res.Header, "Upgrade", schedulingProtocol) {
		res.Body.Close()
		return nil, errors.New("desktop scheduler refused")
	}
	if !timer.Stop() || session.Err() != nil {
		_ = wire.Close()
		return nil, context.DeadlineExceeded
	}
	d := newDesktop(session, schedulerPipe{wire, end}, data, root, job, b.pid)
	established = true
	return d, nil
}

func newDesktop(parent context.Context, wire io.ReadWriteCloser, data, root string, job uintptr, parentPID int) *desktop {
	ctx, cancel := context.WithCancel(parent)
	d := &desktop{adapters: sync.OnceValue(displayVendors), budget: newHostBudget(parentPID), queue: activity.New(), cancel: cancel, job: job, data: data, root: root, connected: true, history: "offline", events: make(chan activity.Event, 96), dirty: make(chan struct{}, 1), done: make(chan struct{})}
	db, err := storage.OpenActivity(data)
	restore := func(raw []byte, err error) bool {
		var rows []activity.Row
		return err == nil && decodeCommand(raw, &rows) && d.queue.Restore(rows, time.Now().UnixMilli())
	}
	if err == nil && restore(db.Load()) {
		d.history = "ready"
	} else {
		if db != nil {
			_ = db.Close()
			db = nil
		}
		if restore(storage.LoadActivityBackup(data)) {
			d.history = "backup"
		}
	}
	d.workspace = openDesktopWorkspace(db, data)
	d.recents = make(chan recentReply, 1)
	go d.run(ctx, wire, db)
	return d
}

func decodeCommand(raw []byte, out any) bool {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	return decoder.Decode(out) == nil && decoder.Decode(new(any)) == io.EOF
}

func (d *desktop) sendLocked(events []activity.Event) {
	for _, ev := range events {
		if u := d.update; u != nil && u.id == ev.ID {
			if ev.Action == "abort" {
				u.cancel()
			} else {
				u.wake <- ev
			}
			continue
		}
		if ev.Action == "abort" {
			if u := d.upload; u != nil && u.task == ev.ID {
				u.cancel()
			}
		}
		select {
		case d.events <- ev:
		default:
			d.cancel()
			return
		}
	}
}

func (d *desktop) changedLocked() {
	select {
	case d.dirty <- struct{}{}:
	default:
	}
}

func (d *desktop) accept(e runtimeEvent) bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	now := time.Now().UnixMilli()
	if d.update != nil && e.ID == d.update.id || e.Op == "submit" && e.Kind == "update" {
		return false
	}
	switch e.Op {
	case "submit":
		e.Request.Budget = e.Budget
		if err := d.queue.Submit(e.Request, now); err != nil {
			if !errors.Is(err, activity.ErrBusy) {
				return false
			}
			d.sendLocked([]activity.Event{{ID: e.ID, Action: "refuse", Reason: "capacity"}})
			return true
		}
	case "confirm-cpu":
		if e.Quote == nil || !d.queue.ConfirmCPU(e.ID, *e.Quote, now) {
			// A late or invalid quote never grants extra resources.
			return true
		}
	case "upload":
		d.uploadLocked(e.ID, e.Upload)
		return true
	case "track":
		d.trackLocked(e.ID, e.PID)
		return true
	case "cancel":
		ev, _ := d.queue.Control(e.ID, "cancel", now)
		d.sendLocked(ev)
	case "finish":
		if !d.queue.FinishDetail(e.ID, e.Status, e.Reason, e.LimitDetail, now) {
			return false
		}
		d.budget.release(e.ID)
	default:
		return false
	}
	if e.Op == "finish" {
		// Bound reader leases expire after 20 seconds of inactivity. Once
		// they are gone, an idle desktop need not sample indefinitely.
		d.budget.watchUntil = time.Now().Add(21 * time.Second)
	}
	d.admitLocked(now)
	d.changedLocked()
	return true
}

// Keep hot navigation off disk. A queued, long-running or failed request
// survives a crash. CPU/GPU publications have separate authoritative receipts.
func (d *desktop) checkpoint(db *storage.Activity, previous []byte) []byte {
	if db == nil {
		return nil
	}
	d.mu.Lock()
	rows := d.queue.Rows()
	d.mu.Unlock()
	now := time.Now().UnixMilli()
	rows = slices.DeleteFunc(rows, func(r activity.Row) bool {
		if r.Kind == "verify" || r.Kind == "cpu" || r.Kind == "gpu" || r.Kind == "update" || r.Kind == "node-lock" {
			return false
		}
		switch r.Status {
		case "running":
			return now-r.QueuedAt < 750
		case "succeeded", "cancelled":
			return r.UpdatedAt-r.QueuedAt < 750
		}
		return false
	})
	body, e := json.Marshal(rows)
	if e != nil || bytes.Equal(body, previous) {
		return previous
	}
	if err := db.Save(context.Background(), body); err != nil {
		d.mu.Lock()
		d.history = "offline"
		d.mu.Unlock()
		return previous
	}
	d.mu.Lock()
	d.history = "ready"
	d.mu.Unlock()
	return body
}

func (d *desktop) run(ctx context.Context, wire io.ReadWriteCloser, db *storage.Activity) {
	defer close(d.done)
	release := sync.OnceFunc(func() { _ = wire.Close() })
	stop := context.AfterFunc(ctx, release)
	defer stop()
	videoDone := make(chan struct{})
	go func() { defer close(videoDone); d.sampleVideo(ctx) }()
	readDone := make(chan struct{})
	go func() {
		defer close(readDone)
		defer d.cancel()
		in := bufio.NewReaderSize(wire, 2048)
		for {
			b, err := in.ReadSlice('\n')
			if err != nil {
				return
			}
			var e runtimeEvent
			if !decodeCommand(b, &e) {
				return
			}
			switch e.Op {
			case "visit", "recent", "forget":
				if !d.recent(ctx, e) {
					return
				}
			default:
				if e.Digest != "" || !d.accept(e) {
					return
				}
			}
		}
	}()
	var previous []byte
	defer func() {
		d.cancel()
		release()
		<-readDone
		<-videoDone
		d.mu.Lock()
		for id := range d.budget.children {
			d.budget.release(id)
		}
		d.connected = false
		if d.update != nil {
			d.update.cancel()
		}
		if u := d.upload; u != nil {
			u.cancel()
		}
		d.mu.Unlock()
		d.writers.Wait()
		d.mu.Lock()
		d.queue.Interrupt(time.Now().UnixMilli())
		d.mu.Unlock()
		if db != nil {
			d.checkpoint(db, previous)
			if db.Close() != nil {
				d.mu.Lock()
				d.history = "offline"
				d.mu.Unlock()
			}
		}
	}()
	out := json.NewEncoder(wire)
	tick := time.NewTicker(500 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case reply := <-d.recents:
			if out.Encode(reply) != nil {
				return
			}
		case ev := <-d.events:
			if out.Encode(ev) != nil {
				return
			}
		case <-d.dirty:
			previous = d.checkpoint(db, previous)
		case now := <-tick.C:
			d.mu.Lock()
			queued, active := false, false
			for _, r := range d.queue.Rows() {
				queued = queued || r.Status == "queued"
				active = active || r.Status == "running"
				if r.Kind == "verify" && r.Status == "running" {
					if w := d.budget.children[r.ID]; w != nil && w.ReadAdvanced(w.verifyBytes) {
						d.sendLocked([]activity.Event{{ID: r.ID, Action: "verify-read"}})
					}
				}
			}
			if queued {
				d.admitLocked(now.UnixMilli())
			} else if active || now.Before(d.budget.watchUntil) {
				d.reclaimLocked(activity.Machine(d.job, ""), now)
			}
			d.mu.Unlock()
			if queued || active {
				previous = d.checkpoint(db, previous)
			}
		}
	}
}

func (d *desktop) Close() { d.cancel(); <-d.done }

func (d *desktop) snapshot() desktopSnapshot {
	d.mu.Lock()
	s := desktopSnapshot{Protocol: "asksolver.desktop/1", Connected: d.connected, History: d.history, Tasks: d.queue.Rows()}
	m := d.resourcesLocked("")
	s.NativeImport = d.windowPID.Load() != 0
	s.Memory = m.Memory
	s.Headroom = d.queue.Headroom(m)
	d.mu.Unlock()
	s.Usage = activity.JobUsage(d.job)
	if d.adapters != nil {
		s.Adapters = d.adapters()
	}
	return s
}

func (d *desktop) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 512))
	var c struct {
		Op string `json:"op"`
		ID string `json:"id,omitempty"`
	}
	if err != nil || !decodeCommand(raw, &c) {
		http.Error(w, "invalid request", 400)
		return
	}
	switch c.Op {
	case "theme", "set-theme":
		d.workspace.theme(w, r, c.Op, c.ID)
		return
	case "status":
		if c.ID != "" {
			http.Error(w, "invalid request", 400)
			return
		}
	case "diagnose":
		if c.ID != "" {
			http.Error(w, "invalid request", 400)
			return
		}
		if !d.scan.TryLock() {
			http.Error(w, "busy", 409)
			return
		}
		defer d.scan.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(inspectDesktop(r.Context(), d.root, d.data))
		return
	case "pause", "resume", "read", "cancel":
		d.mu.Lock()
		now := time.Now().UnixMilli()
		ev, ok := d.queue.Control(c.ID, c.Op, now)
		if ok {
			d.sendLocked(ev)
			d.admitLocked(now)
			d.changedLocked()
		}
		d.mu.Unlock()
		if !ok {
			http.Error(w, "stale activity", 409)
			return
		}
	default:
		http.Error(w, "invalid request", 400)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(d.snapshot())
}
