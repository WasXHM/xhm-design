# XHM_Design v0.1 Phase 1 实现说明

> 实现日期：2026-11-14  
> 对应计划：`XHM_Design_实施计划与进度.md`  
> 当前结论：非 AI 工作台的代码闭环已经落地并通过静态、单元测试和生产构建；真实 MySQL、完整浏览器流程与生产预览隔离仍待运行验收。

## 1. 本阶段落地范围

本阶段实现了 PRD Phase 1 所需的工程基础和主要功能路径：

- pnpm workspace、TypeScript strict、ESM、共享 Zod 契约。
- React 项目列表与桌面工作台。
- Koa `/api/v1`、统一错误信封和 `X-Request-Id`。
- Project、ProjectFile、ProjectRevision、RevisionFile、PreviewSession 模型与 migration。
- SHA-256 不可变本地 BlobStore、统一路径校验、项目配额检查。
- 项目创建/本地文件夹导入/读取/重命名/删除，文件读取与原子文件操作。
- 整项目 revision CAS、技术 revision、可见检查点和恢复为新 revision。
- Monaco HTML/CSS/JS/JSON 编辑、显式保存和冲突错误呈现。
- 独立端口 Preview App、短时只读 Session、iframe sandbox 和预览 CSP。
- 桌面/平板/手机三个预览宽度。
- 固定 revision 的流式 ZIP 导出。
- 加载、空、错误、成功状态和窄屏降级提示。

AI 设计任务、Provider Adapter、ContextBuilder、SSE 和任务取消属于 Phase 2，本阶段只在工作台中明确显示未启用状态，没有实现伪 AI 结果。

## 2. 工程结构

```text
apps/
├── webapi/
│   └── src/
│       ├── controllers/     # HTTP 参数与响应映射
│       ├── services/        # 项目、文件、revision、预览、导出编排
│       ├── repositories/    # Sequelize 查询与事务写入
│       ├── models/          # 单表单文件 Model
│       ├── migrations/      # 显式 schema migration
│       ├── storage/         # BlobStore 与 PathGuard
│       ├── app.ts           # 无监听、无数据库连接副作用
│       ├── previewApp.ts    # 只读预览应用
│       └── server.ts        # 数据库连接与两个监听端口
├── webapp/
│   └── src/
│       ├── app/             # 应用外壳
│       ├── features/        # 项目 API、编辑器、预览组件
│       ├── lib/             # 通用 API 客户端
│       ├── pages/           # 项目列表、工作台、404
│       └── styles/          # Tailwind 入口与少量系统样式
packages/
└── contracts/              # 前后端共享 Zod 请求/响应契约
```

## 3. 文件提交与一致性

所有手动保存和历史恢复最终进入同一条 revision 提交路径：

1. Controller 使用共享 Zod Schema 校验请求；手动 API 强制标记 `source=MANUAL`。
2. PathGuard 将路径规范化为 POSIX 项目相对路径，并校验扩展名、保留目录、路径穿越和编码绕过。
3. 新文本先写入 BlobStore；内容以 SHA-256 命名并自动去重。
4. Service 在内存中构建下一份完整 manifest，检查文件数量、文件大小、项目总量和至少一个 HTML 页面。
5. Repository 开启 MySQL 事务，通过 `projectId + currentRevisionId` 条件更新执行 CAS。
6. 同一事务写入 ProjectRevision、完整 RevisionFile manifest、当前 ProjectFile 索引和项目当前 revision 指针。
7. CAS 失败返回 `409 REVISION_CONFLICT`；已写入但未引用的 Blob 保持为可回收孤儿，不会成为部分发布状态。

恢复旧版本不会移动当前指针回旧 ID，而是创建一个 `source=RESTORE` 的新 revision。

## 4. 预览隔离

WebAPI 和 Preview App 由同一个 Node 进程启动，但监听不同端口：

- WebAPI：默认 `127.0.0.1:3000`
- Preview App：默认 `127.0.0.1:4174`

工作台先创建固定 revision 的短时 PreviewSession，再将只读 URL 放入 iframe。iframe 仅启用 `sandbox="allow-scripts"`，没有 `allow-same-origin`、表单、弹窗、下载或顶层导航权限。

Preview App 为响应设置 CSP、`Referrer-Policy: no-referrer`、`X-Content-Type-Options: nosniff` 和 `Cache-Control: private, no-store`。P0 默认禁止 `connect-src` 和外部图片/字体。

本地不同端口仅用于功能联调，不等价于生产级独立站点。生产仍需使用与工作台不同的可注册站点，并复验 Cookie、CSP、CORS 和 `frame-ancestors`。

## 5. 已实现 API

| 方法 | 路径 | 状态 |
|---|---|---|
| GET | `/api/v1/health` | 已实现、已测试 |
| GET/POST | `/api/v1/projects` | 已实现、待 MySQL 运行验收 |
| POST | `/api/v1/projects/import` | 已实现；契约、路径、文本/二进制写入已测试，待浏览器目录选择与 MySQL 联合验收 |
| GET/PATCH/DELETE | `/api/v1/projects/:projectId` | 已实现、待 MySQL 运行验收 |
| GET | `/api/v1/projects/:projectId/files` | 已实现、待 MySQL 运行验收 |
| GET | `/api/v1/projects/:projectId/file?path=...` | 已实现、待 MySQL 运行验收 |
| POST | `/api/v1/projects/:projectId/file-operations` | 已实现、待 CAS 并发验收 |
| GET | `/api/v1/projects/:projectId/revisions` | 已实现、待 MySQL 运行验收 |
| POST | `/api/v1/projects/:projectId/revisions/:revisionId/restore` | 已实现、待恢复流程验收 |
| POST | `/api/v1/projects/:projectId/preview-sessions` | 已实现、待浏览器安全验收 |
| GET | `/api/v1/projects/:projectId/export?revisionId=...` | 已实现、待 ZIP 解压验收 |

## 6. 本地运行

```bash
cp .env.example .env
docker compose up -d mysql
pnpm install
pnpm db:migrate
pnpm dev
```

然后访问 `http://127.0.0.1:5173/projects`。预览资源由 `http://127.0.0.1:4174` 提供。

注意：不要把示例密码用于公网部署。当前 MVP 未实现认证，只允许本机环回地址使用；一旦跨设备或公网访问，必须先增加身份与项目授权。

## 7. 当前验证结果

已通过：

- 架构结构校验。
- `pnpm typecheck`。
- `pnpm lint`。
- `pnpm test`：8 个测试文件、32 个测试。
- `pnpm build`：contracts、WebAPI、WebApp 全部构建成功。
- API health 与统一 JSON 404 错误信封测试。
- PathGuard 的合法路径与路径穿越测试。
- BlobStore 的 SHA-256 写入与重复内容去重测试。
- 本地文件夹导入的相对路径保留、文本/二进制内容编码、保留文件忽略、不支持类型报错和至少一个 HTML 校验测试。

尚未完成：

- Docker daemon 未运行，本机 3306 也无 MySQL；migration、真实 CRUD、CAS 并发和恢复未做运行验收。
- 浏览器自动化连接失败；页面真实视觉、Vite proxy、iframe/CSP 和 ZIP 下载未标记为通过。
- VS Code Debug Adapter 未实际打断点；仅完成配置和结构检查。
- 非根路径 `APP_BASE_PATH=/console/` 尚未做浏览器刷新与代理验收。

## 8. 下一实施步骤

1. 启动 Docker Desktop 或可用 MySQL，执行 migration 两次并验证幂等。
2. 跑通创建项目 → 读取文件 → 保存 revision → 409 冲突 → 历史恢复 → ZIP 导出。
3. 在浏览器验证项目列表、Monaco 保存、三种视口、Preview CSP 和恶意页面隔离。
4. 补充 MySQL 故障注入与 Playwright 安全用例。
5. 进入 Phase 2：DesignTask 数据表、ProviderAdapter、ContextBuilder、ChangeValidator、SSE 和取消。

<!-- 完成 Phase 2 的 Provider、任务执行、SSE、前端交互与端到端验收。接下来会先把后端执行闭环落地并类型检查，再接 UI 和自动化验收. -->
