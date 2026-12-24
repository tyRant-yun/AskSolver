# Resident GPU trial in the HU study editor

## Mainline worker integration

| Step | Previous adapter | New acceptance |
| --- | --- | --- |
| Windows staging | CFR+ with optional river half storage | Stage the pinned mainline FP32 worker including discount and all PTX. Keep legacy installs separate. |
| Study editor | Fixed round count | Choose CFR+ or DCFR, set an optional GPU half NashConv target in percent of root pot and see the actual stop reason. |
| Local runtime | Only fixed CFR+ receipts | Verify resource admission, algorithm, checkpoint history, manifest and reopened policy. Reject mismatches and exercise weighted flop through river in the browser. |

The ART8 G6 kernels belong to a separate benchmark harness. This integration uses the general no-rake CUDA worker and makes no ART8 performance claim.

This opt-in path reads the existing editor's two weighted ranges, public cards, chip amounts and per-seat street menus. It produces a local GPU policy archive. The product's CPU launcher, fixed reference and existing archive types are unchanged.

## Which game is being solved?

Use a no-rake HU flop with equal effective stacks. The UI asks for a round limit (1–512 for CFR+, 1–4096 for DCFR) and a GPU limit (1–10240 MiB), reusing only the time limit from the normal solve budget. One big blind is 100 cbb; the minimum bet is 1 bb. Select zero or one ordinary raise per street. At matched SPR ≤ 1.5 the resident profile independently offers an all-in. The default is alternating CFR+ with linear averaging. Optional DCFR uses (1.5, 0, 2). Both use FP32. The memory estimate runs the worker's plan command without CUDA. It includes the runtime margin. Preflight additionally reserves 512 MiB from device free memory.

Leave the GPU target empty for fixed rounds. An explicit target is half NashConv in percent of root pot. For example, 0.05 means 0.05%. The worker checks every max(25, ceil(limit / 64)) rounds and at the limit. The first nonnegative value at or below the target ends training. The CPU budget target is separate. The GPU report does not independently certify convergence.

## Local Windows verification

Build from the exact [worker source](https://github.com/tyRant-yun/riverline-solver/tree/7dbd00d9b3b5e1361b195c8666ae214003ea6a2b/cuda/worker) in a separate, trusted installation. Use the documented Windows x64 Python, GCC build and NVIDIA driver with NVML. Do not point at a user-submitted archive or an unreviewed checkout. The launcher must set an independently verified build digest for the nine runtime Python modules, PTX and native DLL. No interpreter or installation path comes from browser traffic.

1. Run `npm run build` and `node --import tsx --test tests/solver/resident-flop.test.ts`. The hardware test is opt-in.
2. For a bounded **real hardware** smoke test set `RIVERLINE_TEST_PYTHON` and `RIVERLINE_TEST_CUDA` to absolute paths to python.exe and worker.py. Set `RIVERLINE_TEST_BUILD` to the trusted worker build SHA-256 from the deployment inventory. Set `RIVERLINE_TEST_CUDA_SOURCE` to the full mainlineWorkerSource value from `contracts/solver/resident-worker-pin.ts`. Re-run the test and run `node scripts/solver-resident-browser.mjs` from the product checkout. The script starts a production Vite build via the real server, not a mock route. It writes private receipts and screenshots in a fresh OS temporary workspace.
3. For manual local review only: `npm start -- --resident-flop-config ABSOLUTE_CONFIG_PATH`. The UTF-8 config contains exactly `python`, `worker`, `buildSha256` and `sourceCommit` matching the four environment values above. Open `/solver/real?new=1`, configure both ranges and menus, then select **GPU 试算 · Beta**. No flag means the feature stays off. The signed desktop distribution does not accept this local preview switch.

## Acceptance and limitations

The browser script uses 8♥ 7♦ 2♣, 20 bb pot and 90 bb stacks; two OOP and three IP weighted combinations; flop 33/75%, turn 50/75%, river OOP 33/75% and IP 75/100%; one 60% raise per street. It rejects 400 MiB without a CPU job or archive, accepts 1024 MiB for four rounds, verifies the 25% combo, rejects an incorrect manifest, reloads the browser, reopens the archive and checks both check-through streets and a bet/raise. This proves plumbing only. A wide game must independently pass admission and timing on the target GPU.

The server checks the input digest, both memory reports with 512 MiB reserve and 384 MiB runtime margin, device identity, worker identity, sampled residency, policy integrity and reopened manifest. WDDM samples cannot exclude between-sample migration. The archive contains raw ranges. Keep it private. Its local browser bookmark binds the last success to the archive ID and manifest on this origin. The UI reports strategy, self-reach, path probability and GPU checkpoint status. Per-hand EV/EQ, a full report, cancellation controls, archive indexing and fast persistent read sessions are not implemented by this trial. Each page currently opens a fresh validated reader. Do not advertise production readiness or enable this from a public download until these gaps, clean-machine dependency checks and redistribution review are addressed.

## Desktop staging (internal verification only)

The current optional build input is `-ResidentSolverSource <absolute-git-checkout>` on `desktop/build-independent-cpu.ps1`. The clean product commit, official GitHub main, CPU deployment, browser tests and payload checks remain mandatory. The source checkout must contain the pinned 7dbd00d9 worker object. The stage reads exact source bytes with Git, compiles the one DLL with x64 Python and g++, checks its PE imports, and records the per-build hashes in `gpu/resident-manifest.json`. The runtime bundle embeds the manifest and worker build pins. Corrupt/missing pinned payloads stop startup. CPU-only staging without this option remains available.

This build does not include Python, the CUDA toolkit, drivers or private training files. The optional GPU feature requires an existing registered 64-bit CPython 3.11–3.14 with a verified Python Software Foundation interpreter signature, a trusted local standard library and a Windows NVIDIA driver with CUDA and NVML. If discovery fails, the CPU workflow remains available and the editor explains which optional dependency is missing. Each explicit GPU request still checks device resources separately. The executable signature does not validate local standard-library files. Test clean Windows and driver coverage before distribution.

Storage is FP32 throughout this profile: each strategy cell has regret and average-state storage in memory. The policy region of each archive contains only average strategy accumulators (one FP32 bank, not FP16); metadata and checksums are separate. Files contain weighted private ranges. Do not bundle any trial outputs.

## Development verification

The Windows hardware run covered a rejected budget, fixed CFR+, DCFR early stopping, validated reopening and navigation to both later streets. The full-size local case also passed GPU admission and reopened with its original menus. No independent convergence check was run. The local UCRT64 compiler produced Windows CRT imports outside the desktop distribution allowlist. The desktop gate correctly stopped staging. This candidate covers the local development service only.

## Legacy river-only half-width option

The legacy pinned build 5ea7da55 omits `sourceCommit` in the local development config and exposes an explicit **河牌均策半宽** option, off by default.
Only the river average-policy bank uses binary16 on-device; regrets, other
streets and arithmetic stay FP32. This mode uses fixed 1–256 rounds and
does not shrink the existing FP32 policy archive. No CPU or precision fallback.
Preflight, solve, and reopened manifests agree on the selected mode and
resident table bytes. The archive's recorded mode is shown on reopen.
A local development config for the exact reviewed worker sets
`riverBinary16: true`; omit it for FP32-only compatibility. Packaged builds
declare the capability only after the pinned worker inventory is verified.

### GPU 新建研究的保存方式

正式桌面、当前局面、DCFR 组合显示四种输出。Full 保持原生直接写档；RLP 仅保存训练策略。Standard / Compact 先生成冻结 RLP 并读回，随后使用同一份策略、同一套行动和河牌，在 CPU 上转存独立 S3 研究并登记。不会再训练一次。标准和精简的河牌策略会量化；EV/EQ 从该独立研究读取，原策略的质量分数不继承到量化档。预检表展示的是 GPU 和原始策略预算，不是最终压缩档容量保证。

- 训练完成但归档不成功：原策略仍保留。重试转存或在研究库找到相同来源、同一牌面的 GPU 策略源。首次选择的标准/精简模式随冻结输入记录，重启后默认选回。不要重新点“开始分析并保存”来重试归档。
- 已登记但工作台首次打开失败：直接打开已保存研究，不重新编码。
- 拆包或升级时若只更新前端、未更新服务端，界面不会展示新模式。旧 Full 及训练 E6M9/FP32 的设置不变。

定向回归入口：`tests/solver/resident-flop.test.ts`（命令准入），`tests/solver/resident-archive.test.ts`（来源绑定、阶段、登记、恢复偏好）。应在正式产品里从初始界面验收，不以已有档手动转存测试代替。
