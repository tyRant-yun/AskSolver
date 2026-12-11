// Release-candidate transport only: do not weaken format, quality or admission.
use std::io::{Read, Write};

const LIMIT: u64 = 65_536;

pub(crate) fn run(
    mut input: impl Read,
    out: &mut impl Write,
    log: &mut impl Write,
) -> Result<(), String> {
    let mut bytes = Vec::new();
    input
        .by_ref()
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > LIMIT
        || !bytes.ends_with(b"\n")
        || bytes
            .iter()
            .any(|&b| b != b'\n' && !(b'!'..=b'~').contains(&b))
    {
        return Err("invalid native job frame encoding".into());
    }
    let text = std::str::from_utf8(&bytes).map_err(|e| e.to_string())?;
    let mut parts = text.strip_suffix('\n').unwrap().split('\n');
    if parts.next() != Some("riverline-guarded-job/1") {
        return Err("invalid native job frame identity".into());
    }
    let mode = parts.next().ok_or("missing native job frame mode")?;
    let args = parts.map(str::to_owned).collect::<Vec<_>>();
    if args.iter().any(String::is_empty) {
        return Err("empty native job argument".into());
    }
    match mode {
        "river-cpu-review" => super::river_cpu_review::run_with_mode(&args, out, log, true),
        "turn-alternating-review" | "turn" => {
            super::turn_export::run_guarded_arguments(&args, out, log, mode != "turn", true)
        }
        "flop" | "flop-factored" => {
            super::flop_export::run_guarded_arguments(&args, out, log, mode != "flop")
        }
        _ => Err("unknown native job frame mode".into()),
    }
}
