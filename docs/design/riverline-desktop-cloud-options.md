# Riverline 桌面与云端形态备忘（暂不实施）

- 目标：双击启动的 Windows 产品，不强制内部只有一个 EXE。先验证桌面壳/安装包复用 React + 当前后台 + Rust；后续若有理由迁移，Go 可用 go:embed 嵌入 React，Wails/WebView2 或本机浏览器承载 UI，Go 负责作业与进程管理。第一版不要改写 Rust 算法或 CUDA kernel。
- 云端共用同一套研究界面和业务行为，将执行端做成可替换后端：本地仍离线；云端使用认证后的 Go API、Postgres 作业租约、独立 CPU/GPU worker、私有对象存储和按节点分页。冻结输入标明范围、树、抽水、版本和质量；幂等提交，旧 worker 不覆盖新结果，取消与恢复必须显式。
- 先做容器化单机 CPU 路径并验双用户隔离、重试、取消、崩溃恢复；测通后才接常驻 GPU 节点；真正需要多 GPU 调度再考虑 Kubernetes。不直接对外暴露 localhost API，不自动上传牌谱或本地私有策略。
- 当前只记录：不改技术栈、不立项迁移、不部署、不采购云资源。优先完成 HU 样式验收、真实归因和聚合，以及已有 CUDA 同口径实验。

资料：[Go embed](https://pkg.go.dev/embed)、[Wails](https://v2.wails.io/docs/gettingstarted/installation/)、[CUDA Driver API](https://docs.nvidia.com/cuda/cuda-driver-api/cuda_driver_api/group__CUDA__MODULE.html)、[PostgreSQL SELECT](https://www.postgresql.org/docs/current/sql-select.html)、[Kubernetes GPU 调度](https://kubernetes.io/docs/tasks/manage-gpus/scheduling-gpus/)。