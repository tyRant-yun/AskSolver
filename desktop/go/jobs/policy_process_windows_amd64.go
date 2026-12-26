package jobs

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"syscall"
	"time"
	"unicode/utf8"
)

// One caller at a time per JSONL stream. Finish a sent frame before accepting
// another caller: no worker request IDs exist on this wire.
type policyPipe struct {
	in    *os.File
	lines *bufio.Scanner
	stop  context.CancelFunc
	done  chan struct{}
	err   error
}

func openPipe(root, archive, manifest, mode string, budget int) (*policyPipe, error) {
	args := []string{"-I", "-B", "-c", "import sys;sys.path.insert(0,sys.argv.pop(1));from study.policy_view import main;raise SystemExit(main())", filepath.Join(root, "compact", "solver"), archive, manifest, mode}
	if mode == "hybrid" {
		args = append(args, "--budget-bytes", strconv.Itoa(budget))
	}
	p := process{exe: filepath.Join(root, "compact", "python", "python.exe"), dir: root, args: args}
	var pipes [3][2]*os.File
	for i := range pipes {
		r, w, err := os.Pipe()
		if err != nil {
			for _, pair := range pipes[:i] {
				pair[0].Close()
				pair[1].Close()
			}
			return nil, err
		}
		pipes[i] = [2]*os.File{r, w}
	}
	childEnds := [3]*os.File{pipes[0][0], pipes[1][1], pipes[2][1]}
	in, out, diag := pipes[0][1], pipes[1][0], pipes[2][0]
	for _, end := range childEnds {
		defer end.Close()
	}
	job, err := newJob()
	var proc syscall.Handle
	if err == nil {
		proc, err = p.start(job, childEnds)
	}
	if err != nil {
		if job != 0 {
			syscall.CloseHandle(job)
		}
		in.Close()
		out.Close()
		diag.Close()
		return nil, errProcess
	}
	ctx, stop := context.WithCancel(context.Background())
	wire := &policyPipe{in: in, lines: bufio.NewScanner(out), stop: stop, done: make(chan struct{})}
	wire.lines.Buffer(make([]byte, 4096), 4<<20)
	overflow := make(chan struct{}, 1)
	drained := make(chan struct{})
	go func() {
		defer close(drained)
		if n, err := io.Copy(io.Discard, io.LimitReader(diag, 65537)); err != nil || n > 65536 {
			overflow <- struct{}{}
		}
	}()
	go func() {
		defer close(wire.done)
		defer stop()
		forced, err := (child{job, proc}).wait(ctx, time.Duration(1<<63-1), overflow)
		syscall.CloseHandle(job)
		syscall.CloseHandle(proc)
		<-drained
		diag.Close()
		out.Close()
		in.Close()
		if err != nil || forced {
			wire.err = errProcess
		}
	}()
	return wire, nil
}

func (p *policyPipe) close() error {
	if p == nil {
		return nil
	}
	p.in.Close() // EOF first. Escalate only if the reader cannot exit.
	timer := time.AfterFunc(time.Second, p.stop)
	<-p.done
	timer.Stop()
	return p.err
}

func (p *policyPipe) exchange(req, reply any) error {
	timer := time.AfterFunc(5*time.Second, p.stop)
	defer timer.Stop()
	if req != nil {
		if err := json.NewEncoder(p.in).Encode(req); err != nil {
			p.stop()
			return errProcess
		}
	}
	if !p.lines.Scan() || !utf8.Valid(p.lines.Bytes()) {
		p.stop()
		return errProcess
	}
	line := p.lines.Bytes()
	var failure struct{ Error *string }
	if json.Unmarshal(line, &failure) != nil {
		p.stop()
		return errProcess
	}
	if failure.Error != nil {
		return ErrPolicyQuery
	}
	if json.Unmarshal(line, reply) != nil {
		p.stop()
		return errProcess
	}
	return nil
}

func (p *policyPipe) hello(mode string) error {
	var h struct {
		Ready                   bool
		Mode, Profile, Protocol string
	}
	if err := p.exchange(nil, &h); err != nil {
		return err
	}
	if !h.Ready || h.Mode != mode || h.Profile != "fixed-policy-lazy/1" || mode == "hybrid" && h.Protocol != "fixed-policy-hybrid/1" {
		return ErrIdentity
	}
	return nil
}

// A read-only Windows handle kept for the session denies writers and path
// replacement between the full-file hash and either reader opening the copy.
func holdArchive(path string) (*os.File, error) {
	name, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	h, err := syscall.CreateFile(name, syscall.GENERIC_READ, syscall.FILE_SHARE_READ, nil, syscall.OPEN_EXISTING, syscall.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		return nil, err
	}
	f := os.NewFile(uintptr(h), path)
	stat, err := f.Stat()
	if err != nil || !stat.Mode().IsRegular() {
		f.Close()
		return nil, errors.New("policy: invalid archive")
	}
	return f, nil
}
