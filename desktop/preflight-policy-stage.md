# Windows 策略存档依赖预演

在切换 [桌面双 pin](../docs/desktop-solver-upgrades.md) 前，使用已审查的 Core 提交做一次离线主机检查。脚本会执行该提交的构建和 Python 代码，只使用可信源码。需要 Windows x64、Node 24 和项目现有依赖、Git、Rust 1.85.1 MSVC 离线缓存、Python、MinGW g++ 与 objdump。Resident DLL 的导入限于 kernel32 和 msvcrt。把匹配的 MinGW 放在当前终端 PATH 首位。离线目录须备齐 [Compact 脚本](stage-compact-trial.ps1) 列出的原名 Python ZIP 和三个 wheel，脚本会核对摘要。

在 Product 根目录运行。$Core 是 Core 仓目录，$Revision 是完整的 40 位提交号，$ExpectedStudy 是独立确认的 64 位 Study SHA-256，$Archives 是离线目录。先核对候选来源和下列第一条命令输出，保留独立的预期值。

```powershell
node desktop/pin-resident.mjs $Core $Revision
node --import tsx desktop/preflight-policy-stage.mjs $Core $Revision $ExpectedStudy $Archives
```

- 先用 [能力台账检查](../scripts/check-capability-ledger.mjs) 核对当前 reviewedPins、reviewedStudy 与运行时声明。候选来自 Git 提交的跟踪内容。给同一提交传入另一版本的不同摘要，应在构建前以 `Candidate Study digest mismatch` 失败。
- 仅在随机临时目录生成候选合同，复用 Compact 和 [Resident](stage-resident.mjs) 的实际复制、编译、握手与清单检查。用 [Product 校验函数](../runtime/engines/storage-target-binding.ts) 核对能力依赖。两次导入分进程使用打包的 Python，检查 CPU 三街及河牌锁定和窗口、GPU 翻牌保存与恢复入口、双方策略读取和混合求值入口。不会调用求解或初始化 CUDA。
- 成功输出中 `reviewed` 保留当前已审来源，`candidate` 表示本次预演，`files` 是各自存储能力清单项数。临时目录在退出时清理。预演不覆盖实际存档行为、整包封装、安装、签名、冷启动或发布。变更 Core 后用真实提交和重核的摘要再验，按升级流程分别审查双 pin、reviewedPins、reviewedStudy 和能力范围。
