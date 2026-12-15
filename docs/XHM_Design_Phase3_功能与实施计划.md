# XHM_Design Phase3｜AI 任务式流程

> 启动日期：2026-12-15  
> 状态：进行中（现状核对、功能规划及计划校验基础已落地；新流程尚未接入运行入口）  
> 承接：Phase1 文件工作台、Phase2 AI 设计闭环  
> 本文吸收原 AI Workflow Refactoring v0.1 方案，成为 Phase3 的功能与实施依据；原文档删除，不维护两套计划。原方案的 Phase 0～6 改为本阶段的 P3.0～P3.6，不代表项目已有阶段或产品版本升级。

## 1. 阶段目标与范围

把当前“一次模型调用 → 文件校验 → 提交”的设计任务升级为 **Plan → Execute → Validate → Commit**：按需求形成可执行计划，在任务工作区逐步产生真实成果，最终校验后一次性发布正式 revision。简单修改通常只执行一步，复杂任务最多六步；不为展示过程增加无用模型调用。

| 编号 | Phase3 功能 | 完成条件 |
|---|---|---|
| P3-F01 | 意图识别与结构化计划 | 区分创建、重设计、局部修改、截图还原、修复；计划通过服务端校验后自动执行 |
| P3-F02 | 动态预算 | 每次调用按步骤、模型能力、上下文及任务剩余额度计算预算；失败与重试也计入 |
| P3-F03 | 顺序执行与工作区 | 后一步读取前一步成功产物，暂存文件不修改正式项目 |
| P3-F04 | 真实过程展示 | 展示计划、当前动作、步骤状态、可见输出、耗时与失败原因 |
| P3-F05 | 中间成果预览 | 只预览通过校验的检查点，可切换历史步骤和最新草稿 |
| P3-F06 | 完整性与原子发布 | 不完整输出、无效 patch 或最终校验失败均不得发布；提交保持版本 CAS |
| P3-F07 | 恢复与控制 | 取消、刷新恢复、断线续接、失败步骤重试、重启后中断识别 |
| P3-F08 | 用量与调用追踪 | 规划、执行、修复关联已有审计，记录步骤、attempt、预算、完成原因及实际/未知用量 |

保留 HTML First、单/多文件项目、现有 PAGE/PROJECT 授权、独立预览与单用户环回部署。计划中的 `component/page/project` 是意图描述，不替代用户发起的 PAGE/PROJECT 权限范围。

不做通用多 Agent 平台、Shell 执行、复杂 DAG/并行调度、自动部署、画布模型、自动合并冲突、无限重新规划。不引入 TMP、Redis、BullMQ 或第二套推送协议。本阶段仍按单 API 执行器部署，不能把进程内锁视为多实例保障。

## 2. 已核对的代码现状

下表来自仓库代码核对，不是原方案中的假设；本次未调用外部模型复现生产截断。

| 能力 | 当前事实 | Phase3 改造落点 |
|---|---|---|
| 工程 | TypeScript strict + pnpm，Koa/Sequelize/MySQL、React/Vite、共享 Zod | 保持 `apps/webapi`、`apps/webapp`、`packages/contracts` 分层，不采用原方案示意的 JS 目录 |
| 输出上限 | `config/env.ts` 的 `MODEL_MAX_OUTPUT_TOKENS` 默认 16,000；`ProviderRegistry`、`modelSettings` 向适配器传入 | 是全局可配置默认值，不是不可变硬编码；增加每次调用预算与模型能力快照 |
| 模型响应 | `providers/OpenAIProvider.ts` 请求非流式 Responses，完整读完正文后解析；已有 abort、超时、大小限制、审计回调 | 增加完成原因归一化及 provider stream；明确处理 incomplete、失败、无终态断流 |
| 完整性 | 已拒绝显式非 completed 状态，但缺失 status 仍可解析；incomplete 统一为 `MODEL_OUTPUT_INVALID` | 区分预算截断与其他错误；新流式协议必须收到明确成功终态 |
| 执行器 | `services/designTasks.ts` 单次调用，进程内调度，重启将活动任务标为失败 | 增加计划、步骤、attempt、工作区、恢复计数与持久化领取保护 |
| 上下文 | `contextBuilder.ts` 从基线 revision 读取；PAGE 包含 HTML 及直接文本依赖，历史取最近八条 | 支持检查点 manifest、按步骤读文件、摘要与输入预算；不扩大 PAGE 范围 |
| 文件变更 | `changeValidator.ts` 检查 upsert/delete、路径、范围、文本类型及大小 | 新流程增加显式 create/replace/hash patch；默认不授权 delete；旧协议保留用于回退 |
| 版本事务 | `repositories/projects.ts` 事务提交 manifest/当前指针并做 CAS；之后执行器另写任务成功、消息和事件 | 将 Phase3 正式提交、任务成功及终态事件合并到同一事务，消除提交后崩溃的状态分裂 |
| 检查点 | 当前 `ProjectRevision.isCheckpoint` 是正式历史版本 | 不把每个任务步骤提交成正式 revision；增加独立任务草稿 manifest，复用 BlobStore |
| 事件 | `TaskEvent` 已持久化；SSE 按全局递增 id 轮询、支持 `after`/`Last-Event-ID` | 保留 transport id；新增任务内连续 seq、水位快照及 step/attempt，不把全局 id 缺号当丢包 |
| 预览 | `PreviewSession` 绑定正式 revision；独立 Preview App + sandbox/CSP | 增加检查点预览绑定，复用隔离及短时只读访问，禁止把草稿假冒正式 revision |
| 审计 | `model_calls` 保存逐次调用与未知 Token；正文独立 gzip，审计先于协议校验 | 扩展步骤关联与预算元数据，保留失败用量、正文脱敏和审计失败禁止继续发布 |
| 前端 | `ProjectWorkbenchPage.tsx` 显示任务进度和终态；没有模型 delta、计划或逐步预览 | 在现有 AI 面板及预览区增量实现，不重做三栏布局 |
| 图片 | 当前创建任务契约仅含文本指令、范围、基线、会话及模型配置 | 截图还原需补附件上传/引用、尺寸配额和 Provider 图片输入，不能仅增加 intent 枚举即宣称支持 |

## 3. 用户流程与状态

1. 用户选择原有 PAGE/PROJECT 范围并提交需求，服务端固化基线 revision、模型配置和幂等键，立即返回任务 ID。
2. 显示“正在分析需求”。Planner 在一次调用内识别意图并形成计划；高置信度简单修改可使用服务端固定单步计划。
3. 服务端校验结构、依赖、能力、路径及预算后发布正式计划，自动执行，不增加默认确认弹窗。
4. 每步展示真实状态与可见输出。生成中的 delta 只作只读暂存文本；通过校验后保存检查点并允许预览。
5. 所有步骤成功后进行最终校验，再基于原始 `baseRevisionId` 原子提交一个正式版本。只有提交完成才显示任务成功。
6. 失败保留最后成功检查点及尝试记录；用户可在条件满足时从失败步骤重试。人工编辑造成基线变化时显示冲突，要求基于最新版本创建新任务。

目标状态（新增状态在后续 migration/API/UI 同步接入，不直接改变已有枚举）：

```text
Task: QUEUED → PLANNING → PLANNED → RUNNING → VALIDATING → COMMITTING → SUCCEEDED
                      ↘ NEEDS_CLARIFICATION
活动阶段可进入 FAILED / CANCELLED；正式版本冲突进入 CONFLICT。
Step: PENDING → RUNNING → VALIDATING → SUCCEEDED
                  ↘ RETRYING → RUNNING / FAILED / CANCELLED
```

`NEEDS_CLARIFICATION` 为本次任务终态：补充需求后新建任务，不执行可能越权或破坏项目的猜测。成功、取消和冲突任务不能原地重新提交；FAILED 的恢复使用 CAS 和恢复计数。最终事务与取消请求竞争时以数据库结果为准，已经发布不能声称取消成功。

## 4. Planner 与计划契约

共享契约放在 `packages/contracts/src/designPlan.ts`，语义/能力/授权校验放在 `services/planValidator.ts`。模型输入是需求、必要附件、文件摘要、目标基线、项目约束及**实际已启用**的能力。

| 字段 | 约束 |
|---|---|
| intent | `create / redesign / modify / restore_from_image / fix` |
| complexity | `simple / medium / complex`，不只按指令长度判断 |
| scope | `component / page / project`，不能扩大外部授权 |
| strategy | `single_step / multi_step`，须与步骤数一致 |
| summary | 1～500 字符 |
| steps | 1～6 个，ID 唯一，依赖只能引用前序步骤，不允许重复依赖 |
| step.type | `generate_full_page / generate_layout / generate_styles / generate_behavior / modify_component / repair` |
| step.outputMode | `full_file / patch / report`；只有执行器明确支持的类型与模式组合才可运行 |
| step 内容 | 标题、目标、依赖、读写路径及至少一项验收条件；禁止只有“继续生成”而无可验收目标 |

服务端分别提供已有路径、允许读取路径、允许写入路径及执行能力；不能以模型自行列出的 `writePaths` 作为授权。路径复用 PathGuard 并按 NFC 规范化，拒绝穿越、绝对路径、保留目录、编码分隔符、重复路径及非文本写入。读文件须已存在于基线或前序步骤的产物；报告步骤不得写文件，生成步骤必须指定写路径。计划通过只表示可调度，执行时仍须确认前序检查点实际存在、重新校验操作和权限。

例如复杂页面可安排 `generate_layout(full_file)` → `generate_styles(patch)` → `generate_behavior(patch)`；第二、三步读取最新成功检查点。单 HTML 可持续局部 patch，不为分步强制拆 CSS/JS 文件。简单颜色修改应只有一个 `modify_component` 步骤。

计划保存 `planJson` 和 `planRevision`；重试保持计划不变。Planner 自身受预算、超时和审计约束；最多一次有预算约束的纠正尝试，不完整 JSON、未知类型和不可执行模式均不启动执行。初期 `report` 只是契约能力，未实现报告执行器时不启用。最终确定性校验与版本提交不是额外模型步骤。

## 5. 模型适配、预算及重试

预算按**每次模型调用**计算，不是把固定 16,000 简单改大。由服务端能力配置提供上下文上限、最大输出、结构化/流式/图片支持和允许的 reasoning 参数，记录任务选定快照；未知模型不凭名称猜测能力。供应商参数的实际支持范围在接入时核验，不把试运行档位当成模型官方上限。

| 调用类型 | 初始目标输出预算（试运行值） |
|---|---:|
| plan、modify_component | 8,192～16,384 |
| generate_layout | 32,768 |
| generate_styles、generate_behavior | 16,384～32,768 |
| generate_full_page | 65,536 |
| repair | 8,192～32,768 |

`可分配输出 = floor(min(步骤目标, 模型输出上限, 上下文窗口 − 输入估算 − 安全余量, 任务剩余输出额度))`。各输入须有效；不足最小可用预算时返回 `INSUFFICIENT_TOKEN_BUDGET`，不发起模型请求。输入计算包含系统提示、schema、文件、历史和图片开销；不能用当前文件字节限制代替 Token 计算。推理开销包含在模型输出预算内；不支持的 reasoning 参数省略。

任务限制同时覆盖累计输出、累计输入（可计量时）、调用次数、最长耗时、每步自动重试次数；初期每步最多自动重试一次，Planner 纠正也计入。金额只有可靠价格来源时才计算，不编造费用。配置值必须在 P3.1 联调时形成可部署默认值及测试，不直接照搬档位启用。

- 每次尝试先预占预算，再请求模型；实际 usage 结算，失败调用同样记账。缺失 usage 保持审计未知，任务预算按预占值保守计提，不按零处理。
- `max_output_tokens` 截断只有在剩余额度和模型能力允许时提升一档，从最近成功快照重做本步骤，不拼接截断代码。
- 网络中断、临时限流可有限退避；鉴权、无效参数、拒绝内容等不盲目重试。调用次数、时间和累计额度不得因手动恢复而清零。
- 手动重试再次校验基线、预算、互斥所有权、取消状态及检查点有效性，保留旧 attempt，创建新 attempt。
- 新流式适配器只在明确完成终态后返回候选变更；单段文本结束不等于请求完成。断流、incomplete、failed、error 各自归一化，失败前尽可能保存 usage 与正文。

## 6. 工作区、文件操作和提交边界

```text
正式 V1（baseRevisionId，保持不变）
  └─ 任务工作区，初始 manifest 引用 V1 的 Blob
       ├─ checkpoint 1：页面骨架
       ├─ checkpoint 2：样式
       └─ checkpoint 3：交互
            └─ 最终校验 + 基线 CAS → 正式 V2
```

模型只返回变更，服务端负责暂存、应用、校验和发布。新协议归一为 `create_file`、`replace_file`、`apply_patch`，MVP 不接受 delete。patch 携带基础 hash、原始片段和替换片段；校验当前 hash 与唯一匹配，拒绝猜测位置。不存在文件必须显式 create，不能以 patch 隐式创建；同一步多文件先全部暂存和校验，再一次提交检查点，失败不保留部分应用。

工作区复用不可变 BlobStore，数据库只存 manifest/引用及变更摘要，不把全量源码放入任务 JSON。写 Blob 后事务失败产生的孤儿文件由后续 GC 处理；GC/备份必须同时考虑正式 revision、任务检查点、预览会话、调用审计和响应正文的引用及保留期。

每步至少校验完成状态、操作协议、文件引用与 HTML 结构、CSS/JS 解析；可预览页面执行必要浏览器 smoke。HTML 解析成功或包含 `</html>` 不代表完整。最终校验覆盖计划验收条件、必要交互及资源加载；布局/截图比较是验收证据，视觉相似性不由模型自报。测试浏览器隔离用户会话与网络，不能在服务端直接运行生成脚本。

正式 manifest、项目当前指针、任务 `SUCCEEDED`、结果 revision 和终态事件必须同事务落库。检查点保存、步骤成功及 artifact 事件也须保持事务一致性和唯一键幂等。原有“提交成功后再更新任务”的路径不能直接用来承诺 Phase3 的崩溃一致性。

## 7. 持久化与接口设计

下列为待实现迁移设计，不表示数据库已具备字段。按现有 migrations 序号继续追加，使用增量、可重复迁移，不修改已执行迁移。

| 实体/现有模块 | 扩展设计 |
|---|---|
| `design_tasks` / DesignTask | workflowVersion、计划/修订、预算/累计计提、当前步骤、恢复计数、任务 seq 水位；保留基线、模型快照和取消标记 |
| 新任务步骤表 | taskId + planRevision + stepId 唯一；顺序、状态、checkpointId、尝试次数、时间 |
| 新任务尝试表 | taskId、stepId（Planner 可空）、attempt、状态、请求预算、完成原因、累计输出引用；关联 modelCallId，唯一尝试键 |
| 新任务检查点表 | taskId、stepId、attempt、parentId、manifest 和创建时间；唯一尝试检查点，复用 Blob |
| `task_events` / TaskEvent | 保留全局 id；新增 taskSeq、stepId、attempt、协议版本；Phase3 的 `(taskId, taskSeq)` 唯一 |
| `model_calls` / ModelCall | 增加规划/执行角色、步骤与尝试关联、请求预算和完成原因；不复制已有正文体系 |
| PreviewSession | 以互斥来源绑定 revision 或 task checkpoint；校验 project/task/checkpoint 的归属及期限 |

任务创建、取消、领取、恢复使用事务/CAS；单项目活动任务约束须覆盖新增 PLANNING/PLANNED 状态和重试。重启把执行中的 attempt 记为中断，保留成功检查点；默认由用户恢复，不静默重放付费调用。未来多实例须增加持久化租约/fencing，不能仅复用内存 `active` Map。

继续使用 `/api/v1` 下的 `design-tasks` 命名，不另建 `ai-tasks`：

| 方法/路径 | 行为 |
|---|---|
| POST `/projects/:projectId/design-tasks` | 复用入口和 `Idempotency-Key`，202 返回；创建时固化新旧 workflowVersion |
| GET `/design-tasks/:taskId` | 扩展权威快照：计划、步骤、attempt、最新检查点、输出快照、水位和预算摘要 |
| GET `/design-tasks/:taskId/events` | 复用 SSE、全局 id 的 `after`/`Last-Event-ID`；Phase3 payload 带任务 seq |
| POST `/design-tasks/:taskId/cancel` | 复用取消入口，覆盖新状态和步骤间取消 |
| POST `/design-tasks/:taskId/retry` | 新增幂等恢复；校验版本、额度、状态与所有权 |
| GET `/design-tasks/:taskId/checkpoints/:checkpointId` | 新增草稿 manifest、变更摘要与可预览文件信息 |
| POST `/design-tasks/:taskId/checkpoints/:checkpointId/preview-sessions` | 新增短时只读草稿预览，复用 Preview App |

附件支持单独在 P3.5 定义受限上传/引用契约，校验 MIME、大小、尺寸及项目归属，不让模型抓取任意 URL。所有新增输入/输出先落共享 Zod，Koa controller 只负责 HTTP 转换，服务与 repository 分层不变。

## 8. 事件、恢复及工作台体验

保留 `task.created / task.status / task.progress / task.completed / task.failed / task.conflict / task.cancelled` 的旧任务兼容。Phase3 增加 `task.planning / plan.created / step.started / step.output.delta / step.validating / step.artifact.ready / step.completed / step.retrying / step.failed / task.validating / task.committing / task.needs_clarification`。

Phase3 事件携带 `taskId、stepId（可空）、attempt（可空）、seq、timestamp、payload`。任务 seq 单调且连续，状态变更与事件分配使用同一事务，不能用时间戳分配。保留全局 id 作为 SSE transport cursor；快照同时返回任务 seq 和 transport cursor，前端不能混用两种编号。

首版选择把可见 delta 按短时间窗口合并后持久化再推送，限制累计输出/事件大小，终态前刷新最后一批。超出展示上限需发送明确的截断标记并保留诊断引用。若后续改为只存累计输出，必须定义 reset 快照和水位，不能声称历史 delta 全量可回放。

前端以 task/step/attempt 归档；去重后应用，发现任务 seq 缺口则重新查询权威快照、按水位接续。新 attempt 清空当前临时显示但保留历史尝试。沿用数据库轮询 SSE 可避免内存订阅间隙，仍须测试快照读取与事件持久化竞争；断开页面不取消后台任务。

现有 AI 面板增加计划步骤、完成数、当前动作、耗时、流式输出折叠区、取消/重试入口；预览区增加“草稿 · 步骤 N/M”与正式/历史检查点选择。报告步骤展示报告，不伪造页面。任务运行时显示真实状态，暂无 delta 时只显示耗时，不虚构思考或百分比；步骤完成比例不代表剩余时间。成功后切换正式结果，失败保留草稿提示及修复方向。

保持 loading、空计划、生成中、校验、重试、失败、断流恢复、取消、冲突、成功状态。日志及源码作为文本渲染；继续最小 sandbox、CSP、网络限制和预览隔离。当前没有认证系统，沿用单用户环回约束；涉及资源仍校验项目归属，不能宣称已实现公网多租户授权。

## 9. 实施顺序与当前进度

原方案的阶段全部作为 Phase3 内部工作包。优先打通单步可靠链路，再扩展真正多步；基础 schema 可提前实现，不等于 Planner 完成。

| 工作包 | 状态 | 交付与依赖 | 验收门槛 |
|---|---|---|---|
| P3.0 现状与功能基线 | 已完成 | 本文、现状映射、范围/状态/API/数据设计；无外部模型复现结论 | 实施条目可对应真实代码，明确现有缺口 |
| P3.1 适配器与预算 | 待开始 | 归一完成原因、能力配置、TokenBudgetPolicy、任务额度、有限重试、模拟截断；准备 workflow flag | 截断不返回候选；预算受能力/上下文/总量约束；失败 usage 不丢失 |
| P3.2 单步工作区闭环 | 待开始 | migration、步骤/尝试/检查点、固定 generate_full_page 计划、事务提交、领取与重启识别；依赖 P3.1 | 草稿不改正式文件；幂等、CAS、取消竞争及提交后崩溃一致性 |
| P3.3 Planner | 进行中（仅校验基础） | 共享 schema 和服务端 validator 已实现；待规划 Prompt、适配器、计划持久化、规则单步/澄清；接入依赖 P3.2 | 无效/越权/截断计划不执行；简单单步、复杂多步；未实现能力不启用 |
| P3.4 流式过程 | 待开始 | 模型 stream、任务事件 seq、水位快照、React 过程面板；依赖 P3.2/P3.3 | 真实 delta、刷新/断网恢复、去重、取消，无终态断流不成功 |
| P3.5 多步与草稿预览 | 待开始 | patch、按快照上下文、产物验证、检查点预览、图片附件输入；依赖 P3.4 | 至少三步真实成果；后续读取前序产物；patch 原子性；截图还原真实验收 |
| P3.6 恢复与切换 | 待开始 | 手动恢复、故障注入、安全与性能成本评估、灰度默认切换；依赖前述工作包 | 恢复不重复收费/提交，保留成本记录；完成下表验收后才切换 |

拟新增服务依职责拆为 `planValidator / taskPlanner / tokenBudgetPolicy / taskWorkspace / stepExecutor / artifactValidator`，调度继续由 `designTasks` 承接，避免为模块名称进行无关重构。事件与检查点持久化仍走 repositories，模型请求仍经 `modelAuditService`。

workflow 开关计划以 `legacy / task` 选择新建任务的默认版本，默认 legacy；版本写入任务后不随开关变化，旧任务始终按其协议读取。先用本地确定性 Mock 和故障响应完成回归，再做少量真实模型验证。切换前保留旧入口；只有新流程验收通过才更改默认值，不提前删除旧执行器。

## 10. 验收矩阵

| 编号 | 场景 | 必须验证的结果 |
|---|---|---|
| P3-AC01 | 颜色局部修改 | 单步计划；目标范围内 patch，无关文件不变 |
| P3-AC02 | 复杂截图生成 | 附件被真实传入；至少三步，中间页面可查看，最终成果可交互 |
| P3-AC03 | Planner JSON 截断/越权/未知步骤/循环依赖 | 不进入执行；有限纠正计入预算 |
| P3-AC04 | 第二步 Token 耗尽 | 保留第一检查点；受限提升预算重做第二步，不拼接残片，不发布正式版本 |
| P3-AC05 | 文本 done 后断流/无 completed | 视为中断；保存诊断及可用 usage，不返回候选变更 |
| P3-AC06 | patch hash 不符/多重匹配/第二文件失败 | 不猜测、不部分提交检查点 |
| P3-AC07 | 刷新/断网/重复与缺失事件 | 权威快照及水位恢复；不重复 delta，不错配 attempt，不取消任务 |
| P3-AC08 | 取消与提交竞争 | 未提交则阻止后续步骤；已提交返回成功，不误报取消 |
| P3-AC09 | 幂等创建/重复领取/重复恢复 | 不重复执行检查点，不重复正式提交 |
| P3-AC10 | 人工编辑造成基线变化 | 409 冲突，保留草稿，不覆盖人工修改 |
| P3-AC11 | Worker 在步骤/正式提交边界崩溃 | 状态与 manifest/事件一致；恢复不重做成功步骤 |
| P3-AC12 | 路径穿越、恶意脚本、跨项目 checkpoint | 操作拒绝或隔离；不能访问宿主资源/凭据 |
| P3-AC13 | 总预算/调用次数/耗时耗尽，usage 缺失 | 停止新调用，保留成功成果；未知用量不按零绕过额度 |
| P3-AC14 | 旧任务与开关回退 | 历史消息、审计、SSE、预览、人工保存、历史恢复及导出仍兼容 |

记录成功率、截断率、模型调用次数、首次可见输出/首次预览耗时、总耗时、每成功任务用量及局部修改无关文件变更率。先测基线再设门槛；多步骤的额外规划和重复输入可能增加成本，不承诺天然省 Token 或固定完成秒数。

## 11. 实施记录与下一步

### 2026-12-15｜规划与计划校验基础

- 完成原方案消化与现有代码核对，明确 Phase3 子阶段、接口复用、事务缺口、草稿预览和图片输入前置条件。
- 新增 `packages/contracts/src/designPlan.ts` 并从共享入口导出，定义意图、复杂度、步骤、输出模式及计划结构。
- 新增 `apps/webapi/src/services/planValidator.ts`：顺序依赖、策略一致性、执行能力白名单、路径授权、文件可用性、报告写入限制。拒绝时使用 `PLAN_REJECTED`。
- 新增定向测试：合法单/多步、无效结构、重复/前向依赖、未启用能力、路径穿越、越权、缺失读文件、Unicode 重复路径与不修改输入。
- 本批属于可复用校验基础，**尚未接入任务创建或真实 Planner**；未更改数据库、Provider 请求、既有任务入口或工作台交互，未实现动态预算/流式/重试。
- 验证结果：计划校验定向测试 25 项通过，`pnpm typecheck`、变更 TypeScript 文件的 ESLint、技能架构校验和 `git diff --check` 通过。本批未修改运行链路，未执行全量构建、数据库迁移、浏览器或外部模型验收；这些结果不能代替后续工作包的端到端验证。
- 下一实施节点为 P3.1：先用模拟 incomplete 响应建立截断回归，再接能力配置、每次调用预算、完成原因与审计；不直接把全局默认输出上限改为 65,536。

### 2026-12-15｜独立修复：模型 SSE 与任务状态卡片

在完整 Phase3 工作区/Planner 之前，先修复现有单次调用的连接可观测性。第 2 节为阶段启动时的现状，以下是本次增量；不代表多步计划或失败步骤恢复已经实现。

- 模型请求启用 `stream: true`。服务端解析跨网络分块的 SSE/UTF-8/CRLF，累计输出并等待 `response.completed` 和响应内 `status: completed`，随后执行现有文件协议、范围及版本校验。文本 done、`[DONE]`、EOF 均不能单独判定成功；incomplete、Token 截断、错误事件和超大响应拒绝发布。兼容返回 JSON 的服务商，但 JSON 必须明确标记 completed。
- 完整内容不转发前端。成功流归一为最终响应 JSON 存档，保留 usage 和响应标识；异常流保存受大小限制、脱敏的已接收 SSE 前缀。沿用现有调用审计与正文下载，无数据库迁移。
- 新增 `task.model-stream` 持久化摘要：阶段、事件类型、开始/采样/最近上游活动时间、传输字节、可见输出字符及事件数。常规摘要每秒最多一条，连接/创建/终态立即记录；任务查询返回最近 40 条，刷新可恢复。未知事件类型只显示 `upstream.event`，不展示正文或推理文本。
- 改用显式配置的 Undici 传输，分离连接超时（默认 15 秒）、响应头超时（60 秒）、流空闲超时（120 秒）与模型调用总时限（沿用 `MODEL_REQUEST_TIMEOUT_MS`，当前示例配置 600 秒）。前三项对应 `MODEL_CONNECT_TIMEOUT_MS`、`MODEL_HEADERS_TIMEOUT_MS`、`MODEL_STREAM_IDLE_TIMEOUT_MS`，均可配置，不能被心跳绕过总时限。
- 错误区分 `MODEL_CONNECTION_TIMEOUT`、`MODEL_HEADERS_TIMEOUT`、`MODEL_STREAM_IDLE_TIMEOUT`、`MODEL_TIMEOUT`、`MODEL_CONNECTION_FAILED`、`MODEL_RESPONSE_INTERRUPTED`，只保留安全的底层错误码，不暴露原始网络错误文本或凭据。不自动重试付费生成。
- 本地 SSE 每 15 秒发送显式 `task.heartbeat`；前端等待 open/heartbeat 后才显示进度连接正常，超过 40 秒无心跳显示查询恢复。上游超过 15 秒未返回显示“等待模型响应”，该阈值只是界面提示，不等同于请求失败。
- 右侧改为“AI 任务”，消息使用“任务要求 / 执行结果 / 任务事件”。最新任务卡片展示真实的准备、生成、校验、提交阶段，以及耗时、接收量和错误；折叠区显示最近 SSE 事件摘要。阶段是现有确定性流程，不是尚未实现的 AI 多步计划。
- 验收脚本：`node scripts/model-stream-e2e.mjs`，需要运行中的 API、MySQL 与 Vite；默认访问 `http://127.0.0.1:5173`，可用 `XHM_WEB_ORIGIN` 覆盖。仅使用临时本地模拟模型，验证中途接收、成功提交、无完成事件断流、取消、查询恢复与 SSE 重放。自动清理项目及模型配置；调用审计按既有规则保留。`--keep` 用于浏览器检查，回车或终止信号后清理。
- 真实 API/MySQL/Vite 验收已通过成功、断流、取消与摘要重放；Chrome 已验证接收量增长、事件折叠区和运行中刷新恢复。临时项目及配置已清理；未调用阿里云付费模型，真实上游回归仍待实际任务验证。

- 本批最终验证：58 项定向测试通过（含真实本地 HTTP 超时测试），全仓 typecheck、变更文件 lint、架构检查、WebAPI/WebApp 生产构建及 diff 检查通过。WebApp 构建仍提示已有的大 chunk 提醒，本次未做无关拆包。浏览器重复提交相同模拟文件触发既有 `NO_CHANGES` 保护，也未产生额外版本。
