import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpenCheck,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Columns3,
  Eye,
  FastForward,
  Feather,
  GitCompare,
  GitCompareArrows,
  History,
  Lock,
  Maximize2,
  Minimize2,
  Package,
  PanelLeftClose,
  PanelRightClose,
  Plus,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  UserRound,
  Wand2,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { api, postSSE } from "../api/client";
import type {
  AuditFinding,
  Chapter,
  ChapterRevision,
  Character,
  ContextPreview,
  Item,
  PlotHook,
  Project,
  SearchHit,
  StateDiff,
  WalkContextSnapshot,
} from "../api/types";
import { useAppStore } from "../store/useAppStore";
import { AutopilotModal } from "../components/AutopilotModal";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";
import { TextDiffModal } from "../components/TextDiffModal";
import { VariantsModal } from "../components/VariantsModal";
import { scanDeslop } from "../utils/deslop";
import { runHardGuard } from "../utils/hardGuard";
import {
  loadCustomSensitiveWords,
  saveCustomSensitiveWords,
  scanSensitiveWords,
} from "../utils/sensitive";

type LeftTab = "slices" | "assets" | "search";
type RightTab = "plan" | "audit" | "revise" | "settle";
type PaperTheme = "auto" | "daylight" | "paper" | "sage" | "midnight";
type FontSizeKey = "sm" | "md" | "lg";

interface HighlightSegment {
  text: string;
  kind: "plain" | "deslop" | "sensitive";
  label?: string;
}

function buildHighlightSegments(
  text: string,
  deslopPhrases: string[],
  sensitiveWords: { word: string; category: string }[],
): HighlightSegment[] {
  if (!text) return [];
  const targets: { term: string; kind: "deslop" | "sensitive"; label: string }[] = [];
  for (const s of sensitiveWords) {
    if (s.word) targets.push({ term: s.word, kind: "sensitive", label: s.category });
  }
  for (const p of deslopPhrases) {
    if (p) targets.push({ term: p, kind: "deslop", label: "AI套话" });
  }
  if (targets.length === 0) return [{ text, kind: "plain" }];

  // Scan occurrences; prefer longer match, sensitive overrides deslop on tie
  const ranges: { start: number; end: number; kind: "deslop" | "sensitive"; label: string }[] = [];
  for (const t of targets) {
    let idx = 0;
    while ((idx = text.indexOf(t.term, idx)) !== -1) {
      ranges.push({ start: idx, end: idx + t.term.length, kind: t.kind, label: t.label });
      idx += t.term.length;
    }
  }
  if (ranges.length === 0) return [{ text, kind: "plain" }];
  ranges.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (a.kind !== b.kind) return a.kind === "sensitive" ? -1 : 1;
    return b.end - a.end;
  });

  const out: HighlightSegment[] = [];
  let cursor = 0;
  for (const r of ranges) {
    if (r.start < cursor) continue;
    if (r.start > cursor) {
      out.push({ text: text.slice(cursor, r.start), kind: "plain" });
    }
    out.push({ text: text.slice(r.start, r.end), kind: r.kind, label: r.label });
    cursor = r.end;
  }
  if (cursor < text.length) {
    out.push({ text: text.slice(cursor), kind: "plain" });
  }
  return out;
}

const PAPER_THEMES: { key: PaperTheme; label: string; dot: string; cls: string }[] = [
  { key: "auto", label: "随全局主题", dot: "bg-gradient-to-br from-[#181B20] to-[#C9A66B] border-slate-500", cls: "sf-theme-auto" },
  { key: "daylight", label: "暖白", dot: "bg-[#f7f5f0] border-[#cfc7b8]", cls: "sf-theme-daylight" },
  { key: "paper", label: "象牙", dot: "bg-[#f3ecdc] border-[#d2c5aa]", cls: "sf-theme-paper" },
  { key: "sage", label: "竹青", dot: "bg-[#e4ede6] border-[#adc4b4]", cls: "sf-theme-sage" },
  { key: "midnight", label: "墨夜", dot: "bg-[#16181d] border-slate-600", cls: "sf-theme-midnight" },
];

const FONT_SIZE_CLS: Record<FontSizeKey, string> = {
  sm: "text-[15px] leading-[1.85]",
  md: "text-[17px] leading-[1.95]",
  lg: "text-[19px] leading-[2.05]",
};

const STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  planned: { text: "规划中", cls: "lb-chip-neutral" },
  drafted: { text: "草稿", cls: "lb-chip-amber" },
  audited: { text: "已审稿", cls: "lb-chip-blue" },
  committed: { text: "已定稿入库", cls: "lb-chip-green" },
};

const DIMENSION_LABEL: Record<string, string> = {
  rule: "世界铁律",
  character: "人物/信息边界",
  timeline: "时间线因果",
  inventory: "物品与技能",
  hook: "伏笔推进",
  pacing: "场景节奏",
  prose: "文风去AI味",
};

interface DiffSelection {
  charUpdates: Record<number, boolean>;
  newChars: Record<number, boolean>;
  itemUpdates: Record<number, boolean>;
  newItems: Record<number, boolean>;
  skillUpdates: Record<number, boolean>;
  newSkills: Record<number, boolean>;
  timelineEvents: Record<number, boolean>;
  hookUpdates: Record<number, boolean>;
  newHooks: Record<number, boolean>;
  storylineUpdates: Record<number, boolean>;
}

function buildAllSelected(d: StateDiff): DiffSelection {
  const all = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i, true]));
  return {
    charUpdates: all(d.character_updates?.length ?? 0),
    newChars: all(d.new_characters?.length ?? 0),
    itemUpdates: all(d.item_updates?.length ?? 0),
    newItems: all(d.new_items?.length ?? 0),
    skillUpdates: all(d.skill_updates?.length ?? 0),
    newSkills: all(d.new_skills?.length ?? 0),
    timelineEvents: all(d.timeline_events?.length ?? 0),
    hookUpdates: all(d.hook_updates?.length ?? 0),
    newHooks: all(d.new_hooks?.length ?? 0),
    storylineUpdates: all(d.storyline_updates?.length ?? 0),
  };
}

export function StudioPage({ project }: { project: Project | null }) {
  const {
    currentChapterId,
    setChapterId,
    notify,
    variantJob,
    markVariantRead,
    clearVariantJob,
    bibleVersion,
  } = useAppStore();
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [inspectPersona, setInspectPersona] = useState("");
  const [personaCtx, setPersonaCtx] = useState<WalkContextSnapshot | null>(null);
  const [lexiconVer, setLexiconVer] = useState(0);
  const [previewVariantIdx, setPreviewVariantIdx] = useState<number | null>(null);
  const [highlightReview, setHighlightReview] = useState(false);
  const [titleText, setTitleText] = useState("");
  const [outlineText, setOutlineText] = useState("");
  const [draftText, setDraftText] = useState("");
  const [memoText, setMemoText] = useState("");
  const [viewMode, setViewMode] = useState<"draft" | "canon">("draft");

  const [saveState, setSaveState] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [lastSavedAt, setLastSavedAt] = useState("");
  const savedSnapshotRef = useRef({ id: "", title: "", outline: "", draft: "", memo: "" });

  const [allChars, setAllChars] = useState<Character[]>([]);
  const [allItems, setAllItems] = useState<Item[]>([]);
  const [allHooks, setAllHooks] = useState<PlotHook[]>([]);

  const [paperTheme, setPaperTheme] = useState<PaperTheme>(
    () => (localStorage.getItem("sf_paper_theme") as PaperTheme) || "auto",
  );
  const [fontSize, setFontSize] = useState<FontSizeKey>(
    () => (localStorage.getItem("sf_font_size") as FontSizeKey) || "md",
  );
  const [showLeft, setShowLeft] = useState(true);
  const [leftTab, setLeftTab] = useState<LeftTab>("slices");
  const [showRight, setShowRight] = useState(true);
  const [rightTab, setRightTab] = useState<RightTab>("plan");

  const [ctxPreview, setCtxPreview] = useState<ContextPreview | null>(null);
  const [searchQ, setSearchQ] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);

  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [streamingRole, setStreamingRole] = useState<"writer" | "reviser" | "inline" | "continue" | null>(null);
  const [thinkingText, setThinkingText] = useState("");
  const [showThinking, setShowThinking] = useState(false);

  const draftAreaRef = useRef<HTMLTextAreaElement>(null);
  const sheetScrollRef = useRef<HTMLElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const prevDraftRef = useRef<string>("");

  const [selectionInfo, setSelectionInfo] = useState<{ start: number; end: number; text: string } | null>(null);
  const [inlineCustom, setInlineCustom] = useState("");
  const [checkOpen, setCheckOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [writeMenuOpen, setWriteMenuOpen] = useState(false);
  const [customSensitiveWords, setCustomSensitiveWords] = useState<string[]>(() => loadCustomSensitiveWords());
  const [newSensitiveWord, setNewSensitiveWord] = useState("");
  const [variantsOpen, setVariantsOpen] = useState(false);
  const [diffModal, setDiffModal] = useState<{ open: boolean; before: string; after: string; beforeLabel: string; afterLabel: string }>({
    open: false,
    before: "",
    after: "",
    beforeLabel: "修订前",
    afterLabel: "修订后",
  });
  const [lastRevisionPair, setLastRevisionPair] = useState<{ before: string; after: string } | null>(null);

  const [selectedFindings, setSelectedFindings] = useState<string[]>([]);
  const [fixingTarget, setFixingTarget] = useState<string | null>(null);
  const [reviseMode, setReviseMode] = useState<"spot_fix" | "polish" | "rewrite">("spot_fix");
  const [reviseInstruction, setReviseInstruction] = useState("");

  const [editableDiff, setEditableDiff] = useState<StateDiff | null>(null);
  const [diffSel, setDiffSel] = useState<DiffSelection | null>(null);
  const [diffJsonMode, setDiffJsonMode] = useState(false);
  const [rawDiffText, setRawDiffText] = useState("");
  const [rawDiffError, setRawDiffError] = useState("");

  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [revisions, setRevisions] = useState<ChapterRevision[]>([]);
  const [autopilotOpen, setAutopilotOpen] = useState(false);
  const saveFnRef = useRef<(() => void) | null>(null);

  const applyTheme = (t: PaperTheme) => {
    setPaperTheme(t);
    localStorage.setItem("sf_paper_theme", t);
  };

  const applyFontSize = (f: FontSizeKey) => {
    setFontSize(f);
    localStorage.setItem("sf_font_size", f);
  };

  const syncFromChapter = (ch: Chapter) => {
    const nextDraft = ch.draft_content || ch.canon_content || "";
    setChapter(ch);
    setTitleText(ch.title);
    setOutlineText(ch.outline);
    setDraftText(nextDraft);
    setMemoText(ch.memo);
    setViewMode("draft");
    setHighlightReview(false);
    savedSnapshotRef.current = {
      id: ch.id,
      title: ch.title,
      outline: ch.outline,
      draft: nextDraft,
      memo: ch.memo,
    };
    setSaveState("saved");
    setEditableDiff(ch.pending_diff);
    if (ch.pending_diff) {
      setDiffSel(buildAllSelected(ch.pending_diff));
      setRawDiffText(JSON.stringify(ch.pending_diff, null, 2));
      setRawDiffError("");
    } else {
      setDiffSel(null);
      setRawDiffText("");
    }
    setSelectedFindings(ch.audit_report?.findings.map((f) => f.code) ?? []);
  };

  const loadOneChapter = async (id: string) => {
    const ch = await api.getChapter(id);
    syncFromChapter(ch);
    if (ch.audit_report?.findings?.some((f) => f.severity === "blocking")) {
      setRightTab("audit");
      setShowRight(true);
    }
    const preview = await api.previewContext(id, searchQ);
    setCtxPreview(preview);
  };

  const loadAll = async () => {
    if (!project) return;
    try {
      const [list, chs, its, hks] = await Promise.all([
        api.listChapters(project.id),
        api.listCharacters(project.id),
        api.listItems(project.id),
        api.listHooks(project.id),
      ]);
      setChapters(list);
      setAllChars(chs);
      setAllItems(its);
      setAllHooks(hks);
      const targetId =
        currentChapterId && list.some((c) => c.id === currentChapterId)
          ? currentChapterId
          : list[0]?.id ?? "";
      if (targetId) {
        if (targetId !== currentChapterId) setChapterId(targetId);
        await loadOneChapter(targetId);
      } else {
        setChapter(null);
      }
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  useEffect(() => {
    void loadAll();
  }, [project?.id]);

  useEffect(() => {
    if (!project || bibleVersion === 0) return;
    void Promise.all([
      api.listCharacters(project.id),
      api.listItems(project.id),
      api.listHooks(project.id),
    ])
      .then(([chs, its, hks]) => {
        setAllChars(chs);
        setAllItems(its);
        setAllHooks(hks);
        if (chapter?.id) {
          void api.previewContext(chapter.id, searchQ).then(setCtxPreview).catch(() => {});
        }
      })
      .catch(() => {});
  }, [bibleVersion]);

  useEffect(() => {
    const onLexUpdate = () => setLexiconVer((v) => v + 1);
    window.addEventListener("lb:lexicon-updated", onLexUpdate);
    return () => window.removeEventListener("lb:lexicon-updated", onLexUpdate);
  }, []);

  useEffect(() => {
    if (!project || !chapter) {
      setPersonaCtx(null);
      return;
    }
    let targetName = inspectPersona.trim();
    if (!targetName) {
      const boundId = chapter.bound_entities.character_ids[0];
      const boundChar = boundId ? allChars.find((c) => c.id === boundId) : undefined;
      const prot = allChars.find((c) => c.role === "protagonist");
      targetName = boundChar?.name || prot?.name || allChars[0]?.name || "";
      if (targetName && targetName !== inspectPersona) {
        setInspectPersona(targetName);
      }
    }
    let cancelled = false;
    api
      .getWalkContext(project.id, { chapter_id: chapter.id, persona: targetName })
      .then((snap) => {
        if (!cancelled) setPersonaCtx(snap);
      })
      .catch(() => {
        if (!cancelled) setPersonaCtx(null);
      });
    return () => {
      cancelled = true;
    };
  }, [project?.id, chapter?.id, chapter?.updated_at, inspectPersona, allChars]);

  useEffect(() => {
    setPreviewVariantIdx(null);
    setHighlightReview(false);
  }, [chapter?.id]);

  const isDirty = Boolean(
    chapter &&
      savedSnapshotRef.current.id === chapter.id &&
      (titleText !== savedSnapshotRef.current.title ||
        outlineText !== savedSnapshotRef.current.outline ||
        draftText !== savedSnapshotRef.current.draft ||
        memoText !== savedSnapshotRef.current.memo),
  );

  // 2s debounced auto-save so authors never lose work
  useEffect(() => {
    if (!chapter || !isDirty || busy || streamingRole) return;
    setSaveState("dirty");
    const timer = window.setTimeout(() => {
      void persistChapterFields({}, undefined, true);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [chapter?.id, titleText, outlineText, draftText, memoText, isDirty, busy, streamingRole]);

  useEffect(() => {
    if (!isDirty && saveState !== "saving") return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty, saveState]);

  const activeVariants =
    chapter && variantJob.status === "done" && variantJob.chapterId === chapter.id
      ? variantJob.variants
      : [];
  const previewVariant =
    previewVariantIdx !== null ? activeVariants[previewVariantIdx] ?? null : null;

  const activeText =
    previewVariant !== null
      ? previewVariant.content
      : viewMode === "canon"
        ? chapter?.canon_content ?? ""
        : draftText;
  const activeWordCount = useMemo(() => activeText.replace(/\s+/g, "").length, [activeText]);
  const deslopReport = useMemo(() => scanDeslop(activeText), [activeText, lexiconVer]);
  const sensitiveReport = useMemo(
    () => scanSensitiveWords(activeText, customSensitiveWords),
    [activeText, customSensitiveWords, lexiconVer],
  );
  const hardGuardIssues = useMemo(
    () =>
      runHardGuard({
        text: activeText,
        chapterNumber: chapter?.chapter_number ?? 1,
        targetWords: project?.target_words ?? 3000,
        characters: allChars,
        items: allItems,
        hooks: allHooks,
      }),
    [activeText, chapter?.chapter_number, project?.target_words, allChars, allItems, allHooks],
  );
  const highlightSegments = useMemo(
    () =>
      highlightReview
        ? buildHighlightSegments(
            activeText,
            deslopReport.items.map((i) => i.phrase),
            sensitiveReport.hits.map((h) => ({ word: h.word, category: h.category })),
          )
        : [],
    [highlightReview, activeText, deslopReport.items, sensitiveReport.hits],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveFnRef.current?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Auto-grow draft textarea cleanly so text never overflows paper sheet or triggers double scrollbars
  useEffect(() => {
    const syncDraftHeight = () => {
      const el = draftAreaRef.current;
      if (!el || viewMode !== "draft") return;
      const scroller = sheetScrollRef.current;
      const prevScroll = scroller?.scrollTop ?? 0;
      el.style.height = "auto";
      el.style.height = `${Math.max(520, el.scrollHeight + 12)}px`;
      if (scroller && scroller.scrollTop !== prevScroll) {
        scroller.scrollTop = prevScroll;
      }
    };
    syncDraftHeight();
    window.addEventListener("resize", syncDraftHeight);
    return () => window.removeEventListener("resize", syncDraftHeight);
  }, [draftText, fontSize, viewMode, showLeft, showRight, chapter?.id, previewVariantIdx]);

  const targetWords = project?.target_words || 3000;
  const progressPct = Math.min(100, Math.round((activeWordCount / targetWords) * 100));
  const memoDirty = chapter !== null && memoText !== chapter.memo;
  const isFocusMode = !showLeft && !showRight;
  const nextChapter = useMemo(() => {
    if (!chapter) return null;
    const sorted = [...chapters].sort((a, b) => a.chapter_number - b.chapter_number);
    const idx = sorted.findIndex((c) => c.id === chapter.id);
    return idx >= 0 && idx < sorted.length - 1 ? sorted[idx + 1] : null;
  }, [chapters, chapter?.id]);
  const totalCheckHits = deslopReport.totalHits + sensitiveReport.totalHits;

  if (!project) {
    return (
      <div className="p-6">
        <EmptyState
          title="尚未选定执笔作品"
          desc="点击左侧悬浮按钮打开菜单进入「作品书架」，立项或选定一部小说后开启沉浸写作。"
        />
      </div>
    );
  }

  if (chapters.length === 0 || !chapter) {
    return (
      <div className="p-6">
        <EmptyState
          title="书卷尚空，等待落笔"
          desc="前往「卷纲章纲」规划目录，或直接新建第一章开始撰写。"
          action={
            <button
              type="button"
              onClick={async () => {
                const created = await api.createChapter(project.id, { title: "第一章" });
                setChapterId(created.id);
                await loadAll();
              }}
              className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-700"
            >
              新建第一章并开写
            </button>
          }
        />
      </div>
    );
  }

  const refreshContext = async () => {
    const p = await api.previewContext(chapter.id, searchQ);
    setCtxPreview(p);
  };

  const runSearch = async () => {
    if (!searchQ.trim()) {
      setSearchHits([]);
      return;
    }
    try {
      const hits = await api.searchChapters(project.id, searchQ);
      setSearchHits(hits);
      await refreshContext();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const persistChapterFields = async (patch: Partial<Chapter>, toastMsg?: string, silent = false) => {
    if (!chapter) return;
    setSaveState("saving");
    try {
      const nextTitle = patch.title ?? titleText;
      const nextOutline = patch.outline ?? outlineText;
      const nextDraft = patch.draft_content ?? draftText;
      const nextMemo = patch.memo ?? memoText;
      const updated = await api.updateChapter(chapter.id, {
        ...chapter,
        title: nextTitle,
        outline: nextOutline,
        draft_content: nextDraft,
        memo: nextMemo,
        ...patch,
      });
      setChapter(updated);
      setChapters((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      savedSnapshotRef.current = {
        id: updated.id,
        title: updated.title,
        outline: updated.outline,
        draft: updated.draft_content || updated.canon_content || "",
        memo: updated.memo,
      };
      const now = new Date();
      setLastSavedAt(
        `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`,
      );
      setSaveState("saved");
      if (toastMsg) notify(toastMsg, "success");
      return updated;
    } catch (e) {
      setSaveState("error");
      if (!silent) throw e;
      return undefined;
    }
  };

  const toggleQuickBind = async (key: "character_ids" | "item_ids" | "hook_ids", id: string) => {
    const list = chapter.bound_entities[key];
    const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    const nextBound = { ...chapter.bound_entities, [key]: next };
    try {
      await persistChapterFields({ bound_entities: nextBound });
      await refreshContext();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const saveMemo = async () => {
    try {
      await persistChapterFields({ memo: memoText }, "章节执行单已保存");
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const runPlan = async () => {
    setBusy(true);
    try {
      if (titleText !== chapter.title || outlineText !== chapter.outline) {
        await persistChapterFields({});
      }
      const updated = await api.aiPlan(chapter.id, instruction, searchQ);
      setChapter(updated);
      setMemoText(updated.memo);
      notify("章节执行单已生成", "success");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const stopStreaming = () => {
    abortRef.current?.abort();
  };

  const runWriteSSE = async () => {
    if (memoDirty) await persistChapterFields({ memo: memoText });
    const backup = draftText;
    prevDraftRef.current = backup;
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setViewMode("draft");
    setBusy(true);
    setStreamingRole("writer");
    setThinkingText("");
    setShowThinking(false);
    let acc = "";
    let startedDelta = false;
    await postSSE(
      `/api/chapters/${chapter.id}/ai/write`,
      { instruction, search_query: searchQ },
      {
        onThinking: (t) => setThinkingText((prev) => prev + t),
        onDelta: (t) => {
          if (!startedDelta) {
            startedDelta = true;
          }
          acc += t;
          setDraftText(acc);
        },
        onDone: (ch) => {
          syncFromChapter(ch);
          setBusy(false);
          setStreamingRole(null);
          setThinkingText("");
          abortRef.current = null;
          notify("本章初稿生成完成，建议进入「审稿」核对一致性", "success");
        },
        onError: (msg) => {
          if (!startedDelta) {
            setDraftText(prevDraftRef.current);
          }
          setBusy(false);
          setStreamingRole(null);
          abortRef.current = null;
          notify(msg, msg === "已停止生成" ? "info" : "error");
        },
      },
      ctrl.signal,
    );
  };

  const runAudit = async () => {
    setBusy(true);
    try {
      await persistChapterFields({});
      const updated = await api.aiAudit(chapter.id, searchQ);
      syncFromChapter(updated);
      setRightTab("audit");
      setShowRight(true);
      notify("7 维证据审稿完成", "success");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const jumpToFinding = (f: AuditFinding) => {
    setViewMode("draft");
    const text = draftText;
    let startIdx = -1;
    let endIdx = -1;
    const quote = f.quote.trim();
    if (quote) {
      const idx = text.indexOf(quote);
      if (idx >= 0) {
        startIdx = idx;
        endIdx = idx + quote.length;
      } else {
        const firstLine = quote.split(/\r?\n/)[0]?.trim() ?? "";
        if (firstLine) {
          const fi = text.indexOf(firstLine);
          if (fi >= 0) {
            startIdx = fi;
            endIdx = fi + firstLine.length;
          }
        }
      }
    }
    if (startIdx < 0 && f.line_start > 0) {
      const lines = text.split("\n");
      const sLine = Math.min(lines.length - 1, Math.max(0, f.line_start - 1));
      const eLine = Math.min(lines.length - 1, Math.max(sLine, (f.line_end || f.line_start) - 1));
      startIdx = lines.slice(0, sLine).reduce((sum, l) => sum + l.length + 1, 0);
      endIdx = lines.slice(0, eLine + 1).reduce((sum, l) => sum + l.length + 1, 0) - 1;
      if (endIdx < startIdx) endIdx = startIdx;
    }
    if (startIdx < 0) {
      notify("未在当前正文中定位到对应片段", "info");
      return;
    }
    window.setTimeout(() => {
      const el = draftAreaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(startIdx, endIdx);
      const selected = text.slice(startIdx, endIdx);
      if (selected.trim()) {
        setSelectionInfo({ start: startIdx, end: endIdx, text: selected });
      }
      const scroller = sheetScrollRef.current;
      if (scroller) {
        const linesBefore = text.slice(0, startIdx).split("\n").length - 1;
        const totalLines = Math.max(1, text.split("\n").length);
        const relTop = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
        const approxY = relTop + (linesBefore / totalLines) * el.scrollHeight;
        scroller.scrollTo({ top: Math.max(0, approxY - 160), behavior: "smooth" });
      }
    }, 30);
  };

  const runSurgicalFix = async (codes: string[], instruction = "", targetKey = "batch") => {
    if (!chapter || codes.length === 0) return;
    const backup = draftText;
    prevDraftRef.current = backup;
    setViewMode("draft");
    setBusy(true);
    setFixingTarget(targetKey);
    try {
      await persistChapterFields({});
      const updated = await api.aiSurgicalFix(chapter.id, { finding_codes: codes, instruction });
      syncFromChapter(updated);
      setLastRevisionPair({ before: backup, after: updated.draft_content });
      setSelectedFindings((prev) => prev.filter((c) => !codes.includes(c)));
      notify(`已完成局部外科修复（共 ${codes.length} 处），未出错段落原样保留`, "success");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
      setFixingTarget(null);
    }
  };

  const runReviseSSE = async () => {
    if (reviseMode === "spot_fix" && selectedFindings.length > 0) {
      await runSurgicalFix(selectedFindings, reviseInstruction, "batch");
      return;
    }
    await persistChapterFields({});
    const backup = draftText;
    prevDraftRef.current = backup;
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setViewMode("draft");
    setBusy(true);
    setStreamingRole("reviser");
    setThinkingText("");
    setShowThinking(false);
    let acc = "";
    let startedDelta = false;
    await postSSE(
      `/api/chapters/${chapter.id}/ai/revise`,
      {
        mode: reviseMode,
        finding_codes: selectedFindings,
        instruction: reviseInstruction,
        search_query: searchQ,
      },
      {
        onThinking: (t) => setThinkingText((prev) => prev + t),
        onDelta: (t) => {
          if (!startedDelta) {
            startedDelta = true;
          }
          acc += t;
          setDraftText(acc);
        },
        onDone: (ch) => {
          syncFromChapter(ch);
          setLastRevisionPair({ before: backup, after: ch.draft_content });
          setBusy(false);
          setStreamingRole(null);
          setThinkingText("");
          abortRef.current = null;
          notify("修订完成，可点击「对比 Diff」查看改写前后差异", "success");
        },
        onError: (msg) => {
          if (!startedDelta) {
            setDraftText(prevDraftRef.current);
          }
          setBusy(false);
          setStreamingRole(null);
          abortRef.current = null;
          notify(msg, msg === "已停止生成" ? "info" : "error");
        },
      },
      ctrl.signal,
    );
  };

  const runInlineRevise = async (
    action: "deslop" | "expand" | "tighten" | "sensory" | "dialogue" | "desensitize",
  ) => {
    if (!selectionInfo || selectionInfo.text.trim().length < 6) return;
    const { start, end, text } = selectionInfo;
    const backup = draftText;
    prevDraftRef.current = backup;
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setBusy(true);
    setStreamingRole("inline");
    setThinkingText("");
    let acc = "";
    await postSSE<{ text: string }>(
      `/api/chapters/${chapter.id}/ai/inline`,
      { selected_text: text, action, instruction: inlineCustom.trim() },
      {
        onThinking: (t) => setThinkingText((prev) => prev + t),
        onDelta: (t) => {
          acc += t;
          setDraftText(backup.slice(0, start) + acc + backup.slice(end));
        },
        onDone: (res) => {
          const finalSpan = res?.text || acc;
          const nextDraft = backup.slice(0, start) + finalSpan + backup.slice(end);
          setDraftText(nextDraft);
          setLastRevisionPair({ before: backup, after: nextDraft });
          setSelectionInfo(null);
          setInlineCustom("");
          setBusy(false);
          setStreamingRole(null);
          setThinkingText("");
          abortRef.current = null;
          notify("选段精修完成，可点击「对比 Diff」逐段审阅或保存", "success");
        },
        onError: (msg) => {
          setDraftText(backup);
          setBusy(false);
          setStreamingRole(null);
          abortRef.current = null;
          notify(msg, msg === "已停止生成" ? "info" : "error");
        },
      },
      ctrl.signal,
    );
  };

  const runContinueSSE = async (targetWords = 350) => {
    if (!chapter || busy || viewMode !== "draft") return;
    const el = draftAreaRef.current;
    const cursor = el ? el.selectionStart : draftText.length;
    const prefix = draftText.slice(0, cursor);
    const suffix = draftText.slice(cursor);
    if (!prefix.trim() && !outlineText.trim() && !memoText.trim()) {
      notify("请先写几句开头或补充章纲，再使用局部续写", "info");
      return;
    }

    const backup = draftText;
    prevDraftRef.current = backup;
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setHighlightReview(false);
    setBusy(true);
    setStreamingRole("continue");
    setThinkingText("");
    let acc = "";
    let startedDelta = false;
    await postSSE<{ text: string }>(
      `/api/chapters/${chapter.id}/ai/continue`,
      {
        prefix_text: prefix,
        suffix_text: suffix,
        instruction: instruction.trim(),
        target_words: targetWords,
      },
      {
        onThinking: (t) => setThinkingText((prev) => prev + t),
        onDelta: (t) => {
          startedDelta = true;
          acc += t;
          setDraftText(prefix + acc + suffix);
        },
        onDone: (res) => {
          const finalChunk = res?.text || acc;
          const nextDraft = prefix + finalChunk + suffix;
          setDraftText(nextDraft);
          setLastRevisionPair({ before: backup, after: nextDraft });
          setBusy(false);
          setStreamingRole(null);
          setThinkingText("");
          abortRef.current = null;
          requestAnimationFrame(() => {
            if (draftAreaRef.current) {
              const pos = prefix.length + finalChunk.length;
              draftAreaRef.current.focus();
              draftAreaRef.current.setSelectionRange(pos, pos);
            }
          });
          notify("光标局部续写完成", "success");
        },
        onError: (msg) => {
          if (!startedDelta) setDraftText(backup);
          setBusy(false);
          setStreamingRole(null);
          abortRef.current = null;
          notify(msg, msg === "已停止生成" ? "info" : "error");
        },
      },
      ctrl.signal,
    );
  };

  const runSettle = async () => {
    setBusy(true);
    try {
      await persistChapterFields({});
      const updated = await api.aiSettle(chapter.id);
      syncFromChapter(updated);
      setRightTab("settle");
      setShowRight(true);
      notify("增量变更 Diff 已抽取，请勾选确认后提交正史", "success");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const buildFilteredDiff = (): StateDiff | null => {
    if (!editableDiff) return null;
    if (diffJsonMode) {
      if (rawDiffError) {
        notify("JSON 格式有误，请修正后再提交", "error");
        return null;
      }
      return JSON.parse(rawDiffText) as StateDiff;
    }
    if (!diffSel) return editableDiff;
    const pick = <T,>(arr: T[] | undefined, map: Record<number, boolean>): T[] =>
      (arr ?? []).filter((_, idx) => map[idx] !== false);
    return {
      chapter_summary: editableDiff.chapter_summary,
      character_updates: pick(editableDiff.character_updates, diffSel.charUpdates),
      new_characters: pick(editableDiff.new_characters, diffSel.newChars),
      item_updates: pick(editableDiff.item_updates, diffSel.itemUpdates),
      new_items: pick(editableDiff.new_items, diffSel.newItems),
      skill_updates: pick(editableDiff.skill_updates, diffSel.skillUpdates),
      new_skills: pick(editableDiff.new_skills, diffSel.newSkills),
      timeline_events: pick(editableDiff.timeline_events, diffSel.timelineEvents),
      hook_updates: pick(editableDiff.hook_updates, diffSel.hookUpdates),
      new_hooks: pick(editableDiff.new_hooks, diffSel.newHooks),
      storyline_updates: pick(editableDiff.storyline_updates, diffSel.storylineUpdates),
    };
  };

  const runCommit = async () => {
    const finalDiff = buildFilteredDiff();
    if (!finalDiff) return;
    setBusy(true);
    try {
      await persistChapterFields({});
      const res = await api.commitChapter(chapter.id, finalDiff);
      syncFromChapter(res.chapter);
      notify(
        res.warnings?.length
          ? `正史已提交（提示：${res.warnings.join("; ")}）`
          : "正史、设定台账、章节快照与全文索引已原子提交",
        "success",
      );
      await loadAll();
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const openRevisions = async () => {
    const list = await api.listRevisions(chapter.id);
    setRevisions(list);
    setRevisionsOpen(true);
  };

  saveFnRef.current = () => {
    void persistChapterFields({}, "草稿已保存 (Ctrl+S)");
  };

  const themeObj = PAPER_THEMES.find((t) => t.key === paperTheme) ?? PAPER_THEMES[0];
  const statusInfo = STATUS_LABEL[chapter.status] ?? STATUS_LABEL.planned;
  const isDarkPaper = paperTheme === "midnight";

  return (
    <div className="flex h-[calc(100vh-3rem)] flex-col overflow-hidden">
      {/* Studio Sub-Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--lb-border)] bg-[var(--lb-surface)] px-5 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusInfo.cls}`}>
            {statusInfo.text}
          </span>

          <div className="hidden items-center gap-2 sm:flex">
            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--lb-elevated)]">
              <div
                className="h-full rounded-full bg-[var(--lb-ai)] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="sf-tabular text-xs text-[var(--lb-ink-muted)]">
              {activeWordCount} / {targetWords} 字
            </span>
          </div>

          <span
            className={`hidden items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium xl:inline-flex ${
              saveState === "error"
                ? "lb-chip-rose"
                : saveState === "dirty" || saveState === "saving"
                  ? "lb-chip-amber"
                  : "text-[var(--lb-ink-soft)]"
            }`}
            title="停笔 2 秒自动保存，也可用 Ctrl+S 立即保存"
          >
            {saveState === "saving"
              ? "保存中..."
              : saveState === "dirty"
                ? "未保存"
                : saveState === "error"
                  ? "保存失败"
                  : lastSavedAt
                    ? `已自动保存 ${lastSavedAt}`
                    : "已同步"}
          </span>

          {chapter.canon_content && (
            <div className="flex rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("draft")}
                className={`rounded-lg px-2.5 py-0.5 font-medium transition-colors ${
                  viewMode === "draft"
                    ? "bg-[var(--lb-surface)] text-[var(--lb-ink)] shadow-xs"
                    : "text-[var(--lb-ink-muted)]"
                }`}
              >
                草稿
              </button>
              <button
                type="button"
                onClick={() => setViewMode("canon")}
                className={`rounded-lg px-2.5 py-0.5 font-medium transition-colors ${
                  viewMode === "canon"
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "text-[var(--lb-ink-muted)]"
                }`}
              >
                正史
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden items-center gap-1.5 rounded-full border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1 md:flex">
            {PAPER_THEMES.map((t) => (
              <button
                key={t.key}
                type="button"
                title={`纸张主题：${t.label}`}
                onClick={() => applyTheme(t.key)}
                className={`h-3 w-3 rounded-full border transition-all ${t.dot} ${
                  paperTheme === t.key
                    ? "opacity-100 shadow-[0_0_0_1.5px_var(--lb-elevated),0_0_0_2.5px_var(--lb-ai)]"
                    : "opacity-65 hover:opacity-100"
                }`}
              />
            ))}
            <span className="mx-1 h-3.5 w-px bg-[var(--lb-border)]" />
            {(["sm", "md", "lg"] as FontSizeKey[]).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => applyFontSize(sz)}
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                  fontSize === sz
                    ? "bg-[var(--lb-surface)] text-[var(--lb-ink)] shadow-xs"
                    : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                }`}
              >
                {sz === "sm" ? "小" : sz === "md" ? "中" : "大"}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              if (isFocusMode) {
                setShowLeft(true);
                setShowRight(true);
              } else {
                setShowLeft(false);
                setShowRight(false);
              }
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              isFocusMode
                ? "border-[var(--lb-ai)] bg-[var(--lb-ai)] text-white"
                : "border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
            }`}
          >
            {isFocusMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span>{isFocusMode ? "退出专注" : "专注"}</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setToolsMenuOpen((v) => !v);
                setWriteMenuOpen(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--lb-ink)] transition hover:border-[var(--lb-ai-border)]"
              title="多版抽卡 / 后台批量连写"
            >
              <Columns3 className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
              <span>多版 / 连写</span>
              <ChevronDown className="h-3 w-3 opacity-60" />
            </button>
            {toolsMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setToolsMenuOpen(false)} />
                <div className="absolute right-0 top-full z-40 mt-1.5 w-52 overflow-hidden rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-1 shadow-lg">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setToolsMenuOpen(false);
                      setVariantsOpen(true);
                    }}
                    className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-[var(--lb-elevated)] disabled:opacity-45"
                  >
                    <Columns3 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--lb-ai)]" />
                    <div>
                      <div className="font-semibold text-[var(--lb-ink)]">多版抽卡</div>
                      <div className="text-[10px] text-[var(--lb-ink-muted)]">同章并发 2–3 版对比挑选</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      setAutopilotOpen(true);
                    }}
                    className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-[var(--lb-elevated)]"
                  >
                    <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--lb-ai)]" />
                    <div>
                      <div className="font-semibold text-[var(--lb-ink)]">批量连写</div>
                      <div className="text-[10px] text-[var(--lb-ink-muted)]">后台长线自动连写与滚卷</div>
                    </div>
                  </button>
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => void persistChapterFields({}, "草稿已保存")}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]"
          >
            <Save className="h-3.5 w-3.5" /> 保存
          </button>

          {streamingRole ? (
            <button
              type="button"
              onClick={stopStreaming}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-rose-700"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>停止生成</span>
            </button>
          ) : (
            <div className="relative inline-flex items-stretch">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setWriteMenuOpen(false);
                  void runWriteSSE();
                }}
                className="inline-flex items-center gap-1.5 rounded-l-lg bg-[var(--lb-ai)] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[var(--lb-ai-hover)] disabled:opacity-50"
              >
                <Feather className="h-3.5 w-3.5" />
                <span>流式写作</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setWriteMenuOpen((v) => !v);
                  setToolsMenuOpen(false);
                }}
                title="展开写作方式（流式写作 / 光标续写）"
                className="inline-flex items-center rounded-r-lg border-l border-white/25 bg-[var(--lb-ai)] px-2 py-1.5 text-white shadow-xs transition-colors hover:bg-[var(--lb-ai-hover)] disabled:opacity-50"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
              {writeMenuOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setWriteMenuOpen(false)} />
                  <div className="absolute right-0 top-full z-40 mt-1.5 w-52 overflow-hidden rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-1 shadow-lg">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setWriteMenuOpen(false);
                        void runWriteSSE();
                      }}
                      className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-[var(--lb-elevated)] disabled:opacity-45"
                    >
                      <Feather className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--lb-ai)]" />
                      <div>
                        <div className="font-semibold text-[var(--lb-ink)]">流式写作</div>
                        <div className="text-[10px] text-[var(--lb-ink-muted)]">按章纲流式生成整章</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      disabled={busy || viewMode !== "draft"}
                      onClick={() => {
                        setWriteMenuOpen(false);
                        void runContinueSSE(350);
                      }}
                      className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-[var(--lb-elevated)] disabled:opacity-45"
                    >
                      <FastForward className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--lb-ai)]" />
                      <div>
                        <div className="font-semibold text-[var(--lb-ink)]">光标续写</div>
                        <div className="text-[10px] text-[var(--lb-ink-muted)]">Alt+Enter · 光标处接续 350 字</div>
                      </div>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Hairline 3-Pane Split */}
      <div className="flex min-h-0 flex-1">
        {/* Left Context Drawer: Clean 3-Tab Editorial Rail (Zero Nested Card Clutter) */}
        {showLeft && (
          <aside className="flex w-72 shrink-0 flex-col overflow-hidden border-r border-[var(--lb-border)] bg-[var(--lb-surface)] xl:w-80">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--lb-border)] px-3 py-2">
              <div className="grid flex-1 grid-cols-3 rounded-xl bg-[var(--lb-elevated)] p-0.5 text-xs font-semibold">
                {[
                  { key: "slices" as LeftTab, label: "切片" },
                  { key: "assets" as LeftTab, label: "资产" },
                  { key: "search" as LeftTab, label: "检索" },
                ].map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setLeftTab(t.key)}
                    className={`rounded-lg py-1.5 transition ${
                      leftTab === t.key
                        ? "bg-[var(--lb-surface)] text-[var(--lb-ai-ink)] shadow-xs"
                        : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowLeft(false)}
                title="收起左侧栏"
                className="rounded-lg p-1.5 text-[var(--lb-ink-soft)] transition hover:bg-[var(--lb-elevated)] hover:text-[var(--lb-ink)]"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[var(--lb-border)]">
              {leftTab === "slices" && (
                <>
                  <div className="px-4 py-3">
                    <p className="text-xs font-semibold text-[var(--lb-ink)]">本章出场切片</p>
                    <p className="mt-0.5 text-[11px] text-[var(--lb-ink-soft)]">
                      勾选实体即精准注入写作、续写与审稿上下文
                    </p>
                  </div>

                  {allChars.length > 0 && (
                    <div className="px-4 py-3 space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[var(--lb-ink-muted)]">人物</span>
                        <span className="sf-tabular text-[var(--lb-ink-soft)]">
                          {chapter.bound_entities.character_ids.length}/{allChars.length}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {allChars.map((c) => {
                          const on = chapter.bound_entities.character_ids.includes(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => void toggleQuickBind("character_ids", c.id)}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                                on
                                  ? "bg-[var(--lb-ai)] text-white"
                                  : "border border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                              }`}
                            >
                              {c.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {allItems.length > 0 && (
                    <div className="px-4 py-3 space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[var(--lb-ink-muted)]">关键物品</span>
                        <span className="sf-tabular text-[var(--lb-ink-soft)]">
                          {chapter.bound_entities.item_ids.length}/{allItems.length}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {allItems.map((it) => {
                          const on = chapter.bound_entities.item_ids.includes(it.id);
                          return (
                            <button
                              key={it.id}
                              type="button"
                              onClick={() => void toggleQuickBind("item_ids", it.id)}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                                on
                                  ? "lb-chip-amber font-semibold"
                                  : "border border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                              }`}
                            >
                              {it.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {allHooks.length > 0 && (
                    <div className="px-4 py-3 space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[var(--lb-ink-muted)]">关联伏笔</span>
                        <span className="sf-tabular text-[var(--lb-ink-soft)]">
                          {chapter.bound_entities.hook_ids.length}/{allHooks.length}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {allHooks.map((h) => {
                          const on = chapter.bound_entities.hook_ids.includes(h.id);
                          return (
                            <button
                              key={h.id}
                              type="button"
                              onClick={() => void toggleQuickBind("hook_ids", h.id)}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                                on
                                  ? "lb-chip-green font-semibold"
                                  : "border border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                              }`}
                            >
                              {h.title}
                              {h.status === "resolved" ? " · 已收" : ""}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}

              {leftTab === "assets" && (
                <>
                  <div className="px-4 py-3 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--lb-ink)]">
                        <UserRound className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
                        人物资产切换
                      </span>
                      <span className="sf-tabular text-[11px] text-[var(--lb-ink-soft)]">
                        第 {chapter.chapter_number} 章真值
                      </span>
                    </div>
                    {allChars.length === 0 ? (
                      <p className="text-[11px] text-[var(--lb-ink-soft)]">暂无人物设定</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {allChars.slice(0, 8).map((c) => {
                          const on = (inspectPersona || personaCtx?.persona?.name) === c.name;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => setInspectPersona(c.name)}
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                                on
                                  ? "bg-[var(--lb-ai)] text-white"
                                  : "lb-chip-neutral hover:opacity-90"
                              }`}
                            >
                              {c.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {personaCtx?.persona && (
                      <p className="text-[11px] text-[var(--lb-ink-muted)]">
                        {personaCtx.persona.power_level || "未知境界"} · {personaCtx.persona.location || "未知位置"}
                      </p>
                    )}
                  </div>

                  {personaCtx && (
                    <>
                      <div className="px-4 py-3 space-y-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--lb-ink-muted)]">
                          <Package className="h-3.5 w-3.5 text-amber-500" /> 持有道具与功法
                        </span>
                        {personaCtx.items.length === 0 && personaCtx.skills.length === 0 ? (
                          <p className="text-[11px] text-[var(--lb-ink-soft)]">暂无归属道具或功法</p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {personaCtx.items.map((it) => {
                              const usable = it.usable && it.remaining > 0;
                              const dur = it.durability === "consumable" ? "一次性" : "持久";
                              return (
                                <span
                                  key={it.id}
                                  title={`${it.status_label} · ${it.reason || it.description}`}
                                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                    usable
                                      ? "lb-chip-amber"
                                      : "lb-chip-neutral opacity-60 line-through"
                                  }`}
                                >
                                  {!usable && <Lock className="h-2.5 w-2.5" />}
                                  {it.name}({dur}
                                  {usable && it.remaining > 1 ? `×${it.remaining}` : !usable ? "·已耗" : ""})
                                </span>
                              );
                            })}
                            {personaCtx.skills.map((sk) => (
                              <span
                                key={sk.id}
                                className="lb-chip-blue rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                              >
                                {sk.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {(personaCtx.storylines?.length ?? 0) > 0 && (
                        <div className="px-4 py-3 space-y-2">
                          <span className="text-[11px] font-semibold text-[var(--lb-ink-muted)]">
                            故事线节点进度（点击切换）
                          </span>
                          <div className="space-y-2.5">
                            {(personaCtx.storylines ?? []).map((sl) => (
                              <div key={sl.id} className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-xs font-semibold text-[var(--lb-ink)]">
                                    {sl.title}
                                  </span>
                                  <span
                                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                      sl.progress >= 100 ? "lb-chip-green" : "lb-chip-blue"
                                    }`}
                                  >
                                    {sl.progress}%
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1">
                                  {(sl.beats ?? []).map((b, idx) => (
                                    <button
                                      key={`${sl.id}-studio-b-${idx}`}
                                      type="button"
                                      onClick={async () => {
                                        const nextBeats = (sl.beats ?? []).map((item, i) =>
                                          i === idx ? { ...item, done: !item.done } : item,
                                        );
                                        try {
                                          const updated = await api.updateStoryline(sl.id, { beats: nextBeats });
                                          setPersonaCtx((prev) =>
                                            prev
                                              ? {
                                                  ...prev,
                                                  storylines: (prev.storylines ?? []).map((s) =>
                                                    s.id === updated.id ? updated : s,
                                                  ),
                                                }
                                              : prev,
                                          );
                                        } catch (e) {
                                          notify((e as Error).message, "error");
                                        }
                                      }}
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
                                        b.done
                                          ? "lb-chip-green line-through opacity-75"
                                          : "lb-chip-neutral hover:opacity-80"
                                      }`}
                                    >
                                      {b.done ? "✓ " : "○ "}
                                      {b.title}
                                    </button>
                                  ))}
                                </div>
                                {sl.current_state && (
                                  <p className="text-[10px] leading-relaxed text-[var(--lb-ink-muted)]">
                                    现状：{sl.current_state}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {personaCtx.quests.length > 0 && (
                        <div className="px-4 py-3 space-y-2">
                          <span className="text-[11px] font-semibold text-[var(--lb-ink-muted)]">
                            截至本章伏笔状态
                          </span>
                          <div className="divide-y divide-[var(--lb-border)]">
                            {personaCtx.quests.map((q) => {
                              const done = q.status === "completed";
                              return (
                                <div
                                  key={q.id}
                                  className={`flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0 ${
                                    done ? "opacity-60" : ""
                                  }`}
                                >
                                  <span
                                    className={`truncate text-xs text-[var(--lb-ink)] ${
                                      done ? "line-through" : ""
                                    }`}
                                  >
                                    {q.title}
                                  </span>
                                  <span
                                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      done
                                        ? "lb-chip-green"
                                        : q.status === "overdue"
                                          ? "lb-chip-amber"
                                          : "lb-chip-blue"
                                    }`}
                                  >
                                    {q.status_label}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}

              {leftTab === "search" && (
                <>
                  <div className="px-4 py-3 space-y-2.5">
                    <p className="text-xs font-semibold text-[var(--lb-ink)]">前文正史混合检索</p>
                    <div className="flex gap-1.5">
                      <input
                        value={searchQ}
                        onChange={(e) => setSearchQ(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && void runSearch()}
                        placeholder="搜人名/物品自动注入..."
                        className="flex-1 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void runSearch()}
                        className="rounded-xl bg-[var(--lb-ai)] px-2.5 py-1.5 text-xs text-white hover:bg-[var(--lb-ai-hover)]"
                      >
                        <Search className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {searchHits.length > 0 && (
                      <div className="divide-y divide-[var(--lb-border)]">
                        {searchHits.map((h) => (
                          <div key={h.chapter_id} className="py-2 first:pt-0 last:pb-0 text-xs">
                            <div className="flex items-center justify-between gap-1.5">
                              <p className="font-medium text-[var(--lb-ink)]">{h.title}</p>
                              {h.match_mode && (
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                    h.match_mode === "exact"
                                      ? "lb-chip-blue"
                                      : h.match_mode === "entity_alias"
                                        ? "lb-chip-amber"
                                        : "lb-chip-teal"
                                  }`}
                                >
                                  {h.match_mode === "exact"
                                    ? "精确"
                                    : h.match_mode === "entity_alias"
                                      ? "设定联想"
                                      : "语义召回"}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 leading-relaxed text-[var(--lb-ink-muted)]">{h.snippet}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="px-4 py-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--lb-ink)]">
                        <Eye className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
                        精准上下文 ({ctxPreview?.char_count ?? 0} 字
                        {ctxPreview?.estimated_tokens ? ` · ~${ctxPreview.estimated_tokens}t` : ""})
                      </span>
                      <button
                        type="button"
                        onClick={() => void refreshContext()}
                        className="text-[11px] font-medium text-[var(--lb-ai-ink)] hover:underline"
                      >
                        刷新
                      </button>
                    </div>
                    {ctxPreview?.auto_triggered && ctxPreview.auto_triggered.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {ctxPreview.auto_triggered.slice(0, 6).map((hit) => (
                          <span
                            key={`${hit.type}-${hit.id}`}
                            title={`由关键词「${hit.matched_by}」自动精准注入`}
                            className="lb-chip-blue rounded-full px-2 py-0.5 text-[10px] font-medium"
                          >
                            自动:{hit.label}
                          </span>
                        ))}
                      </div>
                    )}
                    <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-2.5 text-[11px] leading-relaxed text-[var(--lb-ink-muted)]">
                      {ctxPreview?.user_context || "加载中..."}
                    </pre>
                  </div>
                </>
              )}
            </div>
          </aside>
        )}

        {/* Center Immersive Writing Sheet on Dot Canvas (block scroll prevents card clipping) */}
        <section ref={sheetScrollRef} className="lb-dot-canvas min-w-0 flex-1 overflow-y-auto px-4 py-8 md:px-10">
          <div
            className={`sf-paper-sheet mx-auto flex h-auto min-h-[calc(100%-0.5rem)] w-full max-w-[760px] flex-col rounded-2xl border px-8 py-9 shadow-[0_14px_40px_rgba(0,0,0,0.18)] transition-colors duration-200 md:px-14 md:py-12 ${themeObj.cls}`}
          >
            <div className={`border-b pb-5 ${isDarkPaper || paperTheme === "auto" ? "border-white/10" : "border-black/10"}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs opacity-65">
                <span className="sf-tabular tracking-wide">
                  {project.title} · 第 {chapter.chapter_number} 章
                </span>
                <div className="flex items-center gap-2">
                  {lastRevisionPair && (
                    <button
                      type="button"
                      onClick={() =>
                        setDiffModal({
                          open: true,
                          before: lastRevisionPair.before,
                          after: lastRevisionPair.after,
                          beforeLabel: "修订前",
                          afterLabel: "修订后",
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-indigo-400/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-400 hover:bg-indigo-500/20"
                    >
                      <GitCompare className="h-3 w-3" /> 对比修订 Diff
                    </button>
                  )}
                  {streamingRole && (
                    <span className="inline-flex items-center gap-1.5 font-medium text-indigo-400">
                      <span className="sf-pulse-ink h-2 w-2 rounded-full bg-indigo-400" />
                      {streamingRole === "writer"
                        ? "AI 正在落笔..."
                        : streamingRole === "continue"
                          ? "光标处续写中..."
                          : streamingRole === "inline"
                            ? "选段精修中..."
                            : "AI 正在精修..."}
                    </span>
                  )}
                </div>
              </div>

              {thinkingText && (
                <div className="mt-2.5 rounded-xl border border-indigo-400/25 bg-indigo-500/10 px-3 py-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setShowThinking((v) => !v)}
                    className="flex w-full items-center justify-between font-medium text-indigo-400"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Brain className="h-3.5 w-3.5" />
                      AI 正在推演构思（已思考 {thinkingText.length} 字）
                    </span>
                    <span>{showThinking ? "收起" : "展开过程"}</span>
                  </button>
                  {showThinking && (
                    <pre className="mt-2 max-h-36 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed opacity-80">
                      {thinkingText}
                    </pre>
                  )}
                </div>
              )}

              <input
                value={titleText}
                onChange={(e) => setTitleText(e.target.value)}
                onBlur={() => {
                  if (titleText !== chapter.title) void persistChapterFields({});
                }}
                placeholder="输入章节标题..."
                className="sf-serif mt-2 w-full bg-transparent text-2xl font-bold tracking-tight focus:outline-none md:text-[26px]"
              />

              <textarea
                rows={2}
                value={outlineText}
                onChange={(e) => setOutlineText(e.target.value)}
                onBlur={() => {
                  if (outlineText !== chapter.outline) void persistChapterFields({});
                }}
                placeholder="一句话章纲：写明本章核心冲突与转折..."
                className="mt-2 w-full resize-none bg-transparent text-xs leading-relaxed opacity-75 focus:opacity-100 focus:outline-none"
              />
            </div>

            {/* Sticky Inline Selection Floating Mini-Toolbar */}
            {viewMode === "draft" && selectionInfo && selectionInfo.text.trim().length >= 6 && !busy && (
              <div className="lb-tactile-card sticky top-2 z-20 my-3 space-y-2 rounded-2xl border border-[var(--lb-ai-border)] bg-[var(--lb-surface)]/95 p-3 text-xs backdrop-blur-md">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--lb-ai-ink)]">
                    <Wand2 className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
                    已选中 {selectionInfo.text.trim().length} 字 · 定点微调
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void runInlineRevise("deslop")}
                      className="rounded-xl bg-[var(--lb-ai)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
                    >
                      去AI味润色
                    </button>
                    <button
                      type="button"
                      onClick={() => void runInlineRevise("sensory")}
                      className="lb-chip-blue rounded-xl px-2.5 py-1 text-[11px] font-semibold hover:opacity-90"
                    >
                      五感白描
                    </button>
                    <button
                      type="button"
                      onClick={() => void runInlineRevise("dialogue")}
                      className="lb-chip-amber rounded-xl px-2.5 py-1 text-[11px] font-semibold hover:opacity-90"
                    >
                      对话张力
                    </button>
                    <button
                      type="button"
                      onClick={() => void runInlineRevise("expand")}
                      className="lb-chip-neutral rounded-xl px-2.5 py-1 text-[11px] font-semibold hover:opacity-90"
                    >
                      扩写细节
                    </button>
                    <button
                      type="button"
                      onClick={() => void runInlineRevise("tighten")}
                      className="lb-chip-neutral rounded-xl px-2.5 py-1 text-[11px] font-semibold hover:opacity-90"
                    >
                      压低节奏
                    </button>
                    <button
                      type="button"
                      onClick={() => void runInlineRevise("desensitize")}
                      className="lb-chip-rose rounded-xl px-2.5 py-1 text-[11px] font-semibold hover:opacity-90"
                    >
                      温和脱敏
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectionInfo(null)}
                      className="px-1.5 text-[11px] text-[var(--lb-ink-soft)] hover:text-[var(--lb-ink)]"
                    >
                      取消
                    </button>
                  </div>
                </div>
                <input
                  value={inlineCustom}
                  onChange={(e) => setInlineCustom(e.target.value)}
                  placeholder="可选补充微调要求（例：语气更冷冽、加一个手指敲桌面的小动作）..."
                  className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-1.5 text-[11px] text-[var(--lb-ink)] placeholder:text-[var(--lb-ink-soft)] focus:border-[var(--lb-ai)] focus:outline-none"
                />
              </div>
            )}

            {/* In-Studio Multi-Variant Switcher Bar */}
            {activeVariants.length > 0 && (
              <div className="my-3 space-y-2 rounded-2xl border border-[var(--lb-ai-border)] bg-[var(--lb-elevated)] p-3 text-xs shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 font-bold text-[var(--lb-ai-ink)]">
                      <Columns3 className="h-3.5 w-3.5 text-[var(--lb-ai)]" /> 多版候选文案对比：
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewVariantIdx(null)}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                        previewVariantIdx === null
                          ? "bg-[var(--lb-ai)] text-white"
                          : "lb-chip-neutral hover:opacity-90"
                      }`}
                    >
                      当前草稿 ({draftText.replace(/\s+/g, "").length}字)
                    </button>
                    {activeVariants.map((v, idx) => (
                      <button
                        key={v.index}
                        type="button"
                        onClick={() => {
                          markVariantRead();
                          setPreviewVariantIdx(idx);
                        }}
                        className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                          previewVariantIdx === idx
                            ? "bg-[var(--lb-ai)] text-white"
                            : "lb-chip-blue hover:opacity-90"
                        }`}
                      >
                        版{v.index} · {v.label} ({v.word_count}字)
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewVariantIdx(null);
                      clearVariantJob();
                    }}
                    className="text-[11px] text-[var(--lb-ink-soft)] hover:text-[var(--lb-ink)]"
                  >
                    清空候选
                  </button>
                </div>

                {previewVariant && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--lb-border)] pt-2">
                    <p className="text-[11px] text-[var(--lb-ink-muted)]">
                      <strong className="text-[var(--lb-ink)]">{previewVariant.label}</strong>（对话占比{" "}
                      {previewVariant.dialogue_ratio}%）：{previewVariant.angle}
                    </p>
                    <div className="flex items-center gap-2">
                      {draftText.trim().length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDiffModal({
                              open: true,
                              before: draftText,
                              after: previewVariant.content,
                              beforeLabel: "当前草稿",
                              afterLabel: previewVariant.label,
                            })
                          }
                          className="lb-chip-amber inline-flex items-center gap-1 rounded-xl px-3 py-1 text-[11px] font-semibold hover:opacity-90"
                        >
                          <GitCompareArrows className="h-3.5 w-3.5" /> 逐段 Diff 对比合并
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          const chosen = previewVariant.content;
                          const label = previewVariant.label;
                          setLastRevisionPair({ before: draftText, after: chosen });
                          setDraftText(chosen);
                          setPreviewVariantIdx(null);
                          setViewMode("draft");
                          await persistChapterFields({ draft_content: chosen }, `已采纳「${label}」写入草稿`);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        <Check className="h-3.5 w-3.5" /> 整版采纳入稿
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {previewVariant !== null ? (
              <div className={`sf-serif grow shrink-0 basis-auto whitespace-pre-wrap py-7 ${FONT_SIZE_CLS[fontSize]}`}>
                {previewVariant.content}
              </div>
            ) : viewMode === "canon" ? (
              <div className={`sf-serif grow shrink-0 basis-auto whitespace-pre-wrap py-7 ${FONT_SIZE_CLS[fontSize]}`}>
                {chapter.canon_content}
              </div>
            ) : highlightReview ? (
              <div className="flex-1 py-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3.5 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-[var(--lb-ink-muted)]">
                    <span className="font-semibold text-[var(--lb-ink)]">全文体检审阅模式</span>
                    <span className="lb-chip-amber rounded-full px-2 py-0.5 text-[10px] font-semibold">
                      AI套话 ×{deslopReport.totalHits}
                    </span>
                    <span className="lb-chip-rose rounded-full px-2 py-0.5 text-[10px] font-semibold">
                      敏感词 ×{sensitiveReport.totalHits}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHighlightReview(false)}
                    className="rounded-lg bg-[var(--lb-ai)] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
                  >
                    返回正文编辑
                  </button>
                </div>
                <div className={`sf-serif whitespace-pre-wrap py-2 ${FONT_SIZE_CLS[fontSize]}`}>
                  {highlightSegments.map((seg, idx) =>
                    seg.kind === "plain" ? (
                      <span key={idx}>{seg.text}</span>
                    ) : (
                      <mark
                        key={idx}
                        title={seg.label}
                        className={`rounded px-1 py-0.5 font-medium ${
                          seg.kind === "sensitive" ? "lb-chip-rose" : "lb-chip-amber"
                        }`}
                      >
                        {seg.text}
                      </mark>
                    ),
                  )}
                </div>
              </div>
            ) : (
              <textarea
                ref={draftAreaRef}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.altKey && e.key === "Enter" && !busy) {
                    e.preventDefault();
                    void runContinueSSE(350);
                  }
                }}
                onSelect={() => {
                  const el = draftAreaRef.current;
                  if (!el) return;
                  const s = el.selectionStart;
                  const end = el.selectionEnd;
                  if (end > s) {
                    setSelectionInfo({ start: s, end, text: el.value.slice(s, end) });
                  } else {
                    setSelectionInfo(null);
                  }
                }}
                placeholder="在此落笔（按 Alt+Enter 在光标处局部 AI 续写），或点击右上角「流式写作」生成正文..."
                className={`sf-serif min-h-[520px] w-full grow shrink-0 basis-auto resize-none overflow-hidden bg-transparent py-7 focus:outline-none ${FONT_SIZE_CLS[fontSize]}`}
              />
            )}

            <div
              className={`space-y-3 border-t pt-4 text-xs ${
                isDarkPaper || paperTheme === "auto" ? "border-white/10" : "border-black/10"
              }`}
            >
              <div className="flex items-center justify-between gap-2 overflow-x-auto whitespace-nowrap">
                <div className="sf-tabular flex items-center gap-2.5 text-[var(--lb-ink-muted)]">
                  <span>{activeWordCount} 字</span>
                  <span className="opacity-40">·</span>
                  <span>约 {Math.max(1, Math.round(activeWordCount / 450))} 分钟阅读</span>
                  <button
                    type="button"
                    onClick={() => setCheckOpen((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                      totalCheckHits === 0 && !highlightReview
                        ? "lb-chip-green border-transparent"
                        : sensitiveReport.totalHits > 0
                          ? "lb-chip-rose border-transparent"
                          : highlightReview
                            ? "lb-chip-blue border-transparent"
                            : "lb-chip-amber border-transparent"
                    } hover:opacity-90`}
                    title="展开去AI味体检、敏感词体检与正文高亮预览"
                  >
                    {totalCheckHits === 0 ? (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    ) : (
                      <ShieldAlert className="h-3.5 w-3.5" />
                    )}
                    <span>
                      文稿体检 ·{" "}
                      {totalCheckHits === 0
                        ? "通过"
                        : `${totalCheckHits} 处${highlightReview ? " · 高亮中" : ""}`}
                    </span>
                  </button>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void openRevisions()}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--lb-ink-muted)] transition hover:border-[var(--lb-ai-border)] hover:text-[var(--lb-ink)]"
                  >
                    <History className="h-3.5 w-3.5" /> 历史版本与回滚
                  </button>
                  <button
                    type="button"
                    disabled={!nextChapter}
                    onClick={() => {
                      if (!nextChapter) return;
                      setChapterId(nextChapter.id);
                      sheetScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
                      void loadOneChapter(nextChapter.id).then(() => {
                        sheetScrollRef.current?.scrollTo({ top: 0, behavior: "instant" });
                      });
                    }}
                    title={nextChapter ? `前往第 ${nextChapter.chapter_number} 章《${nextChapter.title}》` : "已是最后一章"}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--lb-ai)] px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-[var(--lb-ai-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span>下一章</span>
                    <FastForward className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {checkOpen && (
                <div className="space-y-3 rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3.5 text-[11px] shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--lb-border)] pb-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--lb-ink)]">文稿综合体检</span>
                      <span className={`rounded-full px-2 py-0.5 font-semibold ${deslopReport.totalHits === 0 ? "lb-chip-green" : "lb-chip-amber"}`}>
                        AI味 {deslopReport.totalHits} 处（{deslopReport.densityPer1k}/千字）
                      </span>
                      <span className={`rounded-full px-2 py-0.5 font-semibold ${sensitiveReport.totalHits === 0 ? "lb-chip-green" : "lb-chip-rose"}`}>
                        敏感词 {sensitiveReport.totalHits} 处
                      </span>
                    </div>
                    {viewMode === "draft" && previewVariant === null && (
                      <button
                        type="button"
                        onClick={() => setHighlightReview((v) => !v)}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                          highlightReview ? "lb-chip-blue" : "lb-chip-neutral hover:opacity-90"
                        }`}
                      >
                        <Eye className="h-3 w-3" />
                        {highlightReview ? "退出高亮" : "正文高亮预览"}
                      </button>
                    )}
                  </div>

                  {/* 去AI味体检 */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-[var(--lb-ink)]">去AI味：</span>
                      {deslopReport.items.length === 0 ? (
                        <span className="lb-chip-green rounded-full px-2 py-0.5 font-medium">未命中高频 AI 腔词</span>
                      ) : (
                        deslopReport.items.slice(0, 8).map((it) => (
                          <span key={it.phrase} className="lb-chip-amber rounded-full px-2 py-0.5 font-medium">
                            「{it.phrase}」×{it.count}
                          </span>
                        ))
                      )}
                    </div>
                    {deslopReport.items.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const list = deslopReport.items.slice(0, 6).map((i) => i.phrase).join("、");
                          setReviseMode("polish");
                          setReviseInstruction(`请重点消除以下机械 AI 腔表达，替换为克制的动作与感官白描：${list}`);
                          setRightTab("revise");
                          setShowRight(true);
                          setCheckOpen(false);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-[var(--lb-ai)] px-3 py-1 font-semibold text-white transition hover:bg-[var(--lb-ai-hover)]"
                      >
                        送修订师精准消除 →
                      </button>
                    )}
                  </div>

                  {/* 敏感词体检 */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--lb-border)] pt-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-[var(--lb-ink)]">敏感词：</span>
                      {sensitiveReport.hits.length === 0 ? (
                        <span className="lb-chip-green rounded-full px-2 py-0.5 font-medium">
                          未命中违禁/高敏词汇
                        </span>
                      ) : (
                        sensitiveReport.hits.map((h) => (
                          <button
                            key={`${h.category}-${h.word}`}
                            type="button"
                            onClick={() => {
                              const el = draftAreaRef.current;
                              if (el && viewMode === "draft" && h.firstIndex >= 0) {
                                el.focus();
                                el.setSelectionRange(h.firstIndex, h.firstIndex + h.word.length);
                                setSelectionInfo({
                                  start: h.firstIndex,
                                  end: h.firstIndex + h.word.length,
                                  text: h.word,
                                });
                              }
                            }}
                            className="lb-chip-rose rounded-full px-2 py-0.5 font-semibold hover:opacity-90"
                            title={`${h.category} · 命中 ${h.count} 次`}
                          >
                            [{h.category}] {h.word}×{h.count}
                          </button>
                        ))
                      )}
                    </div>

                    {sensitiveReport.hits.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const list = sensitiveReport.hits.map((h) => h.word).join("、");
                          setReviseMode("spot_fix");
                          setReviseInstruction(`请对以下敏感词汇做温和脱敏与隐喻替换，保留张力：${list}`);
                          setRightTab("revise");
                          setShowRight(true);
                          setCheckOpen(false);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-[var(--lb-ai)] px-3 py-1 font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
                      >
                        送修订师温和脱敏 →
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--lb-border)] pt-2">
                    <span className="text-[var(--lb-ink-muted)]">自定义红线词库：</span>
                    {customSensitiveWords.map((w) => (
                      <span
                        key={w}
                        className="lb-chip-neutral inline-flex items-center gap-1 rounded-full px-2 py-0.5"
                      >
                        {w}
                        <button
                          type="button"
                          onClick={() => {
                            const next = customSensitiveWords.filter((x) => x !== w);
                            setCustomSensitiveWords(next);
                            saveCustomSensitiveWords(next);
                          }}
                          className="hover:text-rose-500"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    ))}
                    <div className="inline-flex items-center gap-1">
                      <input
                        value={newSensitiveWord}
                        onChange={(e) => setNewSensitiveWord(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && newSensitiveWord.trim()) {
                            const next = Array.from(new Set([...customSensitiveWords, newSensitiveWord.trim()]));
                            setCustomSensitiveWords(next);
                            saveCustomSensitiveWords(next);
                            setNewSensitiveWord("");
                          }
                        }}
                        placeholder="加敏感词..."
                        className="w-24 rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2 py-0.5 text-[11px] text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newSensitiveWord.trim()) return;
                          const next = Array.from(new Set([...customSensitiveWords, newSensitiveWord.trim()]));
                          setCustomSensitiveWords(next);
                          saveCustomSensitiveWords(next);
                          setNewSensitiveWord("");
                        }}
                        className="lb-chip-blue inline-flex items-center gap-0.5 rounded-lg px-2 py-0.5 font-semibold"
                      >
                        <Plus className="h-3 w-3" /> 添加
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Right AI Editorial Studio Drawer (Unified Tokens & Clean Hierarchy) */}
        {showRight && (
          <aside className="flex w-88 shrink-0 flex-col overflow-hidden border-l border-[var(--lb-border)] bg-[var(--lb-surface)] xl:w-[390px]">
            <div className="flex items-center justify-between gap-1.5 border-b border-[var(--lb-border)] px-3 py-2">
              <div className="grid flex-1 grid-cols-4 rounded-xl bg-[var(--lb-elevated)] p-0.5 text-xs font-medium">
                {[
                  { key: "plan" as RightTab, label: "规划", icon: ClipboardList },
                  { key: "audit" as RightTab, label: "审稿", icon: ShieldCheck },
                  { key: "revise" as RightTab, label: "修订", icon: Wrench },
                  { key: "settle" as RightTab, label: "结算", icon: CheckCircle2 },
                ].map(({ key, label, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setRightTab(key)}
                    className={`flex items-center justify-center gap-1 rounded-lg py-1.5 transition-colors ${
                      rightTab === key
                        ? "bg-[var(--lb-surface)] font-semibold text-[var(--lb-ai-ink)] shadow-xs"
                        : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowRight(false)}
                title="收起右侧栏"
                className="rounded-lg p-1.5 text-[var(--lb-ink-soft)] transition hover:bg-[var(--lb-elevated)] hover:text-[var(--lb-ink)]"
              >
                <PanelRightClose className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 divide-y divide-[var(--lb-border)] overflow-y-auto text-sm">
              {rightTab === "plan" && (
                <>
                  <div className="p-4 space-y-3">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[var(--lb-ink)]">
                        本轮导演指令（规划与写作/续写共用）
                      </label>
                      <textarea
                        rows={2}
                        value={instruction}
                        onChange={(e) => setInstruction(e.target.value)}
                        placeholder="例如：压低节奏，用器物细节暗示反派已在暗中布局..."
                        className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-2 text-xs text-[var(--lb-ink)] placeholder:text-[var(--lb-ink-soft)] focus:border-[var(--lb-ai)] focus:outline-none"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runPlan()}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--lb-ai)] py-2 text-xs font-semibold text-white hover:bg-[var(--lb-ai-hover)] disabled:opacity-50"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {busy ? "规划中..." : "AI 生成执行单"}
                      </button>
                      <button
                        type="button"
                        disabled={!memoDirty}
                        onClick={() => void saveMemo()}
                        className="inline-flex items-center gap-1 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-2 text-xs font-medium text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)] disabled:opacity-40"
                      >
                        <Save className="h-3.5 w-3.5" /> 保存
                      </button>
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="text-xs font-semibold text-[var(--lb-ink)]">章节执行单 (Memo)</label>
                      {memoDirty && (
                        <span className="lb-chip-amber rounded-full px-2 py-0.5 text-[10px] font-semibold">
                          未保存
                        </span>
                      )}
                    </div>
                    <textarea
                      rows={18}
                      value={memoText}
                      onChange={(e) => setMemoText(e.target.value)}
                      placeholder="点击「AI 生成执行单」，或手写本章场景节拍..."
                      className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3 text-xs leading-relaxed text-[var(--lb-ink)] placeholder:text-[var(--lb-ink-soft)] focus:border-[var(--lb-ai)] focus:outline-none"
                    />
                  </div>
                </>
              )}

              {rightTab === "audit" && (
                <>
                  <div className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[var(--lb-ink)]">0-Token 静态硬规则门禁</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          hardGuardIssues.some((i) => i.severity === "blocking")
                            ? "lb-chip-rose"
                            : hardGuardIssues.length > 0
                              ? "lb-chip-amber"
                              : "lb-chip-green"
                        }`}
                      >
                        {hardGuardIssues.length === 0 ? "全部通过" : `${hardGuardIssues.length} 项提示`}
                      </span>
                    </div>
                    {hardGuardIssues.length === 0 ? (
                      <p className="text-[11px] text-[var(--lb-ink-muted)]">
                        已核验已故角色、已耗物品、到期伏笔与套话密度，零冲突。
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {hardGuardIssues.map((iss) => (
                          <div
                            key={iss.id}
                            className={`rounded-xl px-2.5 py-2 text-[11px] ${
                              iss.severity === "blocking"
                                ? "lb-chip-rose"
                                : iss.severity === "warning"
                                  ? "lb-chip-amber"
                                  : "lb-chip-neutral"
                            }`}
                          >
                            <p className="font-semibold">
                              [{iss.category}] {iss.title}
                            </p>
                            <p className="mt-0.5 opacity-90">{iss.detail}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runAudit()}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--lb-ai)] py-2.5 text-xs font-semibold text-white hover:bg-[var(--lb-ai-hover)] disabled:opacity-50"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      {busy ? "正在 7 维审查..." : "执行防吃书证据审稿"}
                    </button>
                  </div>

                  <div className="p-4 space-y-3">
                    {chapter.audit_report ? (
                      <>
                        <p className="text-xs leading-relaxed text-[var(--lb-ink-muted)]">
                          <span className="font-semibold text-[var(--lb-ink)]">总评：</span>
                          {chapter.audit_report.summary}
                        </p>

                        {chapter.audit_report.findings.length === 0 ? (
                          <div className="lb-chip-green rounded-xl px-3 py-2.5 text-xs font-medium">
                            未发现设定冲突或逻辑漏洞，可直接进入「结算」。
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center justify-between text-[11px] text-[var(--lb-ink-soft)]">
                              <span>点击勾选待修问题</span>
                              <span className="sf-tabular">
                                已选 {selectedFindings.length} / {chapter.audit_report.findings.length}
                              </span>
                            </div>
                            <div className="space-y-2">
                              {chapter.audit_report.findings.map((f) => {
                                const checked = selectedFindings.includes(f.code);
                                return (
                                  <div
                                    key={f.code}
                                    onClick={() =>
                                      setSelectedFindings((prev) =>
                                        prev.includes(f.code)
                                          ? prev.filter((x) => x !== f.code)
                                          : [...prev, f.code],
                                      )
                                    }
                                    className={`cursor-pointer rounded-xl border p-3 text-xs transition-colors ${
                                      checked
                                        ? "border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)]"
                                        : "border-[var(--lb-border)] bg-[var(--lb-elevated)] opacity-75 hover:opacity-100"
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--lb-ink)]">
                                        <span
                                          className={`flex h-4 w-4 items-center justify-center rounded border ${
                                            checked
                                              ? "border-[var(--lb-ai)] bg-[var(--lb-ai)] text-white"
                                              : "border-[var(--lb-border-strong)]"
                                          }`}
                                        >
                                          {checked && <Check className="h-3 w-3" />}
                                        </span>
                                        {DIMENSION_LABEL[f.dimension] ?? f.dimension} · L{f.line_start}-L{f.line_end}
                                      </span>
                                      <span
                                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                          f.severity === "blocking"
                                            ? "lb-chip-rose"
                                            : f.severity === "warning"
                                              ? "lb-chip-amber"
                                              : "lb-chip-neutral"
                                        }`}
                                      >
                                        {f.severity === "blocking" ? "阻塞" : f.severity === "warning" ? "警告" : "建议"} ·{" "}
                                        {f.scope === "structural" ? "结构" : "局部"}
                                      </span>
                                    </div>
                                    <p className="mt-1.5 rounded-lg bg-[var(--lb-surface)] px-2.5 py-1.5 text-[var(--lb-ink-muted)]">
                                      「{f.quote}」
                                    </p>
                                    <p className="mt-1.5 text-[var(--lb-ink)]">
                                      <span className="font-medium">冲突({f.conflict_ref})：</span>
                                      {f.reason}
                                    </p>
                                    <p className="mt-1 text-[var(--lb-ai-ink)]">建议：{f.suggestion}</p>
                                    <div className="mt-2.5 flex items-center gap-2 border-t border-[var(--lb-border)]/70 pt-2">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          jumpToFinding(f);
                                        }}
                                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--lb-ink-muted)] hover:border-[var(--lb-ai-border)] hover:text-[var(--lb-ink)]"
                                      >
                                        <Search className="h-3 w-3" />
                                        定位原文
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void runSurgicalFix([f.code], "", f.code);
                                        }}
                                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--lb-ai)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--lb-ai-hover)] disabled:opacity-50"
                                      >
                                        <Wrench className="h-3 w-3" />
                                        {fixingTarget === f.code ? "修复中..." : "局部修这条"}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                            <button
                              type="button"
                              disabled={busy || selectedFindings.length === 0}
                              onClick={() => void runSurgicalFix(selectedFindings, "", "batch")}
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--lb-ai)] py-2.5 text-xs font-semibold text-white hover:bg-[var(--lb-ai-hover)] disabled:opacity-50"
                            >
                              <Wrench className="h-3.5 w-3.5" />
                              {fixingTarget === "batch"
                                ? "外科局部修复中..."
                                : `一键局部外科修复已选（${selectedFindings.length} 处）`}
                            </button>
                          </>
                        )}
                      </>
                    ) : (
                      <p className="text-xs leading-relaxed text-[var(--lb-ink-muted)]">
                        写完草稿后点上方按钮，AI 会对照世界铁律、人物信息边界、道具数量与伏笔逐行出具证据报告。
                      </p>
                    )}
                  </div>
                </>
              )}

              {rightTab === "revise" && (
                <div className="p-4 space-y-3.5 text-xs">
                  <div className="space-y-2">
                    <label className="block font-semibold text-[var(--lb-ink)]">选择修订策略</label>
                    {[
                      {
                        key: "spot_fix" as const,
                        title: "定点外科修复",
                        desc: "只修选中的审稿问题段落，最大程度保留原句与节奏",
                      },
                      {
                        key: "polish" as const,
                        title: "语义去 AI 味润色",
                        desc: "提升动词、感官与潜台词，严禁改动既定剧情事实",
                      },
                      {
                        key: "rewrite" as const,
                        title: "结构性重构",
                        desc: "当存在因果断裂、时间线错位或视角越界时重写本章",
                      },
                    ].map((m) => (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => setReviseMode(m.key)}
                        className={`w-full rounded-xl border p-3 text-left transition-colors ${
                          reviseMode === m.key
                            ? "border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)]"
                            : "border-[var(--lb-border)] bg-[var(--lb-elevated)] hover:border-[var(--lb-border-strong)]"
                        }`}
                      >
                        <p className="font-semibold text-[var(--lb-ink)]">{m.title}</p>
                        <p className="mt-0.5 text-[11px] text-[var(--lb-ink-muted)]">{m.desc}</p>
                      </button>
                    ))}
                  </div>

                  <p className="rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-2 text-[var(--lb-ink-muted)]">
                    当前已挂载 <span className="sf-tabular font-semibold text-[var(--lb-ink)]">{selectedFindings.length}</span>{" "}
                    条审稿问题单
                  </p>

                  <div>
                    <label className="mb-1.5 block font-semibold text-[var(--lb-ink)]">附加改稿要求</label>
                    <textarea
                      rows={3}
                      value={reviseInstruction}
                      onChange={(e) => setReviseInstruction(e.target.value)}
                      placeholder="例如：把第二段试探改得更干脆，减少内心解说..."
                      className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-2 text-xs text-[var(--lb-ink)] placeholder:text-[var(--lb-ink-soft)] focus:border-[var(--lb-ai)] focus:outline-none"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runReviseSSE()}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--lb-ai)] py-2.5 font-semibold text-white hover:bg-[var(--lb-ai-hover)] disabled:opacity-50"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    {streamingRole === "reviser" ? "流式修订中..." : "执行流式修订"}
                  </button>
                </div>
              )}

              {rightTab === "settle" && (
                <div className="p-4 space-y-3.5 text-xs">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runSettle()}
                      className="flex-1 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] py-2 font-medium text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)] disabled:opacity-50"
                    >
                      {busy ? "抽取中..." : "1. 抽取增量 Diff"}
                    </button>
                    <button
                      type="button"
                      disabled={busy || !editableDiff}
                      onClick={() => void runCommit()}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                    >
                      <BookOpenCheck className="h-3.5 w-3.5" /> 2. 提交正史
                    </button>
                  </div>

                  {editableDiff && diffSel ? (
                    <div className="space-y-3">
                      <div>
                        <label className="mb-1.5 block font-semibold text-[var(--lb-ink)]">本章剧情摘要</label>
                        <textarea
                          rows={2}
                          value={editableDiff.chapter_summary}
                          onChange={(e) =>
                            setEditableDiff({ ...editableDiff, chapter_summary: e.target.value })
                          }
                          className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-2.5 text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
                        />
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[var(--lb-ink)]">变更审批清单</span>
                        <button
                          type="button"
                          onClick={() => {
                            if (!diffJsonMode) {
                              setRawDiffText(JSON.stringify(editableDiff, null, 2));
                              setRawDiffError("");
                            }
                            setDiffJsonMode((v) => !v);
                          }}
                          className="text-[11px] font-medium text-[var(--lb-ai-ink)] hover:underline"
                        >
                          {diffJsonMode ? "切回可视审批列表" : "高级 JSON 编辑"}
                        </button>
                      </div>

                      {diffJsonMode ? (
                        <div>
                          <textarea
                            rows={16}
                            value={rawDiffText}
                            onChange={(e) => {
                              const val = e.target.value;
                              setRawDiffText(val);
                              try {
                                const parsed = JSON.parse(val) as StateDiff;
                                setEditableDiff(parsed);
                                setRawDiffError("");
                              } catch (err) {
                                setRawDiffError((err as Error).message);
                              }
                            }}
                            className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-2.5 font-mono text-[11px] text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
                          />
                          {rawDiffError && <p className="mt-1 text-[11px] text-rose-400">{rawDiffError}</p>}
                        </div>
                      ) : (
                        <div className="divide-y divide-[var(--lb-border)]">
                          <DiffGroup
                            title="人物状态变更"
                            items={editableDiff.character_updates ?? []}
                            checkedMap={diffSel.charUpdates}
                            onToggle={(idx) =>
                              setDiffSel({
                                ...diffSel,
                                charUpdates: { ...diffSel.charUpdates, [idx]: !diffSel.charUpdates[idx] },
                              })
                            }
                            render={(u) =>
                              `${u.name || u.id} → ${[
                                u.status && `状态:${u.status}`,
                                u.location && `位置:${u.location}`,
                                u.power_level && `境界:${u.power_level}`,
                                u.knowledge && `新知:${u.knowledge}`,
                              ]
                                .filter(Boolean)
                                .join(" · ") || "备注更新"}`
                            }
                          />
                          <DiffGroup
                            title="新增人物"
                            items={editableDiff.new_characters ?? []}
                            checkedMap={diffSel.newChars}
                            onToggle={(idx) =>
                              setDiffSel({
                                ...diffSel,
                                newChars: { ...diffSel.newChars, [idx]: !diffSel.newChars[idx] },
                              })
                            }
                            render={(c) => `${c.name ?? "未命名"} (${c.role ?? "supporting"})`}
                          />
                          <DiffGroup
                            title="物品变更"
                            items={editableDiff.item_updates ?? []}
                            checkedMap={diffSel.itemUpdates}
                            onToggle={(idx) =>
                              setDiffSel({
                                ...diffSel,
                                itemUpdates: { ...diffSel.itemUpdates, [idx]: !diffSel.itemUpdates[idx] },
                              })
                            }
                            render={(it) =>
                              `${it.name || it.id} → ${[
                                it.quantity != null && `数量:${it.quantity}`,
                                it.status && `状态:${it.status}`,
                                it.location && `位置:${it.location}`,
                              ]
                                .filter(Boolean)
                                .join(" · ")}`
                            }
                          />
                          <DiffGroup
                            title="新增物品"
                            items={editableDiff.new_items ?? []}
                            checkedMap={diffSel.newItems}
                            onToggle={(idx) =>
                              setDiffSel({
                                ...diffSel,
                                newItems: { ...diffSel.newItems, [idx]: !diffSel.newItems[idx] },
                              })
                            }
                            render={(it) => `${it.name} × ${it.quantity ?? 1}`}
                          />
                          <DiffGroup
                            title="时间线事件"
                            items={editableDiff.timeline_events ?? []}
                            checkedMap={diffSel.timelineEvents}
                            onToggle={(idx) =>
                              setDiffSel({
                                ...diffSel,
                                timelineEvents: { ...diffSel.timelineEvents, [idx]: !diffSel.timelineEvents[idx] },
                              })
                            }
                            render={(ev) => `[${ev.story_time || "时间待定"}] ${ev.title}`}
                          />
                          <DiffGroup
                            title="伏笔状态变更"
                            items={editableDiff.hook_updates ?? []}
                            checkedMap={diffSel.hookUpdates}
                            onToggle={(idx) =>
                              setDiffSel({
                                ...diffSel,
                                hookUpdates: { ...diffSel.hookUpdates, [idx]: !diffSel.hookUpdates[idx] },
                              })
                            }
                            render={(h) => `${h.title || h.id} → ${h.status ?? "更新"}`}
                          />
                          <DiffGroup
                            title="新埋伏笔"
                            items={editableDiff.new_hooks ?? []}
                            checkedMap={diffSel.newHooks}
                            onToggle={(idx) =>
                              setDiffSel({
                                ...diffSel,
                                newHooks: { ...diffSel.newHooks, [idx]: !diffSel.newHooks[idx] },
                              })
                            }
                            render={(h) => `${h.title} (${h.payoff_timing ?? "mid-arc"})`}
                          />
                          <DiffGroup
                            title="故事线推进"
                            items={editableDiff.storyline_updates ?? []}
                            checkedMap={diffSel.storylineUpdates}
                            onToggle={(idx) =>
                              setDiffSel({
                                ...diffSel,
                                storylineUpdates: {
                                  ...diffSel.storylineUpdates,
                                  [idx]: !diffSel.storylineUpdates[idx],
                                },
                              })
                            }
                            render={(su) =>
                              `${su.title || su.id}${
                                su.completed_beats?.length ? ` · 完成 [${su.completed_beats.join("、")}]` : ""
                              }${su.current_state ? ` · ${su.current_state}` : ""}`
                            }
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs leading-relaxed text-[var(--lb-ink-muted)]">
                      定稿后点「1. 抽取增量 Diff」，系统只从正文提取客观变化供你审批，再原子写入设定圣经与快照。
                    </p>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      <Modal open={revisionsOpen} title="章节版本历史与回滚" onClose={() => setRevisionsOpen(false)} wide>
        <div className="space-y-3">
          {revisions.length === 0 ? (
            <p className="text-sm text-slate-500">暂无历史版本记录。</p>
          ) : (
            revisions.map((rev) => (
              <div key={rev.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="sf-tabular font-semibold text-slate-900">
                    {rev.kind} · {rev.word_count} 字 · {rev.note}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setDiffModal({
                          open: true,
                          before: rev.content,
                          after: draftText,
                          beforeLabel: `历史 (${rev.kind})`,
                          afterLabel: "当前草稿",
                        })
                      }
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
                    >
                      对比 Diff
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const updated = await api.restoreRevision(chapter.id, rev.id);
                        syncFromChapter(updated);
                        setRevisionsOpen(false);
                        notify("已回滚到选定版本", "success");
                      }}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800"
                    >
                      恢复此版本
                    </button>
                  </div>
                </div>
                <p className="mt-2 line-clamp-3 leading-relaxed text-slate-600">{rev.content}</p>
              </div>
            ))
          )}
        </div>
      </Modal>
      <TextDiffModal
        open={diffModal.open}
        onClose={() => setDiffModal((d) => ({ ...d, open: false }))}
        beforeText={diffModal.before}
        afterText={diffModal.after}
        beforeLabel={diffModal.beforeLabel}
        afterLabel={diffModal.afterLabel}
        onRevert={() => {
          setDraftText(diffModal.before);
          notify("已撤回至对比版本，记得点击「保存」", "info");
        }}
        onApplyMerged={async (mergedText) => {
          setDraftText(mergedText);
          await persistChapterFields({ draft_content: mergedText }, "已将逐段采纳合并结果写入草稿");
        }}
      />
      <VariantsModal
        open={variantsOpen}
        onClose={() => setVariantsOpen(false)}
        projectId={project.id}
        chapterId={chapter.id}
        chapterTitle={chapter.title}
        currentDraft={draftText}
        onAdoptFull={async (text, label) => {
          setLastRevisionPair({ before: draftText, after: text });
          setDraftText(text);
          setPreviewVariantIdx(null);
          await persistChapterFields({ draft_content: text }, `已将「${label}」写入当前草稿`);
        }}
        onOpenDiffMerge={(variantText, label) => {
          setDiffModal({
            open: true,
            before: draftText,
            after: variantText,
            beforeLabel: "当前草稿",
            afterLabel: label,
          });
        }}
        onOpenInStudioReader={(idx) => {
          setViewMode("draft");
          setPreviewVariantIdx(idx);
        }}
      />
      <AutopilotModal
        open={autopilotOpen}
        onClose={() => setAutopilotOpen(false)}
        project={project}
        chapters={chapters}
        defaultVolumeId={chapter.volume_id}
        onCompleted={loadAll}
      />
    </div>
  );
}

function DiffGroup<T>({
  title,
  items,
  checkedMap,
  onToggle,
  render,
}: {
  title: string;
  items: T[];
  checkedMap: Record<number, boolean>;
  onToggle: (idx: number) => void;
  render: (item: T) => string;
}) {
  if (items.length === 0) return null;
  return (
    <div className="py-2.5 first:pt-0 last:pb-0">
      <p className="mb-1.5 text-[11px] font-semibold text-[var(--lb-ink-muted)]">{title}</p>
      <div className="space-y-1">
        {items.map((item, idx) => {
          const on = checkedMap[idx] !== false;
          return (
            <label
              key={idx}
              className="flex cursor-pointer items-start gap-2 rounded-lg px-1.5 py-1 hover:bg-[var(--lb-elevated)]"
            >
              <input
                type="checkbox"
                checked={on}
                onChange={() => onToggle(idx)}
                className="mt-0.5 accent-[var(--lb-ai)]"
              />
              <span className={on ? "text-[var(--lb-ink)]" : "text-[var(--lb-ink-soft)] line-through"}>
                {render(item)}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
