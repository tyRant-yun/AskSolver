"""Windows resource accounting. NVML readings include other applications."""
import ctypes as C
import os
from pathlib import Path
import subprocess
import threading
from time import perf_counter
from game import require

Q = C.c_uint64
U = C.c_uint32
P = C.c_void_p
MIB = 2**20


def host():
    class Counters(C.Structure):
        _fields_ = [("cb",U),("faults",U)] + [(name,C.c_size_t) for name in
                   ("peak_ws","ws","peak_paged","paged","peak_nonpaged","nonpaged",
                    "pagefile","peak_pagefile","private")]
    k=C.WinDLL("kernel32")
    metrics=Counters()
    metrics.cb=C.sizeof(metrics)
    k.GetCurrentProcess.restype=P
    require(C.WinDLL("psapi").GetProcessMemoryInfo(P(k.GetCurrentProcess()),C.byref(metrics),
                                                    metrics.cb), "process counters")
    stats = (Q*8)()
    stats[0]=64
    require(k.GlobalMemoryStatusEx(C.byref(stats)), "host memory")
    return dict(physical_bytes=stats[1],free_bytes=stats[2],commit_free_bytes=stats[4],
                peak_working_set=metrics.peak_ws,peak_pagefile=metrics.peak_pagefile,
                private_bytes=metrics.private)


def device():
    result = subprocess.check_output(["nvidia-smi","--query-gpu=name,memory.total,memory.free,"
                    "driver_version,temperature.gpu,utilization.gpu",
                    "--format=csv,noheader,nounits"],timeout=5,text=True).strip().splitlines()
    require(len(result)==1,"single adapter required")
    name,total,free,driver,temp,util=[v.strip() for v in result[0].split(",")]
    require(name=="NVIDIA GeForce RTX 4070 SUPER" and int(free)>=4096 and int(temp)<80
            and int(util)<85, f"GPU not ready: {result}")
    return dict(device=name,total_mib=int(total),free_mib=int(free),driver=driver,
                temperature=int(temp),util_pct=int(util))


class Monitor:
    def __init__(self):
        self.lib=C.WinDLL(str(Path(os.environ["SystemRoot"])/"System32"/"nvml.dll"))
        self.gpu=P()
        self.stop=threading.Event()
        self.rows=[]
        self.error=None
        require(self.lib.nvmlInit_v2()==0, "NVML init")
        require(self.lib.nvmlDeviceGetHandleByIndex_v2(U(0),C.byref(self.gpu))==0, "NVML handle")
        self.sample()
        self.thread=threading.Thread(target=self.loop,daemon=True)
        self.thread.start()

    def sample(self):
        mem,temp=(Q*3)(),U()
        require(self.lib.nvmlDeviceGetMemoryInfo(self.gpu,C.byref(mem))==0, "NVML memory")
        require(self.lib.nvmlDeviceGetTemperature(self.gpu,U(0),C.byref(temp))==0, "temperature")
        self.rows.append((perf_counter(),mem[1],mem[2],temp.value))
        require(mem[1]>1024*MIB and temp.value<83, "stop on memory or temperature")

    def loop(self):
        try:
            while not self.stop.wait(.05):
                self.sample()
        except Exception as e:
            self.error=e

    def check(self):
        if self.error is not None:
            raise self.error

    def close(self):
        self.stop.set()
        self.thread.join()
        self.lib.nvmlShutdown()
        self.check()
        return dict(samples=len(self.rows),sampling_s=.05,opening_used=self.rows[0][2],
                    max_used=max(r[2] for r in self.rows),min_free=min(r[1] for r in self.rows),
                    peak_delta=max(r[2] for r in self.rows)-self.rows[0][2],
                    max_temperature=max(r[3] for r in self.rows))
