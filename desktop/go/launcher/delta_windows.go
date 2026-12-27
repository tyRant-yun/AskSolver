//go:build windows && amd64 && pack

package main

import (
	"context"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"

	"asksolver.local/launcher/internal/delta"
	"asksolver.local/launcher/internal/trust"
)

type patchReport struct {
	delta.Stats
	Useful                   bool
	Base, Target, Name, Hash string
}

func verifiedArchive(key *rsa.PublicKey, dir string) (payload, error) {
	p, err := offline(key, filepath.Join(dir, ticketName))
	if err != nil {
		return payload{}, err
	}
	sum, err := digest(p.zip())
	if err != nil || sum != p.ZIPHash {
		p.file.Close()
		return payload{}, errors.Join(err, invalid)
	}
	return p, nil
}

// Validate both complete, signed releases before producing an optional asset.
// Demonstrate reproducibility with the installed files, not the old ZIP bytes.
func patchCommand(args []string) error {
	check := args[0] == "verify-delta"
	key, err := trust.PublicKey(args[1])
	if err != nil {
		return err
	}
	before, err := verifiedArchive(key, args[2])
	if err != nil {
		return err
	}
	defer before.file.Close()
	target, err := verifiedArchive(key, args[3])
	if err != nil {
		return err
	}
	defer target.file.Close()
	if before.Sequence >= target.Sequence || !trust.Newer(target.Tag, before.Tag) || before.ZIPHash == target.ZIPHash {
		return invalid
	}
	ctx := context.Background()
	dir := args[4]
	name := trust.PatchName(before.ZIPHash)
	path := filepath.Join(dir, name)
	report := patchReport{Base: before.ZIPHash, Target: target.ID(), Name: name}
	var f *os.File
	if check {
		wire, e := smallFile(path+".ticket", trust.MaxTicket)
		if e != nil {
			return e
		}
		patch, e := trust.VerifyPatch(key, string(wire), before.ZIPHash, target.release)
		if e != nil || !delta.Useful(patch.Size, target.ZIPSize) || plain(path, false) != nil {
			return invalid
		}
		f, err = os.Open(path)
		if err != nil {
			return err
		}
		defer f.Close()
		st, e := f.Stat()
		if e != nil || st.Size() != patch.Size {
			return invalid
		}
		h, e := digest(f)
		if e != nil || h != patch.Hash {
			return invalid
		}
		if _, expanded, e := trust.Contents(target.zip(), target.ZIPSize); e != nil || expanded != patch.Expanded {
			return invalid
		}
		report.Bytes, report.Expanded, report.Hash = patch.Size, patch.Expanded, patch.Hash
	} else {
		f, err = os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
		if err != nil {
			return err
		}
		defer func() {
			f.Close()
			if !report.Useful {
				_ = os.Remove(path)
			}
		}()
		h := sha256.New()
		report.Stats, err = delta.Build(ctx, before.file, target.file, io.MultiWriter(f, h))
		if err != nil {
			return err
		}
		if !delta.Useful(report.Bytes, target.ZIPSize) {
			return json.NewEncoder(os.Stdout).Encode(report)
		}
		if err = f.Sync(); err != nil {
			return err
		}
		report.Hash = hex.EncodeToString(h.Sum(nil))
	}
	tmp, err := os.MkdirTemp("", "asksolver-delta-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	if err = extract(ctx, tmp, before.zip(), before.ZIPSize); err != nil {
		return err
	}
	if tree, e := inventory(ctx, tmp, nil, nil); e != nil || tree != before.Tree {
		return errors.Join(e, invalid)
	}
	if _, err = f.Seek(0, io.SeekStart); err != nil {
		return err
	}
	if err = delta.Apply(ctx, tmp, f, io.Discard, target.release); err != nil {
		return err
	}
	report.Useful = true
	return json.NewEncoder(os.Stdout).Encode(report)
}
