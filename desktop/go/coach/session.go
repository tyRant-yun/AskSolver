// Package coach is an isolated, read-only host component. It does not own
// profiles, provider credentials, persistent jobs or a notebook.
package coach

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf16"
)

// Ports are supplied per turn. Next must bind ctx to the HTTP request, use
// the given generation ceiling and never retry. Read rechecks permission
// atomically with the local operation and returns canonical TS receipt bytes.
type Ports struct {
	Allowed func(context.Context) bool
	Next    func(ctx context.Context, replies []Reply, maxOutputTokens int) (*http.Response, error)
	Read    func(context.Context, Query) (json.RawMessage, error)
}

// Report is for the caller's checkpoint/CAS layer. Never replay an answer
// or dispatch a query solely because it appeared in this report.
type Report struct {
	Attempt         json.RawMessage
	VerifiedQueries []Query
	CheckpointError error // local diagnostics only, never forwarded to the model
}

var (
	errStopped    = errors.New("turn stopped")
	errStale      = errors.New("view changed")
	errRevoked    = errors.New("permission revoked")
	errTool       = errors.New("read failed")
	errGeneration = errors.New("generation limit")
	errCalls      = errors.New("tool budget exceeded")
	errPublic     = errors.New("public answer too long")
	errNetwork    = errors.New("provider unavailable")
	ErrBusy       = errors.New("too many active or retiring turns")
)

type slot struct {
	turn, attempt string
	cancel        context.CancelCauseFunc
}

// Session represents one host-owned foreground conversation. Its zero value
// is ready to use. No reader, network or writer call holds mu.
type Session struct {
	mu               sync.Mutex
	active           *slot
	live             int
	issued, admitted uint64
	conversation     string
	recent           [32][2]string
	cursor           int
}

func (s *Session) Cancel(turn, attempt string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	x := s.active
	if x == nil || x.turn != turn || x.attempt != attempt {
		return false
	}
	x.cancel(errStopped)
	s.active = nil
	return true
}

// Invalidate even for a transient A -> B -> A change, before switching views.
func (s *Session) Invalidate() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.admitted = s.issued
	if x := s.active; x != nil {
		x.cancel(errStale)
		s.active = nil
	}
}

const (
	maxRequests = 3
	maxTools    = 4
	maxTokens   = 4096
	deadline    = 150 * time.Second
)

type run struct {
	scope
	checkpoint *recovery
	Ports
	ctx                                             context.Context
	w                                               http.ResponseWriter
	start                                           time.Time
	seq, requests, semantic, reads, rounds, charged int
	input, output                                   int64
	inputUnknown, outputUnknown                     bool
	events, refs, visuals                           []object
	hashes, stops, finishes                         []string
	verified                                        []Query
	ready                                           bool
}

func (r *run) check() error {
	if err := context.Cause(r.ctx); err != nil {
		return err
	}
	if !r.Allowed(r.ctx) {
		return errRevoked
	}
	return context.Cause(r.ctx)
}

func (r *run) write(e object) error {
	b, err := json.Marshal(e)
	if err != nil || len(b) > maxFrame {
		return errLimit
	}
	// Synchronous flush: no event queue, no goroutine per frame. A real HTTP
	// peer also gets a finite drain window when it stops consuming output.
	ctl := http.NewResponseController(r.w)
	if ctl.SetWriteDeadline(time.Now().Add(5*time.Second)) == nil {
		defer ctl.SetWriteDeadline(time.Time{})
	}
	if _, err = r.w.Write(append(b, '\n')); err != nil {
		return context.Canceled
	}
	if err = ctl.Flush(); err != nil {
		return context.Canceled
	}
	return nil
}
func (r *run) event(kind, key string, v any) error {
	if err := r.check(); err != nil {
		return err
	}
	r.seq++
	return r.write(object{"type": kind, "turn": r.Turn.Turn, "seq": r.seq, key: v})
}

func nullable(n int64, unknown bool) any {
	if unknown {
		return nil
	}
	return n
}
func (r *run) account(m message, err error) {
	stop := m.stop
	switch stop {
	case "completed", "stop", "tool_calls", "length", "incomplete", "content_filter", "error":
	case "":
		stop = "unknown"
	default:
		stop = "other"
	}
	finish := stop
	switch {
	case r.ctx.Err() != nil:
		finish = "cancelled"
	case errors.Is(err, errNetwork):
		finish = "network"
	case stop == "length":
		finish = "length"
	case errors.Is(err, errIncomplete):
		finish = "incomplete"
	case err != nil:
		finish = "protocol"
	case len(m.calls) > 0:
		finish = "tool_calls"
	}
	r.stops = append(r.stops, stop)
	r.finishes = append(r.finishes, finish)
	in, out := m.usage.Prompt, m.usage.Completion
	if in == nil {
		in = m.usage.Input
	}
	if out == nil {
		out = m.usage.Output
	}
	if in == nil || *in < 0 || *in > 1<<40 {
		r.inputUnknown = true
	} else {
		r.input += *in
	}
	if out == nil || *out < 0 || *out > 1<<40 {
		r.outputUnknown = true
		r.charged += maxTokens
	} else {
		r.output += *out
		r.charged += int(*out)
	}
}

func (r *run) budget(missing []string, stop string) object {
	status := "complete"
	if len(missing) > 0 {
		status = "partial"
	}
	b := object{"profile": "quick", "effective": "quick", "configuredEffort": "default", "effectiveEffort": "default",
		"limitRequests": maxRequests, "limitOutputTokens": maxTokens, "limitToolRounds": maxRequests - 1, "toolRounds": r.rounds,
		"limitSemanticCalls": maxTools, "limitLocalReads": maxTools, "limitElapsedMs": deadline.Milliseconds(), "limitCompletionTokens": maxRequests * maxTokens,
		"providerRequests": r.requests, "semanticCalls": r.semantic, "localReads": r.reads, "reusedReads": 0, "omittedReceipts": 0,
		"elapsedMs": time.Since(r.start).Milliseconds(), "inputTokens": nullable(r.input, r.inputUnknown),
		"completionTokens": nullable(r.output, r.outputUnknown), "reasoningTokens": nil, "chargedCompletionUpperBound": r.charged,
		"providerFinishes": r.finishes, "providerStops": r.stops, "synthesis": false, "status": status, "stop": stop}
	if len(missing) > 0 {
		b["missingEvidence"] = missing
	}
	return b
}
func (r *run) attempt(state, failure string, missing []string, budget object) object {
	coverage := "unanswered"
	if state == "complete" {
		coverage = "complete"
	} else if len(r.refs) > 0 {
		coverage = "partial"
	}
	var parent any
	if r.checkpoint != nil && r.checkpoint.parent != "" {
		parent = r.checkpoint.parent
	}
	return object{"version": "asksolver-harness/1", "conversation": r.Conversation, "turn": r.Turn.Turn, "attempt": r.Attempt,
		"parentAttempt": parent, "state": state, "failure": failure, "authorizationScopeSha256": r.AuthorizationScopeSHA256,
		"frozenIdentity": r.identity, "viewRevision": r.Revision, "budget": budget, "evidence": r.refs, "sideEffectIds": []string{}, "recovery": "none",
		"coverage": object{"state": coverage, "verified": r.hashes, "missing": missing}}
}

func (r *run) read(q Query) (Reply, error) {
	if err := r.event("activity", "activity", object{"phase": "local", "operation": q.Operation}); err != nil {
		return Reply{}, err
	}
	if err := r.check(); err != nil {
		return Reply{}, err
	}
	r.semantic++
	r.reads++
	start := time.Now()
	input := q
	input.Input = slices.Clone(q.Input)
	data, readErr := r.Read(r.ctx, input)
	if err := r.check(); err != nil {
		return Reply{}, err
	}
	event := object{"operation": q.Operation, "seq": len(r.events) + 1, "durationMs": time.Since(start).Milliseconds(),
		"references": []object{}, "revision": r.Revision, "status": "error", "code": "RESEARCH_FAILED"}
	r.events = append(r.events, event)
	if readErr != nil {
		return Reply{}, errTool
	}
	f, err := r.verify(q, data)
	if err != nil {
		event["code"] = "EVIDENCE_MISMATCH"
		return Reply{}, err
	}
	delete(event, "code")
	event["status"] = "ok"
	event["receiptSha256"] = f.reference["receiptSha256"]
	event["references"] = []object{r.ref(q.Operation == "combo.inspect")}
	r.visuals = append(r.visuals, f.visual)
	r.refs = append(r.refs, f.reference)
	r.hashes = append(r.hashes, f.reference["receiptSha256"].(string))
	r.verified = append(r.verified, q)
	r.ready = r.ready || f.ready
	if q.IncludeValues && !f.ready {
		return Reply{}, errMissing
	}

	return f.reply(input), nil
}

func (r *run) execute() (string, error) {
	seen := map[string]bool{}
	var replies []Reply
	continuing := r.checkpoint != nil && r.checkpoint.parent != ""
	if continuing {
		// No provider tool ID survives a restart. The host receives this as
		// verified context on a new conversation, never an orphaned tool reply.
		fresh, err := r.read(r.freshCombo(r.RequireValues))
		if err != nil {
			return "", err
		}
		replies = []Reply{fresh}
	}
	for r.requests < maxRequests {
		if err := r.event("activity", "activity", object{"phase": "model", "progress": "waiting", "request": r.requests + 1}); err != nil {
			return "", err
		}
		if err := r.check(); err != nil {
			return "", err
		}
		r.requests++
		response, err := r.Next(r.ctx, replies, maxTokens)
		if err != nil {
			if response != nil && response.Body != nil {
				response.Body.Close()
			}
			r.account(message{}, errNetwork)
			return "", errNetwork
		}
		last := 0
		m, err := decode(r.ctx, response, r.Protocol, func(text string) error {
			// Preview is cumulative. Coalescing caps write amplification and keeps
			// tool arguments and private reasoning out of the public stream.
			if r.RequireValues && !r.ready || len(text) > 16000 || last != 0 && len(text)-last < 512 {
				return nil
			}
			last = len(text)
			return r.event("draft", "text", text)
		})
		r.account(m, err)
		if err != nil {
			return "", err
		}
		if err = r.check(); err != nil {
			return "", err
		}
		if r.charged > r.requests*maxTokens {
			return "", errGeneration
		}
		if len(m.calls) == 0 {
			if r.RequireValues && !r.ready {
				return "", errMissing
			}
			if len(utf16.Encode([]rune(m.text))) > 16000 {
				return "", errPublic
			}
			return m.text, nil
		}
		if last != 0 {
			if err = r.event("draft", "text", ""); err != nil {
				return "", err
			}
		}
		if continuing {
			return "", errDenied
		}
		if r.requests >= maxRequests || r.semantic+len(m.calls) > maxTools {
			return "", errCalls
		}
		// Authenticate the entire batch before any local dispatch.
		batch := make([]Query, len(m.calls))
		for i, c := range m.calls {
			if seen[c.ID] {
				return "", errProtocol
			}
			seen[c.ID] = true
			if batch[i], err = r.query(c); err != nil {
				return "", err
			}
		}
		r.rounds++
		replies = nil
		for _, q := range batch {
			reply, err := r.read(q)
			if err != nil {
				return "", err
			}
			replies = append(replies, reply)
		}
	}
	return "", errLimit
}

type termination struct{ state, failure, code, stop string }

func classify(err error) termination {
	switch err {
	case nil:
		return termination{"complete", "none", "", "answer"}
	case errStopped:
		return termination{"cancelled", "cancelled", "CANCELLED", "provider-error"}
	case context.Canceled:
		return termination{"interrupted", "interrupted", "INTERRUPTED", "provider-error"}
	case errStale:
		return termination{"failed", "stale-context", "STALE_CONTEXT", "provider-error"}
	case errRevoked:
		return termination{"failed", "revoked", "INFORMATION_RESTRICTED", "provider-error"}
	case context.DeadlineExceeded:
		return termination{"partial", "budget", "TIME_LIMIT", "time-limit"}
	case errMissing:
		return termination{"partial", "tool-failure", "NUMERIC_UNAVAILABLE", "answer"}
	case errTool:
		return termination{"partial", "tool-failure", "RESEARCH_FAILED", "answer"}
	case errMismatch:
		return termination{"partial", "tool-failure", "EVIDENCE_MISMATCH", "answer"}
	case errDenied:
		return termination{"partial", "tool-failure", "INFORMATION_RESTRICTED", "answer"}
	case errPublic:
		return termination{"partial", "budget", "PUBLIC_TEXT_LIMIT", "public-text-limit"}
	case errCalls:
		return termination{"partial", "budget", "TOOL_LIMIT", "semantic-limit"}
	case errGeneration:
		return termination{"partial", "budget", "COMPLETION_LIMIT", "completion-limit"}
	case errLimit:
		return termination{"partial", "budget", "BUDGET_LIMIT", "input-limit"}
	case errProtocol:
		return termination{"partial", "provider-protocol", "PROVIDER_PROTOCOL", "provider-error"}
	default:
		return termination{"partial", "provider-network-unknown-spend", "PROVIDER_INCOMPLETE", "provider-incomplete"}
	}
}

func (r *run) finish(answer string, err error) (Report, error) {
	t := classify(err)
	if err == errIncomplete && len(r.stops) > 0 {
		switch r.stops[len(r.stops)-1] {
		case "length":
			t = termination{"partial", "provider-length", "PROVIDER_LENGTH", "provider-incomplete"}
		case "incomplete", "content_filter":
			t = termination{"partial", "provider-incomplete", "PROVIDER_INCOMPLETE", "provider-incomplete"}
		}
	}
	missing := []string{}
	if t.code != "" {
		missing = append(missing, t.code)
	}
	if t.state == "partial" && r.RequireValues && !r.ready && t.code != "NUMERIC_UNAVAILABLE" {
		missing = append(missing, "NUMERIC_UNAVAILABLE")
	}
	if t.failure == "revoked" || t.failure == "stale-context" {
		r.refs = []object{}
		r.hashes = []string{}
		r.verified = nil
	}
	b := r.budget(missing, t.stop)
	a := r.attempt(t.state, t.failure, missing, b)
	resumable, saveErr := r.checkpoint.remember(r, t)
	if resumable {
		a["recovery"] = "explicit-continue"
	}
	raw, _ := json.Marshal(a)
	report := Report{Attempt: raw, VerifiedQueries: r.verified, CheckpointError: saveErr}
	if t.state == "interrupted" {
		return report, err
	}
	if e := r.write(object{"type": "attempt", "attempt": a}); e != nil {
		return report, e
	}
	if t.state == "complete" || t.state == "partial" {
		if t.state == "partial" {
			answer = "本轮回答未完成，请核对本机证据。未取得的数值不等于零。"
			if t.failure == "provider-network-unknown-spend" {
				answer += " 供应方用量可能未知，未自动重试。"
			}
		}
		focus := r.ref(true)
		focus["panel"] = "strategy"
		location, _ := json.Marshal(focus)
		result := object{"answer": answer, "context": "提问时 " + string(location), "visuals": r.visuals,
			"trace": object{"turn": r.Turn.Turn, "version": 1, "events": r.events, "budget": b}}
		if e := r.write(object{"type": "done", "result": result}); e != nil {
			return report, e
		}
	} else {
		if e := r.write(object{"type": "error", "turn": r.Turn.Turn, "message": t.code}); e != nil {
			return report, e
		}
	}
	return report, err
}

// Run streams a start-turn envelope. One writer per HTTP request. An error
// after streaming has started must not trigger another HTTP reply or retry.
func (s *Session) Run(parent context.Context, w http.ResponseWriter, t Turn, p Ports) (Report, error) {
	return s.run(parent, w, t, p, nil)
}

func (s *Session) run(parent context.Context, w http.ResponseWriter, t Turn, p Ports, prepare func(scope) (*recovery, error)) (Report, error) {
	// Reserve the ordering ticket before host authorization: an old, slow
	// permission check must not evict a newer turn, even after it has ended.
	s.mu.Lock()
	if s.live >= 4 {
		s.mu.Unlock()
		return Report{}, ErrBusy
	}
	s.issued++
	ticket := s.issued
	s.live++
	s.mu.Unlock()
	defer func() { s.mu.Lock(); s.live--; s.mu.Unlock() }()
	ctx, timeout := context.WithTimeout(parent, deadline)
	defer timeout()
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	frozen, err := freeze(t)
	if err != nil || p.Next == nil || p.Read == nil || p.Allowed == nil || !p.Allowed(ctx) {
		return Report{}, errDenied
	}
	var h *recovery
	if prepare != nil {
		if ctx.Err() != nil {
			return Report{}, ctx.Err()
		}
		h, err = prepare(frozen)
		if err != nil {
			return Report{}, err
		}
		frozen.evaluator = h.evaluator
	}
	x := &slot{t.Turn, t.Attempt, cancel}
	s.mu.Lock()
	if ctx.Err() != nil || ticket <= s.admitted || s.conversation != "" && s.conversation != t.Conversation {
		s.mu.Unlock()
		return Report{}, errStale
	}
	for _, old := range s.recent {
		if strings.EqualFold(old[0], t.Turn) || strings.EqualFold(old[1], t.Attempt) {
			s.mu.Unlock()
			return Report{}, ErrBusy
		}
	}
	s.recent[s.cursor] = [2]string{t.Turn, t.Attempt}
	s.cursor = (s.cursor + 1) % len(s.recent)
	s.admitted = ticket
	s.conversation = t.Conversation
	if s.active != nil {
		s.active.cancel(errStale)
	}
	s.active = x
	s.mu.Unlock()
	w.Header().Set("Content-Type", "application/x-ndjson; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	r := run{scope: frozen, checkpoint: h, Ports: p, ctx: ctx, w: w, start: time.Now(), events: []object{}, refs: []object{}, visuals: []object{}, hashes: []string{}, finishes: []string{}, stops: []string{}}
	var answer string
	if err = r.write(object{"type": "attempt", "attempt": r.attempt("running", "none", []string{"ANSWER_INCOMPLETE"}, nil)}); err == nil {
		answer, err = r.execute()
	}
	if e := r.check(); e != nil {
		err = e
	}
	// Linearize terminal ownership before writing on this request's own stream.
	s.mu.Lock()
	if cause := context.Cause(ctx); cause != nil {
		if cause == errStopped || cause == errStale || cause == context.DeadlineExceeded {
			err = cause
		} else {
			err = ctx.Err()
		}
	}
	if s.active == x {
		s.active = nil
	}
	s.mu.Unlock()
	return r.finish(answer, err)
}
