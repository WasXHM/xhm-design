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

适配器依据[官方 Structured Outputs 文档](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses)发送严格 JSON Schema，但仍处理拒绝、不完整响应、HTTP 错误、超时与取消，并用共享 Zod Schema 和业务校验再次验证结果。密钥、Provider 原始错误正文和原始生成片段均不会进入浏览器或 SSE。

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

当前未验证边界：仓库没有配置真实 `MODEL_API_KEY`，因此未发起真实 OpenAI 出站调用；生产域名下的预览站点隔离、真实 Provider 额度/限流和更完整的事务故障注入仍属于后续部署验收。

## 6. 工作台布局基线

编辑工作台采用“文件列表 → 预览/代码 → AI 对话”的横向三栏布局。文件列表保持窄栏，预览/代码作为自适应主区，AI 对话固定在最右侧；顶部导航、项目工具栏、面板标题、状态栏、预览留白和历史抽屉均使用紧凑尺寸。WebApp 界面元素的 `border-radius` 上限统一为 `3px`，全局使用 Monaco 优先的中英文回退字体栈，文件列表、AI 对话区和任务范围切换使用 `12px` 字号。该调整只改变界面空间分配与排版，不改变文件、revision、PreviewSession、DesignTask 或 SSE 协议。
