//go:build windows && amd64

package storage

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
)

type PendingArchive struct {
	Ticket   string   `json:"ticket"`
	Manifest Manifest `json:"manifest"`
	State    string   `json:"state"`
}

// Pending lists registered recovery work only. A ready ticket may already
// be at the final path after interruption; retry Publish with the source's
// expected manifest. A writing ticket must be discarded and restaged.
func (s *Store) Pending(ctx context.Context, after string, limit int) ([]PendingArchive, error) {
	if limit < 1 || limit > 100 || after != "" && !digestPattern.MatchString(after) {
		return nil, ErrInvalid
	}
	if err := lock(ctx, s.files); err != nil {
		return nil, err
	}
	defer func() { <-s.files }()
	list := make([]PendingArchive, 0, limit)
	e := s.access(ctx, func(db *database) error {
		rows, e := db.query("SELECT ticket,manifest,state FROM archives WHERE state!='published' AND ticket>? ORDER BY ticket LIMIT ?", after, decimal(int64(limit)))
		if e != nil {
			return e
		}
		for _, row := range rows {
			item := PendingArchive{Ticket: row[0], State: row[2]}
			if !digestPattern.MatchString(item.Ticket) || json.Unmarshal([]byte(row[1]), &item.Manifest) != nil || !item.Manifest.valid() || item.State != "ready" && item.State != "writing" {
				return ErrCorrupt
			}
			list = append(list, item)
		}
		return nil
	})
	if e != nil {
		return nil, e
	}
	return list, nil
}

// Discard never deletes a final file. A ready ticket after a successful move
// is recovered through Publish. Missing or foreign identities fail closed.
func (s *Store) Discard(ctx context.Context, ticket string) error {
	if err := lock(ctx, s.files); err != nil {
		return err
	}
	defer func() { <-s.files }()
	r, e := s.lookup(ctx, ticket)
	if e != nil {
		return e
	}
	if r.state != "writing" && r.state != "ready" {
		return ErrConflict
	}
	name := s.path(ticket, true)
	f, e := openFile(name, r.id, -1)
	if e == nil {
		if err := f.Close(); err != nil {
			return err
		}
		if err := os.Remove(name); err != nil {
			return err
		}
	} else if !os.IsNotExist(e) {
		return e
	} else if r.state == "ready" {
		if _, e := os.Lstat(s.path(r.manifest.SHA256, false)); !os.IsNotExist(e) {
			return ErrConflict
		}
	}
	return s.write(ctx, func(db *database) error { return db.exec("DELETE FROM archives WHERE ticket=?", ticket) })
}

// Backup creates an independent workspace, never a live copy of DB/WAL
// files. Synthetic transfers return ErrBusy. New policy transfers continue,
// but only published references in the snapshot are copied.
func (s *Store) Backup(ctx context.Context, dest string) error {
	if e := ctx.Err(); e != nil {
		return e
	}
	select {
	case s.files <- struct{}{}:
	default:
		return ErrBusy
	}
	defer func() { <-s.files }()
	dest, e := filepath.Abs(dest)
	if e != nil {
		return e
	}
	path := filepath.Join(dest, catalog)
	e = s.access(ctx, func(db *database) error {
		n, e := db.one("SELECT EXISTS(SELECT 1 FROM archives WHERE state!='published')")
		if e != nil {
			return e
		}
		if n != "0" {
			return ErrBusy
		}
		if e = os.Mkdir(dest, 0700); e != nil {
			return e
		}
		// Only the snapshot uses sqlite3_interrupt. Wait for the callback
		// before handing the handle back to any other operation.
		done := make(chan struct{})
		stop := context.AfterFunc(ctx, func() { defer close(done); db.procs["interrupt"].Call(db.handle) })
		err := db.exec("VACUUM INTO ?", path)
		if !stop() {
			<-done
		}
		if e := ctx.Err(); e != nil {
			return e
		}
		return err
	})
	if e != nil {
		return e
	}
	if e = s.copyPublished(ctx, dest); e != nil {
		return e
	}
	snapshot, e := os.OpenFile(path, os.O_RDWR, 0)
	if e != nil {
		return e
	}
	if e = errors.Join(snapshot.Sync(), snapshot.Close()); e != nil {
		return e
	}
	if e = ctx.Err(); e != nil {
		return e
	}
	marker := filepath.Join(dest, "backup.pending")
	f, e := os.OpenFile(marker, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0600)
	if e != nil {
		return e
	}
	_, e = f.WriteString("asksolver.local/storage/1\n" + s.id)
	if e = errors.Join(e, f.Sync(), f.Close()); e != nil {
		return e
	}
	return moveNew(marker, filepath.Join(dest, "storage-v1.owner"))
}

func (s *Store) copyPublished(ctx context.Context, dest string) (err error) {
	path := filepath.Join(dest, catalog)
	db, e := openDB(path, false)
	if e != nil {
		return e
	}
	defer func() { err = errors.Join(err, db.close()) }()
	if e = db.exec("PRAGMA synchronous=FULL"); e != nil {
		return e
	}
	if result, e := db.one("PRAGMA quick_check"); e != nil || result != "ok" {
		return ErrCorrupt
	}
	after := ""
	for {
		if e = ctx.Err(); e != nil {
			return e
		}
		rows, e := db.query("SELECT ticket FROM archives WHERE ticket>? ORDER BY ticket LIMIT 32", after)
		if e != nil {
			return e
		}
		if len(rows) == 0 {
			break
		}
		for _, row := range rows {
			after = row[0]
			r, e := s.lookup(ctx, after)
			if e != nil {
				return e
			}
			if r.state != "published" {
				return ErrCorrupt
			}
			id, pages, e := s.copyArchive(ctx, dest, r)
			if e != nil {
				return e
			}
			match, e := db.one("SELECT pages=? FROM archives WHERE ticket=?", pages, after)
			if e != nil {
				return e
			}
			if match != "1" {
				return ErrCorrupt
			}
			if e = db.exec("UPDATE archives SET file_id=? WHERE ticket=?", id, after); e != nil {
				return e
			}
		}
	}
	return s.backupPolicies(ctx, db, dest)
}
func (s *Store) copyArchive(ctx context.Context, dest string, r record) (string, string, error) {
	path := s.path(r.manifest.SHA256, false)
	src, e := openFile(path, r.id, r.manifest.ArchiveBytes)
	if e != nil {
		return "", "", e
	}
	defer src.Close()
	dst, e := os.OpenFile(filepath.Join(dest, filepath.Base(path)), os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0600)
	if e != nil {
		return "", "", e
	}
	pages, e := stream(ctx, r.manifest, src, dst)
	id, ie := fileID(dst)
	return id, pages, errors.Join(e, ie, dst.Sync(), dst.Close())
}

// FindPublished resolves an exact source binding after a lost reply. Only
// file identity and size are checked here. ReadPage verifies returned bytes.
func (s *Store) FindPublished(ctx context.Context, m Manifest) (string, error) {
	if !m.valid() {
		return "", ErrInvalid
	}
	var ticket, id string
	err := s.access(ctx, func(db *database) error {
		rows, err := db.query("SELECT ticket,file_id FROM archives WHERE manifest=? AND state='published'", m.text())
		if err != nil {
			return err
		}
		if len(rows) != 1 {
			return ErrUnavailable
		}
		ticket, id = rows[0][0], rows[0][1]
		if !digestPattern.MatchString(ticket) {
			return ErrCorrupt
		}
		return nil
	})
	if err != nil {
		return "", err
	}
	f, err := openFile(s.path(m.SHA256, false), id, m.ArchiveBytes)
	if err != nil {
		return "", err
	}
	return ticket, f.Close()
}
