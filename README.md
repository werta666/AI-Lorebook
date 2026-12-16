<div align="center">

# AI-Lorebook

**前后端分离、轻量单二进制、严格防吃书的结构化 AI 长篇小说创作工作台**

[![Go](https://img.shields.io/badge/Backend-Go%20%2B%20SQLite%20FTS5-00ADD8?style=flat-square&logo=go)](backend/go.mod)
[![React](https://img.shields.io/badge/Frontend-React%2019%20%2B%20TypeScript-61DAFB?style=flat-square&logo=react)](frontend/package.json)
[![UI](https://img.shields.io/badge/Design-HarmonyOS%20Solid%20UI-0A59F7?style=flat-square)](frontend/src/index.css)
[![Export](https://img.shields.io/badge/Export-EPUB%203%20%2F%20DOCX%20%2F%20MD%20%2F%20JSON-10B981?style=flat-square)](backend/internal/export/export.go)
[![BYOK](https://img.shields.io/badge/LLM-OpenAI%20%2F%20Anthropic%20%2F%20DeepSeek%20%2F%20Ollama-F59E0B?style=flat-square)](backend/internal/llm/client.go)

[核心亮点](#核心亮点) · [界面预览](#界面预览) · [工作流架构](#工作流架构) · [四大王牌特色](#四大王牌特色) · [八大核心模块](#八大核心模块) · [多-agent-协作与防吃书机制](#多-agent-协作与防吃书机制) · [快速开始](#快速开始) · [项目结构](#项目结构)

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

长篇 AI 写小说常见四大痛点：**写到后面吃书遗忘、正文满篇机械 AI 腔、改稿一不小心覆盖手写段落、部署依赖沉重难维护**。**AI-Lorebook** 基于 **Go 零 CGO 单二进制 + SQLite WAL/FTS5 + React 19** 打造，将设定管理、剧情推演、精修润色与出版导出收拢进同一套高精度工作台：

| 常见痛点 | AI-Lorebook 的解法 |
| :--- | :--- |
| **长篇写后忘前、人物战力/道具乱飘** | **SQLite 结构化设定圣经 + 按章切片上下文 + 事后原子结算回写 + 章节状态快照** |
| **伏笔埋完忘记收、主支线混乱** | **4 阶段伏笔账本看板** + 入戏/写作台实时对齐 **「截至当前章已完成 / 进行中 / 逾期」** 真值 |
| **AI 代入总是强行推进、无中生有** | 独家 **《穿书自救》双模式入戏引擎**：严格人设 **5 次 OOC 警戒 + NPC 自主觉醒** vs 自由强执 |
| **正文高频“空气仿佛凝固”AI 腔** | **Trie 字典树毫秒敏感词扫描 + 可配置去 AI 味体检** + **6 路划词定点微调 + 逐段 LCS Diff 合并** |
| **多版本对比来回覆盖原稿** | **后台异步并发抽卡（2–3 路走向） + 右下角悬浮球通知 + 写作台原稿纸大屏切换** |
| **写完无法直接拿去排版或备份** | **纯 Go 零外部依赖** 直出标准 **EPUB 3** 电子书、**Word (.docx)**、Markdown、TXT 及全套 JSON 备份 |

---

## 界面预览

以下截图均来自内置示例作品 **《青冥录》**（东方仙侠悬疑），展示核心创作闭环与曜石黑高精度工作台：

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

## 工作流架构

```mermaid
flowchart LR
    A["作品立项 / 爆款拆书"] --> B["设定圣经 6 类实体 & 关系拓扑"]
    B --> C["全书逻辑树 & 节奏心电图"]
    C --> D["入戏推演 (严格人设 OOC / 自由强执)"]
    D -->|"一键成片 / 提炼设定"| E["沉浸写作台 (流式 / 多版抽卡 / 划词精修)"]
    E -->|"逐段 Diff 采纳 & 双词库体检"| F["证据化审稿 (7维查漏) & 原子结算回写"]
    F -->|"刷新正史 + 快照 + FTS5"| B
    F --> G["纯 Go 排版导出 (EPUB 3 / DOCX / JSON)"]
```

---

## 四大王牌特色

### 1. 《穿书自救》双模式入戏推演 & 5 次 OOC 觉醒机制

不止是普通的“角色聊天”，而是一套严格锚定正史进度的 **互动式剧场推演引擎**：

- **双执行规则随时热切换**：
  - **《穿书自救》严格人设模式（默认）**：主角只能调用截至当前章 **真正持有且未耗尽的道具**、已掌握功法与现场可得之物，行为必须符合人设锁与性格边界。
  - **自由强执推演模式**：允许作者随时强执改写局势、空降设定或快速试探剧情分支。
- **5 次 OOC 警戒与 NPC 自主觉醒**：
  - 当玩家在严格模式下做出无中生有（如空手掏出未持有武器）或严重崩人设举动时，系统即时弹出 **`《穿书系统警告》触发 OOC`**（+1/5 次警戒条），在剧情中写实落空。
  - 触发 OOC 后，关键 NPC 会产生 **自主觉醒**（`suspicious / hostile / defiant / shifted`）：开始怀疑主角身份、拒绝按原剧本配合，甚至导致对应支线被标记为 **「OOC 导致变困难」** 或 **「支线已失败」**；若后续能用符合人设的话术巧妙圆场，也可触发 **《人设纠偏成功》**（`ooc_delta: -1`）挽回局面。
- **严谨防误导真值 HUD**：左侧实时区分随身物品 **`一次性` vs `持久`** 及剩余数量（消耗殆尽后自动锁定带删除线），并对照当前所选章节标注伏笔/支线 **`Ch.X 已完成`**（删除线）与 **`进行中`**，绝不让过期设定误导后续演绎；支持随时回退分支并 **一键直出正史成片**。

### 2. 沉浸式双栏收纳 · 全屏专注写作 & 对戏

为长篇写手打造的零干扰创作空间，写作台与入戏推演 **双页面支持**：

- **独立双侧栏收纳 + 一键专注模式**：
  - 顶部工具栏均配备 **左栏开关**（设定切片/场次档案）、**右栏开关**（AI 编辑部/成片工坊）与 **「专注 / 专注对戏」** 一键切换按钮，瞬间收拢两边栏，居中呈现完整稿纸或对戏剧场。
- **可折叠「人物资产与伏笔真值」面板（写作台左栏同步）**：
  - 写作台无需跳出正文，左侧即可折叠/展开任一角色的 **截至本章持有道具（一次性/持久）、掌握功法与伏笔进度**；收起时保留精简预览胶囊（如 `沈砚 · 2道具`），全面适配 **曜石黑 / 雅川瓷白 / 雅丹玄青** 三套鸿蒙质感主题。
- **五档护眼稿纸 + 字号调节**：`随全局 / 暖白 / 象牙 / 竹青 / 墨夜` 无眩光切换，专注写数小时不累眼。

### 3. 后台异步多版抽卡 · 右下角悬浮球实时提醒 · 原稿纸大屏切换

彻底告别“生成卡死弹窗干等”与“AI 改完把好段落覆盖掉”的焦虑：

- **2–3 路同章并发抽卡（不覆盖原稿）**：按 **暗涌潜台词版 / 高能冲突爽点版 / 反转悬疑破局版** 并发起草，由全局状态接管异步队列。
- **后台运行 + 右下角实时悬浮球提醒**：点击 **「转入后台继续写作」** 或切去编辑设定库均不中断生成；生成就绪后全局右下角悬浮球亮起呼吸提醒并伴随提示音式状态徽标，点击 **一键直达对应章节写作台**。
- **写作台内嵌多版切换 & 逐段 Diff 合并**：
  - 正文稿纸上方自动亮出 **「当前草稿 / 版1 / 版2 / 版3」** 切换条，直接用原稿纸全尺寸精读全文再拍板；
  - 搭配 **逐段 LCS Diff 采纳弹窗**，对每一处改动段落单独点选「保留原稿 / 采纳新稿」拼接入稿，外加 **6 路划词定点微调**（`去AI味润色` / `五感白描` / `对话张力` / `扩写细节` / `压低节奏` / `温和脱敏`）。

### 4. Trie 字典树敏感词引擎 & 可配置去 AI 味词库中心

把“发布合规”与“文风去腔”收归到 **「系统设置 → 词库与体检」** 本地毫秒级把关：

- **Trie 字典树（DFA）敏感词词库**：
  - 内置 `涉政敏感 / 违法违禁 / 血腥暴力 / 低俗擦边 / 极端引导 / 外部导入自定义` 6 大分类；
  - 直接支持多文件批量导入 GitHub 开源 UTF-8 `.txt`/`.csv` 词库（兼容 **`Konsheng/Sensitive-lexicon`**、**`fwwdn/sensitive-stop-words`** 等主流开源词表），数万词条扫完仅需几毫秒，支持搜索筛选、增删、导出与恢复默认。
- **可配置去 AI 味套话词表**：内置 26 条典型 LLM 套话，并提供 **通用 / 仙侠玄幻 / 悬疑心理** 三套题材预设一键追加及 `.txt` 导入，改动后写作台即时重算密度。
- **写作台底栏双体检联动**：实时显示「`去AI味体检：N 处`」与「`敏感词体检：N 处`」；点击任意命中词条直接 **高亮跳转定位正文光标**，一键 **「送修订师精准消除 / 温和脱敏」** 交给 AI 在保持原剧情张力下完成替换。

---

## 八大核心模块

### 1. 作品书架 & 4 步爆款结构拆书 / 文风克隆
- **作品立项模板与概览**：KPI 进度条展示已定稿章节、累计字数、设定实体数与待收活跃伏笔，集成 **5 格式「下载」下拉菜单**（EPUB / Word / Markdown / TXT / JSON）。
- **文风指纹克隆**：本地 0-Token 量化测算样章平均句长、对话占比、短段占比，并由 AI 提炼可执行文风规范与红线禁忌。
- **高 Star 4 步爆款拆书 SOP**（`1. 导入样本 → 2. 节拍量化体检 → 3. AI 结构反推 → 4. 微调落盘入库`）：反推核心卖点公式、黄金三章节拍、章尾卡点与卷纲蓝图，支持行内修改后一键落地新卷/章纲并同步文风规范。

### 2. 结构化设定圣经（6 分类真值底座 + 快照回溯）
- 覆盖 **世界观铁律（P1–P3 分级）/ 人物档案（性格、执念、口吻、境界、未知边界）/ 时间线 / 物品账本 / 技能功法 / 伏笔账本**。
- **伏笔 4 阶段看板**：`休眠种子` → `已埋设` → `推进中` → `已回收`；支持 **立绘卡 / 阵营组织树 / 表格** 多视图检索与 **按章状态快照回溯**。

### 3. 实体关系拓扑图
- 基于 `@xyflow/react` 提供 **分层泳道 / 星云放射 / 焦点放射** 三种布局，支持 **关系矩阵** 与 **关系清单** 视图。
- 支持手动拖拽连线与 **「AI 挖掘隐含关系」** 自动补全人物、物品、技能、伏笔与时间线之间的关联网。

### 4. 全书逻辑树 · 0-Token 节奏心电图 · 批量连写
- **全书逻辑树**：纵向树与横向因果流双布局，透视全书分卷不可逆转折、章节完成状态与时间线/伏笔链挂接。
- **0-Token 节奏心电图**：纯 SVG 交互式多曲线波形图，本地零成本实时测算并绘制 **冲突张力（0–100）、情绪爽压波（-100~+100）、对白占比（%）**、伏笔埋/收菱形锚点及连续平水期预警，点击节点直达对应章节写作台。
- **批量连写（Autopilot）**：按卷/待写章节全自动流式运行 `规划 → 写作 → 审稿 → 修订 → 结算`，遇到阻断型吃书漏洞自动触发 **熔断暂停**。

### 5. 《穿书自救》双模式沉浸入戏推演
- **三大剧场模式**：`代入世界体验` / `时间线改写推演` / `责编采风访谈`，支持 4 档剧情张力、动态推荐动作与幕后「导演暗线指令」。
- **双模式规则 & 专注控制**：支持 **《穿书自救》严格人设（5 次 OOC 警戒 + NPC 自主觉醒）** 与 **自由强执** 一键热切换，顶栏支持左右边栏收纳与 **专注对戏**，聊透后一键直出正史成片或提炼设定入库。

### 6. 沉浸式写作台
- **双栏收纳与人物真值同步**：支持左右边栏独立收纳与全屏 **专注**，左侧可折叠查看当前章节真实持有道具与伏笔进度，支持 **混合语义全文检索**（精确 / 设定联想 / 语义召回）。
- **微操、抽卡与双体检闭环**：集成 **6 路划词定点微调**、**逐段 LCS Diff 采纳合并**、**后台异步多版抽卡（含右下角悬浮球通知与稿纸切换条）** 及底栏 **去 AI 味 + 敏感词实时高亮定位体检**。

### 7. 系统设置 & 词库中心 & 鸿蒙三套主题
- **BYOK 多服务商 & 6 角色分层路由**：自由接入 DeepSeek、OpenAI、Anthropic 及本地 Ollama / vLLM 兼容网关；一键拉取模型列表，按角色独立指派最强推理模型（规划/审稿）或高性价比主力模型（写正文），精准控制长篇 Token 成本并记录用量账单。
- **词库与体检中心（Trie 字典树引擎）**：集中管理 6 类敏感词库（支持多文件导入 `Konsheng/Sensitive-lexicon` 等 GitHub 开源 `.txt`）与按题材扩展的去 AI 味套话表。
- **提示词工坊**：6 位 AI 助手内置系统提示词均可在线对比、热修改或一键重置。
- **三套鸿蒙质感全局主题**：**曜石黑（Dark）**、**雅川瓷白（Linen）**、**雅丹玄青（Forest）**，全界面采用高对比实心胶囊设计（支持全局浮动栏 `Ctrl/Cmd + K` 命令面板快捷跳转）。

### 8. 纯 Go 出版导出 & 旧稿智能导入
- **出版级排版导出**（仅依赖 Go 标准库 `archive/zip` + `encoding/xml`）：
  - **EPUB 3**（`.epub`）：严格未压缩 `mimetype` 首项 + 中文宋体 CSS + 扉页 + `nav.xhtml` / `toc.ncx` 双目录规范。
  - **Word**（`.docx`）：内置中文正文首行缩进两字符与黑体/宋体排版样式表。
  - 同时支持 Markdown、纯文本 TXT 与完整设定库 JSON 导入/导出。

---

## 多 Agent 协作与防吃书机制

| 角色 ID | 职责 | 注入策略与核心能力 |
| :--- | :--- | :--- |
| `architect` | **设定构筑师** | 灵感拆解为双线因果、P1 铁律、人物三维锁与卷级不可逆代价，JSON 审核后入库。 |
| `planner` | **章节规划师** | 编译权威切片与场景因果单元 Memo，同时驱动入戏推演与爆款结构拆书。 |
| `writer` | **正文写手** | 流式撰写正文与多版本并发抽卡；严守物理/道具账本、人物视角与去 AI 味原则。 |
| `auditor` | **防吃书审稿员** | 7 维证据化查漏（含 `L001:` 行号定位），按 `local`/`structural` 区分修复范围。 |
| `reviser` | **定点修订师** | 支持 `spot_fix`、`polish`、`rewrite` 及局部 6 路划词微调（含五感/对话/脱敏）。 |
| `settler` | **状态结算员** | 仅将已发生事实抽取为 `StateDiff`，人工勾选后在 SQLite 单事务内原子更新正史、实体与快照。 |

**轻量化混合检索链路**：在 `Prompt Slicer` 与写作台检索中融合 **SQLite FTS5 Trigram 精确检索 + 设定库实体别名联想 + 中文双字元 TF-IDF 余弦相似度 + RRF 倒排融合**，无需重型向量数据库即可实现长篇跨别名语义召回。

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

# 2. 新开终端启动 Vite 前端开发服务器（:5173，自动反代 /api 到 :8080）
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

> 支持环境变量覆盖命令行参数：`PORT`（默认 `8080`）、`STORYFORGE_DB`（默认 `./data/storyforge.db`）、`STORYFORGE_STATIC`。

浏览器访问 `http://127.0.0.1:8080`。

### 首次模型配置（3 步开写）
1. 点击左侧悬浮栏进入 **「系统设置」→「模型与服务商」**，添加 DeepSeek / OpenAI / Anthropic 或本地 Ollama 服务商，点击 **「同步模型」** 与 **「测试连通」**。
2. 在角色路由中一键套用默认模型（或按需给 `writer` 配性价比模型、给 `planner`/`auditor` 配强推理模型）。
3. 回到 **「作品书架」** 立项新书，选择 `AI 构筑世界`、`爆款拆书` 或直接进入 `入戏推演`。

---

## 项目结构

```text
AI-Lorebook/
├── backend/                              # Go 单二进制服务 (net/http + modernc.org/sqlite)
│   ├── cmd/server/main.go                # CLI 入口（--port / --db / --static）
│   └── internal/
│       ├── db/                           # SQLite WAL + Schema + FTS5 trigram 中文检索 + 自动迁移
│       ├── model/                        # 领域实体、StateDiff、AuditReport、WalkState、Pacing DTO
│       ├── store/                        # 原子 Commit、快照回溯、节奏心电图、混合语义检索、入戏上下文
│       ├── llm/                          # OpenAI / Anthropic 统一客户端、SSE 流式、角色路由与记账
│       ├── prompt/                       # 6 角色提示词库、按章切片装配器 (slicer)、入戏/OOC 提示词
│       ├── agent/                        # 多 Agent 编排、并发抽卡、爆款拆书、文风克隆、入戏与成片
│       ├── export/                       # 纯 Go EPUB 3 & Word (.docx) 打包生成器
│       └── api/                          # REST + SSE 路由及处理器
└── frontend/                             # React 19 + TypeScript + Vite + Tailwind CSS v4 + Zustand
    └── src/
        ├── api/                          # API Client 与完整类型定义
        ├── store/useAppStore.ts          # 全局状态、三主题持久化、后台异步多版抽卡队列
        ├── utils/                        # Trie 字典树敏感词引擎、可配置去 AI 味、硬逻辑本地校验
        ├── components/                   # 悬浮导航、悬浮任务球、逐段 Diff 采纳、抽卡对比、拆书、节奏图等
        └── pages/                        # 作品书架 / 设定圣经 / 拓扑图 / 卷纲 / 逻辑树 / 入戏 / 写作台 / 系统设置
```

---

## 开发验证与测试

```powershell
# 后端全量单元测试（覆盖 db / store / prompt / export / agent / api）
cd backend
go test -v ./...

# 前端类型检查与生产构建
cd ../frontend
npx tsc --noEmit
npm run build
```

---

<div align="center">

欢迎 Star、Issue 与 PR 共同完善结构化 AI 长篇创作工作台

</div>
