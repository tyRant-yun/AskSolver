#![cfg(all(windows, target_pointer_width = "64"))]
#[path = "../native_memory.rs"]
mod native_memory;
use std::process::Command;

#[test]
fn windows_guard_limit_child() {
    if std::env::var_os("RIVERLINE_LOCAL_JOB_COMMIT_PROBE").is_none() {
        return;
    }
    let _guard = native_memory::Limit::install(32 * 1024 * 1024).unwrap();
    let mut small = Vec::<u8>::new();
    assert!(small.try_reserve_exact(2 * 1024 * 1024).is_ok());
    let mut too_large = Vec::<u8>::new();
    assert!(
        too_large.try_reserve_exact(96 * 1024 * 1024).is_err(),
        "Windows committed above hard ceiling"
    );
}
#[test]
fn windows_job_rejects_large_commit_inside_child() {
    let child = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "windows_guard_limit_child", "--nocapture"])
        .env("RIVERLINE_LOCAL_JOB_COMMIT_PROBE", "1")
        .output()
        .unwrap();
    assert!(
        child.status.success(),
        "stdout={}, stderr={}",
        String::from_utf8_lossy(&child.stdout),
        String::from_utf8_lossy(&child.stderr)
    );
    assert!(String::from_utf8_lossy(&child.stdout).contains("1 passed"));
}

#[test]
fn real_native_guarded_turn_and_too_low_cap() {
    if option_env!("RIVERLINE_INDEPENDENT_SOURCE_COMMIT").is_none() {
        return;
    }
    let exe = env!("CARGO_BIN_EXE_riverline-independent");
    let args = [
        "turn",
        "2c,3d,7h,9s",
        "200",
        "300",
        "10",
        "AcAd:1,QcQd:0.5",
        "KcKd:1,AcKs:0.25",
        "0/5000/-/-/-",
        "0/5000/-/-/-",
        "1000",
        "0.2",
    ];
    let success = Command::new(exe)
        .args(["--memory-limit", "67108864"])
        .args(args)
        .output()
        .unwrap();
    assert!(
        success.status.success(),
        "{}",
        String::from_utf8_lossy(&success.stderr)
    );
    assert!(String::from_utf8_lossy(&success.stderr).starts_with("memory-limit\t67108864\n"));
    assert!(success.stdout.starts_with(b"turn-policy\t2\t200\n"));
    let tiny = Command::new(exe)
        .args(["--memory-limit", "1048576"])
        .args(args)
        .output()
        .unwrap();
    assert!(!tiny.status.success());
    assert!(tiny.stdout.is_empty());
    assert!(String::from_utf8_lossy(&tiny.stderr).contains("startup footprint"));
}
