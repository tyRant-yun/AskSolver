//! Windows process commit ceiling before the native solver allocates its tree.
#[cfg(all(windows, target_pointer_width = "64"))]
mod win {
    use std::{ffi::c_void, mem::size_of, ptr::null};
    type Handle = *mut c_void;
    const EXTENDED_LIMITS: i32 = 9;
    const LIMIT_PROCESS_MEMORY: u32 = 0x100;
    #[repr(C)]
    #[derive(Default)]
    struct BasicLimits {
        process_time: i64,
        job_time: i64,
        flags: u32,
        min_ws: usize,
        max_ws: usize,
        active_processes: u32,
        affinity: usize,
        priority: u32,
        scheduling: u32,
    }
    #[repr(C)]
    #[derive(Default)]
    struct ExtendedLimits {
        basic: BasicLimits,
        io_counters: [u64; 6],
        process_limit: usize,
        job_limit: usize,
        peak_process: usize,
        peak_job: usize,
    }
    #[repr(C)]
    #[derive(Default)]
    struct Counters {
        size: u32,
        page_faults: u32,
        peak_working_set: usize,
        working_set: usize,
        quota_peak_paged: usize,
        quota_paged: usize,
        quota_peak_unpaged: usize,
        quota_unpaged: usize,
        pagefile: usize,
        peak_pagefile: usize,
        private_usage: usize,
    }
    const _: () = assert!(size_of::<ExtendedLimits>() == 144 && size_of::<Counters>() == 80);
    #[cfg(feature = "tiled-training-probe")]
    #[repr(C)]
    #[derive(Default)]
    struct MemoryStatus {
        length: u32,
        load: u32,
        total_physical: u64,
        available_physical: u64,
        total_page: u64,
        available_page: u64,
        total_virtual: u64,
        available_virtual: u64,
        extended_available_virtual: u64,
    }
    #[link(name = "kernel32")]
    extern "system" {
        #[cfg(feature = "tiled-training-probe")]
        fn GlobalMemoryStatusEx(status: *mut MemoryStatus) -> i32;
        fn CreateJobObjectW(attributes: *const c_void, name: *const u16) -> Handle;
        fn GetCurrentProcess() -> Handle;
        fn AssignProcessToJobObject(job: Handle, process: Handle) -> i32;
        fn SetInformationJobObject(
            job: Handle,
            info: i32,
            buffer: *const c_void,
            length: u32,
        ) -> i32;
        fn QueryInformationJobObject(
            job: Handle,
            info: i32,
            buffer: *mut c_void,
            length: u32,
            returned: *mut u32,
        ) -> i32;
        fn CloseHandle(handle: Handle) -> i32;
        fn K32GetProcessMemoryInfo(process: Handle, buffer: *mut Counters, length: u32) -> i32;
    }
    pub struct Limit(Handle);
    impl Drop for Limit {
        fn drop(&mut self) {
            // SAFETY: this object exclusively owns a successful job handle.
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
    impl Limit {
        #[cfg(feature = "tiled-training-probe")]
        pub fn host_available() -> Result<usize, String> {
            let mut status = MemoryStatus {
                length: size_of::<MemoryStatus>() as u32,
                ..Default::default()
            };
            // SAFETY: Windows receives an initialized, correctly sized output structure.
            if unsafe { GlobalMemoryStatusEx(&mut status) } == 0 {
                return Err("cannot read available host memory".into());
            }
            usize::try_from(status.available_physical.min(status.available_page))
                .map_err(|_| "available host memory overflows".into())
        }

        #[cfg(feature = "tiled-training-probe")]
        pub fn peak_commit(&self) -> Result<usize, String> {
            let mut stats = ExtendedLimits::default();
            // SAFETY: same documented handle and initialized buffer as installation.
            let ok = unsafe {
                QueryInformationJobObject(
                    self.0,
                    EXTENDED_LIMITS,
                    (&mut stats as *mut ExtendedLimits).cast(),
                    size_of::<ExtendedLimits>() as u32,
                    std::ptr::null_mut(),
                )
            };
            if ok == 0 {
                return Err("could not query peak process commit".into());
            }
            Ok(stats.peak_process)
        }
        pub fn install(bytes: usize) -> Result<Self, String> {
            let os = |stage| format!("memory-limit: {stage}: {}", std::io::Error::last_os_error());
            // SAFETY: use unnamed Win32 object, documented input/output structs,
            // initialized correctly sized storage, and current-process pseudo-handle.
            unsafe {
                let proc = GetCurrentProcess();
                let mut current = Counters {
                    size: size_of::<Counters>() as u32,
                    ..Default::default()
                };
                let n = current.size;
                if K32GetProcessMemoryInfo(proc, &mut current, n) == 0 {
                    return Err(os("cannot inspect process commit"));
                }
                if bytes < 4 * 1024 * 1024 || bytes <= current.private_usage {
                    return Err(
                        "memory-limit: requested ceiling below native startup footprint".into(),
                    );
                }
                let h = CreateJobObjectW(null(), null());
                if h.is_null() {
                    return Err(os("cannot create job"));
                }
                let limit = Self(h);
                let settings = ExtendedLimits {
                    basic: BasicLimits {
                        flags: LIMIT_PROCESS_MEMORY,
                        ..Default::default()
                    },
                    process_limit: bytes,
                    ..Default::default()
                };
                if SetInformationJobObject(
                    limit.0,
                    EXTENDED_LIMITS,
                    (&settings as *const ExtendedLimits).cast(),
                    size_of::<ExtendedLimits>() as u32,
                ) == 0
                {
                    return Err(os("cannot set process commit ceiling"));
                }
                if AssignProcessToJobObject(limit.0, proc) == 0 {
                    return Err(os("cannot attach process to job"));
                }
                let mut readback = ExtendedLimits::default();
                if QueryInformationJobObject(
                    limit.0,
                    EXTENDED_LIMITS,
                    (&mut readback as *mut ExtendedLimits).cast(),
                    size_of::<ExtendedLimits>() as u32,
                    std::ptr::null_mut(),
                ) == 0
                {
                    return Err(os("cannot verify process commit ceiling"));
                }
                if readback.basic.flags & LIMIT_PROCESS_MEMORY == 0
                    || readback.process_limit != bytes
                {
                    return Err("memory-limit: read-back mismatch".into());
                }
                Ok(limit)
            }
        }
    }
}
#[cfg(all(windows, target_pointer_width = "64"))]
pub use win::Limit;
#[cfg(not(all(windows, target_pointer_width = "64")))]
pub struct Limit;
#[cfg(not(all(windows, target_pointer_width = "64")))]
impl Limit {
    #[cfg(feature = "tiled-training-probe")]
    pub fn host_available() -> Result<usize, String> {
        Err("no verified Windows host memory reading".into())
    }
    #[cfg(feature = "tiled-training-probe")]
    pub fn peak_commit(&self) -> Result<usize, String> {
        Err("no Windows peak commit counter".into())
    }
    pub fn install(_: usize) -> Result<Self, String> {
        Err("memory-limit: no verified native guard on this platform".into())
    }
}
