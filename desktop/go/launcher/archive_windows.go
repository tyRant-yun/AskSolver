//go:build windows && amd64

package main

import (
	"archive/zip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"syscall"

	"asksolver.local/launcher/internal/trust"
)

const (
	channel           = trust.Channel
	maxZIP            = trust.MaxZIP
	maxExpanded int64 = 4 << 30
	maxEntries        = 30000
	maxTicket         = trust.MaxTicket
)

var (
	invalid      = trust.Invalid
	reservedName = regexp.MustCompile("(?i)^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9]) *(\\.|$)")
	safePart     = regexp.MustCompile("^[A-Za-z0-9_ .+@()-]+$")
)

func plain(path string, dir bool) error {
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if info.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 || info.IsDir() != dir || !dir && !info.Mode().IsRegular() {
		return invalid
	}
	return nil
}

func localName(name string) bool {
	if !fs.ValidPath(name) || !filepath.IsLocal(name) || len(name) > 220 {
		return false
	}
	for _, p := range strings.Split(name, "/") {
		if reservedName.MatchString(p) || !safePart.MatchString(p) || strings.TrimRight(p, ". ") != p || strings.HasPrefix(p, ".") || strings.Contains(strings.ToLower(p), "webview2") {
			return false
		}
		switch strings.ToLower(p) {
		case "dev-workspace", "data", "__pycache__", "node_modules", "run.cmd", "desktop.ini":
			return false
		}
	}
	return true
}

func digest(src io.Reader) (string, error) {
	h := sha256.New()
	_, err := io.Copy(h, src)
	return hex.EncodeToString(h.Sum(nil)), err
}

// Files are sorted by their exact slash-separated spelling. Directories,
// including empty ones, are part of the signed inventory.
const updateInfo = "dist/assets/desktop-v1.json"

func inventory(ctx context.Context, dir string, dst *zip.Writer, metadata []byte) (string, error) {
	if err := plain(dir, true); err != nil {
		return "", err
	}
	names := []string{}
	seen := map[string]bool{}
	err := filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil || path == dir {
			return err
		}
		rel, err := filepath.Rel(dir, path)
		if err != nil {
			return err
		}
		name := filepath.ToSlash(rel)
		key := strings.ToLower(name)
		if len(names) >= maxEntries || !localName(name) || seen[key] {
			return fmt.Errorf("invalid inventory path %q: %w", name, invalid)
		}
		if err := plain(path, entry.IsDir()); err != nil {
			return err
		}
		seen[key] = true
		if entry.IsDir() {
			name += "/"
		}
		names = append(names, name)
		return nil
	})
	if err != nil {
		return "", err
	}
	if len(metadata) != 0 {
		if seen[updateInfo] || !seen["dist/assets"] || len(names) >= maxEntries {
			return "", invalid
		}
		names = append(names, updateInfo)
	}
	slices.Sort(names)
	h := sha256.New()
	remaining := maxExpanded
	for _, name := range names {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		var w io.Writer = io.Discard
		if dst != nil {
			w, err = dst.Create(name)
			if err != nil {
				return "", err
			}
		}
		if strings.HasSuffix(name, "/") {
			fmt.Fprintf(h, "D %s\n", name)
			continue
		}
		if name == updateInfo && metadata != nil {
			if _, err = w.Write(metadata); err != nil {
				return "", err
			}
			remaining -= int64(len(metadata))
			if remaining < 0 {
				return "", invalid
			}
			fmt.Fprintf(h, "F %x %d %s\n", sha256.Sum256(metadata), len(metadata), name)
			continue
		}
		f, err := os.Open(filepath.Join(dir, filepath.FromSlash(name)))
		if err != nil {
			return "", err
		}
		var info syscall.ByHandleFileInformation
		if err = syscall.GetFileInformationByHandle(syscall.Handle(f.Fd()), &info); err != nil || info.NumberOfLinks != 1 {
			f.Close()
			return "", errors.Join(invalid, err)
		}
		content := sha256.New()
		n, err := io.Copy(io.MultiWriter(w, content), io.LimitReader(interruptible{ctx, f}, remaining+1))
		if err = errors.Join(err, f.Close()); err != nil {
			return "", err
		}
		remaining -= n
		if remaining < 0 {
			return "", invalid
		}
		fmt.Fprintf(h, "F %x %d %s\n", content.Sum(nil), n, name)
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// Only consume an authenticated ZIP. No caller-supplied absolute destination
// and no link creation. The parent directory must be newly allocated.
func extract(ctx context.Context, dir string, src io.ReaderAt, size int64) error {
	zr, err := zip.NewReader(src, size)
	if err != nil {
		return fmt.Errorf("read desktop ZIP: %w", err)
	}
	if len(zr.File) == 0 || len(zr.File) > maxEntries {
		return invalid
	}
	seen := map[string]bool{}
	remaining := uint64(maxExpanded)
	for _, entry := range zr.File {
		if err := ctx.Err(); err != nil {
			return err
		}
		name := strings.TrimSuffix(entry.Name, "/")
		key := strings.ToLower(name)
		if !localName(name) || seen[key] || entry.UncompressedSize64 > remaining || entry.Mode()&os.ModeType&^os.ModeDir != 0 {
			return invalid
		}
		remaining -= entry.UncompressedSize64
		seen[key] = true
		path := filepath.Join(dir, filepath.FromSlash(name))
		if strings.HasSuffix(entry.Name, "/") {
			if entry.UncompressedSize64 != 0 {
				return invalid
			}
			if err = os.Mkdir(path, 0700); err != nil {
				return err
			}
			continue
		}
		if !entry.Mode().IsRegular() {
			return invalid
		}
		r, err := entry.Open()
		if err != nil {
			return err
		}
		dst, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			r.Close()
			return err
		}
		n, err := io.Copy(dst, io.LimitReader(interruptible{ctx, r}, int64(entry.UncompressedSize64)+1))
		if err = errors.Join(err, r.Close(), dst.Close()); err != nil {
			return err
		}
		if n != int64(entry.UncompressedSize64) {
			return invalid
		}
	}
	return nil
}

type interruptible struct {
	ctx context.Context
	src io.Reader
}

func (r interruptible) Read(b []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.src.Read(b)
}
