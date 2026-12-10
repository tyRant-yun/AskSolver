//! Preregistered synthetic HU workloads for resource validation, not strategic range advice.
use riverline_river_cpu::{
    cards::{card, Combo},
    ir::{three_street::FlopTree, Rules},
};

fn synthetic_ranges(board: [u8; 3]) -> [Vec<(Combo, f64)>; 2] {
    let mut out = [vec![], vec![]];
    for a in 0..52 {
        for b in a + 1..52 {
            if board.contains(&a) || board.contains(&b) {
                continue;
            }
            let hi = b / 4;
            let lo = a / 4;
            let pair = hi == lo;
            let suited = a % 4 == b % 4;
            let broad = lo >= 8;
            let gap = hi - lo;
            let [x, y] = [
                if pair || broad {
                    1.
                } else if (hi >= 11 && lo >= 4) || (suited && (gap <= 3 || hi >= 10)) {
                    0.65
                } else if gap <= 1 && lo >= 6 {
                    0.25
                } else {
                    0.
                },
                if pair || broad || hi == 12 {
                    1.
                } else if suited || (hi >= 10 && lo >= 4) || (gap <= 2 && lo >= 5) {
                    0.7
                } else if hi >= 9 && lo >= 5 {
                    0.3
                } else {
                    0.
                },
            ];
            if x > 0. {
                out[0].push(([a, b], x));
            }
            if y > 0. {
                out[1].push(([a, b], y));
            }
        }
    }
    out
}

#[test]
fn frozen_hu_capacity_fixtures_record_positive_support_without_pruning() {
    let board = ["8h", "7d", "2c"].map(|s| card(s).unwrap());
    let ranges = synthetic_ranges(board);
    let width = ranges.each_ref().map(Vec::len);
    assert!(width[0] > 300 && width[1] > 500);
    let deals = ranges[0]
        .iter()
        .flat_map(|(h, _)| {
            ranges[1]
                .iter()
                .filter(move |(v, _)| !v.iter().any(|c| h.contains(c)))
        })
        .count();
    let one = |size| Rules {
        pot: 500,
        stacks: [9750; 2],
        minimum: 100,
        raise_cap: 0,
        bets: [vec![size], vec![]],
        raises: [vec![], vec![]],
    };
    let basic = FlopTree::build(board, &one(3300), &one(7500), &one(7500), 250_000).unwrap();
    // Preserve all menus on both seats. If the bounded preflight refuses the task,
    // its outcome must not be re-described as a match on a reduced tree.
    let multi = Rules {
        pot: 500,
        stacks: [9750; 2],
        minimum: 100,
        raise_cap: 1,
        bets: [vec![3300, 5000, 7500, 10000], vec![3300, 5000, 7500, 10000]],
        raises: [vec![5000, 10000], vec![5000, 10000]],
    };
    let ceiling = FlopTree::build(board, &multi, &multi, &multi, 250_000);
    let bound = ceiling
        .err()
        .expect("rich topology should hit bounded preflight");
    assert!(bound.contains("budget"), "{bound}");
    println!("support {width:?}; compatible pairs {deals}; one-sided menu public nodes {}; rich menu: {bound}",basic.expanded_nodes);
    assert!(width.iter().sum::<usize>() * basic.expanded_nodes > 1_000_000);
    let diag = riverline_river_cpu::flop_factored_train::diagnose_factored_capacity(
        &basic,
        [&ranges[0], &ranges[1]],
    )
    .unwrap();
    assert_eq!(diag.public_nodes, 57_042);
    assert_eq!(diag.all_node_hand_slots, 69_020_820);
    assert_eq!(diag.forced_decisions, 9_507);
    assert!(
        diag.live_action_slots < diag.dense_action_slots && diag.live_action_slots > 10_000_000
    );
    println!("{diag:?}");
}
