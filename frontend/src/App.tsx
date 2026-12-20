import { useEffect, useState } from "react";
import { api } from "./api/client";
import type { Project } from "./api/types";
import { useAppStore } from "./store/useAppStore";
import { FloatingNav } from "./components/FloatingNav";
import { BookRibbon } from "./components/BookRibbon";
import { CommandPalette } from "./components/CommandPalette";
import { BackgroundTaskOrb } from "./components/BackgroundTaskOrb";
import { BibleAssistantWidget } from "./components/BibleAssistantWidget";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ProjectsPage } from "./pages/ProjectsPage";
import { BiblePage } from "./pages/BiblePage";
import { TopologyPage } from "./pages/TopologyPage";
import { OutlinePage } from "./pages/OutlinePage";
import { LogicTreePage } from "./pages/LogicTreePage";
import { WalkPage } from "./pages/WalkPage";
import { StudioPage } from "./pages/StudioPage";
import { SettingsPage } from "./pages/SettingsPage";

export default function App() {
  const { activeTab, setTab, currentProjectId, setProjectId, syncFromUrl, toast, clearToast } = useAppStore();
  const [projects, setProjects] = useState<Project[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const reloadProjects = async () => {
    try {
      const list = await api.listProjects();
      setProjects(list);
      const qingming = list.find((p) => p.title === "青冥录");
      if (!currentProjectId && list.length > 0) {
        setProjectId((qingming ?? list[0]).id);
      } else if (currentProjectId && list.length > 0 && !list.some((p) => p.id === currentProjectId)) {
        setProjectId((qingming ?? list[0]).id);
      }
    } catch {
      // handled on page level
    }
  };

  useEffect(() => {
    void reloadProjects();
  }, []);

  useEffect(() => {
    const onPop = () => syncFromUrl();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [syncFromUrl]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const currentProject = projects.find((p) => p.id === currentProjectId) ?? null;
  const isFullBleed =
    activeTab === "studio" || activeTab === "topology" || activeTab === "logic" || activeTab === "walk";

  return (
    <div className="lb-ambient-shell min-h-screen bg-[var(--lb-bg)] text-[var(--lb-ink)] transition-colors duration-200">
      <FloatingNav projects={projects} />
      <BookRibbon project={currentProject} onOpenPalette={() => setPaletteOpen(true)} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} project={currentProject} />

      <main
        className={
          isFullBleed
            ? "w-full pl-12 md:pl-[68px]"
            : "mx-auto w-full max-w-[1440px] py-5 pr-4 pl-14 sm:py-6 sm:pr-6 sm:pl-20 md:pr-10 md:pl-24"
        }
      >
        <ErrorBoundary key={`${activeTab}-${currentProjectId}`} onResetToShelf={() => setTab("projects")}>
          {activeTab === "projects" && (
            <ProjectsPage projects={projects} onRefresh={reloadProjects} />
          )}
          {activeTab === "bible" && <BiblePage project={currentProject} />}
          {activeTab === "topology" && <TopologyPage project={currentProject} />}
          {activeTab === "outline" && <OutlinePage project={currentProject} />}
          {activeTab === "logic" && <LogicTreePage project={currentProject} />}
          {activeTab === "walk" && <WalkPage project={currentProject} />}
          {activeTab === "studio" && <StudioPage project={currentProject} />}
          {activeTab === "settings" && <SettingsPage project={currentProject} />}
        </ErrorBoundary>
      </main>

      <BackgroundTaskOrb />
      {currentProject && activeTab !== "projects" && activeTab !== "settings" && (
        <BibleAssistantWidget project={currentProject} />
      )}

      {toast && (
        <div
          role="status"
          onClick={clearToast}
          className={`fixed right-6 bottom-24 z-[60] cursor-pointer rounded-xl border px-4 py-2.5 text-sm font-medium text-white shadow-[0_12px_30px_rgba(15,23,42,0.18)] transition-all ${
            toast.kind === "error"
              ? "border-red-700 bg-red-600"
              : toast.kind === "success"
                ? "border-emerald-700 bg-emerald-600"
                : "border-slate-800 bg-slate-900"
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
