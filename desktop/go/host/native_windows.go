//go:build windows && amd64 && nativecef

package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

func selectShell(root string) (string, error) {
	dir := filepath.Join(root, "window")
	for _, name := range []string{"AskSolverWindow.exe", "AskSolverWindow.dll", "libcef.dll", "icudtl.dat", "resources.pak"} {
		st, err := os.Lstat(filepath.Join(dir, name))
		if err != nil || !st.Mode().IsRegular() || st.Size() == 0 || st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
			return "", errors.New("本地窗口组件不完整，请恢复完整应用目录。")
		}
	}
	return filepath.Join(dir, "AskSolverWindow.exe"), nil
}
func reportError(err error) {
	if probe {
		fmt.Fprintln(os.Stderr, err)
		return
	}
	title, _ := syscall.UTF16PtrFromString("AskSolver")
	msg, _ := syscall.UTF16PtrFromString(err.Error())
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(msg)), uintptr(unsafe.Pointer(title)), 0x10)
}
func startShell(life context.Context, executable, profile, host, ticket string) (*exec.Cmd, error) {
	var args []string
	if probe {
		args = append(args, "--remote-debugging-port=0")
	}
	cmd := exec.CommandContext(life, executable, args...)
	// Windows accessibility and COM can create relative caches when the
	// environment is isolated. Keep those writes out of the signed version.
	cmd.Dir = profile
	// The trusted native DLL receives the one-use capability via an anonymous pipe.
	// Neither the executable arguments nor the environment contain credentials.
	cmd.Stdin = strings.NewReader(host + " " + ticket + " " + filepath.Base(profile) + "\n")
	// Shell components can expand %SystemDrive%\ProgramData relative to
	// the executable when SystemDrive is absent, even with a private cwd.
	// Map both forms into the same disposable profile in this child only.
	programData := filepath.Join(profile, "ProgramData")
	cmd.Env = []string{
		"SystemRoot=" + os.Getenv("SystemRoot"),
		"SystemDrive=" + profile, "ProgramData=" + programData, "ALLUSERSPROFILE=" + programData,
		"TEMP=" + profile, "TMP=" + profile,
		"LOCALAPPDATA=" + profile, "APPDATA=" + profile, "USERPROFILE=" + profile,
	}
	if err := cmd.Start(); err != nil {
		return nil, hint("无法启动本地窗口组件，请检查应用完整性。", err)
	}
	return cmd, nil
}
