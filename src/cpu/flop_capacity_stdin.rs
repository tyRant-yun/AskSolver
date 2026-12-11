//! Guarded, read-only capacity census from an exact bounded stdin frame.
#[path = "postflop_args.rs"]
mod postflop_args;
use riverline_river_cpu::{
    cards::card,
    flop_factored_train::{diagnose_compact_capacity, diagnose_factored_capacity},
    ir::three_street::FlopTree,
};
use std::io::{Read, Write};

const MAX_FRAME: usize = 256 * 1024;

fn fields(input: impl Read) -> Result<Vec<String>, String> {
    let mut bytes = Vec::new();
    input
        .take((MAX_FRAME + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|_| "capacity stdin read failed")?;
    if bytes.len() > MAX_FRAME
        || !bytes.ends_with(b"\n")
        || !bytes
            .iter()
            .all(|c| *c == b'\n' || (b'!'..=b'~').contains(c))
    {
        return Err("invalid capacity frame size or encoding".into());
    }
    let frame = std::str::from_utf8(&bytes).map_err(|_| "invalid capacity frame")?;
    let mut lines = frame.lines();
    if lines.next() != Some("riverline-flop-capacity/1") {
        return Err("invalid capacity frame header".into());
    }
    let fields: Vec<_> = lines.map(str::to_owned).collect();
    if fields.len() != 9
        || fields.iter().enumerate().any(|(i, s)| {
            s.is_empty() || s.len() > if [4, 5].contains(&i) { 96 * 1024 } else { 4096 }
        })
    {
        return Err("invalid capacity field count or length".into());
    }
    Ok(fields)
}

pub(crate) fn run(input: impl Read, out: &mut impl Write) -> Result<(), String> {
    census(input, out, false)
}

pub(crate) fn compact(input: impl Read, out: &mut impl Write) -> Result<(), String> {
    census(input, out, true)
}

fn census(input: impl Read, out: &mut impl Write, compact: bool) -> Result<(), String> {
    let fields = fields(input)?;
    let [board, pot, stack, minimum, oop, ip, flop, turn, river] = fields.as_slice() else {
        return Err("invalid capacity frame fields".into());
    };
    let card_ids: [u8; 3] = board
        .split(',')
        .map(card)
        .collect::<Result<Vec<_>, _>>()?
        .try_into()
        .map_err(|_| "expected three board cards")?;
    let amount = |s: &str| {
        s.parse::<u32>()
            .ok()
            .filter(|v| *v <= 1_000_000)
            .ok_or_else(|| "invalid capacity amount".to_owned())
    };
    let [pot, stack, min] = [amount(pot)?, amount(stack)?, amount(minimum)?];
    let ranges = [postflop_args::range(oop)?, postflop_args::range(ip)?];
    if ranges.iter().any(|r| r.len() > 1326) {
        return Err("capacity range exceeds physical combo count".into());
    }
    let rules = |s| postflop_args::street(s, pot, stack, min);
    let tree = FlopTree::build(
        card_ids,
        &rules(flop)?,
        &rules(turn)?,
        &rules(river)?,
        if compact { 100_000_000 } else { 250_000 },
    )?;
    let tiles = compact
        .then(|| diagnose_compact_capacity(&tree, [&ranges[0], &ranges[1]]))
        .transpose()?;
    let materialized;
    let d = if let Some(c) = &tiles {
        &c.totals
    } else {
        materialized = diagnose_factored_capacity(&tree, [&ranges[0], &ranges[1]])?;
        &materialized
    };
    write!(out, "flop-capacity/1\toop={}\tip={}\tnodes={}\tforced={}\thand_slots={}\tdense_actions={}\tlive_actions={}",
        ranges[0].len(),ranges[1].len(),d.public_nodes,d.forced_decisions,d.all_node_hand_slots,
        d.dense_action_slots,d.live_action_slots).map_err(|e|e.to_string())?;
    if let Some(t) = tiles {
        write!(out, "\tflop_live_actions={}\tpeak_turn_local_live_actions={}\tpeak_turn_subtree_live_actions={}\tpeak_river_tile_live_actions={}",
            t.flop_live_actions, t.peak_turn_local_live_actions, t.peak_turn_subtree_live_actions,
            t.peak_river_tile_live_actions).map_err(|e|e.to_string())?;
    }
    writeln!(out).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    const VALID: &str = "riverline-flop-capacity/1\n2c,3d,7h\n200\n70\n10\nAcAd:1\nKcKd:1\n0/10000/-/-/-\n0/10000/-/-/-\n0/10000/-/-/-\n";
    #[test]
    fn validates_framing_and_rejects_duplicate_hands_without_output() {
        let mut out = Vec::new();
        run(VALID.as_bytes(), &mut out).unwrap();
        assert!(std::str::from_utf8(&out)
            .unwrap()
            .starts_with("flop-capacity/1\toop=1\tip=1\tnodes=19165\t"));
        for bad in [
            VALID.to_owned() + "\n",
            VALID.trim_end().to_owned(),
            VALID.replace("AcAd:1", "AcAd:1,AdAc:1"),
            VALID.replace("KcKd:1", "2cKd:1"),
            "x".repeat(MAX_FRAME + 1),
        ] {
            out.clear();
            assert!(run(bad.as_bytes(), &mut out).is_err());
            assert!(out.is_empty());
        }
    }
}
