//go:build windows && amd64

package reader

import (
	"bufio"
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"syscall"
	"time"

	"asksolver.local/jobs/activity"
)

// Preload only the already pinned imports. The first private line supplies
// arguments to the unmodified Core CLI. No file is selected during prepare.
//
//go:embed bootstrap.py
var bootstrap string

type worker struct {
	root, data string
}

var binding = regexp.MustCompile("^(strategy|hybrid) ([a-f0-9]{64})\n$")

func plain(name string, dir bool) bool {
	st, err := os.Lstat(name)
	return err == nil && st.IsDir() == dir && (dir || st.Mode().IsRegular()) &&
		st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT == 0
}

func (w worker) bind(input *bufio.Reader) []string {
	line, err := input.ReadSlice('\n')
	if err != nil {
		return nil
	}
	return w.selection(line)
}

func (w worker) selection(line []byte) []string {
	m := binding.FindSubmatch(line)
	if m == nil {
		return nil
	}
	id := string(m[2])
	research := filepath.Join(w.data, "research")
	library := filepath.Join(research, "library")
	file := filepath.Join(library, id+".rls")
	if !plain(w.data, true) || !plain(research, true) || !plain(library, true) || !plain(file, false) {
		return nil
	}
	return []string{pythonPath(file), id, string(m[1])}
}

// frame admits JSON objects or an inline strategy selection. Hybrid must
// instead go through releaseHybrid before resolving the new file. Never
// forward a path, argv array, control frame or changed mode from a peer.
func (w worker) frame(mode string, line []byte) []byte {
	if len(line) == 0 || len(line) > maxCommand || bytes.IndexByte(line, '\n') != len(line)-1 || bytes.IndexByte(line, 0) >= 0 {
		return nil
	}
	if line[0] == '{' {
		// The input pump resumes reading while the worker answers.
		return bytes.Clone(line)
	}
	if mode != "strategy" || !bytes.HasPrefix(line, []byte("strategy ")) {
		return nil
	}
	args := w.selection(line)
	if args == nil {
		return nil
	}
	b, err := json.Marshal(args)
	if err != nil || len(b)+2 > maxCommand {
		return nil
	}
	return append(append([]byte{0}, b...), '\n')
}

// Unlike strategy, hybrid owns an evaluator thread. Send no part of the
// next binding until the old scheduler has joined and the file is closed.
// EOF, a late JSON reply or a stalled join poisons this entire interpreter.
func releaseHybrid(cancel context.CancelFunc, stdin io.Writer, replies *bufio.Reader) bool {
	timer := time.AfterFunc(12*time.Second, cancel)
	defer timer.Stop()
	if _, err := io.WriteString(stdin, "\x00\n"); err != nil {
		return false
	}
	ack, err := replies.ReadSlice('\n')
	return err == nil && string(ack) == "\x00released\n" && replies.Buffered() == 0 && timer.Stop()
}

// Allow prewarming only if the OS margin and the two interpreters both fit.
// The real native admission still runs before any evaluator allocation.
func canPrepare() bool {
	room, _ := activity.Sample().Room()
	return runtime.GOMAXPROCS(0) > 1 && room >= 128<<20
}

// The embedded interpreter may otherwise report the pinned evaluator's
// .sha256 as missing on long installations and try to build a new DLL.
// Only convert local, absolute paths derived from the trusted host roots.
func pythonPath(name string) string {
	if filepath.IsAbs(name) && len(filepath.VolumeName(name)) == 2 {
		return "\\\\?\\" + filepath.Clean(name)
	}
	return name
}

func (w worker) command(ctx context.Context) *exec.Cmd {
	compact := filepath.Join(w.root, "compact")
	cmd := exec.CommandContext(ctx, filepath.Join(compact, "python", "python.exe"),
		"-I", "-B", "-c", bootstrap, pythonPath(filepath.Join(compact, "solver")))
	cmd.Dir = w.root
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	// As in jobs.process, don't create a BLAS team for a read-only stream.
	// Never apply this policy to training or to Node's ambient environment.
	cmd.Env = []string{"OPENBLAS_NUM_THREADS=1", "SystemRoot=" + os.Getenv("SystemRoot"),
		"TEMP=" + w.data, "TMP=" + w.data, "LOCALAPPDATA=" + w.data, "APPDATA=" + w.data, "USERPROFILE=" + w.data}
	return cmd
}

// An invalid bind, worker exit or transport loss ends this stream. The
// caller observes EOF, never a replay on a different process. There are no
// writes or publication jobs here: an abandoned read can be interrupted.
func (w worker) relay(ctx context.Context, cancel context.CancelFunc, cmd *exec.Cmd, input *bufio.Reader, output io.Writer) {
	timer := time.AfterFunc(30*time.Second, cancel)
	defer timer.Stop()
	var args []string
	if !canPrepare() {
		args = w.bind(input)
		if args == nil {
			return
		}
	}
	// Own the read end here. Wait must be able to reap an exited child
	// even while its peer has no outstanding command.
	stdout, child, err := os.Pipe()
	if err != nil {
		return
	}
	defer stdout.Close()
	cmd.Stdout = child
	stdin, err := cmd.StdinPipe()
	if err != nil {
		child.Close()
		return
	}
	err = cmd.Start()
	child.Close()
	if err != nil {
		stdin.Close()
		return
	}
	type turn struct {
		data   []byte
		rebind []byte
	}
	commands := make(chan turn)
	inputDone := make(chan struct{})
	go func() {
		defer close(inputDone)
		defer cancel()
		if args == nil {
			args = w.bind(input)
		}
		if args == nil || !timer.Stop() {
			return
		}
		first, err := json.Marshal(args)
		if err != nil {
			return
		}
		next := turn{data: append(first, '\n')}
		for {
			select {
			case commands <- next:
			case <-ctx.Done():
				return
			}
			line, err := input.ReadSlice('\n')
			if err != nil {
				return
			}
			if args[2] == "hybrid" && bytes.HasPrefix(line, []byte("hybrid ")) {
				if !binding.Match(line) {
					return
				}
				next = turn{rebind: bytes.Clone(line)}
				continue
			}
			line = w.frame(args[2], line)
			if line == nil {
				return
			}
			next = turn{data: line}
		}
	}()
	waited := make(chan struct{})
	go func() {
		defer close(waited)
		defer cancel()
		// Protocol EOF is the only outcome for an unexpectedly exited
		// reader. No retries or child diagnostics cross this boundary.
		_ = cmd.Wait()
	}()
	defer func() {
		cancel()
		<-waited
		<-inputDone
	}()

	// One owner drives stdin and stdout. The input pump watches for a
	// disconnect even during a slow reply or a handoff. An unconditional
	// blocking ReadFile after a reply stalls successive short requests on
	// Windows. Wait in Go between turns. Large ranges still stream in chunks.
	replies := bufio.NewReaderSize(stdout, 32<<10)
	for {
		select {
		case next := <-commands:
			if ctx.Err() != nil {
				return
			}
			if next.rebind != nil {
				if !releaseHybrid(cancel, stdin, replies) {
					return
				}
				// The join may have taken time. Check the trusted tree now,
				// not when the new selection first entered the input pump.
				target := w.selection(next.rebind)
				if target == nil || ctx.Err() != nil || json.NewEncoder(stdin).Encode(target) != nil {
					return
				}
			} else if _, err := stdin.Write(next.data); err != nil {
				return
			}
		case <-ctx.Done():
			return
		}
		for {
			chunk, err := replies.ReadSlice('\n')
			if (err != nil && err != bufio.ErrBufferFull) || bytes.IndexByte(chunk, 0) >= 0 {
				return
			}
			if _, err := output.Write(chunk); err != nil {
				return
			}
			if err == nil {
				break
			}
		}
	}
}
