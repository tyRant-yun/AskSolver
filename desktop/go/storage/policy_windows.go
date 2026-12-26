//go:build windows && amd64

package storage

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"sync"
	"syscall"
)

// PolicyFacts are the expected frozen CPU source, not the hash of the
// transferred file or the identity of the reader doing import verification.
type PolicyFacts struct {
	InputSHA256          string `json:"inputSha256"`
	EngineSHA256         string `json:"engineSha256"`
	ManifestSHA256       string `json:"manifestSha256"`
	GameID               string `json:"gameId"`
	FrozenSourceSHA256   string `json:"frozenSourceSha256"`
	PhysicalPolicySHA256 string `json:"physicalPolicySha256"`
	Nodes                int64  `json:"nodes"`
}

type PolicySpec struct {
	WorkspaceID  string `json:"workspaceId"`
	JobID        string `json:"jobId"`
	Attempt      uint32 `json:"attempt"`
	FileSHA256   string `json:"fileSha256"`
	ArchiveBytes int64  `json:"archiveBytes"`
	PolicyFacts
}
type PolicyRef struct {
	PolicySpec
	Ticket string `json:"ticket"`
}
type PolicyVerification struct {
	PolicyFacts
	ReaderSHA256 string `json:"readerSha256"`
	Verified     bool   `json:"verified"`
}
type PolicyReceipt struct {
	PolicyRef
	ReaderSHA256 string `json:"readerSha256"`
	Verified     bool   `json:"verified"`
}
type PolicyPending struct {
	PolicyRef
	State string `json:"state"`
}

// PolicyVerifier is installed by the trusted host, never provided through a
// JSON request. Read path with the authoritative policy reader using digest
// as the expected manifest. Return independently observed facts after verify.
type PolicyVerifier func(ctx context.Context, path, digest string) (PolicyVerification, error)

type PolicyStore struct {
	s      *Store
	reader string
	verify PolicyVerifier
}

var (
	policyJob     = regexp.MustCompile("^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$")
	ErrUnverified = errors.New("policy validation required")
)

func (s *Store) Policies(readerSHA256 string, verify PolicyVerifier) (*PolicyStore, error) {
	if !digestPattern.MatchString(readerSHA256) || verify == nil {
		return nil, ErrInvalid
	}
	return &PolicyStore{s, readerSHA256, verify}, nil
}

func (spec PolicySpec) valid(workspace string) bool {
	if spec.WorkspaceID != workspace || spec.Attempt == 0 || !policyJob.MatchString(spec.JobID) || spec.ArchiveBytes < 1 || spec.ArchiveBytes > MaxBytes || spec.Nodes < 1 || spec.Nodes >= 1<<53 {
		return false
	}
	for _, d := range []string{spec.InputSHA256, spec.EngineSHA256, spec.GameID, spec.ManifestSHA256, spec.FileSHA256, spec.FrozenSourceSHA256, spec.PhysicalPolicySHA256} {
		if !digestPattern.MatchString(d) {
			return false
		}
	}
	return true
}
func (spec PolicySpec) text() string { b, _ := json.Marshal(spec); return string(b) }
func (ref PolicyRef) path(dir string, published bool) string {
	name := "policy-" + ref.Ticket + ".part"
	if published {
		name = "policy-" + ref.FileSHA256 + "-" + ref.Ticket + ".rls"
	}
	return filepath.Join(dir, name)
}

// Busy jobs never queue behind unrelated streams. The guard belongs to Store,
// so two facades cannot operate concurrently on one attempt.
type policyGuard struct {
	sync.Mutex
	active map[string]bool
}

func (p *PolicyStore) begin(ctx context.Context, spec PolicySpec) (func(), error) {
	if e := ctx.Err(); e != nil {
		return nil, e
	}
	if !spec.valid(p.s.id) {
		return nil, ErrInvalid
	}
	g := &p.s.policy
	g.Lock()
	defer g.Unlock()
	if g.active[spec.JobID] || len(g.active) >= 4 {
		return nil, ErrBusy
	}
	if g.active == nil {
		g.active = make(map[string]bool)
	}
	g.active[spec.JobID] = true
	return func() { g.Lock(); delete(g.active, spec.JobID); g.Unlock() }, nil
}

type policyRow struct {
	PolicyPending
	id, stamp, receipt string
}

func (p *PolicyStore) row(ctx context.Context, ref PolicyRef) (policyRow, error) {
	var row policyRow
	if !digestPattern.MatchString(ref.Ticket) || !ref.valid(p.s.id) {
		return row, ErrInvalid
	}
	err := p.s.access(ctx, func(db *database) error {
		rows, e := db.query("SELECT state,file_id,stamp,receipt FROM policy_files WHERE ticket=? AND spec=?", ref.Ticket, ref.text())
		if e != nil {
			return e
		}
		if len(rows) != 1 {
			return ErrUnavailable
		}
		a := rows[0]
		row = policyRow{PolicyPending{ref, a[0]}, a[1], a[2], a[3]}
		return nil
	})
	return row, err
}

func (p *PolicyStore) Pending(ctx context.Context, after string, limit int) ([]PolicyPending, error) {
	if limit < 1 || limit > 100 || after != "" && !digestPattern.MatchString(after) {
		return nil, ErrInvalid
	}
	list := make([]PolicyPending, 0, limit)
	err := p.s.access(ctx, func(db *database) error {
		rows, e := db.query("SELECT ticket,spec,state FROM policy_files WHERE state IN ('writing','unverified','verified') AND ticket>? ORDER BY ticket LIMIT ?", after, decimal(int64(limit)))
		if e != nil {
			return e
		}
		for _, r := range rows {
			item := PolicyPending{PolicyRef: PolicyRef{Ticket: r[0]}, State: r[2]}
			if json.Unmarshal([]byte(r[1]), &item.PolicySpec) != nil || item.text() != r[1] || !item.valid(p.s.id) || !digestPattern.MatchString(item.Ticket) {
				return ErrCorrupt
			}
			list = append(list, item)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return list, nil
}

// Stage reserves ownership before creating a file. Return the durable ticket
// even on transfer failure. No expected source facts come from an upload UI.
func (p *PolicyStore) Stage(ctx context.Context, spec PolicySpec, src io.Reader) (PolicyRef, error) {
	if src == nil {
		return PolicyRef{}, ErrInvalid
	}
	end, e := p.begin(ctx, spec)
	if e != nil {
		return PolicyRef{}, e
	}
	defer end()
	var b [32]byte
	if _, e = rand.Read(b[:]); e != nil {
		return PolicyRef{}, e
	}
	ref := PolicyRef{spec, hex.EncodeToString(b[:])}
	e = p.s.write(ctx, func(db *database) error {
		rows, e := db.query("SELECT attempt,state FROM policy_files WHERE job=? ORDER BY attempt DESC LIMIT 1", spec.JobID)
		if e != nil {
			return e
		}
		if len(rows) > 0 {
			n, e := strconv.ParseUint(rows[0][0], 10, 32)
			if e != nil {
				return ErrCorrupt
			}
			if uint64(spec.Attempt) <= n {
				return ErrConflict
			}
			if rows[0][1] != "discarded" && rows[0][1] != "published" {
				return ErrBusy
			}
		}
		return db.exec("INSERT INTO policy_files(ticket,job,attempt,spec,state) VALUES(?,?,?,?,'writing')", ref.Ticket, spec.JobID, decimal(int64(spec.Attempt)), spec.text())
	})
	if e != nil {
		return PolicyRef{}, e
	}
	f, e := os.OpenFile(ref.path(p.s.dir, false), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if e != nil {
		return ref, e
	}
	defer f.Close()
	id, e := fileID(f)
	if e != nil {
		return ref, e
	}
	if e = p.s.write(context.WithoutCancel(ctx), func(db *database) error {
		return db.exec("UPDATE policy_files SET file_id=? WHERE ticket=?", id, ref.Ticket)
	}); e != nil {
		return ref, e
	}
	return ref, p.receive(ctx, ref, src, f, 0)
}

// Offset is the current on-disk length, not proof that the prefix is valid.
// A full hash is mandatory at verification even after an exact offset match.
func (p *PolicyStore) Offset(ctx context.Context, ref PolicyRef) (int64, error) {
	end, e := p.begin(ctx, ref.PolicySpec)
	if e != nil {
		return 0, e
	}
	defer end()
	r, e := p.row(ctx, ref)
	if e != nil {
		return 0, e
	}
	if r.State != "writing" {
		return 0, ErrConflict
	}
	f, e := openFile(ref.path(p.s.dir, false), r.id, -1)
	if e != nil {
		return 0, e
	}
	defer f.Close()
	fi, e := f.Stat()
	if e != nil {
		return 0, e
	}
	if fi.Size() > ref.ArchiveBytes {
		return 0, ErrCorrupt
	}
	return fi.Size(), nil
}

func (p *PolicyStore) Resume(ctx context.Context, ref PolicyRef, offset int64, src io.Reader) error {
	if src == nil || offset < 0 || offset > ref.ArchiveBytes {
		return ErrInvalid
	}
	end, e := p.begin(ctx, ref.PolicySpec)
	if e != nil {
		return e
	}
	defer end()
	r, e := p.row(ctx, ref)
	if e != nil {
		return e
	}
	if r.State != "writing" {
		return ErrConflict
	}
	file := ref.path(p.s.dir, false)
	name, e := syscall.UTF16PtrFromString(file)
	if e != nil {
		return e
	}
	h, e := syscall.CreateFile(name, syscall.GENERIC_WRITE|syscall.GENERIC_READ, 0, nil, syscall.OPEN_EXISTING, syscall.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if e != nil {
		return e
	}
	f := os.NewFile(uintptr(h), file)
	defer f.Close()
	id, e := fileID(f)
	if e != nil || id != r.id {
		return ErrCorrupt
	}
	pos, e := f.Seek(0, io.SeekEnd)
	if e != nil {
		return e
	}
	if pos != offset {
		return ErrConflict
	}
	return p.receive(ctx, ref, src, f, pos)
}

// Cancellation closes an interruptible source. The caller supplies a reader
// that can be closed concurrently, or implements its own bounded Read.
func (p *PolicyStore) receive(ctx context.Context, ref PolicyRef, src io.Reader, f *os.File, offset int64) error {
	if closer, ok := src.(io.ReadCloser); ok {
		done := make(chan struct{})
		stop := context.AfterFunc(ctx, func() { defer close(done); _ = closer.Close() })
		defer func() {
			if !stop() {
				<-done
			}
		}()
	}
	remaining := ref.ArchiveBytes - offset
	buf := make([]byte, PageSize)
	for {
		if e := ctx.Err(); e != nil {
			return e
		}
		want := min(int64(len(buf)), remaining+1)
		n, e := src.Read(buf[:want])
		if err := ctx.Err(); err != nil {
			return err
		}
		if n < 0 || int64(n) > want || int64(n) > remaining {
			return ErrCorrupt
		}
		if n > 0 {
			if _, err := f.Write(buf[:n]); err != nil {
				return err
			}
			remaining -= int64(n)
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
	if remaining != 0 {
		return io.ErrUnexpectedEOF
	}
	if e := f.Sync(); e != nil {
		return e
	}
	if e := f.Close(); e != nil {
		return e
	}
	return p.s.write(ctx, func(db *database) error {
		return db.exec("UPDATE policy_files SET state='unverified' WHERE ticket=?", ref.Ticket)
	})
}
