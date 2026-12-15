import { BookOpen, Compass, Database, Feather, ListTree, Network } from "lucide-react";
import type { Project } from "../api/types";
import { type TabKey, useAppStore } from "../store/useAppStore";

const STEPS: { key: TabKey; label: string; icon: typeof Database }[] = [
  { key: "bible", label: "设定圣经", icon: Database },
  { key: "topology", label: "关系拓扑", icon: Network },
  { key: "outline", label: "卷纲章纲", icon: ListTree },
  { key: "walk", label: "入戏推演", icon: Compass },
  { key: "studio", label: "沉浸写作台", icon: Feather },
];

export function BookRibbon({ project }: { project: Project | null }) {
  const { activeTab, setTab } = useAppStore();
  if (!project || activeTab === "projects" || activeTab === "settings") return null;

  return (
    <header className="sticky top-0 z-20 flex h-12 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/90 px-5 pl-20 backdrop-blur-md">
      <button
        type="button"
        onClick={() => setTab("projects")}
        className="inline-flex items-center gap-2 text-xs text-slate-500 hover:text-slate-900"
      >
        <BookOpen className="h-3.5 w-3.5 text-indigo-600" />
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
                  ? "bg-indigo-50 text-indigo-700"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? "text-indigo-600" : "text-slate-400"}`} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </header>
  );
}
