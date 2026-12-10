//! Bounded, factored frozen flop evaluation. No trainer/admission changes.
use crate::{
    cards::{mask, Card, Combo},
    flop_policy::{Arena, FlopSite, Node},
    frozen_river::{FrozenNode, SeatRows},
    ir::{three_street::FlopTree, Action},
    terminal_mass::RiverTerminalPlan,
};
use std::collections::{BTreeSet, HashMap};

type Strategy<'a> = dyn Fn(FlopSite, usize, Combo, &[Action]) -> Vec<f64> + 'a;

pub fn evaluate_frozen_flop(
    model: &FlopTree,
    hands: [&[Combo]; 2],
    reach: [&[f64]; 2],
    strategy: &Strategy<'_>,
) -> Result<Vec<FrozenNode>, String> {
    let width = hands[0].len().saturating_add(hands[1].len());
    if model.expanded_nodes > 250_000 || model.expanded_nodes.saturating_mul(width) > 1_000_000 {
        return Err("frozen flop evaluation shape/budget exceeded".into());
    }
    let board_mask = mask([model.board()[0], model.board()[1]]) | (1u64 << model.board()[2]);
    for p in 0..2 {
        let mut seen = BTreeSet::new();
        if hands[p].is_empty()
            || reach[p].len() != hands[p].len()
            || reach[p]
                .iter()
                .any(|&w| !w.is_finite() || !(0. ..=1.).contains(&w))
            || hands[p].iter().any(|&[a, b]| {
                a >= 52
                    || b >= 52
                    || a == b
                    || mask([a, b]) & board_mask != 0
                    || !seen.insert([a.min(b), a.max(b)])
            })
        {
            return Err("invalid frozen flop hand or reach".into());
        }
    }
    let mut arena = Arena(Vec::with_capacity(model.expanded_nodes));
    let root = arena.flop(model, 0)?;
    if arena.0.len() != model.expanded_nodes {
        return Err("inconsistent flop node count".into());
    }
    struct Pass<'a> {
        nodes: &'a [Node],
        hands: [&'a [Combo]; 2],
        strategy: &'a Strategy<'a>,
        plans: HashMap<[Card; 2], [RiverTerminalPlan; 2]>,
        trace: Vec<FrozenNode>,
    }
    impl Pass<'_> {
        fn visit(&mut self, i: usize, reach: [&[f64]; 2], banned: u64) -> Result<SeatRows, String> {
            let zero = || reach.map(|r| vec![0.; r.len()]);
            let v = match &self.nodes[i] {
                Node::Decision {
                    site,
                    seat,
                    actions,
                    children,
                } => {
                    let p = *seat;
                    let rows: Vec<_> = self.hands[p]
                        .iter()
                        .map(|&h| (self.strategy)(*site, p, h, actions))
                        .collect();
                    if rows.iter().any(|r| {
                        r.len() != actions.len()
                            || r.iter()
                                .any(|&x| !x.is_finite() || !(0. ..=1.).contains(&x))
                            || (r.iter().sum::<f64>() - 1.).abs() > 1e-12
                    }) {
                        return Err("invalid frozen flop strategy row".into());
                    }
                    let mut value = zero();
                    let mut action_values = Vec::with_capacity(children.len());
                    for (a, &child) in children.iter().enumerate() {
                        let w: Vec<_> =
                            reach[p].iter().zip(&rows).map(|(&w, r)| w * r[a]).collect();
                        let mut next = reach;
                        next[p] = &w;
                        let mut cv = self.visit(child, next, banned)?;
                        for (j, &x) in cv[p].iter().enumerate() {
                            value[p][j] += rows[j][a] * x;
                        }
                        for (dst, &x) in value[1 - p].iter_mut().zip(&cv[1 - p]) {
                            *dst += x;
                        }
                        action_values.push(std::mem::take(&mut cv[p]));
                    }
                    self.trace[i].actions = action_values;
                    value
                }
                Node::Chance {
                    denominator,
                    children,
                } => {
                    let mut value = zero();
                    for &(c, child) in children {
                        let card = 1u64 << c;
                        let w: SeatRows = std::array::from_fn(|p| {
                            self.hands[p]
                                .iter()
                                .zip(reach[p])
                                .map(|(&h, &r)| if mask(h) & card == 0 { r } else { 0. })
                                .collect()
                        });
                        let next = self.visit(child, [&w[0], &w[1]], banned | card)?;
                        for (o, s) in value.iter_mut().zip(&next) {
                            for (dst, &x) in o.iter_mut().zip(s) {
                                *dst += x / denominator;
                            }
                        }
                    }
                    value
                }
                Node::Fold { seat, amount } => std::array::from_fn(|p| {
                    let signed = if *seat == p { -*amount } else { *amount };
                    self.hands[p]
                        .iter()
                        .map(|&h| {
                            if mask(h) & banned != 0 {
                                0.
                            } else {
                                signed
                                    * self.hands[1 - p]
                                        .iter()
                                        .zip(reach[1 - p])
                                        .filter(|(v, _)| mask(h) & mask(**v) == 0)
                                        .map(|(_, &w)| w)
                                        .sum::<f64>()
                            }
                        })
                        .collect()
                }),
                Node::Show { board, amount } => {
                    let mut key = [board[3], board[4]];
                    key.sort_unstable();
                    let plans = match self.plans.entry(key) {
                        std::collections::hash_map::Entry::Occupied(e) => e.into_mut(),
                        std::collections::hash_map::Entry::Vacant(e) => e.insert([
                            RiverTerminalPlan::new(*board, self.hands[0], self.hands[1])?,
                            RiverTerminalPlan::new(*board, self.hands[1], self.hands[0])?,
                        ]),
                    };
                    let values = |p: usize| -> Result<Vec<f64>, String> {
                        Ok(plans[p]
                            .evaluate(reach[1 - p])?
                            .into_iter()
                            .map(|r| amount * r.showdown())
                            .collect())
                    };
                    [values(0)?, values(1)?]
                }
            };
            self.trace[i].counterfactual = v.clone();
            Ok(v)
        }
    }
    let mut pass = Pass {
        nodes: &arena.0,
        hands,
        strategy,
        plans: HashMap::new(),
        trace: (0..arena.0.len()).map(|_| FrozenNode::default()).collect(),
    };
    pass.visit(root, reach, 0)?;
    Ok(pass.trace)
}
