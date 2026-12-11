#[path = "postflop_args.rs"]
mod postflop_args;
use postflop_args::{range, street};
use riverline_river_cpu::{
    cards::card, flop_factored_train::FactoredFlopTrainer, ir::two_street::TurnTree,
};
use std::io::{Read, Write};

pub(crate) fn run(
    mut input: impl std::io::BufRead,
    out: &mut impl Write,
    log: &mut impl Write,
    cap: usize,
) -> Result<(), String> {
    let mut frame = Vec::new();
    input
        .by_ref()
        .take(65_537)
        .read_to_end(&mut frame)
        .map_err(|e| e.to_string())?;
    if frame.len() > 65_536
        || !frame.ends_with(b"\n")
        || frame
            .iter()
            .any(|&b| b != b'\n' && !(b'!'..=b'~').contains(&b))
    {
        return Err("invalid turn trial input frame".into());
    }
    let text = std::str::from_utf8(&frame).map_err(|e| e.to_string())?;
    let fields = text
        .strip_suffix('\n')
        .unwrap()
        .split('\n')
        .collect::<Vec<_>>();
    let [schema, board, pot, stack, minimum, oop, ip, t, r, rounds, goal] = fields.as_slice()
    else {
        return Err("invalid turn trial field count".into());
    };
    let fused = *schema == "riverline-turn-trial-dcfr-fused/1";
    let focused = fused || *schema == "riverline-turn-trial-dcfr-focus/1";
    let discounted = focused || *schema == "riverline-turn-trial-dcfr/1";
    if (!discounted && *schema != "riverline-turn-trial/1")
        || oop.len() > 16_384
        || ip.len() > 16_384
    {
        return Err("invalid turn trial frame identity or range length".into());
    }
    let chip = |s: &str| {
        s.parse::<u32>()
            .ok()
            .filter(|x| (1..=1_000_000).contains(x))
            .ok_or("invalid chips")
    };
    let [pot, stack, minimum] = [chip(pot)?, chip(stack)?, chip(minimum)?];
    let model = TurnTree::build(
        board
            .split(',')
            .map(card)
            .collect::<Result<Vec<_>, _>>()?
            .try_into()
            .map_err(|_| "expected four public cards")?,
        &street(t, pot, stack, minimum)?,
        &street(r, pot, stack, minimum)?,
        40_000,
    )?;
    let a = range(oop)?;
    let b = range(ip)?;
    let count = rounds.parse::<usize>().map_err(|_| "invalid rounds")?;
    let goal = goal.parse::<f64>().map_err(|_| "invalid target")?;
    if !(1..=400).contains(&count) || !goal.is_finite() || goal < 0. {
        return Err("invalid turn trial stopping limits".into());
    }
    let mut solver = FactoredFlopTrainer::new_turn_trial(&model, [&a, &b], cap)?;
    writeln!(
        log,
        "turn-trial/1\tnodes={}\toop={}\tip={}",
        model.expanded_nodes,
        a.len(),
        b.len()
    )
    .map_err(|e| e.to_string())?;
    writeln!(
        log,
        "training-bank-cell-bytes\t{}",
        riverline_river_cpu::flop_factored_train::FACTORED_TRAINING_CELL_BYTES
    )
    .map_err(|e| e.to_string())?;
    let mut total = std::time::Duration::ZERO;
    let mut ver = std::time::Duration::ZERO;
    if fused {
        writeln!(
            log,
            "training=fused; cfv_regret_us includes local normalization and average"
        )
        .map_err(|e| e.to_string())?;
    }
    let mut audit_passes = 0;
    while solver.rounds() < count {
        let start = std::time::Instant::now();
        let step = (count - solver.rounds()).min(20);
        let p = if fused {
            solver.advance_turn_dcfr_fused_trial(step)?
        } else if focused {
            solver.advance_turn_dcfr_focus_trial(step)?
        } else if discounted {
            solver.advance_turn_dcfr_trial(step)?
        } else {
            solver.advance_turn_trial(step)?
        };
        total += start.elapsed();
        let start = std::time::Instant::now();
        let audit = solver.audit_turn_trial(goal)?;
        audit_passes += 1;
        let q = audit.half_nashconv();
        ver += start.elapsed();
        writeln!(
            log,
            "progress\t{}\t{q}\ttrain_ms={}\taudit_ms={}\tcfv_regret_us={}",
            audit.rounds(),
            total.as_millis(),
            ver.as_millis(),
            p.cfv_and_regret.as_micros()
        )
        .and_then(|_| log.flush())
        .map_err(|e| e.to_string())?;
        if fused {
            let t = &p.terminal;
            writeln!(log, "phase\tround={}\tfold_n={}\tfold_ns={}\tshow_n={}\tshow_ns={}\tdecision_n={}\tdecision_ns={}\tnormalize_ns={}\treach_ns={}\tcombine_ns={}\tupdate_ns={}\tchance_n={}\tchance_ns={}",
                audit.rounds(), t.fold_count, t.fold_ns, t.show_count, t.show_ns,
                t.decision_count, t.decision_ns, t.normalize_ns, t.reach_ns,
                t.combine_ns, t.update_ns, t.chance_count, t.chance_ns)
                .and_then(|_| log.flush())
                .map_err(|e| e.to_string())?;
        }
        if fused {
            p.terminal
                .write_showdown_detail(log, audit.rounds())
                .and_then(|_| log.flush())
                .map_err(|e| e.to_string())?;
        }
        if q <= goal {
            let round = audit.rounds();
            let started = std::time::Instant::now();
            if audit.write_if_attained(out)? {
                let _ = writeln!(
                    log,
                    "finalize\tround={round}\taudit_passes={audit_passes}\texport_us={}",
                    started.elapsed().as_micros()
                )
                .and_then(|_| log.flush());
                return Ok(());
            }
        }
    }
    Err("turn trial accuracy target not reached".into())
}
