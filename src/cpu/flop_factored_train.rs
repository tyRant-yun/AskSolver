//! Independent factored trainer for bounded engineering validation, not the release default.
use crate::{
    cards::{mask, Combo},
    flop_policy::{Arena, FlopSite, Node},
    frozen_flop::{audit_frozen_flop, walk_prepared, FlopPlanCache},
    frozen_river::FrozenNode,
    ir::three_street::FlopTree,
    turn_policy::{checked_hands, Values},
};
use std::collections::BTreeMap;
type Hand = (Combo, f64);

pub(crate) struct Factored<'a> {
    pub(crate) nodes: &'a [Node],
    pub(crate) rows: [&'a [Hand]; 2],
    pub(crate) mix: &'a [Vec<f64>],
    pub(crate) values: Option<&'a [FrozenNode]>,
    pub(crate) active: Option<usize>,
    pub(crate) iteration: f64,
    pub(crate) delta: &'a mut [Vec<f64>],
    pub(crate) avg: &'a mut [Vec<f64>],
    pub(crate) accumulate: bool,
}
impl Factored<'_> {
    pub(crate) fn visit(&mut self, i: usize, chance: f64, blocked: u64, own: [&[f64]; 2]) {
        match &self.nodes[i] {
            Node::Decision { seat, children, .. } => {
                let p = *seat;
                let n = children.len();
                if n == 1 {
                    self.visit(children[0], chance, blocked, own);
                    return;
                }
                let set = self.rows[p];
                if self.active.is_none_or(|q| p == q) {
                    for (j, &(h, weight)) in set.iter().enumerate() {
                        let hm = mask(h);
                        if hm & blocked != 0 {
                            continue;
                        }
                        let base_compatible: f64 = self.rows[1 - p]
                            .iter()
                            .filter(|(v, _)| mask(*v) & (hm | blocked) == 0)
                            .map(|x| x.1)
                            .sum();
                        for a in 0..n {
                            let offset = j * n + a;
                            if let Some(values) = self.values {
                                let cv = &values[i];
                                self.delta[i][offset] =
                                    weight * chance * (cv.actions[a][j] - cv.counterfactual[p][j]);
                            }
                            let increment = self.iteration
                                * weight
                                * chance
                                * own[p][j]
                                * base_compatible
                                * self.mix[i][offset];
                            if self.accumulate {
                                self.avg[i][offset] += increment;
                            } else {
                                self.avg[i][offset] = increment;
                            }
                        }
                    }
                }
                for (a, &child) in children.iter().enumerate() {
                    let local: Vec<_> = own[p]
                        .iter()
                        .enumerate()
                        .map(|(j, &r)| r * self.mix[i][j * n + a])
                        .collect();
                    let mut next = own;
                    next[p] = &local;
                    self.visit(child, chance, blocked, next);
                }
            }
            Node::Chance {
                denominator,
                children,
            } => {
                for &(c, child) in children {
                    self.visit(child, chance / denominator, blocked | (1u64 << c), own);
                }
            }
            _ => {}
        }
    }
}

pub struct FactoredFlopTrainer<'a> {
    model: &'a FlopTree,
    arena: Arena,
    rows: [Vec<Hand>; 2],
    hands: [Vec<Combo>; 2],
    weights: [Vec<f64>; 2],
    sites: BTreeMap<FlopSite, usize>,
    combo_indices: [BTreeMap<Combo, usize>; 2],
    regret: Vec<Vec<f64>>,
    average: Vec<Vec<f64>>,
    rounds: usize,
    poisoned: bool,
    plans: FlopPlanCache,
}

impl<'a> FactoredFlopTrainer<'a> {
    pub fn new(model: &'a FlopTree, ranges: [&[Hand]; 2]) -> Result<Self, String> {
        Self::new_bounded(model, ranges, 8)
    }
    /// Intermediate research admission only, never used by the ordinary native mode.
    pub fn new_medium_review(model: &'a FlopTree, ranges: [&[Hand]; 2]) -> Result<Self, String> {
        Self::new_bounded(model, ranges, 12)
    }
    fn new_bounded(
        model: &'a FlopTree,
        ranges: [&[Hand]; 2],
        max_width: usize,
    ) -> Result<Self, String> {
        let board = model.board().iter().fold(0u64, |a, &c| a | (1u64 << c));
        let rows = [
            checked_hands(ranges[0], board)?,
            checked_hands(ranges[1], board)?,
        ];
        let width = rows[0].len().saturating_add(rows[1].len());
        // New experimental work cap in per-hand public node visits, NOT a relaxation
        // of the normal pair-node CLI cap. No simultaneous release switch.
        if rows.iter().any(|r| r.is_empty() || r.len() > max_width)
            || model.expanded_nodes.saturating_mul(width) > 1_000_000
            || (max_width > 8
                && model
                    .expanded_nodes
                    .saturating_mul(rows[0].len())
                    .saturating_mul(rows[1].len())
                    > 4_000_000)
        {
            return Err("bounded factored training shape exceeded".into());
        }
        if !rows[0]
            .iter()
            .any(|a| rows[1].iter().any(|b| mask(a.0) & mask(b.0) == 0))
        {
            return Err("no compatible positive flop deal".into());
        }
        let mut arena = Arena(Vec::with_capacity(model.expanded_nodes));
        if arena.flop(model, 0)? != 0 || arena.0.len() != model.expanded_nodes {
            return Err("factored training topology mismatch".into());
        }
        let hands = rows.each_ref().map(|r| r.iter().map(|x| x.0).collect());
        let weights = rows.each_ref().map(|r| r.iter().map(|x| x.1).collect());
        let combo_indices = rows
            .each_ref()
            .map(|r| r.iter().enumerate().map(|(i, x)| (x.0, i)).collect());
        let mut sites = BTreeMap::new();
        let regret: Vec<_> = arena
            .0
            .iter()
            .enumerate()
            .map(|(i, n)| {
                if let Node::Decision {
                    site,
                    seat,
                    actions,
                    ..
                } = n
                {
                    sites.insert(*site, i);
                    if actions.len() > 1 {
                        return vec![0.; rows[*seat].len() * actions.len()];
                    }
                }
                vec![]
            })
            .collect();
        let average = regret.clone();
        Ok(Self {
            model,
            arena,
            rows,
            hands,
            weights,
            sites,
            combo_indices,
            regret,
            average,
            rounds: 0,
            poisoned: false,
            plans: FlopPlanCache::new(),
        })
    }
    fn mix(&self, bank: &[Vec<f64>]) -> Vec<Vec<f64>> {
        bank.iter()
            .zip(&self.arena.0)
            .map(|(row, n)| {
                if let Node::Decision { actions, .. } = n {
                    let k = actions.len();
                    return row
                        .chunks(k)
                        .flat_map(|x| {
                            let s = x.iter().sum::<f64>();
                            x.iter()
                                .map(move |&v| if s > 0. { v / s } else { 1. / k as f64 })
                        })
                        .collect();
                }
                vec![]
            })
            .collect()
    }
    fn row(&self, bank: &[Vec<f64>], site: FlopSite, p: usize, h: Combo, n: usize) -> Vec<f64> {
        if n == 1 {
            return vec![1.];
        }
        let base = self.combo_indices[p][&h] * n;
        bank[self.sites[&site]][base..base + n].to_vec()
    }
    pub fn rounds(&self) -> usize {
        self.rounds
    }
    fn ensure_valid(&self) -> Result<(), String> {
        if self.poisoned {
            Err("factored training interrupted; discard partial state".into())
        } else {
            Ok(())
        }
    }

    pub fn advance(&mut self, rounds: usize, alternating: bool) -> Result<(), String> {
        self.ensure_valid()?;
        if rounds == 0 || rounds > 20 || self.rounds.saturating_add(rounds) > 400 {
            return Err("bounded factored training rounds exceeded".into());
        }
        let seats = if alternating {
            &[Some(0), Some(1)][..]
        } else {
            &[None][..]
        };
        let initial = self.hands.each_ref().map(|h| vec![1.; h.len()]);
        // The pass reads only the frozen mix and visits each decision exactly once.
        // If the walk fails after any mutation, this instance must never be reused.
        self.poisoned = true;
        for _ in 0..rounds {
            let iteration = self.rounds + 1;
            for &active in seats {
                let mix = self.mix(&self.regret);
                let sites = &self.sites;
                let indices = &self.combo_indices;
                let rows = &self.rows;
                let regret = &mut self.regret;
                let mut collect_delta =
                    |i: usize,
                     chance: f64,
                     blocked: u64,
                     p: usize,
                     values: &crate::frozen_river::SeatRows,
                     actions: &[Vec<f64>]| {
                        if !active.is_none_or(|q| p == q) {
                            return;
                        }
                        let n = actions.len();
                        for (j, &(h, w)) in rows[p].iter().enumerate() {
                            if mask(h) & blocked != 0 {
                                continue;
                            }
                            for (a, action) in actions.iter().enumerate() {
                                let offset = j * n + a;
                                let delta = w * chance * (action[j] - values[p][j]);
                                regret[i][offset] = (regret[i][offset] + delta).max(0.);
                            }
                        }
                    };
                walk_prepared(
                    &self.arena,
                    [&self.hands[0], &self.hands[1]],
                    [&self.weights[0], &self.weights[1]],
                    &|site, p, h, a| {
                        let n = a.len();
                        if n == 1 {
                            return vec![1.];
                        }
                        let offset = indices[p][&h] * n;
                        mix[sites[&site]][offset..offset + n].to_vec()
                    },
                    None,
                    false,
                    &mut self.plans,
                    Some(&mut collect_delta),
                )?;

                Factored {
                    nodes: &self.arena.0,
                    rows: [&self.rows[0], &self.rows[1]],
                    mix: &mix,
                    values: None,
                    active,
                    iteration: iteration as f64,
                    delta: &mut [], // value updates were streamed during the walk
                    avg: &mut self.average,
                    accumulate: true,
                }
                .visit(0, 1., 0, [&initial[0], &initial[1]]);
            }
            self.rounds = iteration;
        }
        self.poisoned = false;
        Ok(())
    }
    pub fn audit(&self) -> Result<Values, String> {
        self.ensure_valid()?;
        let mix = self.mix(&self.average);
        audit_frozen_flop(
            self.model,
            [&self.hands[0], &self.hands[1]],
            [&self.weights[0], &self.weights[1]],
            &|site, p, h, a| self.row(&mix, site, p, h, a.len()),
        )
    }
    /// Independent pair evaluator for a frozen strategy; not used during training.
    pub fn pair_audit(&self, budget: usize) -> Result<Values, String> {
        self.ensure_valid()?;
        let mix = self.mix(&self.average);
        crate::flop_policy::evaluate_flop(
            self.model,
            [&self.rows[0], &self.rows[1]],
            &|site, p, h, a| self.row(&mix, site, p, h, a.len()),
            budget,
        )
    }
    /// Write only after two independent implementations accept the target.
    pub fn write_attained(&self, target: f64, out: &mut impl std::io::Write) -> Result<(), String> {
        if self.rounds == 0 || !target.is_finite() || target < 0. {
            return Err("invalid factored snapshot target or untrained strategy".into());
        }
        let fact = self.audit()?;
        let pair = self.pair_audit(4_000_000)?;
        let close = |a: f64, b: f64| a.is_finite() && b.is_finite() && (a - b).abs() < 1e-8;
        if !(0. ..=target).contains(&fact.half_nashconv)
            || !(0. ..=target).contains(&pair.half_nashconv)
            || !close(fact.half_nashconv, pair.half_nashconv)
            || !close(pair.ev[0], -pair.ev[1])
            || !(0..2).all(|p| {
                close(fact.ev[p], pair.ev[p]) && close(fact.best_response[p], pair.best_response[p])
            })
        {
            return Err("factored snapshot failed independent accuracy audit".into());
        }
        crate::flop_train::write_flop_snapshot(
            self.model,
            &self.arena,
            [&self.rows[0], &self.rows[1]],
            &self.average,
            self.rounds,
            pair,
            out,
        )
    }
}

/// Read-only estimate of policy bank shapes; does not admit or train this tree.
#[derive(Debug)]
pub struct FactoredCapacity {
    pub public_nodes: usize,
    pub forced_decisions: usize,
    pub all_node_hand_slots: usize,
    pub dense_action_slots: usize,
    pub live_action_slots: usize,
}

pub fn diagnose_factored_capacity(
    model: &FlopTree,
    ranges: [&[Hand]; 2],
) -> Result<FactoredCapacity, String> {
    if model.expanded_nodes > 250_000 {
        return Err("capacity diagnostic topology budget exceeded".into());
    }
    let board = model.board().iter().fold(0u64, |a, &c| a | (1u64 << c));
    let rows = [
        checked_hands(ranges[0], board)?,
        checked_hands(ranges[1], board)?,
    ];
    if rows.iter().any(Vec::is_empty) {
        return Err("capacity diagnostic requires nonempty ranges".into());
    }
    let mut arena = Arena(Vec::with_capacity(model.expanded_nodes));
    if arena.flop(model, 0)? != 0 || arena.0.len() != model.expanded_nodes {
        return Err("capacity diagnostic topology mismatch".into());
    }
    let mut out = FactoredCapacity {
        public_nodes: arena.0.len(),
        forced_decisions: 0,
        all_node_hand_slots: arena.0.len() * (rows[0].len() + rows[1].len()),
        dense_action_slots: 0,
        live_action_slots: 0,
    };
    fn walk(
        nodes: &[Node],
        i: usize,
        blocked: u64,
        rows: [&[Hand]; 2],
        cache: &mut std::collections::HashMap<(usize, u64), usize>,
        out: &mut FactoredCapacity,
    ) {
        match &nodes[i] {
            Node::Decision {
                seat,
                actions,
                children,
                ..
            } => {
                let p = *seat;
                if actions.len() == 1 {
                    out.forced_decisions += 1;
                } else {
                    let live = *cache.entry((p, blocked)).or_insert_with(|| {
                        rows[p]
                            .iter()
                            .filter(|(hand, _)| mask(*hand) & blocked == 0)
                            .count()
                    });
                    out.dense_action_slots += rows[p].len() * actions.len();
                    out.live_action_slots += live * actions.len();
                }
                for &child in children {
                    walk(nodes, child, blocked, rows, cache, out);
                }
            }
            Node::Chance { children, .. } => {
                for &(c, child) in children {
                    walk(nodes, child, blocked | (1u64 << c), rows, cache, out);
                }
            }
            _ => {}
        }
    }
    walk(
        &arena.0,
        0,
        0,
        [&rows[0], &rows[1]],
        &mut Default::default(),
        &mut out,
    );
    Ok(out)
}
