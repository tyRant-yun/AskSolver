# Go 开发与复核

Windows 产品入口为 AskSolver.exe 和应用自有窗口。外部浏览器仅作开发对照。预览的 Node 服务仍持有业务写权。一个数据域只允许一个写入者。

## 按改动选用

- 用 gofmt 统一变动文件，导入区将标准库与项目包分组。导出的类型和函数说明调用者需要知道的并发、所有权和错误语义。缩写统一用 ID、URL、HTTP、CPU 等。避免为格式调整改动无关文件。
- 按能力划分小包。在使用方定义需要的窄接口，优先返回具体类型。先有真实使用场景，再增加抽象。避免照搬其他项目的目录、依赖或全局容器。
- 请求的 context.Context 放在第一个参数，沿调用链传递。区分请求取消、视图换手、任务取消与宿主退出。长期对象只保留其自身生命周期必需的状态，不能缓存调用方的请求上下文。创建带取消的上下文时明确谁调用 cancel。
- 启动 goroutine、子进程、文件和定时器时同时明确退出路径。错误和超时也要释放资源，接管前失败由创建者清理。先停止接收、通知退出，再等待回收。不得把收到取消请求当成进程已退出，也不能在文件发布中途截断事务。
- 错误在有业务含义的边界补充操作信息，需调用者识别的原因用 %w 保留，用 errors.Is 或 errors.As 判断。内部错误不携带原始牌局、访问凭据或明文提示词。界面在边界映射为可操作提示。
- 用公开小样本验证一条真实路径。并发测试用通道或状态事件控制顺序，超时只作保护。按改动运行定向 go test 和 go vet。首次启动、重开、策略可查和 EV/EQ 可查分开记录。

## 参考实现

- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) 的接口、错误、命名和 goroutine 生命周期建议。
- [Contexts and structs](https://go.dev/blog/context-and-structs) 对请求级作用域的解释。检查会话对象是否把上一次请求的取消条件带到了下一次查询。
- [etcd Client.Close](https://github.com/etcd-io/etcd/blob/main/client/v3/client.go) 先发出生命周期取消，再释放下游资源。对照 host 的窗口、管道和 Node 服务的退出顺序。
- [golang.org/x/sync/errgroup](https://github.com/golang/sync/blob/master/errgroup/errgroup.go) 的取消与 Wait。对照 jobs 里必须等子进程退出才能释放资源的边界。仅作设计参考，不引入新依赖。
