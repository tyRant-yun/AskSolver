package activity

import "slices"

// Budget specifies the new peak required by one authorized operation. An
// absent maximum asks for the remaining headroom; an explicit zero is binding.
// The worker divides its grant among its own reader, workspace and outputs.
type Budget struct {
	MinBytes    int64  `json:"minBytes"`
	MaxBytes    *int64 `json:"maxBytes,omitempty"`
	CPUThreads  int    `json:"cpuThreads,omitempty"`
	DiskBytes   int64  `json:"diskBytes,omitempty"`
	ClaimDisk   bool   `json:"claimDisk,omitempty"`
	VRAMBytes   int64  `json:"vramBytes,omitempty"`
	DeviceIndex *int   `json:"deviceIndex,omitempty"`
}

// Grant is exclusive until cleanup completes. Counters are bytes except CPU.
type Grant struct {
	MemoryBytes int64 `json:"memoryBytes"`
	CPUThreads  int   `json:"cpuThreads"`
	DiskBytes   int64 `json:"diskBytes,omitempty"`
	VRAMBytes   int64 `json:"vramBytes,omitempty"`
}

type Limit struct {
	Required  int64 `json:"required"`
	Available int64 `json:"available"`
}

// Charge may credit only the measured private pages of this operation's
// dedicated child. The scheduler never credits the whole desktop job.
type Charge struct{ Commit, Resident int64 }

// Resources is one sampling point. Values for disk and VRAM are allocatable
// bytes on the workspace volume and selected device, after safety margins.
type Resources struct {
	Memory
	Threads     int
	JobFree     *int64
	WorkerLimit *int64
	Disk        *int64
	VRAM        map[int]int64
	Workers     map[string]Charge
}

const maxBytes int64 = 1<<53 - 1

func (b *Budget) valid() bool {
	valid := func(n int64) bool { return n >= 0 && n <= maxBytes }
	return valid(b.MinBytes) && (b.MaxBytes == nil || valid(*b.MaxBytes)) && valid(b.DiskBytes) && valid(b.VRAMBytes) &&
		b.CPUThreads >= 0 && b.CPUThreads <= 65535 && (b.VRAMBytes == 0 && b.DeviceIndex == nil || b.VRAMBytes > 0 && b.DeviceIndex != nil && *b.DeviceIndex >= 0 && *b.DeviceIndex <= 255)
}

// Claims are outstanding commitments, never a second charge for bytes that
// Windows has already removed from the corresponding free counter.
type claims struct {
	memory, commit, disk int64
	spent                Charge
	cpu                  int
	video                map[int]int64
}

func (c *claims) hold(r *Row, measured Charge) {
	c.spent.Commit += min(r.ReserveBytes, max(0, measured.Commit))
	c.spent.Resident += min(r.ReserveBytes, max(0, measured.Resident))
	c.memory += max(0, r.ReserveBytes-max(0, measured.Resident))
	c.commit += max(0, r.ReserveBytes-max(0, measured.Commit))
	if g := r.grant; g != nil {
		c.disk += g.DiskBytes
		c.cpu += g.CPUThreads
		if g.VRAMBytes > 0 {
			c.video[*r.Budget.DeviceIndex] += g.VRAMBytes
		}
	}
}

func margin(available, total, floor int64) int64 {
	// Scale down the floor on small machines, keep proportional headroom on
	// large ones. An absent total uses the conservative default.
	if total > 0 {
		floor = min(floor, max(256<<20, total/32))
	}
	return max(0, available-max(available/8, floor))
}
func (m Resources) room(c claims) (int64, string) {
	if !m.Known {
		return 0, "sample"
	}
	n := margin(m.Available, m.Physical, 768<<20) - c.memory
	why := "ram"
	if v := margin(m.CommitFree, m.CommitLimit, 1<<30) - c.commit; v < n {
		n = v
		why = "commit"
	}
	if m.WorkerLimit != nil {
		// The system and job already protect shared commit. A per-process
		// ceiling applies independently to each fresh worker, with no share
		// for the host's own pages or any other worker.
		if *m.WorkerLimit < n {
			n, why = *m.WorkerLimit, "process-commit"
		}
	} else if m.ProcessFree < m.CommitFree {
		if v := margin(m.ProcessFree, m.CommitLimit, 1<<30) - c.commit; v <= n {
			n = v
			why = "process-commit"
		}
	}
	if m.JobFree != nil && *m.JobFree-c.commit < n {
		n = *m.JobFree - c.commit
		why = "job-commit"
	}
	return max(0, n), why
}

// afterRelease estimates only whether a blocked request should await live
// peers. Actual admission always uses the current, unmodified counters.
func (m Resources) afterRelease(spent Charge) int64 {
	if m.ProcessFree >= m.CommitFree {
		m.ProcessFree += spent.Commit
	}
	m.Available += spent.Resident
	m.CommitFree += spent.Commit
	if m.Physical > 0 {
		m.Available = min(m.Available, m.Physical)
	}
	if m.CommitLimit > 0 {
		m.CommitFree = min(m.CommitFree, m.CommitLimit)
	}
	if m.JobFree != nil {
		free := *m.JobFree + spent.Commit
		m.JobFree = &free
	}
	n, _ := m.room(claims{})
	return n
}

// MemoryPressure reports a live shortfall that an idle reader could relieve.
// Do not evict caches for an unknown sample or solely for a peer's grant.
func (q *Queue) MemoryPressure(m Resources) bool {
	if !m.Known {
		return false
	}
	if n, _ := m.room(claims{}); n == 0 {
		return true
	}
	for _, r := range q.rows {
		if r.Status == "queued" {
			switch r.Reason {
			case "ram", "commit", "process-commit", "job-commit":
				return true
			}
		}
	}
	return false
}

type choice struct {
	grant     *Grant
	limit     *Limit
	reason    string
	permanent bool
	wait      bool
}

func (m Resources) consider(r *Row, c claims) choice {
	b := r.Budget
	need := r.ReserveBytes
	if b != nil {
		need = b.MinBytes
	}
	deny := func(reason string, want, got int64, permanent, wait bool) choice {
		x := choice{reason: reason, permanent: permanent, wait: wait}
		if b != nil {
			x.limit = &Limit{Required: want, Available: max(0, got)}
		}
		return x
	}
	if b != nil && b.MaxBytes != nil && *b.MaxBytes < need {
		return deny("ceiling", need, *b.MaxBytes, true, false)
	}
	if m.WorkerLimit != nil && need > *m.WorkerLimit {
		return deny("process-commit", need, *m.WorkerLimit, true, false)
	}
	room, reason := m.room(c)
	if need > room {
		if m.afterRelease(c.spent) >= need {
			return deny("reservation", need, room, false, true)
		}
		return deny(reason, need, room, false, false)
	}
	if b == nil {
		return choice{}
	}
	threads := max(1, b.CPUThreads)
	if m.Threads <= 0 {
		return deny("sample", int64(threads), 0, false, false)
	}
	if threads > m.Threads-c.cpu {
		return deny("cpu", int64(threads), int64(m.Threads-c.cpu), threads > m.Threads, threads <= m.Threads)
	}
	disk := b.DiskBytes
	if b.DiskBytes > 0 || b.ClaimDisk {
		if m.Disk == nil {
			// Missing data is distinct from a successfully sampled zero.
			return choice{reason: "STORAGE_SAMPLE_FAILED"}
		}
		if n := *m.Disk - c.disk; b.DiskBytes > n {
			// No cache trim can free an unclaimed disk deficit.
			return deny("disk", b.DiskBytes, n, c.disk == 0, c.disk > 0)
		} else if b.ClaimDisk {
			disk = n
		}
	}
	if b.VRAMBytes > 0 {
		device := *b.DeviceIndex
		free, ok := m.VRAM[device]
		if !ok {
			return deny("sample", b.VRAMBytes, 0, false, false)
		}
		if n := free - c.video[device]; b.VRAMBytes > n {
			return deny("vram", b.VRAMBytes, n, false, free >= b.VRAMBytes)
		}
	}
	if b.MaxBytes != nil {
		room = min(room, *b.MaxBytes)
	}
	if b.MinBytes == 0 && b.MaxBytes == nil {
		room = 0
	}
	return choice{grant: &Grant{MemoryBytes: room, CPUThreads: threads, DiskBytes: disk, VRAMBytes: b.VRAMBytes}}
}

// Headroom is an instantaneous quote for one new worker. It never reserves
// memory. Held counts only the outstanding part of each live grant.
type Headroom struct {
	Bytes       int64  `json:"bytes"`
	Limiting    string `json:"limiting"`
	HeldRAM     int64  `json:"heldRAM"`
	HeldCommit  int64  `json:"heldCommit"`
	Threads     int    `json:"threads"`
	FreeThreads int    `json:"freeThreads"`
	JobFree     *int64 `json:"jobFree,omitempty"`
	WorkerLimit *int64 `json:"workerLimit,omitempty"`
}

func (q *Queue) Headroom(m Resources) *Headroom {
	if !m.Known || m.Threads < 1 {
		return nil
	}
	c, _, _ := q.account(m)
	n, why := m.room(c)
	return &Headroom{
		Bytes: n, Limiting: why, HeldRAM: c.memory, HeldCommit: c.commit,
		Threads: m.Threads, FreeThreads: max(0, m.Threads-c.cpu),
		JobFree: m.JobFree, WorkerLimit: m.WorkerLimit,
	}
}

func (q *Queue) account(m Resources) (c claims, running int, waiting []*Row) {
	c = claims{video: make(map[int]int64)}
	for _, r := range q.rows {
		switch r.Status {
		case "running", "cancelling":
			running++
			c.hold(r, m.Workers[r.ID])
		case "queued":
			waiting = append(waiting, r)
		}
	}
	return c, running, waiting
}

// Admit runs under the queue owner's lock. Historical records never enter
// the active accounting set. A busy peer is a dependency, not a hardware cap.
func (q *Queue) Admit(m Resources, now int64) []Event {
	c, running, waiting := q.account(m)
	slots := min(maxActive/2, max(2, 2+m.Threads/2))
	slices.SortStableFunc(waiting, func(a, b *Row) int { return int(priority(b, now) - priority(a, now)) })
	var ev []Event
	for _, r := range waiting {
		refuse := func(why string) {
			r.Status = "failed"
			r.UpdatedAt = max(now, r.UpdatedAt)
			r.Reason = why
			r.Read = false
			ev = append(ev, Event{ID: r.ID, Action: "refuse", Reason: why, Limit: r.Limit})
		}
		r.Limit = nil
		if r.After != "" {
			dep := q.find(r.After)
			if dep != nil && dep.live() {
				r.Reason = "dependency"
				r.waitSince = 0
				continue
			}
			if dep == nil || dep.Status != "succeeded" {
				refuse("dependency")
				continue
			}
			r.After = ""
		}
		if running >= slots || running >= slots-1 && r.Priority != "interactive" {
			r.Reason = "capacity"
			r.waitSince = 0
			continue
		}
		x := m.consider(r, c)
		if x.reason != "" {
			r.Reason = x.reason
			r.Limit = x.limit
			if r.waitSince == 0 || x.wait {
				r.waitSince = now
			}
			if x.permanent || !x.wait && now-r.waitSince >= maxWaitMS {
				refuse(x.reason)
			}
			continue
		}
		r.grant = x.grant
		if x.grant != nil {
			r.ReserveBytes = x.grant.MemoryBytes
		}
		r.Status = "running"
		r.Reason = ""
		r.UpdatedAt = max(now, r.UpdatedAt)
		r.StartedAt = r.UpdatedAt
		running++
		c.hold(r, Charge{})
		ev = append(ev, Event{ID: r.ID, Action: "start", Grant: x.grant})
	}
	q.trim()
	return ev
}

// UpdateRemaining accounts only for bytes still to be written by the host.
// Resuming a response without Range can require the full original allocation.
func (q *Queue) UpdateRemaining(id string, remaining int64) {
	r := q.find(id)
	if r != nil && r.Kind == "update" && r.grant != nil && remaining >= 0 && remaining <= maxBytes {
		r.grant.DiskBytes = remaining
	}
}

// ConfirmCPU replaces a provisional grant with the pinned worker's actual
// preflight. It cannot grow a dimension or amend another kind of work.
// A frame already in the delivery channel must remain immutable.
func (q *Queue) ConfirmCPU(id string, measured Grant, now int64) bool {
	r := q.find(id)
	if r == nil || r.Kind != "cpu" || r.Status != "running" || r.grant == nil || r.Budget == nil || !r.Budget.ClaimDisk || r.confirmed ||
		measured.MemoryBytes <= 0 || measured.MemoryBytes > r.grant.MemoryBytes ||
		measured.CPUThreads < 1 || measured.CPUThreads > r.grant.CPUThreads ||
		measured.DiskBytes <= 0 || measured.DiskBytes > r.grant.DiskBytes || measured.VRAMBytes != 0 {
		return false
	}
	r.grant = &measured
	r.ReserveBytes = measured.MemoryBytes
	r.confirmed = true
	r.UpdatedAt = max(now, r.UpdatedAt)
	return true
}

// Samples reports which optional, workload-specific counters are needed.
func (q *Queue) Samples() (disk, gpu bool) {
	for _, r := range q.rows {
		if r.Status != "queued" || r.Budget == nil {
			continue
		}
		disk = disk || r.Budget.DiskBytes > 0 || r.Budget.ClaimDisk
		gpu = gpu || r.Budget.VRAMBytes > 0
	}
	return
}

// BindUpload permits exactly one body of the admitted length. It conveys no
// filesystem authority. The writer must separately verify file ownership.
func (q *Queue) BindUpload(id string, size int64) bool {
	r := q.find(id)
	if r == nil || r.Kind != "verify" || r.Status != "running" || r.confirmed ||
		r.grant == nil || size < 24 || size != r.grant.DiskBytes {
		return false
	}
	r.confirmed = true
	return true
}

// BeginVerification advances a fully received upload to the read-only
// verifier. The original bytes are already reflected in free disk. Publishing
// links that file, it does not allocate a second archive. Other grants stay
// live until the worker exits and publication/cleanup finishes.
func (q *Queue) BeginVerification(id string) int64 {
	r := q.find(id)
	if r == nil || r.Kind != "verify" || r.Status != "running" || r.grant == nil || r.grant.DiskBytes < 24 {
		return 0
	}
	g := *r.grant
	n := g.DiskBytes
	g.DiskBytes = 0
	r.grant, r.confirmed = &g, true
	return n
}

// Trackable binds a worker only while an issued reservation is live.
func (q *Queue) Trackable(id string) bool {
	r := q.find(id)
	return r != nil && r.grant != nil && r.grant.MemoryBytes > 0 && r.Status == "running"
}
