package jobs

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unicode/utf16"
	"unsafe"
)

var (
	kernel     = syscall.NewLazyDLL("kernel32.dll")
	createJob  = kernel.NewProc("CreateJobObjectW")
	setJob     = kernel.NewProc("SetInformationJobObject")
	queryJob   = kernel.NewProc("QueryInformationJobObject")
	stopJob    = kernel.NewProc("TerminateJobObject")
	initList   = kernel.NewProc("InitializeProcThreadAttributeList")
	updateList = kernel.NewProc("UpdateProcThreadAttribute")
	deleteList = kernel.NewProc("DeleteProcThreadAttributeList")
	errProcess = errors.New("worker process failed")
)

type process struct {
	exe, dir string
	args     []string
	input    []byte
	timeout  time.Duration
}
type child struct {
	job, root syscall.Handle
}

func newJob() (syscall.Handle, error) {
	h, _, err := createJob.Call(0, 0)
	if h == 0 {
		return 0, err
	}
	// JOBOBJECT_EXTENDED_LIMIT_INFORMATION on Windows amd64.
	limits := struct {
		Times [2]int64
		Flags uint32
		Rest  [124]byte
	}{Flags: 0x2000} // KILL_ON_JOB_CLOSE
	ok, _, err := setJob.Call(h, 9, uintptr(unsafe.Pointer(&limits)), unsafe.Sizeof(limits))
	if ok == 0 {
		syscall.CloseHandle(syscall.Handle(h))
		return 0, err
	}
	return syscall.Handle(h), nil
}

// PROC_THREAD_ATTRIBUTE_JOB_LIST binds the private job at creation. There is
// no interval where an unowned process can fork, even if the host crashes.
// Inherit only the three duplicate pipe ends, never the job or writer lock.
func (p process) start(job syscall.Handle, pipes [3]*os.File) (syscall.Handle, error) {
	var handles [3]syscall.Handle
	self, _ := syscall.GetCurrentProcess()
	for i, f := range pipes {
		if err := syscall.DuplicateHandle(self, syscall.Handle(f.Fd()), self, &handles[i], 0, true, syscall.DUPLICATE_SAME_ACCESS); err != nil {
			return 0, err
		}
		defer syscall.CloseHandle(handles[i])
	}
	var size uintptr
	initList.Call(0, 2, 0, uintptr(unsafe.Pointer(&size)))
	if size == 0 || size > 65536 {
		return 0, errProcess
	}
	attrs := make([]byte, size)
	list := unsafe.Pointer(&attrs[0])
	ok, _, err := initList.Call(uintptr(list), 2, 0, uintptr(unsafe.Pointer(&size)))
	if ok == 0 {
		return 0, err
	}
	defer deleteList.Call(uintptr(list))
	ok, _, err = updateList.Call(uintptr(list), 0, 0x20002, uintptr(unsafe.Pointer(&handles[0])), unsafe.Sizeof(handles), 0, 0)
	if ok == 0 {
		return 0, err
	}
	ok, _, err = updateList.Call(uintptr(list), 0, 0x2000d, uintptr(unsafe.Pointer(&job)), unsafe.Sizeof(job), 0, 0)
	if ok == 0 {
		return 0, err
	}
	si := struct {
		syscall.StartupInfo
		Attributes unsafe.Pointer
	}{Attributes: list}
	si.Cb = uint32(unsafe.Sizeof(si))
	si.Flags = syscall.STARTF_USESTDHANDLES
	si.StdInput, si.StdOutput, si.StdErr = handles[0], handles[1], handles[2]
	exe, e := syscall.UTF16PtrFromString(p.exe)
	if e != nil {
		return 0, e
	}
	dir, e := syscall.UTF16PtrFromString(p.dir)
	if e != nil {
		return 0, e
	}
	args := []string{syscall.EscapeArg(p.exe)}
	for _, a := range p.args {
		args = append(args, syscall.EscapeArg(a))
	}
	command, e := syscall.UTF16PtrFromString(strings.Join(args, " "))
	if e != nil {
		return 0, e
	}
	env := utf16.Encode([]rune("OMP_NUM_THREADS=1\x00OPENBLAS_NUM_THREADS=1\x00SystemRoot=" + os.Getenv("SystemRoot") + "\x00TEMP=" + p.dir + "\x00TMP=" + p.dir + "\x00\x00"))
	var pi syscall.ProcessInformation
	const flags = 0x08000000 | 0x00080000 | syscall.CREATE_UNICODE_ENVIRONMENT // no window, extended startup info
	e = syscall.CreateProcess(exe, command, nil, nil, true, flags, &env[0], dir, &si.StartupInfo, &pi)
	runtime.KeepAlive(job)
	runtime.KeepAlive(handles)
	runtime.KeepAlive(attrs)
	if e != nil {
		return 0, e
	}
	syscall.CloseHandle(pi.Thread)
	return pi.Process, nil
}

func (c child) active() (uint32, error) {
	var info struct {
		Times                             [4]int64
		Faults, Total, Active, Terminated uint32
	}
	ok, _, err := queryJob.Call(uintptr(c.job), 1, uintptr(unsafe.Pointer(&info)), unsafe.Sizeof(info), 0)
	if ok == 0 {
		return 0, err
	}
	return info.Active, nil
}

// Do not wait for pipe EOF before reaping the job. A descendant may have
// inherited stdout from an already dead root.
func (c child) wait(ctx context.Context, timeout time.Duration, overflow <-chan struct{}) (bool, error) {
	done := make(chan error, 1)
	go func() {
		st, err := syscall.WaitForSingleObject(c.root, syscall.INFINITE)
		var code uint32
		if st != syscall.WAIT_OBJECT_0 || err != nil || syscall.GetExitCodeProcess(c.root, &code) != nil || code != 0 {
			done <- errProcess
		} else {
			done <- nil
		}
	}()
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	var err error
	exited := false
	select {
	case err = <-done:
		exited = true
	case <-ctx.Done():
		// This read-only protocol already received stdin EOF. Allow a short grace.
		err = ctx.Err()
		select {
		case <-done:
			exited = true
		case <-time.After(100 * time.Millisecond):
		}
	case <-timer.C:
		err = context.DeadlineExceeded
	case <-overflow:
		err = errProcess
	}
	n, check := c.active()
	// A successful root wait can precede the final job accounting update.
	// Give normal teardown a bounded drain, never releasing the slot while
	// any process is active. No extra grace on cancellation or failure.
	for tries := 0; exited && err == nil && check == nil && n > 0 && tries < 5; tries++ {
		time.Sleep(5 * time.Millisecond)
		n, check = c.active()
	}
	forced := !exited || check != nil || n > 0
	if forced {
		// An ostensibly successful root that left a subprocess is not success.
		if err == nil {
			err = errProcess
		}
		ok, _, _ := stopJob.Call(uintptr(c.job), 1)
		if ok == 0 {
			// Closing the only handle is also the kill-on-close fallback.
			return true, errProcess
		}
		if !exited {
			select {
			case <-done:
			case <-time.After(2 * time.Second):
				return true, errProcess
			}
		}
		until := time.Now().Add(2 * time.Second)
		for {
			n, check = c.active()
			if check != nil || time.Now().After(until) {
				return true, errProcess
			}
			if n == 0 {
				break
			}
			time.Sleep(5 * time.Millisecond)
		}
	}
	return forced, err
}

func (p process) run(ctx context.Context) ([]byte, bool, error) {
	if err := ctx.Err(); err != nil {
		return nil, false, err
	}
	if !filepath.IsAbs(p.dir) || !filepath.IsAbs(p.exe) || len(p.input) > 64<<10 || p.timeout <= 0 {
		return nil, false, errProcess
	}
	in, writer, err := os.Pipe()
	if err != nil {
		return nil, false, err
	}
	defer in.Close()
	defer writer.Close()
	reader, out, err := os.Pipe()
	if err != nil {
		return nil, false, err
	}
	defer reader.Close()
	defer out.Close()
	diag, stderr, err := os.Pipe()
	if err != nil {
		return nil, false, err
	}
	defer diag.Close()
	defer stderr.Close()
	job, err := newJob()
	if err != nil {
		return nil, false, err
	}
	root, err := p.start(job, [3]*os.File{in, out, stderr})
	if err != nil {
		syscall.CloseHandle(job)
		return nil, false, err
	}
	defer syscall.CloseHandle(root)
	in.Close()
	out.Close()
	stderr.Close()
	overflow := make(chan struct{}, 2)
	read := func(f *os.File, limit int64) <-chan []byte {
		ch := make(chan []byte, 1)
		go func() {
			b, e := io.ReadAll(io.LimitReader(f, limit+1))
			if e != nil || int64(len(b)) > limit {
				overflow <- struct{}{}
				b = nil
			}
			ch <- b
		}()
		return ch
	}
	stdout, diagnostics := read(reader, 1<<20), read(diag, 64<<10)
	written := make(chan error, 1)
	go func() { _, e := writer.Write(p.input); writer.Close(); written <- e }()
	forced, err := (child{job, root}).wait(ctx, p.timeout, overflow)
	syscall.CloseHandle(job)
	b := <-stdout
	if <-diagnostics == nil || b == nil || <-written != nil {
		return nil, forced, errProcess
	}
	return b, forced, err
}
