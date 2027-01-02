import assert from "node:assert/strict";
import { createHash } from "node:crypto";

// Historical 0.5.3 receipts omit studyId. Only this complete ordered set is
// eligible for the published label. Never bootstrap a pin from exporter input.
const studyId = "5a138a8fcdcc22dc135bb2b346572b49e9834781c6072e8f36abccb36c9ee880";
const gameId = "e46ca34e4dc79a1fa063c12a4fe68b79b5adf3c4b7598787e3f1cddd5b892ba4";
const digest = "d3a6e37237062b5849a867ad14cc0f886d5884abed126180229d042f6f0c6c6e";

export function frozenAstraSource() {
  const hash = createHash("sha256");
  let count = 0;
  return {
    add(name, receipt) {
      assert.equal(receipt.node.gameId, gameId, "Unexpected gameId");
      for (const object of [receipt, receipt.node, receipt.ledger]) {
        for (const key of ["studyId", "archiveSha256", "manifestSha256"]) {
          if (Object.hasOwn(object, key))
            assert.equal(object[key], studyId, "Conflicting " + key);
        }
      }
      hash.update(JSON.stringify([name, receipt]) + "\n");
      count++;
      return studyId;
    },
    verify() {
      assert.equal(count, 404, "Incomplete or extra ASTRA projections");
      assert.equal(hash.digest("hex"), digest, "Unrecognized ASTRA receipt set");
    },
  };
}
