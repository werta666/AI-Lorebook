import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Anchor,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  Kanban,
  LayoutGrid,
  Loader2,
  MapPin,
  Package,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Table2,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { api } from "../api/client";
import type {
  Character,
  Item,
  PlotHook,
  Project,
  Skill,
  StateSnapshot,
  TimelineEvent,
  WorldRule,
} from "../api/types";
import { useAppStore } from "../store/useAppStore";
import { EmptyState } from "../components/EmptyState";

type BibleTab = "rules" | "characters" | "timeline" | "items" | "skills" | "hooks";

type SubViewMap = {
  rules: "cards" | "table";
  characters: "cards" | "kanban" | "table";
  timeline: "vertical" | "horizontal" | "table";
  items: "cards" | "table";
  skills: "cards" | "table";
  hooks: "kanban" | "table";
};

const HOOK_STAGES = [
  { key: "seed", label: "休眠种子", badge: "bg-slate-100 text-slate-700", accent: "border-t-slate-400" },
  { key: "planted", label: "已埋设", badge: "bg-sky-50 text-sky-700", accent: "border-t-sky-500" },
  { key: "advanced", label: "推进中", badge: "bg-amber-50 text-amber-700", accent: "border-t-amber-500" },
  { key: "resolved", label: "已回收", badge: "bg-emerald-50 text-emerald-700", accent: "border-t-emerald-500" },
] as const;

const PROFICIENCY_LEVELS = ["初窥门径", "熟练", "纯熟", "大成", "炉火纯青"];

const CHAR_AVATAR_GRADIENTS = [
  "from-indigo-500 to-violet-600",
  "from-sky-500 to-indigo-600",
  "from-emerald-500 to-teal-600",
  "from-amber-500 to-orange-600",
  "from-rose-500 to-pink-600",
  "from-slate-600 to-slate-800",
];

function avatarGradient(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return CHAR_AVATAR_GRADIENTS[Math.abs(hash) % CHAR_AVATAR_GRADIENTS.length];
}

function charStatusMeta(status: string) {
  const s = (status || "").toLowerCase();
  if (["dead", "已死亡", "死亡"].includes(s)) {
    return { label: "已故", dot: "bg-rose-500", pill: "bg-rose-50 text-rose-700 border-rose-200" };
  }
  if (["missing", "失踪"].includes(s)) {
    return { label: "失踪", dot: "bg-amber-500", pill: "bg-amber-50 text-amber-700 border-amber-200" };
  }
  if (["injured", "重伤", "受伤"].includes(s)) {
    return { label: "负伤", dot: "bg-orange-500", pill: "bg-orange-50 text-orange-700 border-orange-200" };
  }
  const label = !s || s === "alive" || s === "active" ? "活跃" : status;
  return { label, dot: "bg-emerald-500", pill: "bg-emerald-50 text-emerald-700 border-emerald-200" };
}

function charRoleLabel(role: string): string {
  const r = (role || "").toLowerCase();
  if (r === "protagonist") return "主角";
  if (r === "antagonist") return "反派";
  if (r === "supporting") return "重要配角";
  if (r === "minor") return "次要角色";
  return role;
}

function itemGradeMeta(grade: string) {
  const g = grade || "";
  if (/天|神|绝|极|仙/.test(g)) {
    return {
      card: "border-amber-300 bg-gradient-to-br from-amber-50/70 via-white to-orange-50/30",
      badge: "bg-amber-100 text-amber-800 border-amber-200",
      band: "bg-amber-500",
    };
  }
  if (/上|地|灵|珍/.test(g)) {
    return {
      card: "border-violet-200 bg-gradient-to-br from-violet-50/60 via-white to-white",
      badge: "bg-violet-100 text-violet-800 border-violet-200",
      band: "bg-violet-500",
    };
  }
  if (/中|玄|精/.test(g)) {
    return {
      card: "border-sky-200 bg-gradient-to-br from-sky-50/50 via-white to-white",
      badge: "bg-sky-100 text-sky-800 border-sky-200",
      band: "bg-sky-500",
    };
  }
  return {
    card: "border-slate-200 bg-white",
    badge: "bg-slate-100 text-slate-700 border-slate-200",
    band: "bg-emerald-500",
  };
}

function proficiencyScore(prof: string): number {
  const idx = PROFICIENCY_LEVELS.findIndex((lv) => (prof || "").includes(lv));
  if (idx >= 0) return idx + 1;
  if (/入门|初/.test(prof || "")) return 1;
  if (/圆满|巅峰|极致/.test(prof || "")) return 5;
  return 2;
}

function normalizeHookStatus(status: string): "seed" | "planted" | "advanced" | "resolved" {
  const s = (status || "").toLowerCase();
  if (s === "resolved" || s === "已回收") return "resolved";
  if (s === "advanced" || s === "推进中") return "advanced";
  if (s === "planted" || s === "已埋设") return "planted";
  return "seed";
}

function nextHookStatus(status: string): string | null {
  const cur = normalizeHookStatus(status);
  if (cur === "seed") return "planted";
  if (cur === "planted") return "advanced";
  if (cur === "advanced") return "resolved";
  return null;
}

export function BiblePage({ project }: { project: Project | null }) {
  const { notify } = useAppStore();
  const currentProjectId = project?.id ?? "";
  const projectTitle = project?.title ?? "";

  const [activeTab, setActiveTab] = useState<BibleTab>("characters");
  const [subViews, setSubViews] = useState<SubViewMap>({
    rules: "cards",
    characters: "cards",
    timeline: "vertical",
    items: "cards",
    skills: "cards",
    hooks: "kanban",
  });
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);

  const [rules, setRules] = useState<WorldRule[]>([]);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [hooks, setHooks] = useState<PlotHook[]>([]);

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);

  // Snapshot Replay Modal
  const [snapshotModalOpen, setSnapshotModalOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<StateSnapshot[]>([]);
  const [selectedSnapshot, setSelectedSnapshot] = useState<StateSnapshot | null>(null);
  const [loadingSnapshots, setLoadingSnapshots] = useState(false);

  const loadAll = useCallback(async () => {
    if (!currentProjectId) return;
    setLoading(true);
    try {
      const [rList, cList, tList, iList, sList, hList] = await Promise.all([
        api.listRules(currentProjectId),
        api.listCharacters(currentProjectId),
        api.listTimeline(currentProjectId),
        api.listItems(currentProjectId),
        api.listSkills(currentProjectId),
        api.listHooks(currentProjectId),
      ]);
      setRules(rList ?? []);
      setCharacters(cList ?? []);
      setTimeline((tList ?? []).slice().sort((a, b) => a.sort_order - b.sort_order));
      setItems(iList ?? []);
      setSkills(sList ?? []);
      setHooks(hList ?? []);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载设定圣经失败", "error");
    } finally {
      setLoading(false);
    }
  }, [currentProjectId, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const charMap = useMemo(() => {
    const m = new Map<string, Character>();
    characters.forEach((c) => m.set(c.id, c));
    return m;
  }, [characters]);

  const timelineMap = useMemo(() => {
    const m = new Map<string, TimelineEvent>();
    timeline.forEach((ev) => m.set(ev.id, ev));
    return m;
  }, [timeline]);

  const q = search.trim().toLowerCase();

  const filteredRules = useMemo(
    () =>
      rules
        .filter(
          (r) =>
            !q ||
            r.title.toLowerCase().includes(q) ||
            r.content.toLowerCase().includes(q) ||
            r.category.toLowerCase().includes(q),
        )
        .sort((a, b) => a.priority - b.priority),
    [rules, q],
  );

  const filteredChars = useMemo(
    () =>
      characters.filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.faction.toLowerCase().includes(q) ||
          c.role.toLowerCase().includes(q) ||
          c.motivation.toLowerCase().includes(q),
      ),
    [characters, q],
  );

  const filteredTimeline = useMemo(
    () =>
      timeline.filter(
        (t) =>
          !q ||
          t.title.toLowerCase().includes(q) ||
          t.story_time.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q),
      ),
    [timeline, q],
  );

  const filteredItems = useMemo(
    () =>
      items.filter(
        (it) =>
          !q ||
          it.name.toLowerCase().includes(q) ||
          it.grade.toLowerCase().includes(q) ||
          it.description.toLowerCase().includes(q),
      ),
    [items, q],
  );

  const filteredSkills = useMemo(
    () =>
      skills.filter(
        (sk) =>
          !q ||
          sk.name.toLowerCase().includes(q) ||
          sk.category.toLowerCase().includes(q) ||
          sk.description.toLowerCase().includes(q),
      ),
    [skills, q],
  );

  const filteredHooks = useMemo(
    () =>
      hooks.filter(
        (hk) =>
          !q ||
          hk.title.toLowerCase().includes(q) ||
          hk.premise.toLowerCase().includes(q) ||
          hk.notes.toLowerCase().includes(q),
      ),
    [hooks, q],
  );

  const openCreateModal = () => {
    setEditingId(null);
    if (activeTab === "rules") {
      setFormData({ category: "核心法则", title: "", content: "", priority: 1, tagsText: "" });
    } else if (activeTab === "characters") {
      setFormData({
        name: "",
        aliases: "",
        role: "重要配角",
        faction: "",
        personality: "",
        motivation: "",
        voice_style: "",
        status: "alive",
        location: "",
        power_level: "",
        knowledge: "",
        notes: "",
      });
    } else if (activeTab === "timeline") {
      setFormData({
        story_time: "",
        sort_order: timeline.length + 1,
        title: "",
        description: "",
        location: "",
        causal_parent_id: "",
        character_ids: [] as string[],
      });
    } else if (activeTab === "items") {
      setFormData({
        name: "",
        category: "法器",
        grade: "中品",
        description: "",
        owner_character_id: "",
        location: "",
        quantity: 1,
        status: "完整",
      });
    } else if (activeTab === "skills") {
      setFormData({
        name: "",
        category: "剑诀",
        owner_character_id: "",
        description: "",
        prerequisites: "",
        cost_cooldown: "",
        proficiency: "初窥门径",
      });
    } else {
      setFormData({
        title: "",
        premise: "",
        payoff_timing: "中期揭晓",
        status: "planted",
        planted_chapter: 1,
        last_advanced_chapter: 1,
        expected_payoff_chapter: 10,
        resolved_chapter: 0,
        notes: "",
      });
    }
    setModalOpen(true);
  };

  const openEditModal = (record: unknown) => {
    if (activeTab === "rules") {
      const r = record as WorldRule;
      setEditingId(r.id);
      setFormData({ ...r, tagsText: (r.tags ?? []).join(", ") });
    } else if (activeTab === "characters") {
      const c = record as Character;
      setEditingId(c.id);
      setFormData({ ...c });
    } else if (activeTab === "timeline") {
      const t = record as TimelineEvent;
      setEditingId(t.id);
      setFormData({ ...t, character_ids: t.character_ids ?? [] });
    } else if (activeTab === "items") {
      const it = record as Item;
      setEditingId(it.id);
      setFormData({ ...it });
    } else if (activeTab === "skills") {
      const sk = record as Skill;
      setEditingId(sk.id);
      setFormData({ ...sk });
    } else {
      const hk = record as PlotHook;
      setEditingId(hk.id);
      setFormData({ ...hk });
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentProjectId) return;
    setSaving(true);
    try {
      if (activeTab === "rules") {
        const payload: Partial<WorldRule> = {
          category: String(formData.category ?? "核心法则"),
          title: String(formData.title ?? "").trim(),
          content: String(formData.content ?? "").trim(),
          priority: Number(formData.priority ?? 1),
          tags: String(formData.tagsText ?? "")
            .split(/[,，]/)
            .map((s) => s.trim())
            .filter(Boolean),
        };
        if (editingId) await api.updateRule(editingId, payload);
        else await api.createRule(currentProjectId, payload);
      } else if (activeTab === "characters") {
        const payload = formData as Partial<Character>;
        if (editingId) await api.updateCharacter(editingId, payload);
        else await api.createCharacter(currentProjectId, payload);
      } else if (activeTab === "timeline") {
        const payload = {
          ...(formData as Partial<TimelineEvent>),
          sort_order: Number(formData.sort_order ?? 1),
        };
        if (editingId) await api.updateTimeline(editingId, payload);
        else await api.createTimeline(currentProjectId, payload);
      } else if (activeTab === "items") {
        const payload = {
          ...(formData as Partial<Item>),
          quantity: Number(formData.quantity ?? 1),
        };
        if (editingId) await api.updateItem(editingId, payload);
        else await api.createItem(currentProjectId, payload);
      } else if (activeTab === "skills") {
        const payload = formData as Partial<Skill>;
        if (editingId) await api.updateSkill(editingId, payload);
        else await api.createSkill(currentProjectId, payload);
      } else {
        const payload = {
          ...(formData as Partial<PlotHook>),
          planted_chapter: Number(formData.planted_chapter ?? 0),
          last_advanced_chapter: Number(formData.last_advanced_chapter ?? 0),
          expected_payoff_chapter: Number(formData.expected_payoff_chapter ?? 0),
          resolved_chapter: Number(formData.resolved_chapter ?? 0),
        };
        if (editingId) await api.updateHook(editingId, payload);
        else await api.createHook(currentProjectId, payload);
      }
      setModalOpen(false);
      notify(editingId ? "设定已更新" : "已新增设定条目", "success");
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : "保存失败", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!window.confirm(`确定删除「${name}」吗？`)) return;
    try {
      if (activeTab === "rules") await api.deleteRule(id);
      else if (activeTab === "characters") await api.deleteCharacter(id);
      else if (activeTab === "timeline") await api.deleteTimeline(id);
      else if (activeTab === "items") await api.deleteItem(id);
      else if (activeTab === "skills") await api.deleteSkill(id);
      else await api.deleteHook(id);
      notify(`已删除「${name}」`, "success");
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : "删除失败", "error");
    }
  };

  const handleAdvanceHook = async (hook: PlotHook) => {
    const next = nextHookStatus(hook.status);
    if (!next) return;
    try {
      await api.updateHook(hook.id, { status: next });
      notify(`伏笔「${hook.title}」已推进至新阶段`, "success");
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : "更新伏笔阶段失败", "error");
    }
  };

  const openSnapshots = async () => {
    if (!currentProjectId) return;
    setSnapshotModalOpen(true);
    setLoadingSnapshots(true);
    try {
      const list = await api.listSnapshots(currentProjectId);
      setSnapshots(list ?? []);
      setSelectedSnapshot((list ?? [])[0] ?? null);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载状态快照失败", "error");
    } finally {
      setLoadingSnapshots(false);
    }
  };

  const parsedSnapshot = useMemo(() => {
    if (!selectedSnapshot) return null;
    try {
      return JSON.parse(selectedSnapshot.snapshot_json) as {
        characters?: Character[];
        items?: Item[];
        skills?: Skill[];
        hooks?: PlotHook[];
      };
    } catch {
      return null;
    }
  }, [selectedSnapshot]);

  // Faction Kanban grouping for Characters
  const factionGroups = useMemo(() => {
    const map = new Map<string, Character[]>();
    filteredChars.forEach((c) => {
      const key = c.faction?.trim() || "散修 / 未归属";
      map.set(key, [...(map.get(key) ?? []), c]);
    });
    return Array.from(map.entries());
  }, [filteredChars]);

  if (!currentProjectId) {
    return (
      <EmptyState
        title="未选择作品"
        desc="请先在「作品书架」创建或选择一部作品，结构化设定圣经会按 6 个维度存储到 SQLite。"
      />
    );
  }

  const tabs: { key: BibleTab; label: string; count: number; icon: typeof BookOpen }[] = [
    { key: "rules", label: "世界观铁律", count: rules.length, icon: ShieldAlert },
    { key: "characters", label: "人物档案", count: characters.length, icon: Users },
    { key: "timeline", label: "时间线", count: timeline.length, icon: Clock },
    { key: "items", label: "物品账本", count: items.length, icon: Package },
    { key: "skills", label: "技能/功法", count: skills.length, icon: Sparkles },
    { key: "hooks", label: "伏笔账本", count: hooks.length, icon: Anchor },
  ];

  const renderViewToggle = () => {
    const cur = subViews[activeTab];
    const setView = (v: SubViewMap[typeof activeTab]) =>
      setSubViews((prev) => ({ ...prev, [activeTab]: v }));

    const options: { key: string; label: string; icon: typeof LayoutGrid }[] =
      activeTab === "characters"
        ? [
            { key: "cards", label: "立绘卡", icon: LayoutGrid },
            { key: "kanban", label: "阵营看板", icon: Kanban },
            { key: "table", label: "表格", icon: Table2 },
          ]
        : activeTab === "timeline"
          ? [
              { key: "vertical", label: "垂直轴", icon: Clock },
              { key: "horizontal", label: "横向卷轴", icon: LayoutGrid },
              { key: "table", label: "表格", icon: Table2 },
            ]
          : activeTab === "hooks"
            ? [
                { key: "kanban", label: "进度看板", icon: Kanban },
                { key: "table", label: "表格", icon: Table2 },
              ]
            : [
                { key: "cards", label: "图鉴卡", icon: LayoutGrid },
                { key: "table", label: "表格", icon: Table2 },
              ];

    return (
      <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80">
        {options.map((opt) => {
          const Icon = opt.icon;
          const active = cur === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => setView(opt.key as never)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                active ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            {projectTitle ? `${projectTitle} · 结构化设定圣经` : "结构化设定圣经"}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            SQLite 唯一真相源。每章定稿提交时自动更新角色、道具、技能、时间线与伏笔状态。
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={openSnapshots}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 shadow-xs transition"
          >
            <History className="w-4 h-4 text-slate-500" />
            按章状态回溯
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium shadow-xs transition"
          >
            <Plus className="w-4 h-4" />
            新增条目
          </button>
        </div>
      </div>

      {/* Category Tabs + View Switcher + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 bg-white border border-slate-200 rounded-2xl p-1.5 shadow-xs">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition ${
                  active
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] sf-tabular ${
                    active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {renderViewToggle()}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="筛选当前分类关键词..."
              className="w-56 pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400"
            />
          </div>
        </div>
      </div>

      {/* Body */}
      {loading ? (
        <div className="py-20 flex items-center justify-center text-sm text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin mr-2 text-indigo-500" />
          加载设定数据中...
        </div>
      ) : (
        <>
          {/* 1. WORLD RULES */}
          {activeTab === "rules" &&
            (subViews.rules === "cards" ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {filteredRules.map((rule) => {
                  const isP1 = rule.priority === 1;
                  return (
                    <div
                      key={rule.id}
                      className={`group bg-white rounded-2xl border border-slate-200 p-5 shadow-xs hover:shadow-md transition flex flex-col justify-between gap-3 ${
                        isP1 ? "border-l-4 border-l-rose-500" : "border-l-4 border-l-indigo-400"
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3 mb-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                                isP1
                                  ? "bg-rose-50 text-rose-700 border border-rose-200"
                                  : "bg-indigo-50 text-indigo-700 border border-indigo-200"
                              }`}
                            >
                              P{rule.priority} {isP1 ? "绝对铁律" : "世界法则"}
                            </span>
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                              {rule.category}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => openEditModal(rule)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(rule.id, rule.title)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <h3 className="text-base font-semibold text-slate-900">{rule.title}</h3>
                        <p className="text-xs text-slate-600 leading-relaxed mt-2 whitespace-pre-wrap">
                          {rule.content}
                        </p>
                      </div>

                      {rule.tags?.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                          {rule.tags.map((tag) => (
                            <span
                              key={tag}
                              className="text-[10px] px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-slate-500"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">优先级</th>
                      <th className="px-4 py-3 font-medium">分类</th>
                      <th className="px-4 py-3 font-medium">铁律标题</th>
                      <th className="px-4 py-3 font-medium">规则详述</th>
                      <th className="px-4 py-3 font-medium text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRules.map((rule) => (
                      <tr key={rule.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full font-medium ${
                              rule.priority === 1
                                ? "bg-rose-50 text-rose-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            P{rule.priority}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{rule.category}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900">{rule.title}</td>
                        <td className="px-4 py-3 text-slate-600 max-w-md">{rule.content}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditModal(rule)}
                            className="p-1.5 text-slate-400 hover:text-indigo-600"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(rule.id, rule.title)}
                            className="p-1.5 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {/* 2. CHARACTERS */}
          {activeTab === "characters" &&
            (subViews.characters === "cards" ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredChars.map((ch) => {
                  const st = charStatusMeta(ch.status);
                  const initial = (ch.name || "?").slice(0, 1);
                  return (
                    <div
                      key={ch.id}
                      className="group bg-white border border-slate-200 rounded-2xl p-5 shadow-xs hover:shadow-md hover:border-indigo-200 transition flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`relative w-12 h-12 rounded-2xl bg-gradient-to-br ${avatarGradient(
                                ch.name,
                              )} text-white flex items-center justify-center text-lg font-bold shrink-0 shadow-xs`}
                            >
                              {initial}
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${st.dot}`}
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-base font-bold text-slate-900 truncate">
                                  {ch.name}
                                </h3>
                                <span
                                  className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${st.pill}`}
                                >
                                  {st.label}
                                </span>
                              </div>
                              {Array.isArray(ch.aliases) && ch.aliases.length > 0 && (
                                <div className="text-[11px] text-slate-400 truncate mt-0.5">
                                  别称：{ch.aliases.join("、")}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-0.5 opacity-75 group-hover:opacity-100 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditModal(ch)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(ch.id, ch.name)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          {ch.role && (
                            <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-medium">
                              {charRoleLabel(ch.role)}
                            </span>
                          )}
                          {ch.faction && (
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                              {ch.faction}
                            </span>
                          )}
                          {ch.power_level && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700">
                              {ch.power_level}
                            </span>
                          )}
                          {ch.location && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-slate-600">
                              <MapPin className="w-3 h-3 text-slate-400" />
                              {ch.location}
                            </span>
                          )}
                        </div>

                        <div className="space-y-2 text-xs">
                          {ch.motivation && (
                            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-0.5">
                                核心动机与执念
                              </div>
                              <div className="text-slate-700 leading-relaxed">{ch.motivation}</div>
                            </div>
                          )}
                          {(ch.personality || ch.voice_style) && (
                            <div className="text-slate-600 leading-relaxed">
                              <span className="font-medium text-slate-800">性格/言辞：</span>
                              {[ch.personality, ch.voice_style].filter(Boolean).join(" · ")}
                            </div>
                          )}
                          {ch.knowledge && (
                            <div className="p-2.5 rounded-xl bg-indigo-50/50 border border-indigo-100 text-slate-700 leading-relaxed">
                              <span className="text-[10px] font-semibold text-indigo-600 block mb-0.5">
                                当前信息边界（已知情报）
                              </span>
                              {ch.knowledge}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : subViews.characters === "kanban" ? (
              <div className="flex gap-4 overflow-x-auto pb-3">
                {factionGroups.map(([faction, list]) => (
                  <div
                    key={faction}
                    className="w-80 shrink-0 bg-slate-100/80 border border-slate-200 rounded-2xl p-3 flex flex-col gap-2.5"
                  >
                    <div className="flex items-center justify-between px-1 py-0.5">
                      <span className="text-xs font-bold text-slate-800">{faction}</span>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-white text-slate-500 border border-slate-200 sf-tabular">
                        {list.length} 人
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {list.map((ch) => {
                        const st = charStatusMeta(ch.status);
                        return (
                          <div
                            key={ch.id}
                            onClick={() => openEditModal(ch)}
                            className="bg-white border border-slate-200 rounded-xl p-3 shadow-xs hover:border-indigo-300 cursor-pointer transition space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`w-7 h-7 rounded-lg bg-gradient-to-br ${avatarGradient(
                                    ch.name,
                                  )} text-white text-xs font-bold flex items-center justify-center`}
                                >
                                  {ch.name.slice(0, 1)}
                                </span>
                                <div>
                                  <div className="text-xs font-semibold text-slate-900">{ch.name}</div>
                                  <div className="text-[10px] text-slate-400">{charRoleLabel(ch.role)}</div>
                                </div>
                              </div>
                              <span className={`text-[10px] px-1.5 py-0.5 rounded-full border ${st.pill}`}>
                                {st.label}
                              </span>
                            </div>
                            {ch.power_level && (
                              <div className="text-[11px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md inline-block">
                                {ch.power_level}
                              </div>
                            )}
                            {ch.motivation && (
                              <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                                {ch.motivation}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">角色名</th>
                      <th className="px-4 py-3 font-medium">定位 / 阵营</th>
                      <th className="px-4 py-3 font-medium">境界实力</th>
                      <th className="px-4 py-3 font-medium">位置 / 状态</th>
                      <th className="px-4 py-3 font-medium">核心动机</th>
                      <th className="px-4 py-3 font-medium text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredChars.map((ch) => (
                      <tr key={ch.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-semibold text-slate-900">{ch.name}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {charRoleLabel(ch.role)} · {ch.faction || "—"}
                        </td>
                        <td className="px-4 py-3 text-amber-700">{ch.power_level || "—"}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {ch.location || "—"} ({charStatusMeta(ch.status).label})
                        </td>
                        <td className="px-4 py-3 text-slate-600 max-w-xs truncate">
                          {ch.motivation}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditModal(ch)}
                            className="p-1.5 text-slate-400 hover:text-indigo-600"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(ch.id, ch.name)}
                            className="p-1.5 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {/* 3. TIMELINE */}
          {activeTab === "timeline" &&
            (subViews.timeline === "vertical" ? (
              <div className="relative pl-8 space-y-4">
                <div className="absolute left-3.5 top-2 bottom-2 w-0.5 bg-gradient-to-b from-indigo-500 via-violet-400 to-slate-200" />
                {filteredTimeline.map((ev, idx) => {
                  const parentEv = ev.causal_parent_id ? timelineMap.get(ev.causal_parent_id) : undefined;
                  return (
                    <div key={ev.id} className="relative group">
                      <div className="absolute -left-8 top-4 w-7 h-7 rounded-full bg-white border-2 border-indigo-500 text-indigo-700 text-[11px] font-bold flex items-center justify-center shadow-xs sf-tabular">
                        {idx + 1}
                      </div>
                      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs hover:border-indigo-200 hover:shadow-md transition">
                        <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200 text-xs font-semibold">
                              {ev.story_time || `节点 #${ev.sort_order}`}
                            </span>
                            {ev.location && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px]">
                                <MapPin className="w-3 h-3" />
                                {ev.location}
                              </span>
                            )}
                            {parentEv && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px]">
                                因果承接自：{parentEv.title}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => openEditModal(ev)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(ev.id, ev.title)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <h3 className="text-base font-bold text-slate-900">{ev.title}</h3>
                        <p className="text-xs text-slate-600 leading-relaxed mt-1.5">{ev.description}</p>

                        {ev.character_ids?.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-3 pt-2.5 border-t border-slate-100">
                            <span className="text-[11px] text-slate-400 mr-1">出场角色：</span>
                            {ev.character_ids.map((cid) => {
                              const c = charMap.get(cid);
                              return (
                                <span
                                  key={cid}
                                  className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-medium"
                                >
                                  {c?.name ?? cid}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : subViews.timeline === "horizontal" ? (
              <div className="overflow-x-auto pb-4">
                <div className="inline-flex items-stretch gap-4 min-w-full py-2">
                  {filteredTimeline.map((ev, idx) => {
                    const parentEv = ev.causal_parent_id ? timelineMap.get(ev.causal_parent_id) : undefined;
                    return (
                      <div key={ev.id} className="flex items-center gap-3">
                        <div className="w-80 shrink-0 h-full bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-3">
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200">
                                {idx + 1}. {ev.story_time}
                              </span>
                              <button
                                type="button"
                                onClick={() => openEditModal(ev)}
                                className="p-1 text-slate-400 hover:text-indigo-600"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <h3 className="text-sm font-bold text-slate-900">{ev.title}</h3>
                            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                              {ev.description}
                            </p>
                          </div>

                          <div className="space-y-1.5 pt-2 border-t border-slate-100">
                            {parentEv && (
                              <div className="text-[11px] text-amber-700 truncate">
                                承接：{parentEv.title}
                              </div>
                            )}
                            <div className="flex flex-wrap gap-1">
                              {(ev.character_ids ?? []).map((cid) => (
                                <span
                                  key={cid}
                                  className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px]"
                                >
                                  {charMap.get(cid)?.name ?? cid}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                        {idx < filteredTimeline.length - 1 && (
                          <ArrowRight className="w-5 h-5 text-slate-300 shrink-0" />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">顺序</th>
                      <th className="px-4 py-3 font-medium">故事时间</th>
                      <th className="px-4 py-3 font-medium">事件标题</th>
                      <th className="px-4 py-3 font-medium">地点</th>
                      <th className="px-4 py-3 font-medium">事件详述</th>
                      <th className="px-4 py-3 font-medium text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTimeline.map((ev) => (
                      <tr key={ev.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 sf-tabular">{ev.sort_order}</td>
                        <td className="px-4 py-3 text-violet-700 font-medium">{ev.story_time}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900">{ev.title}</td>
                        <td className="px-4 py-3 text-slate-500">{ev.location || "—"}</td>
                        <td className="px-4 py-3 text-slate-600 max-w-md truncate">{ev.description}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditModal(ev)}
                            className="p-1.5 text-slate-400 hover:text-indigo-600"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(ev.id, ev.title)}
                            className="p-1.5 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {/* 4. ITEMS */}
          {activeTab === "items" &&
            (subViews.items === "cards" ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredItems.map((it) => {
                  const gm = itemGradeMeta(it.grade);
                  const owner = it.owner_character_id ? charMap.get(it.owner_character_id) : undefined;
                  return (
                    <div
                      key={it.id}
                      className={`group rounded-2xl border overflow-hidden shadow-xs hover:shadow-md transition flex flex-col justify-between ${gm.card}`}
                    >
                      <div className={`h-1.5 w-full ${gm.band}`} />
                      <div className="p-5 flex-1 flex flex-col justify-between gap-3">
                        <div>
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${gm.badge}`}
                              >
                                {it.grade || "常品"}
                              </span>
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                                {it.category || "器物"}
                              </span>
                            </div>
                            <div className="flex items-center gap-1">
                              <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-slate-900 text-white sf-tabular">
                                ×{it.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => openEditModal(it)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-white/80"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(it.id, it.name)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-white/80"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <h3 className="text-base font-bold text-slate-900">{it.name}</h3>
                          <p className="text-xs text-slate-600 leading-relaxed mt-2">
                            {it.description || "暂无器物详述"}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200/70 text-[11px] text-slate-600">
                          <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                            <Users className="w-3.5 h-3.5 text-indigo-500" />
                            {owner ? owner.name : "无主 / 遗落"}
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <MapPin className="w-3 h-3" />
                            {it.location || "未知方位"} · {it.status || "完整"}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">物品名称</th>
                      <th className="px-4 py-3 font-medium">品阶 / 类别</th>
                      <th className="px-4 py-3 font-medium">持有人</th>
                      <th className="px-4 py-3 font-medium">数量 / 状态</th>
                      <th className="px-4 py-3 font-medium text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredItems.map((it) => (
                      <tr key={it.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-semibold text-slate-900">{it.name}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {it.grade} · {it.category}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {(it.owner_character_id && charMap.get(it.owner_character_id)?.name) || "无主"}
                        </td>
                        <td className="px-4 py-3 text-slate-600 sf-tabular">
                          ×{it.quantity} · {it.status}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditModal(it)}
                            className="p-1.5 text-slate-400 hover:text-indigo-600"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(it.id, it.name)}
                            className="p-1.5 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {/* 5. SKILLS */}
          {activeTab === "skills" &&
            (subViews.skills === "cards" ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredSkills.map((sk) => {
                  const score = proficiencyScore(sk.proficiency);
                  const owner = sk.owner_character_id ? charMap.get(sk.owner_character_id) : undefined;
                  return (
                    <div
                      key={sk.id}
                      className="group bg-white border border-slate-200 rounded-2xl p-5 shadow-xs hover:shadow-md hover:border-sky-200 transition flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5 mb-1">
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                                {sk.category || "功法"}
                              </span>
                              <span className="text-[11px] font-medium text-slate-500">
                                持有：{owner ? owner.name : "未绑定"}
                              </span>
                            </div>
                            <h3 className="text-base font-bold text-slate-900">{sk.name}</h3>
                          </div>

                          <div className="flex items-center gap-0.5 opacity-75 group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => openEditModal(sk)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(sk.id, sk.name)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* 5-step Proficiency Meter */}
                        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                          <div className="flex items-center justify-between text-[11px] mb-1.5">
                            <span className="text-slate-500">掌握火候</span>
                            <span className="font-semibold text-sky-700">
                              {sk.proficiency || "初窥门径"} ({score}/5)
                            </span>
                          </div>
                          <div className="grid grid-cols-5 gap-1">
                            {[1, 2, 3, 4, 5].map((lv) => (
                              <div
                                key={lv}
                                className={`h-1.5 rounded-full transition-colors ${
                                  lv <= score ? "bg-sky-500" : "bg-slate-200"
                                }`}
                              />
                            ))}
                          </div>
                        </div>

                        {sk.description && (
                          <p className="text-xs text-slate-600 leading-relaxed">{sk.description}</p>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                        <div className="p-2 rounded-lg bg-slate-50">
                          <span className="text-[10px] text-slate-400 block">前置条件</span>
                          <span className="text-slate-700 font-medium">
                            {sk.prerequisites || "无特殊前置"}
                          </span>
                        </div>
                        <div className="p-2 rounded-lg bg-rose-50/50">
                          <span className="text-[10px] text-rose-500 block">代价 / 冷却</span>
                          <span className="text-slate-700 font-medium">
                            {sk.cost_cooldown || "常规消耗"}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">技能 / 功法</th>
                      <th className="px-4 py-3 font-medium">持有者</th>
                      <th className="px-4 py-3 font-medium">熟练度</th>
                      <th className="px-4 py-3 font-medium">前置条件 / 代价冷却</th>
                      <th className="px-4 py-3 font-medium text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSkills.map((sk) => (
                      <tr key={sk.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-semibold text-slate-900">{sk.name}</td>
                        <td className="px-4 py-3 text-slate-700">
                          {(sk.owner_character_id && charMap.get(sk.owner_character_id)?.name) || "—"}
                        </td>
                        <td className="px-4 py-3 text-sky-700 font-medium">{sk.proficiency}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {[sk.prerequisites, sk.cost_cooldown].filter(Boolean).join(" / ") || "—"}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditModal(sk)}
                            className="p-1.5 text-slate-400 hover:text-indigo-600"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(sk.id, sk.name)}
                            className="p-1.5 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {/* 6. PLOT HOOKS */}
          {activeTab === "hooks" &&
            (subViews.hooks === "kanban" ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
                {HOOK_STAGES.map((stage) => {
                  const stageHooks = filteredHooks.filter(
                    (h) => normalizeHookStatus(h.status) === stage.key,
                  );
                  return (
                    <div
                      key={stage.key}
                      className={`bg-slate-100/80 border border-slate-200 border-t-4 ${stage.accent} rounded-2xl p-3 space-y-2.5`}
                    >
                      <div className="flex items-center justify-between px-1">
                        <span className="text-xs font-bold text-slate-800">{stage.label}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 sf-tabular">
                          {stageHooks.length}
                        </span>
                      </div>

                      <div className="space-y-2.5">
                        {stageHooks.map((hk) => {
                          const next = nextHookStatus(hk.status);
                          const nextLabel = HOOK_STAGES.find((s) => s.key === next)?.label;
                          return (
                            <div
                              key={hk.id}
                              className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs hover:border-indigo-300 transition space-y-2.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <h4 className="text-xs font-bold text-slate-900 leading-snug">
                                  {hk.title}
                                </h4>
                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(hk)}
                                    className="p-1 text-slate-400 hover:text-indigo-600"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(hk.id, hk.title)}
                                    className="p-1 text-slate-400 hover:text-rose-600"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>

                              <p className="text-[11px] text-slate-600 leading-relaxed">
                                {hk.premise}
                              </p>

                              <div className="flex flex-wrap gap-1.5 text-[10px] sf-tabular">
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                  埋设 Ch.{hk.planted_chapter || 0}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">
                                  预期 Ch.{hk.expected_payoff_chapter || "?"}
                                </span>
                                {hk.resolved_chapter > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">
                                    回收 Ch.{hk.resolved_chapter}
                                  </span>
                                )}
                              </div>

                              {hk.notes && (
                                <div className="text-[10px] text-slate-400 border-t border-slate-100 pt-1.5">
                                  {hk.notes}
                                </div>
                              )}

                              {next && nextLabel && (
                                <button
                                  type="button"
                                  onClick={() => handleAdvanceHook(hk)}
                                  className="w-full py-1.5 rounded-lg bg-slate-50 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 hover:border-indigo-200 text-[11px] font-medium inline-flex items-center justify-center gap-1 transition"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  推进至「{nextLabel}」
                                </button>
                              )}
                            </div>
                          );
                        })}
                        {stageHooks.length === 0 && (
                          <div className="py-6 text-center text-[11px] text-slate-400 border border-dashed border-slate-200 rounded-xl">
                            暂无此阶段伏笔
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">伏笔标题</th>
                      <th className="px-4 py-3 font-medium">状态</th>
                      <th className="px-4 py-3 font-medium">章节跨度</th>
                      <th className="px-4 py-3 font-medium">核心谜面</th>
                      <th className="px-4 py-3 font-medium text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredHooks.map((hk) => {
                      const st = normalizeHookStatus(hk.status);
                      const stMeta = HOOK_STAGES.find((s) => s.key === st)!;
                      return (
                        <tr key={hk.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-semibold text-slate-900">{hk.title}</td>
                          <td className="px-4 py-3">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] ${stMeta.badge}`}>
                              {stMeta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-600 sf-tabular">
                            Ch.{hk.planted_chapter} → 预期 Ch.{hk.expected_payoff_chapter}
                          </td>
                          <td className="px-4 py-3 text-slate-600 max-w-md truncate">{hk.premise}</td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditModal(hk)}
                              className="p-1.5 text-slate-400 hover:text-indigo-600"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(hk.id, hk.title)}
                              className="p-1.5 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ))}
        </>
      )}

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {editingId ? "编辑设定条目" : "新增设定条目"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3 text-xs">
              {activeTab === "rules" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">分类</span>
                      <input
                        type="text"
                        value={String(formData.category ?? "")}
                        onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">优先级</span>
                      <select
                        value={Number(formData.priority ?? 1)}
                        onChange={(e) => setFormData({ ...formData, priority: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      >
                        <option value={1}>P1 · 绝对铁律（不可违背）</option>
                        <option value={2}>P2 · 常态规则</option>
                        <option value={3}>P3 · 背景常识</option>
                      </select>
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">标题</span>
                    <input
                      type="text"
                      required
                      value={String(formData.title ?? "")}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">规则详述</span>
                    <textarea
                      rows={4}
                      required
                      value={String(formData.content ?? "")}
                      onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">标签（逗号分隔）</span>
                    <input
                      type="text"
                      value={String(formData.tagsText ?? "")}
                      onChange={(e) => setFormData({ ...formData, tagsText: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                </>
              )}

              {activeTab === "characters" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">姓名</span>
                      <input
                        type="text"
                        required
                        value={String(formData.name ?? "")}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">状态</span>
                      <select
                        value={String(formData.status ?? "alive")}
                        onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      >
                        <option value="alive">活跃</option>
                        <option value="injured">负伤</option>
                        <option value="missing">失踪</option>
                        <option value="dead">已故</option>
                      </select>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">角色定位</span>
                      <select
                        value={String(formData.role ?? "重要配角")}
                        onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      >
                        <option value="主角">主角</option>
                        <option value="核心搭档">核心搭档</option>
                        <option value="重要配角">重要配角</option>
                        <option value="反派/对手">反派/对手</option>
                        <option value="幕后黑手">幕后黑手</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">所属阵营</span>
                      <input
                        type="text"
                        value={String(formData.faction ?? "")}
                        onChange={(e) => setFormData({ ...formData, faction: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">境界 / 实力</span>
                      <input
                        type="text"
                        value={String(formData.power_level ?? "")}
                        onChange={(e) => setFormData({ ...formData, power_level: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">当前位置</span>
                      <input
                        type="text"
                        value={String(formData.location ?? "")}
                        onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">性格特征</span>
                    <input
                      type="text"
                      value={String(formData.personality ?? "")}
                      onChange={(e) => setFormData({ ...formData, personality: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">核心动机</span>
                    <textarea
                      rows={2}
                      value={String(formData.motivation ?? "")}
                      onChange={(e) => setFormData({ ...formData, motivation: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">当前已知情报（信息边界）</span>
                    <textarea
                      rows={2}
                      value={String(formData.knowledge ?? "")}
                      onChange={(e) => setFormData({ ...formData, knowledge: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                </>
              )}

              {activeTab === "timeline" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">故事时间</span>
                      <input
                        type="text"
                        required
                        value={String(formData.story_time ?? "")}
                        onChange={(e) => setFormData({ ...formData, story_time: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">排序序号</span>
                      <input
                        type="number"
                        value={Number(formData.sort_order ?? 1)}
                        onChange={(e) => setFormData({ ...formData, sort_order: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">事件标题</span>
                    <input
                      type="text"
                      required
                      value={String(formData.title ?? "")}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">地点</span>
                      <input
                        type="text"
                        value={String(formData.location ?? "")}
                        onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">因果前置事件</span>
                      <select
                        value={String(formData.causal_parent_id ?? "")}
                        onChange={(e) =>
                          setFormData({ ...formData, causal_parent_id: e.target.value })
                        }
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      >
                        <option value="">无</option>
                        {timeline
                          .filter((t) => t.id !== editingId)
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.title}
                            </option>
                          ))}
                      </select>
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">事件详述</span>
                    <textarea
                      rows={3}
                      value={String(formData.description ?? "")}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                </>
              )}

              {activeTab === "items" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">名称</span>
                      <input
                        type="text"
                        required
                        value={String(formData.name ?? "")}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">品阶</span>
                      <input
                        type="text"
                        value={String(formData.grade ?? "")}
                        onChange={(e) => setFormData({ ...formData, grade: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">类别</span>
                      <input
                        type="text"
                        value={String(formData.category ?? "")}
                        onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">数量</span>
                      <input
                        type="number"
                        value={Number(formData.quantity ?? 1)}
                        onChange={(e) => setFormData({ ...formData, quantity: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">状态</span>
                      <input
                        type="text"
                        value={String(formData.status ?? "")}
                        onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">持有人</span>
                      <select
                        value={String(formData.owner_character_id ?? "")}
                        onChange={(e) =>
                          setFormData({ ...formData, owner_character_id: e.target.value })
                        }
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      >
                        <option value="">无主 / 遗落</option>
                        {characters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">位置</span>
                      <input
                        type="text"
                        value={String(formData.location ?? "")}
                        onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">详述</span>
                    <textarea
                      rows={3}
                      value={String(formData.description ?? "")}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                </>
              )}

              {activeTab === "skills" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">技能/功法名称</span>
                      <input
                        type="text"
                        required
                        value={String(formData.name ?? "")}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">熟练度</span>
                      <select
                        value={String(formData.proficiency ?? "初窥门径")}
                        onChange={(e) => setFormData({ ...formData, proficiency: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      >
                        {PROFICIENCY_LEVELS.map((lv) => (
                          <option key={lv} value={lv}>
                            {lv}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">持有者</span>
                      <select
                        value={String(formData.owner_character_id ?? "")}
                        onChange={(e) =>
                          setFormData({ ...formData, owner_character_id: e.target.value })
                        }
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      >
                        <option value="">未绑定</option>
                        {characters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">分类</span>
                      <input
                        type="text"
                        value={String(formData.category ?? "")}
                        onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">前置条件</span>
                    <input
                      type="text"
                      value={String(formData.prerequisites ?? "")}
                      onChange={(e) => setFormData({ ...formData, prerequisites: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">代价与冷却</span>
                    <input
                      type="text"
                      value={String(formData.cost_cooldown ?? "")}
                      onChange={(e) => setFormData({ ...formData, cost_cooldown: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">描述</span>
                    <textarea
                      rows={3}
                      value={String(formData.description ?? "")}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                </>
              )}

              {activeTab === "hooks" && (
                <>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">伏笔标题</span>
                    <input
                      type="text"
                      required
                      value={String(formData.title ?? "")}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">当前阶段</span>
                      <select
                        value={normalizeHookStatus(String(formData.status ?? "planted"))}
                        onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      >
                        {HOOK_STAGES.map((st) => (
                          <option key={st.key} value={st.key}>
                            {st.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">回收时机</span>
                      <input
                        type="text"
                        value={String(formData.payoff_timing ?? "")}
                        onChange={(e) => setFormData({ ...formData, payoff_timing: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">埋设章</span>
                      <input
                        type="number"
                        value={Number(formData.planted_chapter ?? 1)}
                        onChange={(e) =>
                          setFormData({ ...formData, planted_chapter: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">预期回收章</span>
                      <input
                        type="number"
                        value={Number(formData.expected_payoff_chapter ?? 10)}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            expected_payoff_chapter: Number(e.target.value),
                          })
                        }
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium">实际回收章</span>
                      <input
                        type="number"
                        value={Number(formData.resolved_chapter ?? 0)}
                        onChange={(e) =>
                          setFormData({ ...formData, resolved_chapter: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">核心谜面 / 埋笔方式</span>
                    <textarea
                      rows={3}
                      value={String(formData.premise ?? "")}
                      onChange={(e) => setFormData({ ...formData, premise: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-slate-600 font-medium">作者备注</span>
                    <input
                      type="text"
                      value={String(formData.notes ?? "")}
                      onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </label>
                </>
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-600"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium disabled:opacity-50"
              >
                {saving ? "保存中..." : "保存"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Snapshot Replay Modal */}
      {snapshotModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">按章状态快照回溯</h3>
              </div>
              <button
                type="button"
                onClick={() => setSnapshotModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 flex">
              <div className="w-56 border-r border-slate-200 p-3 space-y-1.5 overflow-y-auto bg-slate-50">
                {loadingSnapshots ? (
                  <div className="text-xs text-slate-400 p-3">加载中...</div>
                ) : snapshots.length === 0 ? (
                  <div className="text-xs text-slate-400 p-3">暂无章节快照（提交定稿后自动生成）</div>
                ) : (
                  snapshots.map((snap) => (
                    <button
                      key={snap.id}
                      type="button"
                      onClick={() => setSelectedSnapshot(snap)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs transition ${
                        selectedSnapshot?.id === snap.id
                          ? "bg-indigo-600 text-white font-semibold"
                          : "bg-white border border-slate-200 text-slate-700 hover:border-indigo-300"
                      }`}
                    >
                      <div>第 {snap.chapter_number} 章定稿快照</div>
                      <div
                        className={`text-[10px] mt-0.5 ${
                          selectedSnapshot?.id === snap.id ? "text-indigo-100" : "text-slate-400"
                        }`}
                      >
                        {snap.created_at.slice(0, 16).replace("T", " ")}
                      </div>
                    </button>
                  ))
                )}
              </div>

              <div className="flex-1 p-5 overflow-y-auto text-xs space-y-4">
                {parsedSnapshot ? (
                  <>
                    <div className="grid grid-cols-4 gap-2">
                      <div className="p-3 rounded-xl bg-indigo-50 text-indigo-700">
                        <div className="text-[10px]">人物状态</div>
                        <div className="text-lg font-bold sf-tabular">
                          {parsedSnapshot.characters?.length ?? 0}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-amber-50 text-amber-700">
                        <div className="text-[10px]">物品账本</div>
                        <div className="text-lg font-bold sf-tabular">
                          {parsedSnapshot.items?.length ?? 0}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-sky-50 text-sky-700">
                        <div className="text-[10px]">功法记录</div>
                        <div className="text-lg font-bold sf-tabular">
                          {parsedSnapshot.skills?.length ?? 0}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700">
                        <div className="text-[10px]">伏笔账本</div>
                        <div className="text-lg font-bold sf-tabular">
                          {parsedSnapshot.hooks?.length ?? 0}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h4 className="font-semibold text-slate-800">当时人物快照</h4>
                      <div className="grid grid-cols-2 gap-2">
                        {(parsedSnapshot.characters ?? []).map((c) => (
                          <div
                            key={c.id}
                            className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/60"
                          >
                            <div className="font-semibold text-slate-900">
                              {c.name} · {c.power_level || "未知境界"}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {c.location} · {c.status}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="text-slate-400 text-center py-12">请选择左侧某一章定稿快照查看</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
