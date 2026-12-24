import { domainCases, runDomainCase } from "./domain-evaluation.ts";
const args = process.argv.slice(2);
const selected = domainCases.find(
  (c) => c.id === args[args.indexOf("--case") + 1],
);
if (!args.includes("--live")) {
  console.log(
    JSON.stringify(
      domainCases.map(({ id, source, question, expected, forbidden }) => ({
        id,
        source,
        question,
        expected,
        forbidden,
      })),
      null,
      2,
    ),
  );
} else {
  // One explicitly selected case per live invocation. Never read credentials
  // in manifest/replay mode and never load any local model profile.
  if (!selected) throw Error("Select one published fixture with --case <id>.");
  const provider = process.env.ASKSOLVER_EVAL_PROVIDER ?? "openai";
  const model = process.env.ASKSOLVER_EVAL_MODEL;
  const key = process.env.ASKSOLVER_EVAL_API_KEY;
  if ((provider !== "openai" && provider !== "deepseek") || !model || !key)
    throw Error(
      "Explicit provider/model/API key required for live model evaluation.",
    );
  console.log(
    JSON.stringify(
      await runDomainCase(selected, { provider, model, key }, fetch),
      null,
      2,
    ),
  );
}
