//go:build windows && amd64 && !product

package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"syscall"
)

var probe bool

func (*gateway) openUpdates(string) func() { return func() {} }

func (*backend) startReaders(context.Context, string, string, string) func() { return func() {} }

func notifyReady() error { return nil }

func options() {
	flag.BoolVar(&probe, "probe", false, "isolated development check only; enables a DevTools port")
	flag.Parse()
}

func starting(_ context.CancelFunc) (func(), func()) {
	return func() {}, progress("正在检查本机组件并启动工作台，首次打开可能需要几秒。")
}
func saving() func() { return progress("正在等待研究操作安全结束，请勿强制关闭。") }

func progress(text string) func() {
	if !probe {
		fmt.Println(text)
	}
	return func() {}
}

func openWorkspace(root string) (paths, func(), error) {
	dir := filepath.Join(root, "dev-workspace")
	err := os.Mkdir(dir, 0700)
	fresh := err == nil
	if !fresh && !os.IsExist(err) {
		return paths{}, nil, err
	}
	st, err := os.Lstat(dir)
	if err != nil || !st.IsDir() || st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return paths{}, nil, errors.New("工作区必须是本地独立目录")
	}
	path := filepath.Join(dir, ".go-host-v1")
	if fresh {
		if err = os.WriteFile(path, []byte("asksolver.local/host\n"), 0600); err != nil {
			return paths{}, nil, err
		}
	}
	name, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return paths{}, nil, err
	}
	h, err := syscall.CreateFile(name, syscall.GENERIC_READ, 0, nil, syscall.OPEN_EXISTING, syscall.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return paths{}, nil, errors.New("开发工作区已打开或标记缺失。请返回已有窗口，勿覆盖原目录。")
	}
	f := os.NewFile(uintptr(h), "workspace")
	var marker [32]byte
	n, err := f.Read(marker[:])
	if err != nil || string(marker[:n]) != "asksolver.local/host\n" {
		f.Close()
		return paths{}, nil, errors.New("开发工作区标记错误")
	}
	return paths{data: dir, profiles: root, firstLaunch: fresh}, func() { f.Close() }, nil
}
