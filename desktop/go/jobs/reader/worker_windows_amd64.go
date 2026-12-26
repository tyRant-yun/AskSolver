//go:build windows && amd64

package reader

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"syscall"
	"time"
	"unsafe"
)

// Preload only the already pinned imports. The first private line supplies
// arguments to the unmodified Core CLI. No file is selected during prepare.
const bootstrap = "import sys,json;sys.path.insert(0,sys.argv.pop(1));from study.policy_view import main;" +
	"line=sys.stdin.buffer.readline(32768);raise SystemExit(main(json.loads(line)) if line else 0)"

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

var memoryStatus = syscall.NewLazyDLL("kernel32.dll").NewProc("GlobalMemoryStatusEx")

// Skip speculative process creation on constrained machines. Actual reads
// retain Core's existing independent budget checks and deadlines.
func canPrepare() bool {
	var status struct {
		Size, Load                                                     uint32
		Total, Free, Commit, Available, Virtual, FreeVirtual, Extended uint64
	}
	status.Size = uint32(unsafe.Sizeof(status))
	ok, _, _ := memoryStatus.Call(uintptr(unsafe.Pointer(&status)))
	return ok != 0 && runtime.GOMAXPROCS(0) > 1 && status.Free >= 512<<20 && status.Available >= 512<<20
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
	sent := make(chan struct{})
	inputDone := make(chan struct{})
	go func() {
		defer close(inputDone)
		defer cancel()
		defer stdin.Close()
		if args == nil {
			args = w.bind(input)
		}
		if args == nil || !timer.Stop() || json.NewEncoder(stdin).Encode(args) != nil {
			return
		}
		for {
			select {
			case sent <- struct{}{}:
			case <-ctx.Done():
				return
			}
			line, err := input.ReadSlice('\n')
			if err != nil {
				return
			}
			if _, err := stdin.Write(line); err != nil {
				return
			}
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

	// One greeting, then exactly one reply per command. An unconditional
	// blocking ReadFile after a reply stalls successive short requests on
	// Windows. Wait in Go between turns. Large ranges still stream in chunks.
	replies := bufio.NewReaderSize(stdout, 32<<10)
	for {
		select {
		case <-sent:
		case <-ctx.Done():
			return
		}
		for {
			chunk, err := replies.ReadSlice('\n')
			if err != nil && err != bufio.ErrBufferFull {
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
