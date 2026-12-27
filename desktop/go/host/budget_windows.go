//go:build windows && amd64

package main

import (
	"context"
	"strconv"
	"strings"
	"syscall"
	"time"

	"asksolver.local/jobs/activity"
)

type desktopWorker struct {
	*activity.Worker
	verifyBytes int64
}

// Only dedicated children created by the authenticated Node PID are eligible
// for credit. Shared readers, CEF and other programs are already reflected in
// the machine sample. A fast exit or an unsupported counter gets no credit.
type hostBudget struct {
	parent     int
	children   map[string]*desktopWorker
	request    chan struct{}
	sampling   bool
	sampledAt  time.Time
	watchUntil time.Time
	lastTrim   time.Time
	video      map[int]int64
}

func newHostBudget(parent int) hostBudget {
	return hostBudget{parent: parent, children: make(map[string]*desktopWorker), request: make(chan struct{}, 1)}
}

func (d *desktop) trackLocked(id string, pid uint32) {
	if d.budget.children[id] != nil || !d.queue.Trackable(id) {
		return
	}
	for _, w := range d.budget.children {
		if w.PID() == pid {
			return
		}
	}
	w, e := activity.Track(d.job, d.budget.parent, pid)
	if e == nil {
		// The runtime can only bind the dedicated verifier after closing
		// and authenticating the newly written candidate's file identity.
		n := d.queue.BeginVerification(id)
		if n != 0 {
			w.ReadAdvanced(n)
		}
		d.budget.children[id] = &desktopWorker{Worker: w, verifyBytes: n}
	}
}

func (b *hostBudget) release(id string) {
	if w := b.children[id]; w != nil {
		_ = w.Close()
		delete(b.children, id)
	}
}

func (d *desktop) resourcesLocked(volume string) activity.Resources {
	m := activity.Machine(d.job, volume)
	if len(d.budget.children) > 0 {
		m.Workers = make(map[string]activity.Charge, len(d.budget.children))
		for id, w := range d.budget.children {
			m.Workers[id] = w.Charge()
		}
	}
	return m
}

func (d *desktop) admitLocked(now int64) {
	if u := d.update; u != nil {
		d.queue.UpdateRemaining(u.id, u.remaining())
	}
	disk, gpu := d.queue.Samples()
	volume := ""
	if disk {
		volume = d.data
	}
	m := d.resourcesLocked(volume)
	if gpu {
		if time.Since(d.budget.sampledAt) <= 1500*time.Millisecond {
			m.VRAM = d.budget.video
		} else if !d.budget.sampling {
			d.budget.sampling = true
			d.budget.request <- struct{}{}
		}
	}
	d.sendLocked(d.queue.Admit(m, now))
	d.reclaimLocked(m, time.Now())
}

// Check again after a conflicting task, wake or external allocation. Leave
// time for the previous request's worker to exit before retrying. A trim is
// never counted as available bytes: admission needs a fresh OS sample.
func (d *desktop) reclaimLocked(m activity.Resources, now time.Time) {
	if !d.queue.MemoryPressure(m) || now.Sub(d.budget.lastTrim) < 2*time.Second {
		return
	}
	d.budget.lastTrim = now
	d.sendLocked([]activity.Event{{Action: "trim"}})
}

// The GPU probe can block on the driver. Keep it off the pipe and queue lock.
// No allocation or context creation, and never substitute another device.
func (d *desktop) sampleVideo(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-d.budget.request:
			out := readNVIDIA(ctx, syscall.NewLazyDLL("kernel32.dll"), "index,memory.free")
			video := deviceFree(out)
			d.mu.Lock()
			d.budget.video = video
			d.budget.sampledAt = time.Now()
			d.budget.sampling = false
			d.admitLocked(d.budget.sampledAt.UnixMilli())
			d.changedLocked()
			d.mu.Unlock()
		}
	}
}

// NVML indices, not ordinal positions after filtering malformed rows. The
// native solver's CUDA + NVML preflight remains the final allocation check.
func deviceFree(raw string) map[int]int64 {
	if len(raw) > 8192 {
		return nil
	}
	found := map[int]int64{}
	for _, row := range strings.Split(strings.TrimSpace(raw), "\n") {
		k, v, ok := strings.Cut(row, ",")
		if !ok {
			return nil
		}
		index, err := strconv.ParseUint(strings.TrimSpace(k), 10, 8)
		if err != nil {
			return nil
		}
		if _, dup := found[int(index)]; dup {
			return nil
		}
		free, err := strconv.ParseUint(strings.TrimSpace(v), 10, 31)
		if err != nil {
			return nil
		}
		found[int(index)] = int64(free) << 20
	}
	return found
}
