//! Native independent engine entry point for isolated client integration.
#[path = "flop_export.rs"]
mod flop_export;
#[path = "turn_export.rs"]
mod turn_export;
use std::io::{self, BufWriter, Write};

fn source_commit() -> Result<&'static str, String> {
    let pin = option_env!("RIVERLINE_INDEPENDENT_SOURCE_COMMIT").unwrap_or("");
    if pin.len() == 40
        && pin
            .bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
    {
        Ok(pin)
    } else {
        Err("independent build is not identified".into())
    }
}
fn run(args: &[String], out: &mut impl Write, log: &mut impl Write) -> Result<(), String> {
    let commit = source_commit()?;
    match args {
        [mode] if mode == "--describe" => {
            writeln!(out, r#"{{"protocol":"riverline-independent-cli/1","sourceCommit":"{commit}","capabilities":["bounded-turn-tsv/2","bounded-flop-tsv/1","factored-flop-review-tsv/1"]}}"#)
                .map_err(|e| e.to_string())?;
        }
        [mode, tail @ ..] if mode == "turn" => turn_export::run(tail, out, log)?,
        [mode, tail @ ..] if mode == "flop" && tail.len() == 11 => {
            // Fixed production-facing boundary for now. No reference/shape switches.
            flop_export::run(tail, out, log)?;
        }
        [mode, tail @ ..] if mode == "flop-factored" && tail.len() == 11 => {
            let opts = std::iter::once("--factored-review".to_string())
                .chain(tail.iter().cloned())
                .collect::<Vec<_>>();
            flop_export::run(&opts, out, log)?;
        }
        _ => {
            return Err(
                "unsupported mode (expected --describe, turn, flop, or flop-factored)".into(),
            )
        }
    }
    out.flush().map_err(|e| e.to_string())
}
fn main() {
    let mut log = io::stderr().lock();
    let mut out = BufWriter::new(io::stdout().lock());
    if let Err(e) = run(
        &std::env::args().skip(1).collect::<Vec<_>>(),
        &mut out,
        &mut log,
    ) {
        let _ = writeln!(log, "error\t{e}");
        std::process::exit(2);
    }
}
