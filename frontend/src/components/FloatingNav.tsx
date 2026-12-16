import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  ChevronsUpDown,
  Compass,
  Database,
  Feather,
  GitFork,
  ListTree,
  Network,
  Sliders,
  X,
} from "lucide-react";
import type { Project } from "../api/types";
import { type TabKey, type UiTheme, useAppStore } from "../store/useAppStore";

const THEME_OPTIONS: { key: UiTheme; label: string; swatch: string }[] = [
  { key: "dark", label: "曜石", swatch: "#181B20" },
  { key: "linen", label: "瓷白", swatch: "#F1F3F5" },
  { key: "forest", label: "玄青", swatch: "#16211E" },
];

const NAV_ITEMS: {
  key: TabKey;
  label: string;
  short: string;
  hint: string;
  needsProject?: boolean;
  icon: typeof BookOpen;
}[] = [
  { key: "projects", label: "作品书架", short: "书架", hint: "立项引导与典藏概览", icon: BookOpen },
  { key: "bible", label: "设定圣经", short: "圣经", hint: "人物 · 势力 · 物品 · 伏笔", needsProject: true, icon: Database },
  { key: "topology", label: "关系拓扑", short: "拓扑", hint: "实体网络与关系矩阵", needsProject: true, icon: Network },
  { key: "outline", label: "卷纲章纲", short: "卷纲", hint: "故事节拍与切片绑定", needsProject: true, icon: ListTree },
  { key: "logic", label: "逻辑树", short: "逻辑", hint: "因果脉络与章节生成进度", needsProject: true, icon: GitFork },
  { key: "walk", label: "入戏推演", short: "入戏", hint: "代入世界 / 时间线 / 采风", needsProject: true, icon: Compass },
  { key: "studio", label: "沉浸写作台", short: "写作", hint: "低眩光稿纸与 AI 精修", needsProject: true, icon: Feather },
  { key: "settings", label: "系统设置", short: "设置", hint: "模型 · 词库 · 提示词 · 导出", icon: Sliders },
];

export function FloatingNav({ projects }: { projects: Project[] }) {
  const { activeTab, setTab, uiTheme, setUiTheme, currentProjectId, setProjectId, notify } = useAppStore();
  const [open, setOpen] = useState(false);
  const dockRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onClickAway = (e: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      window.addEventListener("keydown", onKey);
      window.addEventListener("mousedown", onClickAway);
    }
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClickAway);
    };
  }, [open]);

  const activeItem = NAV_ITEMS.find((n) => n.key === activeTab) ?? NAV_ITEMS[0];
  const ActiveIcon = activeItem.icon;
  const hasProject = Boolean(currentProjectId && projects.some((p) => p.id === currentProjectId));
  const activeProject = projects.find((p) => p.id === currentProjectId);

  return (
    <>
      {open && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-black/25 backdrop-blur-[2px] transition-opacity duration-200"
        />
      )}

      <div ref={dockRef} className="fixed top-1/2 left-3.5 z-40 -translate-y-1/2 select-none">
        {!open ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="展开导航菜单"
            title={`${activeItem.label} · 点击展开工作台`}
            className="lb-tactile-card group relative flex flex-col items-center gap-2 rounded-[20px] border border-[var(--lb-border)] bg-[var(--lb-surface)]/92 px-2.5 py-3 text-[var(--lb-ink-muted)] backdrop-blur-xl transition-all duration-200 hover:border-[var(--lb-ai-border)] hover:text-[var(--lb-ink)]"
          >
            <span className="absolute top-3.5 left-0 h-4 w-[3px] rounded-r-full bg-[var(--lb-ai)] transition-all duration-200 group-hover:h-6" />
            <ActiveIcon className="h-4.5 w-4.5 text-[var(--lb-ai)] transition-transform duration-150 group-hover:scale-105" />
            <span className="text-[10px] font-semibold leading-none text-[var(--lb-ink)]">
              {activeItem.short}
            </span>
            <span className="h-px w-3.5 bg-[var(--lb-border)]" />
            <ChevronsUpDown className="h-3.5 w-3.5 text-[var(--lb-ink-soft)] transition-colors group-hover:text-[var(--lb-ai)]" />
          </button>
        ) : (
          <div className="sf-dock-expand lb-tactile-card w-72 rounded-[24px] border border-[var(--lb-border)] bg-[var(--lb-surface)]/96 p-3.5 backdrop-blur-2xl">
            {/* Active Book Plate + Close */}
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-medium tracking-wider text-[var(--lb-ink-soft)] uppercase">
                  当前作品
                </p>
                {projects.length > 0 ? (
                  <select
                    value={currentProjectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    aria-label="切换当前作品"
                    className="mt-0.5 w-full truncate bg-transparent text-xs font-semibold text-[var(--lb-ink)] focus:outline-none"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="mt-0.5 truncate text-xs font-medium text-[var(--lb-ai-ink)]">
                    请先在书架立项
                  </p>
                )}
                {activeProject?.genre && (
                  <p className="truncate text-[10px] text-[var(--lb-ink-soft)]">
                    {activeProject.genre}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="收起导航"
                className="rounded-xl p-1.5 text-[var(--lb-ink-soft)] transition hover:bg-[var(--lb-surface)] hover:text-[var(--lb-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Clean HarmonyOS Navigation List */}
            <nav className="mt-3 space-y-1">
              {NAV_ITEMS.map(({ key, label, hint, needsProject, icon: Icon }) => {
                const active = activeTab === key;
                const locked = Boolean(needsProject && !hasProject);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      if (locked) {
                        notify("请先创建并选定一部作品", "info");
                        setTab("projects");
                        setOpen(false);
                        return;
                      }
                      setTab(key);
                      setOpen(false);
                    }}
                    className={`relative flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${
                      active
                        ? "bg-[var(--lb-ai-soft)] text-[var(--lb-ai-ink)]"
                        : locked
                          ? "text-[var(--lb-ink-soft)] opacity-60 hover:bg-[var(--lb-elevated)]"
                          : "text-[var(--lb-ink)] hover:bg-[var(--lb-elevated)]"
                    }`}
                  >
                    {active && (
                      <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full bg-[var(--lb-ai)]" />
                    )}
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                        active
                          ? "bg-[var(--lb-ai)] text-white"
                          : "bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between text-xs font-semibold leading-tight">
                        <span>{label}</span>
                        {locked && (
                          <span className="rounded bg-[var(--lb-elevated)] px-1.5 py-0.5 text-[10px] font-normal text-[var(--lb-ink-soft)]">
                            需选书
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] text-[var(--lb-ink-soft)]">
                        {hint}
                      </span>
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Footer Theme Pill Switcher */}
            <div className="mt-3 flex items-center justify-between border-t border-[var(--lb-border)] pt-2.5 text-[11px] text-[var(--lb-ink-soft)]">
              <span>Esc 收起</span>
              <div className="flex items-center gap-1 rounded-full bg-[var(--lb-elevated)] p-0.5">
                {THEME_OPTIONS.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setUiTheme(t.key)}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium transition ${
                      uiTheme === t.key
                        ? "bg-[var(--lb-ai-soft)] text-[var(--lb-ai-ink)]"
                        : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                    }`}
                  >
                    <span
                      style={{ backgroundColor: t.swatch }}
                      className="h-2 w-2 rounded-full border border-white/25"
                    />
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
