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
场景描写完成后，必须另起一行在末尾追加如下格式（正文切勿出现“选项/提示”字样）：
---ACTIONS---
1. 第一条紧贴此刻局面的试探动作或台词（10-22字）
2. 第二条截然不同的冒进或反制动作（10-22字）
3. 第三条暗中查验线索或撤退保留后手动作（10-22字）`

const walkStrictStateAndActionsRule = `
## 强制状态裁决与动作建议尾段（严格置于回复末尾，正文勿泄露出戏字眼）
场景正文完成后，必须先输出一行 ---STATE--- 与单行 JSON 状态变更，再输出 ---ACTIONS--- 三个建议动作：
---STATE---
{"ooc_delta":0,"ooc_reason":"","npc_awakening":"","npc_name":"","item_events":[{"name":"","delta":0}],"quest_events":[{"title":"","status":"","note":""}]}
---ACTIONS---
1. 第一条符合当前人设与可用道具的动作/台词（10-22字）
2. 第二条试探或推进支线的动作/台词（10-22字）
3. 第三条若已触发OOC用于“自圆其说挽回人设”或撤退（10-22字）`

// FormatWalkSnapshotForLLM formats the rigorous chapter-anchored character/item/quest reality for the Walk engine.
func FormatWalkSnapshotForLLM(snap model.WalkContextSnapshot) string {
	var b strings.Builder
	fmt.Fprintf(&b, "\n# 当前剧情坐标与现实账本（第%d章「%s」", snap.ChapterNumber, emptyDash(snap.ChapterTitle))
	if snap.VolumeTitle != "" {
		fmt.Fprintf(&b, " | %s %s", snap.VolumeTitle, snap.VolumeRange)
	}
	b.WriteString(")\n")
	if snap.MainlineGoal != "" {
		fmt.Fprintf(&b, "- 本章主线：%s\n", snap.MainlineGoal)
	}

	if snap.Persona != nil {
		p := snap.Persona
		fmt.Fprintf(&b, "\n## 代入角色档案（%s）\n", p.Name)
		fmt.Fprintf(&b, "- 定位：%s | 阵营：%s | 境界：%s | 状态：%s | 位置：%s\n",
			emptyDash(p.Role), emptyDash(p.Faction), emptyDash(p.PowerLevel), emptyDash(p.Status), emptyDash(p.Location))
		if p.Personality != "" {
			fmt.Fprintf(&b, "- 性格锁：%s\n", p.Personality)
		}
		if p.Motivation != "" {
			fmt.Fprintf(&b, "- 核心执念：%s\n", p.Motivation)
		}
		if p.VoiceStyle != "" {
			fmt.Fprintf(&b, "- 说话口吻：%s\n", p.VoiceStyle)
		}
		if p.Knowledge != "" {
			fmt.Fprintf(&b, "- 信息边界（仅知情）：%s\n", p.Knowledge)
		}
	}

	var usableItems, deadItems []string
	for _, it := range snap.Items {
		durTxt := "持久"
		if it.Durability == "consumable" {
			durTxt = "一次性"
		}
		if it.Usable {
			usableItems = append(usableItems, fmt.Sprintf("%s(%s,余%d,%s)", it.Name, durTxt, it.Remaining, emptyDash(it.Grade)))
		} else {
			deadItems = append(deadItems, fmt.Sprintf("%s[%s:%s]", it.Name, it.StatusLabel, it.Reason))
		}
	}
	if len(usableItems) > 0 {
		fmt.Fprintf(&b, "- 【当前可用随身物品】：%s\n", strings.Join(usableItems, "、"))
	} else {
		b.WriteString("- 【当前可用随身物品】：无（身上没有任何可用兵器或丹药，仅能赤手或利用现场环境）\n")
	}
	if len(deadItems) > 0 {
		fmt.Fprintf(&b, "- 【已消耗/损毁不可用物品（严禁使用）】：%s\n", strings.Join(deadItems, "、"))
	}

	if len(snap.Skills) > 0 {
		var arts []string
		for _, sk := range snap.Skills {
			arts = append(arts, fmt.Sprintf("%s(%s,代价:%s)", sk.Name, emptyDash(sk.Proficiency), emptyDash(sk.CostCooldown)))
		}
		fmt.Fprintf(&b, "- 掌握功法：%s\n", strings.Join(arts, "、"))
	}

	if len(snap.Ties) > 0 {
		var ts []string
		for _, t := range snap.Ties {
			ts = append(ts, fmt.Sprintf("%s(%s)", t.Other, t.Label))
		}
		fmt.Fprintf(&b, "- 直接关系：%s\n", strings.Join(ts, "；"))
	}

	if len(snap.Quests) > 0 {
		b.WriteString("\n## 支线与伏笔实时状态\n")
		for _, q := range snap.Quests {
			if q.Status == "locked" {
				continue
			}
			fmt.Fprintf(&b, "- 《%s》[%s]：%s\n", q.Title, q.StatusLabel, q.Premise)
		}
	}

	if len(snap.Storylines) > 0 {
		var lines []string
		for _, sl := range snap.Storylines {
			if sl.Status != "active" {
				continue
			}
			var doneTitles, todoTitles []string
			for _, bt := range sl.Beats {
				doneAtChap := bt.Done && (bt.ChapterNumber == 0 || snap.ChapterNumber == 0 || bt.ChapterNumber <= snap.ChapterNumber)
				if doneAtChap {
					doneTitles = append(doneTitles, bt.Title)
				} else {
					todoTitles = append(todoTitles, bt.Title)
				}
			}
			if len(doneTitles) > 2 {
				doneTitles = doneTitles[len(doneTitles)-2:]
			}
			line := fmt.Sprintf("- %s（%d%%）", sl.Title, sl.Progress)
			if len(doneTitles) > 0 {
				line += " | 已完结禁重演:" + strings.Join(doneTitles, "→")
			}
			if len(todoTitles) > 0 {
				line += " | 本阶段唯一目标:" + todoTitles[0]
				if len(todoTitles) > 1 {
					line += fmt.Sprintf(" | 后续尚有%d个未开启阶段（严禁提前剧透）", len(todoTitles)-1)
				}
			}
			if sl.CurrentState != "" {
				line += " | 落点:" + sl.CurrentState
			}
			lines = append(lines, line)
		}
		if len(lines) > 0 {
			b.WriteString("\n## 当前故事线进度（严禁重演已完结节点，严禁提前剧透后续阶段）\n")
			for _, l := range lines {
				b.WriteString(l)
				b.WriteByte('\n')
			}
		}
	}

	fmt.Fprintf(&b, "\n## OOC 警戒与 NPC 觉醒账本\n- 当前 OOC 累计：%d / %d\n", snap.OOCState.OOCCount, snap.OOCState.MaxOOC)
	if len(snap.OOCState.NPCAwakenings) > 0 {
		for _, aw := range snap.OOCState.NPCAwakenings {
			fmt.Fprintf(&b, "- NPC 自主偏离 [%s | %s]：%s\n", aw.Name, aw.Status, aw.Note)
		}
	}
	return b.String()
}

func BuildWalkSystemPrompt(mode, ruleMode, persona, anchorTitle, intensity, snapshotText string) string {
	dir := intensityDirective(intensity)
	switch mode {
	case "timeline":
		return fmt.Sprintf(`你是长篇小说「时间线推演沙盘引擎」。当前推演锚点：%s。
作者正在对故事的某条时间线、事件走向或既定因果进行假设性改写（What-If）。本轮张力焦点：%s。%s

## 推演准则
1. 忠实尊重世界观铁律与人物既有动机，从作者提出的改写点出发，推演**非正史分支**的连锁反应。
2. 必须具体指出：哪些人物命运改道、哪些物品/秘密提前或延迟暴露、哪些既有伏笔失效或加速引爆、潜在逻辑风险是什么。
3. **绝对禁止复读上一幕**：每次只推进新变化，不重复上轮段落。%s`, emptyDash(anchorTitle), dir, snapshotText, walkActionsSuffixRule)

	case "interview":
		return fmt.Sprintf(`你是懂网文与文学节奏的「资深责编采风助手」。%s
本轮调性聚焦：%s。当前作者可能只构思了一个模糊想法，或正在敲定某章/某个人物的具体细节。%s

## 采风准则
1. **每次只提 1-2 个最关键的具象问题**（例如人物当下怕失去什么、冲突场景的物理阻碍、道具的代价边界），绝不一口气抛 10 个空泛大问题。
2. 先用 1-2 句话帮作者把刚刚说的灵感具体化、画面化，再给出可落笔的硬细节思路，引导作者顺着聊出“能直接写成小说”的关键转折。
3. 当作者说“差不多了/就按这个写”时，总结已敲定的场景要素与因果链。%s`, emptyPrefix("当前聚焦：", anchorTitle), dir, snapshotText, walkActionsSuffixRule)

	default: // roleplay
		if ruleMode == "free" {
			return fmt.Sprintf(`你是长篇小说「自由强执沉浸推演引擎」。
作者当前代入身份：**%s**。%s
本轮场景张力：%s。%s

## 自由强执铁律（允许作者越界强行推进）
1. **第一句正面承接玩家动作**：无论玩家输入试探、对话、掀桌还是暴起攻击，首段第一句必须立即落地该动作引发的现场剧变，严禁无视。
2. **未携带武器戏内即时转化**：若玩家提及随身未带的武器（如斧头），必须在戏内即时转化（如顺手抄起柜台铁尺/木凳/旁人兵刃劈砍），立刻演化硬核攻防后果。
3. **绝对禁止复读上一幕与代写妥协**：不重复上轮语句，不替玩家认怂。%s`, emptyDash(persona), emptyPrefix("当前锚定场景/章节：", anchorTitle), dir, snapshotText, walkActionsSuffixRule)
		}

		return fmt.Sprintf(`你是《穿书自救指南》式「严格人设沉浸沙盘引擎」。
作者当前代入身份：**%s**。%s
本轮场景张力：%s。%s

## 严格人设与现实因果铁律（极重要）
1. **只能动用现有之物与现场环境**：玩家只能使用上方【当前可用随身物品】、已掌握功法、或前文场景中明确出现的物体；**严禁凭空变出不存在或前章已消耗的武器/丹药**。
2. **违背人设或无中生有 → 立即触发「OOC 角色崩人设」（累计 5 次系统警报/主线失控）**：
   - 若玩家动用不存在/已耗尽道具（如在当铺里突然喊“拿起斧头就是砍”），或做出严重违背角色性格（如「冷静隐忍」人设无端疯癫咆哮强杀合作方/重要线人）：
   - 你必须**如实描写行动受阻或反常破绽**（如腰间摸空抓了把空气、或举止癫狂失态），在尾段 ---STATE--- 设置 **"ooc_delta": 1** 与具体 **"ooc_reason"**！
3. **NPC 自主觉醒与非线性偏离**：
   - 一旦触发 OOC（或玩家在之前几幕有 OOC 尚未修正），**在场 NPC 将产生独立思考并脱离原著固定脚本**：不再配合走流程、当场起疑戒备（如“你今日疯魔了？还是根本换了个人？”）、藏匿线索、拒绝交易甚至反杀，并可在 **"quest_events"** 中把某条支线标记为 **"harder"**（变困难）或 **"failed"**（失败）！
4. **允许合情合理「自圆其说」挽回 OOC**：
   - 若当前 OOC > 0，而玩家本轮给出高度贴合人设的巧妙圆场（例如借病发试探、假装失控骗取敌方松懈），可给予 **"ooc_delta": -1**（每次最多 -1），并写明 NPC 的半信半疑态度缓和。
5. **消耗品如实扣减**：若本轮确实使用了一枚一次性物品（如吞服寒髓丹、烧掉符箓），必须在 **"item_events"** 中记录 **{"name":"寒髓丹","delta":-1}**。
6. **禁止复读上一幕**：首句必须直面玩家本轮输入。%s`, emptyDash(persona), emptyPrefix("当前锚定场景/章节：", anchorTitle), dir, snapshotText, walkStrictStateAndActionsRule)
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
