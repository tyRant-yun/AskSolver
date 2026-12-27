//go:build windows && amd64

package activity

import (
	"math"
	"syscall"
	"unsafe"
)

var (
	kernel          = syscall.NewLazyDLL("kernel32.dll")
	systemMemory    = kernel.NewProc("K32GetPerformanceInfo")
	availableMemory = kernel.NewProc("GlobalMemoryStatusEx")
	processMemory   = kernel.NewProc("K32GetProcessMemoryInfo")
	queryJob        = kernel.NewProc("QueryInformationJobObject")
	inJob           = kernel.NewProc("IsProcessInJob")
)

// Sample returns separate system RAM, commit and process limits. Never
// substitute physical memory for commit or a failed measurement for zero.
func Sample() Memory {
	var perf struct {
		Size                                                                              uint32
		Committed, Limit, Peak, Physical, Available, Cache, Kernel, Paged, NonPaged, Page uint64
		Counts                                                                            [3]uint32
	}
	var local struct {
		Size, Load                                                    uint32
		Total, Free, Limit, Available, Virtual, FreeVirtual, Extended uint64
	}
	local.Size = uint32(unsafe.Sizeof(local))
	if ok, _, _ := systemMemory.Call(uintptr(unsafe.Pointer(&perf)), unsafe.Sizeof(perf)); ok == 0 {
		return Memory{}
	}
	if ok, _, _ := availableMemory.Call(uintptr(unsafe.Pointer(&local))); ok == 0 {
		return Memory{}
	}
	if perf.Page == 0 || perf.Physical == 0 || perf.Available > perf.Physical || perf.Limit == 0 || max(perf.Physical, perf.Limit) > math.MaxInt64/perf.Page || local.Available > math.MaxInt64 {
		return Memory{}
	}
	return Memory{Known: true, Physical: int64(perf.Physical * perf.Page), Available: int64(perf.Available * perf.Page), CommitLimit: int64(perf.Limit * perf.Page), CommitFree: int64((perf.Limit - min(perf.Limit, perf.Committed)) * perf.Page), ProcessFree: int64(local.Available)}
}

// Usage is summed over the current desktop's private Windows job only.
// WorkingSet counts shared pages in each process. PeakCommit is the actual
// job peak, not a sum of individual peaks at different points in time.
type Usage struct {
	Known      bool   `json:"known"`
	Processes  int    `json:"processes"`
	WorkingSet uint64 `json:"workingSet"`
	Private    uint64 `json:"private"`
	PeakCommit uint64 `json:"peakCommit"`
	CPUMs      uint64 `json:"cpuMs"`
}

func JobUsage(handle uintptr) Usage {
	if handle == 0 {
		return Usage{}
	}
	var list struct {
		Assigned, Count uint32
		PIDs            [256]uintptr
	}
	var accounting struct {
		User, Kernel uint64
		Rest         [32]byte
	}
	var limits struct {
		Prior [136]byte
		Peak  uint64
	}
	if ok, _, _ := queryJob.Call(handle, 3, uintptr(unsafe.Pointer(&list)), unsafe.Sizeof(list), 0); ok == 0 || list.Count > uint32(len(list.PIDs)) {
		return Usage{}
	}
	if ok, _, _ := queryJob.Call(handle, 1, uintptr(unsafe.Pointer(&accounting)), unsafe.Sizeof(accounting), 0); ok == 0 {
		return Usage{}
	}
	if ok, _, _ := queryJob.Call(handle, 9, uintptr(unsafe.Pointer(&limits)), unsafe.Sizeof(limits), 0); ok == 0 {
		return Usage{}
	}
	u := Usage{PeakCommit: limits.Peak, CPUMs: (accounting.User + accounting.Kernel) / 10000}
	for _, pid := range list.PIDs[:list.Count] {
		h, err := syscall.OpenProcess(syscall.PROCESS_QUERY_INFORMATION|0x0010, false, uint32(pid))
		if err != nil {
			continue
		}
		var belongs uint32
		ok, _, _ := inJob.Call(uintptr(h), handle, uintptr(unsafe.Pointer(&belongs)))
		if ok != 0 && belongs != 0 {
			var m struct {
				Size, Faults                                                                 uint32
				Peak, RSS, PeakPaged, Paged, PeakNonPaged, NonPaged, File, PeakFile, Private uint64
			}
			m.Size = uint32(unsafe.Sizeof(m))
			if ok, _, _ := processMemory.Call(uintptr(h), uintptr(unsafe.Pointer(&m)), uintptr(m.Size)); ok != 0 {
				u.WorkingSet += m.RSS
				u.Private += m.Private
				u.Processes++
			}
		}
		syscall.CloseHandle(h)
	}
	u.Known = u.Processes > 0 && u.Processes == int(list.Count)
	return u
}
