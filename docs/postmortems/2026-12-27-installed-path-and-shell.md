# PM-026｜安装后的研究模块缺失与官网确认失败

2026-12-27，Windows x64 DesktopV1 0.4.0 发布前验收。两个故障都在安装后的真实入口暴露，其他业务验证仍按各自构建记录。

## 中文长路径使配对实验入口消失

`e7f0fa67927f71033a649fd7ca8f0adee57aa95e` 的随包服务授予计算权限后可见单点锁定，配对能力却为空。含版本摘要的安装根下，普通路径访问 269 字符的 DLL 与 272 字符的清单失败。宿主传入 Windows 扩展路径后，真实路径解析又去掉前缀，使目录比较误拒。

[读取器校验](../../runtime/go-solver-assets.ts) 在 `8a0e8812edfbe87d5d25a96894599f8062f523ad` 将预期路径和解析结果统一为扩展路径。实装后翻牌、转牌和河牌入口恢复，[回归](../../tests/solver/paired-lock-native.ts) 保留重定向和模块变更拒绝。这个问题与 [PM-024 的编码错误](2026-12-26-compact-path-encoding.md) 分开复现。

## 原生迁移遗漏图标和启动反馈

旧版打包器使用 [品牌图标生成器](../../desktop/build-brand-icon.mjs)，[原生开屏](../../desktop/StartupCover.cs) 用暖白底、标志和移动色条显示活动。迁移至 Go 后，校验阶段仍有文字和取消按钮，但 EXE 缺少图标资源，窗口也没有恢复动效。启动成功、授权和退出检查没有覆盖这些可见差异。

[候选构建](../../desktop/go/candidate/README.md) 在签发前嵌入同源多尺寸资源。启动器与宿主共用[开屏](../../desktop/go/launcher/startup/window_windows.go)。实装时检查两个入口的图标、两个时刻的移动色条、实际工作台大小图标和正常退出。

## 选择“是”后无法交给系统浏览器

`56bbe7fc64efa841a8921625f6cf86674c4a02de` 的标准 EXE 在 Windows Sandbox 和普通桌面均出现第二个“未能打开浏览器”弹窗。普通桌面的中文和英文品牌链接均显示正确地址，选择“否”也能保留草稿。只有实际确认才进入故障路径。

在同一桌面分别以 STA、MTA 初始化 COM，分别给 `FindWindowSW` 传桌面标识和空位置。四次都取得活动桌面视图。直接向 `IShellView::GetItemObject(SVGIO_BACKGROUND)` 请求 `IShellFolderViewDual` 均返回 `E_NOINTERFACE`（0x80004002）。改为先取 `IDispatch` 再查询目标接口，四次均能取得 Explorer 的 `IShellDispatch2`。

[窗口实现](../../desktop/go/host/native/window.cc) 仅调整取接口的两步。保留[目标白名单与手势检查](../../desktop/go/host/native/actions.h)、默认否和用户确认。仍由现有 Explorer 启动默认浏览器，避免浏览器随桌面作业关闭。

[现场回归](../field-acceptance.md) 应保留非空草稿，分别取消和确认两个语言入口，检查路由与草稿不变、系统实际收到的两个地址以及产品退出后的浏览器存活。无手势和更改查询参数均不得弹窗或交接。每次重新签发须按最终 EXE 单独核验。
