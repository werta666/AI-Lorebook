export interface Project {
  id: string;
  title: string;
  genre: string;
  tone: string;
  pov: string;
  target_words: number;
  prohibitions: string;
  style_guide: string;
  brief: string;
  created_at: string;
  updated_at: string;
}

export interface WorldRule {
  id: string;
  project_id: string;
  category: string;
  title: string;
  content: string;
  priority: number;
  tags: string[];
  updated_at: string;
}

export interface Character {
  id: string;
  project_id: string;
  name: string;
  aliases: string[];
  role: string;
  faction: string;
  personality: string;
  motivation: string;
  voice_style: string;
  status: string;
  location: string;
  power_level: string;
  knowledge: string;
  notes: string;
  updated_at: string;
}

export interface Item {
  id: string;
  project_id: string;
  name: string;
  category: string;
  grade: string;
  description: string;
  owner_character_id: string;
  location: string;
  quantity: number;
  status: string;
  updated_at: string;
}

export interface Skill {
  id: string;
  project_id: string;
  name: string;
  category: string;
  owner_character_id: string;
  description: string;
  prerequisites: string;
  cost_cooldown: string;
  proficiency: string;
  updated_at: string;
}

export interface TimelineEvent {
  id: string;
  project_id: string;
  story_time: string;
  sort_order: number;
  title: string;
  description: string;
  location: string;
  chapter_id: string;
  character_ids: string[];
  causal_parent_id: string;
  updated_at: string;
}

export interface PlotHook {
  id: string;
  project_id: string;
  title: string;
  premise: string;
  payoff_timing: string;
  status: string;
  planted_chapter: number;
  last_advanced_chapter: number;
  expected_payoff_chapter: number;
  resolved_chapter: number;
  related_entities: string[];
  notes: string;
  updated_at: string;
}

export interface Volume {
  id: string;
  project_id: string;
  sort_order: number;
  title: string;
  summary: string;
  end_state: string;
  irreversible_change: string;
  created_at: string;
}

export interface BoundEntities {
  character_ids: string[];
  item_ids: string[];
  skill_ids: string[];
  hook_ids: string[];
  rule_ids: string[];
}

export interface AuditFinding {
  code: string;
  dimension: string;
  severity: "blocking" | "warning" | "note";
  scope: "local" | "structural";
  line_start: number;
  line_end: number;
  quote: string;
  conflict_ref: string;
  reason: string;
  suggestion: string;
}

export interface AuditReport {
  summary: string;
  findings: AuditFinding[];
}

export interface CharacterUpdate {
  id: string;
  name?: string;
  status?: string | null;
  location?: string | null;
  power_level?: string | null;
  knowledge?: string | null;
  notes?: string | null;
}

export interface ItemUpdate {
  id: string;
  name?: string;
  owner_character_id?: string | null;
  location?: string | null;
  quantity?: number | null;
  status?: string | null;
}

export interface SkillUpdate {
  id: string;
  name?: string;
  owner_character_id?: string | null;
  proficiency?: string | null;
  description?: string | null;
}

export interface HookUpdate {
  id: string;
  title?: string;
  status?: string | null;
  notes?: string | null;
}

export interface StorylineUpdate {
  id: string;
  title?: string;
  completed_beats?: string[];
  current_state?: string | null;
  status?: "active" | "paused" | "completed" | string | null;
}

export interface NewTimelineEvent {
  story_time: string;
  title: string;
  description: string;
  location: string;
  character_ids: string[];
  causal_parent_id: string;
}

export interface StateDiff {
  chapter_summary: string;
  character_updates: CharacterUpdate[];
  new_characters: Partial<Character>[];
  item_updates: ItemUpdate[];
  new_items: Partial<Item>[];
  skill_updates: SkillUpdate[];
  new_skills: Partial<Skill>[];
  timeline_events: NewTimelineEvent[];
  hook_updates: HookUpdate[];
  new_hooks: Partial<PlotHook>[];
  storyline_updates?: StorylineUpdate[];
}

export interface Chapter {
  id: string;
  project_id: string;
  volume_id: string;
  chapter_number: number;
  title: string;
  outline: string;
  memo: string;
  draft_content: string;
  canon_content: string;
  summary: string;
  word_count: number;
  status: string;
  bound_entities: BoundEntities;
  audit_report: AuditReport | null;
  pending_diff: StateDiff | null;
  updated_at: string;
}

export interface ChapterRevision {
  id: string;
  chapter_id: string;
  kind: string;
  content: string;
  word_count: number;
  note: string;
  created_at: string;
}

export interface StateSnapshot {
  id: string;
  project_id: string;
  chapter_id: string;
  chapter_number: number;
  snapshot_json: string;
  created_at: string;
}

export interface SearchHit {
  chapter_id: string;
  title: string;
  snippet: string;
  score?: number;
  match_mode?: "exact" | "entity_alias" | "hybrid_semantic" | string;
}

export interface ArchitectDraft {
  world_rules: Partial<WorldRule>[];
  characters: Partial<Character>[];
  items: Partial<Item>[];
  skills: Partial<Skill>[];
  timeline_events: Partial<TimelineEvent>[];
  plot_hooks: Partial<PlotHook>[];
  volumes: Partial<Volume>[];
}

export interface LLMProvider {
  id: string;
  name: string;
  api_format: "openai_chat" | "anthropic_messages";
  base_url: string;
  api_key: string;
  models: string[];
  is_default: boolean;
  created_at: string;
}

export interface RoleRoute {
  role: string;
  provider_id: string;
  model: string;
  temperature: number;
  max_tokens: number;
  input_price_per_1m: number;
  output_price_per_1m: number;
}

export interface PromptTemplateInfo {
  role: string;
  title: string;
  description: string;
  sources: string;
  default_prompt: string;
  custom_prompt: string;
  active_prompt: string;
  is_customized: boolean;
  updated_at: string;
}

export interface UsageStats {
  total_calls: number;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_estimated_cost: number;
  by_role: {
    role: string;
    calls: number;
    prompt_tokens: number;
    completion_tokens: number;
    estimated_cost: number;
  }[];
  recent: {
    id: string;
    role: string;
    model: string;
    prompt_tokens: number;
    completion_tokens: number;
    estimated_cost: number;
    created_at: string;
  }[];
}

export interface AutoTriggerHit {
  type: string;
  id: string;
  label: string;
  matched_by: string;
}

export interface ContextPreview {
  chapter_id: string;
  system_prompt: string;
  user_context: string;
  char_count: number;
  estimated_tokens?: number;
  auto_triggered?: AutoTriggerHit[];
  category_counts?: Record<string, number>;
}

export type EntityType = "character" | "item" | "skill" | "hook" | "timeline";

export interface EntityRelation {
  id: string;
  project_id: string;
  source_type: EntityType;
  source_id: string;
  target_type: EntityType;
  target_id: string;
  label: string;
  strength: number;
  notes: string;
  updated_at: string;
}

export interface TopologyNode {
  id: string;
  type: EntityType;
  label: string;
  subtitle: string;
  status: string;
}

export interface TopologyEdge {
  id: string;
  source_id: string;
  target_id: string;
  label: string;
  strength: number;
  notes: string;
  inferred: boolean;
}

export interface TopologyGraph {
  nodes: TopologyNode[];
  edges: TopologyEdge[];
}

export type WalkMode = "roleplay" | "timeline" | "interview";
export type WalkRuleMode = "strict_ooc" | "free";

export interface WalkMessage {
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export interface WalkOOCLogEntry {
  turn: number;
  delta: number;
  reason: string;
  npc_reaction?: string;
  created_at?: string;
}

export interface WalkQuestOverride {
  title: string;
  status: "active" | "harder" | "failed" | "completed" | string;
  note?: string;
}

export interface WalkNPCAwakening {
  name: string;
  status: string;
  note?: string;
}

export interface WalkSessionState {
  ooc_count: number;
  max_ooc: number;
  ooc_logs?: WalkOOCLogEntry[];
  item_deltas?: Record<string, number>;
  quest_overrides?: Record<string, WalkQuestOverride>;
  npc_awakenings?: WalkNPCAwakening[];
}

export interface WalkHarvestResult {
  chapter_memo: string;
  world_rules: Partial<WorldRule>[];
  characters: Partial<Character>[];
  items: Partial<Item>[];
  skills: Partial<Skill>[];
  timeline_events: Partial<TimelineEvent>[];
  plot_hooks: Partial<PlotHook>[];
  relations: Partial<EntityRelation>[];
}

export interface WalkSession {
  id: string;
  project_id: string;
  chapter_id: string;
  mode: WalkMode;
  rule_mode: WalkRuleMode;
  persona: string;
  anchor_timeline_id: string;
  title: string;
  messages: WalkMessage[];
  state?: WalkSessionState;
  harvest: WalkHarvestResult | null;
  created_at: string;
  updated_at: string;
}

export interface WalkContextItem {
  id: string;
  name: string;
  category: string;
  grade: string;
  description: string;
  durability: "consumable" | "durable";
  quantity: number;
  remaining: number;
  usable: boolean;
  status_label: string;
  reason: string;
}

export interface WalkContextQuest {
  id: string;
  title: string;
  premise: string;
  planted_chapter: number;
  expected_payoff_chapter: number;
  resolved_chapter: number;
  status: "active" | "overdue" | "harder" | "failed" | "completed" | "locked" | string;
  status_label: string;
  note: string;
}

export interface WalkContextTie {
  other: string;
  label: string;
}

export interface StoryBeat {
  title: string;
  done: boolean;
  chapter_number?: number;
}

export interface Storyline {
  id: string;
  project_id: string;
  title: string;
  kind: "main" | "sub" | "character" | string;
  status: "active" | "paused" | "completed" | string;
  beats: StoryBeat[];
  progress: number;
  current_state: string;
  character_ids: string[];
  updated_at: string;
}

export interface WalkContextSnapshot {
  chapter_number: number;
  chapter_title: string;
  volume_title: string;
  volume_range: string;
  mainline_goal: string;
  chapter_outline: string;
  persona?: Character;
  items: WalkContextItem[];
  skills: Skill[];
  quests: WalkContextQuest[];
  storylines?: Storyline[];
  ties: WalkContextTie[];
  ooc_state: WalkSessionState;
}

export interface StyleMetrics {
  char_count: number;
  paragraph_count: number;
  avg_sentence_len: number;
  dialogue_ratio: number;
  short_para_ratio: number;
}

export interface StyleCloneResult {
  tone: string;
  style_guide: string;
  prohibitions: string;
  voice_summary: string;
  signature_techniques: string[];
  metrics: StyleMetrics;
}

export interface ManuscriptImportResult {
  imported: number;
  chapters: Chapter[];
}

export type AutopilotStage = "plan" | "write" | "audit" | "revise" | "settle";

export interface AutopilotStepEvent {
  chapter_id: string;
  chapter_number: number;
  title: string;
  stage: AutopilotStage;
  index: number;
  total: number;
}

export interface AutopilotChapterDoneEvent {
  chapter_id: string;
  chapter_number: number;
  title: string;
  word_count: number;
  status: string;
  warning_count: number;
  committed: boolean;
}

export interface AutopilotPausedEvent {
  chapter_id: string;
  chapter_number: number;
  title: string;
  blocking_count: number;
  findings: AuditFinding[];
  reason: string;
}

export interface AutopilotDoneEvent {
  total: number;
  completed: number;
  paused: boolean;
  paused_chapter_id?: string;
  pause_reason?: string;
}

export interface AutopilotJobRequest {
  chapter_ids: string[];
  target_count?: number;
  auto_roll_volume?: boolean;
  chapters_per_volume?: number;
  auto_fix_blocking: boolean;
  skip_ai_audit?: boolean;
  continue_on_residual?: boolean;
  auto_commit: boolean;
  force_replan: boolean;
  instruction: string;
}

export interface AutopilotJob {
  id: string;
  project_id: string;
  status: "running" | "paused" | "completed" | "failed" | "cancelled";
  total: number;
  completed: number;
  current_chapter_id: string;
  current_chapter_number: number;
  current_stage: AutopilotStage | "";
  completed_ids: string[];
  paused_chapter_id: string;
  pause_reason: string;
  error_message: string;
  logs: string[];
  live_preview?: string;
  created_at: string;
  updated_at: string;
}

export interface DraftVariant {
  index: number;
  label: string;
  angle: string;
  content: string;
  word_count: number;
  dialogue_ratio: number;
}

export interface DeconstructBlueprint {
  chapter_offset: number;
  title: string;
  outline: string;
  hook_formula: string;
  target_tension: number;
}

export interface DeconstructVolumeTemplate {
  title: string;
  summary: string;
  irreversible_change: string;
}

export interface BookDeconstructResult {
  genre_formula: string;
  golden_three: string[];
  cliffhanger_patterns: string[];
  pacing_rhythm: string;
  character_roles: string[];
  volume_template: DeconstructVolumeTemplate;
  chapter_blueprints: DeconstructBlueprint[];
  metrics: StyleMetrics;
}

export interface ChapterPacingPoint {
  chapter_id: string;
  chapter_number: number;
  title: string;
  status: string;
  word_count: number;
  dialogue_ratio: number;
  short_para_ratio: number;
  tension_score: number;
  emotion_polarity: number;
  hook_planted: number;
  hook_resolved: number;
  flat_warning: boolean;
}

export type BibleMentionScope =
  | "global"
  | "rules"
  | "characters"
  | "timeline"
  | "items"
  | "skills"
  | "hooks";

export interface BibleMention {
  scope: BibleMentionScope;
  entity_id?: string;
  label: string;
}

export interface BibleChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface BiblePatch {
  world_rules_create?: Partial<WorldRule>[];
  world_rules_update?: (Partial<WorldRule> & { id: string })[];
  world_rules_delete?: string[];
  characters_create?: Partial<Character>[];
  characters_update?: (Partial<Character> & { id: string })[];
  characters_delete?: string[];
  items_create?: Partial<Item>[];
  items_update?: (Partial<Item> & { id: string })[];
  items_delete?: string[];
  skills_create?: Partial<Skill>[];
  skills_update?: (Partial<Skill> & { id: string })[];
  skills_delete?: string[];
  timeline_create?: Partial<TimelineEvent>[];
  timeline_update?: (Partial<TimelineEvent> & { id: string })[];
  timeline_delete?: string[];
  hooks_create?: Partial<PlotHook>[];
  hooks_update?: (Partial<PlotHook> & { id: string })[];
  hooks_delete?: string[];
}

export interface BibleBatchProgress {
  batch: number;
  created: number;
  updated: number;
  deleted: number;
  has_more: boolean;
  progress_note: string;
}

export interface BibleChatResult {
  reply: string;
  patch?: BiblePatch | null;
  batches: number;
}

export interface BiblePatchApplyResult {
  applied: boolean;
  created: number;
  updated: number;
  deleted: number;
  warnings: string[];
}

