import type {
  ArchitectDraft,
  AutopilotJob,
  AutopilotJobRequest,
  BiblePatch,
  BiblePatchApplyResult,
  BookDeconstructResult,
  Chapter,
  ChapterPacingPoint,
  ChapterRevision,
  Character,
  ContextPreview,
  DraftVariant,
  EntityRelation,
  Item,
  LLMProvider,
  ManuscriptImportResult,
  PlotHook,
  Project,
  PromptTemplateInfo,
  RoleRoute,
  SearchHit,
  Skill,
  StateDiff,
  StateSnapshot,
  Storyline,
  StyleCloneResult,
  TimelineEvent,
  TopologyGraph,
  UsageStats,
  Volume,
  WalkContextSnapshot,
  WalkHarvestResult,
  WalkRuleMode,
  WalkSession,
  WorldRule,
} from "./types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error) msg = parsed.error;
    } catch {
      // keep raw text
    }
    throw new Error(msg || `HTTP ${res.status}`);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

export async function postSSE<T = Chapter>(
  url: string,
  body: unknown,
  handlers: {
    onDelta: (text: string) => void;
    onThinking?: (text: string) => void;
    onEvent?: (eventName: string, payload: unknown) => void;
    onDone: (result: T) => void;
    onError: (msg: string) => void;
  },
  signal?: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if ((err as Error)?.name === "AbortError") {
      handlers.onError("已停止生成");
      return;
    }
    handlers.onError((err as Error)?.message || "网络请求失败");
    return;
  }
  if (!res.ok || !res.body) {
    const errText = await res.text();
    handlers.onError(errText || `HTTP ${res.status}`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const dispatchBlock = (block: string) => {
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      const trimmed = line.trimEnd();
      if (trimmed.startsWith("event:")) {
        eventName = trimmed.slice(6).trim();
      } else if (trimmed.startsWith("data:")) {
        dataLines.push(trimmed.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const raw = dataLines.join("\n");
    try {
      const parsed = JSON.parse(raw);
      if (eventName === "delta") {
        handlers.onDelta(parsed.text ?? "");
        handlers.onEvent?.(eventName, parsed);
      } else if (eventName === "thinking") {
        handlers.onThinking?.(parsed.text ?? "");
        handlers.onEvent?.(eventName, parsed);
      } else if (eventName === "done") handlers.onDone(parsed as T);
      else if (eventName === "error") handlers.onError(parsed.error ?? "stream error");
      else handlers.onEvent?.(eventName, parsed);
    } catch {
      // ignore malformed chunk
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        if (block.trim()) dispatchBlock(block);
      }
    }
    if (buffer.trim()) dispatchBlock(buffer);
  } catch (err) {
    if ((err as Error)?.name === "AbortError") {
      handlers.onError("已停止生成");
      return;
    }
    handlers.onError((err as Error)?.message || "流式读取中断");
  }
}

export const api = {
  // Projects
  listProjects: () => request<Project[]>("/api/projects"),
  seedDemoProject: () => request<Project>("/api/projects/seed-demo", { method: "POST", body: "{}" }),
  aiProjectIdeate: (data: Partial<Project> & { idea?: string }) =>
    request<Partial<Project>>("/api/projects/ai/ideate", { method: "POST", body: JSON.stringify(data) }),
  createProject: (data: Partial<Project>) =>
    request<Project>("/api/projects", { method: "POST", body: JSON.stringify(data) }),
  updateProject: (id: string, data: Partial<Project>) =>
    request<Project>(`/api/projects/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteProject: (id: string) =>
    request<{ deleted: boolean }>(`/api/projects/${id}`, { method: "DELETE" }),

  // Bible
  listRules: (pid: string) => request<WorldRule[]>(`/api/projects/${pid}/rules`),
  createRule: (pid: string, data: Partial<WorldRule>) =>
    request<WorldRule>(`/api/projects/${pid}/rules`, { method: "POST", body: JSON.stringify(data) }),
  updateRule: (id: string, data: Partial<WorldRule>) =>
    request<WorldRule>(`/api/rules/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteRule: (id: string) =>
    request<{ deleted: boolean }>(`/api/rules/${id}`, { method: "DELETE" }),

  listCharacters: (pid: string) => request<Character[]>(`/api/projects/${pid}/characters`),
  createCharacter: (pid: string, data: Partial<Character>) =>
    request<Character>(`/api/projects/${pid}/characters`, { method: "POST", body: JSON.stringify(data) }),
  updateCharacter: (id: string, data: Partial<Character>) =>
    request<Character>(`/api/characters/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteCharacter: (id: string) =>
    request<{ deleted: boolean }>(`/api/characters/${id}`, { method: "DELETE" }),

  listItems: (pid: string) => request<Item[]>(`/api/projects/${pid}/items`),
  createItem: (pid: string, data: Partial<Item>) =>
    request<Item>(`/api/projects/${pid}/items`, { method: "POST", body: JSON.stringify(data) }),
  updateItem: (id: string, data: Partial<Item>) =>
    request<Item>(`/api/items/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteItem: (id: string) =>
    request<{ deleted: boolean }>(`/api/items/${id}`, { method: "DELETE" }),

  listSkills: (pid: string) => request<Skill[]>(`/api/projects/${pid}/skills`),
  createSkill: (pid: string, data: Partial<Skill>) =>
    request<Skill>(`/api/projects/${pid}/skills`, { method: "POST", body: JSON.stringify(data) }),
  updateSkill: (id: string, data: Partial<Skill>) =>
    request<Skill>(`/api/skills/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteSkill: (id: string) =>
    request<{ deleted: boolean }>(`/api/skills/${id}`, { method: "DELETE" }),

  listTimeline: (pid: string) => request<TimelineEvent[]>(`/api/projects/${pid}/timeline`),
  createTimeline: (pid: string, data: Partial<TimelineEvent>) =>
    request<TimelineEvent>(`/api/projects/${pid}/timeline`, { method: "POST", body: JSON.stringify(data) }),
  updateTimeline: (id: string, data: Partial<TimelineEvent>) =>
    request<TimelineEvent>(`/api/timeline/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteTimeline: (id: string) =>
    request<{ deleted: boolean }>(`/api/timeline/${id}`, { method: "DELETE" }),

  listHooks: (pid: string) => request<PlotHook[]>(`/api/projects/${pid}/hooks`),
  createHook: (pid: string, data: Partial<PlotHook>) =>
    request<PlotHook>(`/api/projects/${pid}/hooks`, { method: "POST", body: JSON.stringify(data) }),
  updateHook: (id: string, data: Partial<PlotHook>) =>
    request<PlotHook>(`/api/hooks/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteHook: (id: string) =>
    request<{ deleted: boolean }>(`/api/hooks/${id}`, { method: "DELETE" }),

  listStorylines: (pid: string) => request<Storyline[]>(`/api/projects/${pid}/storylines`),
  createStoryline: (pid: string, data: Partial<Storyline>) =>
    request<Storyline>(`/api/projects/${pid}/storylines`, { method: "POST", body: JSON.stringify(data) }),
  updateStoryline: (id: string, data: Partial<Storyline>) =>
    request<Storyline>(`/api/storylines/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteStoryline: (id: string) =>
    request<{ deleted: boolean }>(`/api/storylines/${id}`, { method: "DELETE" }),

  // Volumes & Chapters
  listVolumes: (pid: string) => request<Volume[]>(`/api/projects/${pid}/volumes`),
  createVolume: (pid: string, data: Partial<Volume>) =>
    request<Volume>(`/api/projects/${pid}/volumes`, { method: "POST", body: JSON.stringify(data) }),
  updateVolume: (id: string, data: Partial<Volume>) =>
    request<Volume>(`/api/volumes/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteVolume: (id: string) =>
    request<{ deleted: boolean }>(`/api/volumes/${id}`, { method: "DELETE" }),

  listChapters: (pid: string) => request<Chapter[]>(`/api/projects/${pid}/chapters`),
  createChapter: (pid: string, data: Partial<Chapter>) =>
    request<Chapter>(`/api/projects/${pid}/chapters`, { method: "POST", body: JSON.stringify(data) }),
  getChapter: (id: string) => request<Chapter>(`/api/chapters/${id}`),
  updateChapter: (id: string, data: Partial<Chapter>) =>
    request<Chapter>(`/api/chapters/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteChapter: (id: string) =>
    request<{ deleted: boolean }>(`/api/chapters/${id}`, { method: "DELETE" }),

  listRevisions: (cid: string) => request<ChapterRevision[]>(`/api/chapters/${cid}/revisions`),
  restoreRevision: (cid: string, revId: string) =>
    request<Chapter>(`/api/chapters/${cid}/revisions/${revId}/restore`, { method: "POST" }),
  listSnapshots: (pid: string) => request<StateSnapshot[]>(`/api/projects/${pid}/snapshots`),
  searchChapters: (pid: string, q: string) =>
    request<SearchHit[]>(`/api/projects/${pid}/search?q=${encodeURIComponent(q)}`),
  previewContext: (cid: string, q = "") =>
    request<ContextPreview>(`/api/chapters/${cid}/context?q=${encodeURIComponent(q)}`),

  // AI
  aiArchitect: (pid: string, brief: string) =>
    request<ArchitectDraft>(`/api/projects/${pid}/ai/architect`, { method: "POST", body: JSON.stringify({ brief }) }),
  aiArchitectApply: (pid: string, draft: ArchitectDraft) =>
    request<{ applied: boolean }>(`/api/projects/${pid}/ai/architect/apply`, {
      method: "POST",
      body: JSON.stringify(draft),
    }),
  aiPlan: (cid: string, instruction: string, search_query = "") =>
    request<Chapter>(`/api/chapters/${cid}/ai/plan`, {
      method: "POST",
      body: JSON.stringify({ instruction, search_query }),
    }),
  aiAudit: (cid: string, search_query = "") =>
    request<Chapter>(`/api/chapters/${cid}/ai/audit`, {
      method: "POST",
      body: JSON.stringify({ search_query }),
    }),
  aiSurgicalFix: (cid: string, payload: { finding_codes: string[]; instruction?: string }) =>
    request<Chapter>(`/api/chapters/${cid}/ai/surgical-fix`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  aiSettle: (cid: string) =>
    request<Chapter>(`/api/chapters/${cid}/ai/settle`, { method: "POST", body: "{}" }),
  commitChapter: (cid: string, diff: StateDiff) =>
    request<{ chapter: Chapter; warnings: string[] }>(`/api/chapters/${cid}/commit`, {
      method: "POST",
      body: JSON.stringify(diff),
    }),

  // Settings
  listProviders: () => request<LLMProvider[]>("/api/providers"),
  createProvider: (data: Partial<LLMProvider>) =>
    request<LLMProvider>("/api/providers", { method: "POST", body: JSON.stringify(data) }),
  updateProvider: (id: string, data: Partial<LLMProvider>) =>
    request<LLMProvider>(`/api/providers/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteProvider: (id: string) =>
    request<{ deleted: boolean }>(`/api/providers/${id}`, { method: "DELETE" }),
  testProvider: (id: string, model = "") =>
    request<{ ok: string; reply: string }>(`/api/providers/${id}/test`, {
      method: "POST",
      body: JSON.stringify({ model }),
    }),
  syncProviderModels: (id: string) =>
    request<LLMProvider>(`/api/providers/${id}/sync-models`, { method: "POST", body: "{}" }),

  // Topology & Relations
  getTopology: (pid: string) => request<TopologyGraph>(`/api/projects/${pid}/topology`),
  createRelation: (pid: string, data: Partial<EntityRelation>) =>
    request<EntityRelation>(`/api/projects/${pid}/relations`, { method: "POST", body: JSON.stringify(data) }),
  updateRelation: (id: string, data: Partial<EntityRelation>) =>
    request<EntityRelation>(`/api/relations/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteRelation: (id: string) =>
    request<{ deleted: boolean }>(`/api/relations/${id}`, { method: "DELETE" }),
  aiMineRelations: (pid: string) =>
    request<EntityRelation[]>(`/api/projects/${pid}/ai/relations`, { method: "POST", body: "{}" }),

  // Immersive Walk
  listWalks: (pid: string) => request<WalkSession[]>(`/api/projects/${pid}/walk`),
  createWalk: (pid: string, data: Partial<WalkSession>) =>
    request<WalkSession>(`/api/projects/${pid}/walk`, { method: "POST", body: JSON.stringify(data) }),
  getWalk: (id: string) => request<WalkSession>(`/api/walk/${id}`),
  getWalkContext: (pid: string, q?: { chapter_id?: string; persona?: string; session_id?: string }) => {
    const params = new URLSearchParams();
    if (q?.chapter_id) params.set("chapter_id", q.chapter_id);
    if (q?.persona) params.set("persona", q.persona);
    if (q?.session_id) params.set("session_id", q.session_id);
    const qs = params.toString();
    return request<WalkContextSnapshot>(`/api/projects/${pid}/walk-context${qs ? `?${qs}` : ""}`);
  },
  setWalkRuleMode: (id: string, rule_mode: WalkRuleMode) =>
    request<WalkSession>(`/api/walk/${id}/mode`, {
      method: "PUT",
      body: JSON.stringify({ rule_mode }),
    }),
  deleteWalk: (id: string) => request<{ deleted: boolean }>(`/api/walk/${id}`, { method: "DELETE" }),
  rewindWalk: (id: string) => request<WalkSession>(`/api/walk/${id}/rewind`, { method: "POST", body: "{}" }),
  harvestWalk: (id: string) => request<WalkSession>(`/api/walk/${id}/harvest`, { method: "POST", body: "{}" }),
  applyWalkHarvest: (
    id: string,
    payload: {
      chapter_id?: string;
      chapter_title?: string;
      apply_bible: boolean;
      apply_memo: boolean;
      harvest?: WalkHarvestResult | null;
    },
  ) =>
    request<{ applied_bible: boolean; chapter: Chapter | null }>(`/api/walk/${id}/apply`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listRoutes: () => request<RoleRoute[]>("/api/routes"),
  saveRoutes: (routes: RoleRoute[]) =>
    request<RoleRoute[]>("/api/routes", { method: "PUT", body: JSON.stringify(routes) }),

  listPrompts: () => request<PromptTemplateInfo[]>("/api/prompts"),
  setPrompt: (role: string, custom_prompt: string) =>
    request<PromptTemplateInfo[]>(`/api/prompts/${role}`, {
      method: "PUT",
      body: JSON.stringify({ custom_prompt }),
    }),
  resetPrompt: (role: string) =>
    request<PromptTemplateInfo[]>(`/api/prompts/${role}`, { method: "DELETE" }),

  getUsage: (projectId = "") =>
    request<UsageStats>(`/api/usage${projectId ? `?project_id=${encodeURIComponent(projectId)}` : ""}`),

  // Productivity & Clone / Import / Variants / Deconstruct / Pacing
  aiStyleClone: (pid: string, samples: string) =>
    request<StyleCloneResult>(`/api/projects/${pid}/ai/style-clone`, {
      method: "POST",
      body: JSON.stringify({ samples }),
    }),
  aiDraftVariants: (
    cid: string,
    payload: { instruction?: string; search_query?: string; count?: number; angles?: string[] },
  ) =>
    request<DraftVariant[]>(`/api/chapters/${cid}/ai/variants`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  aiDeconstruct: (pid: string, samples: string, target_chapters = 4) =>
    request<BookDeconstructResult>(`/api/projects/${pid}/ai/deconstruct`, {
      method: "POST",
      body: JSON.stringify({ samples, target_chapters }),
    }),
  applyDeconstruct: (pid: string, result: BookDeconstructResult) =>
    request<{ volume: Volume; chapters: Chapter[] }>(`/api/projects/${pid}/ai/deconstruct/apply`, {
      method: "POST",
      body: JSON.stringify(result),
    }),
  aiBibleChatApply: (pid: string, patch: BiblePatch) =>
    request<BiblePatchApplyResult>(`/api/projects/${pid}/ai/bible-chat/apply`, {
      method: "POST",
      body: JSON.stringify(patch),
    }),
  getProjectPacing: (pid: string) => request<ChapterPacingPoint[]>(`/api/projects/${pid}/pacing`),
  importManuscript: (
    pid: string,
    payload: { text: string; volume_id?: string; mark_committed?: boolean },
  ) =>
    request<ManuscriptImportResult>(`/api/projects/${pid}/import-manuscript`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  importProjectJSON: (backup: unknown) =>
    request<Project>("/api/projects/import-json", {
      method: "POST",
      body: JSON.stringify(backup),
    }),

  listAutopilotJobs: (pid: string) => request<AutopilotJob[]>(`/api/projects/${pid}/autopilot/jobs`),
  startAutopilotJob: (pid: string, req: AutopilotJobRequest) =>
    request<AutopilotJob>(`/api/projects/${pid}/autopilot/jobs`, {
      method: "POST",
      body: JSON.stringify(req),
    }),
  cancelAutopilotJob: (jobId: string) =>
    request<AutopilotJob>(`/api/autopilot/jobs/${jobId}/cancel`, { method: "POST" }),
  resumeAutopilotJob: (jobId: string) =>
    request<AutopilotJob>(`/api/autopilot/jobs/${jobId}/resume`, { method: "POST" }),
};
