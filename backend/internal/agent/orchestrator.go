package agent

import (
	"context"
	"fmt"
	"sort"
	"strings"

	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
	"storyforge/backend/internal/prompt"
	"storyforge/backend/internal/store"
)

type Orchestrator struct {
	store  *store.Store
	router *llm.Router
}

func NewOrchestrator(s *store.Store, r *llm.Router) *Orchestrator {
	return &Orchestrator{store: s, router: r}
}

func (o *Orchestrator) RunArchitect(ctx context.Context, projectID, customBrief string) (model.ArchitectDraft, error) {
	proj, err := o.store.GetProject(ctx, projectID)
	if err != nil {
		return model.ArchitectDraft{}, err
	}
	sysPrompt, err := prompt.ResolvePrompt(ctx, o.store, "architect")
	if err != nil {
		return model.ArchitectDraft{}, err
	}

	brief := strings.TrimSpace(customBrief)
	if brief == "" {
		brief = proj.Brief
	}
	if brief == "" {
		brief = proj.Title
	}

	userMsg := fmt.Sprintf(
		"# 作品立项简报\n- 书名：%s\n- 题材：%s\n- 基调：%s\n- 视角：%s\n- 单章目标字数：%d\n- 作品禁忌：%s\n\n## 核心灵感与创作要求\n%s",
		proj.Title, proj.Genre, proj.Tone, proj.POV, proj.TargetWords, proj.Prohibitions, brief,
	)

	res, err := o.router.CompleteRole(ctx, projectID, "", "architect", sysPrompt, []llm.Message{
		{Role: "user", Content: userMsg},
	}, true)
	if err != nil {
		return model.ArchitectDraft{}, err
	}

	draft, err := ExtractJSON[model.ArchitectDraft](res.Content)
	if err != nil {
		return model.ArchitectDraft{}, fmt.Errorf("architect output parse failed: %w", err)
	}
	return draft, nil
}

// RunProjectIdeate expands a user's rough spark or partial book fields into complete,
// publication-grade novel setup metadata so the create/edit modal can overwrite cleanly.
func (o *Orchestrator) RunProjectIdeate(ctx context.Context, req model.ProjectIdeateRequest) (model.ProjectIdeateResult, error) {
	if strings.TrimSpace(req.Idea) == "" &&
		strings.TrimSpace(req.Title) == "" &&
		strings.TrimSpace(req.Genre) == "" &&
		strings.TrimSpace(req.Brief) == "" {
		return model.ProjectIdeateResult{}, fmt.Errorf("请先输入你的小说想法、书名或题材方向")
	}

	sysPrompt := `你是资深网文主编与世界观策划。请根据作者提供的碎片灵感或初步书名/题材，补全并升级成一套专业、可以直接开写的长篇小说立项设定，只输出严格 JSON：
{
  "title": "书名（若作者已指定明确好书名可保留或微调，未提供则起一个有记忆点的高概念书名）",
  "genre": "精准确定的题材标签（如：东方仙侠悬疑、都市异能探案、古言权谋）",
  "tone": "基调（2~4个精准词，如：冷峻克制、宿命感、节奏紧凑）",
  "pov": "叙事视角（如：第三人称有限 / 第一人称 / 双视角切换）",
  "target_words": 3000,
  "prohibitions": "2~4条防崩坏核心禁忌（以分号分隔，如：严禁无代价战力飙升；严禁配角降智送人头；严禁高频AI套话）",
  "style_guide": "具体的文风与句式实操规范（如何写对话潜台词、动作白描、环境渲染）",
  "brief": "150~260字核心创作简报：包含主角初始困境、金手指/核心异象代价、主线冲突与长线悬念"
}`

	userMsg := fmt.Sprintf(
		"# 作者输入灵感\n%s\n\n# 表单当前已有草稿字段（若不为空请尽量继承其核心方向并专业深化）\n- 书名：%s\n- 题材：%s\n- 视角：%s\n- 基调：%s\n- 禁忌：%s\n- 文风：%s\n- 简报：%s\n\n请输出完整 JSON：",
		req.Idea, req.Title, req.Genre, req.POV, req.Tone, req.Prohibitions, req.StyleGuide, req.Brief,
	)

	res, err := o.router.CompleteRole(ctx, "", "", "architect", sysPrompt, []llm.Message{
		{Role: "user", Content: userMsg},
	}, true)
	if err != nil {
		return model.ProjectIdeateResult{}, err
	}

	out, err := ExtractJSON[model.ProjectIdeateResult](res.Content)
	if err != nil {
		return model.ProjectIdeateResult{}, fmt.Errorf("立项灵感助手解析失败: %w", err)
	}
	if out.TargetWords <= 0 {
		out.TargetWords = req.TargetWords
		if out.TargetWords <= 0 {
			out.TargetWords = 3000
		}
	}
	return out, nil
}

func (o *Orchestrator) RunPlanner(ctx context.Context, chapterID, instruction, searchQuery string) (model.Chapter, error) {
	ch, err := o.store.GetChapter(ctx, chapterID)
	if err != nil {
		return model.Chapter{}, err
	}
	ctxData, err := prompt.BuildChapterContextForRole(ctx, o.store, chapterID, "planner", instruction, searchQuery)
	if err != nil {
		return model.Chapter{}, err
	}
	sysPrompt := ctxData.SystemPrompt

	var userMsg strings.Builder
	userMsg.WriteString(ctxData.UserContext)
	if strings.TrimSpace(instruction) != "" {
		fmt.Fprintf(&userMsg, "\n# 作者补充指令\n%s\n", strings.TrimSpace(instruction))
	}

	res, err := o.router.CompleteRole(ctx, ch.ProjectID, ch.ID, "planner", sysPrompt, []llm.Message{
		{Role: "user", Content: userMsg.String()},
	}, false)
	if err != nil {
		return model.Chapter{}, err
	}
	return o.store.SaveChapterMemo(ctx, chapterID, strings.TrimSpace(res.Content))
}

func (o *Orchestrator) RunWriterStream(ctx context.Context, chapterID, instruction, searchQuery string, onDelta func(string) error) (model.Chapter, error) {
	return o.RunWriterStreamWithCallbacks(ctx, chapterID, instruction, searchQuery, llm.StreamCallbacks{OnDelta: onDelta})
}

func (o *Orchestrator) RunWriterStreamWithCallbacks(ctx context.Context, chapterID, instruction, searchQuery string, cb llm.StreamCallbacks) (model.Chapter, error) {
	ch, err := o.store.GetChapter(ctx, chapterID)
	if err != nil {
		return model.Chapter{}, err
	}
	ctxData, err := prompt.BuildChapterContextForRole(ctx, o.store, chapterID, "writer", instruction, searchQuery)
	if err != nil {
		return model.Chapter{}, err
	}

	var userMsg strings.Builder
	userMsg.WriteString(ctxData.UserContext)
	if strings.TrimSpace(instruction) != "" {
		fmt.Fprintf(&userMsg, "\n# 本轮作者即时指令\n%s\n", strings.TrimSpace(instruction))
	}
	userMsg.WriteString("\n请直接写出本章完整正文：")

	res, err := o.router.StreamRoleWithCallbacks(ctx, ch.ProjectID, ch.ID, "writer", ctxData.SystemPrompt, []llm.Message{
		{Role: "user", Content: userMsg.String()},
	}, cb)
	if err != nil {
		return model.Chapter{}, err
	}
	return o.store.SaveChapterDraft(ctx, chapterID, strings.TrimSpace(res.Content), "draft", "AI writer draft")
}

func NumberLines(text string) string {
	lines := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	var b strings.Builder
	for i, line := range lines {
		fmt.Fprintf(&b, "L%03d: %s\n", i+1, line)
	}
	return b.String()
}

func (o *Orchestrator) RunAuditor(ctx context.Context, chapterID, searchQuery string) (model.Chapter, error) {
	return o.RunAuditorWithCallbacks(ctx, chapterID, searchQuery, llm.StreamCallbacks{})
}

func (o *Orchestrator) RunAuditorWithCallbacks(ctx context.Context, chapterID, searchQuery string, cb llm.StreamCallbacks) (model.Chapter, error) {
	ch, err := o.store.GetChapter(ctx, chapterID)
	if err != nil {
		return model.Chapter{}, err
	}
	body := ch.DraftContent
	if strings.TrimSpace(body) == "" {
		body = ch.CanonContent
	}
	if strings.TrimSpace(body) == "" {
		return model.Chapter{}, fmt.Errorf("本章尚无正文，请先写作或输入草稿后再审稿")
	}

	ctxData, err := prompt.BuildChapterContextForRole(ctx, o.store, chapterID, "auditor", "", searchQuery)
	if err != nil {
		return model.Chapter{}, err
	}

	userMsg := fmt.Sprintf("%s\n# 带行号待审草稿\n%s", ctxData.UserContext, NumberLines(body))
	res, err := o.router.CompleteRoleWithCallbacks(ctx, ch.ProjectID, ch.ID, "auditor", ctxData.SystemPrompt, []llm.Message{
		{Role: "user", Content: userMsg},
	}, true, cb)
	if err != nil {
		return model.Chapter{}, err
	}

	report, err := ExtractJSON[model.AuditReport](res.Content)
	if err != nil {
		return model.Chapter{}, fmt.Errorf("auditor output parse failed: %w", err)
	}
	if report.Findings == nil {
		report.Findings = []model.AuditFinding{}
	}
	return o.store.SaveChapterAudit(ctx, chapterID, report)
}

func (o *Orchestrator) RunReviserStream(ctx context.Context, chapterID, mode string, findingCodes []string, instruction, searchQuery string, onDelta func(string) error) (model.Chapter, error) {
	return o.RunReviserStreamWithCallbacks(ctx, chapterID, mode, findingCodes, instruction, searchQuery, llm.StreamCallbacks{OnDelta: onDelta})
}

func (o *Orchestrator) RunReviserStreamWithCallbacks(ctx context.Context, chapterID, mode string, findingCodes []string, instruction, searchQuery string, cb llm.StreamCallbacks) (model.Chapter, error) {
	ch, err := o.store.GetChapter(ctx, chapterID)
	if err != nil {
		return model.Chapter{}, err
	}
	body := ch.DraftContent
	if strings.TrimSpace(body) == "" {
		body = ch.CanonContent
	}
	if strings.TrimSpace(body) == "" {
		return model.Chapter{}, fmt.Errorf("本章尚无正文可修订")
	}
	if mode == "" {
		mode = "spot_fix"
	}

	ctxData, err := prompt.BuildChapterContextForRole(ctx, o.store, chapterID, "reviser", instruction, searchQuery)
	if err != nil {
		return model.Chapter{}, err
	}
	sysPrompt := ctxData.SystemPrompt

	var selectedFindings []string
	codeSet := map[string]bool{}
	for _, c := range findingCodes {
		codeSet[c] = true
	}
	if ch.AuditReport != nil {
		for _, f := range ch.AuditReport.Findings {
			if len(codeSet) == 0 || codeSet[f.Code] {
				selectedFindings = append(selectedFindings,
					fmt.Sprintf("- [%s|%s|%s] L%d-L%d 冲突(%s): %s | 原文：「%s」 | 建议：%s",
						f.Code, f.Severity, f.Scope, f.LineStart, f.LineEnd, f.ConflictRef, f.Reason, f.Quote, f.Suggestion))
			}
		}
	}

	var userMsg strings.Builder
	fmt.Fprintf(&userMsg, "# 修订模式：%s\n\n%s\n", mode, ctxData.UserContext)
	if len(selectedFindings) > 0 {
		userMsg.WriteString("\n# 需处理审稿问题单\n")
		userMsg.WriteString(strings.Join(selectedFindings, "\n"))
		userMsg.WriteString("\n")
	}
	if strings.TrimSpace(instruction) != "" {
		fmt.Fprintf(&userMsg, "\n# 作者附加修订要求\n%s\n", strings.TrimSpace(instruction))
	}
	fmt.Fprintf(&userMsg, "\n# 待修订带行号原文\n%s\n请输出修订后的完整章节正文：", NumberLines(body))

	res, err := o.router.StreamRoleWithCallbacks(ctx, ch.ProjectID, ch.ID, "reviser", sysPrompt, []llm.Message{
		{Role: "user", Content: userMsg.String()},
	}, cb)
	if err != nil {
		return model.Chapter{}, err
	}
	return o.store.SaveChapterDraft(ctx, chapterID, strings.TrimSpace(res.Content), "revise", "AI reviser ("+mode+")")
}

// RunSurgicalFix patches only the local line windows containing blocking audit findings,
// leaving all unrelated lines untouched to prevent drift and missed edits on long chapters.
func (o *Orchestrator) RunSurgicalFix(ctx context.Context, chapterID string, blockingFindings []model.AuditFinding, instruction string, cb llm.StreamCallbacks) (model.Chapter, error) {
	ch, err := o.store.GetChapter(ctx, chapterID)
	if err != nil {
		return model.Chapter{}, err
	}
	body := ch.DraftContent
	if strings.TrimSpace(body) == "" {
		body = ch.CanonContent
	}
	if strings.TrimSpace(body) == "" {
		return model.Chapter{}, fmt.Errorf("本章尚无正文可修复")
	}

	lines := strings.Split(strings.ReplaceAll(body, "\r\n", "\n"), "\n")
	type fixWindow struct {
		start    int // 0-based inclusive
		end      int // 0-based exclusive
		findings []model.AuditFinding
	}
	var rawWins []fixWindow
	for _, f := range blockingFindings {
		sIdx, eIdx := f.LineStart-1, f.LineEnd-1
		if f.LineStart <= 0 || f.LineStart > len(lines) || eIdx < sIdx {
			sIdx, eIdx = -1, -1
			qLine := strings.TrimSpace(strings.Split(strings.ReplaceAll(f.Quote, "\r\n", "\n"), "\n")[0])
			if qLine != "" {
				for i, l := range lines {
					if strings.Contains(l, qLine) {
						sIdx, eIdx = i, i
						break
					}
				}
			}
		}
		if sIdx < 0 {
			continue
		}
		if eIdx >= len(lines) {
			eIdx = len(lines) - 1
		}
		ws := max(0, sIdx-3)
		we := min(len(lines), eIdx+4)
		rawWins = append(rawWins, fixWindow{start: ws, end: we, findings: []model.AuditFinding{f}})
	}

	if len(rawWins) == 0 {
		codes := make([]string, 0, len(blockingFindings))
		for _, f := range blockingFindings {
			if f.Code != "" {
				codes = append(codes, f.Code)
			}
		}
		return o.RunReviserStreamWithCallbacks(ctx, chapterID, "spot_fix", codes, instruction, "", cb)
	}

	sort.SliceStable(rawWins, func(i, j int) bool {
		return rawWins[i].start < rawWins[j].start
	})
	var merged []fixWindow
	for _, w := range rawWins {
		if len(merged) > 0 && w.start <= merged[len(merged)-1].end {
			last := &merged[len(merged)-1]
			if w.end > last.end {
				last.end = w.end
			}
			last.findings = append(last.findings, w.findings...)
		} else {
			merged = append(merged, w)
		}
	}

	sysPrompt := "你是长篇小说「外科定点修复 Agent」。只输出修复后的「待替换片段」纯文本，严禁解释、严禁加行号、严禁重复输出「前文衔接」或「后文衔接」内容。"
	for i := len(merged) - 1; i >= 0; i-- {
		w := merged[i]
		beforeStart := max(0, w.start-2)
		afterEnd := min(len(lines), w.end+2)
		beforeTxt := strings.Join(lines[beforeStart:w.start], "\n")
		targetTxt := strings.Join(lines[w.start:w.end], "\n")
		afterTxt := strings.Join(lines[w.end:afterEnd], "\n")

		var issues []string
		for _, f := range w.findings {
			issues = append(issues, fmt.Sprintf("- [%s] 矛盾：%s | 必须采纳的修改方向：%s", f.Code, f.Reason, f.Suggestion))
		}
		var msg strings.Builder
		msg.WriteString("# 本段必须修复的硬冲突\n")
		msg.WriteString(strings.Join(issues, "\n"))
		if strings.TrimSpace(instruction) != "" {
			fmt.Fprintf(&msg, "\n\n# 附加约束\n%s", strings.TrimSpace(instruction))
		}
		if beforeTxt != "" {
			fmt.Fprintf(&msg, "\n\n# 前文衔接（只读，严禁输出）\n%s", beforeTxt)
		}
		fmt.Fprintf(&msg, "\n\n# 待替换片段（只输出修改后的这段正文）\n%s", targetTxt)
		if afterTxt != "" {
			fmt.Fprintf(&msg, "\n\n# 后文衔接（只读，严禁输出）\n%s", afterTxt)
		}

		res, err := o.router.StreamRoleWithCallbacks(ctx, ch.ProjectID, ch.ID, "reviser", sysPrompt, []llm.Message{
			{Role: "user", Content: msg.String()},
		}, cb)
		if err != nil {
			return model.Chapter{}, err
		}
		fixed := strings.TrimSpace(strings.ReplaceAll(res.Content, "\r\n", "\n"))
		newLines := strings.Split(fixed, "\n")
		head := append([]string{}, lines[:w.start]...)
		tail := append([]string{}, lines[w.end:]...)
		lines = append(append(head, newLines...), tail...)
	}

	patched := strings.TrimSpace(strings.Join(lines, "\n"))
	return o.store.SaveChapterDraft(ctx, chapterID, patched, "revise", "AI surgical_fix")
}

// RunInlineReviseStream rewrites only a selected text span using ultra-compact inline context.
func (o *Orchestrator) RunInlineReviseStream(ctx context.Context, chapterID, selectedText, action, instruction string, cb llm.StreamCallbacks) (string, error) {
	if strings.TrimSpace(selectedText) == "" {
		return "", fmt.Errorf("请先选中需要精修的段落文本")
	}
	ch, err := o.store.GetChapter(ctx, chapterID)
	if err != nil {
		return "", err
	}
	inlineCtx, err := prompt.BuildInlineContext(ctx, o.store, chapterID, selectedText)
	if err != nil {
		return "", err
	}

	actionHint := "去 AI 味并保留原意，消除「不由自主」「一丝不易察觉」「空气仿佛凝固」等套话，用感官动作与克制白描重写。"
	switch action {
	case "expand":
		actionHint = "扩写感官、环境质感与动作微表情，不推进额外剧情，不擅改人物设定与持有物。"
	case "sensory":
		actionHint = "扩写视觉、听觉、嗅觉、触觉与体感白描细节（光影、温湿度、器物材质、呼吸节奏），禁止空泛心理词与套话，不推进额外剧情。"
	case "dialogue":
		actionHint = "强化人物对话的潜台词、试探、反问与说话伴随的微动作，严格贴合各角色口吻，消除书面播音腔。"
	case "tighten":
		actionHint = "压缩冗余修饰，改用短句与精准动词，压低节奏增强冷峻紧张感。"
	case "desensitize":
		actionHint = "温和脱敏改写：消除血腥直白描写、低俗擦边或违规敏感词汇，改用克制留白、旁观视角或意象隐喻传递同等级别的压迫与张力，保持人物立场和剧情因果完全不变。"
	}
	if strings.TrimSpace(instruction) != "" {
		actionHint += "\n补充要求：" + strings.TrimSpace(instruction)
	}

	sysPrompt := "你是小说定点精修编辑。只输出替换后的选段正文，严禁添加解释、引号包裹、标题或前后说明。"
	userMsg := fmt.Sprintf("%s\n# 精修要求\n%s\n\n# 原选段文本\n%s\n\n请直接输出精修后的替换文本：", inlineCtx, actionHint, selectedText)

	res, err := o.router.StreamRoleWithCallbacks(ctx, ch.ProjectID, ch.ID, "reviser", sysPrompt, []llm.Message{
		{Role: "user", Content: userMsg},
	}, cb)
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(res.Content), nil
}

func (o *Orchestrator) RunSettler(ctx context.Context, chapterID string) (model.Chapter, error) {
	ch, err := o.store.GetChapter(ctx, chapterID)
	if err != nil {
		return model.Chapter{}, err
	}
	body := ch.DraftContent
	if strings.TrimSpace(body) == "" {
		body = ch.CanonContent
	}
	if strings.TrimSpace(body) == "" {
		return model.Chapter{}, fmt.Errorf("本章尚无正文可结算")
	}

	refText, err := BuildSettlerEntityRef(ctx, o.store, ch, body)
	if err != nil {
		return model.Chapter{}, err
	}
	sysPrompt, err := prompt.ResolvePrompt(ctx, o.store, "settler")
	if err != nil {
		return model.Chapter{}, err
	}

	userMsg := fmt.Sprintf("第%d章「%s」\n\n%s\n# 本章正文（唯一事实依据）\n%s",
		ch.ChapterNumber, ch.Title, refText, body)

	res, err := o.router.CompleteRole(ctx, ch.ProjectID, ch.ID, "settler", sysPrompt, []llm.Message{
		{Role: "user", Content: userMsg},
	}, true)
	if err != nil {
		return model.Chapter{}, err
	}

	diff, err := ExtractJSON[model.StateDiff](res.Content)
	if err != nil {
		return model.Chapter{}, fmt.Errorf("settler output parse failed: %w", err)
	}
	return o.store.SaveChapterPendingDiff(ctx, chapterID, diff)
}

func settlerContainsFold(haystackLower, term string) bool {
	t := strings.ToLower(strings.TrimSpace(term))
	return len([]rune(t)) >= 2 && strings.Contains(haystackLower, t)
}

func idSet(ids []string) map[string]bool {
	m := make(map[string]bool, len(ids))
	for _, id := range ids {
		if id != "" {
			m[id] = true
		}
	}
	return m
}

// BuildSettlerEntityRef builds a sliced, O(1)-bounded entity ID reference table for Settler.
func BuildSettlerEntityRef(ctx context.Context, s *store.Store, ch model.Chapter, body string) (string, error) {
	chars, err := s.ListCharacters(ctx, ch.ProjectID)
	if err != nil {
		return "", err
	}
	items, err := s.ListItems(ctx, ch.ProjectID)
	if err != nil {
		return "", err
	}
	skills, err := s.ListSkills(ctx, ch.ProjectID)
	if err != nil {
		return "", err
	}
	hooks, err := s.ListPlotHooks(ctx, ch.ProjectID)
	if err != nil {
		return "", err
	}
	storylines, _ := s.ListStorylines(ctx, ch.ProjectID)

	haystack := strings.ToLower(body + "\n" + ch.Outline + "\n" + ch.Memo)
	boundChars := idSet(ch.BoundEntities.CharacterIDs)
	boundItems := idSet(ch.BoundEntities.ItemIDs)
	boundSkills := idSet(ch.BoundEntities.SkillIDs)
	boundHooks := idSet(ch.BoundEntities.HookIDs)

	var pickedChars []model.Character
	includedCharIDs := make(map[string]bool)
	keepAllChars := len(chars) <= 15
	for _, c := range chars {
		hit := keepAllChars || boundChars[c.ID] || strings.EqualFold(strings.TrimSpace(c.Role), "protagonist") || settlerContainsFold(haystack, c.Name)
		if !hit {
			for _, al := range c.Aliases {
				if settlerContainsFold(haystack, al) {
					hit = true
					break
				}
			}
		}
		if hit {
			pickedChars = append(pickedChars, c)
			includedCharIDs[c.ID] = true
		}
	}

	var activeItems []model.Item
	for _, it := range items {
		st := strings.ToLower(strings.TrimSpace(it.Status))
		if (st == "consumed" || st == "destroyed") && !boundItems[it.ID] && !settlerContainsFold(haystack, it.Name) {
			continue
		}
		activeItems = append(activeItems, it)
	}
	var pickedItems []model.Item
	if len(activeItems) <= 15 {
		pickedItems = activeItems
	} else {
		for _, it := range activeItems {
			if boundItems[it.ID] || settlerContainsFold(haystack, it.Name) || includedCharIDs[it.OwnerCharacterID] {
				pickedItems = append(pickedItems, it)
				if len(pickedItems) >= 25 {
					break
				}
			}
		}
	}

	var pickedSkills []model.Skill
	if len(skills) <= 15 {
		pickedSkills = skills
	} else {
		for _, sk := range skills {
			if boundSkills[sk.ID] || settlerContainsFold(haystack, sk.Name) || includedCharIDs[sk.OwnerCharacterID] {
				pickedSkills = append(pickedSkills, sk)
				if len(pickedSkills) >= 20 {
					break
				}
			}
		}
	}

	var pickedHooks, activeHookCand []model.PlotHook
	for _, h := range hooks {
		if (h.Status == "resolved" || h.Status == "superseded" || h.Status == "已回收") && !boundHooks[h.ID] && !settlerContainsFold(haystack, h.Title) {
			continue
		}
		if boundHooks[h.ID] || settlerContainsFold(haystack, h.Title) {
			pickedHooks = append(pickedHooks, h)
			continue
		}
		if h.Status == "planted" || h.Status == "advanced" {
			activeHookCand = append(activeHookCand, h)
		}
	}
	sort.SliceStable(activeHookCand, func(i, j int) bool {
		oi := activeHookCand[i].ExpectedPayoffChapter > 0 && ch.ChapterNumber >= activeHookCand[i].ExpectedPayoffChapter
		oj := activeHookCand[j].ExpectedPayoffChapter > 0 && ch.ChapterNumber >= activeHookCand[j].ExpectedPayoffChapter
		if oi != oj {
			return oi
		}
		return activeHookCand[i].LastAdvancedChapter < activeHookCand[j].LastAdvancedChapter
	})
	for _, h := range activeHookCand {
		if len(pickedHooks) >= 15 {
			break
		}
		pickedHooks = append(pickedHooks, h)
	}

	var pickedStorylines []model.Storyline
	for _, sl := range storylines {
		hit := settlerContainsFold(haystack, sl.Title)
		if (sl.Status == "completed" || sl.Status == "paused") && !hit {
			continue
		}
		if sl.Status == "active" && len(pickedStorylines) < 10 {
			pickedStorylines = append(pickedStorylines, sl)
		} else if hit {
			pickedStorylines = append(pickedStorylines, sl)
		}
	}

	var ref strings.Builder
	ref.WriteString("# 当前入库实体稳定 ID 对照表\n## 人物\n")
	for _, c := range pickedChars {
		fmt.Fprintf(&ref, "- id=%s | name=%s | status=%s | location=%s | power=%s\n", c.ID, c.Name, c.Status, c.Location, c.PowerLevel)
	}
	ref.WriteString("## 物品\n")
	for _, it := range pickedItems {
		fmt.Fprintf(&ref, "- id=%s | name=%s | owner=%s | qty=%d | status=%s\n", it.ID, it.Name, it.OwnerCharacterID, it.Quantity, it.Status)
	}
	ref.WriteString("## 技能\n")
	for _, sk := range pickedSkills {
		fmt.Fprintf(&ref, "- id=%s | name=%s | owner=%s | proficiency=%s\n", sk.ID, sk.Name, sk.OwnerCharacterID, sk.Proficiency)
	}
	ref.WriteString("## 伏笔\n")
	for _, h := range pickedHooks {
		fmt.Fprintf(&ref, "- id=%s | title=%s | status=%s\n", h.ID, h.Title, h.Status)
	}
	if len(pickedStorylines) > 0 {
		ref.WriteString("## 活跃故事线\n")
		for _, sl := range pickedStorylines {
			var pending []string
			for _, bt := range sl.Beats {
				if bt.Done {
					pending = append(pending, "✅"+bt.Title)
				} else {
					pending = append(pending, "⏳"+bt.Title)
				}
			}
			fmt.Fprintf(&ref, "- id=%s | title=%s | progress=%d%% | beats=[%s] | current_state=%s\n",
				sl.ID, sl.Title, sl.Progress, strings.Join(pending, ", "), sl.CurrentState)
		}
	}
	return ref.String(), nil
}

// RunContinueStream streams natural prose continuation starting at the editor cursor
// without overwriting existing chapter draft content in the database.
func (o *Orchestrator) RunContinueStream(ctx context.Context, chapterID, prefixText, suffixText, instruction string, targetWords int, cb llm.StreamCallbacks) (string, error) {
	ch, err := o.store.GetChapter(ctx, chapterID)
	if err != nil {
		return "", err
	}
	if targetWords <= 0 {
		targetWords = 350
	} else if targetWords < 150 {
		targetWords = 150
	} else if targetWords > 800 {
		targetWords = 800
	}

	prefixTail := tailRunes(prefixText, 1200)
	suffixHead := headRunes(suffixText, 240)
	if strings.TrimSpace(prefixTail) == "" && strings.TrimSpace(ch.Outline) == "" && strings.TrimSpace(ch.Memo) == "" {
		return "", fmt.Errorf("请先在光标前写几句话或补充章纲，再使用局部续写")
	}

	inlineCtx, err := prompt.BuildInlineContext(ctx, o.store, chapterID, prefixTail)
	if err != nil {
		return "", err
	}

	sysPrompt := "你是长篇小说正文局部续写助手。请严格紧接「光标前正文」的最后一句自然往下续写规定字数，严禁重复或改写前文最后一句，严禁输出章节标题、注解、引号包裹或多余解释；若提供了「光标后已有下文」，须在结尾自然过渡衔接且不重复后文内容。"

	var userMsg strings.Builder
	userMsg.WriteString(inlineCtx)
	fmt.Fprintf(&userMsg, "\n# 本章锚点\n- 第 %d 章《%s》\n", ch.ChapterNumber, ch.Title)
	if strings.TrimSpace(ch.Outline) != "" {
		fmt.Fprintf(&userMsg, "- 章纲：%s\n", strings.TrimSpace(ch.Outline))
	}
	if strings.TrimSpace(ch.Memo) != "" {
		fmt.Fprintf(&userMsg, "- 章节执行单节选：%s\n", headRunes(strings.TrimSpace(ch.Memo), 400))
	}
	fmt.Fprintf(&userMsg, "- 目标续写字数：约 %d 字\n", targetWords)
	if strings.TrimSpace(instruction) != "" {
		fmt.Fprintf(&userMsg, "- 作者即时指令：%s\n", strings.TrimSpace(instruction))
	}
	if strings.TrimSpace(prefixTail) != "" {
		fmt.Fprintf(&userMsg, "\n# 光标前正文\n%s\n", prefixTail)
	}
	if strings.TrimSpace(suffixHead) != "" {
		fmt.Fprintf(&userMsg, "\n# 光标后已有下文（供衔接参考，勿重复）\n%s\n", suffixHead)
	}
	userMsg.WriteString("\n请直接输出续写正文：")

	res, err := o.router.StreamRoleWithCallbacks(ctx, ch.ProjectID, ch.ID, "writer", sysPrompt, []llm.Message{
		{Role: "user", Content: userMsg.String()},
	}, cb)
	if err != nil {
		return "", err
	}
	return strings.TrimRight(res.Content, " \t"), nil
}

func tailRunes(s string, max int) string {
	if max <= 0 || s == "" {
		return ""
	}
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[len(r)-max:])
}

func headRunes(s string, max int) string {
	if max <= 0 || s == "" {
		return ""
	}
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max])
}
