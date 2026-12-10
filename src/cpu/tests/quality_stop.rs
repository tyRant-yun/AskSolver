use std::process::Command;

#[test]
fn target_bounded_export_stops_early_and_refuses_stale_results() {
    let run = |limit: &str, target: &str| {
        Command::new(env!("CARGO_BIN_EXE_river-export"))
            .args(["half-pot", limit, target])
            .output()
            .unwrap()
    };
    let good = run("100000", "0.5");
    assert!(good.status.success());
    let payload = std::str::from_utf8(&good.stdout).unwrap();
    let iteration: usize = payload
        .lines()
        .next()
        .unwrap()
        .split('\t')
        .nth(3)
        .unwrap()
        .parse()
        .unwrap();
    assert!((1..100000).contains(&iteration));
    let quality: f64 = payload
        .lines()
        .last()
        .unwrap()
        .split('\t')
        .last()
        .unwrap()
        .parse()
        .unwrap();
    assert!(quality <= 0.5);
    for failure in [run("1", "0.5"), run("100000", "NaN")] {
        assert!(!failure.status.success());
        assert!(failure.stdout.is_empty());
    }
}
