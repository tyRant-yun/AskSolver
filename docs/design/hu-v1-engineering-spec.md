# Riverline HU V1：需求、领域模型与验收

本文是产品仓的维护入口，不是发布公告。它回答三件事：用户完成什么任务、约束由谁负责、怎么判断改动能否上线。设计取舍见[产品决策](solver-product-decisions-2026-12-09.md)，实现说明见[架构](../architecture.md)，不在这里重复历史方案。

## 1. 需求与非目标

主要用户是想在本机复盘和研究单挑德州的学习者。核心交付不是展示一份策略表，而是让用户能从一个自定义局面得到**可解释、可保存、可重开**的结果。练习、报告等入口服务于这个任务，不应让用户为了恢复已有研究而重算。

| ID | 首版验收要求 | 用什么证明 |
| --- | --- | --- |
| R1 | 创建 HU 研究：牌面、初始底池、有效后手、双侧物理组合权重及分街行动菜单明确。拒绝冲突或无法支持的输入，不静默改树。 | 合法输入能预检；牌面冲突、过预算、非法菜单有明确原因；预检不启动真正求解。见[产品解算用例](../../tests/journeys/real-solver.spec.ts)。 |
| R2 | 提交后可观察进度、取消和重试。重试创建新尝试并绑定原规格，不覆盖此前结果；失败、取消和超时不得伪装成成功。 | 在干净 Win64 上用发布字节验证：开始迭代→取消，无成功解；同规格重试；超时明确失败；超预算先拒绝；随后另一局能成功。组件层见[进程测试](../../tests/solver/process.test.ts)。 |
| R3 | 在同一份解上按行动和公共牌切节点，展示行动频率、范围、可用 EV/EQ。动作标签、行动者、筹码单位一致，区分被阻断、不在输入、不可达和零频率。 | 同一根与子节点用真实工件查询，[节点导航用例](../../tests/journeys/research-navigation.spec.ts)覆盖交互；牌力分类与具体花色组合不得混用。缺指标就明确不可用。 |
| R4 | 保存研究，关闭后重开可读同一份结果，不自动重算；下次编辑生成新规格，不改旧快照。 | 在相同安装包下核对重开后的工作区、输入指纹、结果引用、抽样节点数据；损坏或不兼容的文件明确拒绝，见[工件测试](../../tests/solver/file-artifact.test.ts)和[研究库测试](../../tests/solver/study-library.test.ts)。 |
| R5 | 首版交付为 Win11 x64 离线 CPU 桌面体验，不依赖用户另装开发工具或另下 Solver；本机数据不因升级或失败被覆盖。 | 对实际发布 SHA 在干净隔离环境验启动、正常退出、本地恢复；实际安装范围与依赖声明一致。已验证候选不等于已发布，技术通过不替代分发权审查。 |

**暂不作为首版承诺**：多人、通用 GPU、自研内核全面替换、Win10/ARM64、第三方策略树自动导入。候选或实验能力在各自验收路径记录，不列成已上线功能。低于精度目标但合同允许保存的完整结果，只能明示为“未达目标”，不能用失败状态或部分工件冒充。

## 2. 领域模型（概念类图）

这张图描述 TypeScript 记录和引用边界，不要求用继承或类层次重写代码。实现以 [分析领域类型](../../src/modules/analysis/real-domain.ts) 和 [研究库](../../src/modules/analysis/study-library.ts) 为准。

```mermaid
classDiagram
  class RealCase {
    board
    pot
    stack
    rangeRefs
    treeOrStreetMenus
  }
  class RealSpec {
    inputHash
    treeHash
    algorithm
    targetNashConvPotFraction
  }
  class RealJob {
    attempt
    status
    iterations
    resultRef
  }
  class RealSolution {
    quality
    nativeRef
    summaryRef
    metricDefinition
  }
  class StudyRecord {
    draft
    caseRef
    jobId
  }
  RealCase "1" <-- "0..*" RealSpec : pins input
  RealSpec "1" <-- "0..*" RealJob : pins spec
  RealSpec "1" <-- "0..*" RealSolution : pins spec
  RealJob "1" --> "0..1" RealSolution : result
  StudyRecord "0..*" --> "0..1" RealJob : reopens
```

**关键不变量**：局面版本、输入范围、树规则与规格绑定；作业代表一次执行，结果代表校验后可查询的快照。节点、视图和筛选是查询状态，不改变求解输入。组合权重、节点到达率、行动混合频率、权益以及 EV 是不同量；输入权重、金额（centibb 与 bb）与精度（half NashConv、NashConv 和根池比例）必须在适配时明确转换。

## 3. 首次解算与重开（时序图）

```mermaid
sequenceDiagram
  actor U as 用户
  participant W as 研究工作台
  participant P as 产品运行时
  participant E as Solver 组件
  participant D as 本地研究与解工件
  U->>W: 配置局面和双侧范围
  W->>P: 固化规格并请求预检
  P->>E: 估树和资源
  alt 不可解
    P-->>W: 返回原因，不启动作业
  else 可解
    W->>P: 提交作业
    P->>E: 按固定规格执行
    E-->>P: 进度及最终结果或失败
    alt 结果通过工件验证
      P->>D: 持久化可查询结果
      W->>P: 查询节点和组合
      P-->>W: 返回经过适配的节点页
      U->>W: 保存，随后重开
      W->>P: 按研究引用恢复
      P->>D: 读取既有结果，不重复求解
    else 取消、超时或失败
      P-->>W: 显示真实状态，不暴露无效结果
    end
  end
```

任务的常规路径是排队→运行→后处理→完成。排队时可以直接取消；活动作业先请求取消，再等待进程退出和资源释放。“已请求”不是“已取消”，预算失败不是结果；应用重启可以把未结束任务标为中断。精确转移以 [作业实现](../../runtime/analysis/real-service.ts) 为准。

## 4. 适配层、发布与文档取舍

- **稳定的是数据合同，不是旧引擎格式**。产品作为研究与作业状态的权威；Solver 作为数值及原生输出的权威。新核心不必复刻旧文件或命令，但要证明同样的合法树、行动、组合权重、翻牌机会、数值、精度与来源可以进入现有页面。见[节点分页](../../runtime/analysis/complete-node-page.ts)、[产品投影](../../runtime/analysis/turn-query.ts)、[仓库边界](../repository-boundaries.md)。
- **适配收益要用实验区分**。某个新结果能通过节点查询合同，说明对应数据与页面可以复用，不表示实际作业、保存恢复、所有牌面或性能已通过。换核仍要用同树、同范围、同目标和同输出覆盖比较，从提交计到首个可用结果，包含转换与读取。
- **先写可验证的主链**。保留需求表、这两张图和指向测试的链接；不补全量用例图、每个 React 组件类图、完整数据库图或教材式说明。只有出现反复的恢复/重试误解，才补专门状态图；只有存储迁移会改变兼容性，才补迁移图。需求或合同变化时维护本文，单次出包只更新[验收记录](../validation.md)。
