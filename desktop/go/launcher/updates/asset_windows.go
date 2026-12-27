//go:build windows && amd64

package updates

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"syscall"
	"time"

	"asksolver.local/launcher/internal/queue"
	"asksolver.local/launcher/internal/trust"
)

// Only constructed from a verified ticket and a fixed asset name. Two offers
// can share a prefix only when their complete, signed content hash is equal.
type artifact struct {
	tag, name, hash string
	size            int64
}

func (a artifact) partial() string { return ".download-" + a.hash + ".part" }

// Open the partial without truncating it. Reject links before the first write,
// including hard links whose second name is outside the install directory.
func inspectPartial(dir *os.Root, a artifact, f *os.File) (int64, error) {
	st, err := dir.Lstat(a.partial())
	if err != nil {
		return 0, err
	}
	info, err := f.Stat()
	if err != nil {
		return 0, err
	}
	var detail syscall.ByHandleFileInformation
	if err = syscall.GetFileInformationByHandle(syscall.Handle(f.Fd()), &detail); err != nil {
		return 0, err
	}
	if !st.Mode().IsRegular() || st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 ||
		!os.SameFile(st, info) || detail.NumberOfLinks != 1 {
		return 0, trust.Invalid
	}
	return info.Size(), nil
}
func retained(dir string, a artifact) int64 {
	if a.size == 0 {
		return 0
	}
	root, e := os.OpenRoot(dir)
	if e != nil {
		return 0
	}
	defer root.Close()
	f, e := root.Open(a.partial())
	if e != nil {
		return 0
	}
	defer f.Close()
	n, _ := inspectPartial(root, a, f)
	if n > a.size {
		return 0
	}
	return n
}

type reading struct {
	ctx context.Context
	src io.Reader
}

func (r reading) Read(p []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.src.Read(p)
}

var absent = errors.New("update asset not found")

func requestPart(ctx context.Context, c *http.Client, a artifact, offset int64) (*http.Response, error) {
	req, err := newRequest(ctx, assets+a.tag+"/"+a.name)
	if err != nil {
		return nil, err
	}
	if offset > 0 {
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-", offset))
	}
	res, err := c.Do(req)
	if err != nil {
		return nil, err
	}
	if res.StatusCode == http.StatusRequestedRangeNotSatisfiable && offset != 0 {
		res.Body.Close()
		return requestPart(ctx, c, a, 0)
	}
	invalid := func() (*http.Response, error) { _ = res.Body.Close(); return nil, trust.Invalid }
	if enc := res.Header.Values("Content-Encoding"); res.Uncompressed || len(enc) > 1 || len(enc) == 1 && enc[0] != "identity" {
		return invalid()
	}
	remaining := a.size
	switch res.StatusCode {
	case http.StatusOK:
		if len(res.Header.Values("Content-Range")) != 0 {
			return invalid()
		}
	case http.StatusPartialContent:
		contentRange := fmt.Sprintf("bytes %d-%d/%d", offset, a.size-1, a.size)
		if offset == 0 || len(res.Header.Values("Content-Range")) != 1 || res.Header.Get("Content-Range") != contentRange {
			return invalid()
		}
		remaining -= offset
	case http.StatusNotFound, http.StatusGone:
		res.Body.Close()
		return nil, absent
	default:
		res.Body.Close()
		return nil, fmt.Errorf("update response %d", res.StatusCode)
	}
	if res.ContentLength > remaining {
		return invalid()
	}
	return res, nil
}

func fetchAsset(ctx context.Context, c *http.Client, dir string, a artifact, progress func(int64)) (path string, err error) {
	if err = queue.Plain(dir, true); err != nil {
		return "", err
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return "", err
	}
	defer root.Close()
	f, err := root.OpenFile(a.partial(), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return "", err
	}
	size, err := inspectPartial(root, a, f)
	if err != nil {
		_ = f.Close()
		return "", err
	}
	defer func() {
		if e := f.Close(); err == nil {
			err = e
		}
		if errors.Is(err, trust.Invalid) || size == 0 {
			_ = root.Remove(a.partial())
		}
	}()
	if size > a.size {
		return "", trust.Invalid
	}
	h := sha256.New()
	buffer := make([]byte, 128<<10)
	if size > 0 {
		n, e := io.CopyBuffer(h, io.LimitReader(reading{ctx, f}, size), buffer)
		if e != nil {
			return "", e
		}
		if n != size {
			return "", trust.Invalid
		}
	}
	progress(size)
	if size < a.size {
		ctx, cancel := context.WithCancel(ctx)
		defer cancel()
		idle := time.AfterFunc(30*time.Second, cancel)
		defer idle.Stop()
		res, e := requestPart(ctx, c, a, size)
		if e != nil {
			return "", e
		}
		defer res.Body.Close()
		if res.StatusCode == http.StatusOK && size > 0 {
			progress(0)
			if e = f.Truncate(0); e != nil {
				return "", e
			}
			if _, e = f.Seek(0, io.SeekStart); e != nil {
				return "", e
			}
			size = 0
			h.Reset()
		}
		for {
			if e = ctx.Err(); e != nil {
				return "", e
			}
			n, re := res.Body.Read(buffer)
			if n > 0 {
				idle.Reset(30 * time.Second)
				if int64(n) > a.size-size {
					return "", trust.Invalid
				}
				if _, e = f.Write(buffer[:n]); e != nil {
					return "", e
				}
				h.Write(buffer[:n])
				size += int64(n)
				progress(size)
			}
			if re == io.EOF {
				break
			}
			if re != nil {
				return "", re
			}
			if n == 0 {
				return "", io.ErrNoProgress
			}
		}
	}
	if size != a.size {
		return "", io.ErrUnexpectedEOF
	}
	if hex.EncodeToString(h.Sum(nil)) != a.hash {
		return "", trust.Invalid
	}
	if err = f.Sync(); err != nil {
		return "", err
	}
	if err = ctx.Err(); err != nil {
		return "", err
	}
	return filepath.Join(dir, a.partial()), nil
}
