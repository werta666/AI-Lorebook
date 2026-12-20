import { BookOpen, Compass, Database, Feather, GitFork, ListTree, Network, Search, Sparkles } from "lucide-react";
import type { Project } from "../api/types";
import { type TabKey, type UiTheme, useAppStore } from "../store/useAppStore";

const THEME_OPTIONS: { key: UiTheme; label: string; swatch: string; ring: string }[] = [
  { key: "dark", label: "曜石黑", swatch: "#181B20", ring: "border-slate-500/70" },
  { key: "linen", label: "雅川瓷白", swatch: "#F8FAFC", ring: "border-slate-400" },
  { key: "forest", label: "雅丹玄青", swatch: "#1E6B56", ring: "border-emerald-300/60" },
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
  const { activeTab, setTab, uiTheme, setUiTheme, assistantOpen, toggleAssistant } = useAppStore();
  if (!project || activeTab === "projects" || activeTab === "settings") return null;

  return (
    <header className="sticky top-0 z-20 flex h-12 items-center justify-between gap-2 border-b border-[var(--lb-border)] bg-white/90 px-3 pl-14 backdrop-blur-xl md:gap-4 md:px-5 md:pl-20">
      <button
        type="button"
        onClick={() => setTab("projects")}
        className="inline-flex min-w-0 shrink-0 items-center gap-1.5 whitespace-nowrap text-xs text-slate-500 hover:text-slate-900 md:gap-2"
      >
        <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--lb-ai)]" />
        <span className="max-w-[110px] truncate whitespace-nowrap text-sm font-semibold text-slate-900 sm:max-w-[180px]">
          {project.title}
        </span>
        <span className="hidden max-w-[110px] shrink-0 truncate whitespace-nowrap rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 lg:inline-block">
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

      <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
        <button
          type="button"
          onClick={toggleAssistant}
          title="打开设定圣经助手"
          aria-pressed={assistantOpen}
          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
            assistantOpen
              ? "border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)] text-[var(--lb-ai-ink)]"
              : "border-slate-200 bg-slate-50 text-slate-600 hover:border-[var(--lb-ai-border)] hover:text-slate-900"
          }`}
        >
          <Sparkles className="h-3 w-3 text-[var(--lb-ai)]" />
          <span className="hidden sm:inline">设定助手</span>
        </button>

        {onOpenPalette && (
          <button
            type="button"
            onClick={onOpenPalette}
            title="全局速查 (Ctrl+K)"
            className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-500 transition hover:border-[var(--lb-ai-border)] hover:text-slate-900 sm:inline-flex"
          >
            <Search className="h-3 w-3 text-[var(--lb-ai)]" />
            <span>速查</span>
            <kbd className="hidden rounded bg-white/10 px-1 py-0.2 text-[10px] opacity-75 md:inline">Ctrl K</kbd>
          </button>
        )}

        <div
          className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2 py-1 sm:flex"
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
              className={`h-3 w-3 rounded-full border transition-all ${t.ring} ${
                uiTheme === t.key
                  ? "opacity-100 shadow-[0_0_0_1.5px_var(--lb-surface),0_0_0_2.5px_var(--lb-accent)]"
                  : "opacity-75 hover:opacity-100"
              }`}
            />
          ))}
        </div>
      </div>
    </header>
  );
}
