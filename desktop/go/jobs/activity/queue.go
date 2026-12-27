// Package activity schedules desktop operations after domain authorization.
// The host serializes events, persists bounded receipts and owns the transport.
// No user input, command line, archive path or result payload crosses this API.
package activity

import (
	"errors"
	"regexp"
	"slices"
)

const (
	maxActive  = 32
	maxHistory = 48
	maxWaitMS  = 8000
)

var (
	idPattern  = regexp.MustCompile("^[0-9a-f]{32}$")
	ErrInvalid = errors.New("invalid activity")
	ErrBusy    = errors.New("activity queue full")
)

// Request identifies a single attempt within this host's locked workspace.
// ReserveBytes is incremental commit, never an evaluator limit or a file size.
type Request struct {
	Budget        *Budget `json:"-"`
	ID            string  `json:"id"`
	Kind          string  `json:"kind"`
	Priority      string  `json:"priority"`
	ReserveBytes  int64   `json:"reserveBytes"`
	Interruptible bool    `json:"interruptible"`
	After         string  `json:"after,omitempty"`
}

func (r Request) valid() bool {
	if !idPattern.MatchString(r.ID) || r.ReserveBytes < 0 || r.ReserveBytes > maxBytes || r.Budget != nil && (!r.Budget.valid() || r.ReserveBytes != 0) || r.After != "" && (!idPattern.MatchString(r.After) || r.After == r.ID) {
		return false
	}
	if b := r.Budget; b != nil && b.ClaimDisk && (r.Kind != "cpu" || b.DiskBytes == 0 || b.VRAMBytes != 0) {
		return false
	}
	switch r.Kind {
	case "cpu", "gpu", "policy", "equity", "values", "node-lock", "research", "practice", "verify", "update":
	default:
		return false
	}
	return r.Priority == "interactive" || r.Priority == "normal" || r.Priority == "background"
}

// Row is the public receipt. Cancellation is not terminal until Finish.
type Row struct {
	Request
	LimitDetail *LockLimit `json:"limitDetail,omitempty"`
	Limit       *Limit     `json:"limit,omitempty"`
	grant       *Grant
	confirmed   bool
	waitSince   int64
	Status      string `json:"status"`
	Reason      string `json:"reason,omitempty"`
	QueuedAt    int64  `json:"queuedAt"`
	StartedAt   int64  `json:"startedAt,omitempty"`
	UpdatedAt   int64  `json:"updatedAt"`
	Read        bool   `json:"read"`
}

func (r Row) live() bool {
	switch r.Status {
	case "queued", "paused", "running", "cancelling":
		return true
	}
	return false
}

// Keep native evidence codes distinct. Do not log or project raw exceptions.
func SafeReason(s string) string {
	switch s {
	case "", "ram", "commit", "process-commit", "job-commit", "ceiling", "reservation", "disk", "vram", "cpu", "sample", "capacity", "dependency", "restart", "worker", "protected", "offline",
		"LOCK_INVALID", "LOCK_UNAVAILABLE", "REFERENCE_REQUIRED", "STALE_PREVIEW",
		"LOCK_LIMIT", "VALUE_RESOURCE_LIMIT", "VALUE_LIMIT_WORKSPACE", "VALUE_LIMIT_GROUP_CELLS", "VALUE_LIMIT_TOTAL_CELLS", "VALUE_LIMIT_FRONTIER", "VALUE_LIMIT_HOST", "VALUE_LIMIT_RESULT", "VALUE_ALLOCATION_FAILED", "VALUE_HOST_SAMPLE_FAILED", "VALUE_READ_FAILED",
		"POLICY_VALUE_TIMEOUT", "POLICY_VALUE_EVICTED", "POLICY_VALUE_RESOURCE_LIMIT", "POLICY_VALUE_UNAVAILABLE", "POLICY_VALUE_CANCELLED", "BUSY", "INFORMATION_RESTRICTED", "OFFLINE_ARCHIVE_INVALID", "ARCHIVE_CHANGED", "STORAGE_FULL", "STORAGE_SAMPLE_FAILED", "INVALID_INPUT", "CUDA_PREFLIGHT_WORKER_REJECTED", "CUDA_DRIVER_UNAVAILABLE", "UPDATE_INVALID", "UPDATE_STORAGE", "UPDATE_DOWNLOAD":
		return s
	}
	return "worker"
}

func (r Row) valid() bool {
	if r.Reason == "LOCK_LIMIT" {
		if r.Kind != "node-lock" || r.Status != "failed" || r.Limit != nil || !r.LimitDetail.valid() {
			return false
		}
	} else if r.LimitDetail != nil {
		return false
	}
	if r.Limit != nil && (r.Limit.Required < 0 || r.Limit.Required > maxBytes || r.Limit.Available < 0 || r.Limit.Available > maxBytes) {
		return false
	}
	if !r.Request.valid() || r.QueuedAt < 1 || r.UpdatedAt < r.QueuedAt || r.UpdatedAt > 8640000000000000 || r.StartedAt != 0 && (r.StartedAt < r.QueuedAt || r.StartedAt > r.UpdatedAt) || r.Reason != SafeReason(r.Reason) {
		return false
	}
	return r.live() || r.Status == "succeeded" || r.Status == "failed" || r.Status == "cancelled" || r.Status == "interrupted"
}

type Event struct {
	*Limit
	Grant  *Grant `json:"grant,omitempty"`
	ID     string `json:"id"`
	Action string `json:"action"`
	Reason string `json:"reason,omitempty"`
}

// Queue is deterministic and has one owner. The caller must serialize calls.
type Queue struct{ rows []*Row }

func New() *Queue { return &Queue{} }

// Rows returns an independent newest-first view.
func (q *Queue) Rows() []Row {
	out := make([]Row, 0, len(q.rows))
	for i := len(q.rows) - 1; i >= 0; i-- {
		r := *q.rows[i]
		r.grant = nil
		r.Budget = nil
		r.LimitDetail = r.LimitDetail.clone()
		if r.Limit != nil {
			v := *r.Limit
			r.Limit = &v
		}
		out = append(out, r)
	}
	return out
}

// Restore accepts only checked receipts, never queued work or executable data.
func (q *Queue) Restore(rows []Row, now int64) bool {
	if len(rows) > maxActive+maxHistory {
		return false
	}
	restored := New()
	for i := len(rows) - 1; i >= 0; i-- {
		r := rows[i]
		if !r.valid() || restored.find(r.ID) != nil {
			return false
		}
		r.LimitDetail = r.LimitDetail.clone()
		restored.rows = append(restored.rows, &r)
	}
	restored.Interrupt(now)
	q.rows = restored.rows
	return true
}

func (q *Queue) find(id string) *Row {
	for _, r := range q.rows {
		if r.ID == id {
			return r
		}
	}
	return nil
}

func (q *Queue) Submit(r Request, now int64) error {
	if !r.valid() || q.find(r.ID) != nil || r.After != "" && q.find(r.After) == nil {
		return ErrInvalid
	}
	active := 0
	for _, v := range q.rows {
		if v.live() {
			active++
		}
	}
	if active >= maxActive {
		return ErrBusy
	}
	q.rows = append(q.rows, &Row{Request: r, waitSince: now, Status: "queued", QueuedAt: now, UpdatedAt: now, Read: true})
	return nil
}

func (q *Queue) trim() {
	// Retain failures and long-running work even under rapid node navigation.
	count := 0
	for _, r := range q.rows {
		if !r.live() {
			count++
		}
	}
	for count > maxHistory {
		remove := -1
		for i, r := range q.rows {
			if r.live() || slices.ContainsFunc(q.rows, func(dep *Row) bool { return dep.live() && dep.After == r.ID }) {
				continue
			}
			if remove < 0 {
				remove = i
			}
			if r.Read && (r.Status == "succeeded" || r.Status == "cancelled") && r.UpdatedAt-r.QueuedAt < 750 {
				remove = i
				break
			}
		}
		if remove < 0 {
			break
		}
		q.rows = slices.Delete(q.rows, remove, remove+1)
		count--
	}
}

// Control pauses admission only. Domain-specific checkpoints and publication
// boundaries remain under their original worker's control.
func (q *Queue) Control(id, action string, now int64) ([]Event, bool) {
	r := q.find(id)
	if r == nil {
		return nil, false
	}
	now = max(now, r.UpdatedAt)
	switch {
	case action == "read" && !r.live():
		r.Read = true
		// Acknowledgement must not move the terminal time or change duration.
		return nil, true
	case action == "pause" && r.Status == "queued":
		r.Status = "paused"
		r.Limit = nil
		r.waitSince = 0
		r.Reason = ""
	case action == "resume" && r.Status == "paused":
		r.Status = "queued"
		r.Reason = ""
	case action == "cancel" && (r.Status == "queued" || r.Status == "paused"):
		r.Status = "cancelled"
		r.Limit = nil
		r.Reason = ""
		r.UpdatedAt = now
		q.trim()
		return []Event{{ID: id, Action: "refuse", Reason: "cancelled"}}, true
	case action == "cancel" && r.Status == "running" && r.Interruptible:
		r.Status = "cancelling"
		r.UpdatedAt = now
		return []Event{{ID: id, Action: "abort"}}, true
	default:
		return nil, false
	}
	r.UpdatedAt = now
	return nil, true
}

// Finish is the worker's final acknowledgement, including cancellation or
// reaching a protected successful result just as cancellation was requested.
func (q *Queue) Finish(id, status, reason string, now int64) bool {
	return q.FinishDetail(id, status, reason, nil, now)
}

// FinishDetail records a public, unit-checked failure separately from the
// preflight. An unrecognized detail cannot poison the remaining job history.
func (q *Queue) FinishDetail(id, status, reason string, detail *LockLimit, now int64) bool {
	r := q.find(id)
	if r == nil || r.Status != "running" && r.Status != "cancelling" || status != "failed" && status != "succeeded" && status != "cancelled" {
		return false
	}
	r.Status = status
	r.UpdatedAt = max(now, r.UpdatedAt)
	r.Reason = ""
	r.Read = status != "failed" && (status != "succeeded" || r.Kind != "verify" && r.Kind != "update" && r.Kind != "node-lock")
	if status == "failed" {
		r.Reason = SafeReason(reason)
		if r.Reason == "LOCK_LIMIT" {
			if r.Kind == "node-lock" && detail.valid() {
				r.LimitDetail = detail.clone()
			} else {
				r.Reason = "worker"
			}
		}
		if r.Reason == "" {
			r.Reason = "worker"
		}
	}
	q.trim()
	return true
}

func (q *Queue) Interrupt(now int64) {
	for _, r := range q.rows {
		if r.live() {
			r.Status = "interrupted"
			r.Limit = nil
			r.UpdatedAt = max(now, r.UpdatedAt)
			r.Reason = "restart"
			r.Read = false
		}
	}
	q.trim()
}

// Memory distinguishes the machine-wide commit limit from the amount this
// process can commit and from physical pages available for immediate reuse.
type Memory struct {
	Known       bool  `json:"known"`
	Physical    int64 `json:"physical"`
	Available   int64 `json:"available"`
	CommitLimit int64 `json:"commitLimit"`
	CommitFree  int64 `json:"commitFree"`
	ProcessFree int64 `json:"processFree"`
}

// Room leaves a safety margin for the OS and UI. Core still performs its own
// independent native checks at the actual allocation point.
func (m Memory) Room() (int64, string) { return Resources{Memory: m}.room(claims{}) }

func priority(r *Row, now int64) int64 {
	var weight int64
	switch r.Priority {
	case "interactive":
		weight = 2
	case "normal":
		weight = 1
	}
	return weight + max(0, now-r.QueuedAt)/3000
}

// Dispatch is for callers with only a memory sample. Desktop workers use Admit.
func (q *Queue) Dispatch(m Memory, now int64) []Event {
	return q.Admit(Resources{Memory: m, Threads: 8}, now)
}
