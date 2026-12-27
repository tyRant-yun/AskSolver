//go:build windows && amd64

// Package storage owns the Windows desktop activity database. The separate
// experimental Store uses private workspaces and never reads user archives.
package storage

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"syscall"
)

const catalog = "storage-v1.sqlite"

var (
	ErrClosed     = errors.New("storage closed")
	ErrConflict   = errors.New("REVISION_CONFLICT")
	ErrReplay     = errors.New("IDEMPOTENCY_CONFLICT")
	ErrWorkspace  = errors.New("workspace mismatch")
	idPattern     = regexp.MustCompile("^[A-Za-z0-9_.:-]{1,128}$")
	digestPattern = regexp.MustCompile("^[0-9a-f]{64}$")
)

func Digest(data []byte) string { sum := sha256.Sum256(data); return hex.EncodeToString(sum[:]) }

type Store struct {
	dir, id              string
	owner                *os.File
	db                   *database
	gate, files, readers chan struct{}
	policy               policyGuard
}

func Create(ctx context.Context, dir, workspaceID string) (*Store, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if !idPattern.MatchString(workspaceID) {
		return nil, ErrInvalid
	}
	if err := os.Mkdir(dir, 0700); err != nil {
		return nil, err
	}
	if err := os.WriteFile(filepath.Join(dir, "storage-v1.owner"), []byte("asksolver.local/storage/1\n"+workspaceID), 0600); err != nil {
		return nil, err
	}
	return openStore(dir, workspaceID, true)
}
func Open(ctx context.Context, dir, workspaceID string) (*Store, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	return openStore(dir, workspaceID, false)
}
func openStore(dir, id string, create bool) (*Store, error) {
	if !idPattern.MatchString(id) {
		return nil, ErrInvalid
	}
	dir, err := filepath.Abs(dir)
	if err != nil {
		return nil, err
	}
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return nil, ErrWorkspace
	}
	name, err := syscall.UTF16PtrFromString(filepath.Join(dir, "storage-v1.owner"))
	if err != nil {
		return nil, err
	}
	h, err := syscall.CreateFile(name, syscall.GENERIC_READ, 0, nil, syscall.OPEN_EXISTING, syscall.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if errors.Is(err, syscall.Errno(32)) {
		return nil, ErrBusy
	}
	if err != nil {
		return nil, ErrWorkspace
	}
	owner := os.NewFile(uintptr(h), "storage-v1.owner")
	ok := false
	defer func() {
		if !ok {
			owner.Close()
		}
	}()
	if _, err := fileID(owner); err != nil {
		return nil, ErrWorkspace
	}
	var b [256]byte
	n, err := owner.Read(b[:])
	if err != nil || string(b[:n]) != "asksolver.local/storage/1\n"+id {
		return nil, ErrWorkspace
	}
	path := filepath.Join(dir, catalog)
	for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
		f, err := os.Lstat(path + suffix)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil || !f.Mode().IsRegular() || create {
			return nil, ErrWorkspace
		}
		file, err := os.Open(path + suffix)
		if err != nil {
			return nil, err
		}
		_, err = fileID(file)
		file.Close()
		if err != nil {
			return nil, ErrWorkspace
		}
	}
	db, err := openDB(path, create)
	if err != nil {
		return nil, err
	}
	defer func() {
		if !ok {
			db.close()
		}
	}()
	if err = db.exec("PRAGMA busy_timeout=80"); err != nil {
		return nil, err
	}
	if !create {
		actual, e := db.one("SELECT workspace FROM meta WHERE singleton=1 AND schema_version=2")
		if e != nil {
			return nil, e
		}
		if actual != id {
			return nil, ErrWorkspace
		}
	}
	journal, e := db.one("PRAGMA journal_mode=WAL")
	if e != nil {
		return nil, e
	}
	if journal != "wal" {
		return nil, errors.New("WAL unavailable")
	}
	for _, q := range []string{"PRAGMA synchronous=FULL", "PRAGMA wal_autocheckpoint=512", "PRAGMA trusted_schema=OFF", "PRAGMA cache_size=-2048"} {
		if err := db.exec(q); err != nil {
			return nil, err
		}
	}
	if create {
		for _, q := range []string{
			"BEGIN IMMEDIATE",
			"CREATE TABLE meta(singleton INTEGER PRIMARY KEY CHECK(singleton=1),schema_version INTEGER NOT NULL,workspace TEXT NOT NULL, revision INTEGER NOT NULL)",
			"CREATE TABLE current_line(singleton INTEGER PRIMARY KEY CHECK(singleton=1),body TEXT NOT NULL,digest TEXT NOT NULL)",
			"CREATE TABLE receipts(request TEXT PRIMARY KEY,expected INTEGER NOT NULL,digest TEXT NOT NULL,reply TEXT NOT NULL)",
			"CREATE TABLE outbox(revision INTEGER PRIMARY KEY,event TEXT NOT NULL)",
			"CREATE TABLE archives(ticket TEXT PRIMARY KEY, manifest TEXT UNIQUE NOT NULL, state TEXT NOT NULL, file_id TEXT NOT NULL, pages TEXT NOT NULL)",
			"CREATE INDEX pending ON archives(ticket) WHERE state!='published'",
			`CREATE TABLE policy_files(
 ticket TEXT PRIMARY KEY,job TEXT NOT NULL,attempt INTEGER NOT NULL,spec TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('writing','unverified','verified','published','discarded')),
 file_id TEXT NOT NULL DEFAULT '',stamp TEXT NOT NULL DEFAULT '',receipt TEXT NOT NULL DEFAULT '',
 UNIQUE(job,attempt))`,
			"CREATE INDEX policy_pending ON policy_files(ticket) WHERE state IN ('writing','unverified','verified')",
		} {
			if err = db.exec(q); err != nil {
				return nil, err
			}
		}
		if err = db.exec("INSERT INTO meta VALUES(1,2,?,0)", id); err != nil {
			return nil, err
		}
		if err = db.exec("COMMIT"); err != nil {
			return nil, err
		}
	}
	ok = true
	return &Store{dir: dir, id: id, owner: owner, db: db, gate: make(chan struct{}, 1), files: make(chan struct{}, 1), readers: make(chan struct{}, 2)}, nil
}

func lock(ctx context.Context, gate chan struct{}) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case gate <- struct{}{}:
	}
	if err := ctx.Err(); err != nil {
		<-gate
		return err
	}
	return nil
}
func (s *Store) access(ctx context.Context, fn func(*database) error) error {
	if err := lock(ctx, s.gate); err != nil {
		return err
	}
	defer func() { <-s.gate }()
	if s.db == nil {
		return ErrClosed
	}
	return fn(s.db)
}
func (s *Store) Close() error {
	s.policy.Lock()
	defer s.policy.Unlock()
	if len(s.policy.active) != 0 || len(s.readers) != 0 {
		return ErrBusy
	}
	select {
	case s.files <- struct{}{}:
	default:
		return ErrBusy
	}
	defer func() { <-s.files }()
	s.gate <- struct{}{}
	defer func() { <-s.gate }()
	if s.db == nil {
		return nil
	}
	err := s.db.close()
	s.db = nil
	return errors.Join(err, s.owner.Close())
}
func (s *Store) write(ctx context.Context, fn func(*database) error) error {
	return s.access(ctx, func(db *database) error {
		if err := db.exec("BEGIN IMMEDIATE"); err != nil {
			return err
		}
		done := false
		defer func() {
			if !done {
				_ = db.exec("ROLLBACK")
			}
		}()
		if err := fn(db); err != nil {
			return err
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		if err := db.exec("COMMIT"); err != nil {
			return err
		}
		done = true
		return nil
	})
}

type Snapshot struct {
	WorkspaceID string          `json:"workspaceId"`
	Revision    int64           `json:"revision"`
	Line        json.RawMessage `json:"line"`
}
type Receipt struct {
	OK              bool     `json:"ok"`
	ContractVersion string   `json:"contractVersion"`
	WorkspaceID     string   `json:"workspaceId"`
	Revision        int64    `json:"revision"`
	RequestID       string   `json:"requestId"`
	ArtifactRefs    []string `json:"artifactRefs"`
	Data            struct {
		PayloadHash string `json:"payloadHash"`
	} `json:"data"`
}

func (s *Store) ReadSnapshot(ctx context.Context, workspaceID string) (Snapshot, error) {
	if workspaceID != s.id {
		return Snapshot{}, ErrWorkspace
	}
	snap := Snapshot{WorkspaceID: workspaceID}
	err := s.access(ctx, func(db *database) error {
		rows, err := db.query("SELECT revision,coalesce(body,''),coalesce(digest,'') FROM meta LEFT JOIN current_line USING(singleton)")
		if err != nil {
			return err
		}
		if len(rows) != 1 {
			return ErrCorrupt
		}
		row := rows[0]
		snap.Revision, err = strconv.ParseInt(row[0], 10, 64)
		if err != nil || snap.Revision < 0 || snap.Revision >= 1<<53 {
			return ErrCorrupt
		}
		if snap.Revision == 0 && row[1] == "" && row[2] == "" {
			return nil
		}
		snap.Line = json.RawMessage(row[1])
		if snap.Revision == 0 || Digest(snap.Line) != row[2] || !validLine(snap.Line) {
			return ErrCorrupt
		}
		return nil
	})
	if err != nil {
		return Snapshot{}, err
	}
	return snap, nil
}

// Commit stores one HU line. payloadHash binds the exact UTF-8 file bytes.
// Scope also binds the workspace, request ID and original expected revision.
func (s *Store) Commit(ctx context.Context, workspaceID, requestID string, expectedRevision int64, payloadHash string, changes json.RawMessage) (Receipt, error) {
	if workspaceID != s.id {
		return Receipt{}, ErrWorkspace
	}
	if err := ctx.Err(); err != nil {
		return Receipt{}, err
	}
	if !idPattern.MatchString(requestID) || expectedRevision < 0 || expectedRevision >= 1<<53-1 || !validLine(changes) || Digest(changes) != payloadHash {
		return Receipt{}, ErrInvalid
	}
	var reply Receipt
	err := s.write(ctx, func(db *database) error {
		rows, err := db.query("SELECT expected,digest,reply FROM receipts WHERE request=?", requestID)
		if err != nil {
			return err
		}
		if len(rows) > 0 {
			r := rows[0]
			if r[0] != decimal(expectedRevision) || r[1] != payloadHash {
				return ErrReplay
			}
			if json.Unmarshal([]byte(r[2]), &reply) != nil || !reply.OK || reply.RequestID != requestID || reply.Revision != expectedRevision+1 || reply.WorkspaceID != s.id || reply.Data.PayloadHash != payloadHash || reply.ContractVersion != "riverline-analysis/1" || reply.ArtifactRefs == nil || len(reply.ArtifactRefs) != 0 {
				return ErrCorrupt
			}
			return nil
		}
		rev, err := db.one("SELECT revision FROM meta")
		if err != nil {
			return err
		}
		if rev != decimal(expectedRevision) {
			return ErrConflict
		}
		reply = Receipt{OK: true, ContractVersion: "riverline-analysis/1", WorkspaceID: s.id, Revision: expectedRevision + 1, RequestID: requestID, ArtifactRefs: []string{}}
		reply.Data.PayloadHash = payloadHash
		raw, err := json.Marshal(reply)
		if err != nil {
			return err
		}
		if err = db.exec("INSERT OR REPLACE INTO current_line VALUES(1,?,?)", string(changes), payloadHash); err != nil {
			return err
		}
		if err = db.exec("UPDATE meta SET revision=revision+1 WHERE singleton=1"); err != nil {
			return err
		}
		if err = db.exec("INSERT INTO receipts VALUES(?,?,?,?)", requestID, rev, payloadHash, string(raw)); err != nil {
			return err
		}
		return db.exec("INSERT INTO outbox VALUES(?,?)", decimal(reply.Revision), string(raw))
	})
	if err != nil {
		return Receipt{}, err
	}
	return reply, nil
}
