import { useEffect, useMemo, useState } from "react";
import {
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
  Users,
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
  Volume,
  WorldRule,
} from "../api/types";
import { useAppStore } from "../store/useAppStore";
import { EmptyState } from "../components/EmptyState";

type OutlineView = "storyboard" | "detail";

function chapterStatusMeta(status: string) {
  const s = (status || "").toLowerCase();
  if (s === "canon") {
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
  const { setChapterId, setTab, notify } = useAppStore();
  const [viewMode, setViewMode] = useState<OutlineView>("storyboard");

  const [volumes, setVolumes] = useState<Volume[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [selected, setSelected] = useState<Chapter | null>(null);

  const [chars, setChars] = useState<Character[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [hooks, setHooks] = useState<PlotHook[]>([]);
  const [rules, setRules] = useState<WorldRule[]>([]);

  const [newVolTitle, setNewVolTitle] = useState("");
  const [newChTitle, setNewChTitle] = useState("");

  const loadAll = async () => {
    if (!project) return;
    try {
      const [vs, cs, chs, its, sks, hks, rls] = await Promise.all([
        api.listVolumes(project.id),
        api.listChapters(project.id),
        api.listCharacters(project.id),
        api.listItems(project.id),
        api.listSkills(project.id),
        api.listHooks(project.id),
        api.listRules(project.id),
      ]);
      setVolumes((vs ?? []).slice().sort((a, b) => a.sort_order - b.sort_order));
      setChapters((cs ?? []).slice().sort((a, b) => a.chapter_number - b.chapter_number));
      setChars(chs ?? []);
      setItems(its ?? []);
      setSkills(sks ?? []);
      setHooks(hks ?? []);
      setRules(rls ?? []);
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

  const charMap = useMemo(() => {
    const m = new Map<string, Character>();
    chars.forEach((c) => m.set(c.id, c));
    return m;
  }, [chars]);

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

      {viewMode === "storyboard" ? (
        <div className="space-y-5">
          {/* Quick Creation Strip */}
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
    </div>
  );
}
