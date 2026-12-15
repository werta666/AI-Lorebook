import { create } from "zustand";

export type TabKey =
  | "projects"
  | "bible"
  | "topology"
  | "outline"
  | "logic"
  | "walk"
  | "studio"
  | "settings";

export type UiTheme = "dark" | "linen" | "forest";

interface ToastState {
  message: string;
  kind: "info" | "error" | "success";
}

interface AppStore {
  activeTab: TabKey;
  uiTheme: UiTheme;
  currentProjectId: string;
  currentChapterId: string;
  toast: ToastState | null;
  setTab: (tab: TabKey) => void;
  setUiTheme: (theme: UiTheme) => void;
  setProjectId: (id: string) => void;
  setChapterId: (id: string) => void;
  notify: (message: string, kind?: ToastState["kind"]) => void;
  clearToast: () => void;
}

function initialTab(): TabKey {
  const valid: TabKey[] = ["projects", "bible", "topology", "outline", "logic", "walk", "studio", "settings"];
  const q = new URLSearchParams(window.location.search).get("tab") as TabKey | null;
  return q && valid.includes(q) ? q : "projects";
}

function initialTheme(): UiTheme {
  const saved = localStorage.getItem("lb_ui_theme") as UiTheme | null;
  const theme: UiTheme = saved === "linen" || saved === "forest" || saved === "dark" ? saved : "dark";
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
  return theme;
}

export const useAppStore = create<AppStore>((set) => ({
  activeTab: initialTab(),
  uiTheme: initialTheme(),
  currentProjectId: localStorage.getItem("sf_project_id") ?? "",
  currentChapterId: localStorage.getItem("sf_chapter_id") ?? "",
  toast: null,
  setTab: (activeTab) => set({ activeTab }),
  setUiTheme: (uiTheme) => {
    localStorage.setItem("lb_ui_theme", uiTheme);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.theme = uiTheme;
    }
    set({ uiTheme });
  },
  setProjectId: (currentProjectId) => {
    localStorage.setItem("sf_project_id", currentProjectId);
    localStorage.removeItem("sf_chapter_id");
    set({ currentProjectId, currentChapterId: "" });
  },
  setChapterId: (currentChapterId) => {
    localStorage.setItem("sf_chapter_id", currentChapterId);
    set({ currentChapterId });
  },
  notify: (message, kind = "info") => {
    set({ toast: { message, kind } });
    setTimeout(() => {
      set((state) => (state.toast?.message === message ? { toast: null } : state));
    }, 3500);
  },
  clearToast: () => set({ toast: null }),
}));
