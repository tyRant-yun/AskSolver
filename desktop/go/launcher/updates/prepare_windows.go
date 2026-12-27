//go:build windows && amd64

package updates

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"

	"asksolver.local/launcher/internal/delta"
	"asksolver.local/launcher/internal/queue"
	"asksolver.local/launcher/internal/space"
	"asksolver.local/launcher/internal/trust"
)

// Bytes already on disk are reflected in the free-space sample. The patch,
// reconstructed ZIP and staged version may coexist during a recovery check.
func (u *Service) demand(p proposal) int64 {
	a := p.asset(u.current)
	n := a.size - retained(u.dir, a)
	if p.Patch.Size > 0 {
		n += p.ZIPSize + p.Patch.Expanded
	}
	return n
}

func (u *Service) disk(n int64) error {
	if u.spaceCheck != nil {
		return u.spaceCheck(u.dir, n)
	}
	return space.Check(u.dir, n)
}

func (u *Service) preferPartial(p proposal) proposal {
	if p.Patch.Size > 0 {
		full := fullAsset(p.Ticket)
		if full.size-retained(u.dir, full) <= p.Patch.Size-retained(u.dir, p.asset(u.current)) {
			p.Patch = trust.Patch{}
		}
	}
	return p
}

// The scheduler accounts for this session only. Unpacking is checked again
// on launch, after all live work has released its reservations.
func (u *Service) progress(p proposal, n int64) {
	future := p.ZIPSize - n
	if p.Patch.Size > 0 {
		future += p.Patch.Size
	}
	u.future.Store(future)
	u.received.Store(n)
}

func (u *Service) full(ctx context.Context, p proposal) (string, error) {
	if err := u.disk(u.demand(p)); err != nil {
		return "", err
	}
	path, err := fetchAsset(ctx, u.client, u.dir, fullAsset(p.Ticket), func(n int64) { u.progress(p, n) })
	if err != nil {
		return "", err
	}
	// Legacy full tickets carry the ZIP digest but no expanded length. Inspect
	// only authenticated bytes. Preserve a complete partial on a low disk.
	expanded, err := space.Expanded(path, p.ZIPSize)
	if err != nil {
		return "", err
	}
	if err = u.disk(expanded); err != nil {
		return "", err
	}
	tmp, err := u.staging(p)
	if err != nil {
		return "", err
	}
	if err = os.Rename(path, filepath.Join(tmp, trust.ZIP)); err != nil {
		os.RemoveAll(tmp)
		return "", err
	}
	return tmp, nil
}

func (u *Service) staging(p proposal) (string, error) {
	tmp, e := os.MkdirTemp(u.dir, ".loading-")
	if e != nil {
		return "", e
	}
	if e = os.WriteFile(filepath.Join(tmp, trust.Metadata), []byte(p.Wire), 0600); e != nil {
		os.RemoveAll(tmp)
		return "", e
	}
	return tmp, nil
}

type rebuilding struct {
	dst      io.Writer
	progress func(int64) int64
}

func (w rebuilding) Write(b []byte) (int, error) {
	n, e := w.dst.Write(b)
	w.progress(int64(n))
	return n, e
}

func (u *Service) rebuild(ctx context.Context, p proposal, path string) (string, error) {
	root, err := os.OpenRoot(u.dir)
	if err != nil {
		return "", err
	}
	defer root.Close()
	a := p.asset(u.current)
	f, err := root.Open(a.partial())
	if err != nil {
		return "", err
	}
	defer f.Close()
	if n, e := inspectPartial(root, a, f); e != nil || n != a.size || path != filepath.Join(u.dir, a.partial()) {
		return "", trust.Invalid
	}
	if err = u.disk(p.ZIPSize + p.Patch.Expanded); err != nil {
		return "", err
	}
	tmp, err := u.staging(p)
	if err != nil {
		return "", err
	}
	good := false
	defer func() {
		if !good {
			u.future.Store(p.ZIPSize)
			_ = os.RemoveAll(tmp)
		}
	}()
	target := filepath.Join(tmp, trust.ZIP)
	out, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return "", err
	}
	u.mu.Lock()
	if ctx.Err() == nil {
		u.phase = "rebuilding"
	}
	u.mu.Unlock()
	base := filepath.Join(u.root, "versions", u.current, "app")
	err = delta.Apply(ctx, base, f, rebuilding{out, func(n int64) int64 {
		total := u.rebuilt.Add(n)
		u.future.Store(max(0, p.ZIPSize-total))
		return total
	}}, p.Ticket)
	if err == nil {
		err = out.Sync()
	}
	if err = errors.Join(err, out.Close()); err != nil {
		return "", err
	}
	n, err := space.Expanded(target, p.ZIPSize)
	if err != nil || n != p.Patch.Expanded {
		return "", trust.Invalid
	}
	if err = u.disk(n); err != nil {
		return "", err
	}
	good = true
	return tmp, nil
}

// A short read or network loss keeps the partial. A missing or bad patch or
// changed base can fall back once, always to the same authenticated release.
func (u *Service) prepare(ctx context.Context, p proposal) (string, error) {
	if p.Patch.Size == 0 {
		return u.full(ctx, p)
	}
	if err := u.disk(u.demand(p)); err != nil {
		return "", err
	}
	a := p.asset(u.current)
	path, err := fetchAsset(ctx, u.client, u.dir, a, func(n int64) { u.progress(p, n) })
	if err == nil {
		var tmp string
		tmp, err = u.rebuild(ctx, p, path)
		if err == nil {
			return tmp, nil
		}
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if !errors.Is(err, trust.Invalid) && !errors.Is(err, absent) && !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	u.future.Store(p.ZIPSize)
	u.discardPatch(p)
	p.Patch = trust.Patch{}
	u.mu.Lock()
	if ctx.Err() != nil {
		u.mu.Unlock()
		return "", ctx.Err()
	}
	u.offer = p
	u.phase = "downloading"
	u.fallback = true
	u.received.Store(0)
	u.rebuilt.Store(0)
	u.mu.Unlock()
	return u.full(ctx, p)
}

func (u *Service) discardPatch(p proposal) {
	if p.Patch.Size == 0 {
		return
	}
	a := p.asset(u.current)
	if retained(u.dir, a) == a.size && queue.Plain(u.dir, true) == nil {
		_ = os.Remove(filepath.Join(u.dir, a.partial()))
	}
}
