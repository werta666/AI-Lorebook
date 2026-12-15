import { BookOpen, Compass, Database, Feather, GitFork, ListTree, Network, Search } from "lucide-react";
import type { Project } from "../api/types";
import { type TabKey, type UiTheme, useAppStore } from "../store/useAppStore";

const THEME_OPTIONS: { key: UiTheme; label: string; swatch: string }[] = [
  { key: "dark", label: "曜石黑", swatch: "#181B20" },
  { key: "linen", label: "雅川瓷白", swatch: "#F1F3F5" },
  { key: "forest", label: "雅丹玄青", swatch: "#16211E" },
];

const STEPS: { key: TabKey; label: string; icon: typeof Database }[] = [
  { key: "bible", label: "设定圣经", icon: Database },
  { key: "topology", label: "关系拓扑", icon: Network },
  { key: "outline", label: "卷纲章纲", icon: ListTree },
  { key: "logic", label: "逻辑树", icon: GitFork },
  { key: "walk", label: "入戏推演", icon: Compass },
  { key: "studio", label: "沉浸写作台", icon: Feather },
];

export function BookRibbon({
  project,
  onOpenPalette,
}: {
  project: Project | null;
  onOpenPalette?: () => void;
}) {
  const { activeTab, setTab, uiTheme, setUiTheme } = useAppStore();
  if (!project || activeTab === "projects" || activeTab === "settings") return null;

  return (
    <header className="sticky top-0 z-20 flex h-12 items-center justify-between gap-4 border-b border-[var(--lb-border)] bg-white/90 px-5 pl-20 backdrop-blur-xl">
      <button
        type="button"
        onClick={() => setTab("projects")}
        className="inline-flex items-center gap-2 text-xs text-slate-500 hover:text-slate-900"
      >
        <BookOpen className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
        <span className="text-sm font-semibold text-slate-900">{project.title}</span>
        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
          {project.genre || "长篇"}
        </span>
      </button>

      <nav className="flex items-center gap-1 overflow-x-auto">
        {STEPS.map(({ key, label, icon: Icon }) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? "bg-[var(--lb-ai-soft)] text-[var(--lb-ai-ink)]"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? "text-[var(--lb-ai)]" : "text-slate-400"}`} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      <div className="hidden items-center gap-2 sm:flex">
        {onOpenPalette && (
          <button
            type="button"
            onClick={onOpenPalette}
            title="全局速查 (Ctrl+K)"
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-500 transition hover:border-[var(--lb-ai-border)] hover:text-slate-900"
          >
            <Search className="h-3 w-3 text-[var(--lb-ai)]" />
            <span>速查</span>
            <kbd className="rounded bg-white/10 px-1 py-0.2 text-[10px] opacity-75">Ctrl K</kbd>
          </button>
        )}

        <div
          className="flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-1.5 py-1"
          title="切换低眩光主题"
        >
          {THEME_OPTIONS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setUiTheme(t.key)}
              title={t.label}
              aria-label={t.label}
              style={{ backgroundColor: t.swatch }}
              className={`h-3.5 w-3.5 rounded-full border border-slate-400/50 transition-transform ${
                uiTheme === t.key ? "scale-115 ring-2 ring-[var(--lb-accent)] ring-offset-1 ring-offset-transparent" : "opacity-70 hover:opacity-100"
              }`}
            />
          ))}
        </div>
      </div>
    </header>
  );
}
