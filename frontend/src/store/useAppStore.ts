import { create } from "zustand";

export type TabKey =
  | "projects"
  | "bible"
  | "topology"
  | "outline"
  | "walk"
  | "studio"
  | "settings";

interface ToastState {
  message: string;
  kind: "info" | "error" | "success";
}

interface AppStore {
  activeTab: TabKey;
  currentProjectId: string;
  currentChapterId: string;
  toast: ToastState | null;
  setTab: (tab: TabKey) => void;
  setProjectId: (id: string) => void;
  setChapterId: (id: string) => void;
  notify: (message: string, kind?: ToastState["kind"]) => void;
  clearToast: () => void;
}

function initialTab(): TabKey {
  const valid: TabKey[] = ["projects", "bible", "topology", "outline", "walk", "studio", "settings"];
  const q = new URLSearchParams(window.location.search).get("tab") as TabKey | null;
  return q && valid.includes(q) ? q : "projects";
}

export const useAppStore = create<AppStore>((set) => ({
  activeTab: initialTab(),
  currentProjectId: localStorage.getItem("sf_project_id") ?? "",
  currentChapterId: localStorage.getItem("sf_chapter_id") ?? "",
  toast: null,
  setTab: (activeTab) => set({ activeTab }),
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
