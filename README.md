# AI-Lorebook

前后端分离、轻量高效的 AI 长篇小说创作工作台（Go + SQLite FTS5 + React/TypeScript）。

## 架构概览

```text
AI-Lorebook/
├── backend/                   # Go 1.22+ net/http + modernc.org/sqlite (无 CGO 单二进制)
│   ├── cmd/server/main.go     # 入口：--port / --db / --static
│   └── internal/
│       ├── db/                # SQLite WAL + 15张业务表 + FTS5 trigram 中文检索
│       ├── model/             # 领域模型、StateDiff、AuditReport、DTO
│       ├── store/             # CRUD、原子 Commit（正史+Diff+快照+FTS5）、版本回滚
│       ├── llm/               # OpenAI Chat & Anthropic Messages 同步/SSE 客户端 + 角色路由记账
│       ├── prompt/            # 6 角色系统提示词库 + 按章切片上下文组装器 (slicer)
│       ├── agent/             # 6 角色多 Agent 编排器 + 容错 JSON 提取
│       └── api/               # REST + SSE 路由与处理器
└── frontend/                  # React 19 + TypeScript + Vite + Tailwind v4 + Zustand + @xyflow/react
    └── src/pages/
        ├── ProjectsPage.tsx   # 作品库 + Architect 世界圣经构筑
        ├── BiblePage.tsx      # 6 分类设定库（铁律/人物/时间线/物品/技能/伏笔多视图）
        ├── TopologyPage.tsx   # React Flow 关系拓扑画布 / 关系矩阵 / 关系清单
        ├── OutlinePage.tsx    # 故事节拍板 + 分卷/章纲 + 实体切片绑定
        ├── WalkPage.tsx       # 沉浸式入戏推演对话与设定收割
        ├── StudioPage.tsx     # 三栏写作台（上下文预览 / 流式写作 / 规划·审稿·修订·结算）
        └── SettingsPage.tsx   # BYOK 服务商、分层路由、提示词对比编辑、Token 账单、导出
```

## 6 角色提示词优化要点（集百家之长）

1. **`architect`（设定构筑师）**：融合 InkOS `foundation-design`（双线因果、卷级不可逆终态、区分 `seed`/`planted`）+ `ainovel-cli` 卷弧规划 + `AI_Novel` 结构化实体表，输出严格 JSON 供人工审阅入库。
2. **`planner`（章节规划师）**：融合 InkOS `planner-prompts` 与场景因果单元，仅编译切片权威上下文为紧凑执行单（Memo），锁定真实实体与伏笔 ID。
3. **`writer`（章节写手）**：融合 InkOS `writer-prompts` 权威优先级 + `inkos-story-deslop` 语义级去 AI 味（行动/证据演出替代情绪旁白、每段必须推进状态、严守物理与物品账本）。
4. **`auditor`（证据化审稿员）**：融合 InkOS 编号行证据校验（`L001:`）+ `ainovel-cli` 七维评审（铁律/人物/时间线/物品技能/伏笔/节奏/文风）+ `local`/`structural` 修复范围路由。
5. **`reviser`（定点修订师）**：严格区分 `spot_fix`（仅修报错段落）、`polish`（语义润色不改剧情）、`rewrite`（结构性重构）。
6. **`settler`（状态结算员）**：只把正文明确发生的事实投影为增量 `StateDiff`，区分意图/开始/完成，人工确认后在 SQLite 单事务内原子提交。

## 本地启动

### 1. 前后端分离开发模式

```powershell
# 终端 1：启动 Go 后端（:8080）
cd backend
go run ./cmd/server --port 8080 --db ./data/storyforge.db

# 终端 2：启动 Vite 前端（:5173，自动代理 /api 到 :8080）
cd frontend
npm install
npm run dev
```

浏览器访问 `http://localhost:5173`。

### 2. 单二进制 + 静态前端生产运行

```powershell
cd frontend
npm run build

cd ../backend
go build -o storyforge-server.exe ./cmd/server
./storyforge-server.exe --port 8080 --db ./data/storyforge.db --static ../frontend/dist
```

浏览器访问 `http://127.0.0.1:8080`。

## 运行测试

```powershell
cd backend
go test -v ./...

cd ../frontend
npx tsc --noEmit
npm run build
```
