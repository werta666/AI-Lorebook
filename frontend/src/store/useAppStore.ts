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
  toast: ToastState | null;
  variantJob: VariantJobState;
  bibleVersion: number;
  setTab: (tab: TabKey) => void;
  setUiTheme: (theme: UiTheme) => void;
  setProjectId: (id: string) => void;
  setChapterId: (id: string) => void;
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

export const useAppStore = create<AppStore>((set, get) => ({
  activeTab: initialTab(),
  uiTheme: initialTheme(),
  currentProjectId: localStorage.getItem("sf_project_id") ?? "",
  currentChapterId: localStorage.getItem("sf_chapter_id") ?? "",
  toast: null,
  variantJob: INITIAL_VARIANT_JOB,
  bibleVersion: 0,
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
