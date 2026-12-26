//go:build windows && amd64

package storage

import (
	"errors"
	"fmt"
	"path/filepath"
	"runtime"
	"strconv"
	"sync"
	"syscall"
	"unsafe"
)

var (
	kernel     = syscall.NewLazyDLL("kernel32.dll")
	memcopy    = kernel.NewProc("RtlMoveMemory")
	ErrBusy    = errors.New("storage busy")
	ErrFull    = errors.New("storage full")
	ErrInvalid = errors.New("invalid storage input")
	ErrCorrupt = errors.New("storage integrity failure")
)

// Use the OS copy, never a DLL from the workspace or PATH.
var functions = []string{"open_v2", "close_v2", "prepare_v2", "bind_text", "step", "finalize", "column_count", "column_text", "column_bytes", "interrupt"}

var sqliteDLL = sync.OnceValues(loadSQLite)

func loadSQLite() (*syscall.LazyDLL, error) {
	var dir [32768]uint16
	n, _, err := kernel.NewProc("GetSystemDirectoryW").Call(uintptr(unsafe.Pointer(&dir[0])), uintptr(len(dir)))
	if n == 0 || n >= uintptr(len(dir)) {
		return nil, err
	}
	dll := syscall.NewLazyDLL(filepath.Join(syscall.UTF16ToString(dir[:]), "winsqlite3.dll"))
	for _, name := range functions {
		if err := dll.NewProc("sqlite3_" + name).Find(); err != nil {
			return nil, err
		}
	}
	return dll, nil
}

type database struct {
	handle uintptr
	procs  map[string]*syscall.LazyProc
}

func openDB(path string, create bool) (*database, error) {
	dll, err := sqliteDLL()
	if err != nil {
		return nil, err
	}
	db := &database{procs: make(map[string]*syscall.LazyProc)}
	for _, name := range functions {
		db.procs[name] = dll.NewProc("sqlite3_" + name)
	}
	flags := uintptr(2 | 0x10000) // READWRITE | FULLMUTEX
	if create {
		flags |= 4
	}
	name, err := syscall.BytePtrFromString(path)
	if err != nil {
		return nil, err
	}
	code, _, _ := db.procs["open_v2"].Call(uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(&db.handle)), flags, 0)
	runtime.KeepAlive(name)
	if code != 0 {
		if db.handle != 0 {
			db.close()
		}
		return nil, sqliteErr(code)
	}
	return db, nil
}
func sqliteErr(code uintptr) error {
	switch code & 255 {
	case 0:
		return nil
	case 5, 6:
		return ErrBusy
	case 13:
		return ErrFull
	case 11, 26:
		return ErrCorrupt
	default:
		return fmt.Errorf("sqlite status %d", code)
	}
}
func (db *database) close() error {
	code, _, _ := db.procs["close_v2"].Call(db.handle)
	return sqliteErr(code)
}

// SQL is static. Copy bound UTF-8 into SQLite (SQLITE_TRANSIENT), and copy
// result bytes before stepping again. No Go pointer is retained by SQLite.
func (db *database) query(sql string, args ...string) ([][]string, error) {
	var stmt uintptr
	text, err := syscall.BytePtrFromString(sql)
	if err != nil {
		return nil, err
	}
	rc, _, _ := db.procs["prepare_v2"].Call(db.handle, uintptr(unsafe.Pointer(text)), ^uintptr(0), uintptr(unsafe.Pointer(&stmt)), 0)
	runtime.KeepAlive(text)
	if rc != 0 {
		return nil, sqliteErr(rc)
	}
	defer db.procs["finalize"].Call(stmt)
	for i, arg := range args {
		v, err := syscall.BytePtrFromString(arg)
		if err != nil {
			return nil, ErrInvalid
		}
		rc, _, _ := db.procs["bind_text"].Call(stmt, uintptr(i+1), uintptr(unsafe.Pointer(v)), uintptr(len(arg)), ^uintptr(0))
		runtime.KeepAlive(v)
		if rc != 0 {
			return nil, sqliteErr(rc)
		}
	}
	cols, _, _ := db.procs["column_count"].Call(stmt)
	var result [][]string
	for {
		rc, _, _ := db.procs["step"].Call(stmt)
		if rc == 101 {
			return result, nil
		}
		if rc != 100 {
			return nil, sqliteErr(rc)
		}
		row := make([]string, cols)
		for i := range row {
			ptr, _, _ := db.procs["column_text"].Call(stmt, uintptr(i))
			n, _, _ := db.procs["column_bytes"].Call(stmt, uintptr(i))
			if n > 2<<20 || ptr == 0 {
				return nil, ErrCorrupt
			}
			if n > 0 {
				buf := make([]byte, n)
				memcopy.Call(uintptr(unsafe.Pointer(&buf[0])), ptr, n)
				row[i] = string(buf)
			}
		}
		result = append(result, row)
	}
}
func (db *database) exec(sql string, args ...string) error {
	_, err := db.query(sql, args...)
	return err
}
func (db *database) one(sql string, args ...string) (string, error) {
	r, err := db.query(sql, args...)
	if err != nil {
		return "", err
	}
	if len(r) != 1 || len(r[0]) != 1 {
		return "", ErrCorrupt
	}
	return r[0][0], nil
}
func decimal(n int64) string { return strconv.FormatInt(n, 10) }
