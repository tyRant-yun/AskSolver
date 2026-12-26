package jobs

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"time"
	"unicode/utf8"
)

// CompactVerifier is for a trusted, already verified, isolated payload copy
// and one immutable full CPU study. None of the paths come from job JSON.
// "saved" refers to the existing verified study. This never creates a study.
type CompactVerifier struct {
	Root     string
	Archive  string
	Manifest string
}

func archiveHash(ctx context.Context, path string) (string, int64, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", 0, err
	}
	defer f.Close()
	h := sha256.New()
	var size int64
	buf := make([]byte, 64<<10)
	for {
		if ctx.Err() != nil {
			return "", 0, ctx.Err()
		}
		n, e := f.Read(buf)
		h.Write(buf[:n])
		size += int64(n)
		if e == io.EOF {
			return hex.EncodeToString(h.Sum(nil)), size, nil
		}
		if e != nil {
			return "", 0, e
		}
	}
}

func (v CompactVerifier) Verify(ctx context.Context, r Request, _ func() error) (Outcome, error) {
	if r.Engine != "cpu" || r.Storage != "full" || !digest.MatchString(v.Manifest) || !filepath.IsAbs(v.Archive) || !filepath.IsAbs(v.Root) {
		return Outcome{}, ErrIdentity
	}
	sha, size, err := archiveHash(ctx, v.Archive)
	if err != nil || sha != r.InputSHA256 {
		return Outcome{}, ErrIdentity
	}
	data, err := json.Marshal(map[string]string{"action": "verify", "output": v.Archive, "digest": v.Manifest})
	if err != nil {
		return Outcome{}, err
	}
	p := process{exe: filepath.Join(v.Root, "compact", "python", "python.exe"), dir: v.Root,
		args: []string{"-I", "-B", filepath.Join(v.Root, "compact-entry.py")}, input: data, timeout: 15 * time.Second}
	b, forced, err := p.run(ctx)
	if err != nil {
		return Outcome{Forced: forced}, err
	}
	if !validReceipt(b, v.Manifest, size) {
		return Outcome{}, errProcess
	}
	again, _, err := archiveHash(ctx, v.Archive)
	if err != nil || again != sha {
		return Outcome{}, ErrIdentity
	}
	return Outcome{StudyKey: v.Manifest}, nil
}

func validReceipt(b []byte, manifest string, size int64) bool {
	if !utf8.Valid(b) {
		return false
	}
	lines := bytes.Split(bytes.TrimSpace(b), []byte{'\n'})
	var start struct{ Stage string }
	var end struct {
		Stage   string
		Receipt struct {
			Source, Mode, ManifestSHA256, GameID string
			ArchiveBytes, Nodes                  int64
		}
	}
	if len(lines) != 2 || json.Unmarshal(lines[0], &start) != nil || json.Unmarshal(lines[1], &end) != nil {
		return false
	}
	r := end.Receipt
	return start.Stage == "verifying" && end.Stage == "saved" && r.Source == "CPU" && r.Mode == "full" && r.ManifestSHA256 == manifest && r.ArchiveBytes == size && r.Nodes > 0 && digest.MatchString(r.GameID)
}
