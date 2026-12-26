package jobs

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
	"testing"
	"time"
)

func helper(dir, mode string) process {
	exe, err := os.Executable()
	if err != nil {
		panic(err)
	}
	return process{exe: exe, dir: dir, args: []string{"-test.run=^TestChild$", "--", mode}, timeout: 12 * time.Second}
}

// Re-exec only this test binary. Every hang is finite even if containment
// fails. Use a real descendant retaining both pipes to expose EOF deadlocks.
func TestChild(t *testing.T) {
	if len(os.Args) < 3 || os.Args[len(os.Args)-2] != "--" {
		t.Skip("helper process")
	}
	dir, err := os.Getwd()
	check(t, err)
	mode := os.Args[len(os.Args)-1]
	switch mode {
	case "host":
		s, err := Open(dir, limits, func(ctx context.Context, r Request, protect func() error) (Outcome, error) {
			if r.Engine == "gpu" {
				if err := protect(); err != nil {
					return Outcome{}, err
				}
				if err := os.WriteFile("protected", nil, 0600); err != nil {
					return Outcome{}, err
				}
				time.Sleep(20 * time.Second)
				return Outcome{}, nil
			}
			_, forced, err := helper(dir, "hang").run(ctx)
			return Outcome{Forced: forced}, err
		})
		check(t, err)
		submit(t, s, request(1))
		submit(t, s, request(2))
		submit(t, s, gpu(3))
		time.Sleep(20 * time.Second)
	case "hang", "orphan", "orphan-success":
		p := helper(dir, "leaf")
		cmd := exec.Command(p.exe, p.args...)
		cmd.Stdout = os.Stdout
		cmd.Stderr = os.Stderr
		check(t, cmd.Start())
		if mode == "orphan-success" {
			os.Exit(0) // A normal exit code alone cannot certify the tree.
		}
		if mode == "orphan" {
			os.Exit(7)
		}
		time.Sleep(20 * time.Second)
	case "leaf":
		check(t, os.WriteFile("ready.tmp", []byte(strconv.Itoa(os.Getpid())), 0600))
		check(t, os.Rename("ready.tmp", "ready"))
		time.Sleep(20 * time.Second)
	case "flood":
		_, _ = os.Stderr.Write(bytes.Repeat([]byte("x"), 80<<10))
		time.Sleep(20 * time.Second)
	default:
		t.Fatal("unknown test helper")
	}
}
func waitFile(t *testing.T, dir, file string) []byte {
	t.Helper()
	ctx := within(t)
	for {
		b, err := os.ReadFile(filepath.Join(dir, file))
		if err == nil {
			return b
		}
		if ctx.Err() != nil {
			t.Fatal(file, ctx.Err())
		}
		time.Sleep(10 * time.Millisecond)
	}
}
func observeLeaf(t *testing.T, dir string) func() {
	t.Helper()
	pid, err := strconv.Atoi(string(waitFile(t, dir, "ready")))
	check(t, err)
	h, err := syscall.OpenProcess(0x100000, false, uint32(pid))
	check(t, err)
	t.Cleanup(func() { syscall.CloseHandle(h) })
	return func() {
		status, err := syscall.WaitForSingleObject(h, 2000)
		if err != nil || status != syscall.WAIT_OBJECT_0 {
			t.Fatal("descendant survived", err, status)
		}
	}
}
func TestProcessCancellation(t *testing.T) {
	dir := t.TempDir()
	s := openTest(t, dir, func(ctx context.Context, r Request, protect func() error) (Outcome, error) {
		_, forced, err := helper(dir, "hang").run(ctx)
		return Outcome{Forced: forced}, err
	})
	k := submit(t, s, request(1)).Request.Identity
	exited := observeLeaf(t, dir)
	e, err := s.Cancel(k)
	check(t, err)
	if !e.Job.CancelRequested || e.Job.Status != "running" || e.Job.CanCancel {
		t.Fatal("termination reported before exit")
	}
	if !terminal(t, s, k, "cancelled").Forced {
		t.Fatal("forced termination not reported")
	}
	exited()
}
func TestWorkerFailures(t *testing.T) {
	for _, mode := range []string{"orphan", "orphan-success", "flood", "leaf"} {
		t.Run(mode, func(t *testing.T) {
			p := helper(t.TempDir(), mode)
			if mode == "leaf" {
				p.timeout = 250 * time.Millisecond
			}
			ctx := within(t)
			_, forced, err := p.run(ctx)
			if err == nil || ctx.Err() != nil || !forced {
				t.Fatal(mode, forced, err)
			}
			if mode == "leaf" && !errors.Is(err, context.DeadlineExceeded) {
				t.Fatal(err)
			}
		})
	}
}
func TestHostCrash(t *testing.T) {
	dir := t.TempDir()
	p := helper(dir, "host")
	cmd := exec.CommandContext(within(t), p.exe, p.args...)
	cmd.Dir = dir
	var logs bytes.Buffer
	cmd.Stdout = &logs
	cmd.Stderr = &logs
	check(t, cmd.Start())
	defer func() {
		if cmd.ProcessState == nil {
			cmd.Process.Kill()
			cmd.Wait()
			t.Log(logs.String())
		}
	}()
	waitFile(t, dir, "protected")
	exited := observeLeaf(t, dir)
	check(t, cmd.Process.Kill())
	if cmd.Wait() == nil {
		t.Fatal("host survived")
	}
	exited()
	s := openTest(t, dir, func(context.Context, Request, func() error) (Outcome, error) { panic("unexpected replay") })
	for _, r := range []Request{request(1), request(2), gpu(3)} {
		want := "interrupted"
		if r.Engine == "gpu" {
			want = "recovery"
		}
		e := submit(t, s, r)
		if e.Job.Status != want || e.Job.CanCancel || e.Job.Output != nil {
			t.Fatal(e)
		}
	}
}

func TestCompactVerification(t *testing.T) {
	root := os.Getenv("AS_JOBS_VERIFY_ROOT")
	if root == "" {
		t.Skip("opt-in isolated W1 fixture")
	}
	const manifest = "30d834d9f7c0f20d4ffaaa733a4e06ab000fd084e674d7e4b18c18452550494a"
	r := request(1)
	r.InputSHA256 = "10c7b0b57f8b0d5dcc694f0baf138b57ad3bfd6660c9c6556c375440cc1d4ea1"
	v := CompactVerifier{Root: root, Archive: filepath.Join(root, "full.rls"), Manifest: manifest}
	s := openTest(t, t.TempDir(), v.Verify)
	submit(t, s, r)
	end := terminal(t, s, r.Identity, "saved")
	if end.Job.Output.Key != manifest || end.Forced {
		t.Fatal("unexpected output")
	}
	b, err := json.Marshal(s.List(r.WorkspaceID))
	check(t, err)
	fmt.Println("JOB_REPLY", string(b))
}
