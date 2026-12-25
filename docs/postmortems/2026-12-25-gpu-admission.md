# PM-007｜新 GPU 存储路径丢失 OOM 预检测量

- **发现：** 2026-12-25，切换 storage producer/profile 后 GPU 预检显示与拒绝信息回归。
- **状态：** Product PR #153 已合入 `96c39fd0dec48e4cc24e010fb399e6de8892be65`；不是 v0.3.8 标签的制品。
- **证据：** [PR #153](https://github.com/tyRant-yun/AskSolver/pull/153)、[修复 007fdc8](https://github.com/tyRant-yun/AskSolver/commit/007fdc80a50c83e0d5eba8b459dac1f2ba4f7ffc)、[真实路由浏览器验收 fae022f](https://github.com/tyRant-yun/AskSolver/commit/fae022f08271b3df5d1942ad420de95a4c8bc891)、[预检合同](../../contracts/solver/gpu-preflight.ts)。

## 症状与触发

新存档路径接入后，遇到显存不足时用户可能只看到拒绝，无法获得原有 required/available 的可信估计和理解原因。旧准入测试若只断言成功或失败，不能证明失败仍携带有效测量。

## 根因与旧约束失效

新 direct storage 路径改动（包含历史 [1728339](https://github.com/tyRant-yun/AskSolver/commit/1728339466f01ea85fbeaaa738c1f40add100b1e)）继承了不同分支对 worker 的预检解析。把失败 envelope 拒绝当成“没有证据”，或按成功条件解析负准入，丢失本可经输入哈希、layout/storage、CUDA/NVML、reserve 和上限检查认证的测量。0 空闲字节与负净余量是有意义的拒绝证据，不等于可启动。

## 修复与取舍

统一解析/验证正负准入；要求数据字段、身份和 `required > available` 的拒绝关系一致，将净可用下界限制为显示 0，不改变 raw 准入判断。负准入可以展示可信测量，但不得授予 solve。支持并校验多个 storage profile 与实际物理布局，拒绝不可信 reply。不将本地显存 cap 或所需 buffer 误作实际运行峰值；不给自动 CPU spill 或静默缩树。

## 预防、验收与后续

相关主测试 [resident-preflight-measurement.test.ts](../../tests/solver/resident-preflight-measurement.test.ts) 和 [gpu-preflight-route-browser.mts](../../tests/solver/gpu-preflight-route-browser.mts) 检查实际产品授权路由、异常和合法拒绝。此为容量预检、交互与契约验证，不是新 GPU 宽树训练性能或发布包证明。新 storage mode 要同时保留失败语义、资源数值和按钮状态。

[索引](README.md)
