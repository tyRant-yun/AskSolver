//go:build windows && amd64

package storage

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

const (
	PageSize       = 256 << 10
	MaxBytes int64 = 4 << 30
)

var (
	ErrUnavailable = errors.New("archive unavailable")
	ErrExists      = errors.New("archive already registered")
)

type Manifest struct {
	SHA256       string `json:"sha256"`
	ArchiveBytes int64  `json:"archiveBytes"`
	InputSHA256  string `json:"inputSha256"`
	EngineSHA256 string `json:"engineSha256"`
}

// SyntheticHeader binds the test container to the expected input and engine.
// This does not decode a solver archive or claim solver quality.
func (m Manifest) SyntheticHeader() []byte {
	return []byte("asksolver.synthetic-policy/1\n" + m.InputSHA256 + "\n" + m.EngineSHA256 + "\n")
}
func (m Manifest) valid() bool {
	return digestPattern.MatchString(m.SHA256) && digestPattern.MatchString(m.InputSHA256) && digestPattern.MatchString(m.EngineSHA256) && m.ArchiveBytes > int64(len(m.SyntheticHeader())) && m.ArchiveBytes <= MaxBytes
}
func (m Manifest) text() string     { b, _ := json.Marshal(m); return string(b) }
func (m Manifest) pageCount() int64 { return (m.ArchiveBytes + PageSize - 1) / PageSize }
func (s *Store) path(id string, stage bool) string {
	suffix := ".policy"
	if stage {
		suffix = ".part"
	}
	return filepath.Join(s.dir, id+suffix)
}

// A held non-sharing writer lock and private directory are required. Do not
// follow reparse points or take ownership of another file under a known name.
func fileID(f *os.File) (string, error) {
	var info syscall.ByHandleFileInformation
	if err := syscall.GetFileInformationByHandle(syscall.Handle(f.Fd()), &info); err != nil {
		return "", err
	}
	if info.NumberOfLinks != 1 || info.FileAttributes&(syscall.FILE_ATTRIBUTE_REPARSE_POINT|syscall.FILE_ATTRIBUTE_DIRECTORY) != 0 {
		return "", ErrCorrupt
	}
	return fmt.Sprintf("%08x:%08x%08x", info.VolumeSerialNumber, info.FileIndexHigh, info.FileIndexLow), nil
}
func openFile(path, id string, size int64) (*os.File, error) {
	name, e := syscall.UTF16PtrFromString(path)
	if e != nil {
		return nil, e
	}
	h, e := syscall.CreateFile(name, syscall.GENERIC_READ, syscall.FILE_SHARE_READ, nil, syscall.OPEN_EXISTING, syscall.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if e != nil {
		return nil, e
	}
	f := os.NewFile(uintptr(h), path)
	got, e := fileID(f)
	stat, se := f.Stat()
	if e != nil || se != nil || got != id || size >= 0 && stat.Size() != size {
		f.Close()
		return nil, ErrCorrupt
	}
	return f, nil
}
func moveNew(from, to string) error {
	src, e := syscall.UTF16PtrFromString(from)
	if e != nil {
		return e
	}
	dst, e := syscall.UTF16PtrFromString(to)
	if e != nil {
		return e
	}
	// MOVEFILE_WRITE_THROUGH, without REPLACE_EXISTING or COPY_ALLOWED.
	ok, _, err := kernel.NewProc("MoveFileExW").Call(uintptr(unsafe.Pointer(src)), uintptr(unsafe.Pointer(dst)), 8)
	if ok == 0 {
		return err
	}
	return nil
}

// Check cancellation even between short source reads. A plain blocking
// reader must itself honor ctx. No database lock is held during streaming.
func stream(ctx context.Context, m Manifest, src io.Reader, dst io.Writer) (string, error) {
	buf := make([]byte, PageSize)
	hash := sha256.New()
	var pages strings.Builder
	pages.Grow(int(m.pageCount() * 64))
	var total int64
	for total < m.ArchiveBytes {
		part := buf[:min(int64(len(buf)), m.ArchiveBytes-total)]
		used := 0
		for used < len(part) {
			if e := ctx.Err(); e != nil {
				return "", e
			}
			n, e := src.Read(part[used:])
			if n < 0 || n > len(part)-used {
				return "", ErrCorrupt
			}
			used += n
			if e != nil && !(e == io.EOF && used == len(part)) {
				return "", e
			}
			if n == 0 {
				return "", io.ErrNoProgress
			}
		}
		if total == 0 && !bytes.HasPrefix(part, m.SyntheticHeader()) {
			return "", ErrCorrupt
		}
		if dst != nil {
			n, e := dst.Write(part)
			if e != nil {
				return "", e
			}
			if n != len(part) {
				return "", io.ErrShortWrite
			}
		}
		total += int64(len(part))
		hash.Write(part)
		pages.WriteString(Digest(part))
	}
	if e := ctx.Err(); e != nil {
		return "", e
	}
	n, e := src.Read(buf[:1])
	if n != 0 || e != io.EOF || hex.EncodeToString(hash.Sum(nil)) != m.SHA256 {
		return "", ErrCorrupt
	}
	return pages.String(), nil
}

type record struct {
	ticket, state, id string
	manifest          Manifest
}

func (s *Store) lookup(ctx context.Context, ticket string) (record, error) {
	var r record
	if !digestPattern.MatchString(ticket) {
		return r, ErrInvalid
	}
	e := s.access(ctx, func(db *database) error {
		rows, e := db.query("SELECT state,file_id,manifest FROM archives WHERE ticket=?", ticket)
		if e != nil {
			return e
		}
		if len(rows) != 1 {
			return ErrUnavailable
		}
		r = record{ticket: ticket, state: rows[0][0], id: rows[0][1]}
		if json.Unmarshal([]byte(rows[0][2]), &r.manifest) != nil || !r.manifest.valid() || r.manifest.text() != rows[0][2] {
			return ErrCorrupt
		}
		return nil
	})
	return r, e
}

// Stage returns the ticket even on failures after reservation. Pending lists
// those tickets after a crash. The caller can discard and restage partial data.
func (s *Store) Stage(ctx context.Context, m Manifest, src io.Reader) (string, error) {
	if !m.valid() || src == nil {
		return "", ErrInvalid
	}
	if err := lock(ctx, s.files); err != nil {
		return "", err
	}
	defer func() { <-s.files }()
	var name [32]byte
	if _, e := rand.Read(name[:]); e != nil {
		return "", e
	}
	ticket := hex.EncodeToString(name[:])
	err := s.write(ctx, func(db *database) error {
		rows, e := db.query("SELECT ticket FROM archives WHERE manifest=? LIMIT 1", m.text())
		if e != nil {
			return e
		}
		if len(rows) != 0 {
			return ErrExists
		}
		return db.exec("INSERT INTO archives VALUES(?,?,'writing','','')", ticket, m.text())
	})
	if err != nil {
		return "", err
	}
	f, err := os.OpenFile(s.path(ticket, true), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return ticket, err
	}
	defer f.Close()
	id, err := fileID(f)
	if err != nil {
		return ticket, err
	}
	// Record the identity before any payload. If this step fails, an empty
	// reservation stays quarantined; never remove an unverified file.
	if err = s.write(context.WithoutCancel(ctx), func(db *database) error {
		return db.exec("UPDATE archives SET file_id=? WHERE ticket=?", id, ticket)
	}); err != nil {
		return ticket, err
	}
	// Cancellation owns Close on a closeable source. A plain io.Reader
	// must bound its own Read calls. Wait for a started callback to finish.
	var stop func() bool
	closed := make(chan struct{})
	if closer, ok := src.(io.ReadCloser); ok {
		stop = context.AfterFunc(ctx, func() { defer close(closed); _ = closer.Close() })
	}
	pages, err := stream(ctx, m, src, f)
	if stop != nil && !stop() {
		<-closed
	}
	if e := ctx.Err(); e != nil {
		return ticket, e
	}
	if err != nil {
		return ticket, err
	}
	if err = f.Sync(); err != nil {
		return ticket, err
	}
	if err = f.Close(); err != nil {
		return ticket, err
	}
	return ticket, s.write(ctx, func(db *database) error {
		return db.exec("UPDATE archives SET state='ready',pages=? WHERE ticket=?", pages, ticket)
	})
}

// Publish rechecks the actual staged bytes, including the page index. A
// failed reference commit can be replayed after the non-replacing move.
func (s *Store) Publish(ctx context.Context, ticket string, m Manifest) error {
	if err := lock(ctx, s.files); err != nil {
		return err
	}
	defer func() { <-s.files }()
	r, e := s.lookup(ctx, ticket)
	if e != nil {
		return e
	}
	if m != r.manifest {
		return ErrConflict
	}
	if r.state != "ready" && r.state != "published" {
		return ErrUnavailable
	}
	stage, final := s.path(ticket, true), s.path(m.SHA256, false)
	moved := r.state == "published"
	var f *os.File
	if !moved {
		f, e = openFile(stage, r.id, m.ArchiveBytes)
		if os.IsNotExist(e) {
			moved = true
		} else if e != nil {
			return e
		}
	}
	if moved {
		f, e = openFile(final, r.id, m.ArchiveBytes)
		if e != nil {
			return e
		}
	}
	pages, e := stream(ctx, m, f, nil)
	f.Close()
	if e != nil {
		return e
	}
	if !moved {
		if e = ctx.Err(); e != nil {
			return e
		}
		if e = moveNew(stage, final); e != nil {
			return e
		}
	}
	finalFile, e := openFile(final, r.id, m.ArchiveBytes)
	if e != nil {
		return e
	}
	defer finalFile.Close()
	return s.write(ctx, func(db *database) error {
		match, e := db.one("SELECT pages=? FROM archives WHERE ticket=?", pages, ticket)
		if e != nil {
			return e
		}
		if match != "1" {
			return ErrCorrupt
		}
		return db.exec("UPDATE archives SET state='published' WHERE ticket=?", ticket)
	})
}

// ReadPage authenticates only the requested page. No archive contents are
// read at Open, and the large-file writer never occupies this read lane.
func (s *Store) ReadPage(ctx context.Context, ticket string, m Manifest, index int64) ([]byte, error) {
	if !m.valid() || index < 0 || index >= m.pageCount() || !digestPattern.MatchString(ticket) {
		return nil, ErrInvalid
	}
	if err := lock(ctx, s.readers); err != nil {
		return nil, err
	}
	defer func() { <-s.readers }()
	var id, want string
	err := s.access(ctx, func(db *database) error {
		rows, e := db.query("SELECT file_id,substr(CAST(pages AS BLOB),?,64) FROM archives WHERE ticket=? AND manifest=? AND state='published'", decimal(index*64+1), ticket, m.text())
		if e != nil {
			return e
		}
		if len(rows) != 1 {
			return ErrUnavailable
		}
		id, want = rows[0][0], rows[0][1]
		return nil
	})
	if err != nil {
		return nil, err
	}
	f, err := openFile(s.path(m.SHA256, false), id, m.ArchiveBytes)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	offset := index * PageSize
	data := make([]byte, min(int64(PageSize), m.ArchiveBytes-offset))
	if _, err = f.ReadAt(data, offset); err != nil {
		return nil, err
	}
	if Digest(data) != want {
		return nil, ErrCorrupt
	}
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	return data, nil
}
