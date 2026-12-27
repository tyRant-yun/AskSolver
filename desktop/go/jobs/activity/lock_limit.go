package activity

// LockLimit retains a checked business refusal after resource admission. Its
// unit may describe computation, tree shape, time or bytes. The corresponding
// wire vocabulary and localized suggestions live in contracts/solver/lock-budget.
type LockLimit struct {
	Stage    string `json:"stage"`
	Unit     string `json:"unit"`
	Required *int64 `json:"required"`
	Limit    *int64 `json:"limit"`
	Partial  bool   `json:"partial,omitempty"`
}

func (d *LockLimit) valid() bool {
	if d == nil {
		return false
	}
	var unit string
	switch d.Stage {
	case "reader-index", "reader-template", "window", "report", "request", "output", "storage", "disk", "ram", "commit", "process-commit", "job-commit", "reservation", "ceiling", "vram":
		unit = "bytes"
	case "window-depth":
		unit = "depth"
	case "window-nodes":
		unit = "nodes"
	case "window-pairs":
		unit = "pairs"
	case "pair-rounds", "node-rounds", "paired-work":
		unit = "work"
	case "deadline":
		unit = "ms"
	case "cpu":
		unit = "threads"
	case "host-sample", "disk-sample", "allocation":
		return d.Unit == "unknown" && d.Required == nil && d.Limit == nil && !d.Partial
	default:
		return false
	}
	if unit != d.Unit || d.Required == nil || d.Limit == nil {
		return false
	}
	n, limit := *d.Required, *d.Limit
	return n <= maxBytes && limit >= 0 && (n > limit || unit == "ms" && n == limit)
}
func (d *LockLimit) clone() *LockLimit {
	if d == nil {
		return nil
	}
	x := *d
	if d.Required != nil {
		n := *d.Required
		x.Required = &n
	}
	if d.Limit != nil {
		n := *d.Limit
		x.Limit = &n
	}
	return &x
}
