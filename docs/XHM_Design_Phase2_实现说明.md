# XHM_Design Phase 2 实现说明

## 1. 交付结果

Phase 2 已形成可运行的 AI 设计闭环：

```text
工作台指令
  → POST design-tasks
  → 固定 baseRevision Context
  → ProviderAdapter 候选变更
  → ChangeValidator
  → RevisionService CAS 原子提交
  → 持久化 SSE / 权威任务状态
  → 对话、文件树与预览刷新
```

Provider 不持有项目存储依赖，也不能直接发布文件。Mock 与 OpenAI 适配器共享同一个领域输入/输出，切换 Provider 不改变前端、任务表、对话或项目文件协议。

## 2. Provider 配置

新增的数据库配置管理见第 7 节。以下环境变量仍作为“默认服务商”的兼容入口；已保存的模型组合与项目选择由 MySQL 管理。

默认开发配置使用确定性的 Mock Provider，可离线验证完整任务流：

```dotenv
MODEL_PROVIDER=mock
MODEL_ID=xhm-mock-v1
MODEL_MOCK_DELAY_MS=80
```

真实 OpenAI Responses API 适配器由服务端环境启用：

```dotenv
MODEL_PROVIDER=openai
MODEL_ID=<deployment-model-id>
MODEL_BASE_URL=https://api.openai.com/v1
MODEL_API_KEY=<server-side-secret>
```

适配器依据[官方 Structured Outputs 文档](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses)发送严格 JSON Schema，但仍处理拒绝、不完整响应、HTTP 错误、超时与取消，并用共享 Zod Schema 和业务校验再次验证结果。常规任务响应和 SSE 不包含密钥或上游原始正文；开发调试存档通过单独的下载入口按需读取，见第 8 节。

## 3. HTTP 与 SSE

- `GET /api/v1/model/status`
- `GET /api/v1/projects/:projectId/messages`
- `POST /api/v1/projects/:projectId/design-tasks`
- `GET /api/v1/design-tasks/:taskId`
- `GET /api/v1/design-tasks/:taskId/events`
- `POST /api/v1/design-tasks/:taskId/cancel`

SSE 事件持久化在 `task_events`，包含稳定 `id`，支持 `Last-Event-ID` 重放。终态以任务查询为权威来源；浏览器在 SSE 中断时继续轮询，不把流式进度当作文件已经提交。

## 4. 安全与一致性边界

- ContextBuilder 只读取任务创建时的 `baseRevisionId`，PAGE 范围只发送目标 HTML 与直接引用的文本依赖。
- Context 有总字节预算；不会静默截断文件中间内容。
- ChangeValidator 拒绝路径穿越、保留目录、二进制写入、重复路径、超范围路径和超大文本。
- RevisionService 在发布前再次执行完整 Manifest、项目配额与 CAS 检查。
- 取消只在提交前生效；COMMITTING 不伪装为取消成功。
- 服务重启会把遗留活跃任务收敛为 `TASK_INTERRUPTED`，不重复发布候选文件。

## 5. 验证

静态与构建：

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
node /Users/xhm/.agents/skills/build-koa-react-vite-monorepo/scripts/validate-architecture.mjs .
```

真实 MySQL、API、Vite 运行后：

```bash
pnpm db:migrate
MODEL_MOCK_DELAY_MS=300 pnpm dev:webapi
pnpm dev:webapp
pnpm verify:phase2
```

`verify:phase2` 覆盖首次生成、基于最新文件继续修改、SSE 进度与重放、人工保存造成的 revision 冲突、取消不落盘和对话消息持久化。浏览器验收覆盖工作台输入、终态消息、revision 更新和 iframe 预览刷新。

当前未验证边界：本次验收使用本地模拟 Responses 服务，没有新增真实付费模型调用；生产域名下的预览站点隔离、真实 Provider 额度/限流和更完整的事务故障注入仍属于后续部署验收。

## 6. 工作台布局基线

编辑工作台采用“文件列表 → 预览/代码 → AI 对话”的横向三栏布局。文件列表保持窄栏，预览/代码作为自适应主区，AI 对话固定在最右侧；顶部导航、项目工具栏、面板标题、状态栏、预览留白和历史抽屉均使用紧凑尺寸。WebApp 界面元素的 `border-radius` 上限统一为 `3px`，全局使用 Monaco 优先的中英文回退字体栈，文件列表、AI 对话区和任务范围切换使用 `12px` 字号。该调整只改变界面空间分配与排版，不改变文件、revision、PreviewSession、DesignTask 或 SSE 协议。

## 7. AI 模型配置管理（2026-12-06）

顶部“AI 模型配置”进入 `/settings/models`。工作台 AI 对话标题旁的配置按钮打开同一管理模块，不离开当前项目。

1. 在“服务商”中添加名称、Host 和 APIKey。Host 为 Responses 兼容服务的 API 基础地址（通常包含 `/v1`），不要包含 `/responses`、查询参数或内嵌凭据。
2. 在“模型枚举”中添加显示名称及实际请求使用的 Model ID。
3. 在“模型组合”中为服务商与模型命名并保存，组合显示在配置列表。管理弹窗中的“使用此组合”会同时选择服务商和模型。
4. 工作台对话标题原服务商位置改为服务商下拉框，输入框底部原模型位置改为模型组合下拉框，仅列出所选服务商的组合。选择写入 MySQL，刷新后恢复。

新迁移 `003-model-settings` 创建 `ai_providers`、`ai_models`、`model_configs`，并为 `projects` 增加 `model_config_id`。Host 规范化后唯一；每个服务商保存一份 APIKey，同一服务商与模型的组合不可重复。被组合引用的服务商或模型不可直接删除；删除组合会清除项目选择，但保留历史任务的配置标识、服务商名称、Host 和模型快照。

APIKey 使用 AES-256-GCM 加密并绑定 Host。编辑服务商时 APIKey 留空保留原值，修改 Host 必须同时提供新 APIKey。列表、任务和 SSE 不返回明文密钥或密文。服务端优先使用 `MODEL_ENCRYPTION_KEY`（32 字节随机值的 Base64 编码）；未设置时自动生成 `BLOB_STORAGE_ROOT/secrets/model-config.key`，文件权限 `0600`。备份或迁移数据库时须同时保留此密钥文件；丢失后需重新填写服务商 APIKey。不要在已有配置后直接换加密主密钥，否则旧密文无法解密。

新增 API（均在 `/api/v1` 下）：

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/model-settings` | 获取不含密钥的服务商、模型、组合 |
| POST | `/model-settings/providers`、`/model-settings/models`、`/model-settings/configs` | 新增对应记录 |
| PUT / DELETE | `/model-settings/providers/:id`、`/model-settings/models/:id`、`/model-settings/configs/:id` | 编辑或删除 |
| GET / PUT | `/projects/:projectId/model-selection` | 获取或保存项目选择，`modelConfigId: null` 表示默认服务商 |

创建设计任务可传 `modelConfigId`，省略时沿用项目保存的选择，显式 `null` 使用默认服务商。任务入队前读取配置并固定适配器，执行中的请求不受随后修改配置影响。旧环境变量方式继续工作；当前没有添加其他供应商私有协议或 Chat Completions 适配器。

验证命令：`MODEL_PROVIDER=mock MODEL_ID=xhm-mock-v1 pnpm test`、`pnpm verify:model-settings`（需启动 API 和 Vite）、`pnpm typecheck`、`pnpm lint`、`pnpm build`。端到端脚本通过本地模拟 Responses 服务检查 Host/Model/APIKey 路由，实际读写 MySQL 并清理测试记录，不调用外部付费模型。已通过首次及重复迁移、密文检查、配置增删改、项目选择恢复、两组服务商调用与历史快照检查。浏览器控制服务不可用，视觉和浏览器操作验收未运行；真实服务商兼容性和额度未作在线测试。

## 8. 模型响应调试存档（2026-12-11）

开发阶段自动持久化模型原始响应，在 HTTP 状态、JSON 解析及变更协议校验之前完成存档。成功、无效 JSON、无效变更协议、未完成响应、上游 HTTP 错误都会保留；读取中断或超时保存已接收的文本并标记不完整。尚未收到 HTTP 响应的连接失败没有正文可存。Mock Provider 也保存其输出。

存储采用 MySQL 索引加独立压缩正文：

- `model_responses`：任务 ID、服务商类型、模型 ID、HTTP 状态、内容类型、正文 SHA-256、压缩前后字节数、完整/截断/脱敏标记和时间。按任务与时间索引，常规查询不加载正文。任务本身保留项目及服务商配置快照。
- `BLOB_STORAGE_ROOT/model-responses/<hash前两位>/<hash>.txt.gz`：UTF-8 正文，gzip 压缩；通过临时文件、fsync 和原子链接发布，文件权限为 `0600`，相同正文按 hash 复用。该目录与项目源码 BlobStore 分开，不进入项目预览和 ZIP 导出。
- 下载时流式解压为 `.txt` 附件，不把整个长文本放进消息列表、SSE 或 React 状态。无效 JSON 和 HTML 错误页也能保存为文本；返回 `text/plain`、`nosniff`、`no-store` 和限制性 CSP。

工作台任务卡片新增“模型返回 · 调试存档”，可下载正文并查看完整性、HTTP 状态和脱敏提示。历史任务可用消息中的任务 ID 调用以下接口：

- `GET /api/v1/design-tasks/:taskId/model-responses`：仅返回元数据及是否启用。
- `GET /api/v1/design-tasks/:taskId/model-responses/:responseId/body`：按任务与响应 ID 校验关联后下载正文。

配置项：

```dotenv
# 未设置时仅 NODE_ENV=development 开启；production/test 默认关闭。
MODEL_DEBUG_CAPTURE=true
# 单次响应默认 32 MiB，可配置为 1 KiB～256 MiB。
MODEL_MAX_RESPONSE_BYTES=33554432
```

读取阶段按实际接收的字节数限制内存占用，UTF-8 跨块字符正确拼接。超限会停止读取、保留不超过限制的文本前缀，标记 `truncated=true`，并让任务以 `MODEL_RESPONSE_TOO_LARGE` 失败，不把截断结果写入项目。网络读取超时同时覆盖响应头和响应体。gzip 只压缩存档，不截短限制内的完整文本。

不保存请求头或请求凭据；对返回正文中出现的当前 APIKey（包括 JSON 转义形式）脱敏，并记录 `redacted`。原始正文不再打印到控制台。调试保存失败时任务以 `MODEL_DEBUG_STORAGE_FAILED` 结束，项目文件保持原版本，避免显示成功却没有调试记录。

备份时需要一起保存 MySQL 和 `model-responses` 目录。调试记录不自动按天过期。应用 `006-model-audit` 后，删除项目保留调用日志、响应索引及压缩正文，供审计追溯；不再级联删除任务响应索引。切勿直接删除仍被 `model_responses.body_hash` 引用的文件。关闭捕获后，工作台的任务调试入口关闭，但“AI 模型配置 → 调用日志与用量”仍可下载既有存档，详见第 10 节。

`pnpm verify:model-responses` 使用本地模拟服务验证多 MB UTF-8 长文本、成功与失败响应、密钥脱敏、真实 MySQL 索引、压缩文件、Vite 代理下载和项目导出隔离。可通过 `XHM_WEB_ORIGIN` 指定 Web 地址（含部署 base path），通过 `XHM_API_STORAGE_ROOT` 指定与 API 一致的数据目录；默认按从 `apps/webapi` 启动服务计算。脚本只清理本次创建的测试数据及其无引用正文。

## 9. 项目默认布局与拖拽排序（2026-12-12）

工作台预览工具栏的 PC、Tablet、Mobile 按钮支持拖拽排序，第一项显示“默认”并成为当前项目的默认布局。例如将 Mobile 拖到 PC 前面，顺序变为 Mobile → PC → Tablet，预览立即切换到 Mobile。按钮也支持聚焦后按 `Alt + ←/→` 调整顺序。

点击按钮只临时切换预览，不修改默认值。刷新或重新进入项目时恢复该项目保存的顺序与首项布局；切换项目不会沿用上一个项目的临时预览选择。保存过程中暂停继续排序，失败时恢复原顺序和预览并提供重试入口。保存文件、AI 任务刷新和项目重命名保留布局配置。

迁移 `005-project-layout` 在 `projects` 增加非空 JSON 字段 `viewport_order`，完整保存三个模式的排列，首项即默认值，避免重复维护两个可能不一致的字段。已有项目迁移回填 `["desktop", "tablet", "mobile"]`，新建及导入项目由 Sequelize 默认值写入同一顺序，默认 PC。直接通过 SQL 插入项目时需显式提供该字段；未依赖不同 MySQL 版本的 JSON 默认表达式。

- `GET /api/v1/projects/:projectId`：项目详情包含 `viewportOrder`。
- `PUT /api/v1/projects/:projectId/layout`：请求与响应均为 `{ "viewportOrder": ["mobile", "desktop", "tablet"] }`。
- 共享 Zod 契约要求三个已知模式各出现一次，拒绝缺项、重复、未知值及额外字段。
- 更新只写项目布局和更新时间，不创建文件 revision，不影响项目文件、当前 revision 或模型选择。

首次及重复迁移、架构校验、typecheck、lint、75 项测试和生产构建通过。`XHM_WEB_ORIGIN=http://127.0.0.1:5187 pnpm verify:project-layout` 已通过真实 MySQL 与 Vite 代理验证，覆盖新建/导入默认值、完整顺序落库、重新读取、项目隔离、非法输入、切换三种默认布局，以及与文件版本、重命名的独立性；脚本清理本次创建的项目。浏览器控制连接不可用，原生浏览器操作也被状态变化保护拦截，实际鼠标拖拽与视觉验收尚未完成。

## 10. 模型调用审计与 Token 用量（2026-12-12）

在 `/settings/models` 的“调用日志与用量”中查看逐次调用及按模型汇总。工作台内的模型配置弹窗也提供同一入口。

### 模型管理紧凑布局（2026-12-13）

“配置管理”与“调用日志与用量”共用工作台的紧凑标题、导航、控件和间距；独立页面与弹窗的尺寸不随模块切换改变。配置管理采用左侧 280px 表单和右侧数据列表，模型组合、服务商、模型枚举均以紧凑表格展示，操作按钮集中在行尾。编辑行高亮，加载、空结果、保存反馈和错误提示保留；桌面表单与列表独立滚动，窄屏改为上下排列。

调用日志在宽屏将服务商、模型、状态、日期与查询操作集中在一行，项目及会话 ID 放入“更多筛选”，收起后仍显示已启用的额外条件数量。调用次数、总 Token、输入输出及状态计数改为紧凑统计栏，统计说明默认折叠。

桌面独立页面使用可用宽度，日志表格填满剩余高度；工作台弹窗同步加宽并适配剩余空间。表格在自身区域滚动、表头吸顶，分页保留在底部，切换查询或视图时回到结果顶部。较窄区域的筛选控件自动换行，表格可横向滚动。

调用日志布局的前端类型检查、lint、生产构建与架构校验通过。Chrome 已验证独立页面与工作台弹窗布局，以及更多筛选、条件收起提示、空结果、重置和按模型汇总；现有数据仅一条，未进行多行长表滚动验收。随后统一配置管理布局的类型检查、lint 与生产构建通过；本轮原生浏览器操作被用户活动保护拦截，独立预览宿主不可用，配置管理新布局尚未完成浏览器视觉验收。

### 查询与统计口径

- 按服务商、请求 Model ID、调用状态、日期、项目 ID 和会话 ID 筛选；点击日志中的会话编号可筛选该会话。日期按浏览器本地时区解释，结束日期包含当天，接口使用开始时间包含、结束时间不包含的区间。
- 列表每页 20 条，接口最多每页 100 条。顶部统计与按模型汇总覆盖全部匹配记录，不仅是当前页。汇总按服务商 ID、类型、Host 和请求 Model ID 分组，避免混淆不同服务商地址。
- 记录输入、输出、总 Token，以及缓存命中、缓存写入和推理明细。优先采用服务商返回的总量；仅在输入和输出均有效时相加补齐，并标记 `calculated`。明细不重复加到总量。
- 单次调用未上报的数值保存为 `null`，页面显示“—”；已报告的零保留为零。汇总只累加已知值，并单独显示未上报总用量的次数，不估算费用。
- 调用详情包含项目、会话、任务、服务商和模型快照、开始/结束时间、耗时、HTTP 状态、错误码及上游 Request/Response ID。已有正文可下载，列表和汇总不加载长文本。

### 持久化与失败处理

迁移 `006-model-audit` 新建 `model_calls`，扩展任务的服务商/模型标识快照，并解除响应索引对任务的级联删除。审计表保留独立快照，配置重命名或删除、项目删除均不会抹掉已有日志和正文。历史筛选选项从日志生成，已删除的服务商与模型仍可筛选。

每次请求模型前先保存 `RUNNING` 日志；响应到达后，在 HTTP、JSON 和文件变更协议检查之前保存可提取的用量，再按配置保存正文。因此 HTTP 错误、无效变更协议等失败也能记录已消耗的 Token。连接失败没有正文，用量保持未知；取消记为 `CANCELLED`，服务启动将遗留的 `RUNNING` 记录收敛为 `INTERRUPTED`。

`SUCCEEDED` 仅表示模型返回通过协议校验，之后的范围校验、版本冲突和项目提交结果以设计任务为准。日志写入失败返回 `MODEL_AUDIT_STORAGE_FAILED`，不会继续返回候选变更供项目提交；正文保存失败返回 `MODEL_DEBUG_STORAGE_FAILED`，此前已收到的用量仍保留。

`MODEL_DEBUG_CAPTURE` 只控制新响应正文的捕获，日志和 Token 元数据始终保存。关闭捕获后，审计入口仍可下载已有正文。继续沿用正文 gzip、SHA-256、APIKey 脱敏和安全下载响应头；备份及无引用清理必须同时考虑审计日志和响应索引。

### 历史回填

SQL 迁移将已有响应索引纳入审计，状态为 `LEGACY`；不能确认的原调用结果和耗时保持未知。长正文的解压与解析由独立命令处理，避免放入数据库迁移：

```bash
pnpm db:migrate
pnpm audit:backfill
```

回填每批读取 50 条记录，逐个解压正文，默认单条上限 64 MiB；检查完整/截断标记、解压字节数及 SHA-256 后提取用量。缺失、损坏、超限或不完整正文跳过，无用量正文保持未知。只更新历史记录的用量与可恢复的返回标识，不修改项目文件、调用状态或耗时。需在与 API 相同的环境配置和存储目录下执行，根目录命令会自动进入 `apps/webapi`。

命令输出 `examined`、`updated`、`withoutUsage`、`skipped` 四项计数，不输出响应正文。可重复执行；已经恢复总量的记录不再读取，只有部分用量的记录即使再次检查，也是在原记录上更新字段，不新建调用或累加 Token。

### 接口与验收

以下路径均位于 `/api/v1`，只读接口返回 `Cache-Control: no-store`：

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/model-settings/calls` | 筛选、分页及全部匹配调用的统计 |
| GET | `/model-settings/usage` | 按服务商与模型分组的用量汇总 |
| GET | `/model-settings/audit-options` | 包含历史记录的服务商及模型筛选选项 |
| GET | `/model-settings/calls/:id` | 调用详情与响应存档元数据 |
| GET | `/model-settings/calls/:id/response` | 流式下载已有响应正文 |

查询参数为 `page`、`pageSize`、`providerId`（`default` 表示无服务商 ID）、`modelId`、`projectId`、`conversationId`、`status`、`from`、`to`。ID、状态、分页和日期在访问数据库前校验，拒绝未知字段。

验收命令：

```bash
MODEL_PROVIDER=mock MODEL_ID=xhm-mock-v1 pnpm test
pnpm verify:model-audit
pnpm audit:backfill
pnpm typecheck
pnpm lint
pnpm build
```

`verify:model-audit` 需要 MySQL、API 和 Vite，默认访问 `http://127.0.0.1:5173`，可用 `XHM_WEB_ORIGIN` 覆盖。脚本使用临时本地 Responses 服务，覆盖成功、协议错误、HTTP 429、无效 JSON、未上报用量、网络失败、取消、筛选分页、分组汇总、快照保留及项目删除后的正文下载，只清理自身创建的数据，不调用外部付费模型。

本次完成架构校验、类型检查、lint、测试和生产构建；真实 MySQL/Vite 审计端到端脚本通过，现有数据库重复迁移成功，历史回填连续执行两次均无新增写入。Chrome 原生操作验证调用详情、历史 Token 展示、按模型汇总、非法 ID 提示、无结果状态及重置；页面截图检查通过。本次没有在全新空数据库上重新执行完整迁移链，也没有新增外部模型调用或验证生产部署边界。

## 11. 历史对话范围标记（2026-12-13）

工作台每条历史消息顶部增加发起范围：项目任务显示“整体项目”，页面任务显示“文件”及完整项目内相对路径，例如 `pages/home.html`。用户指令、模型回复和失败/取消事件均使用其关联任务的原始范围。较长路径自动换行，不只显示文件名，以区分不同目录下的同名文件。

`GET /api/v1/projects/:projectId/messages` 的每条消息增加 `taskScope`，值为 `{ type: 'PROJECT' }`、`{ type: 'PAGE', targetPath }` 或 `null`。接口一次批量读取当前项目、当前会话内相关任务的 `scope` / `targetPath`，不逐条发起任务查询。直接复用已有任务快照，无需迁移或回填；后续切换编辑文件、切换任务范围、重命名或删除文件，不改变历史目标路径。无法关联任务或缺少历史路径时显示“范围未记录”，不推断为当前文件或整体项目。

架构校验、类型检查、lint、103 项测试与生产构建通过。新增测试覆盖同会话多个目标、不同目录同名文件、用户/回复/事件一致性、缺失与不完整历史任务及空会话。通过真实 MySQL 与 Vite 代理只读核对 44 条既有消息（40 条文件范围、4 条项目范围），全部与关联任务一致；Chrome 验证范围显示与切换当前文件/范围后的历史标记稳定。本次未新增模型调用或修改历史数据。

## 12. 侧边栏文件重命名（2026-12-14）

文件行悬停或键盘聚焦后显示铅笔按钮，打开与工作台一致的紧凑弹窗。默认选中文件名主体，保留扩展名；支持回车确认、Esc 取消。只修改原目录中的文件名，成功后自动选中新路径，同步代码、预览、项目列表和历史。未保存代码、文件提交或 AI 任务进行中会阻止改名并显示原因。重命名不自动改写 HTML/CSS/JS 中的引用，弹窗明确提示引用旧名称的链接需要同步修改；历史会话继续标记发起时的路径。

新增 `POST /api/v1/projects/:projectId/file/rename`，请求为 `{ baseRevisionId, path, name }`，响应为提交结果及规范化后的 `path`。共享 Zod 契约限制输入，路径校验拦截目录穿越、控制字符和不支持的扩展名；同名冲突返回 `FILE_ALREADY_EXISTS`，不存在、无变化及版本冲突分别给出明确错误。HTML 扩展名识别支持大小写，项目必须保留至少一个 HTML 页面。

服务层复用原 Blob 的哈希与大小，文本和二进制资源均不重新编码。通过已有 MySQL 事务和版本 CAS 一次性替换文件清单；重命名前后的版本均保留为检查点，避免恢复旧文件名时丢掉改名前最近保存的内容。失败不会发布部分文件，恢复沿用现有历史版本接口，无需数据库迁移。

验收命令 `pnpm verify:file-rename` 使用真实 MySQL、API 和 Vite 代理，默认地址 `http://127.0.0.1:5173`，可用 `XHM_WEB_ORIGIN` 覆盖。脚本创建临时项目，覆盖目录与中文文件名、内容哈希、旧/新版本预览、同名保护、无效输入、二进制资源、检查点恢复和并发版本冲突，完成后清理自身项目。`XHM_KEEP_FIXTURE=1` 可保留验收项目用于浏览器检查，需在检查结束后清理该项目。

架构校验、typecheck、lint、117 项测试、生产构建和真实接口验收通过。Chrome 已验证紧凑弹窗、同名错误、回车确认、改名后自动选中与预览/编辑器更新、未保存保护、Esc 取消保留草稿、保存后重命名和历史记录。临时验收项目已清理，未新增外部模型调用。
