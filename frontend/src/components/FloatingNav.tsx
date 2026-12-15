import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  ChevronsUpDown,
  Compass,
  Database,
  Feather,
  ListTree,
  Network,
  Sliders,
  X,
} from "lucide-react";
import type { Project } from "../api/types";
import { type TabKey, useAppStore } from "../store/useAppStore";

const NAV_ITEMS: {
  key: TabKey;
  label: string;
  hint: string;
  needsProject?: boolean;
  icon: typeof BookOpen;
}[] = [
  { key: "projects", label: "作品书架", hint: "立项引导与世界构筑", icon: BookOpen },
  { key: "bible", label: "设定圣经", hint: "6 类结构化台账", needsProject: true, icon: Database },
  { key: "topology", label: "关系拓扑", hint: "人物/物品/伏笔图谱", needsProject: true, icon: Network },
  { key: "outline", label: "卷纲章纲", hint: "分卷与实体切片绑定", needsProject: true, icon: ListTree },
  { key: "walk", label: "入戏推演", hint: "代入世界/时间线/采风", needsProject: true, icon: Compass },
  { key: "studio", label: "沉浸写作台", hint: "书房纸面与 AI 闭环", needsProject: true, icon: Feather },
  { key: "settings", label: "模型中心", hint: "服务商 / 模型选择 / 提示词", icon: Sliders },
];

export function FloatingNav({ projects }: { projects: Project[] }) {
  const { activeTab, setTab, currentProjectId, setProjectId, notify } = useAppStore();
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

  return (
    <>
      {open && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-slate-950/15 backdrop-blur-[1px] transition-opacity duration-200"
        />
      )}

      <div ref={dockRef} className="fixed top-1/2 left-3.5 z-40 -translate-y-1/2 select-none">
        {!open ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="展开导航菜单"
            title={`${activeItem.label} · 点击上下展开`}
            className="group flex flex-col items-center gap-2 rounded-2xl border border-slate-200/90 bg-white/92 px-2.5 py-3 text-slate-700 shadow-[0_8px_24px_rgba(15,23,42,0.10)] backdrop-blur-md transition-all duration-150 hover:border-indigo-300 hover:bg-white hover:text-indigo-600 hover:shadow-[0_12px_28px_rgba(79,70,229,0.14)]"
          >
            <ActiveIcon className="h-4.5 w-4.5 text-indigo-600 transition-transform duration-150 group-hover:scale-105" />
            <span className="h-px w-3.5 bg-slate-200" />
            <ChevronsUpDown className="h-3.5 w-3.5 text-slate-400 transition-colors group-hover:text-indigo-500" />
          </button>
        ) : (
          <div className="sf-dock-expand w-68 rounded-2xl border border-slate-200/90 bg-white/96 p-3 shadow-[0_20px_50px_rgba(15,23,42,0.16)] backdrop-blur-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-1 pb-2.5">
              <div>
                <p className="text-sm font-semibold tracking-tight text-slate-900">AI-Lorebook</p>
                <p className="text-[11px] text-slate-500">结构化叙事工作台</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="收起导航"
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2.5 border-b border-slate-100 pb-2.5">
              <label className="mb-1 block px-1 text-[11px] font-medium text-slate-500">
                当前执笔作品
              </label>
              {projects.length > 0 ? (
                <select
                  value={currentProjectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:outline-none"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="px-1 text-xs text-indigo-600">请先在「作品书架」立项</p>
              )}
            </div>

            <nav className="mt-2.5 space-y-1">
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
                    className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${
                      active
                        ? "bg-indigo-600 text-white shadow-xs"
                        : locked
                          ? "text-slate-400 hover:bg-slate-50"
                          : "text-slate-800 hover:bg-slate-100/80"
                    }`}
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                        active ? "bg-white/15 text-white" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between text-xs font-semibold leading-tight">
                        <span>{label}</span>
                        {locked && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-normal text-slate-500">
                            需选书
                          </span>
                        )}
                      </span>
                      <span
                        className={`mt-0.5 block truncate text-[11px] ${
                          active ? "text-indigo-100" : "text-slate-500"
                        }`}
                      >
                        {hint}
                      </span>
                    </span>
                  </button>
                );
              })}
            </nav>

            <div className="mt-2.5 border-t border-slate-100 px-1 pt-2 text-[11px] text-slate-400">
              点击空白处或按 Esc 收起
            </div>
          </div>
        )}
      </div>
    </>
  );
}
