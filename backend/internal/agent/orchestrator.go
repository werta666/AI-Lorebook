package agent

import (
	"context"
	"fmt"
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

	ctxData, err := prompt.BuildChapterContext(ctx, o.store, chapterID, searchQuery)
	if err != nil {
		return model.Chapter{}, err
	}
	sysPrompt, err := prompt.ResolvePrompt(ctx, o.store, "auditor")
	if err != nil {
		return model.Chapter{}, err
	}

	userMsg := fmt.Sprintf("%s\n# 带行号待审草稿\n%s", ctxData.UserContext, NumberLines(body))
	res, err := o.router.CompleteRole(ctx, ch.ProjectID, ch.ID, "auditor", sysPrompt, []llm.Message{
		{Role: "user", Content: userMsg},
	}, true)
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

	ctxData, err := prompt.BuildChapterContext(ctx, o.store, chapterID, searchQuery)
	if err != nil {
		return model.Chapter{}, err
	}
	sysPrompt, err := prompt.ResolvePrompt(ctx, o.store, "reviser")
	if err != nil {
		return model.Chapter{}, err
	}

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

	chars, err := o.store.ListCharacters(ctx, ch.ProjectID)
	if err != nil {
		return model.Chapter{}, err
	}
	items, err := o.store.ListItems(ctx, ch.ProjectID)
	if err != nil {
		return model.Chapter{}, err
	}
	skills, err := o.store.ListSkills(ctx, ch.ProjectID)
	if err != nil {
		return model.Chapter{}, err
	}
	hooks, err := o.store.ListPlotHooks(ctx, ch.ProjectID)
	if err != nil {
		return model.Chapter{}, err
	}
	sysPrompt, err := prompt.ResolvePrompt(ctx, o.store, "settler")
	if err != nil {
		return model.Chapter{}, err
	}

	var ref strings.Builder
	ref.WriteString("# 当前入库实体稳定 ID 对照表\n## 人物\n")
	for _, c := range chars {
		fmt.Fprintf(&ref, "- id=%s | name=%s | status=%s | location=%s | power=%s\n", c.ID, c.Name, c.Status, c.Location, c.PowerLevel)
	}
	ref.WriteString("## 物品\n")
	for _, it := range items {
		fmt.Fprintf(&ref, "- id=%s | name=%s | owner=%s | qty=%d | status=%s\n", it.ID, it.Name, it.OwnerCharacterID, it.Quantity, it.Status)
	}
	ref.WriteString("## 技能\n")
	for _, sk := range skills {
		fmt.Fprintf(&ref, "- id=%s | name=%s | owner=%s | proficiency=%s\n", sk.ID, sk.Name, sk.OwnerCharacterID, sk.Proficiency)
	}
	ref.WriteString("## 伏笔\n")
	for _, h := range hooks {
		fmt.Fprintf(&ref, "- id=%s | title=%s | status=%s\n", h.ID, h.Title, h.Status)
	}

	userMsg := fmt.Sprintf("第%d章「%s」\n\n%s\n# 本章正文（唯一事实依据）\n%s",
		ch.ChapterNumber, ch.Title, ref.String(), body)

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
