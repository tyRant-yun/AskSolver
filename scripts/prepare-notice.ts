import { readFile, writeFile } from "node:fs/promises";
import { notice } from "../contracts/notices.ts";
import {
  observeDeployed,
  productionPolicy,
  createNoticeDraft,
  type DraftAction,
} from "./notice-operator.ts";
const [mode, output, value, extra] = process.argv.slice(2);
if (
  !output ||
  extra ||
  !["genesis", "refresh", "upsert", "withdraw"].includes(mode) ||
  (mode === "withdraw" || mode === "upsert") !== !!value
)
  throw Error(
    "Use genesis|refresh output.json OR withdraw output.json notice-id OR upsert output.json bilingual-notice.json",
  );
if (productionPolicy.stage === "disabled")
  throw Error("Production notice key has not been provisioned");
const deployed = await observeDeployed(productionPolicy);
const action: DraftAction =
  mode === "genesis" || mode === "refresh"
    ? { kind: mode }
    : mode === "withdraw"
      ? { kind: mode, id: value }
      : {
          kind: "upsert",
          notice: notice.parse(JSON.parse(await readFile(value, "utf8"))),
        };
const draft = createNoticeDraft(productionPolicy, deployed, action);
await writeFile(output, JSON.stringify(draft, null, 2) + "\n", { flag: "wx" });
console.log(
  JSON.stringify({
    generation: draft.generation,
    issuedAt: draft.issuedAt,
    validUntil: draft.validUntil,
    branchHead: deployed.branchHead,
  }),
);
