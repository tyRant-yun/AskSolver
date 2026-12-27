//go:build windows && amd64

package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

type componentCheck struct {
	Version  string `json:"version"`
	Product  string `json:"product"`
	Core     string `json:"core"`
	Compact  string `json:"compact"`
	CPUFiles bool   `json:"cpuFiles"`
	GPUFiles bool   `json:"gpuFiles"`
}

type videoCard struct {
	Model    string `json:"model"`
	Driver   string `json:"driver"`
	TotalMiB uint64 `json:"totalMiB"`
	FreeMiB  uint64 `json:"freeMiB"`
}

type diagnostic struct {
	componentCheck
	LogicalCPU int         `json:"logicalCpu"`
	AVX2       bool        `json:"avx2"`
	Writable   bool        `json:"writable"`
	DiskFree   *uint64     `json:"diskFree"`
	CUDA       int         `json:"cuda"`
	GPU        []videoCard `json:"gpu"`
}

var (
	versionRE = regexp.MustCompile(`^[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}(-[a-zA-Z0-9.]{1,24})?$`)
	commitRE  = regexp.MustCompile("^[a-f0-9]{40}$")
	hashRE    = regexp.MustCompile("^[a-f0-9]{64}$")
	fileRE    = regexp.MustCompile("^[-a-zA-Z0-9_+./]+$")
	gpuRE     = regexp.MustCompile(`^[-a-zA-Z0-9 ()+._]{1,80}$`)
	driverRE  = regexp.MustCompile(`^[0-9]{1,6}(\.[0-9]{1,6}){1,3}$`)
)

func readComponent(root *os.Root, name string, limit int64) []byte {
	f, e := root.Open(name)
	if e != nil {
		return nil
	}
	defer f.Close()
	st, e := f.Stat()
	if e != nil || !st.Mode().IsRegular() || st.Size() <= 0 || st.Size() > limit {
		return nil
	}
	b, e := io.ReadAll(io.LimitReader(f, limit+1))
	if e != nil || int64(len(b)) != st.Size() {
		return nil
	}
	return b
}

func digestMatch(data []byte, want string) bool {
	if len(data) == 0 || !hashRE.MatchString(want) {
		return false
	}
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:]) == want
}

// Recheck only the manifest's bounded installed files. The initial trust check
// is the launcher's verified package plus goSolverOptions' compiled pins. A
// maintenance scan is not a trust root and never executes package code.
func verifyInventory(ctx context.Context, path, dir, name, pin string) bool {
	if ctx.Err() != nil {
		return false
	}
	parent, e := os.OpenRoot(path)
	if e != nil {
		return false
	}
	defer parent.Close()
	root, e := parent.OpenRoot(dir)
	if e != nil {
		return false
	}
	defer root.Close()
	b := readComponent(root, name, 1<<20)
	if !digestMatch(b, pin) {
		return false
	}
	var meta struct {
		Files []struct {
			Path, File, SHA256 string
			Bytes              int64
		}
	}
	if json.Unmarshal(b, &meta) != nil || len(meta.Files) == 0 || len(meta.Files) > 512 {
		return false
	}
	seen := map[string]bool{}
	buffer := make([]byte, 128<<10)
	var total int64
	for _, item := range meta.Files {
		rel := item.Path
		if dir == "gpu" {
			rel = item.File
		}
		if ctx.Err() != nil || len(rel) > 256 || !fs.ValidPath(rel) || !fileRE.MatchString(rel) || !filepath.IsLocal(rel) || seen[strings.ToLower(rel)] || item.Bytes < 0 || item.Bytes > 100<<20 || !hashRE.MatchString(item.SHA256) {
			return false
		}
		total += item.Bytes
		if total > 256<<20 {
			return false
		}
		seen[strings.ToLower(rel)] = true
		rel = filepath.FromSlash(rel)
		st, e := root.Lstat(rel)
		if e != nil || !st.Mode().IsRegular() || st.Size() != item.Bytes {
			return false
		}
		f, e := root.Open(rel)
		if e != nil {
			return false
		}
		hash := sha256.New()
		n, e := io.CopyBuffer(hash, io.LimitReader(f, item.Bytes+1), buffer)
		_ = f.Close()
		if e != nil || n != item.Bytes || hex.EncodeToString(hash.Sum(nil)) != item.SHA256 {
			return false
		}
	}
	return ctx.Err() == nil
}

func inspectFiles(ctx context.Context, path string) (v componentCheck) {
	root, e := os.OpenRoot(path)
	if e != nil {
		return
	}
	defer root.Close()
	var build struct {
		Build  struct{ ProductVersion, ProductCommit string }
		Solver struct {
			Compact  struct{ Pin, Adapter string }
			Resident struct{ SourceCommit, ManifestSHA256 string }
		}
	}
	// The UI and the solver components can be updated independently. Report
	// the running product identity even when its solver inventory is missing.
	var product struct{ ProductVersion, ProductCommit string }
	if json.Unmarshal(readComponent(root, "dist/build.json", 64<<10), &product) == nil &&
		versionRE.MatchString(product.ProductVersion) && commitRE.MatchString(product.ProductCommit) {
		v.Version, v.Product = product.ProductVersion, product.ProductCommit
	}
	if json.Unmarshal(readComponent(root, "solver-build.json", 1<<20), &build) != nil {
		return
	}
	if v.Product == "" && versionRE.MatchString(build.Build.ProductVersion) && commitRE.MatchString(build.Build.ProductCommit) {
		v.Version, v.Product = build.Build.ProductVersion, build.Build.ProductCommit
	}
	if commitRE.MatchString(build.Solver.Resident.SourceCommit) {
		v.Core = build.Solver.Resident.SourceCommit
	}
	if hashRE.MatchString(build.Solver.Compact.Pin) {
		v.Compact = build.Solver.Compact.Pin
	}
	v.CPUFiles = digestMatch(readComponent(root, "compact-entry.py", 1<<20), build.Solver.Compact.Adapter) && verifyInventory(ctx, path, "compact", "manifest.json", v.Compact)
	v.GPUFiles = verifyInventory(ctx, path, "gpu", "resident-manifest.json", build.Solver.Resident.ManifestSHA256)
	return
}

func parseGPU(raw string) []videoCard {
	cards := []videoCard{}
	if len(raw) > 8192 {
		return cards
	}
	for _, line := range strings.Split(strings.TrimSpace(raw), "\n") {
		col := strings.Split(strings.TrimSpace(line), ", ")
		if len(col) != 4 || !gpuRE.MatchString(col[0]) || !driverRE.MatchString(col[1]) {
			continue
		}
		total, e := strconv.ParseUint(col[2], 10, 32)
		free, f := strconv.ParseUint(col[3], 10, 32)
		if e == nil && f == nil && total > 0 && free <= total {
			cards = append(cards, videoCard{col[0], col[1], total, free})
		}
		if len(cards) == 8 {
			break
		}
	}
	return cards
}

func driverDirectory(kernel *syscall.LazyDLL) string {
	var system [32768]uint16
	n, _, _ := kernel.NewProc("GetSystemDirectoryW").Call(uintptr(unsafe.Pointer(&system[0])), uintptr(len(system)))
	if n == 0 || n >= uintptr(len(system)) {
		return ""
	}
	return syscall.UTF16ToString(system[:n])
}
func probeGPU(ctx context.Context, kernel *syscall.LazyDLL) (int, []videoCard) {
	dir := driverDirectory(kernel)
	if dir == "" {
		return 0, []videoCard{}
	}
	// Query the driver version without initializing a context or training.
	var version int32
	get := syscall.NewLazyDLL(filepath.Join(dir, "nvcuda.dll")).NewProc("cuDriverGetVersion")
	if get.Find() == nil {
		if rc, _, _ := get.Call(uintptr(unsafe.Pointer(&version))); rc != 0 || version < 0 {
			version = 0
		}
	}
	return int(version), parseGPU(readNVIDIA(ctx, kernel, "name,driver_version,memory.total,memory.free"))
}
func readNVIDIA(ctx context.Context, kernel *syscall.LazyDLL, fields string) string {
	dir := driverDirectory(kernel)
	if dir == "" {
		return ""
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, filepath.Join(dir, "nvidia-smi.exe"), "--query-gpu="+fields, "--format=csv,noheader,nounits")
	cmd.Dir = dir
	cmd.Env = []string{"SystemRoot=" + filepath.Dir(dir)}
	// With only SystemRoot, some NVIDIA drivers fail to initialize NVML.
	// Query the system folder rather than inheriting the user's PATH or secrets.
	var programs [260]uint16
	shell := syscall.NewLazyDLL(filepath.Join(dir, "shell32.dll"))
	if rc, _, _ := shell.NewProc("SHGetFolderPathW").Call(0, 0x26, 0, 0, uintptr(unsafe.Pointer(&programs[0]))); rc == 0 {
		cmd.Env = append(cmd.Env, "ProgramFiles="+syscall.UTF16ToString(programs[:]))
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	out, e := cmd.Output()
	if e != nil {
		return ""
	}
	return string(out)
}

func inspectDesktop(ctx context.Context, path, data string) diagnostic {
	v := diagnostic{componentCheck: inspectFiles(ctx, path), LogicalCPU: runtime.NumCPU()}
	kernel := syscall.NewLazyDLL("kernel32.dll")
	avx2, _, _ := kernel.NewProc("IsProcessorFeaturePresent").Call(40)
	v.AVX2 = avx2 != 0
	if name, e := syscall.UTF16PtrFromString(data); e == nil {
		var free uint64
		if ok, _, _ := kernel.NewProc("GetDiskFreeSpaceExW").Call(uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(&free)), 0, 0); ok != 0 {
			v.DiskFree = &free
		}
	}
	if f, e := os.CreateTemp(data, ".check-*.tmp"); e == nil {
		_, err := f.Write([]byte("check"))
		synced := f.Sync()
		closed := f.Close()
		removed := os.Remove(f.Name())
		v.Writable = err == nil && synced == nil && closed == nil && removed == nil
	}
	v.CUDA, v.GPU = probeGPU(ctx, kernel)
	return v
}
