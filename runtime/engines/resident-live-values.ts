// An in-memory Study reader over an authenticated RLP, using the same pinned
// physical evaluator as archive production. Only a requested turn bank (or
// the flop frontier needed for flop EV) is evaluated. Nothing is published.
export const liveStudy = `
from array import array
from ctypes import c_void_p
from itertools import accumulate, combinations

import numpy as np

from study.parallel_full import _authenticate, _read
from study.rlp import _reader
from study.stream import _meta
from study.stream_eval import _frontier, _library, _template
from study.stream_reader import StreamStudy


class LiveBlocks:
    def __init__(self, path, digest):
        self.reader = _reader(None)
        self.session = self.reader.open_session_archive(path)
        self.fp = self.session.__enter__()
        try:
            self.identity = self.reader.file_identity(self.fp)
            self.game, self.tree, summary, self.hashes = self.reader._manifest(self.fp, digest)
            self.meta = _meta(self.game, self.tree, summary)
            self.sizes = self.reader.bank_sizes(self.tree)
            self.bases = list(accumulate(self.sizes, initial=0))
            self.verified = set()
            self.width = sum(self.game.widths)
            self.top = self.raw(0)
            self.reach = _frontier(self.game, self.tree, self.top)
            self.hands = np.array([*self.game.masks[0], *self.game.masks[1]], dtype="<u8")
            self.flop = sum(1 << c for c in self.game.board)
            self.starts = np.array([self.tree.trunk[i].edges[0][1] - self.tree.ntrunk
                                    for i, _, _ in self.tree.frontier], dtype="<i4")
            self.templates = [_template(self.tree, True), _template(self.tree, False)]
            self.evaluate_bank = _library().evaluate_bank
            self.trunk = None
            self.group = None
            self.bank = None
            self.requested = {}
            self.children = {}
        except BaseException:
            self.close()
            raise

    def bind(self, game, tree):
        if game.widths != self.game.widths or tree.nodes != self.tree.nodes:
            raise ValueError("inconsistent live evaluation template")

    def raw(self, group):
        self.fp.seek(self.bases[group] * 4)
        raw = _read(self.fp, self.sizes[group])
        if group not in self.verified:
            _authenticate(raw, self.hashes[group])
            self.verified.add(group)
        return raw

    def evaluate(self, group, sums):
        turn = bool(group)
        nodes, edges = self.templates[int(turn)]
        if turn:
            card = self.game.cards[group - 1]
            dead = self.flop | (1 << card)
            boards = [dead] + [dead | (1 << r) for r in self.game.cards if r != card]
            reach, raw = self.reach, self.raw(group)
        else:
            boards = [self.flop] + [self.flop | (1 << a) | (1 << b)
                                    for a, b in combinations(self.game.cards, 2)]
            reach = np.array([*self.game.weights[0], *self.game.weights[1]], dtype="<f8")
            raw = self.top
        values = np.empty((len(nodes), 2, self.width), dtype="<f4")
        policy = np.empty(self.tree.units[int(turn)], dtype="<f4")
        actions = np.empty_like(policy)
        arrays = (nodes, edges, self.starts, self.hands, np.array(boards, dtype="<u8"),
                  reach, raw, sums, values, policy, actions)
        status = self.evaluate_bank(*self.game.widths, int(not turn), len(nodes), len(self.starts),
                                    len(raw), *(x.ctypes.data_as(c_void_p) for x in arrays))
        if status:
            raise ValueError("live policy evaluation failed")
        return values.reshape(-1), policy, actions

    def size(self, group, name):
        if name == "values":
            return 2 * self.width * len(self.tree.group if group else self.tree.trunk)
        return self.tree.units[int(bool(group))]

    def read(self, group, name, offset, count):
        plane = ("values", "strategies", "action_ev").index(name)
        if not group:
            if self.trunk is None:
                sums = np.zeros_like(self.reach)
                for i in range(1, len(self.sizes)):
                    bank = self.evaluate(i, sums)
                    for start in self.requested.get(i, ()):
                        self.children[i, start] = bank[0][start:start + 2 * self.width].copy()
                    del bank
                self.trunk = self.evaluate(0, sums)
            data = self.trunk[plane][offset:offset + count]
        elif name == "values" and (group, offset) in self.children:
            data = self.children[group, offset]
        else:
            if group != self.group:
                self.bank = None
                self.bank = self.evaluate(group, np.zeros_like(self.reach))
                self.group = group
            data = self.bank[plane][offset:offset + count]
        result = array("f")
        result.frombytes(data.tobytes())
        return result

    def close(self):
        self.session.__exit__(None, None, None)

    def check_source(self):
        if self.reader.file_identity(self.fp) != self.identity:
            raise ValueError("source changed during live evaluation")


class LiveStudy(StreamStudy):
    def __init__(self, path, digest):
        super().__init__(path, digest, backend=LiveBlocks)

    def _strategy(self, group, i, dead):
        n = self._node(i)
        blocks = self._blocks
        if n.kind != "d":
            return None
        if (group and blocks.group == group) or (not group and blocks.trunk is not None):
            return super()._strategy(group, i, dead)
        if group not in blocks.verified:
            blocks.raw(group)
        return blocks.reader.strategy(blocks.fp, blocks.tree, blocks.bases, group, i,
                                      blocks.tree.group[i - blocks.tree.ntrunk] if group
                                      else blocks.tree.trunk[i])

    def prepare_chance_children(self, path):
        from cuda.worker.game import DECK
        key = self._key(path)
        p = self._position(key)
        if not p.group and self._node(p.index).kind == "c":
            for card in DECK:
                if card not in p.board:
                    child = self._position(key + (card,))
                    offset = (child.index - self._tree.ntrunk) * 2 * self._width
                    self._blocks.requested.setdefault(child.group, set()).add(offset)

    def check_source(self):
        self._blocks.check_source()
`;
