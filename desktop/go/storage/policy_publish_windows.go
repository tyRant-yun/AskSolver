//go:build windows && amd64

package storage

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"unsafe"
)

// For trusted local volumes use the file change timestamp in addition to
// file ID and size. Reopen does not rescan every chunk before navigation.
func changeStamp(f *os.File) (string, error) {
	var info struct {
		Creation, Access, Write, Change int64
		Attributes                      uint32
		Pad                             uint32
	}
	ok, _, e := kernel.NewProc("GetFileInformationByHandleEx").Call(f.Fd(), 0, uintptr(unsafe.Pointer(&info)), unsafe.Sizeof(info))
	if ok == 0 {
		return "", e
	}
	return decimal(info.Write) + "/" + decimal(info.Change), nil
}

func checkPolicyBytes(ctx context.Context, src *os.File, spec PolicySpec, dst io.Writer) error {
	h := sha256.New()
	var sink io.Writer = h
	if dst != nil {
		sink = io.MultiWriter(h, dst)
	}
	buf := make([]byte, PageSize)
	var n int64
	for n < spec.ArchiveBytes {
		if err := ctx.Err(); err != nil {
			return err
		}
		b := buf[:min(int64(len(buf)), spec.ArchiveBytes-n)]
		if _, err := io.ReadFull(src, b); err != nil {
			return err
		}
		if _, err := sink.Write(b); err != nil {
			return err
		}
		n += int64(len(b))
	}
	if hex.EncodeToString(h.Sum(nil)) != spec.FileSHA256 {
		return ErrCorrupt
	}
	return ctx.Err()
}

// The caller supplies only the exact ticket. There is deliberately no API
// taking a "verified" flag, receipt JSON or an arbitrary file path from a UI.
func (p *PolicyStore) Verify(ctx context.Context, ref PolicyRef) error {
	end, e := p.begin(ctx, ref.PolicySpec)
	if e != nil {
		return e
	}
	defer end()
	r, e := p.row(ctx, ref)
	if e != nil {
		return e
	}
	if r.State != "unverified" && r.State != "verified" {
		return ErrConflict
	}
	path := ref.path(p.s.dir, false)
	f, e := openFile(path, r.id, ref.ArchiveBytes)
	if os.IsNotExist(e) && r.State == "verified" {
		path = ref.path(p.s.dir, true)
		f, e = openFile(path, r.id, ref.ArchiveBytes)
	}
	if e != nil {
		return e
	}
	defer f.Close()
	if e = checkPolicyBytes(ctx, f, ref.PolicySpec, nil); e != nil {
		return e
	}
	result, e := p.verify(ctx, path, ref.ManifestSHA256)
	if e != nil {
		return e
	}
	if !result.Verified || result.ReaderSHA256 != p.reader || result.PolicyFacts != ref.PolicyFacts {
		return ErrUnverified
	}
	proof := PolicyReceipt{ref, p.reader, true}
	raw, e := json.Marshal(proof)
	if e != nil {
		return e
	}
	return p.s.write(ctx, func(db *database) error {
		return db.exec("UPDATE policy_files SET state='verified',receipt=? WHERE ticket=?", string(raw), ref.Ticket)
	})
}

func (r policyRow) proof(reader string) (PolicyReceipt, error) {
	var proof PolicyReceipt
	if json.Unmarshal([]byte(r.receipt), &proof) != nil || proof.PolicyRef != r.PolicyRef || !proof.Verified || !digestPattern.MatchString(proof.ReaderSHA256) {
		return PolicyReceipt{}, ErrCorrupt
	}
	if proof.ReaderSHA256 != reader {
		return PolicyReceipt{}, ErrUnverified
	}
	return proof, nil
}

// Publish is a protected transition. If the move succeeds and the DB update
// fails, the row stays verified. Retry with this ticket; never start another
// attempt or infer publication solely from the existence of a final file.
func (p *PolicyStore) Publish(ctx context.Context, ref PolicyRef) (PolicyReceipt, error) {
	end, e := p.begin(ctx, ref.PolicySpec)
	if e != nil {
		return PolicyReceipt{}, e
	}
	defer end()
	r, e := p.row(ctx, ref)
	if e != nil {
		return PolicyReceipt{}, e
	}
	if r.State == "published" {
		return p.Find(ctx, ref.PolicySpec)
	}
	if r.State != "verified" {
		return PolicyReceipt{}, ErrUnverified
	}
	receipt, e := r.proof(p.reader)
	if e != nil {
		return PolicyReceipt{}, e
	}
	stage, final := ref.path(p.s.dir, false), ref.path(p.s.dir, true)
	f, e := openFile(stage, r.id, ref.ArchiveBytes)
	moved := os.IsNotExist(e)
	if moved {
		f, e = openFile(final, r.id, ref.ArchiveBytes)
	}
	if e != nil {
		return PolicyReceipt{}, e
	}
	// Includes the uncertain move window and an untrusted in-place edit with
	// the same length. No database lock is held during the sequential check.
	e = checkPolicyBytes(ctx, f, ref.PolicySpec, nil)
	if e = errors.Join(e, f.Close()); e != nil {
		return PolicyReceipt{}, e
	}
	if e = ctx.Err(); e != nil {
		return PolicyReceipt{}, e
	}
	if !moved {
		if e = moveNew(stage, final); e != nil {
			return PolicyReceipt{}, e
		}
	}
	f, e = openFile(final, r.id, ref.ArchiveBytes)
	if e != nil {
		return PolicyReceipt{}, e
	}
	defer f.Close()
	stamp, e := changeStamp(f)
	if e != nil {
		return PolicyReceipt{}, e
	}
	e = p.s.write(ctx, func(db *database) error {
		return db.exec("UPDATE policy_files SET state='published',stamp=? WHERE ticket=?", stamp, ref.Ticket)
	})
	if e != nil {
		return PolicyReceipt{}, e
	}
	return receipt, nil
}

func (r policyRow) openPublished(dir string) (*os.File, error) {
	f, e := openFile(r.path(dir, true), r.id, r.ArchiveBytes)
	if e != nil {
		return nil, e
	}
	stamp, e := changeStamp(f)
	if e != nil || stamp != r.stamp {
		f.Close()
		return nil, ErrCorrupt
	}
	return f, nil
}

// Find requires the whole attempt identity, not the most recent job result.
func (p *PolicyStore) Find(ctx context.Context, spec PolicySpec) (PolicyReceipt, error) {
	if !spec.valid(p.s.id) {
		return PolicyReceipt{}, ErrInvalid
	}
	var ticket string
	e := p.s.access(ctx, func(db *database) error {
		rows, e := db.query("SELECT ticket FROM policy_files WHERE job=? AND attempt=? AND spec=? AND state='published'", spec.JobID, decimal(int64(spec.Attempt)), spec.text())
		if e != nil {
			return e
		}
		if len(rows) != 1 {
			return ErrUnavailable
		}
		ticket = rows[0][0]
		return nil
	})
	if e != nil {
		return PolicyReceipt{}, e
	}
	r, e := p.row(ctx, PolicyRef{spec, ticket})
	if e != nil {
		return PolicyReceipt{}, e
	}
	receipt, e := r.proof(p.reader)
	if e != nil {
		return PolicyReceipt{}, e
	}
	f, e := r.openPublished(p.s.dir)
	if e != nil {
		return PolicyReceipt{}, e
	}
	return receipt, f.Close()
}

// WithFile pins a read-only Windows handle while a trusted host callback
// opens the authoritative reader. Never expose the path or retain it after use.
func (p *PolicyStore) WithFile(ctx context.Context, ref PolicyRef, use func(context.Context, string, PolicyReceipt) error) error {
	if use == nil {
		return ErrInvalid
	}
	if e := lock(ctx, p.s.readers); e != nil {
		return e
	}
	defer func() { <-p.s.readers }()
	r, e := p.row(ctx, ref)
	if e != nil {
		return e
	}
	if r.State != "published" {
		return ErrUnavailable
	}
	proof, e := r.proof(p.reader)
	if e != nil {
		return e
	}
	f, e := r.openPublished(p.s.dir)
	if e != nil {
		return e
	}
	defer f.Close()
	if e = ctx.Err(); e != nil {
		return e
	}
	return use(ctx, f.Name(), proof)
}

func (p *PolicyStore) Discard(ctx context.Context, ref PolicyRef) error {
	end, e := p.begin(ctx, ref.PolicySpec)
	if e != nil {
		return e
	}
	defer end()
	r, e := p.row(ctx, ref)
	if e != nil {
		return e
	}
	if r.State == "discarded" {
		return nil
	}
	if r.State != "writing" && r.State != "unverified" && r.State != "verified" {
		return ErrConflict
	}
	path := ref.path(p.s.dir, false)
	f, e := openFile(path, r.id, -1)
	if e == nil {
		if e = f.Close(); e != nil {
			return e
		}
		if e = os.Remove(path); e != nil {
			return e
		}
	} else if !os.IsNotExist(e) {
		return e
	} else if _, e := os.Lstat(ref.path(p.s.dir, true)); !os.IsNotExist(e) {
		return ErrConflict
	}
	return p.s.write(ctx, func(db *database) error {
		return db.exec("UPDATE policy_files SET state='discarded',receipt='' WHERE ticket=?", ref.Ticket)
	})
}

// Use only immutable rows from the SQLite snapshot. Preserve attempt fences
// for omitted transfers. New writes to the live database cannot leak in.
func (s *Store) backupPolicies(ctx context.Context, db *database, dest string) error {
	if e := db.exec("UPDATE policy_files SET state='discarded',receipt='' WHERE state!='published'"); e != nil {
		return e
	}
	after := ""
	for {
		if e := ctx.Err(); e != nil {
			return e
		}
		rows, e := db.query("SELECT ticket,spec,file_id,stamp,receipt FROM policy_files WHERE state='published' AND ticket>? ORDER BY ticket LIMIT 32", after)
		if e != nil {
			return e
		}
		if len(rows) == 0 {
			return nil
		}
		for _, v := range rows {
			r := policyRow{id: v[2], stamp: v[3], receipt: v[4]}
			r.Ticket = v[0]
			if !digestPattern.MatchString(r.Ticket) || json.Unmarshal([]byte(v[1]), &r.PolicySpec) != nil || !r.valid(s.id) || r.text() != v[1] {
				return ErrCorrupt
			}
			var proof PolicyReceipt
			if json.Unmarshal([]byte(r.receipt), &proof) != nil || proof.PolicyRef != r.PolicyRef || !proof.Verified || !digestPattern.MatchString(proof.ReaderSHA256) {
				return ErrCorrupt
			}
			id, stamp, e := s.copyPolicy(ctx, dest, r)
			if e != nil {
				return e
			}
			if e = db.exec("UPDATE policy_files SET file_id=?,stamp=? WHERE ticket=?", id, stamp, r.Ticket); e != nil {
				return e
			}
			after = r.Ticket
		}
	}
}

func (s *Store) copyPolicy(ctx context.Context, dest string, r policyRow) (string, string, error) {
	src, e := r.openPublished(s.dir)
	if e != nil {
		return "", "", e
	}
	defer src.Close()
	path := r.path(dest, true)
	dst, e := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		return "", "", e
	}
	e = checkPolicyBytes(ctx, src, r.PolicySpec, dst)
	id, ie := fileID(dst)
	if e = errors.Join(e, ie, dst.Sync(), dst.Close()); e != nil {
		return "", "", e
	}
	f, e := openFile(path, id, r.ArchiveBytes)
	if e != nil {
		return "", "", e
	}
	defer f.Close()
	stamp, e := changeStamp(f)
	return id, stamp, e
}
