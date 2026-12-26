<div align="center">

<img src="docs/assets/hero-banner.png" alt="AI-Lorebook Banner" width="100%" />

<br /><br />

[![Go](https://img.shields.io/badge/Backend-Go%20%2B%20SQLite%20FTS5-00ADD8?style=for-the-badge&logo=go&logoColor=white)](backend/go.mod)
[![React](https://img.shields.io/badge/Frontend-React%2019%20%2B%20TS-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](frontend/package.json)
[![Design](https://img.shields.io/badge/UI-HarmonyOS%20Solid%20UI-0A59F7?style=for-the-badge)](frontend/src/index.css)
[![Export](https://img.shields.io/badge/Export-EPUB%203%20%7C%20DOCX%20%7C%20JSON-10B981?style=for-the-badge)](backend/internal/export/export.go)
[![BYOK](https://img.shields.io/badge/LLM-OpenAI%20%7C%20Anthropic%20%7C%20Ollama-F59E0B?style=for-the-badge)](backend/internal/llm/client.go)

<p>
  <a href="#核心亮点"><b>核心亮点</b></a> ·
  <a href="#界面预览"><b>界面预览</b></a> ·
  <a href="#系统架构"><b>系统架构</b></a> ·
  <a href="#防吃书与外科修复闭环"><b>外科修复</b></a> ·
  <a href="#功能矩阵"><b>功能矩阵</b></a> ·
  <a href="#多-agent-协作"><b>多 Agent</b></a> ·
  <a href="#快速开始"><b>快速开始</b></a> ·
  <a href="#项目结构"><b>项目结构</b></a>
</p>

</div>

---

## 赞助商

<table>
  <tr>
    <td align="center" width="180">
      <a href="https://cloud.geekrcloud.cn/" target="_blank">
        <img src="https://cloud.geekrcloud.cn/themes/web/www/upload/local6ad91b310b895.png" alt="极纵云 / 极创云计算" height="44" />
      </a>
    </td>
    <td>
      <a href="https://cloud.geekrcloud.cn/" target="_blank"><b>极纵云 / 极创云计算</b></a><br />
      高性价比云服务商 · <a href="https://cloud.geekrcloud.cn/" target="_blank">cloud.geekrcloud.cn</a>
    </td>
  </tr>
</table>

---

## 核心亮点

长篇 AI 写小说常见四大痛点：**写后忘前吃书、正文满篇 AI 腔、改稿误覆好句、部署沉重难维护**。**AI-Lorebook** 基于 **Go 零 CGO 单二进制 + SQLite WAL/FTS5 + React 19** 构建，用确定性工程护栏撑起百章级连载创作。

| 长篇创作痛点 | AI-Lorebook 的工程解法 |
| :--- | :--- |
| **写后忘前、人物战力/道具乱飘** | **SQLite 唯一真相源 + 金字塔分层记忆 + 严格阶段门控 + 关键帧快照** |
| **一处冲突整章重写、越改越偏** | **`L001:` 证据审稿 + `RunSurgicalFix`（`±3` 行合并窗口倒序修补）+ 逐段 LCS Diff** |
| **几百章连写卡死、刷新中断进度** | **`autopilot_jobs` 持久化后台队列 + 断点续跑 + 满卷自动总结滚卷** |
| **提前剧透未来节拍 / 越级放技能** | **`storylines` 有序节拍百分比引擎 + `isSkillPrereqUnmet` 写手隐藏/审稿硬标** |
| **推理模型 240s–300s 假死超时** | **全链路 SSE 流式 + `DisableThinking`（HTTP 400/422 自动回退）** |
| **手动填设定慢、大批量易截断** | **顶栏停靠「设定助手」（`@` 引用 + SSE 分批续传 + 跨批去重）+ AI 立项灵感助手** |
| **AI 腔泛滥与合规风险** | **本地 DFA Trie 敏感词库 + 可配置去 AI 味词表 + 统一「文稿体检」面板** |
| **写完难以排版与备份** | **纯 Go 零外部依赖** 直出标准 **EPUB 3**、**Word (.docx)**、Markdown、TXT 与 JSON |

> **实测基准（《清平宴》无人值守连写）**：连续跑通 **20 章 / 63,510 字**，总耗时 **551 秒（均 27.5 秒/章）**，自动完成「第一卷：京城血雾 → 第二卷：青石旧案」滚动并派生 3 条活跃故事线。

---

## 界面预览

以下截图均来自内置示例作品 **《青冥录》**（东方仙侠悬疑），展示核心闭环与曜石黑高精度工作台：

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/01.png" alt="沉浸写作台" width="100%" /><br />
      <sub><b>沉浸写作台</b> · 三栏联动写作，实时注入真值并执行双维体检</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/02.png" alt="沉浸入戏推演" width="100%" /><br />
      <sub><b>沉浸入戏推演</b> · 代入角色实时飙戏防 OOC，实录一键直出正史</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/03.png" alt="全书因果逻辑树" width="100%" /><br />
      <sub><b>全书因果逻辑树</b> · 从卷纲、章节到伏笔链，横向追踪全书因果进度</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/04.png" alt="五维关系拓扑图" width="100%" /><br />
      <sub><b>五维关系拓扑图</b> · 分层泳道统览人物、物品、技能、伏笔与时间线</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/05.png" alt="结构化设定圣经" width="100%" /><br />
      <sub><b>结构化设定圣经</b> · 垂直因果时间轴追踪事件节点与出场角色关联</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/06.png" alt="作品书架与立项模板" width="100%" /><br />
      <sub><b>作品书架</b> · 精装封面总览、多格式导出与灵感开书模板</sub>
    </td>
  </tr>
</table>

---

## 系统架构

放弃不可控的自由 ReAct 循环，采用 **确定性 6 角色 DAG 编排 + 金字塔分层记忆 + 单事务原子写库**，将长篇创作转化为可验证、可恢复的工程流水线：

<p align="center">
  <img src="docs/assets/architecture.png" alt="AI-Lorebook 系统分层架构与金字塔记忆链路" width="100%" />
</p>

**无向量轻量混合检索（`hybrid_search.go`）**：融合 **SQLite FTS5 Trigram 精确检索 + 设定库别名扩展（称号 → 本名）+ 中文双字元 TF-IDF 余弦相似度 + RRF 倒排融合**（超过 30 章自动切换有界召回），零向量库运维即可精准命中专有名词与跨别名语义。

---

## 防吃书与外科修复闭环

把破坏半径锁在出错行，坚持 **「能用确定性规则拦的绝不花 Token」**：

<p align="center">
  <img src="docs/assets/surgical-fix-flow.png" alt="防吃书证据审稿与局部外科修复闭环" width="100%" />
</p>

- **定位原文 + 一键修复**：每张审稿卡片提供 **「定位原文」**（自动跳转高亮片段）与 **「局部修这条」**，列表底部支持 **「一键局部外科修复已选（N 处）」**；「修订」Tab 的 `spot_fix` 策略自动复用该接口。
- **0-Token 静态硬检零误报**：内置 `isRetrospectiveMention` 回溯语境判断（先剔除命中角色名自身切片再扫描前后 `±22` rune 提示词），避免「亡师沈沧」等正常回忆被误判为死人复活。

---

## 功能矩阵

| 模块 | 核心能力 |
| :--- | :--- |
| **作品书架 & 爆款拆书** | 精装封面 KPI 概览、**AI 立项灵感助手**（支持撤销覆盖）、**文风指纹克隆**、4 步爆款拆书 SOP、5 格式下载菜单、需输入完整书名二次确认的安全删除弹窗。 |
| **结构化设定圣经** | 6 类真值台账（世界铁律 P1–P3 / 人物 / 时间线 / 物品 / 技能 / 伏笔 4 阶段看板）、立绘卡/组织树/表格多视图、按章状态快照回溯（`Esc`/遮罩关闭、全中文状态枚举）。 |
| **顶栏「设定助手」** | 停靠顶栏右侧告别右下角遮挡；输入 `@` 精准引用单条/整类实体、SSE `batch` 分批续传去重、预览 `BiblePatch` 确认后跨页实时同步。 |
| **五维关系拓扑图** | 基于 `@xyflow/react`，提供分层泳道 / 星云放射 / 焦点放射三种布局与关系矩阵；首次加载自动 `fitView` 居中，支持拖拽连线与 AI 挖掘隐含关系。 |
| **卷纲章纲 & 逻辑树** | 有序 **`storylines` 故事线百分比进度引擎**、纵向/横向逻辑树、**0-Token 节奏心电图**（冲突/情绪/对白占比曲线），统一 `已定稿 / 已审校 / 草稿中 / 构思中` 状态。 |
| **后台持久化连写** | `autopilot_jobs` 落库运行（关弹窗/刷新不断）、断点续跑、满卷自动滚动、快速模式（跳过 AI 审稿）、阻断冲突熔断暂停与原因透传。 |
| **《穿书自救》入戏推演** | **严格人设模式**（5 次 OOC 警戒 + NPC 自主觉醒 + 纠偏挽回）vs **自由强执模式**；左侧实时区分物品 `一次性/持久` 与已完成伏笔，支持一键直出正史成片。 |
| **沉浸写作台** | 双栏收纳与专注模式、五档护眼稿纸、`流式写作 / 光标续写` 分体按钮、`多版 / 批量` 合并下拉、后台异步抽卡+悬浮球通知、统一 **「文稿体检」** + 历史回滚 + 章末 **「下一章」** 回顶。 |
| **系统设置 & 工程底座** | BYOK 多服务商 + 6 角色成本路由、Trie 敏感词（6 分类，兼容开源 `.txt/.csv` 导入）+ 去 AI 味词库、提示词热编辑；三套鸿蒙质感主题（**曜石黑 / 雅川瓷白 / 雅丹玄青**）、URL 路由同步、`ErrorBoundary`、`index.html` `no-cache` 防幽灵缓存。 |
| **纯 Go 出版导出** | 零外部依赖直出 **EPUB 3**（严格 `mimetype` 首项 + 双目录 + 宋体 CSS）、**Word (.docx)**（首行缩进排版样式）、Markdown、TXT 与 JSON 全量备份。 |

---

## 多 Agent 协作

| 角色 ID | 职责 | 注入策略与核心能力 |
| :--- | :--- | :--- |
| `architect` | **设定构筑师** | 将灵感拆解为双线因果、P1 铁律、人物三维锁与卷级不可逆代价，审核后入库。 |
| `planner` | **章节规划师** | 编译权威切片与场景因果执行单（Memo），同步驱动入戏推演与爆款结构拆书。 |
| `writer` | **正文写手** | 流式撰写正文与 2–3 路并发抽卡；严守物理/道具账本、信息边界与去 AI 味原则。 |
| `auditor` | **防吃书审稿员** | 7 维证据化查漏（`L001:` 行号 + 技能前置硬标），区分 `local` / `structural` 范围。 |
| `reviser` | **定点修订师** | 执行 `RunSurgicalFix` 局部窗口外科修复、`spot_fix`、`polish`、`rewrite` 与 6 路划词微调。 |
| `settler` | **状态结算员** | 抽取已发生事实为 `StateDiff`，人工确认后单事务原子更新正史、实体、故事线与快照。 |

---

## 快速开始

### 环境要求
- **Go** `1.22+`（Pure-Go `modernc.org/sqlite`，**无需安装 GCC / CGO**）
- **Node.js** `18+` & **npm**

### 方式一：前后端分离开发模式

```powershell
# 1. 启动后端 API 服务（默认 :8080）
cd backend
go run ./cmd/server --port 8080 --db ./data/storyforge.db

# 2. 新开终端启动 Vite 前端（:5173，自动反代 /api 到 :8080）
cd frontend
npm install
npm run dev
```

浏览器访问 `http://localhost:5173`。

### 方式二：单二进制 + 静态前端生产运行

```powershell
# 1. 构建前端静态资源
cd frontend
npm install
npm run build

# 2. 编译单二进制后端并托管 ../frontend/dist
cd ../backend
go build -o storyforge-server.exe ./cmd/server
./storyforge-server.exe --port 8080 --db ./data/storyforge.db --static ../frontend/dist
```

> 环境变量覆盖：`PORT`（默认 `8080`）、`STORYFORGE_DB`（默认 `./data/storyforge.db`）、`STORYFORGE_STATIC`。

### 首次模型配置（3 步开写）
1. 进入 **「系统设置 → 模型与服务商」**，添加 DeepSeek / OpenAI / Anthropic 或本地 Ollama / vLLM 服务商，点击 **「同步模型」** 与 **「测试连通」**。
2. 在角色路由中一键套用默认模型（推荐强推理模型负责 `planner/auditor`，高性价比快模型负责 `writer/settler`）。
3. 回到 **「作品书架」** 立项新书，用 **AI 立项灵感助手** 或 **爆款拆书** 开启第一章。

---

## 项目结构

```text
AI-Lorebook/
├── docs/
│   ├── assets/                           # 自定义视觉配图（Banner / 系统架构 / 外科修复闭环）
│   └── screenshots/                      # 6 大核心模块界面截图
├── backend/                              # Go 单二进制服务 (net/http + modernc.org/sqlite)
│   ├── cmd/server/main.go                # CLI 入口（--port / --db / --static）
│   └── internal/
│       ├── db/                           # SQLite WAL + Schema + FTS5 trigram + 自动迁移
│       ├── model/                        # Storyline / AutopilotJob / StateDiff / AuditReport / WalkState
│       ├── store/                        # 原子 Commit / 关键帧快照 / 故事线进度 / 任务持久化 / 混合检索
│       ├── llm/                          # OpenAI / Anthropic 客户端 / SSE 流式 / DisableThinking 降级 / 记账
│       ├── prompt/                       # 6 角色提示词库 / 金字塔切片器 / 技能前置拦截 / OOC 提示词
│       ├── agent/                        # 多 Agent 编排 / RunSurgicalFix / 后台连写 / 设定助手分批流
│       ├── export/                       # 纯 Go 零依赖 EPUB 3 & Word (.docx) 打包生成器
│       └── api/                          # REST + SSE 路由 / no-cache SPA 静态托管
└── frontend/                             # React 19 + TypeScript + Vite + Tailwind CSS v4 + Zustand
    └── src/
        ├── api/                          # API Client 与完整类型定义
        ├── store/useAppStore.ts          # 全局状态 / URL 路由同步 / 三主题 / 后台抽卡 / 设定同步
        ├── utils/                        # DFA Trie 敏感词 / 去 AI 味 / 硬逻辑校验 / 中文状态映射
        ├── components/                   # 顶栏助手 / ErrorBoundary / 悬浮导航 / Diff / 抽卡 / 拆书 / 节奏图
        └── pages/                        # 书架 / 圣经 / 拓扑 / 卷纲 / 逻辑树 / 入戏 / 写作台 / 系统设置
```

---

## 开发验证与测试

```powershell
# 后端全量单元测试
cd backend
go test -count=1 ./...

# 前端类型检查与生产构建
cd ../frontend
npx tsc --noEmit && npm run build
```

---

<div align="center">

<sub><b>AI-Lorebook</b> · 如果这个项目对你有启发，欢迎点亮一个 Star</sub>

</div>
