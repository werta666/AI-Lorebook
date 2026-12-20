import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Compass,
  Database,
  Download,
  ListTree,
  Loader2,
  MoreHorizontal,
  Network,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react";
import { api } from "../api/client";
import type { ArchitectDraft, Project } from "../api/types";
import { type UiTheme, useAppStore } from "../store/useAppStore";
import { Modal } from "../components/Modal";
import { EmptyState } from "../components/EmptyState";
import { StyleCloneModal } from "../components/StyleCloneModal";

interface ProjectMetrics {
  chapters: number;
  committed: number;
  words: number;
  entities: number;
  activeHooks: number;
}

const THEME_OPTIONS: { key: UiTheme; label: string; swatch: string; ring: string }[] = [
  { key: "dark", label: "曜石黑", swatch: "#181B20", ring: "border-slate-500/70" },
  { key: "linen", label: "雅川瓷白", swatch: "#F8FAFC", ring: "border-slate-400" },
  { key: "forest", label: "雅丹玄青", swatch: "#1E6B56", ring: "border-emerald-300/60" },
];

function splitGenreTags(genre: string | undefined): string[] {
  if (!genre?.trim()) return ["长篇"];
  return genre
    .split(/[+·/、，,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3);
}

type DraftPreviewTab = "rules" | "characters" | "items" | "skills" | "timeline" | "hooks" | "volumes";

const GENRE_TEMPLATES = [
  {
    label: "东方仙侠",
    tag: "因果宗门",
    genre: "东方仙侠悬疑",
    tone: "冷峻克制、宿命感",
    pov: "第三人称有限",
    prohibitions: "严禁无代价战力飙升、严禁配角降智送人头",
    brief: "废柴外门弟子意外捡到残缺古玉，卷入宗门万年灵脉枯竭阴谋。前路每一步突破都需要付出真切代价。",
  },
  {
    label: "都市悬疑",
    tag: "硬核推理",
    genre: "都市悬疑",
    tone: "阴郁压迫、硬核推理",
    pov: "双视角切换",
    prohibitions: "严禁机械降神破案、线索必须提前公平展示",
    brief: "停职法医在暴雨夜接到十年前连环案受害者的来电，必须在 72 小时内从旧物证中找出真凶。",
  },
  {
    label: "硬核科幻",
    tag: "深空尺度",
    genre: "太空科幻",
    tone: "宏大肃杀、技术写实",
    pov: "第三人称群像",
    prohibitions: "严禁违背既定物理与光速通讯延迟设定",
    brief: "人类殖民舰队在深空接收到一个用人类古汉语发送的求救信号，信号源竟位于尚未探索的死星轨道。",
  },
  {
    label: "朝堂权谋",
    tag: "利益博弈",
    genre: "历史架空",
    tone: "老辣沉稳、步步惊心",
    pov: "第三人称群像",
    prohibitions: "严禁反派当众自爆阴谋、所有交易须符合各方利益",
    brief: "新帝登基百日，江南盐税账册失踪，寒门御史奉旨南下，却发现幕后牵涉先帝遗诏。",
  },
];

function coverPalette(genre: string): { bg: string; seal: string; line: string } {
  const g = genre || "";
  if (/仙|侠|玄|修/.test(g)) {
    return {
      bg: "from-[#172a25] via-[#111e1b] to-[#0b1311]",
      seal: "text-[#d5b374] border-[#d5b374]/35 bg-[#d5b374]/10",
      line: "bg-[#d5b374]/40",
    };
  }
  if (/悬疑|推理|罪/.test(g)) {
    return {
      bg: "from-[#1e2636] via-[#151b26] to-[#0e121a]",
      seal: "text-[#8cb9ff] border-[#8cb9ff]/35 bg-[#8cb9ff]/10",
      line: "bg-[#8cb9ff]/35",
    };
  }
  if (/科幻|太空|星/.test(g)) {
    return {
      bg: "from-[#152436] via-[#101a28] to-[#0a1019]",
      seal: "text-[#7dd3fc] border-[#7dd3fc]/35 bg-[#7dd3fc]/10",
      line: "bg-[#7dd3fc]/35",
    };
  }
  return {
    bg: "from-[#281b1e] via-[#1c1315] to-[#120c0e]",
    seal: "text-[#e0a96d] border-[#e0a96d]/35 bg-[#e0a96d]/10",
    line: "bg-[#e0a96d]/35",
  };
}

export function ProjectsPage({
  projects,
  onRefresh,
}: {
  projects: Project[];
  onRefresh: () => Promise<void>;
}) {
  const { currentProjectId, setProjectId, setTab, uiTheme, setUiTheme, notify } = useAppStore();
  const [metricsMap, setMetricsMap] = useState<Record<string, ProjectMetrics>>({});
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
  const [styleCloneTarget, setStyleCloneTarget] = useState<Project | null>(null);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [titleError, setTitleError] = useState("");
  const [hasProviders, setHasProviders] = useState<boolean | null>(null);
  const [dismissProviderTip, setDismissProviderTip] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [ideatePrompt, setIdeatePrompt] = useState("");
  const [ideating, setIdeating] = useState(false);
  const [prevEditingBackup, setPrevEditingBackup] = useState<Partial<Project> | null>(null);
  const downloadMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api
      .listProviders()
      .then((list) => setHasProviders(list.length > 0))
      .catch(() => setHasProviders(null));
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(e.target as Node)) {
        setDownloadMenuOpen(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDownloadMenuOpen(false);
        setMoreMenuOpen(false);
      }
    };
    if (downloadMenuOpen || moreMenuOpen) {
      window.addEventListener("mousedown", onDocClick);
      window.addEventListener("keydown", onKey);
    }
    return () => {
      window.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [downloadMenuOpen, moreMenuOpen]);

  useEffect(() => {
    if (projects.length === 0) return;
    let cancelled = false;
    void Promise.all(
      projects.map(async (p) => {
        try {
          const [chs, chars, items, skills, hooks] = await Promise.all([
            api.listChapters(p.id),
            api.listCharacters(p.id),
            api.listItems(p.id),
            api.listSkills(p.id),
            api.listHooks(p.id),
          ]);
          const words = chs.reduce((s, c) => s + (c.word_count || 0), 0);
          const committed = chs.filter((c) => c.status === "committed").length;
          const activeHooks = hooks.filter((h) => h.status === "planted" || h.status === "advanced").length;
          return [
            p.id,
            {
              chapters: chs.length,
              committed,
              words,
              entities: chars.length + items.length + skills.length,
              activeHooks,
            },
          ] as const;
        } catch {
          return null;
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, ProjectMetrics> = {};
      for (const e of entries) {
        if (e) next[e[0]] = e[1];
      }
      setMetricsMap(next);
    });
    return () => {
      cancelled = true;
    };
  }, [projects]);

  const handleSaveProject = async () => {
    if (!editing.title?.trim()) {
      setTitleError("请填写作品书名");
      document.getElementById("project-title-input")?.focus();
      return;
    }
    setTitleError("");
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

  const requestDelete = (p: Project) => {
    setMoreMenuOpen(false);
    setDeleteTarget(p);
    setDeleteConfirmText("");
  };

  const confirmDeleteProject = async () => {
    if (!deleteTarget || deleteConfirmText.trim() !== deleteTarget.title.trim()) return;
    try {
      await api.deleteProject(deleteTarget.id);
      setDeleteTarget(null);
      setDeleteConfirmText("");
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

  const handleSeedDemo = async () => {
    setSeedingDemo(true);
    try {
      const demo = await api.seedDemoProject();
      setProjectId(demo.id);
      await onRefresh();
      notify("已载入示例书《青冥录》，可直接体验设定圣经、拓扑、入戏与写作台", "success");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setSeedingDemo(false);
    }
  };

  const openTemplateCreate = (tpl?: (typeof GENRE_TEMPLATES)[number]) => {
    setIdeatePrompt("");
    setPrevEditingBackup(null);
    setEditing({
      title: "",
      genre: tpl?.genre ?? "东方仙侠悬疑",
      tone: tpl?.tone ?? "冷峻克制",
      pov: tpl?.pov ?? "第三人称有限",
      target_words: 3000,
      prohibitions: tpl?.prohibitions ?? "",
      style_guide: "",
      brief: tpl?.brief ?? "",
    });
    setCreateOpen(true);
  };

  const handleIdeateProject = async () => {
    if (!ideatePrompt.trim() && !editing.title?.trim() && !editing.genre?.trim() && !editing.brief?.trim()) {
      notify("请先输入一段灵感想法，或填好书名/题材后再让 AI 扩写", "info");
      return;
    }
    setIdeating(true);
    try {
      const generated = await api.aiProjectIdeate({
        idea: ideatePrompt.trim(),
        title: editing.title,
        genre: editing.genre,
        tone: editing.tone,
        pov: editing.pov,
        target_words: editing.target_words,
        prohibitions: editing.prohibitions,
        style_guide: editing.style_guide,
        brief: editing.brief,
      });
      setPrevEditingBackup({ ...editing });
      setEditing((prev) => ({
        ...prev,
        title: generated.title || prev.title || "",
        genre: generated.genre || prev.genre || "",
        tone: generated.tone || prev.tone || "",
        pov: generated.pov || prev.pov || "",
        target_words: generated.target_words || prev.target_words || 3000,
        prohibitions: generated.prohibitions || prev.prohibitions || "",
        style_guide: generated.style_guide || prev.style_guide || "",
        brief: generated.brief || prev.brief || "",
      }));
      notify("AI 已生成专业立项设定并覆盖到下方表单，可继续修改或创建", "success");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setIdeating(false);
    }
  };

  const spotlight = projects.find((p) => p.id === currentProjectId) ?? projects[0] ?? null;
  const otherProjects = spotlight ? projects.filter((p) => p.id !== spotlight.id) : [];

  const totalWords = Object.values(metricsMap).reduce((s, m) => s + m.words, 0);
  const totalEntities = Object.values(metricsMap).reduce((s, m) => s + m.entities, 0);

  return (
    <div className="space-y-8 pb-8">
      {/* Editorial Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--lb-border)] pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--lb-ink-muted)]">
            <BookOpen className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
            <span>AI-Lorebook 叙事中枢</span>
            {projects.length > 0 && (
              <>
                <span>·</span>
                <span className="sf-tabular">
                  {projects.length} 部作品 · {totalWords} 字 · {totalEntities} 项设定
                </span>
              </>
            )}
          </div>
          <h1 className="sf-serif mt-1.5 text-3xl font-bold tracking-tight text-[var(--lb-ink)]">
            作品书架
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 rounded-full border border-[var(--lb-border)] bg-[var(--lb-surface)] p-1">
            {THEME_OPTIONS.map((t) => {
              const active = uiTheme === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setUiTheme(t.key)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "bg-[var(--lb-ai-soft)] text-[var(--lb-ai-ink)]"
                      : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                  }`}
                >
                  <span
                    style={{ backgroundColor: t.swatch }}
                    className={`h-2.5 w-2.5 rounded-full border ${t.ring}`}
                  />
                  {t.label}
                </button>
              );
            })}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--lb-border)] bg-[var(--lb-surface)] px-4 py-2 text-xs font-medium text-[var(--lb-ink)] transition hover:border-[var(--lb-ai-border)]">
            <Upload className="h-3.5 w-3.5 text-[var(--lb-ai)]" /> 导入 JSON 备份
            <input
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                const reader = new FileReader();
                reader.onload = async () => {
                  try {
                    const parsed = JSON.parse(String(reader.result || "{}"));
                    const restored = await api.importProjectJSON(parsed);
                    await onRefresh();
                    setProjectId(restored.id);
                    notify(`已恢复作品《${restored.title}》`, "success");
                  } catch (err) {
                    notify((err as Error).message || "JSON 备份格式有误", "error");
                  }
                };
                reader.readAsText(file, "utf-8");
              }}
            />
          </label>

          <button
            type="button"
            onClick={() => {
              const target = projects.find((p) => p.id === currentProjectId) ?? projects[0] ?? null;
              if (!target) {
                notify("请先立项一部作品，再进行文风克隆或拆书", "info");
                return;
              }
              setStyleCloneTarget(target);
            }}
            className="lb-chip-blue inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold shadow-xs transition hover:opacity-90"
            title="导入参考样章提取文风指纹或反推爆款卷纲蓝图"
          >
            <Wand2 className="h-3.5 w-3.5" /> 文风 / 拆书
          </button>

          {!projects.some((p) => p.title.includes("青冥录")) && (
            <button
              type="button"
              disabled={seedingDemo}
              onClick={() => void handleSeedDemo()}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--lb-border)] bg-[var(--lb-surface)] px-4 py-2 text-xs font-medium text-[var(--lb-ink)] transition hover:border-[var(--lb-ai-border)] disabled:opacity-50"
              title="一键载入包含世界规则、人物关系与入戏场次的完整示例作品《青冥录》"
            >
              <Sparkles className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
              {seedingDemo ? "载入中..." : "载入示例书"}
            </button>
          )}

          <button
            type="button"
            onClick={() => openTemplateCreate()}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--lb-ai)] px-4.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[var(--lb-ai-hover)]"
          >
            <Plus className="h-4 w-4" /> 立项新作品
          </button>
        </div>
      </header>

      {/* No-Provider Onboarding Strip */}
      {hasProviders === false && !dismissProviderTip && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--lb-ai-border)] bg-[var(--lb-surface)] px-5 py-3.5">
          <div className="flex items-center gap-2.5 text-xs text-[var(--lb-ink)]">
            <span className="lb-chip-blue rounded-full px-2.5 py-0.5 font-semibold">新手提示</span>
            <span>
              尚未配置 AI 模型服务商 — 接入 DeepSeek / OpenAI / 本地 Ollama 后即可启用智能构筑、入戏与流式写作
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab("settings")}
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--lb-ai)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
            >
              前往配置模型 <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setDismissProviderTip(true)}
              className="rounded-lg px-2 py-1 text-xs text-[var(--lb-ink-soft)] hover:text-[var(--lb-ink)]"
            >
              稍后再说
            </button>
          </div>
        </div>
      )}

      {/* New Book Onboarding Banner */}
      {guideProject && (
        <div className="lb-tactile-card rounded-3xl border border-[var(--lb-ai-border)] bg-[var(--lb-surface)] p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[var(--lb-ink)]">
                「{guideProject.title}」已立项 — 选择开书方式
              </h2>
              <p className="mt-1 text-xs text-[var(--lb-ink-muted)]">
                先构筑核心规则与人物，再进入写作台写第一章，从根源防止长篇吃书。
              </p>
            </div>
            <button
              type="button"
              onClick={() => setGuideProject(null)}
              className="text-xs text-[var(--lb-ink-soft)] hover:text-[var(--lb-ink)]"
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
              className="rounded-2xl border border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)] p-4 text-left transition hover:brightness-110"
            >
              <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--lb-ai-ink)]">
                <Sparkles className="h-4 w-4" /> 方式一：AI 一键构筑圣经
              </p>
              <p className="mt-1 text-xs text-[var(--lb-ink-muted)]">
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
              className="rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-4 text-left transition hover:border-[var(--lb-ai-border)]"
            >
              <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--lb-ink)]">
                <Compass className="h-4 w-4 text-[var(--lb-ai)]" /> 方式二：沉浸采风边聊边定
              </p>
              <p className="mt-1 text-xs text-[var(--lb-ink-muted)]">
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
              className="rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-4 text-left transition hover:border-[var(--lb-ai-border)]"
            >
              <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--lb-ink)]">
                <Database className="h-4 w-4 text-emerald-500" /> 方式三：手动填写入设定圣经
              </p>
              <p className="mt-1 text-xs text-[var(--lb-ink-muted)]">
                直接进入 6 大分类台账手动录入核心设定与伏笔。
              </p>
            </button>
          </div>
        </div>
      )}

      {/* Featured Spotlight Book */}
      {!spotlight ? (
        <EmptyState
          title="书架尚无作品"
          desc="点击右上角「立项新作品」或直接选用下方创作框架，30 秒即可开启结构化长篇创作。"
          action={
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => openTemplateCreate()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--lb-ai)] px-5 py-2.5 text-sm font-medium text-white hover:bg-[var(--lb-ai-hover)]"
              >
                <Plus className="h-4 w-4" /> 立项第一本书
              </button>
              <button
                type="button"
                disabled={seedingDemo}
                onClick={() => void handleSeedDemo()}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--lb-border)] bg-[var(--lb-surface)] px-5 py-2.5 text-sm font-medium text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)] disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4 text-[var(--lb-ai)]" />
                {seedingDemo ? "正在载入示例..." : "载入示例书《青冥录》"}
              </button>
            </div>
          }
        />
      ) : (
        (() => {
          const m = metricsMap[spotlight.id];
          const cover = coverPalette(spotlight.genre);
          const commitPct = m && m.chapters > 0 ? Math.round((m.committed / m.chapters) * 100) : 0;

          return (
            <section className="lb-tactile-card w-full min-w-0 overflow-hidden rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)]">
              <div className="grid min-w-0 lg:grid-cols-12">
                {/* Left Hardcover Book Cover */}
                <div
                  className={`relative flex min-h-[260px] flex-col justify-between bg-gradient-to-br ${cover.bg} p-7 pl-9 text-white lg:col-span-4`}
                >
                  {/* Tactile Book Spine Crease */}
                  <div className="pointer-events-none absolute inset-y-0 left-0 w-3.5 bg-black/30 border-r border-white/10" />

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] tracking-[0.18em] text-white/55 uppercase">
                      LOREBOOK EDITION
                    </span>
                    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${cover.seal}`}>
                      {spotlight.genre || "长篇"}
                    </span>
                  </div>

                  <div className="my-6">
                    <div className={`mb-4 h-0.5 w-10 rounded-full ${cover.line}`} />
                    <h2 className="sf-serif text-3xl font-bold tracking-tight text-white">
                      {spotlight.title}
                    </h2>
                    <p className="mt-2 text-xs text-white/65">
                      {spotlight.tone || "自定义基调"}
                    </p>
                  </div>

                  <div className="sf-tabular flex items-center justify-between border-t border-white/10 pt-3.5 text-[11px] text-white/60">
                    <span>{spotlight.pov || "第三人称"}</span>
                    <span>单章目标 {spotlight.target_words} 字</span>
                  </div>
                </div>

                {/* Right Editorial Control Panel */}
                <div className="flex flex-col justify-between gap-6 p-7 lg:col-span-8">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--lb-ai-soft)] px-3 py-1 text-[11px] font-semibold text-[var(--lb-ai-ink)]">
                          <span className="h-1.5 w-1.5 rounded-full bg-[var(--lb-ai)]" />
                          正在执笔
                        </span>
                        {spotlight.prohibitions && (
                          <span
                            title={spotlight.prohibitions}
                            className="max-w-full truncate text-[11px] text-[var(--lb-ink-soft)] sm:max-w-md"
                          >
                            禁忌：{spotlight.prohibitions}
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(spotlight);
                            setTitleError("");
                            setCreateOpen(true);
                          }}
                          title="编辑作品信息"
                          aria-label={`编辑 ${spotlight.title}`}
                          className="rounded-lg p-2 text-[var(--lb-ink-muted)] transition hover:bg-[var(--lb-elevated)] hover:text-[var(--lb-ink)]"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <div ref={moreMenuRef} className="relative">
                          <button
                            type="button"
                            onClick={() => setMoreMenuOpen((v) => !v)}
                            title="更多操作"
                            aria-label="更多操作"
                            aria-expanded={moreMenuOpen}
                            className="rounded-lg p-2 text-[var(--lb-ink-muted)] transition hover:bg-[var(--lb-elevated)] hover:text-[var(--lb-ink)]"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                          {moreMenuOpen && (
                            <div className="lb-tactile-card absolute top-full right-0 z-30 mt-1.5 w-36 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-1 shadow-xl">
                              <button
                                type="button"
                                onClick={() => requestDelete(spotlight)}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-rose-500 hover:bg-rose-500/10"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> 删除此作品
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <p className="text-sm leading-relaxed text-[var(--lb-ink-muted)]">
                      {spotlight.brief || "暂无创作简报，点击右上角编辑图标补充核心设定简报。"}
                    </p>

                    {/* Borderless Typographic KPI Strip */}
                    <div className="space-y-2.5 pt-2">
                      <div className="sf-tabular grid grid-cols-2 divide-x divide-[var(--lb-border)] sm:grid-cols-4">
                        <div className="pr-4">
                          <div className="text-xl font-bold text-[var(--lb-ink)]">
                            {m ? `${m.committed}/${m.chapters}` : "—"}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--lb-ink-soft)]">已定稿章节</div>
                        </div>
                        <div className="px-4">
                          <div className="text-xl font-bold text-[var(--lb-ink)]">
                            {m ? m.words.toLocaleString() : "—"}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--lb-ink-soft)]">累计字数</div>
                        </div>
                        <div className="px-4 pt-2 sm:pt-0">
                          <div className="text-xl font-bold text-[var(--lb-ink)]">
                            {m ? m.entities : "—"}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--lb-ink-soft)]">设定库实体</div>
                        </div>
                        <div className="pl-4 pt-2 sm:pt-0">
                          <div className="text-xl font-bold text-[var(--lb-accent)]">
                            {m ? m.activeHooks : "—"}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--lb-ink-soft)]">活跃待收伏笔</div>
                        </div>
                      </div>

                      <div className="h-0.5 w-full overflow-hidden rounded-full bg-[var(--lb-elevated)]">
                        <div
                          className="h-full rounded-full bg-[var(--lb-ai)] transition-all duration-300"
                          style={{ width: `${commitPct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Clean Action Row */}
                  <div className="flex flex-wrap items-center gap-2 border-t border-[var(--lb-border)] pt-5">
                    <button
                      type="button"
                      onClick={() => {
                        setProjectId(spotlight.id);
                        setTab("studio");
                      }}
                      className="inline-flex items-center gap-2 rounded-xl bg-[var(--lb-ai)] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[var(--lb-ai-hover)]"
                    >
                      继续执笔写作 <ArrowRight className="h-3.5 w-3.5" />
                    </button>

                    {[
                      { tab: "bible" as const, label: "设定圣经", icon: Database },
                      { tab: "topology" as const, label: "关系拓扑", icon: Network },
                      { tab: "outline" as const, label: "卷纲章纲", icon: ListTree },
                      { tab: "walk" as const, label: "入戏推演", icon: Compass },
                    ].map(({ tab, label, icon: Icon }) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => {
                          setProjectId(spotlight.id);
                          setTab(tab);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3.5 py-2.5 text-xs font-medium text-[var(--lb-ink)] transition hover:border-[var(--lb-ai-border)]"
                      >
                        <Icon className="h-3.5 w-3.5 text-[var(--lb-ink-muted)]" />
                        {label}
                      </button>
                    ))}

                    <div className="ml-auto flex items-center gap-2">
                      <div ref={downloadMenuRef} className="relative">
                        <button
                          type="button"
                          onClick={() => setDownloadMenuOpen((v) => !v)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3.5 py-2.5 text-xs font-medium text-[var(--lb-ink)] transition hover:border-[var(--lb-ai-border)]"
                        >
                          <Download className="h-3.5 w-3.5 text-[var(--lb-ink-muted)]" />
                          <span>下载</span>
                          <ChevronDown className="h-3 w-3 text-[var(--lb-ink-soft)]" />
                        </button>

                        {downloadMenuOpen && (
                          <div className="lb-tactile-card absolute right-0 bottom-full z-30 mb-2 w-48 rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-1.5 shadow-xl">
                            {[
                              { fmt: "epub", label: "EPUB 电子书 (.epub)" },
                              { fmt: "docx", label: "Word 排版稿 (.docx)" },
                              { fmt: "md", label: "Markdown (.md)" },
                              { fmt: "txt", label: "纯文本 (.txt)" },
                              { fmt: "json", label: "设定库备份 (.json)" },
                            ].map(({ fmt, label }) => (
                              <a
                                key={fmt}
                                href={`/api/projects/${spotlight.id}/export?format=${fmt}`}
                                onClick={() => setDownloadMenuOpen(false)}
                                className="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium text-[var(--lb-ink)] transition hover:bg-[var(--lb-elevated)]"
                              >
                                <span>{label}</span>
                                <Download className="h-3 w-3 text-[var(--lb-ai)]" />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => openArchitect(spotlight)}
                        className="lb-chip-blue inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition hover:opacity-90"
                      >
                        <Sparkles className="h-3.5 w-3.5" /> AI 构筑世界
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          );
        })()
      )}

      {/* Secondary Library Grid (when multiple books exist) */}
      {otherProjects.length > 0 && (
        <section className="space-y-3.5">
          <h2 className="text-sm font-semibold text-[var(--lb-ink-muted)]">
            其余馆藏作品 ({otherProjects.length})
          </h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {otherProjects.map((p) => {
              const m = metricsMap[p.id];
              const cover = coverPalette(p.genre);
              return (
                <div
                  key={p.id}
                  className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] transition hover:border-[var(--lb-ai-border)]"
                >
                  <div className={`h-1.5 w-full bg-gradient-to-r ${cover.bg}`} />
                  <div className="flex flex-1 flex-col justify-between p-5">
                    <div>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="sf-serif text-lg font-bold text-[var(--lb-ink)]">{p.title}</h3>
                        <div className="flex max-w-full flex-wrap justify-end gap-1">
                          {splitGenreTags(p.genre).map((tag) => (
                            <span
                              key={tag}
                              className="shrink-0 whitespace-nowrap rounded-md bg-[var(--lb-elevated)] px-2 py-0.5 text-[10px] text-[var(--lb-ink-muted)]"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      </div>
                      <p className="sf-tabular mt-1 text-[11px] text-[var(--lb-ink-soft)]">
                        {m ? `${m.committed}/${m.chapters} 章 · ${m.words} 字 · ${m.entities} 设定` : `${p.pov} · ${p.target_words} 字/章`}
                      </p>
                      <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-[var(--lb-ink-muted)]">
                        {p.brief || "暂无简报"}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center gap-1.5 border-t border-[var(--lb-border)] pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setProjectId(p.id);
                          setTab("studio");
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--lb-ai)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--lb-ai-hover)]"
                      >
                        执笔 <ArrowRight className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setProjectId(p.id)}
                        className="rounded-lg border border-[var(--lb-border)] px-2.5 py-1.5 text-xs text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                      >
                        设为主书
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(p);
                          setTitleError("");
                          setCreateOpen(true);
                        }}
                        aria-label={`编辑 ${p.title}`}
                        title="编辑作品"
                        className="ml-auto rounded-lg p-1.5 text-[var(--lb-ink-soft)] hover:text-[var(--lb-ink)]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => requestDelete(p)}
                        aria-label={`删除 ${p.title}`}
                        title="删除作品"
                        className="rounded-lg p-1.5 text-[var(--lb-ink-soft)] hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Curated Quick-Start Inspiration Templates */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[var(--lb-ink)]">灵感开书模板</h2>
            <p className="text-xs text-[var(--lb-ink-soft)]">
              选一个题材骨架即可一键填入禁忌、视角与核心冲突，快速开写下一部作品
            </p>
          </div>
        </div>
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {GENRE_TEMPLATES.map((tpl) => (
            <button
              key={tpl.label}
              type="button"
              onClick={() => openTemplateCreate(tpl)}
              className="group flex flex-col justify-between rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-4 text-left transition hover:border-[var(--lb-ai-border)]"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[var(--lb-ink)] group-hover:text-[var(--lb-ai-ink)]">
                    {tpl.label}
                  </span>
                  <span className="rounded-full bg-[var(--lb-elevated)] px-2 py-0.5 text-[10px] text-[var(--lb-ink-muted)]">
                    {tpl.tag}
                  </span>
                </div>
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--lb-ink-muted)]">
                  {tpl.brief}
                </p>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-[var(--lb-border)] pt-2.5 text-[11px] text-[var(--lb-ink-soft)]">
                <span>{tpl.pov}</span>
                <span className="text-[var(--lb-ai-ink)] opacity-80 group-hover:opacity-100">使用模板 +</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Create / Edit Project Modal */}
      <Modal
        open={createOpen}
        title={editing.id ? "编辑作品设定" : "立项新作品（支持 AI 灵感立项助手）"}
        onClose={() => {
          setCreateOpen(false);
          setIdeatePrompt("");
          setPrevEditingBackup(null);
        }}
        wide
      >
        <div className="space-y-3">
          {/* AI Idea-Expansion Assistant */}
          <div className="rounded-2xl border border-[var(--lb-ai-border)] bg-[var(--lb-elevated)] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--lb-ai-ink)]">
                <Sparkles className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
                AI 立项灵感助手（输入脑洞想法，一键补全专业设定并覆盖表单）
              </span>
              {prevEditingBackup && (
                <button
                  type="button"
                  onClick={() => {
                    setEditing(prevEditingBackup);
                    setPrevEditingBackup(null);
                    notify("已撤销 AI 覆盖，恢复上次表单内容", "info");
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                >
                  <RotateCcw className="h-3 w-3" /> 撤销覆盖
                </button>
              )}
            </div>
            <textarea
              rows={2}
              value={ideatePrompt}
              onChange={(e) => setIdeatePrompt(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !ideating) {
                  e.preventDefault();
                  void handleIdeateProject();
                }
              }}
              placeholder="说说你的脑洞：例如「现代外卖员每送一单都会收到死人的冥币打赏，必须用它们在午夜便利店买命，偏民俗诡异风」..."
              className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] px-3 py-2 text-xs text-[var(--lb-ink)] placeholder:text-[var(--lb-ink-soft)] focus:border-[var(--lb-ai)] focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--lb-ink-soft)]">
                会自动结合你已填的书名/题材深化，并生成简报、禁忌与文风规范（Ctrl+Enter 触发）
              </span>
              <button
                type="button"
                disabled={ideating}
                onClick={() => void handleIdeateProject()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--lb-ai)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--lb-ai-hover)] disabled:opacity-50"
              >
                {ideating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {ideating ? "正在补全设定..." : "AI 扩写并覆盖表单"}
              </button>
            </div>
          </div>

          {!editing.id && (
            <div className="rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3">
              <span className="mb-1.5 block text-xs font-medium text-[var(--lb-ink-muted)]">或快速填充题材模板：</span>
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
                    className="rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2.5 py-1 text-xs font-medium text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="project-title-input" className="mb-1 block text-xs font-medium text-[var(--lb-ink-muted)]">
                书名 *
              </label>
              <input
                id="project-title-input"
                value={editing.title ?? ""}
                onChange={(e) => {
                  setEditing({ ...editing, title: e.target.value });
                  if (titleError) setTitleError("");
                }}
                aria-invalid={Boolean(titleError)}
                className={`w-full rounded-xl border bg-[var(--lb-elevated)] px-3 py-2 text-sm text-[var(--lb-ink)] focus:outline-none ${
                  titleError
                    ? "border-rose-500 focus:border-rose-500"
                    : "border-[var(--lb-border)] focus:border-[var(--lb-ai)]"
                }`}
                placeholder="例如：青冥录"
              />
              {titleError && <p className="mt-1 text-[11px] font-medium text-rose-500">{titleError}</p>}
            </div>
            <div>
              <label htmlFor="project-genre-input" className="mb-1 block text-xs font-medium text-[var(--lb-ink-muted)]">
                题材
              </label>
              <input
                id="project-genre-input"
                value={editing.genre ?? ""}
                onChange={(e) => setEditing({ ...editing, genre: e.target.value })}
                className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-2 text-sm text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="project-pov-input" className="mb-1 block text-xs font-medium text-[var(--lb-ink-muted)]">
                叙事视角
              </label>
              <input
                id="project-pov-input"
                value={editing.pov ?? ""}
                onChange={(e) => setEditing({ ...editing, pov: e.target.value })}
                className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-2 text-sm text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="project-words-input" className="mb-1 block text-xs font-medium text-[var(--lb-ink-muted)]">
                单章目标字数
              </label>
              <input
                id="project-words-input"
                type="number"
                value={editing.target_words ?? 3000}
                onChange={(e) => setEditing({ ...editing, target_words: Number(e.target.value) })}
                className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-2 text-sm text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--lb-ink-muted)]">基调</label>
            <input
              value={editing.tone ?? ""}
              onChange={(e) => setEditing({ ...editing, tone: e.target.value })}
              className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-2 text-sm text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--lb-ink-muted)]">作品禁忌</label>
            <input
              value={editing.prohibitions ?? ""}
              onChange={(e) => setEditing({ ...editing, prohibitions: e.target.value })}
              className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-2 text-sm text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--lb-ink-muted)]">创作简报 / 核心灵感</label>
            <textarea
              rows={3}
              value={editing.brief ?? ""}
              onChange={(e) => setEditing({ ...editing, brief: e.target.value })}
              className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-2 text-sm text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--lb-ink-muted)]">文风规范（可选）</label>
            <textarea
              rows={2}
              value={editing.style_guide ?? ""}
              onChange={(e) => setEditing({ ...editing, style_guide: e.target.value })}
              placeholder="例如：动作与器物细节驱动情绪，对话含潜台词，禁止空泛抒情..."
              className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-2 text-xs text-[var(--lb-ink)] placeholder:text-[var(--lb-ink-soft)] focus:border-[var(--lb-ai)] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setCreateOpen(false);
                setIdeatePrompt("");
                setPrevEditingBackup(null);
              }}
              className="rounded-xl border border-[var(--lb-border)] px-4 py-2 text-sm text-[var(--lb-ink)]"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void handleSaveProject()}
              className="rounded-xl bg-[var(--lb-ai)] px-5 py-2 text-sm font-medium text-white hover:bg-[var(--lb-ai-hover)]"
            >
              {editing.id ? "保存修改" : "创建作品"}
            </button>
          </div>
        </div>
      </Modal>

      {/* Architect Draft Modal */}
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
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-[var(--lb-ai)] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={archLoading}
              onClick={() => void runArchitect()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--lb-ai)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--lb-ai-hover)] disabled:opacity-50"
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
                      draftTab === t.key ? "bg-[var(--lb-ai)] text-white" : "bg-white text-slate-600"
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
                      <p className="font-semibold text-[var(--lb-ai-ink)]">{ev.story_time} · {ev.title}</p>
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

      {styleCloneTarget && (
        <StyleCloneModal
          open={true}
          onClose={() => setStyleCloneTarget(null)}
          project={styleCloneTarget}
          onApplied={onRefresh}
        />
      )}

      <Modal
        open={Boolean(deleteTarget)}
        title="确认删除作品"
        onClose={() => {
          setDeleteTarget(null);
          setDeleteConfirmText("");
        }}
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-[var(--lb-ink-muted)]">
              此操作将永久删除作品「<span className="font-semibold text-[var(--lb-ink)]">{deleteTarget.title}</span>」及其全部设定圣经、关系拓扑与章节正稿，无法恢复。
            </p>
            <div>
              <label htmlFor="delete-project-confirm" className="mb-1.5 block text-xs font-medium text-[var(--lb-ink-muted)]">
                请输入完整书名以确认删除：
              </label>
              <input
                id="delete-project-confirm"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder={deleteTarget.title}
                className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-2 text-sm text-[var(--lb-ink)] focus:border-rose-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteConfirmText("");
                }}
                className="rounded-xl border border-[var(--lb-border)] px-4 py-2 text-xs font-medium text-[var(--lb-ink)]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={deleteConfirmText.trim() !== deleteTarget.title.trim()}
                onClick={() => void confirmDeleteProject()}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
              >
                永久删除
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
