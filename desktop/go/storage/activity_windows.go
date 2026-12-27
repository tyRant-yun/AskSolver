//go:build windows && amd64

package storage

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sync"
	"syscall"
)

const (
	activityName   = "desktop-activity.sqlite"
	activityBackup = activityName + ".backup"
	maxActivity    = 128 << 10
)

// Activity owns one small SQLite snapshot, not the domain jobs or archives.
// The host must already own the desktop workspace lock. Methods serialize
// access, including a final checked backup on clean shutdown.
type Activity struct {
	mu             sync.Mutex
	dir, owner     string
	db             *database
	dirty          bool
	workspaceDirty bool
}

type activityRecord struct {
	Owner string `json:"owner"`
	Body  string `json:"body"`
	Hash  string `json:"hash"`
}

func makeActivityRecord(owner, body string) activityRecord {
	return activityRecord{owner, body, Digest([]byte(owner + "\x00" + body))}
}

func validActivity(b []byte) bool {
	var rows []json.RawMessage
	return len(b) <= maxActivity && json.Unmarshal(b, &rows) == nil && rows != nil && len(rows) <= 80
}

func (r activityRecord) check(owner string) ([]byte, error) {
	if owner != r.Owner {
		return nil, ErrWorkspace
	}
	if len(r.Body) > maxActivity || r != makeActivityRecord(owner, r.Body) || !validActivity([]byte(r.Body)) {
		return nil, ErrCorrupt
	}
	return []byte(r.Body), nil
}

func activityOwner(dir string) (string, error) {
	if !filepath.IsAbs(dir) || filepath.Clean(dir) != dir {
		return "", ErrWorkspace
	}
	st, e := os.Lstat(dir)
	if e != nil || !st.IsDir() || st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return "", ErrWorkspace
	}
	f, err := os.Open(dir)
	if err != nil {
		return "", err
	}
	defer f.Close()
	var info syscall.ByHandleFileInformation
	if err := syscall.GetFileInformationByHandle(syscall.Handle(f.Fd()), &info); err != nil {
		return "", err
	}
	return Digest([]byte(fmt.Sprintf("desktop-activity/1:%08x:%08x%08x", info.VolumeSerialNumber, info.FileIndexHigh, info.FileIndexLow))), nil
}

// Reject redirected files and hard links, including sidecars. A missing main
// file with a surviving backup is a recovery case, never a fresh workspace.
func activityFile(path string) (bool, error) {
	st, err := os.Lstat(path)
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	if err != nil || !st.Mode().IsRegular() || st.Size() > 4<<20 || st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return false, ErrWorkspace
	}
	f, e := os.Open(path)
	if e != nil {
		return false, e
	}
	defer f.Close()
	_, e = fileID(f)
	return true, e
}

// OpenActivity never replaces a damaged, foreign or newer database.
func OpenActivity(dir string) (*Activity, error) {
	owner, err := activityOwner(dir)
	if err != nil {
		return nil, err
	}
	path := filepath.Join(dir, activityName)
	exists, err := activityFile(path)
	if err != nil {
		return nil, err
	}
	for _, suffix := range []string{"-journal", "-wal", "-shm", ".backup", workspaceSuffix} {
		present, e := activityFile(path + suffix)
		if e != nil {
			return nil, e
		}
		if present && (!exists || suffix == "-wal" || suffix == "-shm") {
			return nil, ErrCorrupt
		}
	}
	db, err := openDB(path, !exists)
	if err != nil {
		return nil, err
	}
	keep := false
	defer func() {
		if !keep {
			_ = db.close()
		}
	}()
	// Single owner, no second reader or writer. A rollback journal keeps the
	// recovery set small. Readers of the task panel use an in-memory snapshot.
	for _, sql := range []string{"PRAGMA trusted_schema=OFF", "PRAGMA busy_timeout=80", "PRAGMA synchronous=FULL", "PRAGMA locking_mode=EXCLUSIVE", "PRAGMA temp_store=MEMORY", "BEGIN EXCLUSIVE"} {
		if err := db.exec(sql); err != nil {
			return nil, err
		}
	}
	if !exists {
		if err = db.exec("CREATE TABLE activity (id INTEGER PRIMARY KEY CHECK(id=1), owner TEXT NOT NULL, body TEXT NOT NULL, digest TEXT NOT NULL)"); err != nil {
			return nil, err
		}
		if err = db.exec("PRAGMA user_version=1"); err != nil {
			return nil, err
		}
		r := makeActivityRecord(owner, "[]")
		if err = db.exec("INSERT INTO activity VALUES(1,?,?,?)", owner, r.Body, r.Hash); err != nil {
			return nil, err
		}
	}
	if err = db.exec("COMMIT"); err != nil {
		return nil, err
	}
	if version, e := db.one("PRAGMA user_version"); e != nil || version != "1" {
		return nil, ErrCorrupt
	}
	if ok, e := db.one("PRAGMA quick_check(1)"); e != nil || ok != "ok" {
		return nil, ErrCorrupt
	}
	h := &Activity{db: db, dir: dir, owner: owner}
	if _, err = h.load(); err != nil {
		return nil, err
	}
	keep = true
	return h, nil
}

func (h *Activity) load() ([]byte, error) {
	if h.db == nil {
		return nil, ErrClosed
	}
	rows, e := h.db.query("SELECT owner,body,digest FROM activity WHERE id=1 LIMIT 2")
	if e != nil {
		return nil, e
	}
	if len(rows) != 1 || len(rows[0]) != 3 {
		return nil, ErrCorrupt
	}
	r := rows[0]
	return (activityRecord{r[0], r[1], r[2]}).check(h.owner)
}

func (h *Activity) Load() ([]byte, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.load()
}

// Save atomically replaces a bounded, already redacted receipt array. A
// cancelled or failed write keeps the previous committed state intact.
func (h *Activity) Save(ctx context.Context, body []byte) error {
	if !validActivity(body) {
		return ErrInvalid
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.db == nil {
		return ErrClosed
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	r := makeActivityRecord(h.owner, string(body))
	if err := h.replace(ctx, "UPDATE activity SET body=?,digest=? WHERE id=1 AND owner=?", r); err != nil {
		return err
	}
	h.dirty = true
	return nil
}

func (h *Activity) replace(ctx context.Context, sql string, r activityRecord) error {
	if err := h.db.exec("BEGIN IMMEDIATE"); err != nil {
		return err
	}
	committed := false
	defer func() {
		if !committed {
			_ = h.db.exec("ROLLBACK")
		}
	}()
	if err := h.db.exec(sql, r.Body, r.Hash, h.owner); err != nil {
		return err
	}
	if count, e := h.db.one("SELECT changes()"); e != nil || count != "1" {
		return ErrConflict
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := h.db.exec("COMMIT"); err != nil {
		return err
	}
	committed = true
	return nil
}

// The offline backup is a logical export, not a second database or a copy of
// live database pages. Replace it only after flushing the checked snapshot.
func (h *Activity) backup() error {
	raw, e := h.load()
	if e != nil {
		return e
	}
	return h.writeBackup(activityBackup, raw)
}

func (h *Activity) writeBackup(name string, raw []byte) error {
	path := filepath.Join(h.dir, name)
	if _, e := activityFile(path); e != nil {
		return e
	}
	f, e := os.CreateTemp(h.dir, ".activity-*.tmp")
	if e != nil {
		return e
	}
	tmp := f.Name()
	defer os.Remove(tmp)
	err := json.NewEncoder(f).Encode(makeActivityRecord(h.owner, string(raw)))
	if err == nil {
		err = f.Sync()
	}
	err = errors.Join(err, f.Close())
	if err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func (h *Activity) Close() error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.db == nil {
		return nil
	}
	var e error
	if h.dirty {
		e = h.backup()
	}
	if h.workspaceDirty {
		e = errors.Join(e, h.backupWorkspace())
	}
	e = errors.Join(e, h.db.close())
	h.db = nil
	return e
}

// LoadActivityBackup is read-only. Recovery does not rewrite or move the
// original, nor does it permit importing another workspace's records.
func LoadActivityBackup(dir string) ([]byte, error) {
	r, owner, err := readBackup(dir, activityBackup)
	if err != nil {
		return nil, err
	}
	return r.check(owner)
}

func readBackup(dir, name string) (activityRecord, string, error) {
	owner, e := activityOwner(dir)
	if e != nil {
		return activityRecord{}, "", e
	}
	path := filepath.Join(dir, name)
	if ok, e := activityFile(path); e != nil || !ok {
		return activityRecord{}, "", ErrCorrupt
	}
	f, err := os.Open(path)
	if err != nil {
		return activityRecord{}, "", err
	}
	defer f.Close()
	if _, err = fileID(f); err != nil {
		return activityRecord{}, "", err
	}
	b, err := io.ReadAll(io.LimitReader(f, 8*maxActivity+1))
	if err != nil {
		return activityRecord{}, "", err
	}
	var r activityRecord
	if len(b) > 8*maxActivity || json.Unmarshal(b, &r) != nil {
		return activityRecord{}, "", ErrCorrupt
	}
	return r, owner, nil
}
