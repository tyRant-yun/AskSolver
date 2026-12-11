//! Bounded, factored frozen flop evaluation. No trainer/admission changes.
use crate::{
    cards::{mask, Card, Combo},
    flop_policy::{Arena, FlopSite, Node},
    frozen_river::{FrozenNode, SeatRows},
    ir::{three_street::FlopTree, Action},
    terminal_mass::{RiverTerminalPlan, ShowdownDetail, SweepPlan, SweepScratch, TerminalScratch},
    turn_policy::Values,
};
use std::collections::{BTreeSet, HashMap};

pub(crate) type Strategy<'a> = dyn Fn(FlopSite, usize, Combo, &[Action]) -> Vec<f64> + 'a;

type IndexedStrategy<'a> = dyn Fn(usize, usize, &mut [f64]) + 'a;
pub(crate) enum PreparedStrategy<'a> {
    ByCombo(&'a Strategy<'a>),
    ByIndex(&'a IndexedStrategy<'a>),
    ByIndexSweptShowdown(&'a IndexedStrategy<'a>),
    Uniform,
    /// Internal alternating DCFR: action-major probabilities, local to a node.
    Training(&'a mut dyn DecisionTraining),
}

pub(crate) trait DecisionTraining {
    fn prepare(&self, node: usize, width: usize, probabilities: &mut [f64]);
    fn finish(&mut self, decision: TrainedDecision<'_>);
}

pub(crate) struct TrainedDecision<'a> {
    pub node: usize,
    pub seat: usize,
    pub chance: f64,
    pub own_reach: &'a [f64],
    pub probabilities: &'a [f64],
    pub value: &'a [f64],
    pub actions: &'a [Vec<f64>],
}

pub(crate) type DecisionObserver<'a> =
    dyn FnMut(usize, f64, u64, usize, &SeatRows, &[Vec<f64>]) + 'a;

#[derive(Default)]
pub struct SampledTerminalProfile {
    pub fold_count: u64,
    pub show_count: u64,
    pub fold_ns: u128,
    pub show_ns: u128,
    pub decision_count: u64,
    pub decision_ns: u128,
    pub normalize_ns: u128,
    pub reach_ns: u128,
    pub combine_ns: u128,
    pub update_ns: u128,
    pub chance_count: u64,
    pub chance_ns: u128,
    pub(crate) showdown: ShowdownDetail,
}

impl SampledTerminalProfile {
    pub fn write_showdown_detail(
        &self,
        log: &mut impl std::io::Write,
        round: usize,
    ) -> std::io::Result<()> {
        let t = &self.showdown;
        writeln!(log, "show-detail\tround={round}\teval_n={}\thero_n={}\trows_n={}\tfallback_n={}\tfallback_rows={}\tscatter_ns={}\tprefix_ns={}\tcombine_ns={}\tfallback_ns={}",
            t.eval_n, t.hero_n, t.rows_n, t.fallback_n, t.fallback_rows,
            t.scatter_ns, t.prefix_ns, t.combine_ns, t.fallback_ns)
    }

    pub fn merge(&mut self, other: Self) {
        self.fold_count += other.fold_count;
        self.show_count += other.show_count;
        self.fold_ns += other.fold_ns;
        self.show_ns += other.show_ns;
        self.decision_count += other.decision_count;
        self.decision_ns += other.decision_ns;
        self.normalize_ns += other.normalize_ns;
        self.reach_ns += other.reach_ns;
        self.combine_ns += other.combine_ns;
        self.update_ns += other.update_ns;
        self.chance_count += other.chance_count;
        self.chance_ns += other.chance_ns;
        self.showdown.merge(other.showdown);
    }
}

pub(crate) struct FlopPlanCache(HashMap<[Card; 2], BoardTerminal>);
struct BoardTerminal {
    exact: [RiverTerminalPlan; 2],
    sweep: Option<[SweepPlan; 2]>,
}
impl FlopPlanCache {
    pub(crate) fn new() -> Self {
        Self(HashMap::new())
    }
}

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

/// Guarded caller only: evaluate one uniform fixed policy on a moderate whole tree.
/// No regret/average banks and no trace output. This is not a solve.
pub fn audit_uniform_flop_review(
    model: &FlopTree,
    ranges: [&[(Combo, f64)]; 2],
) -> Result<Values, String> {
    let width = ranges[0].len().saturating_add(ranges[1].len());
    if model.expanded_nodes > 200_000 || model.expanded_nodes.saturating_mul(width) > 140_000_000 {
        return Err("uniform review shape/work budget exceeded".into());
    }
    let board = model.board().iter().fold(0u64, |m, c| m | (1 << c));
    let rows = [
        crate::turn_policy::checked_hands(ranges[0], board)?,
        crate::turn_policy::checked_hands(ranges[1], board)?,
    ];
    let combos: [Vec<Combo>; 2] = rows.each_ref().map(|r| r.iter().map(|h| h.0).collect());
    let weights: [Vec<f64>; 2] = rows.each_ref().map(|r| r.iter().map(|h| h.1).collect());
    let mass: f64 = rows[0]
        .iter()
        .flat_map(|&(a, w)| {
            rows[1]
                .iter()
                .filter(move |(b, _)| mask(a) & mask(*b) == 0)
                .map(move |&(_, v)| w * v)
        })
        .sum();
    if !mass.is_finite() || mass <= 0. {
        return Err("invalid uniform review mass".into());
    }
    let mut arena = Arena(Vec::with_capacity(model.expanded_nodes));
    if arena.flop(model, 0)? != 0 || arena.0.len() != model.expanded_nodes {
        return Err("invalid uniform review topology".into());
    }
    let mut plans = FlopPlanCache::new();
    let mut pass = |best| {
        walk_prepared::<false, true>(
            &arena,
            [&combos[0], &combos[1]],
            [&weights[0], &weights[1]],
            PreparedStrategy::Uniform,
            best,
            false,
            &mut plans,
            None,
            0,
            &mut SampledTerminalProfile::default(),
        )
        .map(|u| u.0)
    };
    let marginal = |p: usize, cfv: &[f64]| -> f64 {
        cfv.iter()
            .zip(&weights[p])
            .map(|(&x, &w)| x * w / mass)
            .sum()
    };
    let evrows = pass(None)?;
    let ev = [marginal(0, &evrows[0]), marginal(1, &evrows[1])];
    let b0 = pass(Some(0))?;
    let b1 = pass(Some(1))?;
    let best_response = [marginal(0, &b0[0]), marginal(1, &b1[1])];
    let gap = best_response.iter().sum::<f64>() / 2.;
    if !ev.iter().chain(&best_response).all(|x| x.is_finite())
        || ev.iter().sum::<f64>().abs() > 1e-7
        || gap < -1e-7
    {
        return Err("uniform review accounting failed".into());
    }
    Ok(Values {
        ev,
        best_response,
        half_nashconv: gap.max(0.),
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
    walk_prepared::<false, false>(
        &arena,
        hands,
        reach,
        PreparedStrategy::ByCombo(strategy),
        best,
        trace,
        &mut FlopPlanCache::new(),
        None,
        0,
        &mut SampledTerminalProfile::default(),
    )
}

/// All cards remain indexed in the original physical deck. Inclusion-exclusion
/// checks structural support; small nonzero residuals replay the direct sum.
fn fold_blocker_mass(hero: &[Combo], villain: &[Combo], weights: &[f64], banned: u64) -> Vec<f64> {
    const PAIRS: usize = 1326;
    let key = |[a, b]: Combo| {
        let big = usize::from(a.max(b));
        big * (big - 1) / 2 + usize::from(a.min(b))
    };
    let mut by_card = [0.0; 52];
    let mut counts = [0usize; 52];
    let mut same = [0.0; PAIRS];
    let mut total = 0.0;
    let mut count = 0;
    for (&hand @ [a, b], &w) in villain.iter().zip(weights) {
        if w <= 0. {
            continue;
        }
        total += w;
        count += 1;
        same[key(hand)] = w;
        for c in [a, b] {
            by_card[usize::from(c)] += w;
            counts[usize::from(c)] += 1;
        }
    }
    let cancellation = total * (32. * f64::EPSILON * (count + 1) as f64);
    hero.iter()
        .map(|&h @ [a, b]| {
            if mask(h) & banned != 0 {
                return 0.;
            }
            let a = usize::from(a);
            let b = usize::from(b);
            let overlap = same[key(h)];
            if count + usize::from(overlap > 0.) == counts[a] + counts[b] {
                return 0.;
            }
            let mass = total - by_card[a] - by_card[b] + overlap;
            if mass > cancellation {
                mass
            } else {
                villain
                    .iter()
                    .zip(weights)
                    .filter(|(v, _)| mask(h) & mask(**v) == 0)
                    .map(|(_, &w)| w)
                    .sum()
            }
        })
        .collect()
}

#[cfg(test)]
mod fold_blocker_tests {
    use super::*;
    #[test]
    fn preserves_structural_zeros_and_tiny_legal_masses() {
        let h = [[1, 2], [0, 1], [5, 7], [8, 9]];
        let v = [[0, 2], [1, 3], [1, 2], [4, 6], [2, 3], [7, 9]];
        let w = [1., 1., 1., 1e-18, 1., 0.];
        let banned = 1u64 << 8;
        let fast = fold_blocker_mass(&h, &v, &w, banned);
        for (&hero, &actual) in h.iter().zip(&fast) {
            let want = if mask(hero) & banned != 0 {
                0.
            } else {
                v.iter()
                    .zip(&w)
                    .filter(|(vill, _)| mask(hero) & mask(**vill) == 0)
                    .map(|(_, &w)| w)
                    .sum()
            };
            assert!((actual - want).abs() < 1e-12);
        }
        assert_eq!(fast[0], 1e-18);
        assert_eq!(fast[3], 0.);
    }
}

pub(crate) fn walk_prepared<const SAMPLE: bool, const FAST_FOLD: bool>(
    arena: &Arena,
    hands: [&[Combo]; 2],
    reach: [&[f64]; 2],
    strategy: PreparedStrategy<'_>,
    best: Option<usize>,
    trace: bool,
    plans: &mut FlopPlanCache,
    observer: Option<&mut DecisionObserver<'_>>,
    sample_salt: usize,
    sampled: &mut SampledTerminalProfile,
) -> Result<(SeatRows, Vec<FrozenNode>), String> {
    walk_prepared_focus::<SAMPLE, FAST_FOLD>(
        arena,
        hands,
        reach,
        strategy,
        best,
        trace,
        plans,
        observer,
        sample_salt,
        sampled,
        None,
    )
}

pub(crate) fn walk_prepared_focus<const SAMPLE: bool, const FAST_FOLD: bool>(
    arena: &Arena,
    hands: [&[Combo]; 2],
    reach: [&[f64]; 2],
    strategy: PreparedStrategy<'_>,
    best: Option<usize>,
    trace: bool,
    plans: &mut FlopPlanCache,
    observer: Option<&mut DecisionObserver<'_>>,
    sample_salt: usize,
    sampled: &mut SampledTerminalProfile,
    focus: Option<usize>,
) -> Result<(SeatRows, Vec<FrozenNode>), String> {
    walk_prepared_with_best::<SAMPLE, FAST_FOLD>(
        arena,
        hands,
        reach,
        strategy,
        best.map_or(WalkBest::Fixed, WalkBest::Seat),
        trace,
        plans,
        observer,
        sample_salt,
        sampled,
        focus,
    )
}

#[derive(Clone, Copy)]
enum WalkBest {
    Fixed,
    Seat(usize),
    Both,
}
impl WalkBest {
    fn maximizes(self, actor: usize) -> bool {
        match self {
            Self::Fixed => false,
            Self::Seat(seat) => seat == actor,
            Self::Both => true,
        }
    }
}

/// Two independent best responses, each against the opponent's frozen policy.
pub(crate) fn walk_both_best_swept(
    arena: &Arena,
    hands: [&[Combo]; 2],
    reach: [&[f64]; 2],
    select: &IndexedStrategy<'_>,
    plans: &mut FlopPlanCache,
) -> Result<SeatRows, String> {
    walk_prepared_with_best::<false, true>(
        arena,
        hands,
        reach,
        PreparedStrategy::ByIndexSweptShowdown(select),
        WalkBest::Both,
        false,
        plans,
        None,
        0,
        &mut Default::default(),
        None,
    )
    .map(|x| x.0)
}

fn walk_prepared_with_best<const SAMPLE: bool, const FAST_FOLD: bool>(
    arena: &Arena,
    hands: [&[Combo]; 2],
    reach: [&[f64]; 2],
    strategy: PreparedStrategy<'_>,
    best: WalkBest,
    trace: bool,
    plans: &mut FlopPlanCache,
    observer: Option<&mut DecisionObserver<'_>>,
    sample_salt: usize,
    sampled: &mut SampledTerminalProfile,
    focus: Option<usize>,
) -> Result<(SeatRows, Vec<FrozenNode>), String> {
    walk_prepared_inner::<SAMPLE, FAST_FOLD>(
        arena,
        hands,
        reach,
        strategy,
        best,
        trace,
        plans,
        observer,
        sample_salt,
        sampled,
        focus,
        #[cfg(test)]
        None,
    )
}

#[cfg(test)]
type ParallelSelect<'a> = dyn Fn(usize, usize, &mut [f64]) + Sync + 'a;

#[cfg(test)]
pub(crate) fn walk_parallel_turn_probe(
    arena: &Arena,
    hands: [&[Combo]; 2],
    reach: [&[f64]; 2],
    select: &ParallelSelect<'_>,
    warmed: &mut FlopPlanCache,
    workers: usize,
) -> Result<SeatRows, String> {
    if !(2..=4).contains(&workers)
        || arena
            .0
            .iter()
            .any(|node| matches!(node, Node::Chance { denominator, .. } if *denominator != 44.))
    {
        return Err("probe is bounded to 2-4 workers on turn-to-river trees".into());
    }
    walk_prepared_inner::<false, true>(
        arena,
        hands,
        reach,
        PreparedStrategy::ByIndexSweptShowdown(select),
        WalkBest::Both,
        false,
        warmed,
        None,
        0,
        &mut Default::default(),
        None,
        Some((select, workers)),
    )
    .map(|x| x.0)
}

fn walk_prepared_inner<'strategy, const SAMPLE: bool, const FAST_FOLD: bool>(
    arena: &Arena,
    hands: [&[Combo]; 2],
    reach: [&[f64]; 2],
    strategy: PreparedStrategy<'strategy>,
    best: WalkBest,
    trace: bool,
    plans: &mut FlopPlanCache,
    observer: Option<&mut DecisionObserver<'_>>,
    sample_salt: usize,
    sampled: &mut SampledTerminalProfile,
    focus: Option<usize>,
    #[cfg(test)] parallel_probe: Option<(&'strategy ParallelSelect<'strategy>, usize)>,
) -> Result<(SeatRows, Vec<FrozenNode>), String> {
    if matches!(strategy, PreparedStrategy::Training(_))
        && (focus.is_none() || !matches!(best, WalkBest::Fixed) || trace || observer.is_some())
    {
        return Err("local focused training cannot also audit or trace".into());
    }
    struct Pass<'a, 'b, 'c, 'strategy, const SAMPLE: bool, const FAST_FOLD: bool> {
        nodes: &'a [Node],
        hands: [&'a [Combo]; 2],
        strategy: PreparedStrategy<'strategy>,
        plans: &'a mut FlopPlanCache,
        observer: Option<&'b mut DecisionObserver<'c>>,
        #[cfg(test)]
        parallel_probe: Option<(&'strategy ParallelSelect<'strategy>, usize)>,
        #[cfg(test)]
        warmed: Option<&'a FlopPlanCache>,
        trace: Vec<FrozenNode>,
        best: WalkBest,
        focus: Option<usize>,
        sample_salt: usize,
        sampled: &'b mut SampledTerminalProfile,
        terminal_scratch: TerminalScratch,
        sweep_scratch: Option<SweepScratch>,
    }
    impl<const SAMPLE: bool, const FAST_FOLD: bool> Pass<'_, '_, '_, '_, SAMPLE, FAST_FOLD> {
        fn deal(
            &mut self,
            c: Card,
            child: usize,
            reach: [&[f64]; 2],
            banned: u64,
            child_chance: f64,
            kind: usize,
            child_ns: &mut u128,
        ) -> Result<SeatRows, String> {
            let card = 1u64 << c;
            let w: SeatRows = std::array::from_fn(|p| {
                if self.focus == Some(p) {
                    vec![]
                } else {
                    self.hands[p]
                        .iter()
                        .zip(reach[p])
                        .map(|(&h, &r)| if mask(h) & card == 0 { r } else { 0. })
                        .collect()
                }
            });
            let timer = (kind == 4).then(std::time::Instant::now);
            let next = self.visit(
                child,
                std::array::from_fn(|p| {
                    if self.focus == Some(p) {
                        reach[p]
                    } else {
                        &w[p]
                    }
                }),
                banned | card,
                child_chance,
            )?;
            if let Some(at) = timer {
                *child_ns += at.elapsed().as_nanos();
            }
            Ok(next)
        }

        fn visit(
            &mut self,
            i: usize,
            reach: [&[f64]; 2],
            banned: u64,
            chance: f64,
        ) -> Result<SeatRows, String> {
            let focus = self.focus;
            let lengths = self.hands.map(|r| r.len());
            let skip = |p: usize| focus.is_some_and(|q| p != q);
            let zero = || {
                std::array::from_fn(|p| {
                    if skip(p) {
                        vec![]
                    } else {
                        vec![0.; lengths[p]]
                    }
                })
            };
            // Sample one hash bin out of 64. Mix pass ordinal with node ID so
            // measurements span different histories and stages of convergence.
            let kind = if SAMPLE
                && (i as u64)
                    .wrapping_add((self.sample_salt as u64).wrapping_mul(0x9e3779b97f4a7c15))
                    .wrapping_mul(0xbf58476d1ce4e5b9)
                    >> 58
                    == 0
            {
                match self.nodes[i] {
                    Node::Fold { .. } => 1,
                    Node::Show { .. } => 2,
                    Node::Decision { .. }
                        if matches!(self.strategy, PreparedStrategy::Training(_)) =>
                    {
                        3
                    }
                    Node::Chance { .. }
                        if matches!(self.strategy, PreparedStrategy::Training(_)) =>
                    {
                        4
                    }
                    _ => 0,
                }
            } else {
                0
            };
            let timer = (kind != 0).then(std::time::Instant::now);
            let mut child_ns = 0;
            let mut normalize_ns = 0;
            let mut reach_ns = 0;
            let mut combine_ns = 0;
            let mut update_ns = 0;
            let v = match &self.nodes[i] {
                Node::Decision {
                    site,
                    seat,
                    actions,
                    children,
                } => {
                    let p = *seat;
                    let width = actions.len();
                    if width == 0 {
                        return Err("empty frozen decision".into());
                    }
                    if self.focus.is_some() && width == 1 && self.trace.is_empty() {
                        return self.visit(children[0], reach, banned, chance);
                    }
                    let training = matches!(self.strategy, PreparedStrategy::Training(_));
                    let normalize_timer = (kind == 3).then(std::time::Instant::now);
                    let hands = self.hands[p].len();
                    let mut rows = vec![1. / width as f64; hands * width];
                    match &self.strategy {
                        PreparedStrategy::Uniform => {}
                        PreparedStrategy::Training(update) => update.prepare(i, width, &mut rows),
                        PreparedStrategy::ByIndex(select)
                        | PreparedStrategy::ByIndexSweptShowdown(select) => {
                            for (j, row) in rows.chunks_exact_mut(width).enumerate() {
                                select(i, j, row);
                            }
                        }
                        PreparedStrategy::ByCombo(select) => {
                            for (&h, row) in self.hands[p].iter().zip(rows.chunks_exact_mut(width))
                            {
                                let r = select(*site, p, h, actions);
                                if r.len() != width {
                                    return Err("invalid frozen flop strategy row".into());
                                }
                                row.copy_from_slice(&r);
                            }
                        }
                    }
                    if !training
                        && !matches!(self.strategy, PreparedStrategy::Uniform)
                        && rows.chunks_exact(width).any(|r| {
                            r.iter()
                                .any(|&x| !x.is_finite() || !(0. ..=1.).contains(&x))
                                || (r.iter().sum::<f64>() - 1.).abs() > 1e-12
                        })
                    {
                        return Err("invalid frozen flop strategy row".into());
                    }
                    if let Some(at) = normalize_timer {
                        normalize_ns = at.elapsed().as_nanos();
                    }
                    let mut value = zero();
                    let observe = self.observer.is_some() && children.len() > 1 && !skip(p);
                    let train_node = training && self.focus == Some(p);
                    let collect = train_node || observe || !self.trace.is_empty();
                    let mut action_values =
                        Vec::with_capacity(if collect { children.len() } else { 0 });
                    for (a, &child) in children.iter().enumerate() {
                        let reach_timer = (kind == 3).then(std::time::Instant::now);
                        let mut next = reach;
                        let w;
                        if training {
                            // The inactive seat carries counterfactual reach; the active
                            // seat carries its own realization for strategy averaging.
                            w = reach[p]
                                .iter()
                                .zip(&rows[a * hands..(a + 1) * hands])
                                .map(|(&r, &prob)| r * prob)
                                .collect::<Vec<_>>();
                            next[p] = &w;
                        } else if self.focus != Some(p) {
                            w = reach[p]
                                .iter()
                                .zip(rows.chunks_exact(width))
                                .map(|(&w, r)| w * r[a])
                                .collect::<Vec<_>>();
                            next[p] = &w;
                        }
                        if let Some(at) = reach_timer {
                            reach_ns += at.elapsed().as_nanos();
                        }
                        let child_timer = (kind == 3).then(std::time::Instant::now);
                        let mut cv = self.visit(child, next, banned, chance)?;
                        if let Some(at) = child_timer {
                            child_ns += at.elapsed().as_nanos();
                        }
                        let combine_timer = (kind == 3).then(std::time::Instant::now);
                        for (j, &x) in cv[p].iter().enumerate() {
                            if self.best.maximizes(p) {
                                value[p][j] = if a == 0 { x } else { value[p][j].max(x) };
                            } else {
                                let index = if training {
                                    a * hands + j
                                } else {
                                    j * width + a
                                };
                                value[p][j] += rows[index] * x;
                            }
                        }
                        for (dst, &x) in value[1 - p].iter_mut().zip(&cv[1 - p]) {
                            *dst += x;
                        }
                        if collect {
                            action_values.push(std::mem::take(&mut cv[p]));
                        }
                        if let Some(at) = combine_timer {
                            combine_ns += at.elapsed().as_nanos();
                        }
                    }
                    if train_node {
                        let update_timer = (kind == 3).then(std::time::Instant::now);
                        let PreparedStrategy::Training(update) = &mut self.strategy else {
                            unreachable!()
                        };
                        update.finish(TrainedDecision {
                            node: i,
                            seat: p,
                            chance,
                            own_reach: reach[p],
                            probabilities: &rows,
                            value: &value[p],
                            actions: &action_values,
                        });
                        if let Some(at) = update_timer {
                            update_ns = at.elapsed().as_nanos();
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
                    let combine = |value: &mut SeatRows, next: SeatRows| {
                        for (o, s) in value.iter_mut().zip(&next) {
                            for (dst, &x) in o.iter_mut().zip(s) {
                                *dst += x / denominator;
                            }
                        }
                    };
                    #[cfg(test)]
                    if let Some((select, workers)) = self.parallel_probe {
                        // Use the same per-card walker and reduction order. Worker
                        // buffers are private, while ranks and strategy are read-only.
                        let size = children.len().div_ceil(workers).max(1);
                        let hands = self.hands;
                        let nodes = self.nodes;
                        let warmed = &*self.plans;
                        let best = self.best;
                        return std::thread::scope(|scope| {
                            let mut pending = Vec::with_capacity(workers);
                            for group in children.chunks(size) {
                                pending.push(scope.spawn(move || {
                                    let mut empty = FlopPlanCache::new();
                                    let mut sample = SampledTerminalProfile::default();
                                    let mut worker = Pass::<false, true> {
                                        nodes,
                                        hands,
                                        strategy: PreparedStrategy::ByIndexSweptShowdown(select),
                                        plans: &mut empty,
                                        observer: None,
                                        parallel_probe: None,
                                        warmed: Some(warmed),
                                        trace: vec![],
                                        best,
                                        focus: None,
                                        sample_salt: 0,
                                        sampled: &mut sample,
                                        terminal_scratch: TerminalScratch::default(),
                                        sweep_scratch: Some(SweepScratch::default()),
                                    };
                                    group
                                        .iter()
                                        .map(|&(c, child)| {
                                            worker.deal(
                                                c,
                                                child,
                                                reach,
                                                banned,
                                                chance / denominator,
                                                0,
                                                &mut 0,
                                            )
                                        })
                                        .collect::<Result<Vec<_>, String>>()
                                }));
                            }
                            for job in pending {
                                for row in job.join().map_err(|_| "subtree worker panicked")?? {
                                    combine(&mut value, row);
                                }
                            }
                            Ok(value)
                        });
                    }
                    for &(c, child) in children {
                        let next = self.deal(
                            c,
                            child,
                            reach,
                            banned,
                            chance / denominator,
                            kind,
                            &mut child_ns,
                        )?;
                        combine(&mut value, next);
                    }
                    value
                }
                Node::Fold { seat, amount } => std::array::from_fn(|p| {
                    if skip(p) {
                        return vec![];
                    }
                    let signed = if *seat == p { -*amount } else { *amount };
                    if FAST_FOLD {
                        return fold_blocker_mass(
                            self.hands[p],
                            self.hands[1 - p],
                            reach[1 - p],
                            banned,
                        )
                        .into_iter()
                        .map(|v| if v == 0. { 0. } else { signed * v })
                        .collect();
                    }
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
                    #[cfg(test)]
                    if let Some(warmed) = self.warmed {
                        let plan = warmed.0.get(&key).ok_or("missing warmed board")?;
                        let sweep = plan.sweep.as_ref().ok_or("missing warmed sweeps")?;
                        let scratch = self.sweep_scratch.as_mut().unwrap();
                        let eval =
                            |p: usize, scratch: &mut SweepScratch| -> Result<Vec<_>, String> {
                                Ok(sweep[p]
                                    .evaluate(&plan.exact[p], reach[1 - p], scratch)?
                                    .into_iter()
                                    .map(|r| amount * r.showdown())
                                    .collect())
                            };
                        return Ok([eval(0, scratch)?, eval(1, scratch)?]);
                    }
                    let plans = match self.plans.0.entry(key) {
                        std::collections::hash_map::Entry::Occupied(e) => e.into_mut(),
                        std::collections::hash_map::Entry::Vacant(e) => e.insert(BoardTerminal {
                            exact: [
                                RiverTerminalPlan::new(*board, self.hands[0], self.hands[1])?,
                                RiverTerminalPlan::new(*board, self.hands[1], self.hands[0])?,
                            ],
                            sweep: None,
                        }),
                    };
                    let sweep = self.sweep_scratch.as_ref().map(|_| {
                        plans
                            .sweep
                            .get_or_insert_with(|| plans.exact.each_ref().map(SweepPlan::new))
                    });
                    let mut values = |p: usize| -> Result<Vec<f64>, String> {
                        if skip(p) {
                            return Ok(vec![]);
                        }
                        let weights = reach[1 - p];
                        let exact = &plans.exact[p];
                        let masses = if let (Some(plan), Some(scratch)) =
                            (&sweep, &mut self.sweep_scratch)
                        {
                            plan[p].evaluate(exact, weights, scratch)?
                        } else if SAMPLE && kind == 2 {
                            exact.evaluate_reusing_detail::<true>(
                                weights,
                                &mut self.terminal_scratch,
                                &mut self.sampled.showdown,
                            )?
                        } else {
                            exact.evaluate_reusing(weights, &mut self.terminal_scratch)?
                        };
                        Ok(masses.into_iter().map(|r| amount * r.showdown()).collect())
                    };
                    [values(0)?, values(1)?]
                }
            };
            if let Some(timer) = timer {
                let elapsed = timer.elapsed().as_nanos();
                match kind {
                    1 => {
                        self.sampled.fold_count += 1;
                        self.sampled.fold_ns += elapsed;
                    }
                    2 => {
                        self.sampled.show_count += 1;
                        self.sampled.show_ns += elapsed;
                    }
                    3 => {
                        self.sampled.decision_count += 1;
                        self.sampled.decision_ns += elapsed.saturating_sub(child_ns);
                        self.sampled.normalize_ns += normalize_ns;
                        self.sampled.reach_ns += reach_ns;
                        self.sampled.combine_ns += combine_ns;
                        self.sampled.update_ns += update_ns;
                    }
                    4 => {
                        self.sampled.chance_count += 1;
                        self.sampled.chance_ns += elapsed.saturating_sub(child_ns);
                    }
                    _ => unreachable!(),
                }
            }
            if !self.trace.is_empty() {
                self.trace[i].counterfactual = v.clone();
            }
            Ok(v)
        }
    }
    let sweep_scratch = matches!(
        strategy,
        PreparedStrategy::Training(_) | PreparedStrategy::ByIndexSweptShowdown(_)
    )
    .then(SweepScratch::default);
    let mut pass = Pass::<SAMPLE, FAST_FOLD> {
        nodes: &arena.0,
        hands,
        strategy,
        plans,
        observer,
        #[cfg(test)]
        parallel_probe,
        #[cfg(test)]
        warmed: None,
        trace: if trace {
            (0..arena.0.len()).map(|_| FrozenNode::default()).collect()
        } else {
            vec![]
        },
        best,
        focus,
        sample_salt,
        sampled,
        terminal_scratch: TerminalScratch::default(),
        sweep_scratch,
    };
    let values = pass.visit(0, reach, 0, 1.)?;
    Ok((values, pass.trace))
}
