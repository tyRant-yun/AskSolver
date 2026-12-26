# PM-024｜中文工作区下 Compact CPU 预检找不到路径

2026-12-26（UTC+8）。本地临时签名 Windows 候选 `05c2085fb872d95ccc1cd8be6456638b415730e5`。已复现编码错误。与 PM-016 的 DLL 长路径问题分别处理，未动全局语言或路径设置。

## 触发与对照

通过实际 CEF 窗口授权本地研究计算，由随包 MCP 对公开河牌 Ac 9h 7d 4s 2c 做 CPU 预检。两线程、四轮上限、15 节点。相同六件安装附件、同一账户和同一输入，两个隔离根的末段同为两个字符。

- “合成”目录的范围预览通过，求解预览报 `WORKER_ERROR / WinError 3`，落到临时路径时文字已变成“鍚堟垚”，尚未训练。
- “ab”目录能完成，相同根和 250 cbb 下注分支共 22 个组合行与既有对照一致。同源对照漏过的零权益比值见 [PM-025](2026-12-26-zero-equity-ratio.md)。界面可读下注 2.50 bb、加到 6.25 bb。两个目录的既有研究数不同，故另用专门的管道实验核实因果。
- 四次关闭后签名目录摘要一致，进程观察未见编译。即便同机 GPU 保存和恢复均成功，也没有经过这条 CPU 文本输入通道。

## Know Why · 传给文件系统的字符串已经变了

[Compact 适配器](../../runtime/engines/compact-trial.ts) 用 `-I -B` 启动随包 Python，Node 的 stdin 写入 JSON 字符串时发送 UTF-8 字节。[固定桥接程序](../../desktop/compact-entry.py) 使用 `json.load(sys.stdin)`，管道在该机的默认文本解码实测为 GBK。把“合成”的 UTF-8 字节按 CP936 解码正好产生相同乱码。ASCII 字符在两种编码中一致，开发目录或只校验文件存在时看不出来。显式 UTF-8 对照中隔离仍开启，流编码为 utf-8。`-I` 下不能依赖外层 Python 环境变量。

## Know How · 在进程边界验证往返

固定同一载荷和隔离参数，在启动适配处明确文本协议。对 ASCII、中文与超出本地代码页的字符各跑小档预检、开算、写出与重开。确认实际目录、策略及数值回执，再中断保存、保留原生源并验证免重训恢复。应用层还须重跑修正后的同一签名候选，不能把“改到英文目录能工作”当作修复。

相邻的旧非 policy 锁定脚本也经文本 stdin 接收输出路径，仅据此登记复查风险，未复现该入口。当前策略锁定 [policy_lock_cli](https://github.com/tyRant-yun/AskSolver-Core/blob/d950690da043c999e5c6b182f7d1a387fee853f9/study/policy_lock_cli.py#L41) 取二进制流，不能把两者混为同一故障。

### 修复后的证据边界

产品 `2af638c` 经 `7c24641` 进入集成树。统一启动参数为 `-I -B -X utf8`，明确输入与诊断流的 UTF-8 编码。原有摘要和错误判断保留。用含 compact 和 compact-entry.py 的正式组件副本设置 TEST_COMPACT_ROOT，执行 `node --import tsx --test tests/solver/compact-worker-encoding.test.ts`。该用例及另八项保存、诊断回归共 9 项通过。三组语言目录得到同一档。另在冻结源落盘后打断登记，重启服务通过 resume-frozen 验证 15 节点、四轮、来源身份和双席可读，待恢复记录清空。上述是隔离业务服务的实组件验证，修后正式安装根仍待验。
