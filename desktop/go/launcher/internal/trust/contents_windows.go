//go:build windows && amd64

package trust

import (
	"archive/zip"
	"io"
	"os"
	"strings"
)

// Contents checks the signed ZIP's structure before any extraction or reuse.
// The caller must first authenticate its size, digest and release ticket.
func Contents(src io.ReaderAt, size int64) (*zip.Reader, int64, error) {
	if size < 1 || size > MaxZIP {
		return nil, 0, Invalid
	}
	z, err := zip.NewReader(src, size)
	if err != nil || len(z.File) == 0 || len(z.File) > MaxEntries {
		return nil, 0, Invalid
	}
	seen := make(map[string]bool, len(z.File))
	var total int64
	for _, f := range z.File {
		name := strings.TrimSuffix(f.Name, "/")
		key := strings.ToLower(name)
		if !LocalName(name) || seen[key] || f.UncompressedSize64 > uint64(MaxExpanded-total) || f.CompressedSize64 > uint64(size) || f.Mode()&os.ModeType&^os.ModeDir != 0 {
			return nil, 0, Invalid
		}
		if strings.HasSuffix(f.Name, "/") {
			if f.UncompressedSize64 != 0 {
				return nil, 0, Invalid
			}
		} else if !f.Mode().IsRegular() {
			return nil, 0, Invalid
		}
		seen[key] = true
		total += int64(f.UncompressedSize64)
	}
	return z, total, nil
}
