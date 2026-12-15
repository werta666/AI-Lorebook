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
	ctxData, err := prompt.BuildChapterContext(ctx, o.store, chapterID, searchQuery)
	if err != nil {
		return model.Chapter{}, err
	}
	sysPrompt, err := prompt.ResolvePrompt(ctx, o.store, "planner")
	if err != nil {
		return model.Chapter{}, err
	}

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
	ch, err := o.store.GetChapter(ctx, chapterID)
	if err != nil {
		return model.Chapter{}, err
	}
	ctxData, err := prompt.BuildChapterContext(ctx, o.store, chapterID, searchQuery)
	if err != nil {
		return model.Chapter{}, err
	}

	var userMsg strings.Builder
	userMsg.WriteString(ctxData.UserContext)
	if strings.TrimSpace(instruction) != "" {
		fmt.Fprintf(&userMsg, "\n# 本轮作者即时指令\n%s\n", strings.TrimSpace(instruction))
	}
	userMsg.WriteString("\n请直接写出本章完整正文：")

	res, err := o.router.StreamRole(ctx, ch.ProjectID, ch.ID, "writer", ctxData.SystemPrompt, []llm.Message{
		{Role: "user", Content: userMsg.String()},
	}, onDelta)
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

	res, err := o.router.StreamRole(ctx, ch.ProjectID, ch.ID, "reviser", sysPrompt, []llm.Message{
		{Role: "user", Content: userMsg.String()},
	}, onDelta)
	if err != nil {
		return model.Chapter{}, err
	}
	return o.store.SaveChapterDraft(ctx, chapterID, strings.TrimSpace(res.Content), "revise", "AI reviser ("+mode+")")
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
