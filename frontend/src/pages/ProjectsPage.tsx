import { useState } from "react";
import { ArrowRight, Check, Compass, Database, Network, Plus, Sparkles, Trash2 } from "lucide-react";
import { api } from "../api/client";
import type { ArchitectDraft, Project } from "../api/types";
import { useAppStore } from "../store/useAppStore";
import { Modal } from "../components/Modal";
import { EmptyState } from "../components/EmptyState";

type DraftPreviewTab = "rules" | "characters" | "items" | "skills" | "timeline" | "hooks" | "volumes";

const GENRE_TEMPLATES = [
  {
    label: "东方仙侠",
    genre: "东方仙侠悬疑",
    tone: "冷峻克制、宿命感",
    pov: "第三人称有限",
    prohibitions: "严禁无代价战力飙升、严禁配角降智送人头",
    brief: "废柴外门弟子意外捡到残缺古玉，卷入宗门万年灵脉枯竭阴谋。前路每一步突破都需要付出真切代价。",
  },
  {
    label: "都市悬疑",
    genre: "都市悬疑",
    tone: "阴郁压迫、硬核推理",
    pov: "双视角切换",
    prohibitions: "严禁机械降神破案、线索必须提前公平展示",
    brief: "停职法医在暴雨夜接到十年前连环案受害者的来电，必须在 72 小时内从旧物证中找出真凶。",
  },
  {
    label: "硬核科幻",
    genre: "太空科幻",
    tone: "宏大肃杀、技术写实",
    pov: "第三人称群像",
    prohibitions: "严禁违背既定物理与光速通讯延迟设定",
    brief: "人类殖民舰队在深空接收到一个用人类古汉语发送的求救信号，信号源竟位于尚未探索的死星轨道。",
  },
  {
    label: "朝堂权谋",
    genre: "历史架空",
    tone: "老辣沉稳、步步惊心",
    pov: "第三人称群像",
    prohibitions: "严禁反派当众自爆阴谋、所有交易须符合各方利益",
    brief: "新帝登基百日，江南盐税账册失踪，寒门御史奉旨南下，却发现幕后牵涉先帝遗诏。",
  },
];

export function ProjectsPage({
  projects,
  onRefresh,
}: {
  projects: Project[];
  onRefresh: () => Promise<void>;
}) {
  const { currentProjectId, setProjectId, setTab, notify } = useAppStore();
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Partial<Project>>({
    title: "",
    genre: "东方仙侠悬疑",
    tone: "冷峻克制",
    pov: "第三人称有限",
    target_words: 3000,
    prohibitions: "",
    style_guide: "",
    brief: "",
  });

  const [guideProject, setGuideProject] = useState<Project | null>(null);
  const [archOpen, setArchOpen] = useState(false);
  const [archTarget, setArchTarget] = useState<Project | null>(null);
  const [archBrief, setArchBrief] = useState("");
  const [archLoading, setArchLoading] = useState(false);
  const [archDraft, setArchDraft] = useState<ArchitectDraft | null>(null);
  const [draftTab, setDraftTab] = useState<DraftPreviewTab>("rules");

  const handleSaveProject = async () => {
    if (!editing.title?.trim()) {
      notify("请填写书名", "error");
      return;
    }
    try {
      if (editing.id) {
        await api.updateProject(editing.id, editing);
        notify("作品信息已更新", "success");
        setCreateOpen(false);
        await onRefresh();
      } else {
        const created = await api.createProject(editing);
        setProjectId(created.id);
        setCreateOpen(false);
        setGuideProject(created);
        notify("作品立项成功，请选择开书方式", "success");
        await onRefresh();
      }
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const handleDelete = async (id: string, title: string) => {
    if (!confirm(`确定删除作品「${title}」及其全部设定与章节？`)) return;
    try {
      await api.deleteProject(id);
      notify("作品已删除", "success");
      await onRefresh();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const openArchitect = (p: Project) => {
    setArchTarget(p);
    setArchBrief(p.brief || p.title);
    setArchDraft(null);
    setDraftTab("rules");
    setArchOpen(true);
  };

  const runArchitect = async () => {
    if (!archTarget) return;
    setArchLoading(true);
    try {
      const draft = await api.aiArchitect(archTarget.id, archBrief);
      setArchDraft(draft);
      notify("世界圣经草案已生成，请审阅后入库", "success");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setArchLoading(false);
    }
  };

  const applyArchitect = async () => {
    if (!archTarget || !archDraft) return;
    try {
      await api.aiArchitectApply(archTarget.id, archDraft);
      setProjectId(archTarget.id);
      setArchOpen(false);
      notify("世界观设定与分卷已写入设定圣经", "success");
      setTab("bible");
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">作品书架</h1>
          <p className="mt-1 text-sm text-slate-500">
            先立项选定一部作品，再管理它的结构化设定、关系拓扑图、入戏推演与分章写作。
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing({
              title: "",
              genre: "东方仙侠悬疑",
              tone: "冷峻克制",
              pov: "第三人称有限",
              target_words: 3000,
              prohibitions: "",
              style_guide: "",
              brief: "",
            });
            setCreateOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-xs hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" /> 立项新作品
        </button>
      </div>

      {guideProject && (
        <div className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                「{guideProject.title}」已立项 — 选择开书方式
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                建议先补齐世界观、人物与关系，再进入写作台写第一章，防止长篇后期吃书。
              </p>
            </div>
            <button
              type="button"
              onClick={() => setGuideProject(null)}
              className="text-xs text-slate-400 hover:text-slate-700"
            >
              跳过引导
            </button>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <button
              type="button"
              onClick={() => {
                const target = guideProject;
                setGuideProject(null);
                openArchitect(target);
              }}
              className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-left hover:bg-indigo-100/70"
            >
              <p className="flex items-center gap-1.5 text-sm font-semibold text-indigo-800">
                <Sparkles className="h-4 w-4" /> 方式一：AI 一键构筑圣经
              </p>
              <p className="mt-1 text-xs text-slate-600">
                一次性生成铁律、人物、物品、技能与分卷骨架。
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setProjectId(guideProject.id);
                setGuideProject(null);
                setTab("walk");
              }}
              className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-left hover:bg-slate-100"
            >
              <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Compass className="h-4 w-4 text-indigo-600" /> 方式二：沉浸采风边聊边定
              </p>
              <p className="mt-1 text-xs text-slate-600">
                进入沉浸对话由 AI 引导提问或代入试演，聊完一键沉淀入库。
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setProjectId(guideProject.id);
                setGuideProject(null);
                setTab("bible");
              }}
              className="rounded-xl border border-slate-200 bg-white p-4 text-left hover:bg-slate-50"
            >
              <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Database className="h-4 w-4 text-emerald-600" /> 方式三：手动填写入设定圣经
              </p>
              <p className="mt-1 text-xs text-slate-600">
                直接进入 6 大分类台账手动录入核心设定与伏笔。
              </p>
            </button>
          </div>
        </div>
      )}

      {projects.length === 0 ? (
        <EmptyState
          title="书架空空如也"
          desc="点击右上角「立项新作品」选一个题材模板，30 秒即可开启结构化创作。"
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white"
            >
              <Plus className="h-4 w-4" /> 立项第一本书
            </button>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => {
            const selected = p.id === currentProjectId;
            return (
              <div
                key={p.id}
                className={`group flex flex-col justify-between overflow-hidden rounded-2xl border bg-white transition-all ${
                  selected
                    ? "border-indigo-500 shadow-[0_10px_28px_rgba(79,70,229,0.08)] ring-1 ring-indigo-500/30"
                    : "border-slate-200 shadow-xs hover:border-slate-300 hover:shadow-md"
                }`}
              >
                <div className={`h-1.5 w-full ${selected ? "bg-indigo-600" : "bg-slate-200 group-hover:bg-slate-300"}`} />
                <div className="flex flex-1 flex-col justify-between p-5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="sf-serif text-lg font-bold text-slate-900">{p.title}</h2>
                      <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                        {p.genre || "未分类"}
                      </span>
                    </div>
                    <p className="sf-tabular mt-1.5 text-xs text-slate-500">
                      {p.pov || "默认视角"} · 单章 {p.target_words} 字 · {p.tone || "默认基调"}
                    </p>
                    <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-slate-600">
                      {p.brief || "暂无创作简报，点击「编辑」补充核心灵感。"}
                    </p>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3.5">
                    <button
                      type="button"
                      onClick={() => {
                        setProjectId(p.id);
                        setTab("studio");
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      写作台 <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProjectId(p.id);
                        setTab("bible");
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Database className="h-3.5 w-3.5 text-emerald-600" /> 设定
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProjectId(p.id);
                        setTab("topology");
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Network className="h-3.5 w-3.5 text-indigo-600" /> 拓扑
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProjectId(p.id);
                        setTab("walk");
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Compass className="h-3.5 w-3.5 text-violet-600" /> 入戏
                    </button>
                    <button
                      type="button"
                      onClick={() => openArchitect(p)}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> 构筑
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(p);
                        setCreateOpen(true);
                      }}
                      className="rounded-lg px-2 py-1.5 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(p.id, p.title)}
                      aria-label="删除作品"
                      className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={createOpen}
        title={editing.id ? "编辑作品设定" : "立项新作品（支持题材模板）"}
        onClose={() => setCreateOpen(false)}
      >
        <div className="space-y-3">
          {!editing.id && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <span className="mb-1.5 block text-xs font-medium text-slate-600">快速填充题材模板：</span>
              <div className="flex flex-wrap gap-1.5">
                {GENRE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() =>
                      setEditing({
                        ...editing,
                        genre: tpl.genre,
                        tone: tpl.tone,
                        pov: tpl.pov,
                        prohibitions: tpl.prohibitions,
                        brief: tpl.brief,
                      })
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:border-indigo-400"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">书名 *</label>
              <input
                value={editing.title ?? ""}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                placeholder="例如：青冥录"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">题材</label>
              <input
                value={editing.genre ?? ""}
                onChange={(e) => setEditing({ ...editing, genre: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">叙事视角</label>
              <input
                value={editing.pov ?? ""}
                onChange={(e) => setEditing({ ...editing, pov: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">单章目标字数</label>
              <input
                type="number"
                value={editing.target_words ?? 3000}
                onChange={(e) => setEditing({ ...editing, target_words: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">基调</label>
            <input
              value={editing.tone ?? ""}
              onChange={(e) => setEditing({ ...editing, tone: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">作品禁忌</label>
            <input
              value={editing.prohibitions ?? ""}
              onChange={(e) => setEditing({ ...editing, prohibitions: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">创作简报 / 核心灵感</label>
            <textarea
              rows={3}
              value={editing.brief ?? ""}
              onChange={(e) => setEditing({ ...editing, brief: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">
              取消
            </button>
            <button type="button" onClick={() => void handleSaveProject()} className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-700">
              {editing.id ? "保存修改" : "创建作品"}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={archOpen}
        title={`世界构筑师草案：${archTarget?.title ?? ""}`}
        onClose={() => setArchOpen(false)}
        wide
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">创作简报</label>
            <textarea
              rows={3}
              value={archBrief}
              onChange={(e) => setArchBrief(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={archLoading}
              onClick={() => void runArchitect()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {archLoading ? "构筑中..." : "生成设定草案"}
            </button>
            {archDraft && (
              <button
                type="button"
                onClick={() => void applyArchitect()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
              >
                <Check className="h-4 w-4" /> 确认并入库
              </button>
            )}
          </div>

          {archDraft && (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { key: "rules" as DraftPreviewTab, label: `铁律 (${archDraft.world_rules?.length ?? 0})` },
                  { key: "characters" as DraftPreviewTab, label: `人物 (${archDraft.characters?.length ?? 0})` },
                  { key: "items" as DraftPreviewTab, label: `物品 (${archDraft.items?.length ?? 0})` },
                  { key: "skills" as DraftPreviewTab, label: `技能 (${archDraft.skills?.length ?? 0})` },
                  { key: "timeline" as DraftPreviewTab, label: `时间线 (${archDraft.timeline_events?.length ?? 0})` },
                  { key: "hooks" as DraftPreviewTab, label: `伏笔 (${archDraft.plot_hooks?.length ?? 0})` },
                  { key: "volumes" as DraftPreviewTab, label: `分卷 (${archDraft.volumes?.length ?? 0})` },
                ].map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setDraftTab(t.key)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                      draftTab === t.key ? "bg-indigo-600 text-white" : "bg-white text-slate-600"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="max-h-72 space-y-2 overflow-y-auto text-xs">
                {draftTab === "rules" &&
                  archDraft.world_rules?.map((r, i) => (
                    <div key={i} className="rounded-xl border border-slate-200 bg-white p-3">
                      <p className="font-semibold">[P{r.priority ?? 2}] {r.title}</p>
                      <p className="mt-1 text-slate-600">{r.content}</p>
                    </div>
                  ))}
                {draftTab === "characters" &&
                  archDraft.characters?.map((c, i) => (
                    <div key={i} className="rounded-xl border border-slate-200 bg-white p-3">
                      <p className="font-semibold">{c.name} · {c.role}</p>
                      <p className="mt-1 text-slate-600">{c.motivation} | {c.personality}</p>
                    </div>
                  ))}
                {draftTab === "items" &&
                  archDraft.items?.map((it, i) => (
                    <div key={i} className="rounded-xl border border-slate-200 bg-white p-3">
                      <p className="font-semibold">{it.name} ({it.grade || it.category})</p>
                      <p className="mt-1 text-slate-600">{it.description}</p>
                    </div>
                  ))}
                {draftTab === "skills" &&
                  archDraft.skills?.map((sk, i) => (
                    <div key={i} className="rounded-xl border border-slate-200 bg-white p-3">
                      <p className="font-semibold">{sk.name}</p>
                      <p className="mt-1 text-slate-600">{sk.description}</p>
                    </div>
                  ))}
                {draftTab === "timeline" &&
                  archDraft.timeline_events?.map((ev, i) => (
                    <div key={i} className="rounded-xl border border-slate-200 bg-white p-3">
                      <p className="font-semibold text-indigo-700">{ev.story_time} · {ev.title}</p>
                      <p className="mt-1 text-slate-600">{ev.description}</p>
                    </div>
                  ))}
                {draftTab === "hooks" &&
                  archDraft.plot_hooks?.map((h, i) => (
                    <div key={i} className="rounded-xl border border-slate-200 bg-white p-3">
                      <p className="font-semibold">{h.title}</p>
                      <p className="mt-1 text-slate-600">{h.premise}</p>
                    </div>
                  ))}
                {draftTab === "volumes" &&
                  archDraft.volumes?.map((v, i) => (
                    <div key={i} className="rounded-xl border border-slate-200 bg-white p-3">
                      <p className="font-semibold">第{v.sort_order ?? i + 1}卷：{v.title}</p>
                      <p className="mt-1 text-slate-600">{v.summary}</p>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
