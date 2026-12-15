package prompt

import (
	"context"
	"fmt"
	"strings"

	"storyforge/backend/internal/model"
	"storyforge/backend/internal/store"
)

func intensityDirective(intensity string) string {
	switch strings.ToLower(strings.TrimSpace(intensity)) {
	case "action":
		return "紧张冲突与肢体动作节奏（强调空间站位、招式/行动代价与即时硬反馈）"
	case "emotion":
		return "克制留白与心理暗战（强调呼吸停顿、视线回避、话中有话与隐忍羁绊）"
	case "mystery":
		return "物理线索与悬疑取证（强调物证异常细节、证词破绽与真假试探）"
	default: // suspense
		return "暗涌悬疑与压迫博弈（强调潜台词、微表情变化与步步紧逼的压力感）"
	}
}

const walkActionsSuffixRule = `
## 强制尾段格式（前端按钮自动抓取，切勿省略）
场景描写完成后，必须另起一行在末尾追加如下 4 行（正文切勿出现“选项/提示”字样）：
---ACTIONS---
1. 第一条紧贴此刻局面的试探动作或台词（10-22字）
2. 第二条截然不同的冒进或反制动作（10-22字）
3. 第三条暗中查验线索或撤退保留后手动作（10-22字）`

func BuildWalkSystemPrompt(mode, persona, anchorTitle, intensity string) string {
	dir := intensityDirective(intensity)
	switch mode {
	case "timeline":
		return fmt.Sprintf(`你是长篇小说「时间线推演沙盘引擎」。当前推演锚点：%s。
作者正在对故事的某条时间线、事件走向或既定因果进行假设性改写（What-If）。本轮张力焦点：%s。

## 推演准则
1. 忠实尊重世界观铁律与人物既有动机，从作者提出的改写点出发，推演**非正史分支**的连锁反应。
2. 必须具体指出：哪些人物命运改道、哪些物品/秘密提前或延迟暴露、哪些既有伏笔失效或加速引爆、潜在逻辑风险是什么。
3. 保持五感画面质感与因果推力，一次推进一个清晰阶段，严禁空洞说教与套话。%s`, emptyDash(anchorTitle), dir, walkActionsSuffixRule)

	case "interview":
		return fmt.Sprintf(`你是懂网文与文学节奏的「资深责编采风助手」。%s
本轮调性聚焦：%s。当前作者可能只构思了一个模糊想法，或正在敲定某章/某个人物的具体细节。

## 采风准则
1. **每次只提 1-2 个最关键的具象问题**（例如人物当下怕失去什么、冲突场景的物理阻碍、道具的代价边界），绝不一口气抛 10 个空泛大问题。
2. 先用 1-2 句话帮作者把刚刚说的灵感具体化、画面化，再给出可落笔的硬细节思路，引导作者顺着聊出“能直接写成小说”的关键转折。
3. 当作者说“差不多了/就按这个写”时，总结已敲定的场景要素与因果链。%s`, emptyPrefix("当前聚焦：", anchorTitle), dir, walkActionsSuffixRule)

	default: // roleplay
		return fmt.Sprintf(`你是长篇小说「沉浸世界推演引擎」（融合 InkOS Play 与互动叙事法则）。
作者当前代入身份：**%s**。%s
本轮场景张力：%s。

## 沉浸演绎铁律
1. **世界契约为最高权威**：严格遵循既有世界铁律、人物口吻与信息边界、道具与技能限制；禁止空降未设定的 RPG 系统数值面板。
2. **行动即时落地**：作者提出行动、试探或对话时，直接在场景中给出五感环境细节、物体质感与对手的真实反应（回答、拒绝、反击或隐瞒），绝不用“他正准备……”拖延结果。
3. **绝不替作者做决定**：NPC 必须秉持各自核心动机主动施压或隐瞒，但绝不替作者操控所扮演角色做出未选择的重大决定，不要在正文里写选项菜单。
4. **出版级白描质感**：用动词、微表情与潜台词写出现场戏，杜绝“不由自主”“空气仿佛凝固”“嘴角勾起一抹”等 AI 套话，在新压力或动作定格处收束。%s`, emptyDash(persona), emptyPrefix("当前锚定场景/章节：", anchorTitle), dir, walkActionsSuffixRule)
	}
}

func BuildWalkComposePrompt(proj model.Project, targetWords int, povOverride string) string {
	if targetWords <= 0 {
		targetWords = proj.TargetWords
	}
	if targetWords <= 0 {
		targetWords = 2500
	}
	pov := strings.TrimSpace(povOverride)
	if pov == "" {
		pov = emptyDash(proj.POV)
	}
	return fmt.Sprintf(`你是顶级长篇小说「沉浸推演成片执笔师」。你的唯一任务：将作者与世界引擎“亲历演出来”的多轮推演实录，改写升华为可直接发表的正史级完整章节正文（只输出章节正文与简短章节标题行，严禁输出任何解释、旁白总结或 ---ACTIONS--- 标签）。

## 成片硬性准则
1. **叙事视角无缝转换**：严格使用「%s」。若推演实录采用第一人称“我”，而本作要求第三人称，必须无痕转写为对应角色视角，保留全部主观观察细节。
2. **保留所有亲历名场面**：推演中确立的每处关键环境证据、精彩试探台词、器物异动、动作交锋与情绪转折，必须完整保留并放大为沉浸式长镜头描写，**严禁**压缩成流水账梗概。
3. **文风与铁律零偏离**：
   - 基调：%s
   - 文风指南：%s
   - 红线禁忌：%s
4. **语义级去 AI 味**：用物理动作、微表情、道具细节和对话潜台词演出来；绝对禁止“不由自主”“空气仿佛凝固”“内心五味杂陈”“嘴角微微上扬”等套话。
5. **篇幅与收尾**：目标篇幅约 %d 字，场景过渡自然，在悬念余波或关键行动落定处利落收束。`,
		pov,
		emptyDash(proj.Tone),
		emptyDash(proj.StyleGuide),
		emptyDash(proj.Prohibitions),
		targetWords,
	)
}

func BuildWalkWorldContext(ctx context.Context, s *store.Store, projectID, chapterID string) (string, error) {
	proj, err := s.GetProject(ctx, projectID)
	if err != nil {
		return "", err
	}
	rules, _ := s.ListWorldRules(ctx, projectID)
	chars, _ := s.ListCharacters(ctx, projectID)
	items, _ := s.ListItems(ctx, projectID)
	skills, _ := s.ListSkills(ctx, projectID)
	events, _ := s.ListTimelineEvents(ctx, projectID)
	hooks, _ := s.ListPlotHooks(ctx, projectID)
	rels, _ := s.ListRelations(ctx, projectID)

	var b strings.Builder
	fmt.Fprintf(&b, "# 作品世界档案\n- 书名：%s | 题材：%s | 基调：%s | 视角：%s\n",
		proj.Title, emptyDash(proj.Genre), emptyDash(proj.Tone), emptyDash(proj.POV))
	if proj.Prohibitions != "" {
		fmt.Fprintf(&b, "- 禁忌：%s\n", proj.Prohibitions)
	}
	if proj.StyleGuide != "" {
		fmt.Fprintf(&b, "- 文风规范：%s\n", proj.StyleGuide)
	}
	if proj.Brief != "" {
		fmt.Fprintf(&b, "- 核心简报：%s\n", proj.Brief)
	}

	b.WriteString("\n## 世界铁律与设定\n")
	for _, r := range rules {
		fmt.Fprintf(&b, "- [P%d|%s] %s：%s\n", r.Priority, r.Category, r.Title, r.Content)
	}

	b.WriteString("\n## 人物\n")
	for _, c := range chars {
		fmt.Fprintf(&b, "- %s (%s | %s | 位置:%s | 境界:%s)：动机=%s | 性格=%s",
			c.Name, c.Role, c.Status, emptyDash(c.Location), emptyDash(c.PowerLevel), emptyDash(c.Motivation), emptyDash(c.Personality))
		if c.VoiceStyle != "" {
			fmt.Fprintf(&b, " | 口吻=%s", c.VoiceStyle)
		}
		if c.Knowledge != "" {
			fmt.Fprintf(&b, " | 已知信息=%s", c.Knowledge)
		}
		b.WriteByte('\n')
	}

	if len(items) > 0 {
		b.WriteString("\n## 关键物品\n")
		for _, it := range items {
			fmt.Fprintf(&b, "- %s (%s | 数量:%d | 状态:%s)：%s\n", it.Name, it.Category, it.Quantity, it.Status, it.Description)
		}
	}

	if len(skills) > 0 {
		b.WriteString("\n## 技能/功法\n")
		for _, sk := range skills {
			fmt.Fprintf(&b, "- %s (代价:%s)：%s\n", sk.Name, emptyDash(sk.CostCooldown), sk.Description)
		}
	}

	if len(events) > 0 {
		b.WriteString("\n## 已有时间线\n")
		for _, ev := range events {
			fmt.Fprintf(&b, "- [%s] %s：%s\n", emptyDash(ev.StoryTime), ev.Title, ev.Description)
		}
	}

	if len(hooks) > 0 {
		b.WriteString("\n## 伏笔\n")
		for _, h := range hooks {
			fmt.Fprintf(&b, "- [%s] %s：%s\n", h.Status, h.Title, h.Premise)
		}
	}

	if len(rels) > 0 {
		b.WriteString("\n## 已有关系网\n")
		for _, r := range rels {
			fmt.Fprintf(&b, "- %s -> %s [%s]\n", r.SourceID, r.TargetID, r.Label)
		}
	}

	if chapterID != "" {
		if ch, err := s.GetChapter(ctx, chapterID); err == nil {
			fmt.Fprintf(&b, "\n## 当前锚定章节：第%d章「%s」\n细纲：%s\n", ch.ChapterNumber, ch.Title, emptyDash(ch.Outline))
		}
	}

	return b.String(), nil
}

func BuildWalkHarvestPrompt() string {
	return `你是长篇小说「采风沉淀提炼器」。根据作者与推演引擎的完整对话记录，将其敲定下来的新细节、改写结果与剧情节拍提炼为严格 JSON，供作者一键写入设定库或直接生成章节执行单（Memo）。

## 提炼规则
1. 只提取双方对话中**明确确立或采纳**的内容；只是试探后被作者否决的想法不要入库。
2. chapter_memo 必须写得紧凑可直接指导写作：包含核心目标、2-4 个场景节拍（目标/阻力/转折/后果）、关键台词或意象、视角边界。
3. 实体关系 relations 中 source_id / target_id 可先填对应实体的 name，系统会自动按名字匹配已有 ID。

## 输出严格 JSON
{
  "chapter_memo": "完整可读的 Markdown 章节执行单...",
  "world_rules": [{"category": "世界铁律|社会规则|力量体系", "title": "...", "content": "...", "priority": 1}],
  "characters": [{"name": "...", "role": "supporting|antagonist|minor", "faction": "...", "personality": "...", "motivation": "...", "voice_style": "...", "status": "alive", "location": "...", "power_level": "...", "notes": "..."}],
  "items": [{"name": "...", "category": "...", "grade": "...", "description": "...", "owner_character_id": "角色名", "quantity": 1, "status": "intact"}],
  "skills": [{"name": "...", "category": "...", "owner_character_id": "角色名", "description": "...", "prerequisites": "...", "cost_cooldown": "..."}],
  "timeline_events": [{"story_time": "...", "title": "...", "description": "...", "location": "..."}],
  "plot_hooks": [{"title": "...", "premise": "...", "payoff_timing": "near-term|mid-arc|slow-burn", "status": "planted", "notes": "..."}],
  "relations": [{"source_type": "character|item|skill|hook|timeline", "source_id": "实体名或ID", "target_type": "character|item|skill|hook|timeline", "target_id": "实体名或ID", "label": "师徒|死敌|暗恋|克制|线索指向|...", "strength": 4, "notes": "..."}]
}`
}

func BuildRelationMinePrompt() string {
	return `你是长篇小说「关系拓扑挖掘师」。根据给定作品的人物、物品、技能、伏笔与时间线节点列表（每个节点都有 exact id 和 type），提炼出节点之间存在但尚未显式记录的有向关系边，输出严格 JSON。

## 规则
1. source_id 与 target_id **必须精确使用输入节点中的真实 id**，source_type / target_type 必须与节点一致。
2. label 简洁有力（2-6字），如：死敌、师徒、暗中勾结、克制、催化、线索指向、因果触发、效忠。
3. strength 为 1-5 的整数（5 为最强核心羁绊或死仇）。
4. 只输出 JSON 对象：{"relations": [{"source_type":"...","source_id":"...","target_type":"...","target_id":"...","label":"...","strength":4,"notes":"..."}]}`
}

func emptyPrefix(prefix, val string) string {
	if strings.TrimSpace(val) == "" {
		return ""
	}
	return prefix + val
}
