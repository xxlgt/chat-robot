# Chat Robot - Client（前端）

本目录是聊天机器人项目的**前端 Web UI**，技术栈为 **Vue 3 + TypeScript + Vite**。

前端通过 Vite 代理把 `/api/*` 请求转发到后端（默认 `http://localhost:3000`），用于：

- **提问**：`POST /api/ask`（后端以流式方式逐段返回）
- **查看历史**：`GET /api/history`
- **清空历史**：`POST /api/clear`

## 环境要求

- **Node.js**：建议 18+（越新越好）
- **包管理器**：建议使用 `pnpm`（仓库内已有 `pnpm-lock.yaml`）

## 快速开始

先启动后端，再启动前端。

### 1) 启动后端（server）

后端默认端口是 **3000**（见 `server/bin/www`），并通过 `dotenv` 加载环境变量（见 `server/app.js`）。

请在 `server` 目录准备 `.env`（至少包含以下变量）：

- `LLM_ENDPOINT`
- `LLM_MODEL`
- `LLM_TIMEOUT_MS`
- `DEEPSEEK_API_KEY`

> 接入本地 Ollama或 DeepSeek 大模型

然后启动：

```bash
cd server
pnpm i
pnpm start
```

> 说明：后端还会在本机 `http://localhost:11434` （本地ollama模型）调用向量嵌入接口（`nomic-embed-text`），用于外挂知识库的向量检索（见 `server/utils/LLM.js`、`server/utils/rag.js`）。

### 2) 启动前端（client）

```bash
cd client
pnpm i
pnpm dev
```

启动后默认访问地址通常为 `http://localhost:5173`（以 Vite 输出为准）。

## 代理与接口说明

开发环境下，前端不会直接请求 `http://localhost:3000`，而是统一请求 `/api/*`，由 Vite 代理转发：

- **代理规则**：见 `client/vite.config.ts`
  - `target: "http://localhost:3000"`
  - `rewrite: (path) => path.replace(/^\/api/, "")`（会去掉 `/api` 前缀）

因此：

- 前端请求 `fetch("/api/ask")` 实际会转发到后端的 `POST http://localhost:3000/ask`
- `"/api/history"` -> `GET http://localhost:3000/history`
- `"/api/clear"` -> `POST http://localhost:3000/clear`

## 常用命令

```bash
pnpm dev      # 本地开发
```

## 常见问题（Troubleshooting）

- **接口 404 / 无法连接**：确认后端已启动且端口为 `3000`；或检查 `client/vite.config.ts` 的代理目标地址是否与你的后端一致。
- **3000 端口被占用**：修改后端 `PORT` 环境变量（`server/bin/www` 会读取 `process.env.PORT`），同时同步修改 `client/vite.config.ts` 的 `target`。
- **流式回复看起来“卡住”**：`/ask` 是按行输出 JSON 的流式响应；浏览器 DevTools 的 Network 面板可能不会像普通 JSON 一样立即显示完整内容，属于正常现象。

## 目录结构（client）

- `src/App.vue`：聊天 UI（发送问题、展示流式回复、历史记录弹窗）
- `src/main.ts`：应用入口
- `vite.config.ts`：开发代理配置（`/api` -> 后端）
