package jobs

import (
	"context"
	"regexp"
	"time"
)

var tokenPattern = regexp.MustCompile("^[0-9a-f]{32}$")

type metricState struct {
	JobID, Status, ArchiveSHA256, Requested, EvaluatorSHA256 string
	Seat                                                     *int
	PhysicalPath                                             []any
	Readiness                                                map[string]string
}

// The hybrid lane has its own gate. A slow evaluation cannot hold up the
// strategy stream. Both seats subscribe before polling; release only this
// cursor's tokens, including on cancellation or partial subscription.
func (c *Cursor) metrics(ctx context.Context, pair *[2]rangeReply) (fingerprint string, err error) {
	s, q := c.session, c.selection
	if s.hybrid == nil {
		wire, e := openPipe(s.root, s.archive, q.ManifestSHA256, "hybrid", s.budget)
		if e != nil {
			return "", e
		}
		if e = wire.hello("hybrid"); e != nil {
			wire.close()
			return "", e
		}
		s.hybrid = wire
	}
	wire := s.hybrid
	var tokens [2]string
	defer func() {
		c.pending.Store(false)
		for _, token := range tokens {
			if token == "" {
				continue
			}
			var ack struct{ OK bool }
			if e := wire.exchange(message{"op": "release", "subscription": token}, &ack); e != nil || !ack.OK {
				// A lost release cannot leave an unowned evaluator running.
				wire.close()
				s.hybrid = nil
				if err == nil {
					err = errProcess
				}
				return
			}
		}
	}()
	for seat := range tokens {
		if !c.Current() {
			return "", ErrStale
		}
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		var sub struct{ Subscription string }
		if e := wire.exchange(message{"op": "subscribe", "path": q.Path, "seat": seat, "metric": "values", "consumer": q.JobID, "priority": "foreground"}, &sub); e != nil {
			return "", e
		}
		if !tokenPattern.MatchString(sub.Subscription) {
			wire.stop()
			return "", ErrIdentity
		}
		tokens[seat] = sub.Subscription
	}
	var job string
	ticker := time.NewTicker(30 * time.Millisecond)
	defer ticker.Stop()
	for seat, token := range tokens {
		for {
			if !c.Current() {
				return "", ErrStale
			}
			if ctx.Err() != nil {
				return "", ctx.Err()
			}
			var st metricState
			if e := wire.exchange(message{"op": "state", "subscription": token}, &st); e != nil {
				return "", e
			}
			if st.Seat == nil || *st.Seat != seat || st.ArchiveSHA256 != q.ManifestSHA256 || st.Requested != "values" || pathKey(st.PhysicalPath) != pathKey(q.Path) ||
				!tokenPattern.MatchString(st.JobID) || !digest.MatchString(st.EvaluatorSHA256) {
				return "", ErrIdentity
			}
			if job == "" {
				job = st.JobID
			}
			if job != st.JobID || s.source.EvaluatorSHA256 != st.EvaluatorSHA256 {
				return "", ErrIdentity
			}
			switch st.Status {
			case "ready":
				var data struct{ Result *rangeReply }
				if e := wire.exchange(message{"op": "result", "subscription": token}, &data); e != nil {
					return "", e
				}
				if data.Result == nil {
					return "", ErrBudget
				}
				r := data.Result
				if len(r.Node.EV) != 2 || len(r.Node.EQ) != 2 || !readiness(st.Readiness["ev"], r.Node.EV[seat]) || !readiness(st.Readiness["equity"], r.Node.EQ[seat]) {
					return "", ErrIdentity
				}
				pair[seat] = *r
			case "queued", "paused", "running":
				c.pending.Store(true)
				select {
				case <-c.ctx.Done():
					return "", ErrStale
				case <-ctx.Done():
					return "", ctx.Err()
				case <-ticker.C:
					continue
				}
			case "resource-limit", "evicted":
				return "", ErrBudget
			default:
				return "", ErrPolicyQuery
			}
			break
		}
	}
	return s.source.EvaluatorSHA256, nil
}

func readiness(status string, v *float64) bool {
	return status == "ready" && v != nil || status == "unavailable" && v == nil
}
