// Non-exporting validation binary. Guard stays outside the unsafe-free library.
mod native_memory;
use std::io::Read;

fn main() {
    let mut args = std::env::args().skip(1).collect::<Vec<_>>();
    let hybrid = args.first().is_some_and(|a| a == "hybrid");
    if hybrid {
        args.remove(0);
    }
    assert!(
        args.len() <= 2,
        "usage: PROBE [1-or-2-halves] [max-memory-bytes] < frame"
    );
    let halves = args.first().map_or(1, |v| v.parse::<usize>().unwrap());
    let available =
        native_memory::Limit::host_available().expect("unavailable host memory reading");
    let reserve = (available / 4).max(512 * 1024 * 1024);
    let headroom = available.saturating_sub(reserve);
    let user_cap = args
        .get(1)
        .map_or(headroom, |v| v.parse::<usize>().unwrap());
    // Windows rounds a requested Job Object commit limit to page units.
    // Round down conservatively so readback recognizes the exact limit.
    let unit = 64 * 1024;
    let cap = headroom.min(user_cap) / unit * unit;
    let limit = native_memory::Limit::install(cap).expect("could not lock probe memory ceiling");
    println!("available_bytes={available} reserve_bytes={reserve} probe_memory_limit_bytes={cap}");
    let mut frame = String::new();
    const MAX_INPUT: u64 = 256 * 1024;
    std::io::stdin()
        .lock()
        .take(MAX_INPUT + 1)
        .read_to_string(&mut frame)
        .unwrap();
    assert!(
        frame.len() as u64 <= MAX_INPUT && frame.ends_with('\n'),
        "invalid frame size or delimiter"
    );
    use riverline_river_cpu::flop_factored_train::tile_probe;
    if hybrid {
        tile_probe::real_wide_hybrid(&frame, halves, cap);
    } else {
        tile_probe::real_wide_flop_first_round(&frame, halves);
    }
    println!(
        "peak_process_commit_bytes={}",
        limit.peak_commit().expect("no peak")
    );
}
