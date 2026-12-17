# Resident GPU trial in the HU study editor

This opt-in path reads the existing editor's two weighted ranges, public cards, chip amounts and per-seat street menus. It is **not** a CPU job with acceleration, a complete StudyBundle, a strength benchmark or a distribution release. The product's CPU launcher, fixed reference and existing archive types are unchanged.

## Which game is being solved?

Use a no-rake HU flop with equal effective stacks. The UI asks for fixed rounds (1–512) and a GPU limit (1–10240 MiB), reusing only the time limit from the normal solve budget. One big blind is 100 cbb; the minimum bet is 1 bb. Select zero or one ordinary raise per street. At matched SPR ≤ 1.5 the resident profile independently offers an all-in. The algorithm is alternating CFR+ with linearly weighted averages. The default is FP32. A successful result is not a convergence certificate.

## Local Windows verification

Build from the exact [worker source](https://github.com/tyRant-yun/riverline-solver/tree/5ea7da55b22f8fcb798d9fd50eca5e739417bb5f/cuda/worker) in a separate, trusted installation. Use the documented Windows x64 Python, GCC build and NVIDIA driver with NVML. Do not point at a user-submitted archive or an unreviewed checkout. The launcher must set an independently verified build digest for the eight runtime Python modules, PTX and native DLL. No interpreter or installation path comes from browser traffic.

1. Run `npm run build` and `node --import tsx --test tests/solver/resident-flop.test.ts`. The GPU test is intentionally skipped unless all three environment variables below are configured.
2. For a bounded **real hardware** smoke test set `RIVERLINE_TEST_PYTHON` and `RIVERLINE_TEST_CUDA` to absolute paths to python.exe and worker.py. Set `RIVERLINE_TEST_BUILD` to the trusted worker build SHA-256 from the deployment inventory. Re-run the test and run `node scripts/solver-resident-browser.mjs` from the product checkout. The script starts a production Vite build via the real server, not a mock route. It writes private receipts and screenshots in a fresh OS temporary workspace.
3. For manual local review only: `npm start -- --resident-flop-config ABSOLUTE_CONFIG_PATH`. The UTF-8 config contains exactly `python`, `worker`, `buildSha256` as above. Open `/solver/real?new=1`, configure both ranges and menus, then select **GPU 试算 · Beta**. No flag means the feature stays off. The signed desktop distribution does not accept this local preview switch.

## Acceptance and limitations

The browser script uses 8♥ 7♦ 2♣, 20 bb pot and 90 bb stacks; two OOP and three IP weighted combinations; flop 33/75%, turn 50/75%, river OOP 33/75% and IP 75/100%; one 60% raise per street. It rejects 400 MiB without a CPU job or archive, accepts 1024 MiB for four rounds, verifies the 25% combo, rejects an incorrect manifest, reloads the browser, reopens the archive and checks both check-through streets and a bet/raise. This proves plumbing only. A wide game must independently pass admission and timing on the target GPU.

The server checks the input digest, both memory reports with 512 MiB reserve and 384 MiB runtime margin, device identity, worker identity, sampled residency, policy integrity and reopened manifest. WDDM samples cannot exclude between-sample migration. The archive contains raw ranges. Keep it private. Its local browser bookmark binds the last success to the archive ID and manifest on this origin. The UI reports only strategy, self-reach and path probability. Per-hand EV/EQ, a full report, cancellation controls, archive indexing and fast persistent read sessions are not implemented by this trial. Each page currently opens a fresh validated reader. Do not advertise production readiness or enable this from a public download until these gaps, clean-machine dependency checks and redistribution review are addressed.

## Desktop staging (internal verification only)

The current optional build input is `-ResidentSolverSource <absolute-git-checkout>` on `desktop/build-independent-cpu.ps1`. The clean product commit, official GitHub main, CPU deployment, browser tests and payload checks remain mandatory. The source checkout must contain the pinned 5ea7da55 worker object. The stage reads exact source bytes with Git, compiles the one DLL with x64 Python and g++, checks its PE imports, and records the per-build hashes in `gpu/resident-manifest.json`. The runtime bundle embeds the manifest and worker build pins. Corrupt/missing pinned payloads stop startup. CPU-only staging without this option remains available.

This build does not include Python, the CUDA toolkit, drivers or private training files. The optional GPU feature requires an existing registered 64-bit CPython 3.11–3.14 with a verified Python Software Foundation interpreter signature, a trusted local standard library and a Windows NVIDIA driver with CUDA and NVML. If discovery fails, the CPU workflow remains available and the editor explains which optional dependency is missing. Each explicit GPU request still checks device resources separately. The executable signature does not validate local standard-library files. Test clean Windows and driver coverage before distribution.

Storage is FP32 throughout this profile: each strategy cell has regret and average-state storage in memory. The policy region of each archive contains only average strategy accumulators (one FP32 bank, not FP16); metadata and checksums are separate. Files contain weighted private ranges. Do not bundle any trial outputs.

## River-only half-width option

The trusted worker exposes an explicit **河牌均策半宽** option, off by default.
Only the river average-policy bank uses binary16 on-device; regrets, other
streets and arithmetic stay FP32. This mode uses fixed 1–256 rounds and
does not shrink the existing FP32 policy archive. No CPU or precision fallback.
Preflight, solve, and reopened manifests agree on the selected mode and
resident table bytes. The archive's recorded mode is shown on reopen.
A local development config for the exact reviewed worker sets
`riverBinary16: true`; omit it for FP32-only compatibility. Packaged builds
declare the capability only after the pinned worker inventory is verified.
