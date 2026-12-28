//go:build windows && amd64

package main

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"
)

// Put only this new host and its future children in a private job. The handle
// stays open for the process lifetime, even on the forced-exit path.
func containTree() (uintptr, error) {
	dll := syscall.NewLazyDLL("kernel32.dll")
	job, _, err := dll.NewProc("CreateJobObjectW").Call(0, 0)
	if job == 0 {
		return 0, err
	}
	// JOBOBJECT_EXTENDED_LIMIT_INFORMATION on Windows x64: two LARGE_INTEGERs,
	// LimitFlags, remaining basic limits, I/O counters and memory limits.
	limits := struct {
		Times [2]int64
		Flags uint32
		Rest  [124]byte
	}{Flags: 0x2000} // KILL_ON_JOB_CLOSE
	ok, _, err := dll.NewProc("SetInformationJobObject").Call(job, 9, uintptr(unsafe.Pointer(&limits)), unsafe.Sizeof(limits))
	if ok == 0 {
		syscall.CloseHandle(syscall.Handle(job))
		return 0, err
	}
	self, _ := syscall.GetCurrentProcess()
	ok, _, err = dll.NewProc("AssignProcessToJobObject").Call(job, uintptr(self))
	if ok == 0 {
		syscall.CloseHandle(syscall.Handle(job))
		return 0, err
	}
	return job, nil
}

type paths struct {
	data, profiles string
	explicit       bool
	firstLaunch    bool
}

// The top-level message is safe for display. Preserve the cause for errors.Is
// without including local paths, arguments or pipe identifiers in diagnostics.
type userError struct {
	message string
	cause   error
}

func (e *userError) Error() string           { return e.message }
func (e *userError) Unwrap() error           { return e.cause }
func hint(message string, cause error) error { return &userError{message, cause} }

var errBusy = errors.New("AskSolver 已在启动、运行或保存。请切回工作台，或等保存结束后重开。")
var errCancelled = errors.New("启动已取消")

func run() (result error) {
	started := time.Now()
	options()
	self, err := os.Executable()
	if err != nil {
		return hint("无法定位应用，请从完整安装目录启动。", err)
	}
	root := filepath.Dir(self)
	executable, err := selectShell(root)
	if err != nil {
		return err
	}
	job, err := containTree()
	if err != nil {
		return hint("无法隔离应用进程，请检查系统策略。", err)
	}
	p, unlock, err := openWorkspace(root)
	if err != nil {
		return err
	}
	defer unlock()
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt)
	defer cancel()
	opening, hide := starting(cancel)
	defer hide()
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return hint("无法打开本机环回端口，请检查本机网络策略。", err)
	}
	defer l.Close()
	host := l.Addr().String()
	beforeNode := time.Since(started)
	backend, err := startBackend(ctx, root, host, p)
	if err != nil {
		if errors.Is(err, context.Canceled) {
			return errCancelled
		}
		if errors.Is(err, context.DeadlineExceeded) {
			return hint("本机服务启动超时。请稍后重试，若仍失败请检查安全软件和磁盘空间。", err)
		}
		return hint("本机服务启动失败。请检查研究目录的写入权限与应用完整性，修复应用时请保留研究数据。", err)
	}
	nodeReady := time.Since(started)
	opening()
	var desktopService *desktop
	if p.explicit {
		desktopService, err = backend.startDesktop(ctx, host, root, p.data, job)
		if err != nil {
			_ = backend.drain()
			return hint("任务调度服务未能连接。请重新启动，若仍失败请检查应用完整性。", err)
		}
		// The business process must release or finish its reservations before
		// the desktop flushes its last receipts and releases the workspace.
		defer desktopService.Close()
	}
	stopReaders := backend.startReaders(ctx, host, root, p.data)
	defer stopReaders()
	defer func() {
		hide()
		if err := backend.drain(); err != nil && result == nil {
			result = hint("业务服务退出异常，请重开检查研究记录。", err)
		}
	}()
	profileDir, releaseProfile, err := newProfile(p)
	if err != nil {
		return hint("无法建立临时窗口目录，请检查磁盘空间和写入权限。", err)
	}
	defer releaseProfile()
	profile := profileDir.Name()
	life, stop := context.WithCancel(ctx)
	defer stop()
	app := newGateway(life, host, backend.key, backend.transport)
	app.firstLaunch = p.firstLaunch
	if desktopService != nil {
		app.desktop = desktopService
	}
	// Close after gateway shutdown drains handlers, before releasing the workspace.
	closeUpdates := app.openUpdates(root)
	defer closeUpdates()
	server := &http.Server{Handler: app, ReadHeaderTimeout: 4 * time.Second, ReadTimeout: 30 * time.Second, IdleTimeout: 15 * time.Second, MaxHeaderBytes: 16384}
	serve := make(chan struct{})
	go func() { server.Serve(l); close(serve) }()
	defer func() {
		stop()
		app.shutdown(server)
		<-serve
	}()
	cmd, err := startShell(life, executable, profile, host, app.ticket)
	if err != nil {
		if ctx.Err() != nil {
			return errCancelled
		}
		return err
	}
	if desktopService != nil {
		desktopService.windowPID.Store(uint32(cmd.Process.Pid))
		defer desktopService.windowPID.Store(0)
	}
	exit := make(chan struct{})
	var windowErr error
	go func() { windowErr = cmd.Wait(); close(exit) }()
	defer func() { stop(); <-exit }()
	if probe {
		json.NewEncoder(os.Stdout).Encode(map[string]any{"host": host, "browser": cmd.Process.Pid, "node": backend.pid, "pipe": backend.id, "devtools": filepath.Join(profile, "DevToolsActivePort"), "beforeNodeMs": beforeNode.Milliseconds(), "nodeReadyMs": nodeReady.Milliseconds(), "windowStartMs": time.Since(started).Milliseconds()})
	}
	ready := app.ready
	timeout := time.NewTimer(25 * time.Second)
	defer timeout.Stop()
	for {
		select {
		case <-ready:
			if ctx.Err() != nil {
				return errCancelled
			}
			if err := notifyReady(); err != nil {
				return hint("启动器连接已中断，请从 AskSolver 入口重新打开。", err)
			}
			ready = nil
			timeout.Stop()
			hide()
		case <-timeout.C:
			return errors.New("工作台未能连接，请检查应用是否完整后再打开。")
		case <-ctx.Done():
			if ready != nil {
				return errCancelled
			}
			return nil
		case <-exit:
			if windowErr != nil && ctx.Err() == nil {
				return hint("工作台异常退出。请重新打开并检查研究记录，若反复出现请修复应用组件。", windowErr)
			}
			if ready != nil {
				return errCancelled
			}
			return nil
		case <-app.closed:
			return errors.New("工作台连接已中断，请重新打开并检查研究记录。")
		case <-serve:
			return errors.New("本机端口异常关闭，请重新打开。")
		case <-backend.stopped:
			return errors.New("业务服务提前退出，请重开检查研究记录。")
		}
	}
}

func main() {
	if err := run(); err != nil {
		if errors.Is(err, errCancelled) {
			os.Exit(2)
		}
		if !probe {
			os.Stdout.Close()
		}
		if _, ok := err.(*os.PathError); ok {
			err = errors.New("无法访问应用目录，请检查文件是否齐全、目录是否允许写入。")
		}
		reportError(err)
		if errors.Is(err, errBusy) {
			os.Exit(2)
		}
		os.Exit(1)
	}
}
