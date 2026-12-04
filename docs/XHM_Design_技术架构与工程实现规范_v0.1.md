# XHM_Design（小红帽设计工作室）｜技术架构与工程实现规范 v0.1

> **文档类型**：技术架构与工程实现规范（Engineering Design / Implementation Guide）  
> **产品名称**：XHM_Design / 小红帽设计工作室  
> **技术文档版本**：v0.1  
> **对应产品文档**：《XHM_Design 产品设计文档 v0.1》  
> **编制日期**：2026-11-14  
> **文档状态**：MVP 开发基线（设计建议，部分参数需在实施时验证）  
> **适用范围**：桌面 Web 工作台、Web API、项目文件持久化、AI 模型接入、HTML 隔离预览、历史版本和导出

---

## 0. 文档目的及约束

本规范将 PRD 中的“AI 创建 → 真实预览 → AI/人工修改 → 历史恢复 → 源码导出”映射为可实施的工程模块、持久化结构、接口契约、任务流程、部署边界和验收测试。

### 0.1 不可偏离的产品约束

| 约束 | 工程化含义 |
|---|---|
| HTML First | 项目由真实 `.html`、`.css`、`.js` 及本地资源组成，不能引入一套独立画布/节点 JSON 作为设计真相。 |
| Single Source of Truth | 源码编辑、AI 变更、预览、历史、ZIP 导出读取同一套已提交文件状态。 |
| Model Agnostic | WebApp 不知道供应商专有协议；Provider Adapter 不负责直接写文件。 |
| Reversible Changes | 成功变更均可追溯；历史恢复生成新修订而非破坏已有历史。 |
| Secure Preview | AI 生成的 HTML/JS 作为不可信代码隔离执行。 |
| Minimal MVP | 不做 Figma 画布、可视化拖拽、框架代码生成、团队协作或商业额度系统。 |

本规范**不修改**《产品设计文档 v0.1》的版本号。为避免模糊，文档中的 **P0** 表示第一版交付必需；**P1** 表示保留设计接口、暂不要求实现。

### 0.2 关键技术决策（ADR 摘要）

| ID | 决策 | 理由 |
|---|---|---|
| ADR-01 | React WebApp + Koa2 WebAPI，分离运行与部署 | 满足常规 Web 开发与调试习惯，业务边界清晰。 |
| ADR-02 | Sequelize + MySQL 存储结构化状态 | 适合项目元数据、版本索引、AI 任务、对话与事务控制。 |
| ADR-03 | 文件内容采用**不可变 Blob + 数据库引用** | 解决“数据库与磁盘无法共享原子事务”的一致性问题。 |
| ADR-04 | 整项目递增 revision / 乐观并发校验 | 避免 AI 变更覆盖人工编辑，支持跨文件整体提交。 |
| ADR-05 | Provider Adapter + 统一文件变更协议 | 适配不同模型，不让模型直接控制项目存储。 |
| ADR-06 | AI 任务异步执行 + SSE 单向事件通道 | 便于管理任务生命周期、显示进度、取消和重连。 |
| ADR-07 | 独立预览站点 + iframe sandbox + CSP | 防止 HTML/JS 触及工作台高权限上下文。 |
| ADR-08 | P0 只支持静态 Web 设计项目 | 不执行 npm install、构建脚本、用户服务端代码或部署。 |

> **实现原则**：先保证文件状态、并发一致性、安全隔离正确，再优化 AI 局部编辑效果和体验。

---

## 1. 系统总体架构

### 1.1 模块拓扑

```mermaid
flowchart TB
  U[开发者浏览器] --> W[React WebApp]
  W -->|REST / SSE| A[Koa2 WebAPI]
  W -->|受限 iframe| P[独立 Preview Origin]
  A --> PS[Project / File Service]
  A --> DS[Design Task Service]
  A --> HS[History / Export Service]
  DS --> CTX[Context Builder]
  CTX --> MR[Model Provider Registry]
  MR --> M1[Provider A]
  MR --> M2[Provider B]
  DS --> APP[Change Validator + Commit Service]
  APP --> PS
  PS --> DB[(MySQL)]
  PS --> FS[(Immutable Blob Store)]
  HS --> DB
  HS --> FS
  P -->|只读资源| PREV[Preview Read Gateway]
  PREV --> DB
  PREV --> FS
```

**请求路径区分**：

- **工作台路径**：浏览器 → WebApp → WebAPI → 数据库/文件存储。
- **AI 路径**：WebAPI → 设计任务 → 上下文组装 → Provider → 变更校验 → 原子提交。
- **预览路径**：浏览器受限 iframe → 独立预览 Origin → 只读文件网关；不调用 WebAPI 的写操作。
- **导出路径**：WebAPI 按指定 revision 查询文件清单 → 流式打包 ZIP。

### 1.2 最小部署单元

| 部署单元 | 责任 | P0 部署方式 |
|---|---|---|
| `webapp` | React 页面、编辑器、任务进度 UI | Vite 构建后静态托管 |
| `webapi` | 业务 API、设计任务、模型适配、文件提交 | Node.js 进程 |
| `preview-gateway` | 预览资源只读访问、隔离响应头 | 可与 WebAPI 共用代码仓库/进程，但**必须经独立 Origin 暴露** |
| MySQL | 结构化元数据、事务、文件索引 | 单实例起步 |
| Blob Store | HTML/CSS/JS/图片不可变内容 | 单机本地持久卷起步；后续可接对象存储 |

**注意**：“独立 Origin”不等于“独立服务器进程”。同一 Koa 进程可以根据 Host 路由到不同服务，但公开网络的预览 Origin、Cookie、CORS/CSP 和权限必须独立配置。生产环境更建议单独的可注册域名（不同站点），而不是仅使用 `app.example.com` 与 `preview.example.com` 两个子域。

### 1.3 MVP 运行约束

- 默认作为单用户/小规模自托管工作台设计；对公网部署必须增加认证、访问控制、HTTPS 和速率限制。
- 不假设“个人工具”天然安全：来自模型的 HTML 依然是不可信执行内容。
- 首版 API 不要求单独的队列中间件；采用数据库任务表 + 进程内执行器，但**仅适用于单执行器部署**。扩容多实例前需要引入租约/任务领取机制或可靠任务队列。
- 一切项目输出都可离线归档，不因 Provider 更换而迁移文件格式。

---

## 2. 技术栈与工程初始化

### 2.1 推荐技术栈

| 层 | 选择 | 说明 |
|---|---|---|
| WebApp | React + Vite | SPA 工作台，保持纯前端构建链路。 |
| WebApp 状态 | React Hooks + 轻量状态容器（按需） | 避免过早引入大型状态框架。 |
| 代码编辑器 | Monaco Editor | HTML/CSS/JS 高亮、查找、编辑与模型切换。 |
| HTTP 客户端 | `fetch` | 统一封装错误、Revision/ETag 和取消。 |
| WebAPI | Node.js（受支持的 LTS）+ Koa2 + Router | ESM；明确 Router/Controller/Service/Repository 分层。 |
| 数据库 | MySQL + Sequelize | 使用项目已验证的稳定版本；生产 Schema 使用 migrations。 |
| 文件存储 | Node.js `fs` / 可替换 BlobStore | 不可变内容、基于 SHA-256 去重。 |
| 模型接入 | 自定义 `ProviderAdapter` | 首版实现一个实际 Provider，其他通过接口扩展。 |
| 任务进度 | SSE（`text/event-stream`） | 任务单向事件；启动/取消通过 REST。 |
| 导出 | 服务端 ZIP Stream | 从 RevisionManifest 读出文件，不读取浏览器内编辑器状态。 |
| 测试 | Vitest（单元）/ API 集成测试 / Playwright（E2E） | 测试重点放在文件一致性、冲突和预览安全。 |
| 进程管理 | PM2 或容器进程管理 | 运行单执行器；不要未经改造直接多进程竞争任务。 |

**语言选择**：按照既有 Web 项目习惯，MVP 建议 **JavaScript（ESM）+ JSDoc/JSON Schema 契约**，React 使用 JSX。后续可以迁移 TypeScript，但先把 API 契约做严格；如果团队更偏好 TS，可保持同一分层结构直接采用 TS。

### 2.2 仓库结构

建议 `pnpm workspace` 管理双项目，暂不强制引入 Turborepo。两个应用均独立拥有 `package.json` 与同级 `src/`。

```text
xhm-design/
├── pnpm-workspace.yaml
├── package.json
├── .env.example
├── .gitignore
├── docs/
│   ├── PRD_v0.1.md
│   ├── ENGINEERING_v0.1.md
│   └── api-contract.md
├── apps/
│   ├── webapp/
│   │   ├── package.json
│   │   ├── vite.config.js
│   │   └── src/
│   │       ├── app/
│   │       ├── pages/
│   │       ├── features/
│   │       ├── components/
│   │       ├── services/
│   │       ├── hooks/
│   │       └── styles/
│   └── webapi/
│       ├── package.json
│       ├── migrations/
│       ├── scripts/
│       └── src/
│           ├── app.js
│           ├── server.js
│           ├── config/
│           ├── routes/
│           ├── controllers/
│           ├── services/
│           ├── repositories/
│           ├── models/
│           ├── modules/
│           ├── middlewares/
│           ├── providers/
│           ├── storage/
│           ├── jobs/
│           ├── utils/
│           └── errors/
├── packages/
│   └── contracts/
│       ├── schemas/
│       └── events.js
└── tests/
    └── e2e/
```

**目录边界**：

- `models/`：每张表一个模型文件，例如 `Project.js`、`ProjectFile.js`、`ProjectRevision.js`。
- `repositories/`：仅负责查询/持久化，不组装模型 Prompt。
- `services/`：业务编排，统一提交、版本恢复、任务状态推进。
- `providers/`：只做模型协议转换、认证与响应归一化，不拥有数据库事务。
- `storage/`：BlobStore、ZIP 输出、路径规范化、存储一致性校验。
- `packages/contracts/`：共用 API/事件 schema；不允许把服务端密钥配置导入前端。

### 2.3 推荐包边界与依赖规则

```text
Router → Controller → Service → Repository → Sequelize/MySQL
                          │
                          ├→ BlobStore
                          ├→ DesignTask / ProviderAdapter
                          └→ Preview / Export
```

- Controller 只处理 HTTP 输入输出、身份、参数与状态码；不直接操作 Sequelize。
- Service 可组合 Repository，但不可引入 `ctx` 或 React 组件。
- Repository 不做复杂跨模块业务决策；事务在 Service 边界开始和结束。
- Provider Adapter 不拥有 `projectId` 写入权限；输出仅是候选变更。
- 前端 UI 不直接访问预览存储、MySQL 或供应商 API。

---

## 3. WebApp 模块设计（React）

### 3.1 路由

| 路由 | 组件 | 功能 |
|---|---|---|
| `/projects` | `ProjectListPage` | 项目列表、创建、重命名、删除。 |
| `/projects/:projectId` | `ProjectWorkbenchPage` | 主工作台，恢复上次页面和工作视口。 |
| `*` | `NotFoundPage` | 提示并返回项目列表。 |

### 3.2 工作台组件树

```text
ProjectWorkbenchPage
└── WorkbenchLayout
    ├── ProjectToolbar
    │   ├── ProjectTitle
    │   ├── TargetScopeSwitch
    │   ├── HistoryEntry
    │   └── ExportButton
    ├── FileExplorer
    │   ├── ProjectFileTree
    │   └── FileActions
    ├── ChatPanel
    │   ├── MessageList
    │   ├── TaskProgress
    │   └── PromptComposer
    ├── DesignPane
    │   ├── DesignTabs (Preview / Code)
    │   ├── ViewportSelector
    │   ├── PreviewFrame
    │   └── SourceEditor (Monaco)
    ├── HistoryDrawer
    └── WorkbenchStatusBar
```

### 3.3 推荐 feature 目录

```text
features/
├── projects/
│   ├── api.js
│   ├── hooks.js
│   └── components/
├── files/
│   ├── api.js
│   ├── editor-session.js
│   ├── hooks.js
│   └── components/
├── design-chat/
│   ├── api.js
│   ├── task-events.js
│   ├── task-state.js
│   └── components/
├── preview/
│   ├── api.js
│   ├── viewport.js
│   └── components/
├── history/
│   └── components/
└── export/
    └── api.js
```

### 3.4 前端状态划分

| 状态 | 归属 | 说明 |
|---|---|---|
| 项目列表、文件树、当前 revision | Server State | 由 API 返回；任何成功提交后刷新或按结果更新。 |
| 选中页面、面板宽度、预览视口 | UI State | 本地状态，允许记忆但不作为项目源码。 |
| Monaco 当前输入内容、dirty 标记 | Editor State | 本地草稿，只有 API 提交成功才成为正式文件。 |
| 对话消息、设计任务进度 | Server State + 临时事件 | 服务端持久化消息/任务，SSE 事件仅用于呈现进展。 |
| 预览会话、预览 URL | Ephemeral State | 有时效、只读，不写入导出文件。 |

**单一事实来源**：Monaco 未保存的文本**不是**项目正式版本；AI 提交与导出只基于服务端已提交 revision。若存在未保存草稿，AI 发起前必须先保存成功，或者明确阻止 AI 任务并提醒用户。

### 3.5 源码编辑器的保存规则

- P0 采用显式 `Cmd/Ctrl + S`，并可提供 1–2 秒输入停止后的可配置自动保存。
- `dirty = true` 时不要自动覆盖本地 Monaco 内容（即使远端版本发生变化）。
- 保存请求带 `baseRevisionId`；冲突返回 `409 REVISION_CONFLICT`。
- 发生冲突显示：当前草稿、服务端新版本的基本差异提示，以及“重新读取 / 保留草稿并手动合并”操作。
- 所有编辑成功均产生技术 revision；只有 AI 成功操作、人工明确“保存检查点”和恢复操作默认展示为用户可见的历史检查点。避免一次敲字产生大量历史条目。
- 文件切换时保留编辑器光标/滚动位置；大文件采用按需加载编辑器模型。

### 3.6 PreviewFrame 设计

```jsx
function PreviewFrame({ previewUrl, width }) {
  return (
    <div className="preview-viewport" style={{ width }}>
      <iframe
        title="XHM_Design Preview"
        src={previewUrl}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
      />
    </div>
  );
}
```

说明：

1. `src` 指向**独立预览 Origin**，不指向主 WebApp 源码接口。
2. `sandbox` **不添加 `allow-same-origin`、`allow-top-navigation`、`allow-popups`、`allow-forms`**；允许脚本仅为了验证页面前端交互。
3. React 页面不得访问 iframe DOM；预览刷新以更新 `src` 的 Revision/会话 URL 为主。
4. 页面链接导航限制在同一预览会话内；导航到外站、顶层跳转和提交表单默认拦截或禁用。
5. 预览宽度建议：桌面 1280、平板 768、手机 390 CSS 像素，均可按布局容器缩放；高度独立滚动。以上是预设值，不是固定设计尺寸。

### 3.7 与 PRD 的功能映射

| PRD | WebApp Feature | 后端 Service |
|---|---|---|
| FR-01 项目与文件 | `projects`, `files` | `ProjectService`, `FileService` |
| FR-02 AI 对话 | `design-chat` | `DesignTaskService` |
| FR-03 上下文与修改 | `design-chat` 的范围选择 | `ContextBuilder`, `ChangeService` |
| FR-04 实时预览 | `preview` | `PreviewSessionService`, `PreviewGateway` |
| FR-05 源码编辑 | `files` | `FileService`, `RevisionCommitService` |
| FR-06 历史与恢复 | `history` | `RevisionService` |
| FR-07 导出 | `export` | `ExportService` |
| FR-08 模型配置 | 任务状态展示 | `ProviderRegistry` |

---

## 4. Koa2 WebAPI 分层规范

### 4.1 核心业务模块

```text
src/modules/
├── project/
├── project-file/
├── revision/
├── design-task/
├── conversation/
├── preview/
└── export/
```

如果使用横向目录（`controllers/`, `services/`, `repositories/`），采用以下命名规则：`ProjectController.js`、`ProjectService.js`、`ProjectRepository.js`。业务模块增长后再收拢为垂直模块，不应为 MVP 强行引入 DDD 框架。

### 4.2 Koa 中间件链

```text
Request
  → requestId / requestLog
  → top-level error boundary
  → security headers / body size limit
  → authentication + project authorization（公网部署必需）
  → router + input schema validation
  → controller
  → service
  → repository / provider / storage
  → response mapping
```

Koa 的 `await next()` 自上而下进入、再自下而上返回；统一异常边界负责将内部错误映射为 HTTP 错误结构，禁止直接返回密钥、上游模型原始完整请求或服务器路径。

示意：

```js
// src/app.js — ESM 示例
import Koa from 'koa';
import bodyParser from 'koa-bodyparser';
import router from './routes/index.js';
import { errorBoundary } from './middlewares/errorBoundary.js';
import { requestId } from './middlewares/requestId.js';

export function createApp() {
  const app = new Koa();
  app.use(errorBoundary);
  app.use(requestId);
  app.use(bodyParser({ jsonLimit: '3mb' }));
  app.use(router.routes());
  app.use(router.allowedMethods());
  return app;
}
```

示例省略认证、CSP 和业务路由参数校验，不能直接作为公网部署的完整安全配置。

### 4.3 API 约定

- API 前缀：`/api/v1`；资源名使用复数，例如 `/projects`。
- `Content-Type: application/json`；UTF-8 编码；明确文件上传采用二进制流/多段表单。
- 所有变更 API 要求显式 `baseRevisionId` 或等效条件版本，不能仅依靠前端预检。
- 业务错误结构统一：`{ code, message, details?, requestId }`。
- 需要重复调用容错的创建任务接口支持 `Idempotency-Key`（作用域为用户/项目 + API 类型）。
- 对大文件与 ZIP 用流式响应，不将整个项目读入内存再一次性发送。
- 认证：本机单用户模式仅允许环回地址绑定；一旦跨设备/公网访问，必须增加授权层。

---

## 5. MySQL 数据模型与表关系

### 5.1 主实体

```mermaid
erDiagram
  PROJECT ||--o{ PROJECT_FILE : has
  PROJECT ||--o{ PROJECT_REVISION : records
  PROJECT_REVISION ||--o{ REVISION_FILE : contains
  PROJECT ||--o{ CONVERSATION : has
  CONVERSATION ||--o{ MESSAGE : includes
  PROJECT ||--o{ DESIGN_TASK : runs
  DESIGN_TASK ||--o{ TASK_EVENT : emits
  PROJECT_REVISION ||--o{ DESIGN_TASK : base_or_result
  PROJECT ||--o{ PREVIEW_SESSION : owns
```

### 5.2 表设计（建议字段）

**`projects`**

| 字段 | 类型 | 约束 |
|---|---|---|
| `id` | CHAR(36) | PK，UUID |
| `name` | VARCHAR(120) | 非空 |
| `current_revision_id` | CHAR(36) | 当前文件状态指针，可空（初始化过程） |
| `revision_number` | BIGINT UNSIGNED | 单项目单调递增，默认 0 |
| `created_at / updated_at` | DATETIME(3) | 非空 |
| `deleted_at` | DATETIME(3) | 软删除可选 |
| `owner_id` | CHAR(36) | 多用户模式预留；正式开放网络访问时启用授权 |

**`project_files`**（当前版本索引，非历史正文）

| 字段 | 类型 | 约束 |
|---|---|---|
| `id` | CHAR(36) | PK |
| `project_id` | CHAR(36) | FK/索引 |
| `path` | VARCHAR(512) | 项目内规范相对路径 |
| `blob_hash` | CHAR(64) | SHA-256 十六进制摘要 |
| `byte_size` | BIGINT UNSIGNED | 内容大小 |
| `mime_type` | VARCHAR(120) | 服务端确定的内容类型 |
| `last_revision_id` | CHAR(36) | 上次变更 revision |
| `created_at / updated_at` | DATETIME(3) | 非空 |

唯一键：`UNIQUE(project_id, path)`。删除文件意味着从当前索引移除，历史修订继续保留引用。

**`project_revisions`**

| 字段 | 类型 | 约束 |
|---|---|---|
| `id` | CHAR(36) | PK |
| `project_id` | CHAR(36) | FK + 索引 |
| `number` | BIGINT UNSIGNED | 项目内递增序号 |
| `parent_revision_id` | CHAR(36) | 父 revision |
| `source` | ENUM 或 VARCHAR | `INIT` / `AI` / `MANUAL` / `RESTORE` |
| `is_checkpoint` | BOOLEAN | 是否作为用户可见检查点 |
| `task_id` | CHAR(36) | AI 来源可空 |
| `summary` | VARCHAR(500) | 变更摘要 |
| `created_at` | DATETIME(3) | 非空 |

唯一键：`UNIQUE(project_id, number)`。

**`revision_files`**（revision 的完整文件清单）

| 字段 | 类型 | 约束 |
|---|---|---|
| `revision_id` | CHAR(36) | 复合 PK |
| `path` | VARCHAR(512) | 复合 PK |
| `blob_hash` | CHAR(64) | 不可变文件内容地址 |
| `byte_size` | BIGINT UNSIGNED | 非空 |
| `mime_type` | VARCHAR(120) | 非空 |

> P0 选择**完整文件清单快照**，不必实现 Git 式增量树或复杂差分存储。由于正文按 hash 去重，版本清单的重复不会重复保存大段文件内容。以后文件数量增长，可替换快照表示形式，但需保留按 revision 恢复文件清单的语义。

**`conversations` / `messages`**

- `conversations`：`id`, `project_id`, `created_at`, `updated_at`。
- `messages`：`id`, `conversation_id`, `role`(`user`/`assistant`/`system-event`), `content`, `task_id`, `created_at`。
- 会话消息只是意图与结果记录，不是文件事实来源；任务失败也可记录失败摘要。

**`design_tasks`**

- `id`, `project_id`, `conversation_id`, `user_message_id`。
- `scope` (`PAGE` / `PROJECT`), `target_path`（范围为 PAGE 时必须）。
- `base_revision_id`, `result_revision_id`（可空）。
- `status` (`QUEUED`, `RUNNING`, `VALIDATING`, `COMMITTING`, `SUCCEEDED`, `FAILED`, `CANCELLED`, `CONFLICT`)。
- `provider_type`, `model_id`, `error_code`, `summary`, `cancel_requested_at`。
- `started_at`, `finished_at`, `created_at`, `updated_at`。

**`task_events`**（断线恢复需要时使用）

- `id`（每任务内有序 ID）, `task_id`, `event_type`, `payload_json`, `created_at`。
- 不持久化每个 token；仅存任务状态变化、提交结果和必要的任务摘要。细粒度生成进度只在连接存续时展示。

**`preview_sessions`**

- `id`（不可猜测随机值）, `project_id`, `revision_id`, `expires_at`, `created_at`, `revoked_at`。
- 仅用于已授权后创建短时**只读**预览会话；预览域不得因该 ID 获取工作台其他权限。

### 5.3 索引与迁移

- `project_files(project_id, path)` 唯一。
- `project_revisions(project_id, number)` 唯一；`(project_id, created_at)` 便于历史查询。
- `design_tasks(project_id, created_at)`、`(status, created_at)` 便于工作台列表与单实例任务执行器检索。
- `messages(conversation_id, created_at)` 便于对话查询。
- 所有表结构变更通过 Migration 管理，不允许部署时对生产数据库直接 `sequelize.sync({ alter: true })`。
- 关系引用和 Blob 可用性需要周期性一致性检查；MySQL FK 可约束记录关系，但不能校验磁盘 Blob 存在。

---

## 6. 文件存储与唯一状态源

### 6.1 为什么不只用 `project-dir/*.html` 直接覆盖

直接将所有项目文件保存在可写目录，并在生成时依次 `writeFile`，会遭遇：

1. 生成第二个文件时报错，前一个文件已经覆盖；跨文件提交不是原子的。
2. MySQL 版本记录与磁盘写入无法组成同一个数据库事务。
3. 浏览器预览可能读到半完成的文件集合。
4. 快照恢复需要额外拷贝目录或维护复杂备份。

因此，P0 推荐将**文件内容不可变**与**项目文件指针可变**分离。

### 6.2 BlobStore 结构

```text
<data-root>/
├── blobs/
│   ├── a1/
│   │   └── a1b2c3...（SHA-256 完整 hash）
│   └── fe/
│       └── fedcba...
├── tmp/
│   └── upload-<random-id>
└── exports/
    └── <临时文件，完成后过期清理>
```

Blob Store 内**不用用户提供的文件路径命名存储对象**。项目中的 `styles/global.css` 只存于 MySQL 清单；其正文地址由 `sha256(content)` 决定。

```js
// 接口示意，不是完整存储实现
export class BlobStore {
  async putBytes(buffer) { /* -> { hash, byteSize } */ }
  async getStream(hash) { /* -> Readable */ }
  async exists(hash) { /* -> boolean */ }
  async deleteUnreferenced(hashes) { /* GC only */ }
}
```

`putBytes` 的要求：写入同一文件系统的临时文件 → 完整写入/冲刷 → 计算/核验 hash → 原子命名到 hash 路径（兼容已存在相同内容）→ 成功返回；生产环境应确认文件系统对 rename、fsync 与持久化语义的支持。对象存储后端则使用其原生条件上传与完整性校验能力。

### 6.3 文件路径规范（必须有单一实现）

允许：`index.html`、`pages/login.html`、`styles/tokens.css`、`assets/icon.png`。

拒绝：

- `/etc/passwd`、`C:\\...`、以 `/` 或盘符开头的绝对路径；
- `../`、`.` 路径段、重复编码的 `%2e%2e`、反斜杠路径穿越；
- NUL 字节、控制字符、空路径、超长路径；
- 保留路径（例如 `.env`、`.git/`、服务端配置文件）；
- 符号链接、设备文件、任意执行文件（P0 不接受上传 symlink）；
- URL、`file://`、外部文件系统路径作为项目文件键。

路径均使用**POSIX `/` 分隔的规范项目相对路径**，文件扩展名采取允许列表：P0 `.html`, `.css`, `.js`, `.json`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.ico`, `.woff`, `.woff2`。是否支持 SVG 需经过额外内容处理和导航安全检查后再开启。

**防护策略**：对 URL 解码次数、Unicode 规范化与路径分段校验做一致规定；禁止先拼接真实磁盘路径再检查是否安全。BlobStore 只通过服务端 hash 查找，不应让用户相对路径进入底层磁盘 API。

### 6.4 存储配额（初始建议，非产品既定限制）

| 项目 | P0 建议限制 |
|---|---:|
| 单项目文件数 | 100 |
| 单文本文件大小 | 2 MiB |
| 单资源文件大小 | 10 MiB |
| 单项目当前内容总量 | 50 MiB |
| 单次 AI 修改文件数 | 20 |
| 单次操作累计文本增量 | 10 MiB |

将这些限制集中到服务端配置并对 AI 上下文执行独立 token/大小预算控制。项目限制与模型上下文能力是两个不同指标。

---

## 7. 文件变更事务与版本一致性

### 7.1 全局 revision

每个项目有一个 `currentRevisionId`，每次成功保存（不论 AI、手动、恢复）生成新的 revision。**所有多文件操作以整个项目 revision 为并发基线**。

示例：

```text
r10：index.html、styles/global.css
  │
  ├── 用户编辑 styles/global.css → 提交 r11
  │
  └── AI 仍以 r10 生成 index.html → 提交时发现 r10 != r11 → 409 冲突
```

第一版采用整项目乐观锁，会产生少量“不同文件也冲突”的保守行为；这是有意的安全选择。之后可在此基础上演进文件级变更合并。

### 7.2 统一变更协议

```json
{
  "baseRevisionId": "revision-r10",
  "source": "AI",
  "summary": "更新登录页和全局按钮样式",
  "operations": [
    { "type": "upsert", "path": "login.html", "content": "<!doctype html>..." },
    { "type": "upsert", "path": "styles/global.css", "content": "..." }
  ]
}
```

约束：

- `upsert` 表示创建或更新；`delete` 表示删除，后者不接受 `content`。
- P0 文本改动传完整文件内容；二进制资源只能通过专用上传/存储引用流程。
- 删除/大范围覆盖需要清楚提示并由更上层权限规则决定是否允许。
- 请求按 Schema 校验，拒绝未知 `type`、重复路径、超限内容与含非法路径的操作。
- **模型文本不能自行决定成功写入**；服务端 Change Validator 拥有最终审核权。

### 7.3 原子提交算法（关键）

```mermaid
sequenceDiagram
  participant Client as WebApp / AI Task
  participant Commit as RevisionCommitService
  participant Blob as BlobStore
  participant DB as MySQL
  participant Preview as PreviewGateway
  Client->>Commit: operations + baseRevisionId
  Commit->>Commit: schema / path / quota validation
  Commit->>Blob: 写入全部新内容（不可变）
  Blob-->>Commit: blob hashes
  Commit->>DB: BEGIN TRANSACTION
  Commit->>DB: CAS 校验 current_revision_id
  alt 版本已改变
    DB-->>Commit: affectedRows = 0
    Commit->>DB: ROLLBACK
    Commit-->>Client: 409 REVISION_CONFLICT
  else 版本匹配
    Commit->>DB: 插入 revision + 完整清单
    Commit->>DB: 更新 project_files 当前指针
    Commit->>DB: 更新 projects.current_revision_id
    Commit->>DB: COMMIT
    Commit-->>Client: newRevisionId + changedFiles
    Client->>Preview: 刷新至新 revision
  end
```

实际代码中必须避免多个写事务死锁；可以先通过单项目行的条件更新 `UPDATE projects SET ... WHERE id=? AND current_revision_id=?` 获得排他更新权，再在同一事务里插入 revision、重建 `project_files`/`revision_files` 并提交。

**注意**：CAS 更新、Revision、当前文件索引、快照清单必须处于**同一个 MySQL 事务**。示例调用中要以受影响行数为判断依据，不能将 Sequelize `Model.update()` 返回数组本身当布尔值。

### 7.4 跨 MySQL 与 BlobStore 的一致性保证

MySQL 事务与文件系统不能自动组成一个原子事务。因此采用 **先写不可变 Blob，再提交数据库引用** 的方法：

- Blob 失败：禁止开始或完成数据库新 revision。
- Blob 成功、DB 失败：仅产生可回收的**孤儿 Blob**，不会导致项目文件引用部分提交。
- DB 提交成功：所有新引用的 Blob 必须事先验证存在且完整。
- 进程崩溃：使用临时文件清理和孤儿 Blob GC 恢复；禁止立刻删除尚可能在并发事务中引用的 Blob。
- 修订快照创建后视为不可变；Blob GC 按 `project_files`、`revision_files` 等所有活跃引用集合标记清扫，设置安全宽限期。
- 生产多机共享时不得使用各实例私有磁盘充当共同 BlobStore；需要共享持久卷或对象存储。

这并非“文件系统与数据库真正分布式原子提交”，而是通过**不可变写入 + 数据库原子指针切换**，实现对外可见文件状态的一次性发布。

### 7.5 AI 与手动编辑冲突

| 情况 | 处理 |
|---|---|
| AI 任务运行中，用户保存了文件 | AI 提交时基线不匹配 → `CONFLICT`，不能覆盖人工修改。 |
| 两个浏览器同时保存 | 先完成事务者成功，另一个返回 409。 |
| AI 同一项目连续发起任务 | P0 同项目最多一个正在执行的 AI 写任务；其他任务提示或排队。 |
| 用户仍有 Monaco 未保存草稿 | 前端先保存或阻止新 AI 任务；不能悄悄丢弃。 |
| 用户恢复历史 | 用选定 revision 的完整清单生成**新的** revision；旧历史不变。 |
| 请求断线后重试 | 使用操作 ID / `Idempotency-Key` 查询既有结果，避免重复提交。 |

### 7.6 人工编辑、检查点和历史

- `revision`：每个成功文件事务都会生成的技术版本。
- `checkpoint`：用户可理解的历史节点，例如“AI 生成登录页”“保存为方案 B”“恢复 r12”。
- 历史列表默认只展示 `is_checkpoint = true`；更细粒度技术记录可以保留供调试或高级模式查看。
- 恢复不修改任何旧 revision，只提交一个 `source=RESTORE` 的新 revision。
- 导出、预览和历史读取都需要指定明确 revision，避免在同一次输出过程中跨版本混读。

---
## 8. AI 设计引擎与模型适配

### 8.1 职责划分

```text
DesignTaskService
├── TaskManager            // 生命周期与取消控制
├── ContextBuilder         // 文件/规则/对话上下文
├── ProviderRegistry       // 根据配置选择适配器
│   └── ProviderAdapter    // 唯一的供应商相关层
├── ChangeValidator        // 文件操作协议与业务边界校验
├── RevisionCommitService  // 文件状态的一次性提交
└── TaskEventPublisher     // 进度事件
```

**Provider 可以生成内容，但不能拥有文件存储的写权限。** 因此换模型只需替换 `ProviderAdapter`，无需修改 Project、Revision 和 Preview 模块。

### 8.2 标准化任务输入

```js
// 统一设计任务（领域对象示意）
const designRequest = {
  taskId: 'uuid',
  projectId: 'uuid',
  conversationId: 'uuid',
  baseRevisionId: 'uuid',
  scope: { type: 'PAGE', targetPath: 'login.html' },
  instruction: '把登录页改成深色风格，保持导航结构',
  files: [
    { path: 'login.html', content: '<!doctype html>...' },
    { path: 'styles/global.css', content: ':root {...}' }
  ],
  projectFileManifest: [
    { path: 'index.html', byteSize: 1200 },
    { path: 'login.html', byteSize: 2300 },
    { path: 'styles/global.css', byteSize: 3200 }
  ],
  constraints: [
    '保留已有相对路径引用',
    '不要编辑未授权范围的文件',
    '仅输出标准的文件修改操作'
  ]
};
```

`files` 与 `projectFileManifest` 含义不同：前者是发送给模型的相关正文，后者是项目全量文件清单。不能默认把整个项目所有文件都拼进 Prompt。

### 8.3 设计任务生命周期

```mermaid
stateDiagram-v2
  [*] --> QUEUED
  QUEUED --> RUNNING
  RUNNING --> VALIDATING
  VALIDATING --> COMMITTING
  COMMITTING --> SUCCEEDED
  QUEUED --> CANCELLED
  RUNNING --> CANCELLED
  RUNNING --> FAILED
  VALIDATING --> FAILED
  VALIDATING --> CONFLICT
  COMMITTING --> FAILED
  COMMITTING --> CONFLICT
  SUCCEEDED --> [*]
  FAILED --> [*]
  CONFLICT --> [*]
  CANCELLED --> [*]
```

规则：

1. 创建任务时固化 `baseRevisionId`，从数据库读取当时文件内容。
2. 生成中的文本、候选 JSON、工具调用片段都只是临时结果，**不能逐 token 写入正式项目**。
3. 只有整组变更通过 Schema、路径、资源配额与版本检查后才进入提交。
4. 任务取消通过 `AbortController` 等机制尽力中止 Provider 请求；已进入最终提交且已成功提交的事务不能再伪装成“取消成功”。
5. 每轮任务都产生可审计的 `status`、`providerType`、`modelId`、基线和结果版本。
6. 需要控制每个项目的同时执行任务数量，避免对同一基线的多次生成相互覆盖。

### 8.4 Provider Adapter 接口

```js
// src/providers/ProviderAdapter.js — 领域层接口说明
export class ProviderAdapter {
  /**
   * @param {{ messages: Array, fileChangeSchema: object,
   *   signal?: AbortSignal, onProgress?: (event: object) => void }} input
   * @returns {Promise<{ summary: string, operations: Array, usage?: object }>}
   */
  async generateFileChanges(input) {
    throw new Error('Not implemented');
  }
}

// src/providers/ProviderRegistry.js — 选择实现，不写文件
export class ProviderRegistry {
  constructor(adapters) {
    this.adapters = adapters;
  }
  get(providerType) {
    const adapter = this.adapters.get(providerType);
    if (!adapter) throw new Error('PROVIDER_UNAVAILABLE');
    return adapter;
  }
}
```

实际适配器完成：

- 认证（服务端密钥或服务端可用凭据）；
- 模型 ID 映射、消息格式转换、最大输出限制；
- 能力差异处理（工具调用、结构化输出或普通文本）；
- 流式事件和取消信号适配；
- 超时、重试、频率限制、Provider 错误码归一化。

**不承诺所有模型具备相同的工具调用/结构化输出能力**。适配器需要提供可靠的标准输出转换路径，并在无法满足 Schema 时明确失败，而不是把原始回答强行当作文件写入。

### 8.5 标准文件变更 Schema（概念）

```json
{
  "type": "object",
  "required": ["summary", "operations"],
  "additionalProperties": false,
  "properties": {
    "summary": { "type": "string", "maxLength": 500 },
    "operations": {
      "type": "array",
      "minItems": 1,
      "maxItems": 20,
      "items": {
        "type": "object",
        "required": ["type", "path"],
        "properties": {
          "type": { "enum": ["upsert", "delete"] },
          "path": { "type": "string" },
          "content": { "type": "string" }
        },
        "additionalProperties": false
      }
    }
  }
}
```

严格校验还需增加 `if/then/else` 或应用层逻辑，保证 `upsert` 必须有 `content`、`delete` 不能有 `content`，且 paths 唯一、文件大小合法。**这里的 Schema 是示意，不是全部安全校验。** `baseRevisionId` 由服务端任务封装，不允许模型擅自改写。

### 8.6 上下文构建策略

对一次 AI 修改任务按以下优先级提供信息：

1. 系统/产品规则：文件操作协议、HTML First、禁止泄露密钥、修改范围。
2. 当前用户意图（该轮指令）、目标页面路径、作用范围。
3. 固定项目设计规则（如配色、排版与命名约定；P1 可配置）。
4. 文件清单 + 被修改页面正文 + 它直接引用的 CSS/JS。
5. 最近少量相关的对话摘要，而不是完整聊天记录。
6. 非必要旧版本不发送，避免模型对过期源文件做编辑。

**上下文窗口预算**：读取时标注每份文件的 `path` 和 hash；按关联度筛选；超限则缩小范围、请求用户改成目标页面或失败提示，不应静默截断某个文件中间内容导致无法复原。

**模型安全边界**：项目里的 HTML 注释、CSS 注释和外部文本可能包含提示注入指令。将其作为**低信任数据**，不得覆盖系统约束，不得要求模型泄露密钥、改操作范围或触发任意工具执行。

### 8.7 全文件替换与局部编辑

P0 推荐输出完整文件的 `upsert`，并通过限定修改范围、保留约束和一次性差异检查提升稳定性：

- 优点：跨模型兼容度高，容易审计并重建目标状态。
- 代价：长文件成本增加、局部修改可能造成不必要的全文件重写。
- 缓解：对比新旧 hash/文本差异，内容完全一致的文件不计入变更；如果本次修改无关文件过多，可拒绝或提示确认。
- P1：增加 `patch` 或 AST 辅助编辑，但不要将 patch 格式暴露成核心产品的数据模型。

### 8.8 错误与重试策略

| 错误 | 处理 |
|---|---|
| Provider 未配置/密钥无效 | 任务失败、保留项目文件，显示配置诊断。 |
| 限额、429、超时 | 适度退避重试，设置总时限；不能无限重试和产生重复提交。 |
| 模型返回非 JSON/缺字段 | 可以进行**有限次**结构修复尝试；仍失败则返回 `MODEL_OUTPUT_INVALID`。 |
| 任务中断或取消 | 不得留下已发布的半成品文件状态。 |
| 文件路径或范围越权 | `CHANGE_REJECTED`，记录审计，不自动请求模型绕过限制。 |
| 版本冲突 | `REVISION_CONFLICT`，不把旧候选变更强制覆盖到最新项目。 |
| 预览失败 | 设计文件可以继续编辑和导出；输出明确诊断。 |

---

## 9. HTML 隔离预览架构（安全重点）

### 9.1 威胁模型

AI/用户可写入的页面可能包含：

- 内联 `<script>`、动态资源请求、事件处理器；
- `fetch('/api/...')`、可疑图片 URL、表单提交；
- 尝试读取 Cookie、`localStorage`、父页面 DOM；
- 尝试导航工作台、打开弹窗或下载文件；
- 资源消耗型脚本或利用浏览器漏洞的输入。

由于目标是“真实浏览器预览”，不能简单地把 HTML 当纯文本过滤后展示；必须让代码在**权限受到独立控制的执行环境**里运行。

### 9.2 双 Origin 方案

生产推荐：

```text
https://design.example.com               // WebApp + 高权限 API
https://xhm-preview-isolated.example.net  // 只读预览网关（不同站点）
```

以上是**示例域名**，不是已经配置的实际地址。

隔离要求：

1. 预览服务器不接收、设置或转发工作台登录 Cookie、API Token 或 Provider 密钥。
2. 预览仅返回**有权限创建的、时效短的、只读 session**所对应的文件资源。
3. 工作台 API 默认不允许来自预览 Origin 的跨域凭据请求；CORS 不能用 `* + credentials`。
4. 所有项目文件均按“不可信用户内容”处理，包括 `index.html` 和资源文件。
5. 缺少独立 Origin 的开发环境**不得**作为具备同等隔离能力的生产部署；单纯 `srcdoc` 并不足以替代站点隔离。

### 9.3 预览资源映射

```text
GET /sessions/{sessionId}/index.html
GET /sessions/{sessionId}/login.html
GET /sessions/{sessionId}/styles/global.css
GET /sessions/{sessionId}/assets/illustration.png
```

映射过程：

1. 根据高熵 `sessionId` 查询 `preview_sessions` 并确认未过期、未撤销。
2. 从 Session 固定的 `revisionId` 查找 `revision_files`，获取对应 path 的 Blob hash。
3. 通过 BlobStore 只读读取；不从用户路径拼装物理磁盘文件名。
4. 返回精确内容类型、缓存头及按内容类型设置的 CSP / 防护响应头。
5. 若 session 过期，提示工作台创建新会话；不要自动退回到未经授权的当前项目版本。

预览 URL 包含能力型会话标识，应视为敏感的**短期只读访问凭据**：采用短 TTL、不可猜测 ID、`Referrer-Policy: no-referrer`、严格资源策略和按需撤销。不要将 API Key 或长期用户令牌放入 URL。

### 9.4 iframe sandbox 策略

```html
<iframe
  src="https://xhm-preview-isolated.example.net/sessions/<session-id>/index.html"
  sandbox="allow-scripts"
  referrerpolicy="no-referrer"
  title="Preview"
></iframe>
```

这个代码块中的 `<session-id>` 是说明性占位符。

- `allow-scripts`：允许前端交互脚本运行。
- **不设置** `allow-same-origin`：iframe 内容获得受限/不透明 Origin，不能读取父页面的敏感对象。
- **不设置** `allow-top-navigation`、`allow-popups`、`allow-downloads`、`allow-forms`：减少外部跳转和副作用。
- 主工作台与预览既不共享认证，也不共享存储命名空间。

特别注意：在**同源 iframe** 上同时设置 `allow-scripts` 和 `allow-same-origin` 会削弱甚至破坏 sandbox 的隔离价值，绝不可把它当作通用安全配置；不要为了让 `localStorage` 或 ES Modules 工作而随意放开这两个能力。

### 9.5 预览 Content Security Policy（建议基线）

预览 HTML 响应由服务端发送 HTTP Header（不是只往项目 HTML 里塞 `<meta>`）：

```http
Content-Security-Policy: default-src 'none'; sandbox allow-scripts; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors https://design.example.com
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
Cache-Control: private, no-store
```

**阅读此配置前先看以下限制**：

- `unsafe-inline` 在一般业务网站是危险做法，但此处为了展示 AI 输出的静态 HTML 原型需要支持内联 JS/CSS；它**只能用于隔离的预览 Origin**，绝不可复用到工作台主域。
- `connect-src 'none'` 禁止预览 JS 发起 fetch/WebSocket/Beacon 等连接；因此含 API 请求的交互式页面可能无法完整运行。P0 接受此限制，后续需经权限设计支持可选 mock 请求。
- `img-src 'self' data: blob:` 与 `font-src 'self' data:` 默认阻止外部图片/字体。产品应明确给出资源加载受限提示，不自动放开任意域名。
- `frame-ancestors` 限制谁能嵌入预览页，不能代替 WebApp 主域的 `frame-src`；两者是不同方向的约束。
- `base-uri 'none'` 会阻止文档自定义 `<base>`；要求项目以页面自身路径解析相对资源。
- **模块化 JS 的 CORS/不透明 Origin 限制**可能导致 `<script type="module">` 失败；P0 主要支持经典脚本与常规 HTML/CSS，模块场景列入单独验证与后续扩展，不得通过取消隔离“修复”。
- 浏览器 CSP 对导航行为的覆盖范围不同；尤其是 iframe 内部跳转外站不能仅凭 `sandbox` 做绝对禁止保证。iframe sandbox、网络隔离和服务端访问控制须共同生效。

上述 CSP 是**安全设计起点，必须经过浏览器端自动化测试和兼容性验证后再固化**，并非经过实测的最终生产配置。

### 9.6 资源引用与预览刷新

- P0 要求项目资源采用相对路径，例如 `./styles/global.css` 或 `../assets/icon.png`；规范化解析后必须落在当前 session 的项目文件表内。
- 绝对根路径 `/styles/global.css` 很可能指向 Preview Gateway 根路径而不是项目根。P0 在编辑器中提示这种问题，后续可设计虚拟根路径映射。
- PreviewSession 固定引用某一个 revision；新版保存后创建新 Session 或受控生成新 revision URL，刷新 iframe。
- 预览不能从“当前文件”逐个查询并拼凑页面，避免跨版本 HTML 与 CSS 混搭。
- `X-Content-Type-Options: nosniff` 配合明确 MIME 类型，防止上传资源被误解释为可执行文档。
- HTTP 缓存策略应同时兼顾刷新一致性和短期访问风险；MVP 先以正确性为主。

### 9.7 本地开发方案

在本地需要人为制造不同 Origin，例如工作台使用 `http://localhost:5173`，预览使用 `http://127.0.0.1:4174`，并显式启用 iframe sandbox 和预览 CSP。**这只是功能联调模式**：不同端口不等于真正独立站点，开发环境仍需避免复用认证 Cookie，并以生产域名方案进行最终安全验收。

### 9.8 不做的事情

- 不在 Koa 进程中执行 AI 生成的 Node 脚本。
- 不对项目执行 `npm install`、`vite build`、`child_process.exec` 等任意命令。
- 不根据模型提供的 URL 由服务端主动抓取远程资源（规避 SSRF）；P1 若需代理拉取资源，必须另建白名单、DNS/IP 校验、重定向和大小限制策略。
- 不把预览代码接入主工作台 React DOM。

---

## 10. REST API 与 SSE 契约

### 10.1 API 清单

| 方法 | 路径 | 作用 | 关键前提 |
|---|---|---|---|
| `GET` | `/api/v1/projects` | 项目列表 | 授权范围 |
| `POST` | `/api/v1/projects` | 创建项目及初始 revision | 项目名称合法 |
| `POST` | `/api/v1/projects/import` | 从本地文件夹内容创建项目及初始 revision | 路径、类型、文件数与容量合法；至少一个 HTML |
| `GET` | `/api/v1/projects/:projectId` | 项目详情 + 当前 revision | 项目可访问 |
| `PATCH` | `/api/v1/projects/:projectId` | 重命名 | 授权 |
| `DELETE` | `/api/v1/projects/:projectId` | 删除项目 | 二次确认由前端负责；服务端授权 |
| `GET` | `/api/v1/projects/:projectId/files` | 当前文件清单 | revision 可选，默认当前 |
| `GET` | `/api/v1/projects/:projectId/file?path=...` | 读取文本文件 | 明确 path 校验 |
| `POST` | `/api/v1/projects/:projectId/file-operations` | 手动创建/修改/删除一组文件 | baseRevisionId 必需 |
| `POST` | `/api/v1/projects/:projectId/assets` | 上传二进制资源 | 类型、大小、路径和扫描 |
| `GET` | `/api/v1/projects/:projectId/revisions` | 历史检查点列表 | 仅已授权项目 |
| `GET` | `/api/v1/projects/:projectId/revisions/:revisionId` | 快照元数据及文件清单 | 版本属于项目 |
| `POST` | `/api/v1/projects/:projectId/revisions/:revisionId/restore` | 从历史恢复为新 revision | baseRevisionId 必需 |
| `GET` | `/api/v1/projects/:projectId/conversations/:id/messages` | 对话历史 | 分页 |
| `POST` | `/api/v1/projects/:projectId/design-tasks` | 启动 AI 设计任务 | 指令、scope、baseRevisionId |
| `GET` | `/api/v1/design-tasks/:taskId` | 查询任务权威状态 | 授权 |
| `GET` | `/api/v1/design-tasks/:taskId/events` | SSE 任务进度 | 授权、连接超时策略 |
| `POST` | `/api/v1/design-tasks/:taskId/cancel` | 请求取消 | 状态允许取消 |
| `POST` | `/api/v1/projects/:projectId/preview-sessions` | 创建只读预览会话 | 固定 revision |
| `GET` | `/api/v1/projects/:projectId/export?revisionId=...` | 导出项目 ZIP | 固定 revision |

**备注**：项目文件编辑统一通过 `file-operations` 实现，单文件编辑只是传入一条 `upsert` 操作；避免项目内存在两套互相不一致的保存流程。

### 10.2 项目创建

```http
POST /api/v1/projects
Content-Type: application/json

{ "name": "NightSay" }
```

```json
{
  "id": "project-uuid",
  "name": "NightSay",
  "currentRevisionId": "revision-uuid",
  "revisionNumber": 1,
  "files": [
    { "path": "index.html", "mimeType": "text/html", "byteSize": 312 }
  ]
}
```

创建项目时写入安全的最小 `index.html` 模板并生成初始 revision；AI 初始设计作为后续独立任务进行，不使“创建项目”依赖模型服务可用性。

从本地文件夹导入使用独立端点，避免改变普通项目创建契约：

```http
POST /api/v1/projects/import
Content-Type: application/json

{
  "name": "ExistingLandingPage",
  "files": [
    { "path": "index.html", "contentBase64": "PCFkb2N0eXBlIGh0bWw+Li4u" },
    { "path": "styles/site.css", "contentBase64": "Ym9keXt..." },
    { "path": "assets/cover.png", "contentBase64": "iVBORw0..." }
  ]
}
```

浏览器仅发送文件夹内部相对路径，不发送本机绝对路径。服务端对每个路径执行统一 PathGuard 校验，对 Base64 解码后的原始字节执行配额检查，再写入不可变 BlobStore；项目、初始 revision、完整 manifest 和当前文件索引通过现有 `createInitial` 事务一次创建。普通 JSON API 继续使用 3 MiB 正文限制，只有该导入端点允许满足 50 MiB 项目上限所需的 Base64 传输体。

### 10.3 手动文件提交

```http
POST /api/v1/projects/project-uuid/file-operations
Content-Type: application/json
Idempotency-Key: 6e6f3d1f-...

{
  "baseRevisionId": "revision-old",
  "source": "MANUAL",
  "createCheckpoint": false,
  "operations": [
    { "type": "upsert", "path": "styles/global.css", "content": "body{margin:0}" }
  ]
}
```

成功：

```json
{
  "revisionId": "revision-new",
  "revisionNumber": 12,
  "changedFiles": ["styles/global.css"],
  "isCheckpoint": false
}
```

冲突：

```http
HTTP/1.1 409 Conflict
Content-Type: application/json
```

```json
{
  "code": "REVISION_CONFLICT",
  "message": "项目已被其他操作更新，请检查最新版本后重试。",
  "details": { "expectedRevisionId": "revision-old", "currentRevisionId": "revision-newer" },
  "requestId": "req-uuid"
}
```

### 10.4 AI 任务创建

```http
POST /api/v1/projects/project-uuid/design-tasks
Idempotency-Key: 2dfc...
Content-Type: application/json

{
  "conversationId": "conversation-uuid",
  "baseRevisionId": "revision-uuid",
  "instruction": "把登录页改成更柔和的深色风格",
  "scope": { "type": "PAGE", "targetPath": "login.html" }
}
```

```http
HTTP/1.1 202 Accepted
```

```json
{
  "taskId": "task-uuid",
  "status": "QUEUED",
  "eventsUrl": "/api/v1/design-tasks/task-uuid/events"
}
```

只有 `SUCCEEDED` 并返回 `resultRevisionId` 才表示文件已正式更新。`RUNNING` 的自然语言进度描述不能被用户理解为“代码已写入”。

### 10.5 SSE 事件结构

```text
event: task.status
data: {"taskId":"task-uuid","status":"RUNNING"}

event: task.progress
data: {"taskId":"task-uuid","message":"正在分析登录页与共享样式"}

event: task.status
data: {"taskId":"task-uuid","status":"VALIDATING"}

event: task.completed
data: {"taskId":"task-uuid","status":"SUCCEEDED","resultRevisionId":"rev-new","changedFiles":["login.html","styles/global.css"]}

```

- `task.completed` / `task.failed` / `task.conflict` / `task.cancelled` 为终态事件。
- SSE 是**单向通道**；启动、取消通过 REST 完成。
- 使用 `id:` 时只为可重放的持久事件分配稳定 event ID；浏览器断线重连可通过 `Last-Event-ID` 拉取尚未消费的状态事件。
- 若未实现完整事件重放，必须至少支持重新查询 `GET /design-tasks/:id`，以服务端任务状态为准。
- 中间代理禁止对 SSE 长响应缓冲，设置适当心跳与连接超时；不要把模型原始敏感内容写入进度流。

### 10.6 常用业务错误码

| HTTP | `code` | 说明 |
|---:|---|---|
| 400 | `INVALID_ARGUMENT` | 参数格式/类型错误 |
| 401 | `UNAUTHENTICATED` | 未登录（部署启用认证时） |
| 403 | `FORBIDDEN` | 无权访问项目/资源 |
| 404 | `PROJECT_NOT_FOUND` / `FILE_NOT_FOUND` | 资源不存在或隐藏不可访问对象 |
| 409 | `REVISION_CONFLICT` | 乐观并发冲突 |
| 409 | `TASK_ALREADY_RUNNING` | 同项目已有写任务 |
| 413 | `CONTENT_TOO_LARGE` | 文件、项目或请求超限 |
| 422 | `CHANGE_REJECTED` / `MODEL_OUTPUT_INVALID` | 候选变更不满足限制 |
| 429 | `RATE_LIMITED` | 请求频率超限 |
| 502 | `MODEL_PROVIDER_ERROR` | 上游供应商错误 |
| 503 | `MODEL_PROVIDER_UNAVAILABLE` | Provider 暂不可用 |
| 504 | `MODEL_TIMEOUT` | 上游模型超时 |
| 500 | `INTERNAL_ERROR` | 未预期服务端异常 |

---

## 11. 页面与静态资源处理

### 11.1 页面识别

- 默认页面 `index.html`；`*.html` 由 `ProjectFile` 派生为可切换页面条目。
- 文件路径即页面 ID 的业务自然键，重命名需以单次文件事务处理。
- 页面 `<title>` 可作为展示名称，但项目树以文件名为主；不维护独立的设计画布页面对象。

### 11.2 HTML 设计约束（默认系统指令）

- 默认生成标准 `<!doctype html>`、`<html lang="...">`、`<meta charset>`、响应式 viewport。
- CSS 可单文件或拆分，优先使用共享变量 `styles/tokens.css`、`styles/global.css`；单页最小原型允许内联样式。
- JS 仅负责必要交互，不访问工作台内部 API，不要求 Node 运行时。
- 资源统一使用项目内相对路径；不默认依赖外部 CDN。
- 组件复用以可维护的 CSS 类与共享静态文件体现，不引入私有设计组件数据格式。
- 允许用户直接对文件做任何合法编辑；项目规范是默认生成约定，不是必须遵守的 AI 专有文件格式。

### 11.3 `index.html` 最小模板

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>新设计项目</title>
</head>
<body>
  <main><h1>开始设计</h1></main>
</body>
</html>
```

### 11.4 资源失效诊断

当页面资源返回 404、CSP 拦截或类型不兼容时：

- 预览显示浏览器实际失败效果，不编造“加载成功”的假结果。
- 工作台同时可显示：缺失的相对资源、CSP 拦截类型及受支持的修改建议。
- 不通过主域 `postMessage` 接受预览页任意指令。若以后需要从子页面采集控制台消息，必须对消息来源、类型、大小、传输方向、关联 session 做严格校验；`origin === "null"` 的沙箱场景需要额外设计，不能只靠简单 Origin 比较。

---

## 12. 历史恢复与 ZIP 导出

### 12.1 恢复流程

1. `GET /revisions` 展示检查点和摘要。
2. 用户选择旧版本，服务端读取该 revision 的完整 `revision_files`。
3. 用户执行恢复，提交请求附带**当前** `baseRevisionId`。
4. 服务端将旧版本文件清单作为一次新变更的目标状态，创建 `source=RESTORE` revision。
5. 当前项目指针切换到新 revision；历史链保留过去所有状态。
6. WebApp 关闭未保存草稿冲突或提示用户先处理，之后刷新文件树与预览。

注意：“恢复 r5”不等于让当前 Revision ID 退回 r5，而是创建新 Revision（例如 r16），其文件内容与 r5 相同。这保证恢复本身可撤销。

### 12.2 导出内容

```text
NightSay.zip
└── NightSay/
    ├── index.html
    ├── login.html
    ├── styles/
    │   ├── global.css
    │   └── tokens.css
    ├── scripts/
    │   └── main.js
    └── assets/
        └── illustration.png
```

- ZIP 根据指定 `revisionId` 的**单一快照**生成。
- 每个条目使用规范路径，防止 `../` 等 Zip Slip 风险。
- 使用流式读取 Blob + ZIP 归档，以免大文件占满 Node.js 内存。
- 不导出数据库表、对话记录、Provider 密钥、预览会话、服务端 `.env`、任务运行日志。
- 可生成可选 `README.md`，说明离线打开入口及外部依赖；P0 不需要生成构建/部署脚本。
- 页面引用远程资源时须提示：ZIP 不保证外部资源离线可用。
- 历史导出与当前导出共用同一服务，不出现两套不同打包逻辑。

---

## 13. 安全与可靠性综合规范

### 13.1 需要防范的风险

| 风险 | 工程控制 |
|---|---|
| 任意路径读写 / 路径穿越 | 统一路径解析、白名单扩展名、Blob hash 寻址、操作范围验证。 |
| 生成 HTML 执行恶意 JS | 独立预览站点、iframe sandbox、CSP、无工作台认证、只读 Session。 |
| 项目内嵌 Prompt Injection | 文件内容当低信任数据，Prompt 权限分级，不开放 shell 工具。 |
| 资源外连和敏感数据外送 | 预览 `connect-src 'none'`，默认阻止外链资源，严格 Referrer Policy。 |
| 并发覆盖 / 丢失更新 | 项目 revision CAS，前后端都要检查，冲突拒绝覆盖。 |
| 生成或文件写入中断 | 不可变 Blob + MySQL 单事务发布。 |
| 模型密钥泄露 | 仅服务端环境/密钥管理器存储，脱敏日志，不放入 Prompt/导出包。 |
| 导出文件夹穿越 | 受控 ZIP 条目路径规范；禁止嵌入软链接。 |
| 供应商服务不稳定 | 超时/重试上限、任务状态、失败时保留手动编辑能力。 |
| 资源滥用 / 存储撑爆 | 文件/项目/任务配额，限流，临时文件清理，审计。 |
| 不可信网络资源 SSRF | P0 不做服务端 URL 自动拉取；后续单独审查代理功能。 |
| 审计信息暴露用户隐私 | 日志不记录完整模型 Prompt/HTML 默认内容，必要调试需单独开关和脱敏。 |

### 13.2 数据与凭据治理

- Provider 密钥只在服务端读取；建议用环境变量或专门秘密管理服务，不存明文到项目数据表。
- 如果后续允许用户 BYOK（自行配置 Key），必须增加加密存储、轮换和授权，不可简单写入 `localStorage`。
- 消息与设计源文件可能含敏感业务信息。调用外部模型意味着向供应商传输筛选出的上下文；产品需在配置及隐私说明中如实呈现。
- 对公网部署要校验用户对项目、任务、历史、预览会话和 ZIP 的权限，避免仅有 `projectId` 就可读取其他人的项目。
- Session 登录用 HttpOnly、Secure、SameSite Cookie 时仍要设计 CSRF 防护；预览端不应该接收该 Cookie。
- 数据库备份 + BlobStore 备份必须作为同一恢复计划，保留修订引用完整性；仅备份其中一个不能恢复完整设计。

### 13.3 任务与系统可观测性

建议结构化日志字段：

```json
{
  "requestId": "req-id",
  "taskId": "task-id",
  "projectId": "project-id",
  "module": "DesignTaskService",
  "providerType": "configured-provider",
  "status": "FAILED",
  "errorCode": "MODEL_TIMEOUT",
  "durationMs": 18000
}
```

- 不将完整 API Key、完整用户项目正文、完整模型响应默认记录到生产日志。
- 指标建议：`api_request_duration`、`task_success_rate`、`task_duration`、`revision_conflict_count`、`blob_write_failure_count`、`preview_http_4xx`。
- 建立 `requestId` 贯穿 WebApp、WebAPI、任务和变更提交，便于追踪失败。
- 任务进程崩溃后，启动恢复逻辑把长期 `RUNNING` 且无人持有的任务标记为 `FAILED`/`INTERRUPTED`（P0 单执行器模式）；不能把不明状态任务自动重复提交。

---

## 14. 环境配置、运行与部署

### 14.1 配置样例

```dotenv
# apps/webapi/.env.example（示意值，无真实密钥）
NODE_ENV=development
HOST=127.0.0.1
PORT=3000

DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=xhm_design
DB_USER=xhm_user
DB_PASSWORD=<set-locally>

BLOB_STORAGE_DRIVER=local
BLOB_STORAGE_ROOT=./data

MODEL_PROVIDER=<configured-provider>
MODEL_ID=<configured-model-id>
MODEL_API_KEY=<server-side-secret>
MODEL_REQUEST_TIMEOUT_MS=120000

WEBAPP_ORIGIN=http://localhost:5173
PREVIEW_ORIGIN=http://127.0.0.1:4174
PREVIEW_SESSION_TTL_SECONDS=600
```

只允许 `.env.example` 进入仓库，实际 `.env` 加入 `.gitignore`。如使用 Docker/容器平台，敏感变量优先使用 Secret 配置，而不是打入镜像。

### 14.2 本地启动顺序

```text
1. 准备 MySQL 数据库与账号
2. 安装依赖：pnpm install
3. 执行 migration：pnpm --filter webapi db:migrate
4. 启动 WebAPI：pnpm --filter webapi dev
5. 启动 WebApp：pnpm --filter webapp dev
6. 启动预览路由/独立预览 host（根据工程配置）
7. 打开浏览器验证：创建项目 → 编辑文件 → 预览 → 导出
8. 配置至少一个 Provider，验证 AI 生成与修改闭环
```

以上 `pnpm --filter` 命令是**预期脚本名称约定**，仓库创建时需要在各自 `package.json` 中实现对应脚本，不能把它们理解为已经存在的可执行命令。

### 14.3 生产部署建议

```text
Internet
   │
   ├─ design.example.com          → WebApp / WebAPI
   │                                  ├─ MySQL
   │                                  ├─ Provider outbound
   │                                  └─ BlobStore
   │
   └─ preview-isolated.example.net → Preview Read Gateway
                                          └─ 只读访问 BlobStore + Revision metadata
```

- 主域与预览域 HTTPS；预览域建议与主域属于不同可注册站点，且不复用 Cookie。
- MySQL 不开放公网端口；仅 WebAPI/只读预览网关在可信网络中可访问必要元数据。
- Preview Gateway 仅暴露 Session 只读路由，不挂载 `/api/v1` 写操作。
- 上线前需验证 CSP、iframe sandbox、CORS、CSRF、文件下载响应头、URL 编码绕过和代理缓存配置。
- Node 多进程方案：普通 API 可以多实例水平扩展；AI 任务执行器必须保证单任务单持有。P0 不建议直接对同一个进程内任务队列开启 PM2 Cluster；扩展时引入任务领取租约、消息队列或专用 worker。
- 不推荐将本机 `data/` 目录放在容器镜像层；需要持久卷或外部对象存储。

---

## 15. 测试方案与验收

### 15.1 测试金字塔

| 层级 | 测试对象 | 必测内容 |
|---|---|---|
| Unit | PathGuard, ChangeValidator, ContextBuilder | 合法/非法路径、范围、配额、模型输出、上下文选择。 |
| Unit | ProviderAdapter | 响应归一化、取消、429/超时、无效结构。 |
| Unit | RevisionCommitService | 输入不合法时不落盘，重复操作与空修改的处理。 |
| Integration | MySQL + BlobStore | CAS 冲突、DB 回滚、进程崩溃后孤儿清理、历史恢复。 |
| API | Koa 路由 | 参数、权限、状态码、分页、幂等键、SSE。 |
| Browser / E2E | React + Preview Gateway | 页面切换、编辑保存、预览刷新、ZIP 导出。 |
| Security E2E | 浏览器隔离 | 无法读取工作台 Cookie/父 DOM、无法调用高权限 API、外网请求受限。 |

### 15.2 核心端到端用例（与 PRD AC 映射）

| 编号 | 测试步骤 | 预期 | 对应 PRD |
|---|---|---|---|
| E2E-01 | 创建项目 → 生成首页 → 打开预览 | `index.html` 存在且浏览器正确渲染 | AC-01 |
| E2E-02 | 当前页请求局部修改 | 改变目标文件；无关文件 hash 保持 | AC-02 |
| E2E-03 | Monaco 保存 CSS → AI 修改 | AI 上下文包含修改后的 CSS | AC-03 |
| E2E-04 | 创建 3 个 HTML 页面 | 文件树可切换、预览按对应页面展示 | AC-04 |
| E2E-05 | 整项目统一样式 | 新 revision 包含全部受影响文件 | AC-05 |
| E2E-06 | 模型返回 `../../.env` | 被 ChangeValidator 拒绝，DB 版本不变 | AC-06 |
| E2E-07 | AI 基于 r10 运行时用户提交 r11 | AI 409 冲突，r11 内容保留 | AC-07 |
| E2E-08 | AI 生成中取消/超时 | 项目当前 revision 不变化 | AC-08 |
| E2E-09 | 恢复旧检查点 | 创建新 revision，旧快照仍可浏览 | AC-09 |
| E2E-10 | 导出 ZIP 解压检查链接 | 正确相对路径、无 `.env`/历史对话 | AC-10 |
| E2E-11 | 390/768/1280 预览宽度切换 | iframe 宽度改变，文件 hash 不变 | AC-11 |
| E2E-12 | 恶意页面读取 `parent.localStorage` 或调用 API | 同源限制/沙箱/CSP 拦截 | AC-12 |
| E2E-13 | 切换 Provider Adapter | WebApp 与历史文件无需迁移 | AC-13 |

### 15.3 数据一致性故障注入

至少补充：

1. 第一个 Blob 写成功、第二个 Blob 写失败：revision 不变化。
2. Blob 全部写成功，数据库事务异常：revision 不变化，孤儿 Blob 待清理。
3. 两个提交同时基于同一个 revision：严格只有一个成功。
4. 删除资源后恢复旧版本：旧版本引用的 Blob 必须仍存在。
5. ZIP 打包时项目产生新提交：导出继续固定使用最初指定 revision。
6. PreviewSession 过期：资源返回失败，不自动访问当前最新文件。
7. SSE 断开、重新订阅：最终状态通过任务查询可以恢复。
8. 进程退出时任务处于 RUNNING：重启后可检测并终止异常任务，不重复发布文件。

### 15.4 非功能目标（建议验收基线）

以下是工程目标值，需要在真实开发机、测试环境与文件大小下测量，**不是产品已实现性能**：

- 小型项目（约 10 个文本文件）读取当前清单 P95 < 300 ms（不含公网链路）。
- 手动保存单个小文件，成功提交后页面刷新体验目标 < 1 s（不含人为编辑时间）。
- 预览变更延迟主要由文件提交与 iframe 加载决定，不能依赖额外模型调用。
- AI 任务时延受 Provider 控制；不为 MVP 承诺固定生成耗时，需分别记录 Provider 耗时、校验耗时、提交耗时。
- 正式提交失败时不能损坏当前已成功的 revision；这是强制正确性指标，不是性能指标。

---

## 16. 迭代与实施顺序

### 16.1 Phase 1：非 AI 工作台（基础闭环）

**交付项**：

- [ ] pnpm 双应用工程初始化、ESM、环境变量、基础日志与异常处理。
- [ ] MySQL migrations + Sequelize Models（单表单文件）。
- [ ] BlobStore、路径校验、项目/文件 CRUD。
- [ ] RevisionCommitService 的 CAS 与完整 Manifest。
- [ ] React 工作台、文件树、Monaco 编辑器与保存冲突提示。
- [ ] 独立预览网关、 iframe sandbox/CSP、三个视口。
- [ ] ZIP 导出，基础单元测试与集成测试。

**阶段验收**：不接模型也能创建项目、编辑 HTML/CSS/JS、切换多页面、真实预览和导出。

### 16.2 Phase 2：AI 设计闭环

**交付项**：

- [x] DesignTask 数据模型与生命周期。
- [x] ContextBuilder：按目标页面/项目筛选文件。
- [x] ProviderAdapter 标准接口和一个可用实现。
- [x] ChangeValidator 与统一文件操作 Schema。
- [x] AI 任务 REST + SSE、任务取消与失败处理。
- [x] 模拟 Provider 的稳定契约测试与数据库/代理/浏览器端到端测试；真实 Provider 适配器契约测试已完成，外部出站 E2E 等待部署凭据。

**阶段验收**：能从自然语言生成页面、在已有文件基础上修改，并且异常时不破坏原始项目。

### 16.3 Phase 3：持续迭代与可靠性

**交付项**：

- [ ] 历史检查点 UI、恢复旧版本为新 revision。
- [ ] 跨页面统一修改、任务作用范围检查。
- [ ] 与手动编辑冲突的处理和引导。
- [ ] 任务断线恢复、日志脱敏、Blob GC 与一致性审计。
- [ ] 完整 AC-01 ～ AC-13 验收测试与安全回归。

**阶段验收**：AI/人工多轮交替修改后，文件状态与历史可以恢复；跨页面修改不发生静默覆盖。

### 16.4 明确推迟（P1）

- 多模型 UI 选择、自带密钥、费用统计、供应商额度管理。
- 语义 DOM 选区修改、视觉区域定位、diff/patch 智能合并。
- 多用户协作、组织权限、多人实时编辑。
- CDN 资源抓取、npm 项目构建、React/Vue 项目转化。
- 对外共享预览链接、Git 双向同步、图像自动生成。

---

## 17. 决策边界与待验证事项

| 议题 | 当前决定 | 待验证点 |
|---|---|---|
| 项目状态 | MySQL 当前索引 + 不可变 Blob | 大文件/大量历史下 manifest 的容量与 GC 频率 |
| 前后端 | React + Koa2，JS ESM | 是否迁移 TypeScript，不影响分层 |
| 模型 | 至少 1 个 Adapter，接口可替换 | 各供应商结构化输出可靠性与流式工具调用差异 |
| AI 修改 | 全文件替换 + 变更限制 | 较长文件的成本、局部改动稳定性 |
| 并发 | 整项目乐观 CAS | 多页面频繁修改时是否引入文件级合并 |
| 任务 | 单执行器，SSE | 多进程/多实例后可靠领取与恢复 |
| 预览 | 隔离 Origin + iframe sandbox + CSP | 跨浏览器效果、classic JS 与 ES module 支持边界 |
| 编辑器保存 | 显式保存 + 可配置自动保存 | 历史检查点频率与草稿冲突 UX |
| 导出 | 固定 revision 的 ZIP | 是否增加 README、引用扫描和离线报告 |
| 安全/认证 | 单机仅绑定环回；联网需认证 | 个人部署还是多人 SaaS 的边界 |

如果未来要从个人开发者工作台升级为公开服务，需要重新评估：用户管理、项目所有权、独立资源域名、任务队列、多租户配额、Provider 费用归集、审计日志与数据清理策略。**这些不是 v0.1 MVP 必需的产品功能，但部署边界必须事先明确。**

---

## 18. 给 AI 编程工具的工程实现约束（可直接引用）

```text
你正在开发 XHM_Design（小红帽设计工作室）v0.1。

技术栈：React WebApp + Koa2 WebAPI + Sequelize/MySQL + ESM。
项目文件是唯一设计源；不设计 Figma 式画布数据结构。
仓库使用双应用结构，package.json 与 src/ 同级，MySQL 每张表单独一个 Model 文件。

实现时遵守：
1. Controller 不直接访问 Sequelize；业务事务放在 Service。
2. 项目 HTML/CSS/JS 以不可变 Blob 存储，MySQL 记录文件清单与版本指针。
3. 所有保存/AI 修改/历史恢复走同一个 RevisionCommitService。
4. 每次提交必须携带 baseRevisionId；CAS 冲突一律拒绝静默覆盖。
5. AI 模型接入通过 ProviderAdapter，可替换且不能直接写项目文件。
6. AI 生成内容必须通过 Schema、路径、配额和范围验证后才能提交。
7. AI 输出流与已提交文件状态必须分开；取消/失败不留下半成品。
8. HTML 预览必须位于隔离 Origin，使用 iframe sandbox 与响应头 CSP；
   不允许生成代码获得工作台登录凭据、API Key 或写权限。
9. MVP 不执行用户/AI 生成的服务端命令、npm install 或编译脚本。
10. 导出始终来自固定 revision 的完整文件清单，不导出系统密钥。
11. 优先完成非 AI 工作台，再接 Provider，最后加强历史与可靠性。
12. 为版本冲突、文件事务失败、恶意路径和预览隔离编写自动化测试。
```

---

## 19. 参考资料（工程验证依据）

本文采用框架文档与浏览器标准作为边界参考；具体安全头、部署域名与 API 限额仍须以项目实际环境测试为准。

- [MDN — `<iframe>` sandbox 安全机制](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe)
- [MDN — `HTMLIFrameElement.srcdoc` 安全注意事项](https://developer.mozilla.org/en-US/docs/Web/API/HTMLIFrameElement/srcdoc)
- [MDN — CSP `sandbox` 指令](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox)
- [MDN — CSP `frame-ancestors`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors)
- [MDN — Server-Sent Events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)
- [Koa — 官方 Middleware Guide](https://github.com/koajs/koa/blob/master/docs/guide.md)
- [Sequelize v6 — Transactions](https://sequelize.org/docs/v6/other-topics/transactions/)
- [Sequelize v6 — Optimistic Locking](https://sequelize.org/docs/v6/other-topics/optimistic-locking/)
- [Node.js — File System API](https://nodejs.org/api/fs.html)
- [OWASP — Path Traversal](https://community.owasp.org/attacks/Path_Traversal)
- [Playwright — Browser Context Isolation](https://playwright.dev/docs/browser-contexts)

---

## 20. 结论

XHM_Design v0.1 的工程核心应当保持简单而可靠：

**一组真实 HTML 项目文件 + 一套可回退的版本事务 + 一个模型无关的文件修改引擎 + 一个真正隔离的浏览器预览环境。**

React 负责交互，Koa2 负责业务编排，MySQL 负责结构化状态与原子指针切换，BlobStore 负责不变的源码内容；模型是可替换的生成能力，而不是拥有项目状态的主程序。

完成 Phase 1–3 并通过 PRD AC-01～AC-13 的验收，即可形成一个不依赖 Figma、可以反复生成/修改/预览/恢复/导出设计成果的独立 MVP。
