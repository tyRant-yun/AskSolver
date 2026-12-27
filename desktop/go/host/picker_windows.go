//go:build windows && amd64

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unicode/utf16"
)

// The renderer can request the chooser, never specify a source path. File
// selection, transfer and release all belong to this one foreground request.
func (d *desktop) chooseStudy(ctx context.Context, english bool) (*selectedStudy, error) {
	if !d.picking.TryLock() {
		return nil, errChoosingStudy
	}
	defer d.picking.Unlock()
	d.mu.Lock()
	busy := !d.connected || d.upload != nil
	d.mu.Unlock()
	if busy {
		return nil, errChoosingStudy
	}
	pair, err := choosePair(ctx, d.windowPID.Load(), english)
	if err != nil || pair == nil {
		return nil, err
	}
	study, source, err := openPair(pair)
	if err != nil {
		return nil, err
	}
	study.token, study.release = d.attachUpload(ctx, source, study.size)
	if study.release == nil {
		source.Close()
		return nil, errChoosingStudy
	}
	return study, nil
}

// Explorer returns a NUL-terminated directory followed by the selected base
// names and a second terminator. The two files can arrive in either order.
func parsePair(buffer []uint16) ([]string, error) {
	var parts []string
	for len(buffer) > 0 {
		i := 0
		for i < len(buffer) && buffer[i] != 0 {
			i++
		}
		if i == len(buffer) {
			break
		}
		if i == 0 {
			if len(parts) != 3 || !filepath.IsAbs(parts[0]) {
				break
			}
			dir := parts[0]
			if strings.HasPrefix(dir, "\\\\.\\") || strings.HasPrefix(dir, "\\\\?\\") {
				break
			}
			var archive, receipt string
			for _, name := range parts[1:] {
				stem, _, _ := strings.Cut(name, ".")
				if filepath.Base(name) != name || !filepath.IsLocal(name) || (stem != "" && !filepath.IsLocal(strings.TrimRight(stem, " "))) {
					return nil, os.ErrInvalid
				}
				switch strings.ToLower(filepath.Ext(name)) {
				case ".rls":
					archive = filepath.Join(dir, name)
				case ".json":
					receipt = filepath.Join(dir, name)
				}
			}
			if archive == "" || receipt == "" {
				break
			}
			return []string{archive, receipt}, nil
		}
		if len(parts) == 3 {
			break
		}
		parts = append(parts, string(utf16.Decode(buffer[:i])))
		buffer = buffer[i+1:]
	}
	return nil, os.ErrInvalid
}

func openSelected(path string, minSize, maxSize int64) (*os.File, int64, error) {
	st, err := os.Lstat(path)
	if err != nil || !st.Mode().IsRegular() || st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return nil, 0, os.ErrInvalid
	}
	// Pin the selected version through transfer. A concurrent overwrite,
	// rename or delete must fail rather than change an in-flight import.
	full := "\\\\?\\" + path
	if strings.HasPrefix(path, "\\\\") {
		full = "\\\\?\\UNC\\" + path[2:]
	}
	p, err := syscall.UTF16PtrFromString(full)
	if err != nil {
		return nil, 0, err
	}
	h, err := syscall.CreateFile(p, syscall.GENERIC_READ, syscall.FILE_SHARE_READ, nil,
		syscall.OPEN_EXISTING, syscall.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return nil, 0, err
	}
	f := os.NewFile(uintptr(h), path)
	n, err := f.Stat()
	if err != nil || !n.Mode().IsRegular() || !os.SameFile(st, n) || n.Size() < minSize || n.Size() > maxSize {
		f.Close()
		return nil, 0, os.ErrInvalid
	}
	return f, n.Size(), nil
}

func openPair(pair []string) (*selectedStudy, *os.File, error) {
	const maxJSON = 1 << 20
	receipt, _, err := openSelected(pair[1], 1, maxJSON)
	if err != nil {
		return nil, nil, err
	}
	raw, err := io.ReadAll(io.LimitReader(receipt, maxJSON+1))
	if err = errors.Join(err, receipt.Close()); err != nil {
		return nil, nil, err
	}
	var r struct {
		ManifestSHA256 string `json:"manifestSha256"`
		Title          string `json:"title"`
	}
	// Match File.text() on exported UTF-8 receipts, including a leading BOM.
	if len(raw) > maxJSON || json.Unmarshal(bytes.TrimPrefix(raw, []byte("\xef\xbb\xbf")), &r) != nil || !hashRE.MatchString(r.ManifestSHA256) {
		return nil, nil, os.ErrInvalid
	}
	if r.Title == "" {
		base := filepath.Base(pair[0])
		r.Title = base[:len(base)-4]
	}
	if title := strings.TrimSpace(r.Title); title == "" || len(utf16.Encode([]rune(title))) > 100 {
		return nil, nil, os.ErrInvalid
	}
	archive, n, err := openSelected(pair[0], 24, 1<<53-1)
	if err != nil {
		return nil, nil, err
	}
	return &selectedStudy{digest: r.ManifestSHA256, title: r.Title, size: n}, archive, nil
}
