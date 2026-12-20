package model

type Project struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Genre       string `json:"genre"`
	Tone        string `json:"tone"`
	POV         string `json:"pov"`
	TargetWords int    `json:"target_words"`
	Prohibitions string `json:"prohibitions"`
	StyleGuide  string `json:"style_guide"`
	Brief       string `json:"brief"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

type ProjectIdeateRequest struct {
	Idea         string `json:"idea"`
	Title        string `json:"title"`
	Genre        string `json:"genre"`
	Tone         string `json:"tone"`
	POV          string `json:"pov"`
	TargetWords  int    `json:"target_words"`
	Prohibitions string `json:"prohibitions"`
	StyleGuide   string `json:"style_guide"`
	Brief        string `json:"brief"`
}

type ProjectIdeateResult struct {
	Title        string `json:"title"`
	Genre        string `json:"genre"`
	Tone         string `json:"tone"`
	POV          string `json:"pov"`
	TargetWords  int    `json:"target_words"`
	Prohibitions string `json:"prohibitions"`
	StyleGuide   string `json:"style_guide"`
	Brief        string `json:"brief"`
}

type WorldRule struct {
	ID        string   `json:"id"`
	ProjectID string   `json:"project_id"`
	Category  string   `json:"category"`
	Title     string   `json:"title"`
	Content   string   `json:"content"`
	Priority  int      `json:"priority"` // 1 = iron rule (always injected), 2 = normal setting
	Tags      []string `json:"tags"`
	UpdatedAt string   `json:"updated_at"`
}

type Character struct {
	ID          string   `json:"id"`
	ProjectID   string   `json:"project_id"`
	Name        string   `json:"name"`
	Aliases     []string `json:"aliases"`
	Role        string   `json:"role"` // protagonist, antagonist, supporting, minor
	Faction     string   `json:"faction"`
	Personality string   `json:"personality"`
	Motivation  string   `json:"motivation"`
	VoiceStyle  string   `json:"voice_style"`
	Status      string   `json:"status"` // alive, injured, missing, dead
	Location    string   `json:"location"`
	PowerLevel  string   `json:"power_level"`
	Knowledge   string   `json:"knowledge"`
	Notes       string   `json:"notes"`
	UpdatedAt   string   `json:"updated_at"`
}

type Item struct {
	ID               string `json:"id"`
	ProjectID        string `json:"project_id"`
	Name             string `json:"name"`
	Category         string `json:"category"`
	Grade            string `json:"grade"`
	Description      string `json:"description"`
	OwnerCharacterID string `json:"owner_character_id"`
	Location         string `json:"location"`
	Quantity         int    `json:"quantity"`
	Status           string `json:"status"` // intact, consumed, destroyed, lost
	UpdatedAt        string `json:"updated_at"`
}

type Skill struct {
	ID               string `json:"id"`
	ProjectID        string `json:"project_id"`
	Name             string `json:"name"`
	Category         string `json:"category"`
	OwnerCharacterID string `json:"owner_character_id"`
	Description      string `json:"description"`
	Prerequisites    string `json:"prerequisites"`
	CostCooldown     string `json:"cost_cooldown"`
	Proficiency      string `json:"proficiency"`
	UpdatedAt        string `json:"updated_at"`
}

type TimelineEvent struct {
	ID             string   `json:"id"`
	ProjectID      string   `json:"project_id"`
	StoryTime      string   `json:"story_time"`
	SortOrder      int      `json:"sort_order"`
	Title          string   `json:"title"`
	Description    string   `json:"description"`
	Location       string   `json:"location"`
	ChapterID      string   `json:"chapter_id"`
	CharacterIDs   []string `json:"character_ids"`
	CausalParentID string   `json:"causal_parent_id"`
	UpdatedAt      string   `json:"updated_at"`
}

type PlotHook struct {
	ID                    string   `json:"id"`
	ProjectID             string   `json:"project_id"`
	Title                 string   `json:"title"`
	Premise               string   `json:"premise"`
	PayoffTiming          string   `json:"payoff_timing"` // immediate, near-term, mid-arc, slow-burn, endgame
	Status                string   `json:"status"`        // seed, planted, advanced, resolved, superseded
	PlantedChapter        int      `json:"planted_chapter"`
	LastAdvancedChapter   int      `json:"last_advanced_chapter"`
	ExpectedPayoffChapter int      `json:"expected_payoff_chapter"`
	ResolvedChapter       int      `json:"resolved_chapter"`
	RelatedEntities       []string `json:"related_entities"`
	Notes                 string   `json:"notes"`
	UpdatedAt             string   `json:"updated_at"`
}

type Volume struct {
	ID                 string `json:"id"`
	ProjectID          string `json:"project_id"`
	SortOrder          int    `json:"sort_order"`
	Title              string `json:"title"`
	Summary            string `json:"summary"`
	EndState           string `json:"end_state"`
	IrreversibleChange string `json:"irreversible_change"`
	CreatedAt          string `json:"created_at"`
}

type BoundEntities struct {
	CharacterIDs []string `json:"character_ids"`
	ItemIDs      []string `json:"item_ids"`
	SkillIDs     []string `json:"skill_ids"`
	HookIDs      []string `json:"hook_ids"`
	RuleIDs      []string `json:"rule_ids"`
}

type Chapter struct {
	ID            string         `json:"id"`
	ProjectID     string         `json:"project_id"`
	VolumeID      string         `json:"volume_id"`
	ChapterNumber int            `json:"chapter_number"`
	Title         string         `json:"title"`
	Outline       string         `json:"outline"`
	Memo          string         `json:"memo"`
	DraftContent  string         `json:"draft_content"`
	CanonContent  string         `json:"canon_content"`
	Summary       string         `json:"summary"`
	WordCount     int            `json:"word_count"`
	Status        string         `json:"status"` // planned, drafted, audited, committed
	BoundEntities BoundEntities  `json:"bound_entities"`
	AuditReport   *AuditReport   `json:"audit_report"`
	PendingDiff   *StateDiff     `json:"pending_diff"`
	UpdatedAt     string         `json:"updated_at"`
}

type ChapterRevision struct {
	ID        string `json:"id"`
	ChapterID string `json:"chapter_id"`
	Kind      string `json:"kind"` // draft, revise, commit, restore
	Content   string `json:"content"`
	WordCount int    `json:"word_count"`
	Note      string `json:"note"`
	CreatedAt string `json:"created_at"`
}

type StateSnapshot struct {
	ID            string `json:"id"`
	ProjectID     string `json:"project_id"`
	ChapterID     string `json:"chapter_id"`
	ChapterNumber int    `json:"chapter_number"`
	SnapshotJSON  string `json:"snapshot_json"`
	CreatedAt     string `json:"created_at"`
}

type SearchHit struct {
	ChapterID string  `json:"chapter_id"`
	Title     string  `json:"title"`
	Snippet   string  `json:"snippet"`
	Score     float64 `json:"score,omitempty"`
	MatchMode string  `json:"match_mode,omitempty"` // exact, entity_alias, hybrid_semantic
}

// --- Audit & Settler structured outputs ---

type AuditFinding struct {
	Code        string `json:"code"`
	Dimension   string `json:"dimension"`
	Severity    string `json:"severity"` // blocking, warning, note
	Scope       string `json:"scope"`    // local, structural
	LineStart   int    `json:"line_start"`
	LineEnd     int    `json:"line_end"`
	Quote       string `json:"quote"`
	ConflictRef string `json:"conflict_ref"`
	Reason      string `json:"reason"`
	Suggestion  string `json:"suggestion"`
}

type AuditReport struct {
	Summary  string         `json:"summary"`
	Findings []AuditFinding `json:"findings"`
}

type CharacterUpdate struct {
	ID         string  `json:"id"`
	Name       string  `json:"name,omitempty"`
	Status     *string `json:"status,omitempty"`
	Location   *string `json:"location,omitempty"`
	PowerLevel *string `json:"power_level,omitempty"`
	Knowledge  *string `json:"knowledge,omitempty"`
	Notes      *string `json:"notes,omitempty"`
}

type ItemUpdate struct {
	ID               string  `json:"id"`
	Name             string  `json:"name,omitempty"`
	OwnerCharacterID *string `json:"owner_character_id,omitempty"`
	Location         *string `json:"location,omitempty"`
	Quantity         *int    `json:"quantity,omitempty"`
	Status           *string `json:"status,omitempty"`
}

type SkillUpdate struct {
	ID               string  `json:"id"`
	Name             string  `json:"name,omitempty"`
	OwnerCharacterID *string `json:"owner_character_id,omitempty"`
	Proficiency      *string `json:"proficiency,omitempty"`
	Description      *string `json:"description,omitempty"`
}

type HookUpdate struct {
	ID            string  `json:"id"`
	Title         string  `json:"title,omitempty"`
	Status        *string `json:"status,omitempty"` // planted, advanced, resolved, superseded
	Notes         *string `json:"notes,omitempty"`
}

type NewTimelineEvent struct {
	StoryTime      string   `json:"story_time"`
	Title          string   `json:"title"`
	Description    string   `json:"description"`
	Location       string   `json:"location"`
	CharacterIDs   []string `json:"character_ids"`
	CausalParentID string   `json:"causal_parent_id"`
}

type StoryBeat struct {
	Title         string `json:"title"`
	Done          bool   `json:"done"`
	ChapterNumber int    `json:"chapter_number,omitempty"`
}

type Storyline struct {
	ID           string      `json:"id"`
	ProjectID    string      `json:"project_id"`
	Title        string      `json:"title"`
	Kind         string      `json:"kind"`   // main, sub, char
	Status       string      `json:"status"` // active, completed, paused
	Summary      string      `json:"summary"`
	Beats        []StoryBeat `json:"beats"`
	Progress     int         `json:"progress"` // 0..100
	CurrentState string      `json:"current_state"`
	CharacterIDs []string    `json:"character_ids"`
	SortOrder    int         `json:"sort_order"`
	UpdatedAt    string      `json:"updated_at"`
}

type StorylineUpdate struct {
	ID             string   `json:"id"`
	Title          string   `json:"title,omitempty"`
	CompletedBeats []string `json:"completed_beats,omitempty"`
	Progress       *int     `json:"progress,omitempty"`
	CurrentState   *string  `json:"current_state,omitempty"`
	Status         *string  `json:"status,omitempty"`
}

type StateDiff struct {
	ChapterSummary   string             `json:"chapter_summary"`
	CharacterUpdates []CharacterUpdate  `json:"character_updates"`
	NewCharacters    []Character        `json:"new_characters"`
	ItemUpdates      []ItemUpdate       `json:"item_updates"`
	NewItems         []Item             `json:"new_items"`
	SkillUpdates     []SkillUpdate      `json:"skill_updates"`
	NewSkills        []Skill            `json:"new_skills"`
	TimelineEvents   []NewTimelineEvent `json:"timeline_events"`
	HookUpdates      []HookUpdate       `json:"hook_updates"`
	NewHooks         []PlotHook         `json:"new_hooks"`
	StorylineUpdates []StorylineUpdate  `json:"storyline_updates,omitempty"`
}

type CommitResult struct {
	Chapter  Chapter  `json:"chapter"`
	Warnings []string `json:"warnings"`
}

type ArchitectDraft struct {
	WorldRules     []WorldRule     `json:"world_rules"`
	Characters     []Character     `json:"characters"`
	Items          []Item          `json:"items"`
	Skills         []Skill         `json:"skills"`
	TimelineEvents []TimelineEvent `json:"timeline_events"`
	PlotHooks      []PlotHook      `json:"plot_hooks"`
	Volumes        []Volume        `json:"volumes"`
}

// --- Settings & Usage ---

type LLMProvider struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	APIFormat string   `json:"api_format"` // openai_chat, anthropic_messages
	BaseURL   string   `json:"base_url"`
	APIKey    string   `json:"api_key"`
	Models    []string `json:"models"`
	IsDefault bool     `json:"is_default"`
	CreatedAt string   `json:"created_at"`
}

type RoleRoute struct {
	Role             string  `json:"role"` // architect, planner, writer, auditor, reviser, settler
	ProviderID       string  `json:"provider_id"`
	Model            string  `json:"model"`
	Temperature      float64 `json:"temperature"`
	MaxTokens        int     `json:"max_tokens"`
	InputPricePer1M  float64 `json:"input_price_per_1m"`
	OutputPricePer1M float64 `json:"output_price_per_1m"`
}

type PromptTemplateInfo struct {
	Role          string `json:"role"`
	Title         string `json:"title"`
	Description   string `json:"description"`
	Sources       string `json:"sources"`
	DefaultPrompt string `json:"default_prompt"`
	CustomPrompt  string `json:"custom_prompt"`
	ActivePrompt  string `json:"active_prompt"`
	IsCustomized  bool   `json:"is_customized"`
	UpdatedAt     string `json:"updated_at"`
}

type TokenUsageRecord struct {
	ID               string  `json:"id"`
	ProjectID        string  `json:"project_id"`
	ChapterID        string  `json:"chapter_id"`
	Role             string  `json:"role"`
	ProviderID       string  `json:"provider_id"`
	Model            string  `json:"model"`
	PromptTokens     int     `json:"prompt_tokens"`
	CompletionTokens int     `json:"completion_tokens"`
	EstimatedCost    float64 `json:"estimated_cost"`
	CreatedAt        string  `json:"created_at"`
}

type RoleUsageSummary struct {
	Role             string  `json:"role"`
	Calls            int     `json:"calls"`
	PromptTokens     int     `json:"prompt_tokens"`
	CompletionTokens int     `json:"completion_tokens"`
	EstimatedCost    float64 `json:"estimated_cost"`
}

type UsageStats struct {
	TotalCalls            int                `json:"total_calls"`
	TotalPromptTokens     int                `json:"total_prompt_tokens"`
	TotalCompletionTokens int                `json:"total_completion_tokens"`
	TotalEstimatedCost    float64            `json:"total_estimated_cost"`
	ByRole                []RoleUsageSummary `json:"by_role"`
	Recent                []TokenUsageRecord `json:"recent"`
}

type AutoTriggerHit struct {
	Type      string `json:"type"`       // rule, character, item, skill, hook
	ID        string `json:"id"`
	Label     string `json:"label"`
	MatchedBy string `json:"matched_by"` // keyword that triggered inclusion
}

type ContextPreview struct {
	ChapterID       string           `json:"chapter_id"`
	SystemPrompt    string           `json:"system_prompt"`
	UserContext     string           `json:"user_context"`
	CharCount       int              `json:"char_count"`
	EstimatedTokens int              `json:"estimated_tokens"`
	AutoTriggered   []AutoTriggerHit `json:"auto_triggered"`
	CategoryCounts  map[string]int   `json:"category_counts"`
}

// --- Topology Graph & Relations ---

type EntityRelation struct {
	ID         string `json:"id"`
	ProjectID  string `json:"project_id"`
	SourceType string `json:"source_type"` // character, item, skill, hook, timeline
	SourceID   string `json:"source_id"`
	TargetType string `json:"target_type"`
	TargetID   string `json:"target_id"`
	Label      string `json:"label"`
	Strength   int    `json:"strength"` // 1..5
	Notes      string `json:"notes"`
	UpdatedAt  string `json:"updated_at"`
}

type TopologyNode struct {
	ID       string `json:"id"`
	Type     string `json:"type"` // character, item, skill, hook, timeline
	Label    string `json:"label"`
	Subtitle string `json:"subtitle"`
	Status   string `json:"status"`
}

type TopologyEdge struct {
	ID       string `json:"id"`
	SourceID string `json:"source_id"`
	TargetID string `json:"target_id"`
	Label    string `json:"label"`
	Strength int    `json:"strength"`
	Notes    string `json:"notes"`
	Inferred bool   `json:"inferred"`
}

type TopologyGraph struct {
	Nodes []TopologyNode `json:"nodes"`
	Edges []TopologyEdge `json:"edges"`
}

// --- Immersive Walk / Interview / Timeline Simulation ---

type WalkMessage struct {
	Role      string `json:"role"` // user, assistant
	Content   string `json:"content"`
	CreatedAt string `json:"created_at"`
}

type WalkHarvestResult struct {
	ChapterMemo    string           `json:"chapter_memo"`
	WorldRules     []WorldRule      `json:"world_rules"`
	Characters     []Character      `json:"characters"`
	Items          []Item           `json:"items"`
	Skills         []Skill          `json:"skills"`
	TimelineEvents []TimelineEvent  `json:"timeline_events"`
	PlotHooks      []PlotHook       `json:"plot_hooks"`
	Relations      []EntityRelation `json:"relations"`
}

type WalkOOCLogEntry struct {
	Turn        int    `json:"turn"`
	Delta       int    `json:"delta"`
	Reason      string `json:"reason"`
	NPCReaction string `json:"npc_reaction"`
	CreatedAt   string `json:"created_at"`
}

type WalkQuestOverride struct {
	Title  string `json:"title"`
	Status string `json:"status"` // active, harder, failed, completed
	Note   string `json:"note"`
}

type WalkNPCAwakening struct {
	Name   string `json:"name"`
	Status string `json:"status"` // suspicious, hostile, defiant, shifted
	Note   string `json:"note"`
}

type WalkSessionState struct {
	OOCCount       int                          `json:"ooc_count"`
	MaxOOC         int                          `json:"max_ooc"`
	OOCLogs        []WalkOOCLogEntry            `json:"ooc_logs"`
	ItemDeltas     map[string]int               `json:"item_deltas"`
	QuestOverrides map[string]WalkQuestOverride `json:"quest_overrides"`
	NPCAwakenings  []WalkNPCAwakening           `json:"npc_awakenings"`
}

type WalkSession struct {
	ID               string             `json:"id"`
	ProjectID        string             `json:"project_id"`
	ChapterID        string             `json:"chapter_id"`
	Mode             string             `json:"mode"`      // roleplay, timeline, interview
	RuleMode         string             `json:"rule_mode"` // strict_ooc, free
	Persona          string             `json:"persona"`
	AnchorTimelineID string             `json:"anchor_timeline_id"`
	Title            string             `json:"title"`
	Messages         []WalkMessage      `json:"messages"`
	Harvest          *WalkHarvestResult `json:"harvest"`
	State            WalkSessionState   `json:"state"`
	CreatedAt        string             `json:"created_at"`
	UpdatedAt        string             `json:"updated_at"`
}

type WalkContextItem struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Category    string `json:"category"`
	Grade       string `json:"grade"`
	Description string `json:"description"`
	Durability  string `json:"durability"` // consumable, durable
	Quantity    int    `json:"quantity"`
	Remaining   int    `json:"remaining"`
	Usable      bool   `json:"usable"`
	StatusLabel string `json:"status_label"`
	Reason      string `json:"reason"`
}

type WalkContextQuest struct {
	ID                    string `json:"id"`
	Title                 string `json:"title"`
	Premise               string `json:"premise"`
	PlantedChapter        int    `json:"planted_chapter"`
	ExpectedPayoffChapter int    `json:"expected_payoff_chapter"`
	ResolvedChapter       int    `json:"resolved_chapter"`
	Status                string `json:"status"` // active, overdue, harder, failed, completed, locked
	StatusLabel           string `json:"status_label"`
	Note                  string `json:"note"`
}

type WalkContextTie struct {
	Other string `json:"other"`
	Label string `json:"label"`
}

type WalkContextSnapshot struct {
	ChapterNumber  int                `json:"chapter_number"`
	ChapterTitle   string             `json:"chapter_title"`
	VolumeTitle    string             `json:"volume_title"`
	VolumeRange    string             `json:"volume_range"`
	MainlineGoal   string             `json:"mainline_goal"`
	ChapterOutline string             `json:"chapter_outline"`
	Persona        *Character         `json:"persona"`
	Items          []WalkContextItem  `json:"items"`
	Skills         []Skill            `json:"skills"`
	Quests         []WalkContextQuest `json:"quests"`
	Ties           []WalkContextTie   `json:"ties"`
	Storylines     []Storyline        `json:"storylines"`
	OOCState       WalkSessionState   `json:"ooc_state"`
}

// --- Style Cloner & Project Backup ---

type StyleMetrics struct {
	CharCount      int     `json:"char_count"`
	ParagraphCount int     `json:"paragraph_count"`
	AvgSentenceLen float64 `json:"avg_sentence_len"`
	DialogueRatio  float64 `json:"dialogue_ratio"`
	ShortParaRatio float64 `json:"short_para_ratio"`
}

type StyleCloneResult struct {
	Tone                string       `json:"tone"`
	StyleGuide          string       `json:"style_guide"`
	Prohibitions        string       `json:"prohibitions"`
	VoiceSummary        string       `json:"voice_summary"`
	SignatureTechniques []string     `json:"signature_techniques"`
	Metrics             StyleMetrics `json:"metrics"`
}

type ProjectBackup struct {
	Project        Project         `json:"project"`
	WorldRules     []WorldRule     `json:"world_rules"`
	Characters     []Character     `json:"characters"`
	Items          []Item          `json:"items"`
	Skills         []Skill         `json:"skills"`
	TimelineEvents []TimelineEvent `json:"timeline_events"`
	PlotHooks      []PlotHook      `json:"plot_hooks"`
	Volumes        []Volume        `json:"volumes"`
	Chapters       []Chapter       `json:"chapters"`
}

// --- Multi-Variant Drafting, Book Deconstructor & Pacing Curve ---

type DraftVariant struct {
	Index         int     `json:"index"`
	Label         string  `json:"label"`
	Angle         string  `json:"angle"`
	Content       string  `json:"content"`
	WordCount     int     `json:"word_count"`
	DialogueRatio float64 `json:"dialogue_ratio"`
}

type DeconstructBlueprint struct {
	ChapterOffset int    `json:"chapter_offset"`
	Title         string `json:"title"`
	Outline       string `json:"outline"`
	HookFormula   string `json:"hook_formula"`
	TargetTension int    `json:"target_tension"`
}

type DeconstructVolumeTemplate struct {
	Title              string `json:"title"`
	Summary            string `json:"summary"`
	IrreversibleChange string `json:"irreversible_change"`
}

type BookDeconstructResult struct {
	GenreFormula        string                    `json:"genre_formula"`
	GoldenThree         []string                  `json:"golden_three"`
	CliffhangerPatterns []string                  `json:"cliffhanger_patterns"`
	PacingRhythm        string                    `json:"pacing_rhythm"`
	CharacterRoles      []string                  `json:"character_roles"`
	VolumeTemplate      DeconstructVolumeTemplate `json:"volume_template"`
	ChapterBlueprints   []DeconstructBlueprint    `json:"chapter_blueprints"`
	Metrics             StyleMetrics              `json:"metrics"`
}

type ChapterPacingPoint struct {
	ChapterID       string  `json:"chapter_id"`
	ChapterNumber   int     `json:"chapter_number"`
	Title           string  `json:"title"`
	Status          string  `json:"status"`
	WordCount       int     `json:"word_count"`
	DialogueRatio   float64 `json:"dialogue_ratio"`
	ShortParaRatio  float64 `json:"short_para_ratio"`
	TensionScore    int     `json:"tension_score"`    // 0..100
	EmotionPolarity int     `json:"emotion_polarity"` // -100..+100
	HookPlanted     int     `json:"hook_planted"`
	HookResolved    int     `json:"hook_resolved"`
	FlatWarning     bool    `json:"flat_warning"`
}

// --- Floating AI Bible Assistant ---

type BibleMention struct {
	Scope    string `json:"scope"`     // global, rules, characters, timeline, items, skills, hooks
	EntityID string `json:"entity_id"` // optional specific entity id
	Label    string `json:"label"`
}

type BibleChatMessage struct {
	Role    string `json:"role"` // user, assistant
	Content string `json:"content"`
}

type BibleChatRequest struct {
	Message    string             `json:"message"`
	Mentions   []BibleMention     `json:"mentions"`
	History    []BibleChatMessage `json:"history"`
	ProviderID string             `json:"provider_id,omitempty"`
	Model      string             `json:"model,omitempty"`
}

type BiblePatch struct {
	WorldRulesCreate []WorldRule     `json:"world_rules_create,omitempty"`
	WorldRulesUpdate []WorldRule     `json:"world_rules_update,omitempty"`
	WorldRulesDelete []string        `json:"world_rules_delete,omitempty"`
	CharactersCreate []Character     `json:"characters_create,omitempty"`
	CharactersUpdate []Character     `json:"characters_update,omitempty"`
	CharactersDelete []string        `json:"characters_delete,omitempty"`
	ItemsCreate      []Item          `json:"items_create,omitempty"`
	ItemsUpdate      []Item          `json:"items_update,omitempty"`
	ItemsDelete      []string        `json:"items_delete,omitempty"`
	SkillsCreate     []Skill         `json:"skills_create,omitempty"`
	SkillsUpdate     []Skill         `json:"skills_update,omitempty"`
	SkillsDelete     []string        `json:"skills_delete,omitempty"`
	TimelineCreate   []TimelineEvent `json:"timeline_create,omitempty"`
	TimelineUpdate   []TimelineEvent `json:"timeline_update,omitempty"`
	TimelineDelete   []string        `json:"timeline_delete,omitempty"`
	HooksCreate      []PlotHook      `json:"hooks_create,omitempty"`
	HooksUpdate      []PlotHook      `json:"hooks_update,omitempty"`
	HooksDelete      []string        `json:"hooks_delete,omitempty"`
}

func (p *BiblePatch) Counts() (created, updated, deleted int) {
	if p == nil {
		return 0, 0, 0
	}
	created = len(p.WorldRulesCreate) + len(p.CharactersCreate) + len(p.ItemsCreate) +
		len(p.SkillsCreate) + len(p.TimelineCreate) + len(p.HooksCreate)
	updated = len(p.WorldRulesUpdate) + len(p.CharactersUpdate) + len(p.ItemsUpdate) +
		len(p.SkillsUpdate) + len(p.TimelineUpdate) + len(p.HooksUpdate)
	deleted = len(p.WorldRulesDelete) + len(p.CharactersDelete) + len(p.ItemsDelete) +
		len(p.SkillsDelete) + len(p.TimelineDelete) + len(p.HooksDelete)
	return created, updated, deleted
}

func (p *BiblePatch) IsEmpty() bool {
	c, u, d := p.Counts()
	return c == 0 && u == 0 && d == 0
}

type BibleChatResult struct {
	Reply   string      `json:"reply"`
	Patch   *BiblePatch `json:"patch,omitempty"`
	Batches int         `json:"batches"`
}

type BiblePatchApplyResult struct {
	Applied  bool     `json:"applied"`
	Created  int      `json:"created"`
	Updated  int      `json:"updated"`
	Deleted  int      `json:"deleted"`
	Warnings []string `json:"warnings"`
}

type AutopilotJob struct {
	ID                   string   `json:"id"`
	ProjectID            string   `json:"project_id"`
	Status               string   `json:"status"`
	RequestJSON          string   `json:"-"`
	Total                int      `json:"total"`
	Completed            int      `json:"completed"`
	CurrentChapterID     string   `json:"current_chapter_id"`
	CurrentChapterNumber int      `json:"current_chapter_number"`
	CurrentStage         string   `json:"current_stage"`
	CompletedIDs         []string `json:"completed_ids"`
	PausedChapterID      string   `json:"paused_chapter_id"`
	PauseReason          string   `json:"pause_reason"`
	ErrorMessage         string   `json:"error_message"`
	Logs                 []string `json:"logs"`
	LivePreview          string   `json:"live_preview,omitempty"`
	CreatedAt            string   `json:"created_at"`
	UpdatedAt            string   `json:"updated_at"`
}

