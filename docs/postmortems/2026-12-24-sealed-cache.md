# PM-002｜密封安装目录被 Python 缓存污染并触发降级

- **发现：** 2026-12-24–25，Windows 已签安装升级后实际练习再冷启；新版本并非始终能保留。
- **状态：** 运行缓存限制及相关封装门禁已修复；每次发布需要自己的最终制品复核。
- **证据：** [密封桌面 after-use 门](../desktop-sealed-practice-gate.md)、[运行时缓存修复 39efc31](https://github.com/tyRant-yun/AskSolver/commit/39efc31e6823788794570e0a40076d3621bc82bb)、[生成缓存封装拒绝修复 725dae2](https://github.com/tyRant-yun/AskSolver/commit/725dae2fbdf89cabefc988918bf08bbd5401bcac)、[更新发布与回退](../windows-release-updates.md)、[v0.3.7 已发行验证范围](../current-status.md)。

## 症状与触发

签名更新可安装，首次启动看似正常；实际练习调用 Python 后，解释器可能在不可变安装载荷下写入 pyc / __pycache__。随后冷启时完整性检查识别未授权文件而拒绝当前载荷。这一安全回退不是签名失效或证明原 ZIP 已损坏。不能把删掉用户文件或禁用安全检查当成修复。

## 根因与旧约束失效

安装载荷是密封集合，而 Python 的默认副产物位置与它冲突。只验证 ZIP 或起一次空应用，不包括首次运行包含的动态子进程。长期状态本应写到独立数据目录，安全防线正确拒绝了未登记文件，问题在运行时违反不可变约束。

## 修复与取舍

启动 Python 时传 -B、PYTHONDONTWRITEBYTECODE=1，helper 在导入 PokerKit 之前设 dont_write_bytecode；[回归测试](../../tests/game/sealed-rules-payload.test.ts) 核对密封文件不变。封装明确拒绝生成缓存，不静默过滤证据；升级器完整性策略保持。这样保留防篡改保障，同时牺牲部分解释器缓存机会。不能把文件集合校验宽松化来绕过错误。

## 预防、验收与后续

受影响部署变化执行真实“旧版启动→签名升级→练习→退出→两次冷启”的全量与差分回读，核对原研究与文件清单；静态封装检测生成缓存是 shift-left 补充，不是整程替代。v0.3.7 的实测范围见版本记录。v0.3.8 的独立 Sandbox WebView2 阻碍及发布例外见 [PM-009](2026-12-25-release-exception.md)，不借用上一版证明。

[索引](README.md)
