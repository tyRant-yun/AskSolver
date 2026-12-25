# Local Agent development trace (opt-in)

This is a **developer-only, local inspection tool**, not the product's evidence or analytics system. It records what the research Agent actually requested of its provider and which tool replies it prepared for the next request. It is off by default. No chargeable model calls are added, and no trace is transmitted or placed inside a signed installation or a study archive. The existing evidence hashes, verified facts and ordinary timing summaries remain separate.

## Enable, inspect, and disable

Start from a PowerShell window with the running AskSolver app or development runtime already closed.

```powershell
$env:ASKSOLVER_AGENT_DEV_TRACE = '1'
# Start the AskSolver executable from this window, or run the development runtime.
npm run dev
```

For the packaged Windows product, launch the normal signed executable from the same window instead of running the development command. The process-scoped environment is inherited by the local runtime. The normal current compact desktop data folder is:

```powershell
$workspace = Join-Path $env:LOCALAPPDATA 'Riverline\CpuS3Trial\independent-original-hu-cpu-desktop'
```

The previous Riverline path spelling is retained by the product's data-location contract. For a source checkout's default local runtime use its `.data/riverline-s1/local` workspace or the explicitly configured local workspace. On a separate candidate profile use that candidate's data directory, not the production one. The model settings panel shows a bilingual local-data warning only when the environment flag is on. Merely opening settings or generating a local shortcut answer does not create a trace.

Each recorded research turn writes one `agent-dev-traces/turn-<turn-id>-<time>-<random>.jsonl` file under that workspace. To print metadata or open the folder from a source checkout:

```powershell
node --import tsx scripts/agent-dev-traces.mjs status $workspace
node --import tsx scripts/agent-dev-traces.mjs open $workspace
```

Turn the feature off by closing the app, removing the variable from the launching shell and reopening normally:

```powershell
Remove-Item Env:ASKSOLVER_AGENT_DEV_TRACE -ErrorAction SilentlyContinue
```

Disabling does not immediately erase previous records. Close the app before manually clearing them:

```powershell
node --import tsx scripts/agent-dev-traces.mjs clear $workspace
```

The command deliberately removes only this feature's own recognized trace files, not other workspace files. A new turn also rotates old trace files. Startup removes expired trace-file metadata matches whether tracing is enabled or disabled; when the app is closed there is no background process to run retention.

## Format and interpretation

Each JSON line has the trace schema version, turn ID, timestamp, and an event:

- **turn-start:** selected and effective reasoning effort, provider and model; no credentials or endpoint.
- **provider-request:** real attempted request round, synthesis flag, bytes, message count, output budget, deadline, and references to previously prepared tool replies actually included in its outbound message collection. A local attempt is not proof of network delivery; a subsequent response records HTTP status and transport.
- **provider-response:** actual public provider text (not necessarily the final rendered answer), provider stop reason when available, usage and elapsed time. A malformed or interrupted stream is explicitly partial; a body that was not safely decoded does not become fabricated text.
- **tool-call:** actual returned name, call ID and arguments as text. Unchanged values preserve the original JSON spacing and order.
- **tool-reply-prepared:** the exact encoded reply the Agent adds to its model-message history, not the raw service implementation object. Correlate its call ID and round/index with `includedToolReplies` in a later provider request. A cancelled turn may have a prepared reply that was never sent. Cached, rejected, failed and executed calls are distinguished.
- **tool-disposition:** a model tool call that could not be executed or for which no output was prepared.
- **turn-error / turn-end:** error/cancellation and final engine outcome, stop category and request/work counts. A process crash may leave the last trace line before a terminal event; this is not a verified completion.

Unless redacted or truncated, captured tool arguments and reply text are the actual original strings. Every text capture reports `originalBytes`, `retainedBytes`, and `representation` (`original`, `redacted`, `prefix`, or `omitted`). A truncated JSON prefix is not a complete parseable object, and a redacted value may be reserialized. The initial user messages, prior conversation, raw request body, raw HTTP headers, internal system/developer prompt, private model reasoning and encrypted continuation are not logged. Sensitive names, credential contents and common credential patterns are filtered in parsed nested values and malformed text; accidental private/internal prompt echoes are withheld. The file sink additionally permits only known event fields and accepts text payloads only when produced by its own sanitizer, preventing accidental raw response dumps from bypassing those checks. Unknown private data cannot be recognized infallibly: **treat local trace files as sensitive**, since sanitized analysis text can still reveal private study ranges, hands, and questions. Do not share these files or add them to Git. Their folder is excluded from Git.

Default limits: 32 KiB per retained text, 1 MiB per turn, 12 recent files (at most 12 MiB total), 7 days retention, and bounded event count. When the content budget fills, a marker records the limit and remaining space is reserved for round metadata and terminal state. Disk/serialization/debug failures cannot change an Agent response. Enabled mode adds local sanitization and file I/O, so ordinary performance measurements should use the default off mode. Developer trace is for researching behavior, not proof of GTO correctness or evidence that a tool succeeded.

## Test and scope

`node --import tsx --test tests/solver/agent-dev-trace.test.ts` runs real research Agent loops with controlled in-process fake provider replies (no network, paid calls, solver or user configuration). It covers multiple rounds, exact outgoing tool reply strings, secret injection, hidden/private echoes, no-op when disabled, cancellation, provider errors, partial streaming text, turn isolation, bounded storage and trace I/O failure.

The same test runs through the actual authenticated embedded-Agent HTTP route with an isolated loopback-compatible fake provider, verifying the off/on runtime wiring. After building, `node --import tsx scripts/check-agent-dev-trace-ui.mjs <fresh-evidence-directory>` renders both locales, enabled and disabled, and checks that opening model settings alone creates no trace.

This records the embedded research Agent pipeline. The actual provider API connection-test probe, local shortcut answers, pre-read work not requested by the model, and external CLI/MCP calls are intentionally not represented as model rounds.

The intended next harness investigation is a versioned, bounded matrix-level read: compare repeated per-combo calls against a typed node/seat/action matrix response using real trace request counts, payload sizes, tool failures and latency. Design coverage, authentication and pagination separately; never interpret missing combos as zero or replace an actual Solver result with speculation. **No matrix tool or default retrieval change is implemented in this patch.**
