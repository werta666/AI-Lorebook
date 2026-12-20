import { useEffect, useMemo, useRef, useState } from "react";
import {
  Anchor,
  BookOpen,
  Compass,
  Database,
  Feather,
  GitFork,
  ListTree,
  Network,
  Package,
  Palette,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  User,
} from "lucide-react";
import { api } from "../api/client";
import type {
  Chapter,
  Character,
  Item,
  PlotHook,
  Project,
  Skill,
  TimelineEvent,
  WorldRule,
} from "../api/types";
import { type TabKey, useAppStore } from "../store/useAppStore";
import { statusLabel } from "../utils/statusLabels";

interface PaletteEntry {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  keywords: string;
  icon: typeof Search;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  project: Project | null;
}

export function CommandPalette({ open, onClose, project }: CommandPaletteProps) {
  const { setTab, setChapterId, setUiTheme, notify } = useAppStore();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chars, setChars] = useState<Character[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [rules, setRules] = useState<WorldRule[]>([]);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [hooks, setHooks] = useState<PlotHook[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCursor(0);
    setTimeout(() => inputRef.current?.focus(), 20);
    if (!project) return;
    void Promise.all([
      api.listChapters(project.id).catch(() => []),
      api.listCharacters(project.id).catch(() => []),
      api.listItems(project.id).catch(() => []),
      api.listSkills(project.id).catch(() => []),
      api.listRules(project.id).catch(() => []),
      api.listTimeline(project.id).catch(() => []),
      api.listHooks(project.id).catch(() => []),
    ]).then(([chs, cs, its, sks, rls, tls, hks]) => {
      setChapters(chs);
      setChars(cs);
      setItems(its);
      setSkills(sks);
      setRules(rls);
      setTimeline(tls);
      setHooks(hks);
    });
  }, [open, project?.id]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const nav = (tab: TabKey) => {
      setTab(tab);
      onClose();
    };

    const actions: PaletteEntry[] = [
      {
        id: "act-studio",
        group: "快捷导航",
        title: "进入沉浸写作台",
        subtitle: "三栏分屏流式生成与定点精修",
        keywords: "写作 studio write",
        icon: Feather,
        run: () => nav("studio"),
      },
      {
        id: "act-logic",
        group: "快捷导航",
        title: "打开叙事逻辑树",
        subtitle: "总纲 → 分卷 → 章节 → 因果伏笔全局图谱",
        keywords: "逻辑树 logic tree",
        icon: GitFork,
        run: () => nav("logic"),
      },
      {
        id: "act-topology",
        group: "快捷导航",
        title: "查看关系拓扑与矩阵",
        subtitle: "人物/物品/势力网状关系图",
        keywords: "拓扑 topology graph",
        icon: Network,
        run: () => nav("topology"),
      },
      {
        id: "act-outline",
        group: "快捷导航",
        title: "卷纲章纲与批量连写",
        subtitle: "分卷泳道、实体绑定、导入与 Autopilot",
        keywords: "大纲 卷纲 outline autopilot",
        icon: ListTree,
        run: () => nav("outline"),
      },
      {
        id: "act-walk",
        group: "快捷导航",
        title: "入戏推演与采风",
        subtitle: "第一人称扮演试戏并提取设定",
        keywords: "入戏 walk roleplay",
        icon: Compass,
        run: () => nav("walk"),
      },
      {
        id: "act-settings",
        group: "快捷导航",
        title: "模型路由与提示词设置",
        subtitle: "服务商配置、6 角色路由、导出恢复",
        keywords: "设置 settings model api",
        icon: Settings,
        run: () => nav("settings"),
      },
      {
        id: "theme-dark",
        group: "外观主题",
        title: "切换至「曜石黑」低眩光暗色",
        subtitle: "HarmonyOS Next Dark Default",
        keywords: "主题 暗黑 dark",
        icon: Palette,
        run: () => {
          setUiTheme("dark");
          notify("已切换为曜石黑主题", "info");
          onClose();
        },
      },
      {
        id: "theme-linen",
        group: "外观主题",
        title: "切换至「雅川瓷白」护眼浅色",
        subtitle: "HarmonyOS Ceramic White",
        keywords: "主题 浅色 白色 linen",
        icon: Palette,
        run: () => {
          setUiTheme("linen");
          notify("已切换为雅川瓷白主题", "info");
          onClose();
        },
      },
      {
        id: "theme-forest",
        group: "外观主题",
        title: "切换至「雅丹玄青」深林护眼色",
        subtitle: "HarmonyOS Obsidian Teal",
        keywords: "主题 绿色 玄青 forest",
        icon: Palette,
        run: () => {
          setUiTheme("forest");
          notify("已切换为雅丹玄青主题", "info");
          onClose();
        },
      },
    ];

    if (!project) return actions;

    const chEntries: PaletteEntry[] = chapters.map((ch) => ({
      id: `ch-${ch.id}`,
      group: "章节直达",
      title: `第${ch.chapter_number}章 · ${ch.title || "未命名"}`,
      subtitle: `${ch.word_count} 字 · ${statusLabel(ch.status, "构思中")}`,
      keywords: `${ch.chapter_number} ${ch.title} ${ch.outline}`,
      icon: BookOpen,
      run: () => {
        setChapterId(ch.id);
        setTab("studio");
        onClose();
      },
    }));

    const charEntries: PaletteEntry[] = chars.map((c) => ({
      id: `char-${c.id}`,
      group: "人物档案",
      title: c.name,
      subtitle: `${c.faction || "散修"} · ${c.power_level || "未知境界"} · ${statusLabel(c.status, "活跃")}`,
      keywords: `${c.name} ${(c.aliases ?? []).join(" ")} ${c.faction} ${c.motivation}`,
      icon: User,
      run: () => nav("bible"),
    }));

    const itemSkillEntries: PaletteEntry[] = [
      ...items.map((it) => ({
        id: `item-${it.id}`,
        group: "物品与功法",
        title: it.name,
        subtitle: `${it.category || "器物"} · ${it.grade || ""} · ${statusLabel(it.status, "完好")}`,
        keywords: `${it.name} ${it.description} ${it.location}`,
        icon: Package,
        run: () => nav("bible"),
      })),
      ...skills.map((sk) => ({
        id: `skill-${sk.id}`,
        group: "物品与功法",
        title: sk.name,
        subtitle: `功法 · ${sk.proficiency || "未知"} · ${sk.cost_cooldown || ""}`,
        keywords: `${sk.name} ${sk.description}`,
        icon: Sparkles,
        run: () => nav("bible"),
      })),
    ];

    const loreEntries: PaletteEntry[] = [
      ...rules.map((r) => ({
        id: `rule-${r.id}`,
        group: "铁律·时间线·伏笔",
        title: r.title,
        subtitle: `P${r.priority} ${r.category} · ${r.content.slice(0, 42)}`,
        keywords: `${r.title} ${r.category} ${r.content} ${(r.tags ?? []).join(" ")}`,
        icon: ShieldAlert,
        run: () => nav("bible"),
      })),
      ...timeline.map((ev) => ({
        id: `tl-${ev.id}`,
        group: "铁律·时间线·伏笔",
        title: `${ev.story_time ? `${ev.story_time} · ` : ""}${ev.title}`,
        subtitle: ev.description.slice(0, 46) || ev.location,
        keywords: `${ev.title} ${ev.story_time} ${ev.description}`,
        icon: Database,
        run: () => nav("logic"),
      })),
      ...hooks.map((h) => ({
        id: `hk-${h.id}`,
        group: "铁律·时间线·伏笔",
        title: h.title,
        subtitle: `伏笔 (${statusLabel(h.status, "待推进")}) · ${h.premise.slice(0, 42)}`,
        keywords: `${h.title} ${h.premise} ${h.notes}`,
        icon: Anchor,
        run: () => nav("bible"),
      })),
    ];

    return [...chEntries, ...charEntries, ...itemSkillEntries, ...loreEntries, ...actions];
  }, [project, chapters, chars, items, skills, rules, timeline, hooks, setTab, setChapterId, setUiTheme, notify, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries.slice(0, 20);
    return entries
      .filter(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          e.subtitle.toLowerCase().includes(q) ||
          e.keywords.toLowerCase().includes(q),
      )
      .slice(0, 24);
  }, [entries, query]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => (filtered.length > 0 ? (c + 1) % filtered.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => (filtered.length > 0 ? (c - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === "Enter" && filtered[cursor]) {
      e.preventDefault();
      filtered[cursor].run();
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-4 pt-[12vh] backdrop-blur-xs"
    >
      <div
        onKeyDown={handleKeyDown}
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] shadow-[0_24px_70px_rgba(0,0,0,0.45)]"
      >
        <div className="flex items-center gap-3 border-b border-[var(--lb-border)] px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-[var(--lb-ai)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              project
                ? `全局检索《${project.title}》章节、人物、法宝、伏笔或跳转指令...`
                : "全局检索快捷导航与主题切换..."
            }
            className="w-full bg-transparent text-sm text-[var(--lb-ink)] placeholder:text-[var(--lb-ink-soft)] focus:outline-none"
          />
          <kbd className="rounded border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--lb-ink-muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-[52vh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--lb-ink-muted)]">
              未找到匹配「{query}」的章节或设定
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === cursor;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setCursor(idx)}
                  onClick={item.run}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors ${
                    active
                      ? "bg-[var(--lb-ai-soft)] text-[var(--lb-ai-ink)]"
                      : "text-[var(--lb-ink)] hover:bg-[var(--lb-elevated)]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? "text-[var(--lb-ai)]" : "text-[var(--lb-ink-muted)]"
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold">{item.title}</p>
                      <p className="truncate text-[11px] text-[var(--lb-ink-muted)]">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2 py-0.5 text-[10px] text-[var(--lb-ink-muted)]">
                    {item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--lb-border)] bg-[var(--lb-elevated)] px-4 py-2 text-[11px] text-[var(--lb-ink-muted)]">
          <span>↑↓ 选择 · Enter 跳转 · Ctrl+K 随时呼出</span>
          <span className="sf-tabular">{filtered.length} 项匹配</span>
        </div>
      </div>
    </div>
  );
}
