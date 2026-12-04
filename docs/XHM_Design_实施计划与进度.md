# XHM_Design v0.1 实施计划与进度

> 基线文档：`XHM_Design_PRD_v0.1.md`、`XHM_Design_技术架构与工程实现规范_v0.1.md`  
> 启动日期：2026-11-14  
> 状态说明：`待开始` / `进行中` / `已完成` / `受阻`

## 1. 实施目标

首版围绕一条可验证闭环实施：

`创建项目 → 管理真实 HTML/CSS/JS 文件 → 编辑并提交 revision → 隔离预览 → 历史恢复 → ZIP 导出 → AI 原子修改`

项目文件是唯一设计源。AI 输出、聊天消息、编辑器草稿和预览会话均不得成为另一套文件事实来源。

## 2. 已确认的实现决策

| 决策 | 结论 |
|---|---|
| 工程结构 | pnpm workspace：`apps/webapi`、`apps/webapp`、`packages/contracts` |
| 语言与模块 | TypeScript strict + ESM；技术规范允许以 TS 保持同等分层 |
| WebApp | React、Vite、React Router、TanStack Query、Monaco Editor |
| WebAPI | Koa 2、Router/Controller/Service/Repository 分层、`/api/v1` |
| 数据 | Sequelize 6 + MySQL migrations；不使用 `sync({ alter: true })` |
| 文件 | 本地不可变 BlobStore（SHA-256）+ MySQL manifest，可替换为对象存储 |
| 并发 | 整项目 `currentRevisionId` 乐观 CAS；所有写入携带 `baseRevisionId` |
| 预览 | 独立监听端口的只读 Preview App、短时 Session、iframe sandbox、CSP |
| AI | ProviderAdapter + 标准文件操作；Provider 无直接文件写权限 |
| 部署边界 | MVP 单用户、仅环回地址；跨设备或公网部署前必须增加认证授权 |

## 3. 里程碑与验收门槛

### M0：规划与契约

- 明确 P0/P1/非目标、工程边界和阶段顺序。
- 建立实施计划、进度记录和共享 Zod 契约。
- 验收：计划可追踪到 PRD FR-01～FR-08 和 AC-01～AC-13。

### M1：工程基座

- 建立 pnpm workspace、严格 TypeScript、ESM、环境解析、日志、错误信封。
- 建立 React/Vite 和 Koa 的可独立测试入口、VS Code 调试配置。
- 验收：结构校验、typecheck、单元测试、生产构建通过。

### M2：文件与 Revision 事务

- 实现 Project、ProjectFile、ProjectRevision、RevisionFile migrations/models。
- 实现 PathGuard、不可变 BlobStore、RevisionCommitService 和项目/文件 API。
- 验收：非法路径被拒绝；写入失败不改变当前 revision；过期基线返回 409。

### M3：非 AI 工作台

- 实现项目列表、创建/重命名/删除、文件树、Monaco 编辑和保存状态。
- 实现桌面/平板/手机视口与工作台完整加载、空、错误、冲突状态。
- 验收：不接模型即可完成创建、编辑、多页切换与保存。

### M4：预览、历史与导出

- 实现短时 PreviewSession、只读 Preview App、sandbox/CSP。
- 实现检查点列表、恢复为新 revision、固定 revision 的流式 ZIP。
- 验收：AC-04、AC-09、AC-10、AC-11、AC-12。

### M5：AI 设计闭环

- 实现 DesignTask 生命周期、ContextBuilder、ChangeValidator、ProviderAdapter。
- 接通一个真实 Provider；实现 REST + SSE、取消、冲突和错误归一化。
- 验收：AC-01、AC-02、AC-03、AC-05、AC-06、AC-07、AC-08、AC-13。

### M6：可靠性与交付验收

- 完成故障注入、一致性审计、日志脱敏、Blob GC 和安全回归。
- 完成 AC-01～AC-13 自动化或可重复的人工验收记录。
- 验收：未验证的运行边界被明确列出，不以静态检查替代真实安全/数据库验证。

## 4. 当前进度

| 里程碑 | 状态 | 完成情况 | 下一验收点 |
|---|---|---|---|
| M0 规划与契约 | 已完成 | 计划、技术决策、共享 Zod 契约已落地 | 随功能迭代维护契约 |
| M1 工程基座 | 已完成 | 结构、typecheck、lint、test、build 已通过 | MySQL 与浏览器运行基线 |
| M2 文件与 Revision | 进行中 | Model、migration、BlobStore、PathGuard、CAS 提交已实现 | 真实 MySQL 与并发故障注入 |
| M3 非 AI 工作台 | 进行中 | 项目列表、本地文件夹导入、Monaco、文件操作、三栏编辑布局和状态 UI 已实现 | 浏览器端到端验收 |
| M4 预览/历史/导出 | 进行中 | PreviewSession、CSP、历史恢复、ZIP 已实现 | 隔离与下载运行验收 |
| M5 AI 设计闭环 | 已完成 | ProviderAdapter、ContextBuilder、ChangeValidator、任务生命周期、REST/SSE、取消、工作台交互已落地 | 配置真实密钥后复跑外部 Provider E2E |
| M6 可靠性与验收 | 进行中 | Phase 2 mock Provider 数据库/代理/浏览器闭环已自动化验收 | 真实 Provider、生产隔离与故障注入 |

## 5. 实施记录

### 2026-11-14｜项目启动

- 完整审阅产品与技术基线，确认 MVP 不包含拖拽画布、团队协同、项目托管和框架代码生成。
- 选择 TypeScript pnpm monorepo；保留技术规范定义的 React/Koa/Sequelize/MySQL 边界。
- 确认先实现非 AI 工作台，再接 Provider，最后做持续迭代与可靠性。
- 尚未把任何脚手架或静态界面记作已完成功能。

### 2026-11-14｜Phase 1 首个实现节点

- 完成 pnpm TypeScript monorepo、共享契约、Koa/React 基座和真实项目领域替换。
- 完成不可变 Blob、路径校验、整项目 revision CAS、项目/文件 API 和 migration。
- 完成项目列表、桌面工作台、Monaco 编辑、三种预览宽度、历史恢复和 ZIP 导出界面。
- 完成独立端口 Preview App、短时只读 Session、iframe sandbox 和 CSP 基线。
- 架构校验、typecheck、lint、14 个测试和生产构建全部通过。
- Docker daemon 未运行且本机没有 MySQL 服务；数据库、代理、浏览器和预览安全边界仍按未验证记录。

### 2026-11-17｜Phase 2 AI 设计闭环

- 完成可替换的 ProviderAdapter：确定性 Mock Provider 与服务端 OpenAI Responses API 适配器；真实适配器使用 Structured Outputs，并在应用层继续执行 Zod、路径、范围和配额校验。
- 完成基线 ContextBuilder、PAGE 直接依赖筛选、PROJECT 文本上下文、上下文预算与 ChangeValidator；Provider 不接触 BlobStore、Repository 或 Revision 写接口。
- 完成任务 QUEUED → RUNNING → VALIDATING → COMMITTING → 终态执行器、单项目并发限制、幂等创建、取消、冲突、错误归一化和进程重启中断收敛。
- 完成 REST、持久化 SSE、稳定事件 ID、`Last-Event-ID` 重放、心跳与权威状态查询降级。
- 完成工作台模型状态、PAGE/PROJECT 指令、对话历史、实时进度、取消、终态反馈和成功后文件/预览刷新。
- 真实 MySQL migration 与重复迁移通过；`verify:phase2` 通过两轮生成、SSE 重放、人工保存冲突、取消不落盘和消息持久化；Chrome 中完成创建、执行、revision 更新与 iframe 刷新验收。
- 架构校验、typecheck、lint、24 个测试和生产构建通过。真实 OpenAI 出站调用因未配置 `MODEL_API_KEY` 未运行，适配器响应/429/未配置路径已由契约测试覆盖。

### 2026-11-19｜编辑工作台布局收敛

- 工作台主区域调整为“文件列表 → 预览/代码 → AI 对话”的横向三栏结构，AI 对话固定在最右侧，预览/代码区自适应占用中央剩余空间。
- 文件列表收窄，并压缩品牌顶栏、项目工具栏、面板标题栏、底部状态栏、预览边距、对话间距和历史抽屉，减少提示性与周边 UI 对核心编辑空间的占用。
- WebApp 共用组件与工作台控件的圆角统一为不超过 `3px`；预览容器和 Monaco 编辑器工具栏同步遵循该约束。
- 全局字体栈调整为 Monaco 优先并补充 Geist 与中英文系统字体回退；文件列表、AI 对话区及任务范围切换统一使用 `12px` 字号。
- 保留 1024px 桌面工作台门槛、预览/代码 Tab、三种预览宽度、任务状态、历史恢复和导出行为，布局改动不改变数据与任务协议。

### 2026-11-19｜本地 HTML 文件夹导入

- 项目列表新增本地文件夹选择入口；浏览器读取目录并保留文件夹内部相对路径，以文件夹名作为项目名，导入成功后直接进入工作台。
- 新增共享 `ImportProjectInput` Zod 契约与 `POST /api/v1/projects/import`，支持 HTML、CSS、JS、JSON、P0 图片及字体白名单，并使用 Base64 承载二进制原始字节。
- 服务端复用 PathGuard、BlobStore 和 `createInitial` 数据库事务，导入结果直接形成 revision 1；要求至少一个 HTML，拒绝危险/重复路径、不支持类型和超配额内容。
- 普通 JSON API 保持 3 MiB 正文限制，仅导入端点放宽到 70 MiB 传输上限，以容纳 50 MiB 项目的 Base64 开销。
- 新增前端目录解析、后端导入准备、契约与 API 边界测试；Phase 1 E2E 脚本补充导入文本/图片、读取和清理流程。
- 架构校验、typecheck、lint、32 个测试和生产构建通过；本机 Docker/MySQL 未运行，因此真实数据库写入、Vite 代理和浏览器目录选择联合流程仍待运行验收。

## 6. 风险与验证项

- MySQL migration、Phase 2 CAS 冲突已在真实 MySQL 上验证；Blob 写失败、数据库事务异常等故障注入仍需继续补齐。
- 本地不同端口不等于生产级站点隔离；预览安全需在生产域名/Cookie 策略下复验。
- Monaco 和大文件性能、单项目配额、模型上下文预算需要真实项目测量。
- 真实 Provider 的模型 ID、结构化输出和额度属于部署配置，不在代码中硬编码。
