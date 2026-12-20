import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  FileText,
  Kanban,
  Layers,
  ListChecks,
  PenTool,
  Plus,
  Save,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  Zap,
} from "lucide-react";
import { api } from "../api/client";
import type {
  BoundEntities,
  Chapter,
  Character,
  Item,
  PlotHook,
  Project,
  Skill,
  Storyline,
  Volume,
  WorldRule,
} from "../api/types";
import { useAppStore } from "../store/useAppStore";
import { AutopilotModal } from "../components/AutopilotModal";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";

type OutlineView = "storyboard" | "detail";

function chapterStatusMeta(status: string) {
  const s = (status || "").toLowerCase();
  if (s === "committed" || s === "canon") {
    return { label: "已定稿", pill: "bg-emerald-50 text-emerald-700 border-emerald-200", bar: "bg-emerald-500" };
  }
  if (s === "audited") {
    return { label: "已审校", pill: "bg-indigo-50 text-indigo-700 border-indigo-200", bar: "bg-indigo-500" };
  }
  if (s === "drafted") {
    return { label: "草稿中", pill: "bg-amber-50 text-amber-700 border-amber-200", bar: "bg-amber-500" };
  }
  return { label: "构思中", pill: "bg-slate-100 text-slate-600 border-slate-200", bar: "bg-slate-400" };
}

export function OutlinePage({ project }: { project: Project | null }) {
  const { setChapterId, setTab, notify, bibleVersion } = useAppStore();
  const [viewMode, setViewMode] = useState<OutlineView>("storyboard");

  const [volumes, setVolumes] = useState<Volume[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [selected, setSelected] = useState<Chapter | null>(null);

  const [chars, setChars] = useState<Character[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [hooks, setHooks] = useState<PlotHook[]>([]);
  const [rules, setRules] = useState<WorldRule[]>([]);
  const [storylines, setStorylines] = useState<Storyline[]>([]);
  const [slOpen, setSlOpen] = useState(false);
  const [slTitle, setSlTitle] = useState("");
  const [slKind, setSlKind] = useState<"main" | "sub" | "character">("main");
  const [slBeatsText, setSlBeatsText] = useState("");
  const [slCharIds, setSlCharIds] = useState<string[]>([]);

  const [newVolTitle, setNewVolTitle] = useState("");
  const [newChTitle, setNewChTitle] = useState("");
  const [autopilotOpen, setAutopilotOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importVolumeId, setImportVolumeId] = useState("");
  const [importCommitted, setImportCommitted] = useState(false);
  const [importing, setImporting] = useState(false);

  const detectedImportCount = useMemo(() => {
    if (!importText.trim()) return 0;
    const lines = importText.replace(/\r\n/g, "\n").split("\n");
    const re = /^(?:#{1,3}\s+)?(?:第[零一二三四五六七八九十百千万0-9]+[章回节卷]|Chapter\s+\d+|楔子|序章|序幕|尾声|番外)/;
    const mdRe = /^##\s+/;
    let count = 0;
    for (const l of lines) {
      const t = l.trim();
      if (t.length <= 60 && (re.test(t) || mdRe.test(t))) count++;
    }
    return count > 0 ? count : 1;
  }, [importText]);

  const loadAll = async () => {
    if (!project) return;
    try {
      const [vs, cs, chs, its, sks, hks, rls, sls] = await Promise.all([
        api.listVolumes(project.id),
        api.listChapters(project.id),
        api.listCharacters(project.id),
        api.listItems(project.id),
        api.listSkills(project.id),
        api.listHooks(project.id),
        api.listRules(project.id),
        api.listStorylines(project.id),
      ]);
      setVolumes((vs ?? []).slice().sort((a, b) => a.sort_order - b.sort_order));
      setChapters((cs ?? []).slice().sort((a, b) => a.chapter_number - b.chapter_number));
      setChars(chs ?? []);
      setItems(its ?? []);
      setSkills(sks ?? []);
      setHooks(hks ?? []);
      setRules(rls ?? []);
      setStorylines(sls ?? []);
      if (cs.length > 0 && (!selected || !cs.some((c) => c.id === selected.id))) {
        setSelected(cs[0]);
      }
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  useEffect(() => {
    void loadAll();
  }, [project?.id]);

  useEffect(() => {
    if (bibleVersion > 0) void loadAll();
  }, [bibleVersion]);

  const addStoryline = async () => {
    if (!project || !slTitle.trim()) return;
    const beatTitles = slBeatsText
      .split(/[→\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await api.createStoryline(project.id, {
        title: slTitle.trim(),
        kind: slKind,
        beats: beatTitles.map((title) => ({ title, done: false })),
        character_ids: slCharIds,
      });
      setSlTitle("");
      setSlBeatsText("");
      setSlCharIds([]);
      setSlOpen(false);
      notify("故事线已创建", "success");
      await loadAll();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const toggleStorylineBeat = async (sl: Storyline, idx: number) => {
    const nextBeats = (sl.beats ?? []).map((b, i) => (i === idx ? { ...b, done: !b.done } : b));
    try {
      const updated = await api.updateStoryline(sl.id, { beats: nextBeats });
      setStorylines((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const saveStorylineState = async (sl: Storyline, currentState: string) => {
    if (currentState === sl.current_state) return;
    try {
      const updated = await api.updateStoryline(sl.id, { current_state: currentState });
      setStorylines((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const removeStoryline = async (id: string) => {
    try {
      await api.deleteStoryline(id);
      setStorylines((prev) => prev.filter((item) => item.id !== id));
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const charMap = useMemo(() => {
    const m = new Map<string, Character>();
    chars.forEach((c) => m.set(c.id, c));
    return m;
  }, [chars]);

  const maxChapterNum = chapters.reduce((m, c) => Math.max(m, c.chapter_number), 0);
  const latestChapter = chapters[chapters.length - 1] ?? null;

  const overdueHooks = useMemo(() => {
    return hooks.filter((h) => {
      if (h.status !== "planted" && h.status !== "advanced") return false;
      const due = h.expected_payoff_chapter > 0 && maxChapterNum >= h.expected_payoff_chapter;
      const stale = h.last_advanced_chapter > 0 && maxChapterNum - h.last_advanced_chapter >= 5;
      return due || stale;
    });
  }, [hooks, maxChapterNum]);

  const sparkPoints = useMemo(() => {
    if (chapters.length < 2) return "";
    const w = 140;
    const h = 30;
    const maxWords = Math.max(project?.target_words || 3000, ...chapters.map((c) => c.word_count || 0), 1);
    return chapters
      .map((c, idx) => {
        const x = (idx / (chapters.length - 1)) * w;
        const y = h - Math.round(((c.word_count || 0) / maxWords) * (h - 6)) - 3;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [chapters, project?.target_words]);

  if (!project) {
    return <EmptyState title="未选择作品" desc="请先在「作品书架」创建或选择一个作品。" />;
  }

  const addVolume = async () => {
    if (!newVolTitle.trim()) return;
    try {
      await api.createVolume(project.id, { title: newVolTitle.trim(), sort_order: volumes.length + 1 });
      setNewVolTitle("");
      notify("已新建分卷", "success");
      await loadAll();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const addChapter = async (targetVolumeId?: string) => {
    const title = newChTitle.trim() || `第${chapters.length + 1}章`;
    try {
      const created = await api.createChapter(project.id, {
        title,
        volume_id: targetVolumeId ?? volumes[volumes.length - 1]?.id ?? "",
      });
      setNewChTitle("");
      setSelected(created);
      notify(`已创建「${created.title}」`, "success");
      await loadAll();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const toggleBind = (key: keyof BoundEntities, id: string) => {
    if (!selected) return;
    const list = selected.bound_entities[key];
    const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    setSelected({
      ...selected,
      bound_entities: { ...selected.bound_entities, [key]: next },
    });
  };

  const saveSelected = async () => {
    if (!selected) return;
    try {
      const updated = await api.updateChapter(selected.id, selected);
      setSelected(updated);
      notify("章节大纲与实体绑定已保存", "success");
      await loadAll();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const removeChapter = async (id: string) => {
    if (!confirm("确定删除该章节？")) return;
    try {
      await api.deleteChapter(id);
      if (selected?.id === id) setSelected(null);
      await loadAll();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const renderCheckGroup = (
    title: string,
    key: keyof BoundEntities,
    list: { id: string; label: string }[],
  ) => {
    const boundCount = selected?.bound_entities[key].length ?? 0;
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-xs font-semibold text-slate-800">
            {title} <span className="sf-tabular text-indigo-600">({boundCount}/{list.length})</span>
          </p>
          {list.length > 0 && selected && (
            <div className="flex gap-2 text-[11px] text-slate-500">
              <button
                type="button"
                onClick={() =>
                  setSelected({
                    ...selected,
                    bound_entities: { ...selected.bound_entities, [key]: list.map((x) => x.id) },
                  })
                }
                className="hover:text-slate-900"
              >
                全选
              </button>
              <button
                type="button"
                onClick={() =>
                  setSelected({
                    ...selected,
                    bound_entities: { ...selected.bound_entities, [key]: [] },
                  })
                }
                className="hover:text-slate-900"
              >
                清空
              </button>
            </div>
          )}
        </div>
        {list.length === 0 ? (
          <p className="text-xs text-slate-400">暂无条目</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {list.map((it) => {
              const checked = selected?.bound_entities[key].includes(it.id) ?? false;
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => toggleBind(key, it.id)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    checked
                      ? "border-indigo-600 bg-indigo-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-slate-900"
                  }`}
                >
                  {it.label}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderChapterCard = (ch: Chapter) => {
    const st = chapterStatusMeta(ch.status);
    const pct = Math.min(100, Math.round(((ch.word_count || 0) / 2500) * 100));
    const boundChars = (ch.bound_entities?.character_ids ?? [])
      .map((id) => charMap.get(id)?.name)
      .filter(Boolean) as string[];
    const totalBindings =
      (ch.bound_entities?.character_ids?.length ?? 0) +
      (ch.bound_entities?.item_ids?.length ?? 0) +
      (ch.bound_entities?.skill_ids?.length ?? 0) +
      (ch.bound_entities?.hook_ids?.length ?? 0) +
      (ch.bound_entities?.rule_ids?.length ?? 0);

    return (
      <div
        key={ch.id}
        onClick={() => {
          setSelected(ch);
          setViewMode("detail");
        }}
        className="group bg-white border border-slate-200 rounded-2xl p-4 shadow-xs hover:shadow-md hover:border-indigo-300 transition cursor-pointer flex flex-col justify-between gap-3"
      >
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[11px] font-bold sf-tabular">
                Ch.{ch.chapter_number}
              </span>
              <span className={`px-2 py-0.5 rounded-full border text-[10px] font-medium ${st.pill}`}>
                {st.label}
              </span>
            </div>
            <span className="text-[11px] text-slate-400 sf-tabular">{ch.word_count || 0} 字</span>
          </div>

          <h4 className="text-sm font-bold text-slate-900 group-hover:text-indigo-700 transition">
            {ch.title}
          </h4>

          <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
            {ch.outline || "尚未编写本章细纲，点击卡片即可补充细纲与绑定切片。"}
          </p>
        </div>

        <div className="space-y-2.5 pt-2 border-t border-slate-100">
          {boundChars.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <Users className="w-3 h-3 text-slate-400 mr-0.5" />
              {boundChars.slice(0, 4).map((name) => (
                <span
                  key={name}
                  className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-medium"
                >
                  {name}
                </span>
              ))}
              {boundChars.length > 4 && (
                <span className="text-[10px] text-slate-400">+{boundChars.length - 4}</span>
              )}
            </div>
          )}

          {/* Word Progress Bar */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] text-slate-400 sf-tabular">
              <span>已绑定 {totalBindings} 个设定切片</span>
              <span>篇幅 {pct}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
              <div className={`h-full rounded-full ${st.bar}`} style={{ width: `${pct}%` }} />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-slate-400 group-hover:text-indigo-600">
              点击编辑细纲与绑定
            </span>
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                setChapterId(ch.id);
                setTab("studio");
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white text-[11px] font-medium transition"
            >
              <PenTool className="w-3 h-3" />
              写作台
            </button>
          </div>
        </div>
      </div>
    );
  };

  const unassignedChapters = chapters.filter(
    (c) => !c.volume_id || !volumes.some((v) => v.id === c.volume_id),
  );

  const bindHookToLatest = async (hookId: string, hookTitle: string) => {
    if (!latestChapter) return;
    if (latestChapter.bound_entities.hook_ids.includes(hookId)) {
      notify(`「${hookTitle}」已绑定到第${latestChapter.chapter_number}章`, "info");
      return;
    }
    try {
      await api.updateChapter(latestChapter.id, {
        ...latestChapter,
        bound_entities: {
          ...latestChapter.bound_entities,
          hook_ids: [...latestChapter.bound_entities.hook_ids, hookId],
        },
      });
      notify(`已将伏笔「${hookTitle}」绑定到第${latestChapter.chapter_number}章`, "success");
      await loadAll();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + View Toggle */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {project.title} · 卷纲与章纲
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            规划分卷结构与章节节拍，精确绑定每章出场人物、道具与伏笔，让 AI 写作不跑偏、不浪费 Token。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutopilotOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
          >
            <Zap className="h-3.5 w-3.5" /> 批量连写队列
          </button>

          <button
            type="button"
            onClick={() => {
              setImportVolumeId(volumes[0]?.id ?? "");
              setImportOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-xs hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5 text-indigo-600" /> 导入稿件 (.txt/.md)
          </button>

          <div className="inline-flex items-center bg-white border border-slate-200 p-1 rounded-xl shadow-xs">
            <button
              type="button"
              onClick={() => setViewMode("storyboard")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                viewMode === "storyboard"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Kanban className="w-3.5 h-3.5" />
              故事节拍板
            </button>
            <button
              type="button"
              onClick={() => setViewMode("detail")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                viewMode === "detail"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <ListChecks className="w-3.5 h-3.5" />
              细纲与绑定详情
            </button>
          </div>
        </div>
      </div>

      {viewMode === "storyboard" ? (
        <div className="space-y-5">
          {/* Quick Creation Strip */}
          {overdueHooks.length > 0 && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-amber-400">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>伏笔超期 / 久未推进雷达（{overdueHooks.length} 条需关注）</span>
                </div>
                <span className="text-[11px] text-slate-500">点击可直接绑定到最新章节避免遗忘回收</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {overdueHooks.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => void bindHookToLatest(h.id, h.title)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-white/80 px-2.5 py-1 text-[11px] font-medium text-amber-800 hover:border-amber-400"
                  >
                    <span>《{h.title}》</span>
                    <span className="sf-tabular opacity-75">
                      预期 Ch.{h.expected_payoff_chapter || "?"}
                    </span>
                    {latestChapter && <span className="text-indigo-600">+ 绑至 Ch.{latestChapter.chapter_number}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 sf-tabular">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-900">
                <Layers className="w-4 h-4 text-indigo-500" />
                {volumes.length} 卷
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-900">
                <FileText className="w-4 h-4 text-emerald-500" />
                {chapters.length} 章
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                <BookOpen className="w-4 h-4 text-slate-400" />
                累计 {chapters.reduce((acc, c) => acc + (c.word_count || 0), 0)} 字
              </span>
              {sparkPoints && (
                <span className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
                  <TrendingUp className="w-3.5 h-3.5 text-indigo-500" />
                  <span className="text-[11px] text-slate-500">篇幅曲线</span>
                  <svg width="140" height="30" viewBox="0 0 140 30" className="overflow-visible">
                    <polyline
                      fill="none"
                      stroke="var(--lb-ai)"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={sparkPoints}
                    />
                  </svg>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <input
                  value={newVolTitle}
                  onChange={(e) => setNewVolTitle(e.target.value)}
                  placeholder="新卷名称..."
                  className="w-36 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void addVolume()}
                  className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  + 加卷
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  value={newChTitle}
                  onChange={(e) => setNewChTitle(e.target.value)}
                  placeholder="新章节标题..."
                  className="w-40 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void addChapter()}
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
                >
                  <Plus className="w-3.5 h-3.5" /> 加章
                </button>
              </div>
            </div>
          </div>

          {/* Storyline Progress Ledger */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-indigo-600" />
                <span className="text-sm font-bold text-slate-900">故事线进度账本</span>
                <span className="text-xs text-slate-500">按节点勾选推进，自动计算完成度并注入写手/入戏上下文</span>
              </div>
              <button
                type="button"
                onClick={() => setSlOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <Plus className="w-3.5 h-3.5" /> {slOpen ? "收起新建" : "新建故事线"}
              </button>
            </div>

            {slOpen && (
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 space-y-2.5">
                <div className="flex flex-wrap gap-2">
                  <input
                    value={slTitle}
                    onChange={(e) => setSlTitle(e.target.value)}
                    placeholder="故事线名称（如：执灯阁验油与鬼市血契）"
                    className="flex-1 min-w-[200px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                  />
                  <select
                    value={slKind}
                    onChange={(e) => setSlKind(e.target.value as "main" | "sub" | "character")}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="main">主线</option>
                    <option value="sub">支线</option>
                    <option value="character">角色线</option>
                  </select>
                </div>
                <input
                  value={slBeatsText}
                  onChange={(e) => setSlBeatsText(e.target.value)}
                  placeholder="有序节点（用 → 或换行分隔，如：察觉灵油异样 → 潜入鬼市当铺 → 识破周玄灭口暗线）"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                />
                {chars.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">关联人物：</span>
                    {chars.map((c) => {
                      const active = slCharIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() =>
                            setSlCharIds((prev) =>
                              active ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                            )
                          }
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium border transition-colors ${
                            active
                              ? "border-indigo-600 bg-indigo-600 text-white"
                              : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300"
                          }`}
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void addStoryline()}
                    className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    保存故事线
                  </button>
                </div>
              </div>
            )}

            {storylines.length === 0 ? (
              <p className="text-xs text-slate-400">暂无故事线，点击右上角「新建故事线」拆解主线/支线节点。</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {storylines.map((sl) => (
                  <div key={sl.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="lb-chip-blue shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold">
                          {sl.kind === "main" ? "主线" : sl.kind === "character" ? "角色线" : "支线"}
                        </span>
                        <span className="truncate text-xs font-bold text-slate-900">{sl.title}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            sl.progress >= 100 ? "lb-chip-green" : "lb-chip-blue"
                          }`}
                        >
                          {sl.progress}%
                        </span>
                        <button
                          type="button"
                          onClick={() => void removeStoryline(sl.id)}
                          title="删除故事线"
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full transition-all ${sl.progress >= 100 ? "bg-emerald-500" : "bg-indigo-600"}`}
                        style={{ width: `${Math.min(100, Math.max(0, sl.progress))}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(sl.beats ?? []).map((b, idx) => (
                        <button
                          key={`${sl.id}-b-${idx}`}
                          type="button"
                          onClick={() => void toggleStorylineBeat(sl, idx)}
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            b.done ? "lb-chip-green line-through opacity-80" : "lb-chip-neutral hover:opacity-80"
                          }`}
                        >
                          {b.done ? "✓ " : "○ "}
                          {b.title}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <input
                        defaultValue={sl.current_state}
                        onBlur={(e) => void saveStorylineState(sl, e.target.value)}
                        placeholder="当前一句话进展（失去焦点自动保存）"
                        className="flex-1 min-w-[160px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 focus:border-indigo-500 focus:outline-none"
                      />
                      {(sl.character_ids ?? []).length > 0 && (
                        <span className="text-[10px] text-slate-500">
                          人物：{sl.character_ids.map((id) => charMap.get(id)?.name ?? id).join("、")}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Volume Storyboard Lanes */}
          {volumes.map((v) => {
            const volChapters = chapters.filter((c) => c.volume_id === v.id);
            return (
              <section
                key={v.id}
                className="bg-slate-100/70 border border-slate-200 rounded-2xl p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-indigo-600 text-white text-[11px] font-bold">
                        第 {v.sort_order} 卷
                      </span>
                      <h2 className="text-base font-bold text-slate-900">{v.title}</h2>
                      <span className="text-xs text-slate-400 sf-tabular">
                        ({volChapters.length} 章)
                      </span>
                    </div>
                    {(v.summary || v.irreversible_change) && (
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                        {v.summary}
                        {v.irreversible_change && (
                          <span className="ml-2 inline-block px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[11px]">
                            本卷不可逆转折：{v.irreversible_change}
                          </span>
                        )}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void addChapter(v.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-indigo-300 text-xs font-medium text-slate-700"
                  >
                    <Plus className="w-3.5 h-3.5 text-indigo-600" />
                    在本卷加章
                  </button>
                </div>

                {volChapters.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400 bg-white/60 border border-dashed border-slate-300 rounded-xl">
                    本卷尚未创建章节，点击右上角「在本卷加章」开始规划。
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                    {volChapters.map((ch) => renderChapterCard(ch))}
                  </div>
                )}
              </section>
            );
          })}

          {unassignedChapters.length > 0 && (
            <section className="bg-slate-100/70 border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-800">未归属分卷章节</h2>
                <span className="text-xs text-slate-400 sf-tabular">
                  ({unassignedChapters.length} 章)
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {unassignedChapters.map((ch) => renderChapterCard(ch))}
              </div>
            </section>
          )}
        </div>
      ) : (
        /* Detail & Entity Slice Binding View */
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <h2 className="text-sm font-semibold text-slate-900">分卷管理 ({volumes.length})</h2>
              <div className="mt-3 space-y-2">
                {volumes.map((v) => (
                  <div key={v.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                    <div className="flex items-center justify-between font-semibold text-slate-900">
                      <span>第{v.sort_order}卷：{v.title}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteVolume(v.id);
                          await loadAll();
                        }}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {v.irreversible_change && (
                      <p className="mt-1 text-slate-600">不可逆变化：{v.irreversible_change}</p>
                    )}
                  </div>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <input
                  value={newVolTitle}
                  onChange={(e) => setNewVolTitle(e.target.value)}
                  placeholder="输入新卷名称"
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void addVolume()}
                  className="rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  加卷
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <h2 className="text-sm font-semibold text-slate-900">章节目录 ({chapters.length})</h2>
              <div className="mt-2.5 flex gap-2">
                <input
                  value={newChTitle}
                  onChange={(e) => setNewChTitle(e.target.value)}
                  placeholder="输入新章节标题"
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void addChapter()}
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
                >
                  <Plus className="h-3.5 w-3.5" /> 加章
                </button>
              </div>
              <div className="mt-3 max-h-[440px] space-y-1.5 overflow-y-auto">
                {chapters.map((ch) => {
                  const st = chapterStatusMeta(ch.status);
                  return (
                    <div
                      key={ch.id}
                      onClick={() => setSelected(ch)}
                      className={`flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs transition-colors ${
                        selected?.id === ch.id
                          ? "border-indigo-600 bg-indigo-600 text-white"
                          : "border-slate-200 bg-white text-slate-800 hover:bg-slate-50"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          第{ch.chapter_number}章 {ch.title}
                        </p>
                        <p className={`sf-tabular ${selected?.id === ch.id ? "text-indigo-100" : "text-slate-400"}`}>
                          {st.label} · {ch.word_count} 字
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void removeChapter(ch.id);
                        }}
                        className="p-1 opacity-60 hover:text-red-300 hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="lg:col-span-8">
            {!selected ? (
              <EmptyState
                title="请选择或新建章节"
                desc="左侧新增章节后，可在此编写细纲并勾选本章出场的人物、物品与伏笔。"
              />
            ) : (
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-slate-900">
                    第{selected.chapter_number}章 · 细纲与实体切片绑定
                  </h2>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void saveSelected()}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Save className="h-3.5 w-3.5" /> 保存绑定
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await saveSelected();
                        setChapterId(selected.id);
                        setTab("studio");
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                    >
                      进入沉浸写作台 <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-slate-600">章节标题</label>
                    <input
                      value={selected.title}
                      onChange={(e) => setSelected({ ...selected, title: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600">所属分卷</label>
                    <select
                      value={selected.volume_id}
                      onChange={(e) => setSelected({ ...selected, volume_id: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="">未分卷</option>
                      {volumes.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">本章细纲</label>
                  <textarea
                    rows={4}
                    value={selected.outline}
                    onChange={(e) => setSelected({ ...selected, outline: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-3">
                  {renderCheckGroup("出场人物", "character_ids", chars.map((c) => ({ id: c.id, label: c.name })))}
                  {renderCheckGroup("涉及物品", "item_ids", items.map((i) => ({ id: i.id, label: i.name })))}
                  {renderCheckGroup("涉及技能/功法", "skill_ids", skills.map((s) => ({ id: s.id, label: s.name })))}
                  {renderCheckGroup("相关伏笔", "hook_ids", hooks.map((h) => ({ id: h.id, label: h.title })))}
                  {renderCheckGroup(
                    "额外绑定 P2 规则",
                    "rule_ids",
                    rules.filter((r) => r.priority !== 1).map((r) => ({ id: r.id, label: r.title })),
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <AutopilotModal
        open={autopilotOpen}
        onClose={() => setAutopilotOpen(false)}
        project={project}
        chapters={chapters}
        defaultVolumeId={volumes[0]?.id ?? ""}
        onCompleted={loadAll}
      />

      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="导入已有稿件 (.txt / .md) 并自动拆章" wide>
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-slate-500">
              自动按「第X章 / ## 标题 / 序章」切分并写入章节与 FTS5 索引。
            </p>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100">
              <Upload className="h-3.5 w-3.5" /> 选择本地文件
              <input
                type="file"
                accept=".txt,.md"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => setImportText(typeof reader.result === "string" ? reader.result : "");
                  reader.readAsText(file, "utf-8");
                }}
                className="hidden"
              />
            </label>
          </div>

          <textarea
            rows={10}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={"第一章 风起青冥\n雨夜铜灯未灭...\n\n第二章 鬼市试剑\n..."}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 leading-relaxed text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              {volumes.length > 0 && (
                <select
                  value={importVolumeId}
                  onChange={(e) => setImportVolumeId(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                >
                  {volumes.map((v) => (
                    <option key={v.id} value={v.id}>
                      放入：{v.title}
                    </option>
                  ))}
                </select>
              )}
              <label className="flex cursor-pointer items-center gap-1.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={importCommitted}
                  onChange={(e) => setImportCommitted(e.target.checked)}
                  className="accent-indigo-600"
                />
                直接标记为「已定稿正史」
              </label>
            </div>

            <div className="flex items-center gap-3">
              <span className="sf-tabular text-slate-500">
                预计拆分 <strong className="text-indigo-600">{detectedImportCount}</strong> 章
              </span>
              <button
                type="button"
                disabled={importing || !importText.trim()}
                onClick={async () => {
                  setImporting(true);
                  try {
                    const res = await api.importManuscript(project.id, {
                      text: importText,
                      volume_id: importVolumeId,
                      mark_committed: importCommitted,
                    });
                    notify(`成功导入 ${res.imported} 章正文`, "success");
                    setImportOpen(false);
                    setImportText("");
                    await loadAll();
                  } catch (e) {
                    notify((e as Error).message, "error");
                  } finally {
                    setImporting(false);
                  }
                }}
                className="rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {importing ? "导入中..." : "确认拆章导入"}
              </button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
