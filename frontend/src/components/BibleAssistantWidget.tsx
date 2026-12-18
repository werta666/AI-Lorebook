import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  Anchor,
  AtSign,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Globe,
  Headset,
  Loader2,
  Maximize2,
  Minimize2,
  Package,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { api, postSSE } from "../api/client";
import type {
  BibleBatchProgress,
  BibleChatMessage,
  BibleChatResult,
  BibleMention,
  BibleMentionScope,
  BiblePatch,
  Character,
  Item,
  LLMProvider,
  PlotHook,
  Project,
  RoleRoute,
  Skill,
  TimelineEvent,
  WorldRule,
} from "../api/types";
import { useAppStore } from "../store/useAppStore";

interface ChatBubble {
  id: string;
  role: "user" | "assistant";
  content: string;
  mentions?: BibleMention[];
  patch?: BiblePatch | null;
  batches?: number;
  patchStatus?: "pending" | "applying" | "applied" | "ignored";
  applySummary?: string;
}

interface MentionCandidate {
  key: string;
  scope: BibleMentionScope;
  entity_id?: string;
  label: string;
  badge: string;
  subtitle: string;
  isCategory?: boolean;
  count?: number;
}

interface PatchRow {
  op: "create" | "update" | "delete";
  scopeLabel: string;
  title: string;
  detail: string;
}

const SCOPE_META: {
  scope: Exclude<BibleMentionScope, "global">;
  label: string;
  shortLabel: string;
  icon: typeof Globe;
}[] = [
  { scope: "rules", label: "世界观铁律", shortLabel: "铁律", icon: ShieldAlert },
  { scope: "characters", label: "人物档案", shortLabel: "人物", icon: Users },
  { scope: "timeline", label: "时间线", shortLabel: "时间线", icon: Clock },
  { scope: "items", label: "物品", shortLabel: "物品", icon: Package },
  { scope: "skills", label: "技能", shortLabel: "技能", icon: Sparkles },
  { scope: "hooks", label: "伏笔", shortLabel: "伏笔", icon: Anchor },
];

const QUICK_PROMPTS = [
  "检查当前设定里有哪些未闭合的逻辑冲突或战力漏洞？",
  "把指定物品按编号或功能拆分为多个独立条目并补全细节",
  "帮我为主要角色补充说话口吻、核心动机与隐藏伏笔",
];

function storageKey(projectId: string) {
  return `lb_bible_chat_${projectId}`;
}

const MODEL_CHOICE_KEY = "lb_bible_chat_model";

function encodeModelChoice(providerId: string, model: string): string {
  return providerId && model ? `${providerId}::${model}` : "";
}

function decodeModelChoice(val: string): { provider_id: string; model: string } {
  if (!val || !val.includes("::")) return { provider_id: "", model: "" };
  const idx = val.indexOf("::");
  return { provider_id: val.slice(0, idx), model: val.slice(idx + 2) };
}

function loadStoredMessages(projectId: string): ChatBubble[] {
  if (!projectId) return [];
  try {
    const raw = localStorage.getItem(storageKey(projectId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-30) : [];
  } catch {
    return [];
  }
}

function saveStoredMessages(projectId: string, list: ChatBubble[]) {
  if (!projectId) return;
  try {
    localStorage.setItem(storageKey(projectId), JSON.stringify(list.slice(-30)));
  } catch {
    // ignore quota errors
  }
}

function summarizePatch(patch: BiblePatch): {
  created: number;
  updated: number;
  deleted: number;
  rows: PatchRow[];
} {
  const rows: PatchRow[] = [];
  const pushCreates = <T,>(list: T[] | undefined, scopeLabel: string, getTitle: (v: T) => string, getDetail: (v: T) => string) => {
    for (const item of list ?? []) {
      rows.push({ op: "create", scopeLabel, title: getTitle(item), detail: getDetail(item) });
    }
  };
  const pushUpdates = <T extends { id: string }>(
    list: T[] | undefined,
    scopeLabel: string,
    getTitle: (v: T) => string,
    getDetail: (v: T) => string,
  ) => {
    for (const item of list ?? []) {
      rows.push({ op: "update", scopeLabel, title: getTitle(item) || item.id, detail: getDetail(item) });
    }
  };
  const pushDeletes = (list: string[] | undefined, scopeLabel: string) => {
    for (const id of list ?? []) {
      rows.push({ op: "delete", scopeLabel, title: id, detail: "删除该条目" });
    }
  };

  pushCreates(patch.world_rules_create, "铁律", (r) => r.title || "未命名铁律", (r) => r.content || r.category || "");
  pushUpdates(patch.world_rules_update, "铁律", (r) => r.title || "", (r) => r.content || "更新铁律属性");
  pushDeletes(patch.world_rules_delete, "铁律");

  pushCreates(patch.characters_create, "人物", (c) => c.name || "未命名角色", (c) => [c.role, c.faction, c.power_level].filter(Boolean).join(" · "));
  pushUpdates(patch.characters_update, "人物", (c) => c.name || "", (c) => [c.status, c.location, c.power_level, c.notes].filter(Boolean).join(" · ") || "更新人物字段");
  pushDeletes(patch.characters_delete, "人物");

  pushCreates(patch.items_create, "物品", (it) => it.name || "未命名物品", (it) => [it.grade, it.category, it.description].filter(Boolean).join(" · "));
  pushUpdates(patch.items_update, "物品", (it) => it.name || "", (it) => [it.grade, it.status, it.description].filter(Boolean).join(" · ") || "更新物品字段");
  pushDeletes(patch.items_delete, "物品");

  pushCreates(patch.skills_create, "技能", (s) => s.name || "未命名技能", (s) => [s.category, s.cost_cooldown, s.description].filter(Boolean).join(" · "));
  pushUpdates(patch.skills_update, "技能", (s) => s.name || "", (s) => [s.proficiency, s.description].filter(Boolean).join(" · ") || "更新技能字段");
  pushDeletes(patch.skills_delete, "技能");

  pushCreates(patch.timeline_create, "时间线", (t) => t.title || "未命名事件", (t) => [t.story_time, t.location, t.description].filter(Boolean).join(" · "));
  pushUpdates(patch.timeline_update, "时间线", (t) => t.title || "", (t) => [t.story_time, t.description].filter(Boolean).join(" · ") || "更新事件字段");
  pushDeletes(patch.timeline_delete, "时间线");

  pushCreates(patch.hooks_create, "伏笔", (h) => h.title || "未命名伏笔", (h) => [h.status, h.payoff_timing, h.premise].filter(Boolean).join(" · "));
  pushUpdates(patch.hooks_update, "伏笔", (h) => h.title || "", (h) => [h.status, h.notes, h.premise].filter(Boolean).join(" · ") || "更新伏笔字段");
  pushDeletes(patch.hooks_delete, "伏笔");

  let created = 0;
  let updated = 0;
  let deleted = 0;
  for (const r of rows) {
    if (r.op === "create") created++;
    else if (r.op === "update") updated++;
    else deleted++;
  }
  return { created, updated, deleted, rows };
}

export function BibleAssistantWidget({ project }: { project: Project | null }) {
  const { bibleVersion, bumpBibleVersion, notify } = useAppStore();
  const projectId = project?.id ?? "";

  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [messages, setMessages] = useState<ChatBubble[]>([]);
  const [input, setInput] = useState("");
  const [mentions, setMentions] = useState<BibleMention[]>([]);
  const [sending, setSending] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [batchProgress, setBatchProgress] = useState<BibleBatchProgress | null>(null);
  const [unreadDone, setUnreadDone] = useState(false);
  const [expandedPatches, setExpandedPatches] = useState<Record<string, boolean>>({});

  // Bible entities for @ mention lookup
  const [rules, setRules] = useState<WorldRule[]>([]);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [hooks, setHooks] = useState<PlotHook[]>([]);
  const [loadingEntities, setLoadingEntities] = useState(false);

  // Model selection (defaults to "" -> global default route)
  const [providers, setProviders] = useState<LLMProvider[]>([]);
  const [routes, setRoutes] = useState<RoleRoute[]>([]);
  const [modelChoice, setModelChoice] = useState<string>(() => {
    try {
      return localStorage.getItem(MODEL_CHOICE_KEY) ?? "";
    } catch {
      return "";
    }
  });

  // @ Mention picker state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerDrillScope, setPickerDrillScope] = useState<Exclude<BibleMentionScope, "global"> | null>(null);
  const [mentionTrigger, setMentionTrigger] = useState<{ start: number; end: number; query: string } | null>(null);
  const [pickerCursor, setPickerCursor] = useState(0);

  const fabRef = useRef<HTMLButtonElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const threadEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Reset per-project state when book switches
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    setStatusText("");
    setBatchProgress(null);
    setUnreadDone(false);
    setMentions([]);
    setInput("");
    setPickerOpen(false);
    setPickerDrillScope(null);
    setMentionTrigger(null);
    setMessages(loadStoredMessages(projectId));
  }, [projectId]);

  useEffect(() => {
    if (projectId) {
      saveStoredMessages(projectId, messages);
    }
  }, [projectId, messages]);

  const loadEntities = useCallback(async () => {
    if (!projectId) return;
    setLoadingEntities(true);
    try {
      const [r, c, t, it, sk, hk, provs, rts] = await Promise.all([
        api.listRules(projectId),
        api.listCharacters(projectId),
        api.listTimeline(projectId),
        api.listItems(projectId),
        api.listSkills(projectId),
        api.listHooks(projectId),
        api.listProviders().catch(() => [] as LLMProvider[]),
        api.listRoutes().catch(() => [] as RoleRoute[]),
      ]);
      setRules(r ?? []);
      setCharacters(c ?? []);
      setTimeline(t ?? []);
      setItems(it ?? []);
      setSkills(sk ?? []);
      setHooks(hk ?? []);
      setProviders(provs ?? []);
      setRoutes(rts ?? []);
    } catch {
      // non-blocking
    } finally {
      setLoadingEntities(false);
    }
  }, [projectId]);

  const effectiveModelChoice = useMemo(() => {
    if (!modelChoice) return "";
    const { provider_id, model } = decodeModelChoice(modelChoice);
    const prov = providers.find((p) => p.id === provider_id);
    if (!prov || !prov.models.includes(model)) return "";
    return modelChoice;
  }, [modelChoice, providers]);

  const defaultModelLabel = useMemo(() => {
    const arch = routes.find((r) => r.role === "architect") ?? routes.find((r) => r.role === "writer");
    const defProv =
      (arch?.provider_id ? providers.find((p) => p.id === arch.provider_id) : undefined) ??
      providers.find((p) => p.is_default) ??
      providers[0];
    const mod = arch?.model || defProv?.models[0] || "";
    if (defProv && mod) return `${defProv.name} / ${mod}`;
    if (mod) return mod;
    return "未配置模型";
  }, [providers, routes]);

  const handleModelChoiceChange = (val: string) => {
    setModelChoice(val);
    try {
      if (val) localStorage.setItem(MODEL_CHOICE_KEY, val);
      else localStorage.removeItem(MODEL_CHOICE_KEY);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (open && projectId) {
      void loadEntities();
    }
  }, [open, projectId, bibleVersion, loadEntities]);

  useEffect(() => {
    if (open) {
      setUnreadDone(false);
      setTimeout(() => {
        textareaRef.current?.focus();
        threadEndRef.current?.scrollIntoView({ behavior: "instant", block: "end" });
      }, 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    threadEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [open, messages.length, statusText, batchProgress?.batch]);

  const scopeCounts = useMemo<Record<Exclude<BibleMentionScope, "global">, number>>(
    () => ({
      rules: rules.length,
      characters: characters.length,
      timeline: timeline.length,
      items: items.length,
      skills: skills.length,
      hooks: hooks.length,
    }),
    [rules.length, characters.length, timeline.length, items.length, skills.length, hooks.length],
  );

  const allEntityCandidates = useMemo<MentionCandidate[]>(() => {
    const out: MentionCandidate[] = [];
    for (const r of rules) {
      out.push({
        key: `rules:${r.id}`,
        scope: "rules",
        entity_id: r.id,
        label: r.title,
        badge: "铁律",
        subtitle: [r.priority === 1 ? "P1铁律" : "设定", r.category].filter(Boolean).join(" · "),
      });
    }
    for (const c of characters) {
      out.push({
        key: `characters:${c.id}`,
        scope: "characters",
        entity_id: c.id,
        label: c.name,
        badge: "人物",
        subtitle: [c.role, c.faction, c.power_level, ...(c.aliases ?? [])].filter(Boolean).join(" · "),
      });
    }
    for (const ev of timeline) {
      out.push({
        key: `timeline:${ev.id}`,
        scope: "timeline",
        entity_id: ev.id,
        label: ev.title,
        badge: "时间线",
        subtitle: [ev.story_time, ev.location].filter(Boolean).join(" · "),
      });
    }
    for (const it of items) {
      out.push({
        key: `items:${it.id}`,
        scope: "items",
        entity_id: it.id,
        label: it.name,
        badge: "物品",
        subtitle: [it.grade, it.category, it.quantity > 1 ? `x${it.quantity}` : "", it.status]
          .filter(Boolean)
          .join(" · "),
      });
    }
    for (const sk of skills) {
      out.push({
        key: `skills:${sk.id}`,
        scope: "skills",
        entity_id: sk.id,
        label: sk.name,
        badge: "技能",
        subtitle: [sk.category, sk.proficiency].filter(Boolean).join(" · "),
      });
    }
    for (const hk of hooks) {
      out.push({
        key: `hooks:${hk.id}`,
        scope: "hooks",
        entity_id: hk.id,
        label: hk.title,
        badge: "伏笔",
        subtitle: [hk.status, hk.payoff_timing].filter(Boolean).join(" · "),
      });
    }
    return out;
  }, [rules, characters, timeline, items, skills, hooks]);

  const pickerCandidates = useMemo<MentionCandidate[]>(() => {
    const q = (mentionTrigger?.query ?? "").trim().toLowerCase();

    if (pickerDrillScope) {
      return allEntityCandidates
        .filter((c) => c.scope === pickerDrillScope)
        .filter((c) => !q || c.label.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q))
        .slice(0, 40);
    }

    const categories: MentionCandidate[] = [
      {
        key: "global",
        scope: "global",
        label: "全局",
        badge: "默认",
        subtitle: "全书设定圣经（6 大模块）",
        isCategory: true,
      },
      ...SCOPE_META.map((m) => ({
        key: m.scope,
        scope: m.scope as BibleMentionScope,
        label: m.label,
        badge: m.shortLabel,
        subtitle: `整类引用（${scopeCounts[m.scope]} 条）`,
        isCategory: true,
        count: scopeCounts[m.scope],
      })),
    ];

    if (!q) {
      return categories;
    }

    const matchedCats = categories.filter(
      (c) => c.label.toLowerCase().includes(q) || c.badge.toLowerCase().includes(q),
    );
    const matchedEntities = allEntityCandidates
      .filter(
        (c) =>
          c.label.toLowerCase().includes(q) ||
          c.badge.toLowerCase().includes(q) ||
          c.subtitle.toLowerCase().includes(q),
      )
      .slice(0, 24);
    return [...matchedCats, ...matchedEntities];
  }, [allEntityCandidates, mentionTrigger?.query, pickerDrillScope, scopeCounts]);

  useEffect(() => {
    setPickerCursor(0);
  }, [pickerCandidates.length, pickerDrillScope, mentionTrigger?.query]);

  const selectCandidate = useCallback(
    (cand: MentionCandidate) => {
      if (cand.scope === "global") {
        setMentions([]);
      } else {
        setMentions((prev) => {
          const filtered = prev.filter((m) => m.scope !== "global");
          const exists = filtered.some(
            (m) => m.scope === cand.scope && (m.entity_id ?? "") === (cand.entity_id ?? ""),
          );
          if (exists) return filtered;
          return [
            ...filtered,
            {
              scope: cand.scope,
              entity_id: cand.entity_id,
              label: cand.label,
            },
          ];
        });
      }

      if (mentionTrigger) {
        const before = input.slice(0, mentionTrigger.start);
        const after = input.slice(mentionTrigger.end);
        const nextText = (before + after).replace(/^\s+/, before.length === 0 ? "" : " ");
        setInput(nextText);
      }

      setPickerOpen(false);
      setPickerDrillScope(null);
      setMentionTrigger(null);
      setTimeout(() => textareaRef.current?.focus(), 0);
    },
    [input, mentionTrigger],
  );

  const handleInputChange = (val: string, caret: number | null) => {
    setInput(val);
    const pos = caret ?? val.length;
    const prefix = val.slice(0, pos);
    const match = /(?:^|\s)@([^\s@]*)$/.exec(prefix);
    if (match) {
      const atIdx = prefix.lastIndexOf("@");
      setMentionTrigger({ start: atIdx, end: pos, query: match[1] ?? "" });
      setPickerOpen(true);
    } else if (mentionTrigger) {
      setMentionTrigger(null);
      setPickerOpen(false);
      setPickerDrillScope(null);
    }
  };

  const openPickerFromButton = () => {
    setMentionTrigger(null);
    setPickerDrillScope(null);
    setPickerOpen((v) => !v);
    setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const sendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || !projectId || sending) return;

    const activeMentions: BibleMention[] =
      mentions.length > 0 ? mentions : [{ scope: "global", label: "全局" }];

    const userBubble: ChatBubble = {
      id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: "user",
      content: text,
      mentions: activeMentions,
    };

    const historyPayload: BibleChatMessage[] = messages
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userBubble]);
    if (!overrideText) setInput("");
    setPickerOpen(false);
    setPickerDrillScope(null);
    setMentionTrigger(null);
    setSending(true);
    setStatusText("正在连接设定助手...");
    setBatchProgress(null);

    const controller = new AbortController();
    abortRef.current = controller;

    const selectedModel = decodeModelChoice(effectiveModelChoice);

    await postSSE<BibleChatResult>(
      `/api/projects/${projectId}/ai/bible-chat`,
      {
        message: text,
        mentions: activeMentions,
        history: historyPayload,
        ...(selectedModel.provider_id && selectedModel.model ? selectedModel : {}),
      },
      {
        onDelta: () => {},
        onEvent: (eventName, payload) => {
          if (eventName === "status") {
            const p = payload as { message?: string };
            if (p?.message) setStatusText(p.message);
          } else if (eventName === "batch") {
            setBatchProgress(payload as BibleBatchProgress);
          }
        },
        onDone: (res) => {
          const summary = res.patch ? summarizePatch(res.patch) : null;
          const hasPatch = Boolean(
            summary && summary.created + summary.updated + summary.deleted > 0,
          );
          const assistantBubble: ChatBubble = {
            id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            role: "assistant",
            content: res.reply || "已完成分析。",
            patch: hasPatch ? res.patch : null,
            batches: res.batches,
            patchStatus: hasPatch ? "pending" : undefined,
          };
          setMessages((prev) => [...prev, assistantBubble]);
          setSending(false);
          setStatusText("");
          setBatchProgress(null);
          abortRef.current = null;
          if (!open) setUnreadDone(true);
        },
        onError: (errMsg) => {
          const assistantBubble: ChatBubble = {
            id: `e_${Date.now()}`,
            role: "assistant",
            content: `请求未完成：${errMsg}`,
          };
          setMessages((prev) => [...prev, assistantBubble]);
          setSending(false);
          setStatusText("");
          setBatchProgress(null);
          abortRef.current = null;
        },
      },
      controller.signal,
    );
  };

  const applyPatchForBubble = async (bubbleId: string, patch: BiblePatch) => {
    if (!projectId) return;
    setMessages((prev) =>
      prev.map((m) => (m.id === bubbleId ? { ...m, patchStatus: "applying" } : m)),
    );
    try {
      const res = await api.aiBibleChatApply(projectId, patch);
      const summary = `已写入：+${res.created} 新增 / ~${res.updated} 修改 / -${res.deleted} 删除`;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === bubbleId
            ? { ...m, patchStatus: "applied", applySummary: summary }
            : m,
        ),
      );
      bumpBibleVersion();
      void loadEntities();
      if (res.warnings && res.warnings.length > 0) {
        notify(`${summary}（${res.warnings.length} 条提示）`, "info");
      } else {
        notify(summary, "success");
      }
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) => (m.id === bubbleId ? { ...m, patchStatus: "pending" } : m)),
      );
      notify(err instanceof Error ? err.message : "应用设定变更失败", "error");
    }
  };

  const ignorePatchForBubble = (bubbleId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === bubbleId ? { ...m, patchStatus: "ignored" } : m)),
    );
  };

  const closePanel = () => {
    setOpen(false);
    setPickerOpen(false);
    setPickerDrillScope(null);
    setTimeout(() => fabRef.current?.focus(), 0);
  };

  const handleTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;

    if (pickerOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setPickerCursor((c) => (pickerCandidates.length ? (c + 1) % pickerCandidates.length : 0));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setPickerCursor((c) =>
          pickerCandidates.length ? (c - 1 + pickerCandidates.length) % pickerCandidates.length : 0,
        );
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        const picked = pickerCandidates[pickerCursor];
        if (picked) {
          e.preventDefault();
          selectCandidate(picked);
          return;
        }
      }
      if (e.key === "Escape") {
        e.preventDefault();
        if (pickerDrillScope) {
          setPickerDrillScope(null);
        } else {
          setPickerOpen(false);
          setMentionTrigger(null);
        }
        return;
      }
    }

    if (e.key === "Escape") {
      e.preventDefault();
      closePanel();
      return;
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  if (!project) return null;

  return (
    <>
      {/* Floating Chat Panel */}
      {open && (
        <div
          role="dialog"
          aria-label="设定圣经 AI 助手"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !pickerOpen) {
              e.stopPropagation();
              closePanel();
            }
          }}
          className={`fixed right-6 bottom-[84px] z-50 flex flex-col overflow-hidden rounded-2xl border border-[var(--lb-border-strong)] bg-[var(--lb-surface)] shadow-[0_24px_60px_rgba(0,0,0,0.42)] transition-all duration-200 ${
            expanded
              ? "w-[min(560px,calc(100vw-2rem))]"
              : "w-[min(420px,calc(100vw-2rem))]"
          } h-[min(640px,calc(100vh-116px))]`}
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--lb-border)] bg-[var(--lb-elevated)]/70 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--lb-ai)] text-white shadow-sm">
                <Headset className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--lb-ink)]">
                  <span>设定圣经助手</span>
                  <span className="rounded-md bg-[var(--lb-ai-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--lb-ai-ink)]">
                    @ 引用
                  </span>
                </div>
                <p className="truncate text-[11px] text-[var(--lb-ink-muted)]">
                  《{project.title}》 · 预览确认后写入 SQLite
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-label={expanded ? "收窄窗口" : "加宽窗口"}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--lb-ink-muted)] transition hover:bg-[var(--lb-elevated)] hover:text-[var(--lb-ink)]"
              >
                {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setMentions([]);
                }}
                aria-label="清空对话记录"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--lb-ink-muted)] transition hover:bg-[var(--lb-elevated)] hover:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={closePanel}
                aria-label="关闭设定助手"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--lb-ink-muted)] transition hover:bg-[var(--lb-elevated)] hover:text-[var(--lb-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Model Selector Bar */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--lb-border)] bg-[var(--lb-subtle)] px-4 py-1.5">
            <label
              htmlFor="lb-bible-assistant-model"
              className="shrink-0 text-[11px] font-medium text-[var(--lb-ink-muted)]"
            >
              模型
            </label>
            <select
              id="lb-bible-assistant-model"
              aria-label="选择对话模型"
              value={effectiveModelChoice}
              onChange={(e) => handleModelChoiceChange(e.target.value)}
              disabled={sending}
              className="min-w-0 flex-1 truncate rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none disabled:opacity-60"
            >
              <option value="">全局默认（{defaultModelLabel}）</option>
              {providers.map((p) => (
                <optgroup key={p.id} label={`${p.name} (${p.models.length})`}>
                  {p.models.map((m) => (
                    <option key={`${p.id}::${m}`} value={encodeModelChoice(p.id, m)}>
                      {p.name} / {m}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {/* Messages Thread */}
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
            {messages.length === 0 && (
              <div className="space-y-3 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-subtle)] p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--lb-ink)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
                  <span>直接对话，或输入 @ 精准点名任意设定条目</span>
                </div>
                <p className="text-xs leading-relaxed text-[var(--lb-ink-muted)]">
                  默认范围 <span className="font-medium text-[var(--lb-ink)]">@全局</span>。支持整类点名（铁律、人物档案、时间线、物品、技能、伏笔）或单条点名（如{" "}
                  <span className="font-medium text-[var(--lb-ai-ink)]">@七十二根魔神柱</span>），支持大批量自动分批拆分，确认后再落库。
                </p>
                <div className="space-y-1.5">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => {
                        setInput(q);
                        textareaRef.current?.focus();
                      }}
                      className="block w-full rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2.5 py-1.5 text-left text-xs text-[var(--lb-ink-muted)] transition hover:border-[var(--lb-ai-border)] hover:text-[var(--lb-ink)]"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => {
              const summary = msg.patch ? summarizePatch(msg.patch) : null;
              const isPatchExpanded = !!expandedPatches[msg.id];
              const visibleRows = summary
                ? isPatchExpanded
                  ? summary.rows
                  : summary.rows.slice(0, 6)
                : [];

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
                >
                  {msg.role === "user" && msg.mentions && msg.mentions.length > 0 && (
                    <div className="mb-1 flex flex-wrap justify-end gap-1">
                      {msg.mentions.map((m, idx) => (
                        <span
                          key={`${m.scope}-${m.entity_id ?? "cat"}-${idx}`}
                          className="rounded-md bg-[var(--lb-ai-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--lb-ai-ink)]"
                        >
                          @{m.label}
                        </span>
                      ))}
                    </div>
                  )}

                  <div
                    className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      msg.role === "user"
                        ? "bg-[var(--lb-ai)] text-white"
                        : "border border-[var(--lb-border)] bg-[var(--lb-elevated)]/65 text-[var(--lb-ink)]"
                    }`}
                  >
                    {msg.content}
                  </div>

                  {/* Preview-Confirm Patch Card */}
                  {msg.role === "assistant" && msg.patch && summary && (
                    <div className="mt-2 w-full rounded-xl border border-[var(--lb-border-strong)] bg-[var(--lb-subtle)] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                          <span className="text-[var(--lb-ink)]">待确认变更</span>
                          {summary.created > 0 && (
                            <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-emerald-400">
                              +{summary.created} 新增
                            </span>
                          )}
                          {summary.updated > 0 && (
                            <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-amber-400">
                              ~{summary.updated} 修改
                            </span>
                          )}
                          {summary.deleted > 0 && (
                            <span className="rounded-md bg-rose-500/15 px-1.5 py-0.5 text-rose-400">
                              -{summary.deleted} 删除
                            </span>
                          )}
                          {msg.batches && msg.batches > 1 && (
                            <span className="text-[10px] font-normal text-[var(--lb-ink-muted)]">
                              ({msg.batches} 批合并)
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-2 space-y-1">
                        {visibleRows.map((row, rIdx) => (
                          <div
                            key={`${msg.id}-r-${rIdx}`}
                            className="flex items-start gap-2 rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2.5 py-1.5 text-[11px]"
                          >
                            <span
                              className={`mt-0.5 shrink-0 rounded px-1 py-0.2 text-[10px] font-bold ${
                                row.op === "create"
                                  ? "bg-emerald-500/15 text-emerald-400"
                                  : row.op === "update"
                                    ? "bg-amber-500/15 text-amber-400"
                                    : "bg-rose-500/15 text-rose-400"
                              }`}
                            >
                              {row.op === "create" ? "+" : row.op === "update" ? "~" : "-"}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 font-medium text-[var(--lb-ink)]">
                                <span className="text-[10px] text-[var(--lb-ink-muted)]">
                                  [{row.scopeLabel}]
                                </span>
                                <span className="truncate">{row.title}</span>
                              </div>
                              {row.detail && (
                                <p className="mt-0.5 line-clamp-2 text-[10px] text-[var(--lb-ink-muted)]">
                                  {row.detail}
                                </p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>

                      {summary.rows.length > 6 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedPatches((prev) => ({
                              ...prev,
                              [msg.id]: !isPatchExpanded,
                            }))
                          }
                          className="mt-2 flex items-center gap-1 text-[11px] font-medium text-[var(--lb-ai-ink)] hover:underline"
                        >
                          {isPatchExpanded ? (
                            <>
                              <ChevronDown className="h-3.5 w-3.5" />
                              收起列表
                            </>
                          ) : (
                            <>
                              <ChevronRight className="h-3.5 w-3.5" />
                              展开全部 {summary.rows.length} 项变更
                            </>
                          )}
                        </button>
                      )}

                      <div className="mt-2.5 flex items-center justify-end gap-2 border-t border-[var(--lb-border)] pt-2">
                        {msg.patchStatus === "applied" ? (
                          <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {msg.applySummary || "已写入设定圣经"}
                          </span>
                        ) : msg.patchStatus === "ignored" ? (
                          <span className="text-[11px] text-[var(--lb-ink-muted)]">已忽略本次变更</span>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={msg.patchStatus === "applying"}
                              onClick={() => ignorePatchForBubble(msg.id)}
                              className="rounded-lg border border-[var(--lb-border)] px-2.5 py-1 text-[11px] text-[var(--lb-ink-muted)] transition hover:bg-[var(--lb-elevated)] hover:text-[var(--lb-ink)] disabled:opacity-50"
                            >
                              忽略
                            </button>
                            <button
                              type="button"
                              disabled={msg.patchStatus === "applying"}
                              onClick={() => void applyPatchForBubble(msg.id, msg.patch!)}
                              className="flex items-center gap-1 rounded-lg bg-[var(--lb-ai)] px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-[var(--lb-ai-hover)] disabled:opacity-60"
                            >
                              {msg.patchStatus === "applying" ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Check className="h-3 w-3" />
                              )}
                              确认应用到设定圣经
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {sending && (
              <div
                aria-live="polite"
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)] px-3 py-2 text-xs text-[var(--lb-ink)]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--lb-ai)]" />
                  <div className="min-w-0">
                    <div className="truncate font-medium">{statusText || "正在处理..."}</div>
                    {batchProgress && (
                      <div className="truncate text-[10px] text-[var(--lb-ink-muted)]">
                        第 {batchProgress.batch} 批 · 累计 +{batchProgress.created} 新增 / ~
                        {batchProgress.updated} 修改 / -{batchProgress.deleted} 删除
                        {batchProgress.progress_note ? ` (${batchProgress.progress_note})` : ""}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  aria-label="停止生成"
                  className="flex shrink-0 items-center gap-1 rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2 py-1 text-[11px] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                  停止
                </button>
              </div>
            )}

            <div ref={threadEndRef} className="lb-scroll-anchor h-px" />
          </div>

          {/* Input Bar + Anchored @ Mention Popover */}
          <div className="relative shrink-0 border-t border-[var(--lb-border)] bg-[var(--lb-surface)] p-3">
            {pickerOpen && (
              <div
                role="listbox"
                aria-label="选择 @ 引用范围或条目"
                className="absolute right-3 bottom-full left-3 mb-2 flex max-h-64 flex-col overflow-hidden rounded-xl border border-[var(--lb-border-strong)] bg-[var(--lb-surface)] shadow-2xl"
              >
                <div className="flex items-center justify-between border-b border-[var(--lb-border)] bg-[var(--lb-elevated)]/70 px-3 py-1.5 text-[11px] font-medium text-[var(--lb-ink-muted)]">
                  <span>
                    {pickerDrillScope
                      ? `${SCOPE_META.find((m) => m.scope === pickerDrillScope)?.label ?? ""} · 具体条目`
                      : mentionTrigger?.query
                        ? `检索 "${mentionTrigger.query}"`
                        : "选择 @ 范围或输入名称检索"}
                  </span>
                  <div className="flex items-center gap-2">
                    {loadingEntities && <Loader2 className="h-3 w-3 animate-spin" />}
                    {pickerDrillScope && (
                      <button
                        type="button"
                        onClick={() => setPickerDrillScope(null)}
                        className="text-[var(--lb-ai-ink)] hover:underline"
                      >
                        返回分类
                      </button>
                    )}
                  </div>
                </div>

                <div className="overflow-y-auto p-1">
                  {pickerCandidates.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-[var(--lb-ink-muted)]">
                      未找到匹配的设定条目
                    </div>
                  ) : (
                    pickerCandidates.map((cand, idx) => {
                      const active = idx === pickerCursor;
                      return (
                        <div
                          key={cand.key}
                          role="option"
                          aria-selected={active}
                          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition ${
                            active
                              ? "bg-[var(--lb-ai-soft)] text-[var(--lb-ink)]"
                              : "text-[var(--lb-ink-muted)] hover:bg-[var(--lb-elevated)] hover:text-[var(--lb-ink)]"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => selectCandidate(cand)}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <span className="shrink-0 rounded bg-[var(--lb-elevated)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--lb-ai-ink)]">
                              @{cand.badge}
                            </span>
                            <span className="truncate font-medium text-[var(--lb-ink)]">
                              {cand.label}
                            </span>
                            <span className="truncate text-[10px] text-[var(--lb-ink-muted)]">
                              {cand.subtitle}
                            </span>
                          </button>

                          {cand.isCategory && cand.scope !== "global" && (cand.count ?? 0) > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPickerDrillScope(
                                  cand.scope as Exclude<BibleMentionScope, "global">,
                                );
                              }}
                              className="flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-[var(--lb-ink-muted)] hover:bg-[var(--lb-surface)] hover:text-[var(--lb-ink)]"
                            >
                              选条目
                              <ChevronRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Active @ Mention Chips */}
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={openPickerFromButton}
                className="flex items-center gap-1 rounded-lg border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--lb-ink)] transition hover:border-[var(--lb-ai-border)]"
              >
                <AtSign className="h-3 w-3 text-[var(--lb-ai)]" />
                引用
              </button>

              {mentions.length === 0 ? (
                <span className="inline-flex items-center gap-1 rounded-lg border border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--lb-ai-ink)]">
                  <Globe className="h-3 w-3" />
                  @全局 (默认)
                </span>
              ) : (
                mentions.map((m, idx) => (
                  <span
                    key={`${m.scope}-${m.entity_id ?? "cat"}-${idx}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--lb-ai-ink)]"
                  >
                    <span>@{m.label}</span>
                    <button
                      type="button"
                      aria-label={`移除 @${m.label}`}
                      onClick={() =>
                        setMentions((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded hover:bg-black/20"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))
              )}
            </div>

            <div className="flex items-end gap-2">
              <textarea
                ref={textareaRef}
                rows={2}
                value={input}
                onChange={(e) => handleInputChange(e.target.value, e.target.selectionStart)}
                onKeyDown={handleTextareaKeyDown}
                placeholder="输入指令，或键入 @ 点名（如 @七十二根魔神柱 拆分为72个独立物品）..."
                className="max-h-28 min-h-[44px] flex-1 resize-none rounded-xl border border-[var(--lb-border)] bg-[var(--lb-subtle)] px-3 py-2 text-xs text-[var(--lb-ink)] placeholder:text-[var(--lb-ink-soft)] focus:border-[var(--lb-ai)] focus:outline-none"
              />
              <button
                type="button"
                disabled={sending || !input.trim()}
                onClick={() => void sendMessage()}
                aria-label="发送消息"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--lb-ai)] text-white transition hover:bg-[var(--lb-ai-hover)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Customer-Service-Style Launcher Button */}
      <button
        ref={fabRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "收起设定圣经 AI 助手" : "打开设定圣经 AI 助手"}
        aria-expanded={open}
        className="lb-tactile-card fixed right-6 bottom-6 z-40 flex h-12 min-w-12 items-center gap-2 rounded-full border border-[var(--lb-ai-border)] bg-[var(--lb-ai)] px-3.5 text-xs font-semibold text-white shadow-[0_14px_34px_rgba(10,89,247,0.35)] transition hover:scale-[1.03] hover:bg-[var(--lb-ai-hover)]"
      >
        <span className="relative flex h-5 w-5 items-center justify-center">
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : open ? (
            <X className="h-4 w-4" />
          ) : (
            <Headset className="h-4 w-4" />
          )}
          {unreadDone && !open && (
            <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-80" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-300" />
            </span>
          )}
        </span>
        <span className="hidden sm:inline">{open ? "收起助手" : "设定助手"}</span>
      </button>
    </>
  );
}
