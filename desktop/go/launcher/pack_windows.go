//go:build windows && amd64 && pack

package main

import (
	"archive/zip"
	"compress/flate"
	"context"
	"debug/buildinfo"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

func checkProduct(dir, tag, commit string) error {
	for _, name := range []string{"AskSolver.exe", "runtime.mjs", "node.exe", "dist/build.json", "dist/host.js", "dist/index.html", "window/AskSolverWindow.exe", "window/AskSolverWindow.dll", "window/libcef.dll", "window/resources.pak", "window/icudtl.dat", "window/LICENSE.txt", "window/CREDITS.html", "LICENSE"} {
		path := filepath.Join(dir, name)
		if err := plain(path, false); err != nil {
			return err
		}
		if st, err := os.Stat(path); err != nil || st.Size() == 0 {
			return fmt.Errorf("missing %s: %w", name, invalid)
		}
	}
	var id struct {
		ProductCommit, ProductVersion, UITree string
		Dirty                                 *bool
	}
	raw, err := os.ReadFile(filepath.Join(dir, "dist", "build.json"))
	if err != nil {
		return err
	}
	if json.Unmarshal(raw, &id) != nil || id.Dirty == nil || *id.Dirty || "v"+id.ProductVersion != tag || id.ProductCommit != commit || len(id.UITree) != 40 {
		return fmt.Errorf("clean UI build identity: %w", invalid)
	}
	info, err := buildinfo.ReadFile(filepath.Join(dir, "AskSolver.exe"))
	if err != nil {
		return err
	}
	settings := map[string]string{}
	for _, s := range info.Settings {
		settings[s.Key] = s.Value
	}
	tags := "," + settings["-tags"] + ","
	if settings["GOARCH"] != "amd64" || settings["GOOS"] != "windows" || !strings.Contains(tags, ",nativecef,") || !strings.Contains(tags, ",product,") {
		return fmt.Errorf("expected nativecef,product Windows amd64 host: %w", invalid)
	}
	return nil
}

func pack(dir, path string, metadata []byte) (string, error) {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return "", err
	}
	zw := zip.NewWriter(f)
	zw.RegisterCompressor(zip.Deflate, func(w io.Writer) (io.WriteCloser, error) { return flate.NewWriter(w, flate.BestSpeed) })
	tree, err := inventory(context.Background(), dir, zw, metadata)
	return tree, errors.Join(err, zw.Close(), f.Close())
}
func main() {
	if len(os.Args) == 3 && os.Args[1] == "brand-host" {
		root := os.Args[2]
		for _, file := range []string{"AskSolver.exe", "window/AskSolverWindow.dll"} {
			if err := addBrand(filepath.Join(root, file), filepath.Join(root, "window", "asksolver.ico")); err != nil {
				fmt.Fprintln(os.Stderr, err)
				os.Exit(1)
			}
		}
		return
	}
	if len(os.Args) != 6 {
		os.Exit(2)
	}
	a := os.Args
	if a[1] == "delta" || a[1] == "verify-delta" {
		if err := patchCommand(a[1:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if err := checkProduct(a[1], a[3], a[4]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if err := addBrand(filepath.Join(filepath.Dir(a[2]), "AskSolver.exe"), filepath.Join(a[1], "window", "asksolver.ico")); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	tree, err := pack(a[1], a[2], []byte(a[5]))
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Println(tree)
}
