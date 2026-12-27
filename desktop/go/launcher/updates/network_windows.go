//go:build windows && amd64

package updates

import (
	"context"
	"crypto/rsa"

	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"

	"asksolver.local/launcher/internal/delta"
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
func newRequest(ctx context.Context, address string) (*http.Request, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", address, nil)
	if err != nil || !allowed(req.URL) {
		return nil, trust.Invalid
	}
	req.Header.Set("User-Agent", "AskSolver-DesktopV1-Update/1")
	req.Header.Set("Accept-Encoding", "identity")
	return req, nil
}

func get(ctx context.Context, c *http.Client, address string, limit int64) (io.ReadCloser, error) {
	req, err := newRequest(ctx, address)
	if err != nil {
		return nil, err
	}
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

type proposal struct {
	trust.Ticket
	Patch trust.Patch
}

func (p proposal) asset(current string) artifact {
	if p.Patch.Size == 0 {
		return fullAsset(p.Ticket)
	}
	return artifact{tag: p.Tag, name: trust.PatchName(current), hash: p.Patch.Hash, size: p.Patch.Size}
}

// The listing is a discovery hint only. Never follow URLs or display notes
// from it. Strict numeric tags form part of the fixed official asset URL.
func discover(ctx context.Context, c *http.Client, key *rsa.PublicKey, floor trust.Ticket, retry bool, current string, preview bool) (proposal, error) {
	raw, err := metadata(ctx, c, feed, 1<<20)
	if err != nil {
		return proposal{}, err
	}
	var rows []listing
	if json.Unmarshal(raw, &rows) != nil || rows == nil || len(rows) > 15 {
		return proposal{}, trust.Invalid
	}
	best := proposal{}
	var patch bool
	name := trust.PatchName(current)
	n := 0
	for _, r := range rows {
		channel := trust.ChannelFor(r.Tag)
		pre := channel == trust.PreviewChannel
		if r.Draft || channel == "" || r.Prerelease != pre || pre && !preview || (!trust.Newer(r.Tag, floor.Tag) && !(retry && r.Tag == floor.Tag)) {
			continue
		}
		var ticket, zip, file, proof bool
		for _, a := range r.Assets {
			file = file || a.Name == name
			proof = proof || a.Name == name+".ticket"
			ticket = ticket || a.Name == trust.Metadata
			zip = zip || a.Name == trust.ZIP
		}
		if !ticket && !zip {
			continue
		}
		if !ticket || !zip {
			return proposal{}, trust.Invalid
		}
		if n >= 4 {
			break
		}
		n++
		b, err := metadata(ctx, c, assets+r.Tag+"/"+trust.Metadata, trust.MaxTicket)
		if err != nil {
			return proposal{}, err
		}
		t, err := trust.Verify(key, string(b))
		if err != nil || t.Tag != r.Tag || (t.Sequence <= floor.Sequence && !(retry && t.Wire == floor.Wire)) {
			return proposal{}, trust.Invalid
		}
		if best.Wire != "" && best.Wire != t.Wire && (t.Sequence == best.Sequence || t.Tag == best.Tag || trust.Newer(t.Tag, best.Tag) != (t.Sequence > best.Sequence)) {
			return proposal{}, trust.Invalid
		}
		if t.Sequence > best.Sequence {
			best.Ticket = t
			patch = name != "" && file && proof
		}
	}
	// A missing or unusable optimization cannot grant authority or block
	// discovery of an independently signed full release.
	if patch {
		raw, e := metadata(ctx, c, assets+best.Tag+"/"+name+".ticket", trust.MaxTicket)
		if e == nil {
			p, err := trust.VerifyPatch(key, string(raw), current, best.Ticket)
			if err == nil && delta.Useful(p.Size, best.ZIPSize) {
				best.Patch = p
			}
		}
	}
	return best, ctx.Err()
}

func fullAsset(t trust.Ticket) artifact {
	return artifact{tag: t.Tag, name: trust.ZIP, hash: t.ZIPHash, size: t.ZIPSize}
}
