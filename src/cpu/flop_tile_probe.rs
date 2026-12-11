// Test-only storage proof. Runs the existing exact public tree traversal;
// it is not a new solver entry point.
use super::*;
use crate::{cards::card, ir::Rules};
use std::{
    fs::{File, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    path::PathBuf,
};

#[derive(Clone, Copy, Debug)]
struct Loc {
    tile: usize,
    byte: usize,
}

struct Layout {
    rows: Vec<Option<Loc>>,
    sizes: Vec<usize>,
}

impl Layout {
    fn new(nodes: &[Node], packed: &PackedDecisions) -> Self {
        fn assign(
            nodes: &[Node],
            packed: &PackedDecisions,
            layout: &mut Layout,
            id: usize,
            tile: usize,
        ) -> usize {
            let mut next = id + 1;
            match &nodes[id] {
                Node::Decision { children, .. } => {
                    if children.len() > 1 {
                        let bytes = packed.cells(id, children.len()).checked_mul(8).unwrap();
                        layout.rows[id] = Some(Loc {
                            tile,
                            byte: layout.sizes[tile],
                        });
                        layout.sizes[tile] = layout.sizes[tile].checked_add(bytes).unwrap();
                    }
                    for &c in children {
                        assert_eq!(c, next, "public action subtree must be adjacent");
                        next = assign(nodes, packed, layout, c, tile);
                    }
                }
                Node::Chance {
                    denominator,
                    children,
                } => {
                    for &(_, c) in children {
                        assert_eq!(c, next, "public chance subtree must be adjacent");
                        let child_tile = if *denominator == 45. {
                            assert_eq!(tile, 0, "do not nest turn tiles");
                            layout.sizes.push(0);
                            layout.sizes.len() - 1
                        } else {
                            tile
                        };
                        next = assign(nodes, packed, layout, c, child_tile);
                    }
                }
                Node::Fold { .. } | Node::Show { .. } => {}
            }
            next
        }
        let mut layout = Self {
            rows: vec![None; nodes.len()],
            sizes: vec![0],
        };
        assert_eq!(assign(nodes, packed, &mut layout, 0, 0), nodes.len());
        layout
    }
}

struct Scratch(PathBuf);
impl Scratch {
    fn create(tag: &str) -> (Self, File) {
        let path = std::env::current_dir()
            .unwrap()
            .join(format!("tile-probe-{tag}-{}.scratch", std::process::id()));
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create_new(true)
            .open(&path)
            .unwrap();
        (Self(path), file)
    }
}
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

trait Tiles {
    fn tile(&mut self, id: usize, write: bool) -> &mut [u8];
}
struct Window<'a> {
    file: File,
    sizes: &'a [usize],
    offsets: Vec<u64>,
    root: Vec<u8>,
    data: Vec<u8>,
    active: usize,
    dirty: bool,
    read: u64,
    written: u64,
    read_time: std::time::Duration,
    write_time: std::time::Duration,
    deadline: Option<std::time::Instant>,
}
impl<'a> Window<'a> {
    fn new(file: File, sizes: &'a [usize], cap: usize) -> Self {
        let peak = *sizes[1..].iter().max().unwrap();
        assert!(sizes[0].checked_add(peak).unwrap() <= cap, "tile state cap");
        let mut next = 0_u64;
        let mut offsets = vec![0];
        for &n in &sizes[1..] {
            offsets.push(next);
            next = next.checked_add(n as u64).unwrap();
        }
        file.set_len(next).unwrap();
        Self {
            file,
            sizes,
            offsets,
            root: vec![0; sizes[0]],
            data: vec![0; peak],
            active: 0,
            dirty: false,
            read: 0,
            written: 0,
            read_time: Default::default(),
            write_time: Default::default(),
            deadline: None,
        }
    }
    fn flush(&mut self) {
        if self.dirty {
            assert_ne!(self.active, 0);
            let at = std::time::Instant::now();
            let n = self.sizes[self.active];
            self.file
                .seek(SeekFrom::Start(self.offsets[self.active]))
                .unwrap();
            self.file.write_all(&self.data[..n]).unwrap();
            self.written += n as u64;
            self.write_time += at.elapsed();
            self.dirty = false;
        }
    }
}
impl Tiles for Window<'_> {
    fn tile(&mut self, id: usize, write: bool) -> &mut [u8] {
        if id == 0 {
            return &mut self.root;
        }
        if id != self.active {
            assert!(
                self.deadline.is_none_or(|t| std::time::Instant::now() < t),
                "tiled probe deadline exceeded"
            );
            self.flush();
            let at = std::time::Instant::now();
            let len = self.sizes[id];
            self.file.seek(SeekFrom::Start(self.offsets[id])).unwrap();
            self.file.read_exact(&mut self.data[..len]).unwrap();
            self.read += len as u64;
            self.read_time += at.elapsed();
            self.active = id;
        }
        self.dirty |= write;
        &mut self.data[..self.sizes[id]]
    }
}

fn load(bytes: &[u8], at: usize) -> f64 {
    f32::from_le_bytes(bytes[at..at + 4].try_into().unwrap()) as f64
}
fn save(bytes: &mut [u8], at: usize, value: f64) {
    let value = value as f32;
    assert!(value.is_finite());
    bytes[at..at + 4].copy_from_slice(&value.to_le_bytes());
}

struct TiledDcfr<'a, 'file> {
    packed: &'a PackedDecisions,
    layout: &'a Layout,
    weights: [&'a [f64]; 2],
    store: std::cell::RefCell<&'a mut Window<'file>>,
    positive: f64,
    average_discount: f64,
}
impl DecisionTraining for TiledDcfr<'_, '_> {
    fn prepare(&self, node: usize, n: usize, probs: &mut [f64]) {
        let slot = self.layout.rows[node].unwrap();
        let height = probs.len() / n;
        let mut store = self.store.borrow_mut();
        let bytes = store.tile(slot.tile, false);
        for j in 0..height {
            let Some(offset) = self.packed.offset(node, j, n) else {
                continue;
            };
            let at = slot.byte + offset * 8;
            let total: f64 = (0..n).map(|a| load(bytes, at + a * 8).max(0.)).sum();
            if total > 0. {
                for a in 0..n {
                    probs[a * height + j] = load(bytes, at + a * 8).max(0.) / total;
                }
            }
        }
    }

    fn finish(&mut self, d: TrainedDecision<'_>) {
        let slot = self.layout.rows[d.node].unwrap();
        let n = d.actions.len();
        let h = d.own_reach.len();
        let bytes = self.store.get_mut().tile(slot.tile, true);
        for j in 0..h {
            let Some(offset) = self.packed.offset(d.node, j, n) else {
                continue;
            };
            let w = self.weights[d.seat][j] * d.chance;
            let scale = w * d.own_reach[j] * self.packed.base_mass(d.node, j);
            for a in 0..n {
                let at = slot.byte + 8 * (offset + a);
                let old = load(bytes, at);
                let discount = if old >= 0. { self.positive } else { 0.5 };
                let sum = load(bytes, at + 4);
                save(
                    bytes,
                    at,
                    old * discount + w * (d.actions[a][j] - d.value[j]),
                );
                save(
                    bytes,
                    at + 4,
                    sum * self.average_discount + scale * d.probabilities[a * h + j],
                );
            }
        }
    }
}

#[test]
fn tiled_alternating_halves_match_all_banks_on_three_street_tree() {
    use crate::cards::combo;
    let board = ["8h", "7d", "2c"].map(|x| card(x).unwrap());
    let r = Rules {
        pot: 300,
        stacks: [190; 2],
        minimum: 25,
        raise_cap: 1,
        bets: [vec![], vec![2500, 5000]],
        raises: [vec![5000], vec![5000]],
    };
    let model = FlopTree::build(board, &r, &r, &r, 600_000).unwrap();
    let rows = [
        [("AcAd", 1.), ("AsQs", 0.5), ("9h8s", 0.1), ("KcKd", 0.2)],
        [("AhJh", 0.9), ("TcTd", 1.), ("AsKs", 0.25), ("6d5d", 0.001)],
    ]
    .map(|r| r.map(|(h, w)| (combo(h).unwrap(), w)));
    let hands = rows.map(|r| r.map(|v| v.0));
    let weights = rows.map(|r| r.map(|v| v.1));
    let mut arena = Arena(vec![]);
    assert_eq!(arena.flop(&model, 0).unwrap(), 0);
    assert_eq!(arena.0.len(), model.expanded_nodes);
    let packed = PackedDecisions::new(&arena.0, [&rows[0], &rows[1]]);
    let layout = Layout::new(&arena.0, &packed);
    let raw = layout.sizes.iter().sum::<usize>();
    let cap = layout.sizes[0] + *layout.sizes[1..].iter().max().unwrap();
    assert!(raw > cap);
    let (_temp, file) = Scratch::create("exact");
    let mut tiled = Window::new(file, &layout.sizes, cap);
    let mut regret: Vec<Vec<f32>> = layout
        .rows
        .iter()
        .enumerate()
        .map(|(i, slot)| {
            if slot.is_none() {
                return vec![];
            }
            let Node::Decision { actions, .. } = &arena.0[i] else {
                unreachable!()
            };
            vec![0.; packed.cells(i, actions.len())]
        })
        .collect();
    let mut average = regret.clone();
    let mut plans = FlopPlanCache::new();
    let ones = [vec![1.; hands[0].len()], vec![1.; hands[1].len()]];
    let weights: [&[f64]; 2] = [&weights[0], &weights[1]];
    for round in 1..=2 {
        let prev = (round - 1) as f64;
        let alpha = prev.powf(1.5);
        let positive = alpha / (1. + alpha);
        let avg = (prev / round as f64).powi(3);
        for active in 0..2 {
            let mut reach = weights;
            reach[active] = &ones[active];
            let mut run = |kernel: &mut dyn DecisionTraining| {
                walk_prepared_focus::<false, true>(
                    &arena,
                    [&hands[0], &hands[1]],
                    reach,
                    PreparedStrategy::Training(kernel),
                    None,
                    false,
                    &mut plans,
                    None,
                    0,
                    &mut Default::default(),
                    Some(active),
                )
                .unwrap()
                .0
            };
            let mut reference = LocalDcfr {
                packed: &packed,
                weights,
                regret: &mut regret,
                average: &mut average,
                positive_discount: positive,
                average_discount: avg,
            };
            let a = run(&mut reference);
            let mut candidate = TiledDcfr {
                packed: &packed,
                layout: &layout,
                weights,
                store: std::cell::RefCell::new(&mut tiled),
                positive,
                average_discount: avg,
            };
            let b = run(&mut candidate);
            for (x, y) in a.iter().flatten().zip(b.iter().flatten()) {
                assert_eq!(x.to_bits(), y.to_bits());
            }
            tiled.flush();
            for (node, slot) in layout.rows.iter().enumerate() {
                let Some(slot) = slot else { continue };
                let bytes = tiled.tile(slot.tile, false);
                for (k, (&r, &a)) in regret[node].iter().zip(&average[node]).enumerate() {
                    let at = slot.byte + k * 8;
                    assert_eq!((load(bytes, at) as f32).to_bits(), r.to_bits());
                    assert_eq!((load(bytes, at + 4) as f32).to_bits(), a.to_bits());
                }
            }
        }
    }
    println!(
        "tile_exact nodes={} tiles={} full_bank_bytes={raw} peak_bank_bytes={cap} half_rounds=4",
        arena.0.len(),
        layout.sizes.len() - 1
    );
}

#[test]
#[ignore = "file backend only; not a solver throughput benchmark"]
fn measured_extent_io() {
    let bytes = 12_444_818_usize * 8; // largest 100bb BB-check turn child, both f32 banks
    let (_temp, mut file) = Scratch::create("bench");
    let mut buf = vec![0; bytes];
    let mut x = 0x1234_5678_u32;
    for chunk in buf.chunks_exact_mut(4) {
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        chunk.copy_from_slice(&x.to_le_bytes());
    }
    file.set_len((3 * bytes) as u64).unwrap();
    for i in 0..3 {
        file.seek(SeekFrom::Start((i * bytes) as u64)).unwrap();
        let t = std::time::Instant::now();
        file.write_all(&buf).unwrap();
        file.sync_data().unwrap();
        let write_ms = t.elapsed().as_secs_f64() * 1000.;
        file.seek(SeekFrom::Start((i * bytes) as u64)).unwrap();
        let t = std::time::Instant::now();
        file.read_exact(&mut buf).unwrap();
        println!(
            "extent bytes={bytes} sync_write_ms={write_ms:.2} warm_read_ms={:.2}",
            t.elapsed().as_secs_f64() * 1000.
        );
    }
}

#[cfg(feature = "tiled-training-probe")]
pub fn real_wide_flop_first_round(frame: &str, halves: usize) {
    assert!((1..=2).contains(&halves));
    let start = std::time::Instant::now();
    let mut lines = frame.lines();
    assert_eq!(
        lines.next(),
        Some("riverline-fixed-wide-tile-probe/1"),
        "bad frame header"
    );
    let rows: [Vec<Hand>; 2] = std::array::from_fn(|_| {
        lines
            .next()
            .unwrap()
            .split(',')
            .map(|s| {
                let (h, w) = s.split_once(':').unwrap();
                (crate::cards::combo(h).unwrap(), w.parse::<f64>().unwrap())
            })
            .collect()
    });
    assert!(lines.next().is_none());
    let board = ["8h", "7d", "2c"].map(|x| card(x).unwrap());
    let raise = crate::ir::encode_raise_size(crate::ir::RaiseSize::Multiple(25_000), 1).unwrap();
    let rules = |sizes: [u32; 2]| Rules {
        pot: 500,
        stacks: [9750; 2],
        minimum: 100,
        raise_cap: 1,
        bets: [vec![], sizes.to_vec()],
        raises: [vec![raise], vec![raise]],
    };
    let model = FlopTree::build(
        board,
        &rules([3300, 7500]),
        &rules([5000, 7500]),
        &rules([5000, 10000]),
        2_000_000,
    )
    .unwrap();
    assert_eq!(model.expanded_nodes, 857466);
    let ban = board.iter().fold(0, |m, &c| m | (1 << c));
    let rows = rows.each_ref().map(|row| checked_hands(row, ban).unwrap());
    assert_eq!(rows.each_ref().map(Vec::len), [730, 1004]);
    let mut arena = Arena(Vec::with_capacity(model.expanded_nodes));
    assert_eq!(arena.flop(&model, 0).unwrap(), 0);
    let packed = PackedDecisions::new(&arena.0, [&rows[0], &rows[1]]);
    let layout = Layout::new(&arena.0, &packed);
    let total = layout.sizes.iter().sum::<usize>();
    let cap = layout.sizes[0] + *layout.sizes[1..].iter().max().unwrap();
    assert_eq!(total, 596_208_852_usize * 8);
    println!(
        "real-layout nodes={} tiles={} state_bytes={} window_bytes={} prepare_ms={}",
        arena.0.len(),
        layout.sizes.len() - 1,
        total,
        cap,
        start.elapsed().as_millis()
    );
    let (_temp, file) = Scratch::create("wide");
    let mut tiled = Window::new(file, &layout.sizes, cap);
    tiled.deadline = Some(start + std::time::Duration::from_secs(90));
    let hands = rows
        .each_ref()
        .map(|r| r.iter().map(|v| v.0).collect::<Vec<_>>());
    let weights = rows
        .each_ref()
        .map(|r| r.iter().map(|v| v.1).collect::<Vec<_>>());
    let ones = hands.each_ref().map(|h| vec![1.; h.len()]);
    let mut plans = FlopPlanCache::new();
    for active in 0..halves {
        let mut weights_at: [&[f64]; 2] = [&weights[0], &weights[1]];
        weights_at[active] = &ones[active];
        let start = (tiled.read, tiled.written, tiled.read_time, tiled.write_time);
        let mut training = TiledDcfr {
            packed: &packed,
            layout: &layout,
            weights: [&weights[0], &weights[1]],
            store: std::cell::RefCell::new(&mut tiled),
            positive: 0.,
            average_discount: 0.,
        };
        let begin = std::time::Instant::now();
        let (values, _) = walk_prepared_focus::<false, true>(
            &arena,
            [&hands[0], &hands[1]],
            weights_at,
            PreparedStrategy::Training(&mut training),
            None,
            false,
            &mut plans,
            None,
            active,
            &mut Default::default(),
            Some(active),
        )
        .unwrap();
        assert_eq!(values[active].len(), hands[active].len());
        assert!(values[active].iter().all(|x| x.is_finite()));
        tiled.flush();
        let sync = std::time::Instant::now();
        tiled.file.sync_data().unwrap();
        println!("real-half seat={active} elapsed_ms={} read_bytes={} write_bytes={} read_ms={} write_ms={} sync_ms={}",
            begin.elapsed().as_millis(),tiled.read-start.0,tiled.written-start.1,
            (tiled.read_time-start.2).as_millis(), (tiled.write_time-start.3).as_millis(), sync.elapsed().as_millis());
    }
}
