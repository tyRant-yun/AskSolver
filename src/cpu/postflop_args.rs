use riverline_river_cpu::{
    cards::{combo, Combo},
    ir::Rules,
};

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

pub fn range(value: &str) -> Result<Vec<Hand>, String> {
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

pub fn street(value: &str, pot: u32, stack: u32, minimum: u32) -> Result<Rules, String> {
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
