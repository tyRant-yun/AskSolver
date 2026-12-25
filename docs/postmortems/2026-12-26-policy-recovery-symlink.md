# PM-013｜策略恢复目标的符号链接越过库边界

- **发现时间 / 范围：** 2026-12-25–26，新 GPU native policy writer 与 lease resume 代码审查。影响是候选保存可能写到预期信任目录之外；并非已发布0.3.8的真实生产安全事故。
- **状态：** 公开合成输入实有反例，修复候选已验证；正式Core合入、Windows安装与文件系统边界门独立待验。
- **证据与版本：** Core候选 `9f0611c5fb5da7125436c6c0d2e283b7ec4d36d9`，tree `2dba9bf32dd391fe86b2915ea14e1a0678ba3985`，前一提交2e629ca。实际 OS 符号链接复现与 regression `study/test_gpu_policy_frozen.py::test_recovery_no_clobber_and_no_leaf_symlink_escape`。候选未进入正式发行，不提供不保证存在的远端链接。测试仅创建隔离目录、合成源与标记文件，没有受影响用户数据。

## 症状与触发

目标目录中已有一个 dangling link，指向信任目录外一个尚未存在的同后缀文件。旧 writer 把路径整体 resolve，再基于解析后的目标执行创建；逻辑上“原目标未存在”变成了“外部目的文件未存在”，未知的链接被当成合法新目标。合成复现中外部标记路径实际被创建。常规合法路径、普通已存在文件的检查会绿，无法涵盖该场景；已有普通链接、别名源与lease也需要同一边界。

## Know Why｜旧约束为何失效

目录身份与路径末端的**存在性**是不同属性。对完整路径求 canonical path 会追踪末端链接；如果先 resolve，再检查 exists 或扩展名，即使验证了输入 manifest、SHA 和工作目录，也不能证明创建发生在原信任目录内。先验条件之间存在“路径解析→检查→打开→发布”时序，验证应当持续绑定已打开的源身份及创建目标。普通文件用例和只验证哈希没有覆盖特殊文件与 recovery。

## Know How｜修复和取舍

Core `study/gpu_policy_frozen.py`：`_canonical_leaf` 只解析可信的父目录，末端保持原字面路径；`_new_target` 用 `lexists` 拒绝所有既有目标（包括悬空链接），且 output/source 必须同一受信目录。通过 `lstat`/regular-file检查拒绝符号链接的源或lease，与打开句柄联合核对 dev/inode/extent/mtime及各自稳定的ctime；在读取/导出/终检持续确认身份，独占创建/发布。不将已存在目标自动删除以便重试。Windows path 与 CRT handle 的 ctime语义存在差异，故不直接将两者不同定义的ctime作等值证据。

回归把 fresh与resume走同样的反例：目录外目标，普通存在目标，dangling/指向既存外部文件的链接，native/lease别名以及密封后源被链接替换。断言外部标记与原源SHA、lease SHA不变，合法同目录重新恢复仍可全策略验证。它是实际文件系统测试，不是mock path；如果平台不具备创建链接权限，测试明确skip，不能记为该平台通过。

## 防复发与边界

将过去合成失败写成真实负测试；持续检查 producer/source lease+Product catalog事务的接缝，新格式的源必须在 durable publish+catalog acknowledgement 后才允许退休。产品侧的事务故障测试覆盖未知目标、取消、崩溃、同大小不同身份；目录符号链接反例则由Core实际文件系统用例覆盖。参见[预发布矩阵](../research/policy-only-pre-release-review.md) G4/G5 与 [存储退役](../design/strategy-writer-retirement.md)。
该修复不是抵抗任意恶意同权限进程的完整 sandbox；没有证据表明已发生用户数据外泄或正式安装被利用，也未证明 Windows 所有 reparse-point 或物理断电场景。生产测试应确保目标文件系统支持无覆盖发布，并在不支持时保留源、显式拒绝。

[索引](README.md)
