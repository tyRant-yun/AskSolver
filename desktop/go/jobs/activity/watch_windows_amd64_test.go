//go:build windows && amd64

package activity

import (
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"runtime"
	"syscall"
	"testing"
	"time"
	"unsafe"
)

func TestBudgetChild(t *testing.T) {
	if os.Getenv("AS_TEST_ACTIVITY_CHILD") != "yes" {
		return
	}
	block := make([]byte, 8<<20)
	for i := 0; i < len(block); i += 4096 {
		block[i] = 123
	}
	fmt.Fprint(os.Stdout, "ready")
	if _, err := io.ReadFull(os.Stdin, block[:1]); err == nil {
		file, err := os.Open(os.Args[0])
		if err != nil {
			t.Fatal(err)
		}
		_, err = io.CopyN(io.Discard, file, 1<<20)
		if err != nil {
			t.Fatal(err)
		}
		file.Close()
		fmt.Fprint(os.Stdout, "input")
	}
	_, _ = io.Copy(io.Discard, os.Stdin)
	runtime.KeepAlive(block)
}

func TestDedicatedWorkerCharge(t *testing.T) {
	job, _, e := kernel.NewProc("CreateJobObjectW").Call(0, 0)
	if job == 0 {
		t.Fatal(e)
	}
	defer syscall.CloseHandle(syscall.Handle(job))
	var limits struct {
		Times                              [2]int64
		Flags                              uint32
		Rest                               [92]byte
		Process, Job, PeakProcess, PeakJob uint64
	}
	limits.Flags = 0x200
	limits.Job = 1 << 30
	if ok, _, err := kernel.NewProc("SetInformationJobObject").Call(job, 9, uintptr(unsafe.Pointer(&limits)), unsafe.Sizeof(limits)); ok == 0 {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestBudgetChild$")
	cmd.Env = append(os.Environ(), "AS_TEST_ACTIVITY_CHILD=yes")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	in, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	defer in.Close()
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if cmd.ProcessState == nil {
			cancel()
			_ = cmd.Wait()
		}
	}()
	ready := make([]byte, 5)
	if _, err = io.ReadFull(out, ready); err != nil || string(ready) != "ready" {
		t.Fatal("child start", err)
	}
	pid := uint32(cmd.Process.Pid)
	if w, _ := Track(job, os.Getpid(), pid); w != nil {
		w.Close()
		t.Fatal("outside job")
	}
	h, err := syscall.OpenProcess(0x0100|syscall.PROCESS_TERMINATE, false, pid)
	if err != nil {
		t.Fatal(err)
	}
	defer syscall.CloseHandle(h)
	if ok, _, err := kernel.NewProc("AssignProcessToJobObject").Call(job, uintptr(h)); ok == 0 {
		t.Fatal(err)
	}
	if w, _ := Track(job, os.Getpid()+1, pid); w != nil {
		w.Close()
		t.Fatal("wrong parent")
	}
	w, err := Track(job, os.Getpid(), pid)
	if err != nil {
		t.Fatal(err)
	}
	defer w.Close()
	c := w.Charge()
	r := Machine(job, t.TempDir())
	t.Logf("dedicated private=%d private resident=%d job limit=%d known=%v disk=%v threads=%d", c.Commit, c.Resident, limits.Job, r.Known, r.Disk != nil, r.Threads)
	if c.Commit < 8<<20 || c.Resident > c.Commit || !r.Known || r.Threads < 1 || r.Disk == nil || r.JobFree == nil || *r.JobFree >= int64(limits.Job) {
		t.Fatal("unmeasured charge or job")
	}
	if w.ReadAdvanced(2 << 20) {
		t.Fatal("unobserved progress")
	}
	if _, err = in.Write([]byte{1}); err != nil {
		t.Fatal(err)
	}
	if _, err = io.ReadFull(out, ready); err != nil || string(ready) != "input" {
		t.Fatal("child input", err)
	}
	if !w.ReadAdvanced(2<<20) || w.ReadAdvanced(2<<20) {
		t.Fatal("read counter did not advance exactly once")
	}
	if err = in.Close(); err != nil {
		t.Fatal(err)
	}
	if err = cmd.Wait(); err != nil {
		t.Fatal(err)
	}
	if w.Charge() != (Charge{}) {
		t.Fatal("credited a dead worker")
	}
}
