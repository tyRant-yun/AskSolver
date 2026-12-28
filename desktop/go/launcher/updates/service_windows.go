//go:build windows && amd64

// Package updates implements the product host's session-protected update
// handler. It never executes an asset or writes into an application version.
package updates

import (
	"context"
	"crypto/rsa"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"asksolver.local/launcher/internal/entry"
	"asksolver.local/launcher/internal/queue"
	"asksolver.local/launcher/internal/space"
	"asksolver.local/launcher/internal/trust"
	"asksolver.local/launcher/outbound"
)

type view struct {
	Preview       bool   `json:"preview"`
	PreviewReady  bool   `json:"previewReady"`
	SettingsIssue bool   `json:"settingsIssue,omitempty"`
	Skipped       bool   `json:"skipped,omitempty"`
	Later         int64  `json:"later,omitempty"`
	Delta         bool   `json:"delta,omitempty"`
	Fallback      bool   `json:"fallback,omitempty"`
	FullBytes     int64  `json:"fullBytes,omitempty"`
	Rebuilt       int64  `json:"rebuilt,omitempty"`
	Need          int64  `json:"need,omitempty"`
	Available     int64  `json:"available,omitempty"`
	Phase         string `json:"phase"`
	Automatic     bool   `json:"automatic"`
	Rollback      bool   `json:"rollback"`
	Tag           string `json:"tag,omitempty"`
	Bytes         int64  `json:"bytes,omitempty"`
	Received      int64  `json:"received,omitempty"`
	Offer         string `json:"offer,omitempty"`
	Pending       string `json:"pending,omitempty"`
}

type command struct {
	Action string `json:"action"`
	Offer  string `json:"offer,omitempty"`
}

// Admission is provided by the installed desktop. It can block while the
// operation is queued and can request cancellation without waiting on the
// service lock. remaining reads an atomic byte count. A successful admission
// receives one completion callback after cleanup, with the final view phase.
type Admission func(ctx context.Context, cancel context.CancelFunc, remaining func() int64) (finish func(string), err error)

// SpaceError carries the scheduler's measured disk shortage in bytes.
type SpaceError = space.Shortage

// ErrBusy means that the desktop could not grant an update reservation.
var ErrBusy = errors.New("update resources unavailable")

// Service owns one background request and its transport. ServeHTTP may run
// concurrently. The gateway must authenticate the exact origin and session.
type Service struct {
	delivery                          queue.Preferences
	settingsIssue, previewReady       bool
	schedule                          Admission
	future                            atomic.Int64
	mu                                sync.Mutex
	wg                                sync.WaitGroup
	closed, automatic, checked, retry bool
	cancel                            context.CancelFunc
	key                               *rsa.PublicKey
	client                            *http.Client
	dir, root, current                string
	high                              trust.Ticket
	offer                             proposal
	spaceCheck                        func(string, int64) error
	shortage                          *space.Shortage
	fallback                          bool
	rebuilt                           atomic.Int64
	received                          atomic.Int64
	phase                             string
}

// New binds to a verified version's app directory. A development tree or
// missing pin leaves the bridge disabled. It performs no network requests.
func New(root string) *Service { return NewManaged(root, nil) }

// NewManaged attaches an optional local queue before the first HTTP request.
func NewManaged(root string, schedule Admission) *Service {
	tr := &http.Transport{
		Proxy:               outbound.Current().Proxy,
		DialContext:         (&net.Dialer{Timeout: 10 * time.Second}).DialContext,
		TLSHandshakeTimeout: 10 * time.Second, ResponseHeaderTimeout: 12 * time.Second,
		DisableCompression: true, IdleConnTimeout: 15 * time.Second, MaxConnsPerHost: 2,
	}
	u := &Service{client: client(tr), phase: "idle", schedule: schedule}
	if !filepath.IsAbs(root) || filepath.Base(root) != "app" {
		return u
	}
	version := filepath.Dir(root)
	versions := filepath.Dir(version)
	if filepath.Base(versions) != "versions" {
		return u
	}
	u.root = filepath.Dir(versions)
	if filepath.Base(u.root) != "DesktopV1" || filepath.Base(filepath.Dir(u.root)) != "AskSolver" {
		return u
	}
	for _, p := range []string{u.root, versions, version, root} {
		if queue.Plain(p, true) != nil {
			return u
		}
	}
	raw, err := queue.Read(filepath.Join(root, "dist", "assets", "desktop-v1.json"), 8192)
	var id struct{ Pin, Tag, Serial, Channel string }
	if err != nil || json.Unmarshal(raw, &id) != nil || id.Channel == "" || id.Channel != trust.ChannelFor(id.Tag) {
		return u
	}
	key, err := trust.PublicKey(id.Pin)
	if err != nil {
		return u
	}
	state, err := u.state()
	if err != nil {
		return u
	}
	high, err := trust.Verify(key, state.Highest)
	if err != nil {
		return u
	}
	u.current = filepath.Base(version)
	match := false
	for _, wire := range []string{state.Highest, state.Active, state.Previous} {
		t, err := trust.Verify(key, wire)
		if err == nil && t.ZIPHash == u.current && t.Sequence <= high.Sequence && t.Tag == id.Tag && fmt.Sprint(t.Sequence) == id.Serial {
			match = true
		}
	}
	if !match {
		return u
	}
	u.dir = filepath.Join(u.root, "updates")
	if err = os.Mkdir(u.dir, 0700); err != nil && !errors.Is(err, os.ErrExist) {
		return u
	}
	if queue.Plain(u.dir, true) != nil {
		return u
	}
	_, err = os.Lstat(filepath.Join(u.dir, "manual"))
	u.automatic = errors.Is(err, os.ErrNotExist)
	u.delivery, err = queue.Delivery(u.dir)
	u.settingsIssue = err != nil
	u.previewReady = queue.PreviewStarter(u.root, key, state.Starter)
	if !u.previewReady {
		u.delivery.Preview = false
	}
	u.high = high
	// A user can retry the exact signed ticket after canceling its first
	// launch. Failed and explicitly reverted releases remain fenced.
	active, e := trust.Verify(key, state.Active)
	u.retry = state.Retry && e == nil && active.ZIPHash == u.current && active.Sequence < high.Sequence
	u.key = key
	return u
}

type selection struct {
	Active, Highest, Previous, Starter string
	Retry                              bool
}

func (u *Service) state() (selection, error) {
	var x selection
	b, err := queue.Read(filepath.Join(u.root, "desktop.json"), 4*trust.MaxTicket)
	if err != nil {
		return x, err
	}
	err = json.Unmarshal(b, &x)
	return x, err
}

func (u *Service) previous() string {
	x, e := u.state()
	if e != nil || x.Previous == "" {
		return ""
	}
	active, e := trust.Verify(u.key, x.Active)
	if e != nil || active.ZIPHash != u.current {
		return ""
	}
	old, e := trust.Verify(u.key, x.Previous)
	if e != nil || old.Sequence >= active.Sequence {
		return ""
	}
	return old.ZIPHash
}

// Close prevents new actions, cancels network I/O and joins all workers.
func (u *Service) Close() {
	u.mu.Lock()
	u.closed = true
	if u.cancel != nil {
		u.cancel()
	}
	u.mu.Unlock()
	u.wg.Wait()
	u.client.CloseIdleConnections()
}
func (u *Service) view() view {
	pending, err := queue.Load(u.dir)
	v := view{Phase: u.phase, Automatic: u.automatic, Rollback: u.previous() != "", Tag: u.offer.Tag, Bytes: u.offer.asset(u.current).size, Received: u.received.Load(), Offer: u.offer.ID(), Pending: pending.Action,
		Delta: u.offer.Patch.Size > 0, Fallback: u.fallback, FullBytes: u.offer.ZIPSize, Rebuilt: u.rebuilt.Load()}
	v.Preview, v.PreviewReady, v.SettingsIssue = u.delivery.Preview, u.previewReady, u.settingsIssue
	v.Skipped = v.Offer != "" && v.Offer == u.delivery.Skip
	if u.delivery.Snoozed(time.Now()) {
		v.Later = u.delivery.Later
	}
	if u.shortage != nil {
		v.Need, v.Available = u.shortage.Need, u.shortage.Available
	}
	if err != nil {
		v.Phase = "invalid"
	}
	return v
}
func failure(err error) string {
	var path *os.PathError
	var spaceErr *space.Shortage
	switch {
	case errors.Is(err, ErrBusy):
		return "resources"
	case errors.Is(err, context.Canceled):
		return "canceled"
	case errors.Is(err, trust.Invalid):
		return "invalid"
	case errors.As(err, &spaceErr):
		return "space"
	case errors.As(err, &path) || errors.Is(err, space.Unknown):
		return "storage"
	default:
		return "offline"
	}
}

// start is called with mu held. Finishing and committing a download shares
// that lock with cancel, so the UI never reports cancellation after publish.
func (u *Service) start(fetch bool) {
	u.shortage = nil
	u.fallback = false
	u.rebuilt.Store(0)
	var ctx context.Context
	var cancel context.CancelFunc
	if fetch {
		// fetchAsset terminates stalled I/O. A progressing transfer has no
		// absolute time limit; close or cancel always joins the worker.
		ctx, cancel = context.WithCancel(context.Background())
		u.phase = "downloading"
		if u.schedule != nil {
			u.phase = "waiting"
		}
	} else {
		ctx, cancel = context.WithTimeout(context.Background(), 20*time.Second)
		u.phase = "checking"
		u.offer = proposal{}
	}
	u.received.Store(0)
	u.cancel = cancel
	ticket := u.offer
	preview := u.delivery.Preview
	u.wg.Add(1)
	go func() {
		defer u.wg.Done()
		defer cancel()
		var tmp string
		var err error
		var finish func(string)
		if fetch {
			if u.schedule != nil {
				a := ticket.asset(u.current)
				u.progress(ticket, retained(u.dir, a))
				finish, err = u.schedule(ctx, cancel, u.future.Load)
				u.mu.Lock()
				if ctx.Err() == nil && err == nil {
					u.phase = "downloading"
				}
				u.mu.Unlock()
			}
			if err == nil && ctx.Err() == nil {
				tmp, err = u.prepare(ctx, ticket)
			}
		} else {
			ticket, err = discover(ctx, u.client, u.key, u.high, u.retry, u.current, preview)
			ticket = u.preferPartial(ticket)
		}
		u.mu.Lock()
		defer u.mu.Unlock()
		if finish != nil {
			defer func() { finish(u.phase) }()
		}
		if tmp != "" {
			defer os.RemoveAll(tmp)
		}
		u.cancel = nil
		if ctx.Err() != nil {
			err = ctx.Err()
		}
		if err == nil && fetch {
			err = queue.Publish(u.dir, tmp, queue.Plan{Action: "update", From: u.current, Target: ticket.ZIPHash})
		}
		switch {
		case err != nil:
			u.phase = failure(err)
			errors.As(err, &u.shortage)
			if fetch {
				u.received.Store(retained(u.dir, u.offer.asset(u.current)))
			}
		case fetch:
			u.discardPatch(ticket)
			u.offer = proposal{}
			u.phase = "queued"
		case ticket.Wire == "":
			u.phase = "current"
		default:
			u.offer = ticket
			u.received.Store(retained(u.dir, ticket.asset(u.current)))
			u.phase = "available"
		}
	}()
}
func (u *Service) act(c command) int {
	if u.closed || u.key == nil {
		return http.StatusNotFound
	}
	bound := c.Action == "download" || c.Action == "skip" || c.Action == "unskip" || c.Action == "later"
	if bound != (c.Offer != "") {
		return http.StatusBadRequest
	}
	pending, err := queue.Load(u.dir)
	if err != nil {
		u.phase = "invalid"
		return 200
	}
	switch c.Action {
	case "status":
		return 200
	case "auto":
		if !u.automatic || u.checked || u.settingsIssue || u.delivery.Snoozed(time.Now()) || u.cancel != nil || pending.Action != "" {
			return 200
		}
		u.checked = true
		u.start(false)
	case "cancel":
		if u.cancel != nil {
			u.cancel()
			u.phase = "canceling"
		}
	case "enable", "disable":
		path := filepath.Join(u.dir, "manual")
		enable := c.Action == "enable"
		if u.automatic == enable {
			return 200
		}
		if enable {
			err = os.Remove(path)
		} else {
			var f *os.File
			f, err = os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
			if err == nil {
				err = f.Close()
			}
		}
		if err != nil {
			return 500
		}
		u.automatic = enable
		if !enable && u.phase == "checking" && u.cancel != nil {
			u.cancel()
			u.phase = "canceling"
		}
	case "preview", "stable", "skip", "unskip", "later", "now", "reset":
		if u.cancel != nil || pending.Action != "" || bound && c.Offer != u.offer.ID() {
			return 409
		}
		return u.configure(c)
	case "shortcut":
		if err = entry.Desktop(u.root); err != nil {
			if errors.Is(err, os.ErrExist) {
				return 409
			}
			return 500
		}
	case "check", "download", "rollback", "unqueue":
		if u.cancel != nil {
			return 409
		}
		if c.Action == "unqueue" {
			if pending.Action != "" && queue.Remove(u.dir) != nil {
				return 500
			}
			u.phase = "idle"
			return 200
		}
		if pending.Action != "" {
			return 409
		}
		switch c.Action {
		case "check":
			u.checked = true
			u.start(false)
		case "download":
			if c.Offer != u.offer.ID() {
				return 409
			}
			u.start(true)
		case "rollback":
			previous := u.previous()
			if previous == "" {
				return 409
			}
			tmp, e := os.MkdirTemp(u.dir, ".rollback-")
			if e != nil {
				return 500
			}
			defer os.Remove(tmp)
			if queue.Publish(u.dir, tmp, queue.Plan{Action: "rollback", From: u.current, Target: previous}) != nil {
				return 500
			}
			u.phase = "queued"
			u.offer = proposal{}
		}
	default:
		return 400
	}
	return 200
}

// configure runs under mu. A switch invalidates every previous offer,
// including an in-memory patch choice. The replay fence lives in desktop.json.
func (u *Service) configure(c command) int {
	p := u.delivery
	switch {
	case c.Action == "reset":
		if !u.settingsIssue {
			return 409
		}
		if queue.RecoverDelivery(u.dir) != nil {
			return 500
		}
		u.settingsIssue = false
		p = queue.Preferences{}
	case u.settingsIssue:
		return 409
	default:
		switch c.Action {
		case "preview", "stable":
			p.Preview = c.Action == "preview"
			if p.Preview && !u.previewReady {
				return 409
			}
			p.Later = 0
		case "skip":
			p.Skip = c.Offer
		case "unskip":
			if p.Skip != c.Offer {
				return 409
			}
			p.Skip = ""
		case "later":
			p.Later = time.Now().Add(24 * time.Hour).UnixMilli()
		case "now":
			p.Later = 0
		}
		if err := queue.SaveDelivery(u.dir, p); err != nil {
			return 500
		}
	}
	if c.Action == "preview" || c.Action == "stable" || c.Action == "reset" {
		u.phase = "idle"
		u.offer = proposal{}
		u.shortage = nil
		u.fallback = false
		u.rebuilt.Store(0)
		u.received.Store(0)
		u.checked = false
	}
	if c.Action == "later" {
		u.checked = false
	}
	u.delivery = p
	return 200
}

// ServeHTTP accepts only bounded desktop commands. The enclosing gateway
// must validate the capability against the session token before dispatch.
func (u *Service) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Method != "POST" || r.URL.Path != "/_host/updates" || r.URL.RawQuery != "" || len(r.Header.Values("Origin")) != 1 || r.Header.Get("Origin") != "http://"+r.Host || !strings.HasPrefix(r.Host, "127.0.0.1:") || r.Header.Get("Content-Type") != "application/json" || r.Header.Get("X-Host-Session") == "" {
		w.WriteHeader(403)
		return
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 512))
	dec.DisallowUnknownFields()
	var c command
	if dec.Decode(&c) != nil || dec.Decode(&struct{}{}) != io.EOF {
		w.WriteHeader(400)
		return
	}
	u.mu.Lock()
	code := u.act(c)
	var v view
	if code == 200 {
		v = u.view()
	}
	u.mu.Unlock()
	if code != 200 {
		w.WriteHeader(code)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}
