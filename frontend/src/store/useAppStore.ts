import { create } from "zustand";
import { api } from "../api/client";
import type { DraftVariant } from "../api/types";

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

export interface VariantJobState {
  status: "idle" | "running" | "done" | "error";
  projectId: string;
  chapterId: string;
  chapterTitle: string;
  count: number;
  instruction: string;
  variants: DraftVariant[];
  error: string;
  unread: boolean;
  startedAt: number;
}

const INITIAL_VARIANT_JOB: VariantJobState = {
  status: "idle",
  projectId: "",
  chapterId: "",
  chapterTitle: "",
  count: 2,
  instruction: "",
  variants: [],
  error: "",
  unread: false,
  startedAt: 0,
};

interface AppStore {
  activeTab: TabKey;
  uiTheme: UiTheme;
  currentProjectId: string;
  currentChapterId: string;
  assistantOpen: boolean;
  toast: ToastState | null;
  variantJob: VariantJobState;
  bibleVersion: number;
  setTab: (tab: TabKey) => void;
  setUiTheme: (theme: UiTheme) => void;
  setProjectId: (id: string) => void;
  setChapterId: (id: string) => void;
  setAssistantOpen: (open: boolean) => void;
  toggleAssistant: () => void;
  syncFromUrl: () => void;
  notify: (message: string, kind?: ToastState["kind"]) => void;
  clearToast: () => void;
  bumpBibleVersion: () => void;
  startVariantJob: (params: {
    projectId: string;
    chapterId: string;
    chapterTitle: string;
    count: number;
    instruction: string;
  }) => Promise<void>;
  markVariantRead: () => void;
  clearVariantJob: () => void;
}

const VALID_TABS: TabKey[] = ["projects", "bible", "topology", "outline", "logic", "walk", "studio", "settings"];

function writeUrlState(tab: TabKey, projectId: string, chapterId: string, replace = false) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  params.set("tab", tab);
  if (projectId) params.set("project", projectId);
  else params.delete("project");
  if (chapterId && (tab === "studio" || tab === "walk" || tab === "outline")) {
    params.set("chapter", chapterId);
  } else {
    params.delete("chapter");
  }
  const next = `${window.location.pathname}?${params.toString()}`;
  const current = `${window.location.pathname}${window.location.search}`;
  if (next === current) return;
  if (replace) window.history.replaceState(null, "", next);
  else window.history.pushState(null, "", next);
}

function initialTab(): TabKey {
  const q = new URLSearchParams(window.location.search).get("tab") as TabKey | null;
  return q && VALID_TABS.includes(q) ? q : "projects";
}

function initialProjectId(): string {
  const q = new URLSearchParams(window.location.search).get("project");
  return q || localStorage.getItem("sf_project_id") || "";
}

function initialChapterId(): string {
  const q = new URLSearchParams(window.location.search).get("chapter");
  return q || localStorage.getItem("sf_chapter_id") || "";
}

function initialTheme(): UiTheme {
  const saved = localStorage.getItem("lb_ui_theme") as UiTheme | null;
  const theme: UiTheme = saved === "linen" || saved === "forest" || saved === "dark" ? saved : "dark";
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
  return theme;
}

export const useAppStore = create<AppStore>((set, get) => ({
  activeTab: initialTab(),
  uiTheme: initialTheme(),
  currentProjectId: initialProjectId(),
  currentChapterId: initialChapterId(),
  assistantOpen: false,
  toast: null,
  variantJob: INITIAL_VARIANT_JOB,
  bibleVersion: 0,
  setTab: (activeTab) => {
    const s = get();
    writeUrlState(activeTab, s.currentProjectId, s.currentChapterId, false);
    set({ activeTab });
  },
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
    writeUrlState(get().activeTab, currentProjectId, "", true);
    set({ currentProjectId, currentChapterId: "" });
  },
  setChapterId: (currentChapterId) => {
    localStorage.setItem("sf_chapter_id", currentChapterId);
    writeUrlState(get().activeTab, get().currentProjectId, currentChapterId, true);
    set({ currentChapterId });
  },
  setAssistantOpen: (assistantOpen) => set({ assistantOpen }),
  toggleAssistant: () => set((state) => ({ assistantOpen: !state.assistantOpen })),
  syncFromUrl: () => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tab") as TabKey | null;
    const p = params.get("project");
    const c = params.get("chapter");
    const next: Partial<AppStore> = {};
    if (t && VALID_TABS.includes(t)) next.activeTab = t;
    if (p !== null) next.currentProjectId = p;
    if (c !== null) next.currentChapterId = c;
    if (Object.keys(next).length > 0) set(next);
  },
  notify: (message, kind = "info") => {
    set({ toast: { message, kind } });
    setTimeout(() => {
      set((state) => (state.toast?.message === message ? { toast: null } : state));
    }, 3500);
  },
  clearToast: () => set({ toast: null }),
  bumpBibleVersion: () => set((state) => ({ bibleVersion: state.bibleVersion + 1 })),
  startVariantJob: async ({ projectId, chapterId, chapterTitle, count, instruction }) => {
    set({
      variantJob: {
        status: "running",
        projectId,
        chapterId,
        chapterTitle,
        count,
        instruction,
        variants: [],
        error: "",
        unread: false,
        startedAt: Date.now(),
      },
    });
    try {
      const variants = await api.aiDraftVariants(chapterId, {
        count,
        instruction,
      });
      set((state) => ({
        variantJob: {
          ...state.variantJob,
          status: "done",
          variants,
          unread: true,
        },
      }));
      get().notify(`《${chapterTitle}》已生成 ${variants.length} 版草稿，可在写作台或右下角悬浮球切换`, "success");
    } catch (e) {
      const msg = (e as Error).message || "多版抽卡生成失败";
      set((state) => ({
        variantJob: {
          ...state.variantJob,
          status: "error",
          error: msg,
          unread: true,
        },
      }));
      get().notify(msg, "error");
    }
  },
  markVariantRead: () =>
    set((state) => ({
      variantJob: { ...state.variantJob, unread: false },
    })),
  clearVariantJob: () => set({ variantJob: INITIAL_VARIANT_JOB }),
}));
