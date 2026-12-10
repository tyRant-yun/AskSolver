//! Bounded, factored frozen flop evaluation. No trainer/admission changes.
use crate::{
    cards::{mask, Card, Combo},
    flop_policy::{Arena, FlopSite, Node},
    frozen_river::{FrozenNode, SeatRows},
    ir::{three_street::FlopTree, Action},
    terminal_mass::RiverTerminalPlan,
    turn_policy::Values,
};
use std::collections::{BTreeSet, HashMap};

pub(crate) type Strategy<'a> = dyn Fn(FlopSite, usize, Combo, &[Action]) -> Vec<f64> + 'a;

pub(crate) type DecisionObserver<'a> =
    dyn FnMut(usize, f64, u64, usize, &SeatRows, &[Vec<f64>]) + 'a;

pub(crate) type FlopPlanCache = HashMap<[Card; 2], [RiverTerminalPlan; 2]>;

pub fn evaluate_frozen_flop(
    model: &FlopTree,
    hands: [&[Combo]; 2],
    reach: [&[f64]; 2],
    strategy: &Strategy<'_>,
) -> Result<Vec<FrozenNode>, String> {
    Ok(evaluate_pass(model, hands, reach, strategy, None, true)?.1)
}

/// Bounded audit of the same fixed profile. The max is taken per hero hand
/// only after obtaining each action's value over all compatible opponents.
pub fn audit_frozen_flop(
    model: &FlopTree,
    hands: [&[Combo]; 2],
    reach: [&[f64]; 2],
    strategy: &Strategy<'_>,
) -> Result<Values, String> {
    let ev_rows = evaluate_pass(model, hands, reach, strategy, None, false)?.0;
    let mass: f64 = hands[0]
        .iter()
        .zip(reach[0])
        .flat_map(|(&h, &w)| {
            hands[1]
                .iter()
                .zip(reach[1])
                .filter(move |(v, _)| mask(h) & mask(**v) == 0)
                .map(move |(_, &v)| w * v)
        })
        .sum();
    if !mass.is_finite() || mass <= 0. {
        return Err("no compatible weighted flop deals".into());
    }

    let marginal =
        |p: usize, row: &[f64]| row.iter().zip(reach[p]).map(|(&v, &w)| v * w / mass).sum();
    let ev = [marginal(0, &ev_rows[0]), marginal(1, &ev_rows[1])];
    let mut best_response = [0.; 2];
    for p in 0..2 {
        let rows = evaluate_pass(model, hands, reach, strategy, Some(p), false)?.0;
        best_response[p] = marginal(p, &rows[p]);
    }
    Ok(Values {
        ev,
        best_response,
        half_nashconv: (best_response[0] + best_response[1]) / 2.,
    })
}

fn evaluate_pass(
    model: &FlopTree,
    hands: [&[Combo]; 2],
    reach: [&[f64]; 2],
    strategy: &Strategy<'_>,
    best: Option<usize>,
    trace: bool,
) -> Result<(SeatRows, Vec<FrozenNode>), String> {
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
    if arena.flop(model, 0)? != 0 || arena.0.len() != model.expanded_nodes {
        return Err("inconsistent flop node count".into());
    }
    walk_prepared(
        &arena,
        hands,
        reach,
        strategy,
        best,
        trace,
        &mut FlopPlanCache::new(),
        None,
    )
}

pub(crate) fn walk_prepared(
    arena: &Arena,
    hands: [&[Combo]; 2],
    reach: [&[f64]; 2],
    strategy: &Strategy<'_>,
    best: Option<usize>,
    trace: bool,
    plans: &mut FlopPlanCache,
    observer: Option<&mut DecisionObserver<'_>>,
) -> Result<(SeatRows, Vec<FrozenNode>), String> {
    struct Pass<'a, 'b, 'c> {
        nodes: &'a [Node],
        hands: [&'a [Combo]; 2],
        strategy: &'a Strategy<'a>,
        plans: &'a mut FlopPlanCache,
        observer: Option<&'b mut DecisionObserver<'c>>,
        trace: Vec<FrozenNode>,
        best: Option<usize>,
    }
    impl Pass<'_, '_, '_> {
        fn visit(
            &mut self,
            i: usize,
            reach: [&[f64]; 2],
            banned: u64,
            chance: f64,
        ) -> Result<SeatRows, String> {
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
                    let observe = self.observer.is_some() && children.len() > 1;
                    let collect = observe || !self.trace.is_empty();
                    let mut action_values =
                        Vec::with_capacity(if collect { children.len() } else { 0 });
                    for (a, &child) in children.iter().enumerate() {
                        let w: Vec<_> =
                            reach[p].iter().zip(&rows).map(|(&w, r)| w * r[a]).collect();
                        let mut next = reach;
                        next[p] = &w;
                        let mut cv = self.visit(child, next, banned, chance)?;
                        for (j, &x) in cv[p].iter().enumerate() {
                            if self.best == Some(p) {
                                value[p][j] = if a == 0 { x } else { value[p][j].max(x) };
                            } else {
                                value[p][j] += rows[j][a] * x;
                            }
                        }
                        for (dst, &x) in value[1 - p].iter_mut().zip(&cv[1 - p]) {
                            *dst += x;
                        }
                        if collect {
                            action_values.push(std::mem::take(&mut cv[p]));
                        }
                    }
                    if observe {
                        self.observer.as_deref_mut().unwrap()(
                            i,
                            chance,
                            banned,
                            p,
                            &value,
                            &action_values,
                        );
                    }
                    if !self.trace.is_empty() {
                        self.trace[i].actions = action_values;
                    }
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
                        let next =
                            self.visit(child, [&w[0], &w[1]], banned | card, chance / denominator)?;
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
            if !self.trace.is_empty() {
                self.trace[i].counterfactual = v.clone();
            }
            Ok(v)
        }
    }
    let mut pass = Pass {
        nodes: &arena.0,
        hands,
        strategy,
        plans,
        observer,
        trace: if trace {
            (0..arena.0.len()).map(|_| FrozenNode::default()).collect()
        } else {
            vec![]
        },
        best,
    };
    let values = pass.visit(0, reach, 0, 1.)?;
    Ok((values, pass.trace))
}
