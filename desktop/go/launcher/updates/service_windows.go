//go:build windows && amd64

// Package updates implements the product host's session-protected update
// handler. It never executes an asset or writes into an application version.
package updates

import (
	"context"
	"crypto/rsa"
	"crypto/sha256"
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
	"asksolver.local/launcher/internal/trust"
)

type view struct {
	Phase     string `json:"phase"`
	Automatic bool   `json:"automatic"`
	Rollback  bool   `json:"rollback"`
	Tag       string `json:"tag,omitempty"`
	Bytes     int64  `json:"bytes,omitempty"`
	Received  int64  `json:"received,omitempty"`
	Offer     string `json:"offer,omitempty"`
	Pending   string `json:"pending,omitempty"`
}

type command struct {
	Action string `json:"action"`
	Offer  string `json:"offer,omitempty"`
}

// Service owns one background request and its transport. ServeHTTP may run
// concurrently. The gateway must authenticate the exact origin and session.
type Service struct {
	mu                                sync.Mutex
	wg                                sync.WaitGroup
	closed, automatic, checked, retry bool
	cancel                            context.CancelFunc
	key                               *rsa.PublicKey
	client                            *http.Client
	dir, root, current                string
	high, offer                       trust.Ticket
	received                          atomic.Int64
	phase                             string
}

// New binds to a verified version's app directory. A development tree or
// missing pin leaves the bridge disabled. It performs no network requests.
func New(root string) *Service {
	tr := &http.Transport{
		DialContext:         (&net.Dialer{Timeout: 10 * time.Second}).DialContext,
		TLSHandshakeTimeout: 10 * time.Second, ResponseHeaderTimeout: 12 * time.Second,
		DisableCompression: true, IdleConnTimeout: 15 * time.Second, MaxConnsPerHost: 2,
	}
	u := &Service{client: client(tr), phase: "idle"}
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
	if err != nil || json.Unmarshal(raw, &id) != nil || id.Channel != trust.Channel {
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
	u.high = high
	// A user can retry the exact signed ticket after canceling its first
	// launch. Failed and explicitly reverted releases remain fenced.
	active, e := trust.Verify(key, state.Active)
	u.retry = state.Retry && e == nil && active.ZIPHash == u.current && active.Sequence < high.Sequence
	u.key = key
	return u
}

type selection struct {
	Active, Highest, Previous string
	Retry                     bool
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
func offerID(t trust.Ticket) string {
	if t.Wire == "" {
		return ""
	}
	return fmt.Sprintf("%x", sha256.Sum256([]byte(t.Wire)))
}
func (u *Service) view() view {
	pending, err := queue.Load(u.dir)
	v := view{Phase: u.phase, Automatic: u.automatic, Rollback: u.previous() != "", Tag: u.offer.Tag, Bytes: u.offer.ZIPSize, Received: u.received.Load(), Offer: offerID(u.offer), Pending: pending.Action}
	if err != nil {
		v.Phase = "invalid"
	}
	return v
}
func failure(err error) string {
	var path *os.PathError
	switch {
	case errors.Is(err, context.Canceled):
		return "canceled"
	case errors.Is(err, trust.Invalid):
		return "invalid"
	case errors.As(err, &path):
		return "storage"
	default:
		return "offline"
	}
}

// start is called with mu held. Finishing and committing a download shares
// that lock with cancel, so the UI never reports cancellation after publish.
func (u *Service) start(fetch bool) {
	duration := 20 * time.Second
	u.phase = "checking"
	if fetch {
		duration = 20 * time.Minute
		u.phase = "downloading"
	} else {
		u.offer = trust.Ticket{}
	}
	ctx, cancel := context.WithTimeout(context.Background(), duration)
	u.received.Store(0)
	u.cancel = cancel
	ticket := u.offer
	u.wg.Add(1)
	go func() {
		defer u.wg.Done()
		defer cancel()
		var tmp string
		var err error
		if fetch {
			tmp, err = prepare(ctx, u.client, u.dir, ticket, u.received.Store)
			if tmp != "" {
				defer os.RemoveAll(tmp)
			}
		} else {
			ticket, err = discover(ctx, u.client, u.key, u.high, u.retry)
		}
		u.mu.Lock()
		defer u.mu.Unlock()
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
		case fetch:
			u.offer = trust.Ticket{}
			u.phase = "queued"
		case ticket.Wire == "":
			u.phase = "current"
		default:
			u.offer = ticket
			u.phase = "available"
		}
	}()
}
func (u *Service) act(c command) int {
	if u.closed || u.key == nil {
		return http.StatusNotFound
	}
	if (c.Action == "download") != (c.Offer != "") {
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
		if !u.automatic || u.checked || u.cancel != nil || pending.Action != "" {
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
			if c.Offer != offerID(u.offer) {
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
			u.offer = trust.Ticket{}
		}
	default:
		return 400
	}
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
