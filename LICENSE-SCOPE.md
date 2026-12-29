# Licensing scope / 许可范围

AskSolver's first-party software, including original application, adapter, skill code, build scripts, tests and engineering documentation, is licensed by the repository owner under the GNU Affero General Public License, version 3 or (at your option) any later version (SPDX: AGPL-3.0-or-later). See [LICENSE](LICENSE). This also covers the owner's corresponding first-party source at the immutable component revisions actually distributed with the application; previous archive identities and third-party terms do not change.

This grant does not relicense material owned by other parties or establish rights in imported works, externally sourced or user-specific ranges, strategy archives, third-party data, trademarks, logos, screenshots, recordings, or other media. Such material remains subject to its own terms; where no license is documented, no additional permission is granted here.

- The historical Postflop Solver compatibility adapter uses the pinned AGPL-3.0-or-later upstream. Its original [license and dependency notices](engines/postflop/THIRD_PARTY.md) remain unmodified. AskSolver-Core's independent CPU/CUDA implementation is distinct from this adapter.
- [PokerKit](engines/rules/THIRD_PARTY.md) is MIT-licensed. JavaScript, Rust, Python, Node, WebView2 and other dependencies retain their respective licenses and notices.
- George Li's [benchmark data](benchmarks/data/georgeli-2026-11-27/NOTICE.md) remains CC BY 4.0 with its original attribution. [Data sourcing](docs/data-sources.md) documents other research evidence and source constraints; it is not an additional data license.
- [Component source pins](components.lock.json) retain the canonical source identity; code from AskSolver-Core and AskSolver-Bot is not assigned a new license by changing a product pin. See each repository's current licensing scope.
- The three original data files for the bundled six-seat practice opponent have specific distribution permission with AskSolver Desktop. See [the source notice](desktop/go/host/SIXMAX-NOTICE.md) or `runtime/SIXMAX-NOTICE.md` in DesktopV1. This does not cover other strategy data.
- The two separately selectable fan-art PNGs in [public/coach-skins](public/coach-skins/NOTICE.txt) retain CC BY-NC-SA 4.0 and their upstream attribution. That license applies only to those images, not to the AGPL software. The default assistant does not depend on these optional images; commercial software distributions may omit them unless separately authorized.
- Compiled CUDA kernels originate from AskSolver-Core's own sources. NVIDIA drivers, libraries and toolkit are not relicensed; obtain separately licensed components from their vendor.

Copyright holders retain their rights. Only permission applicable to owner-controlled work is granted; independent third-party contributions require their own applicable license. Historical source and data provenance records remain historical evidence, not a general grant of redistribution rights. The source-package and application-build paths are described in [CONTRIBUTING.md](CONTRIBUTING.md) and [Windows release instructions](docs/windows-release-updates.md).

中文：本仓库自研程序、适配器、Skill、构建脚本、测试及原创工程文档采用 AGPL-3.0-or-later。第三方代码与数据、授权未明确的范围和解档、品牌名称/图标及媒体素材不因本许可自动重新授权；既有第三方原始许可、署名与历史证据保持不变。
