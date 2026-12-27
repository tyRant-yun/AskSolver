//go:build windows && amd64

package activity

import (
	"errors"
	"math"
	"math/bits"
	"runtime"
	"syscall"
	"unsafe"
)

var (
	readIO    = kernel.NewProc("GetProcessIoCounters")
	affinity  = kernel.NewProc("GetProcessAffinityMask")
	diskSpace = kernel.NewProc("GetDiskFreeSpaceExW")
)

// Machine takes a fresh admission sample. Only sample the data volume when
// the caller may create an output. A private job is always explicit: passing
// a zero handle must not inspect another host's enclosing job.
func Machine(job uintptr, volume string) Resources {
	r := Resources{Memory: Sample(), Threads: runtime.GOMAXPROCS(0)}
	self, _ := syscall.GetCurrentProcess()
	var mask, all uintptr
	if ok, _, _ := affinity.Call(uintptr(self), uintptr(unsafe.Pointer(&mask)), uintptr(unsafe.Pointer(&all))); ok != 0 && mask != 0 {
		r.Threads = min(r.Threads, bits.OnesCount64(uint64(mask)))
	}
	if job != 0 {
		// JOBOBJECT_EXTENDED_LIMIT_INFORMATION, x64 offsets 16, 112, 120.
		var limits struct {
			Times                              [2]int64
			Flags                              uint32
			Rest                               [92]byte
			Process, Job, PeakProcess, PeakJob uint64
		}
		if ok, _, _ := queryJob.Call(job, 9, uintptr(unsafe.Pointer(&limits)), unsafe.Sizeof(limits), 0); ok == 0 {
			r.Known = false
		} else {
			if limits.Flags&0x100 != 0 {
				limit := int64(min(limits.Process, math.MaxInt64))
				r.WorkerLimit = &limit
			}
			if limits.Flags&0x200 != 0 {
				// JOBOBJECT_LIMIT_VIOLATION_INFORMATION reports current job commit.
				var usage struct {
					Prior         [56]byte
					Memory, Limit uint64
					Rest          [8]byte
				}
				if ok, _, _ := queryJob.Call(job, 13, uintptr(unsafe.Pointer(&usage)), unsafe.Sizeof(usage), 0); ok == 0 {
					r.Known = false
				} else {
					free := int64(min(limits.Job-min(limits.Job, usage.Memory), math.MaxInt64))
					r.JobFree = &free
				}
			}
		}
	}
	if volume != "" {
		var free uint64
		if p, err := syscall.UTF16PtrFromString(volume); err == nil {
			if ok, _, _ := diskSpace.Call(uintptr(unsafe.Pointer(p)), uintptr(unsafe.Pointer(&free)), 0, 0); ok != 0 && free <= math.MaxInt64 {
				room := max(0, int64(free)-min(256<<20, max(32<<20, int64(free)/128)))
				r.Disk = &room
			}
		}
	}
	return r
}

// Worker holds a query-only handle, so PID reuse cannot move the credit to an
// unrelated worker. The host closes it after finish or pipe loss.
type Worker struct {
	handle              syscall.Handle
	pid                 uint32
	firstRead, lastRead uint64
	sampled             bool
}

// ReadAdvanced samples one dedicated verifier, never a shared reader. The
// host serializes calls and owns the process handle. This is a liveness hint,
// not a claim that any chunk has passed validation. No credit for polling,
// regressing counters or unbounded repeated reads of the same archive.
func (w *Worker) ReadAdvanced(archiveBytes int64) bool {
	if archiveBytes < 1 || archiveBytes > maxBytes {
		return false
	}
	var counters struct{ Reads, Writes, Other, ReadBytes, WriteBytes, OtherBytes uint64 }
	if ok, _, _ := readIO.Call(uintptr(w.handle), uintptr(unsafe.Pointer(&counters))); ok == 0 {
		return false
	}
	n := counters.ReadBytes
	if !w.sampled {
		w.sampled, w.firstRead, w.lastRead = true, n, n
		return false
	}
	if n <= w.lastRead || n-w.lastRead < 1<<20 || n-w.firstRead > uint64(archiveBytes)*2+32<<20 {
		return false
	}
	w.lastRead = n
	return true
}

// Track accepts only a direct child of the authenticated business process
// within the private job. A short-lived or inaccessible child gets no credit.
func Track(job uintptr, parent int, pid uint32) (*Worker, error) {
	if job == 0 || parent <= 0 || pid == 0 || int(pid) == parent {
		return nil, ErrInvalid
	}
	h, err := syscall.OpenProcess(syscall.PROCESS_QUERY_INFORMATION|0x0010, false, pid)
	if err != nil {
		return nil, err
	}
	matched := false
	defer func() {
		if !matched {
			_ = syscall.CloseHandle(h)
		}
	}()
	var member uint32
	if ok, _, _ := inJob.Call(uintptr(h), job, uintptr(unsafe.Pointer(&member))); ok == 0 || member == 0 {
		return nil, ErrInvalid
	}
	table, err := syscall.CreateToolhelp32Snapshot(syscall.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil, err
	}
	defer syscall.CloseHandle(table)
	var p syscall.ProcessEntry32
	p.Size = uint32(unsafe.Sizeof(p))
	for err = syscall.Process32First(table, &p); err == nil; err = syscall.Process32Next(table, &p) {
		if p.ProcessID == pid {
			if int(p.ParentProcessID) != parent {
				return nil, ErrInvalid
			}
			matched = true
			return &Worker{handle: h, pid: pid}, nil
		}
	}
	if !errors.Is(err, syscall.ERROR_NO_MORE_FILES) {
		return nil, err
	}
	return nil, ErrInvalid
}

func (w *Worker) PID() uint32  { return w.pid }
func (w *Worker) Close() error { return syscall.CloseHandle(w.handle) }

// Charge reports private commit and private resident pages separately.
// Older Windows versions have no EX2 counters. Shared pages must not become
// reusable RAM credits; unknown components conservatively receive no credit.
func (w *Worker) Charge() Charge {
	var code uint32
	if syscall.GetExitCodeProcess(w.handle, &code) != nil || code != 259 {
		return Charge{}
	}
	var data struct {
		Size, Faults                                                                                                              uint32
		Peak, WorkingSet, PeakPaged, Paged, PeakNonPaged, NonPaged, PageFile, PeakPageFile, Private, PrivateWorking, SharedCommit uint64
	}
	data.Size = uint32(unsafe.Sizeof(data))
	if ok, _, _ := processMemory.Call(uintptr(w.handle), uintptr(unsafe.Pointer(&data)), uintptr(data.Size)); ok == 0 {
		data.Size = uint32(unsafe.Offsetof(data.PrivateWorking))
		if ok, _, _ = processMemory.Call(uintptr(w.handle), uintptr(unsafe.Pointer(&data)), uintptr(data.Size)); ok == 0 {
			return Charge{}
		}
		data.PrivateWorking = 0
	}
	if data.Private > math.MaxInt64 || data.PrivateWorking > data.WorkingSet {
		return Charge{}
	}
	return Charge{Commit: int64(data.Private), Resident: int64(min(data.Private, data.PrivateWorking))}
}
