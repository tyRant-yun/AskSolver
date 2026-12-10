//! Bounded independent turn-solving process boundary. No legacy binary or fallback.
use riverline_river_cpu::{
    cards::{card, combo, Combo},
    ir::{two_street::TurnTree, Rules},
    turn_train::TurnTrainer,
};
use std::io::{self, BufWriter, Write};

type Hand = (Combo, f64);

fn list(value: &str) -> Result<Vec<u32>, String> {
    if value == "-" {
        return Ok(vec![]);
    }
    let values: Vec<u32> = value
        .split(',')
        .map(|s| {
            s.parse()
                .map_err(|_| "invalid basis-point size".to_string())
        })
        .collect::<Result<_, _>>()?;
    if values.len() > 8 || values.iter().any(|&s| s == 0 || s > 100_000) {
        return Err("size outside bounded reference limit".into());
    }
    Ok(values)
}

fn range(value: &str) -> Result<Vec<Hand>, String> {
    value
        .split(',')
        .map(|entry| {
            let (hand, weight) = entry.split_once(':').ok_or("expected combo:weight")?;
            let weight: f64 = weight.parse().map_err(|_| "invalid combo weight")?;
            if !weight.is_finite() || weight <= 0. {
                return Err("supply only finite, positive combo weights".into());
            }
            Ok((combo(hand).map_err(|_| "invalid combo")?, weight))
        })
        .collect()
}

fn street(value: &str, pot: u32, stack: u32, minimum: u32) -> Result<Rules, String> {
    let menu: Vec<_> = value.split('/').collect();
    let [cap, b0, b1, r0, r1] = menu.as_slice() else {
        return Err("expected cap/oop-bets/ip-bets/oop-raises/ip-raises".into());
    };
    let raise_cap = cap.parse().map_err(|_| "invalid raise cap")?;
    if raise_cap > 4 {
        return Err("raise cap exceeds bounded reference limit".into());
    }
    Ok(Rules {
        pot,
        stacks: [stack; 2],
        minimum,
        raise_cap,
        bets: [list(b0)?, list(b1)?],
        raises: [list(r0)?, list(r1)?],
    })
}

fn run(args: &[String], out: &mut impl Write, log: &mut impl Write) -> Result<(), String> {
    let [board, pot, stack, minimum, oop, ip, t, r, rounds, goal] = args else {
        return Err(
            "usage: turn-export BOARD POT STACK MIN OOP IP TURN RIVER ROUNDS TARGET_CBB".into(),
        );
    };
    if args.iter().any(|a| a.len() > 4096) {
        return Err("argument exceeds bounded reference limit".into());
    }
    let board: [u8; 4] = board
        .split(',')
        .map(|c| card(c).map_err(|_| "invalid card"))
        .collect::<Result<Vec<_>, _>>()?
        .try_into()
        .map_err(|_| "expected four board cards")?;
    let pot: u32 = pot.parse().map_err(|_| "invalid pot")?;
    let stack: u32 = stack.parse().map_err(|_| "invalid stack")?;
    let minimum: u32 = minimum.parse().map_err(|_| "invalid minimum")?;
    if pot > 1_000_000 || stack > 1_000_000 || minimum > 1_000_000 {
        return Err("amount exceeds bounded reference limit".into());
    }
    let rounds: usize = rounds.parse().map_err(|_| "invalid rounds")?;
    let goal: f64 = goal.parse().map_err(|_| "invalid accuracy target")?;
    if !(1..=20_000).contains(&rounds) || !goal.is_finite() || goal < 0. {
        return Err("rounds or accuracy target outside bounded reference limit".into());
    }
    let a = range(oop)?;
    let b = range(ip)?;
    let t = street(t, pot, stack, minimum)?;
    let r = street(r, pot, stack, minimum)?;
    let tree = TurnTree::build(board, &t, &r, 20_000)?;
    let upper = tree
        .expanded_nodes
        .saturating_mul(a.len())
        .saturating_mul(b.len());
    if upper.saturating_mul(rounds) > 50_000_000 {
        return Err("bounded turn process work budget exceeded".into());
    }
    let mut trainer = TurnTrainer::new(&tree, [&a, &b], 200_000)?;
    loop {
        let score = trainer.audit()?.half_nashconv;
        if !score.is_finite() || score < -1e-9 {
            return Err("invalid independent audit result".into());
        }
        writeln!(log, "progress\t{}\t{score}", trainer.rounds()).map_err(|e| e.to_string())?;
        log.flush().map_err(|e| e.to_string())?;
        if trainer.rounds() > 0 && score <= goal {
            trainer.write_reference(&mut *out)?;
            return out.flush().map_err(|e| e.to_string());
        }
        if trainer.rounds() == rounds {
            return Err("accuracy target not reached".into());
        }
        trainer.train((rounds - trainer.rounds()).min(100));
    }
}

fn main() {
    let mut log = io::stderr().lock();
    let result = run(
        &std::env::args().skip(1).collect::<Vec<_>>(),
        &mut BufWriter::new(io::stdout().lock()),
        &mut log,
    );
    if let Err(error) = result {
        let _ = writeln!(log, "error\t{error}");
        std::process::exit(2);
    }
}
