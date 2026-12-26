//go:build windows && amd64

package updates

import (
	"context"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"asksolver.local/launcher/internal/trust"
)

const feed = "https://api.github.com/repos/tyRant-yun/AskSolver/releases?per_page=15"
const assets = "https://github.com/tyRant-yun/AskSolver/releases/download/"

func allowed(u *url.URL) bool {
	if u.Scheme != "https" || u.User != nil || u.Fragment != "" {
		return false
	}
	switch u.Host {
	case "api.github.com", "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com":
		return true
	}
	return false
}

func client(rt http.RoundTripper) *http.Client {
	return &http.Client{Transport: rt, CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 5 || !allowed(req.URL) {
			return trust.Invalid
		}
		req.Header.Del("Referer")
		return nil
	}}
}
func get(ctx context.Context, c *http.Client, address string, limit int64) (io.ReadCloser, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", address, nil)
	if err != nil || !allowed(req.URL) {
		return nil, trust.Invalid
	}
	req.Header.Set("User-Agent", "AskSolver-DesktopV1-Update/1")
	req.Header.Set("Accept-Encoding", "identity")
	resp, err := c.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != 200 || resp.ContentLength > limit {
		resp.Body.Close()
		if resp.StatusCode != 200 {
			return nil, fmt.Errorf("update response %d", resp.StatusCode)
		}
		return nil, trust.Invalid
	}
	return resp.Body, nil
}
func metadata(ctx context.Context, c *http.Client, address string, limit int64) ([]byte, error) {
	body, err := get(ctx, c, address, limit)
	if err != nil {
		return nil, err
	}
	defer body.Close()
	raw, err := io.ReadAll(io.LimitReader(body, limit+1))
	if int64(len(raw)) > limit {
		return nil, trust.Invalid
	}
	return raw, err
}

type listing struct {
	Tag               string `json:"tag_name"`
	Draft, Prerelease bool
	Assets            []struct{ Name string }
}

// The listing is a discovery hint only. Never follow URLs or display notes
// from it. Strict numeric tags form part of the fixed official asset URL.
func discover(ctx context.Context, c *http.Client, key *rsa.PublicKey, floor trust.Ticket, retry bool) (trust.Ticket, error) {
	raw, err := metadata(ctx, c, feed, 1<<20)
	if err != nil {
		return trust.Ticket{}, err
	}
	var rows []listing
	if json.Unmarshal(raw, &rows) != nil || rows == nil || len(rows) > 15 {
		return trust.Ticket{}, trust.Invalid
	}
	best := trust.Ticket{}
	n := 0
	for _, r := range rows {
		if r.Draft || r.Prerelease || (!trust.Newer(r.Tag, floor.Tag) && !(retry && r.Tag == floor.Tag)) {
			continue
		}
		var ticket, zip bool
		for _, a := range r.Assets {
			ticket = ticket || a.Name == trust.Metadata
			zip = zip || a.Name == trust.ZIP
		}
		if !ticket && !zip {
			continue
		}
		if !ticket || !zip {
			return trust.Ticket{}, trust.Invalid
		}
		if n >= 4 {
			break
		}
		n++
		b, err := metadata(ctx, c, assets+r.Tag+"/"+trust.Metadata, trust.MaxTicket)
		if err != nil {
			return trust.Ticket{}, err
		}
		t, err := trust.Verify(key, string(b))
		if err != nil || t.Tag != r.Tag || (t.Sequence <= floor.Sequence && !(retry && t.Wire == floor.Wire)) {
			return trust.Ticket{}, trust.Invalid
		}
		if best.Wire != "" && best.Wire != t.Wire && (t.Sequence == best.Sequence || t.Tag == best.Tag || trust.Newer(t.Tag, best.Tag) != (t.Sequence > best.Sequence)) {
			return trust.Ticket{}, trust.Invalid
		}
		if t.Sequence > best.Sequence {
			best = t
		}
	}
	return best, nil
}

// A slow or stalled response may not hold an installation open indefinitely.
// On shutdown Close cancels the request and waits for this function to finish.
func download(ctx context.Context, c *http.Client, dir string, t trust.Ticket, progress func(int64)) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	idle := time.AfterFunc(30*time.Second, cancel)
	defer idle.Stop()
	body, err := get(ctx, c, assets+t.Tag+"/"+trust.ZIP, t.ZIPSize)
	if err != nil {
		return err
	}
	defer body.Close()
	out, err := os.OpenFile(filepath.Join(dir, trust.ZIP), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer out.Close()
	h := sha256.New()
	var size int64
	buffer := make([]byte, 128<<10)
	for {
		n, e := body.Read(buffer)
		if n > 0 {
			idle.Reset(30 * time.Second)
			size += int64(n)
			if size > t.ZIPSize {
				return trust.Invalid
			}
			if _, err = out.Write(buffer[:n]); err != nil {
				return err
			}
			h.Write(buffer[:n])
			progress(size)
		}
		if e == io.EOF {
			break
		}
		if e != nil {
			return e
		}
		if n == 0 {
			return io.ErrNoProgress
		}
	}
	if size != t.ZIPSize || hex.EncodeToString(h.Sum(nil)) != t.ZIPHash {
		return trust.Invalid
	}
	if err = errors.Join(out.Sync(), out.Close()); err != nil {
		return err
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, trust.Metadata), []byte(t.Wire), 0600)
}

func prepare(ctx context.Context, c *http.Client, dir string, t trust.Ticket, progress func(int64)) (string, error) {
	tmp, err := os.MkdirTemp(dir, ".loading-")
	if err != nil {
		return "", err
	}
	if err = download(ctx, c, tmp, t, progress); err != nil {
		os.RemoveAll(tmp)
		return "", err
	}
	return tmp, nil
}
