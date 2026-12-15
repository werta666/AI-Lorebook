import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpenCheck,
  Brain,
  Check,
  CheckCircle2,
  ClipboardList,
  Compass,
  Eye,
  Feather,
  GitCompare,
  History,
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelRight,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Wand2,
  Wrench,
  Zap,
} from "lucide-react";
import { api, postSSE } from "../api/client";
import type {
  Chapter,
  ChapterRevision,
  Character,
  ContextPreview,
  Item,
  PlotHook,
  Project,
  SearchHit,
  StateDiff,
} from "../api/types";
import { useAppStore } from "../store/useAppStore";
import { AutopilotModal } from "../components/AutopilotModal";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";
import { TextDiffModal } from "../components/TextDiffModal";
import { scanDeslop } from "../utils/deslop";
import { runHardGuard } from "../utils/hardGuard";

type RightTab = "plan" | "audit" | "revise" | "settle";
type PaperTheme = "auto" | "daylight" | "paper" | "sage" | "midnight";
type FontSizeKey = "sm" | "md" | "lg";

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
  planned: { text: "规划中", cls: "bg-slate-100 text-slate-600" },
  drafted: { text: "草稿", cls: "bg-amber-50 text-amber-700" },
  audited: { text: "已审稿", cls: "bg-indigo-50 text-indigo-700" },
  committed: { text: "已定稿入库", cls: "bg-emerald-50 text-emerald-700" },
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
  };
}

export function StudioPage({ project }: { project: Project | null }) {
  const { currentChapterId, setChapterId, setTab, notify } = useAppStore();
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [titleText, setTitleText] = useState("");
  const [outlineText, setOutlineText] = useState("");
  const [draftText, setDraftText] = useState("");
  const [memoText, setMemoText] = useState("");
  const [viewMode, setViewMode] = useState<"draft" | "canon">("draft");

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
  const [showRight, setShowRight] = useState(true);
  const [rightTab, setRightTab] = useState<RightTab>("plan");

  const [ctxPreview, setCtxPreview] = useState<ContextPreview | null>(null);
  const [ctxExpanded, setCtxExpanded] = useState(true);
  const [searchQ, setSearchQ] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);

  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [streamingRole, setStreamingRole] = useState<"writer" | "reviser" | "inline" | null>(null);
  const [thinkingText, setThinkingText] = useState("");
  const [showThinking, setShowThinking] = useState(false);

  const draftAreaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const prevDraftRef = useRef<string>("");

  const [selectionInfo, setSelectionInfo] = useState<{ start: number; end: number; text: string } | null>(null);
  const [deslopOpen, setDeslopOpen] = useState(false);
  const [diffModal, setDiffModal] = useState<{ open: boolean; before: string; after: string; beforeLabel: string; afterLabel: string }>({
    open: false,
    before: "",
    after: "",
    beforeLabel: "修订前",
    afterLabel: "修订后",
  });
  const [lastRevisionPair, setLastRevisionPair] = useState<{ before: string; after: string } | null>(null);

  const [selectedFindings, setSelectedFindings] = useState<string[]>([]);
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
    setChapter(ch);
    setTitleText(ch.title);
    setOutlineText(ch.outline);
    setDraftText(ch.draft_content || ch.canon_content || "");
    setMemoText(ch.memo);
    setViewMode("draft");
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

  const activeText = viewMode === "canon" ? chapter?.canon_content ?? "" : draftText;
  const activeWordCount = useMemo(() => activeText.replace(/\s+/g, "").length, [activeText]);
  const deslopReport = useMemo(() => scanDeslop(activeText), [activeText]);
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
    const el = draftAreaRef.current;
    if (!el || viewMode !== "draft") return;
    el.style.height = "auto";
    el.style.height = `${Math.max(520, el.scrollHeight + 12)}px`;
  }, [draftText, fontSize, viewMode, showLeft, showRight]);

  const targetWords = project?.target_words || 3000;
  const progressPct = Math.min(100, Math.round((activeWordCount / targetWords) * 100));
  const memoDirty = chapter !== null && memoText !== chapter.memo;
  const isFocusMode = !showLeft && !showRight;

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
                const created = await api.createChapter(project.id, { title: "初入青冥" });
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

  const persistChapterFields = async (patch: Partial<Chapter>, toastMsg?: string) => {
    const updated = await api.updateChapter(chapter.id, {
      ...chapter,
      title: titleText,
      outline: outlineText,
      draft_content: draftText,
      memo: memoText,
      ...patch,
    });
    setChapter(updated);
    setChapters((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    if (toastMsg) notify(toastMsg, "success");
    return updated;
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

  const runReviseSSE = async () => {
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

  const runInlineRevise = async (action: "deslop" | "expand" | "tighten") => {
    if (!selectionInfo || selectionInfo.text.trim().length < 8) return;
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
      { selected_text: text, action, instruction: "" },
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
          setBusy(false);
          setStreamingRole(null);
          setThinkingText("");
          abortRef.current = null;
          notify("选段精修完成，可按需保存或对比 Diff", "success");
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
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={chapter.id}
            onChange={(e) => {
              setChapterId(e.target.value);
              void loadOneChapter(e.target.value);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
          >
            {chapters.map((c) => (
              <option key={c.id} value={c.id}>
                第{c.chapter_number}章 · {c.title}
              </option>
            ))}
          </select>

          <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${statusInfo.cls}`}>
            {statusInfo.text}
          </span>

          <div className="hidden items-center gap-2 sm:flex">
            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="sf-tabular text-xs text-slate-500">
              {activeWordCount} / {targetWords} 字
            </span>
          </div>

          {chapter.canon_content && (
            <div className="flex rounded-lg border border-slate-200 bg-slate-100/70 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("draft")}
                className={`rounded-md px-2.5 py-0.5 font-medium transition-colors ${
                  viewMode === "draft" ? "bg-white text-slate-900 shadow-xs" : "text-slate-500"
                }`}
              >
                草稿
              </button>
              <button
                type="button"
                onClick={() => setViewMode("canon")}
                className={`rounded-md px-2.5 py-0.5 font-medium transition-colors ${
                  viewMode === "canon" ? "bg-emerald-600 text-white shadow-xs" : "text-slate-500"
                }`}
              >
                正史
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 md:flex">
            {PAPER_THEMES.map((t) => (
              <button
                key={t.key}
                type="button"
                title={`纸张主题：${t.label}`}
                onClick={() => applyTheme(t.key)}
                className={`h-3.5 w-3.5 rounded-full border transition-transform ${t.dot} ${
                  paperTheme === t.key ? "scale-115 ring-2 ring-indigo-500 ring-offset-1" : "opacity-75 hover:opacity-100"
                }`}
              />
            ))}
            <span className="mx-1 h-3.5 w-px bg-slate-200" />
            {(["sm", "md", "lg"] as FontSizeKey[]).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => applyFontSize(sz)}
                className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                  fontSize === sz ? "bg-slate-900 text-white" : "text-slate-500 hover:text-slate-900"
                }`}
              >
                {sz === "sm" ? "小" : sz === "md" ? "中" : "大"}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowLeft((v) => !v)}
            title="切换左侧上下文栏"
            className={`rounded-lg border p-1.5 transition-colors ${
              showLeft ? "border-slate-300 bg-slate-100 text-slate-900" : "border-slate-200 text-slate-500 hover:bg-slate-50"
            }`}
          >
            <PanelLeft className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowRight((v) => !v)}
            title="切换右侧 AI 编辑部"
            className={`rounded-lg border p-1.5 transition-colors ${
              showRight ? "border-slate-300 bg-slate-100 text-slate-900" : "border-slate-200 text-slate-500 hover:bg-slate-50"
            }`}
          >
            <PanelRight className="h-4 w-4" />
          </button>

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
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              isFocusMode
                ? "border-indigo-600 bg-indigo-600 text-white"
                : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
            }`}
          >
            {isFocusMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span>{isFocusMode ? "退出专注" : "专注"}</span>
          </button>

          <button
            type="button"
            onClick={() => setTab("walk")}
            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
          >
            <Compass className="h-3.5 w-3.5" /> 入戏找灵感
          </button>

          <button
            type="button"
            onClick={() => setAutopilotOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            title="无人值守批量连写队列"
          >
            <Zap className="h-3.5 w-3.5 text-[var(--lb-ai)]" /> 批量连写
          </button>

          <button
            type="button"
            onClick={() => void persistChapterFields({}, "草稿已保存")}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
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
            <button
              type="button"
              disabled={busy}
              onClick={() => void runWriteSSE()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:opacity-50"
            >
              <Feather className="h-3.5 w-3.5" />
              <span>流式写作</span>
            </button>
          )}
        </div>
      </div>

      {/* Hairline 3-Pane Split */}
      <div className="flex min-h-0 flex-1">
        {/* Left Context Drawer */}
        {showLeft && (
          <aside className="flex w-72 shrink-0 flex-col divide-y divide-slate-200 overflow-y-auto border-r border-slate-200 bg-[#FAFBFD] xl:w-80">
            <div className="p-4">
              <p className="text-xs font-semibold text-slate-800">本章出场切片绑定</p>
              <p className="mt-0.5 text-[11px] text-slate-500">勾选后精准注入写作与审稿上下文</p>

              <div className="mt-3 space-y-2.5">
                {allChars.length > 0 && (
                  <div>
                    <span className="text-[11px] font-medium text-slate-500">人物</span>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {allChars.map((c) => {
                        const on = chapter.bound_entities.character_ids.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => void toggleQuickBind("character_ids", c.id)}
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                              on
                                ? "border-indigo-600 bg-indigo-600 text-white"
                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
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
                  <div>
                    <span className="text-[11px] font-medium text-slate-500">关键物品</span>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {allItems.map((it) => {
                        const on = chapter.bound_entities.item_ids.includes(it.id);
                        return (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => void toggleQuickBind("item_ids", it.id)}
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                              on
                                ? "border-amber-600 bg-amber-600 text-white"
                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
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
                  <div>
                    <span className="text-[11px] font-medium text-slate-500">关联伏笔</span>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {allHooks.map((h) => {
                        const on = chapter.bound_entities.hook_ids.includes(h.id);
                        return (
                          <button
                            key={h.id}
                            type="button"
                            onClick={() => void toggleQuickBind("hook_ids", h.id)}
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                              on
                                ? "border-emerald-600 bg-emerald-600 text-white"
                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                            }`}
                          >
                            {h.title}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="p-4">
              <p className="text-xs font-semibold text-slate-800">前文正史全文检索</p>
              <div className="mt-2 flex gap-1.5">
                <input
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void runSearch()}
                  placeholder="搜人名/物品自动注入..."
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void runSearch()}
                  className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs text-white hover:bg-slate-800"
                >
                  <Search className="h-3.5 w-3.5" />
                </button>
              </div>
              {searchHits.length > 0 && (
                <div className="mt-2.5 space-y-1.5">
                  {searchHits.map((h) => (
                    <div key={h.chapter_id} className="rounded-lg border border-slate-200 bg-white p-2 text-xs">
                      <p className="font-medium text-slate-900">{h.title}</p>
                      <p className="mt-0.5 leading-relaxed text-slate-600">{h.snippet}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex min-h-0 flex-1 flex-col p-4">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setCtxExpanded((v) => !v)}
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-800"
                >
                  <Eye className="h-3.5 w-3.5 text-indigo-600" />
                  <span>
                    精准上下文 ({ctxPreview?.char_count ?? 0} 字
                    {ctxPreview?.estimated_tokens ? ` · ~${ctxPreview.estimated_tokens}t` : ""})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void refreshContext()}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
                >
                  刷新
                </button>
              </div>
              {ctxPreview?.auto_triggered && ctxPreview.auto_triggered.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {ctxPreview.auto_triggered.slice(0, 6).map((hit) => (
                    <span
                      key={`${hit.type}-${hit.id}`}
                      title={`由关键词「${hit.matched_by}」自动精准注入`}
                      className="rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700"
                    >
                      自动:{hit.label}
                    </span>
                  ))}
                </div>
              )}
              {ctxExpanded && (
                <pre className="mt-2.5 flex-1 overflow-auto whitespace-pre-wrap rounded-xl border border-slate-200/80 bg-white p-2.5 text-[11px] leading-relaxed text-slate-600">
                  {ctxPreview?.user_context || "加载中..."}
                </pre>
              )}
            </div>
          </aside>
        )}

        {/* Center Immersive Writing Sheet on Dot Canvas (block scroll prevents card clipping) */}
        <section className="lb-dot-canvas min-w-0 flex-1 overflow-y-auto px-4 py-8 md:px-10">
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

            {/* Inline Selection Floating Mini-Toolbar */}
            {viewMode === "draft" && selectionInfo && selectionInfo.text.trim().length >= 8 && !busy && (
              <div className="my-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-400/35 bg-indigo-500/12 px-3 py-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-indigo-300">
                  <Wand2 className="h-3.5 w-3.5" />
                  已选中 {selectionInfo.text.trim().length} 字：
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void runInlineRevise("deslop")}
                    className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-700"
                  >
                    去AI味润色
                  </button>
                  <button
                    type="button"
                    onClick={() => void runInlineRevise("expand")}
                    className="rounded-lg border border-slate-500/40 px-2.5 py-1 text-[11px] font-medium hover:bg-white/10"
                  >
                    扩写感官细节
                  </button>
                  <button
                    type="button"
                    onClick={() => void runInlineRevise("tighten")}
                    className="rounded-lg border border-slate-500/40 px-2.5 py-1 text-[11px] font-medium hover:bg-white/10"
                  >
                    压低节奏
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectionInfo(null)}
                    className="px-1.5 text-[11px] opacity-60 hover:opacity-100"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {viewMode === "canon" ? (
              <div className={`sf-serif flex-1 whitespace-pre-wrap py-7 ${FONT_SIZE_CLS[fontSize]}`}>
                {chapter.canon_content}
              </div>
            ) : (
              <textarea
                ref={draftAreaRef}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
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
                placeholder="在此落笔，或点击右上角「流式写作」让 AI 依据设定圣经生成正文..."
                className={`sf-serif min-h-[520px] w-full flex-1 resize-none overflow-hidden bg-transparent py-7 focus:outline-none ${FONT_SIZE_CLS[fontSize]}`}
              />
            )}

            <div
              className={`space-y-2 border-t pt-4 text-xs opacity-80 ${
                isDarkPaper || paperTheme === "auto" ? "border-white/10" : "border-black/10"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="sf-tabular flex flex-wrap items-center gap-3">
                  <span>{activeWordCount} 字</span>
                  <span>·</span>
                  <span>约 {Math.max(1, Math.round(activeWordCount / 450))} 分钟阅读</span>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => setDeslopOpen((v) => !v)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      deslopReport.totalHits === 0
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-amber-500/15 text-amber-400 hover:bg-amber-500/25"
                    }`}
                  >
                    去AI味体检：{deslopReport.totalHits} 处（{deslopReport.densityPer1k}/千字）
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void openRevisions()}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-white/10"
                >
                  <History className="h-3.5 w-3.5" /> 历史版本与回滚
                </button>
              </div>

              {deslopOpen && deslopReport.items.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-amber-300">高频 AI 腔词命中：</span>
                    {deslopReport.items.slice(0, 8).map((it) => (
                      <span key={it.phrase} className="rounded bg-black/20 px-1.5 py-0.5">
                        「{it.phrase}」×{it.count}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const list = deslopReport.items.slice(0, 6).map((i) => i.phrase).join("、");
                      setReviseMode("polish");
                      setReviseInstruction(`请重点消除以下机械 AI 腔表达，替换为克制的动作与感官白描：${list}`);
                      setRightTab("revise");
                      setShowRight(true);
                      setDeslopOpen(false);
                    }}
                    className="rounded-lg bg-amber-500/25 px-2.5 py-1 font-medium text-amber-200 hover:bg-amber-500/40"
                  >
                    送修订师精准消除 →
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Right AI Editorial Studio Drawer */}
        {showRight && (
          <aside className="flex w-88 shrink-0 flex-col overflow-hidden border-l border-slate-200 bg-white xl:w-[390px]">
            <div className="grid grid-cols-4 border-b border-slate-200 bg-slate-50/70 p-1 text-xs font-medium">
              {[
                { key: "plan" as RightTab, label: "1 规划", icon: ClipboardList },
                { key: "audit" as RightTab, label: "2 审稿", icon: ShieldCheck },
                { key: "revise" as RightTab, label: "3 修订", icon: Wrench },
                { key: "settle" as RightTab, label: "4 结算", icon: CheckCircle2 },
              ].map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRightTab(key)}
                  className={`flex items-center justify-center gap-1 rounded-lg py-2 transition-colors ${
                    rightTab === key
                      ? "bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-3.5 overflow-y-auto p-4 text-sm">
              {rightTab === "plan" && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-800">
                      本轮导演指令（规划与写作共用）
                    </label>
                    <textarea
                      rows={2}
                      value={instruction}
                      onChange={(e) => setInstruction(e.target.value)}
                      placeholder="例如：压低节奏，用器物细节暗示反派已在暗中布局..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runPlan()}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {busy ? "规划中..." : "AI 生成执行单"}
                    </button>
                    <button
                      type="button"
                      disabled={!memoDirty}
                      onClick={() => void saveMemo()}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <Save className="h-3.5 w-3.5" /> 保存
                    </button>
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-800">章节执行单 (Memo)</label>
                      {memoDirty && <span className="text-[11px] text-amber-600">未保存</span>}
                    </div>
                    <textarea
                      rows={18}
                      value={memoText}
                      onChange={(e) => setMemoText(e.target.value)}
                      placeholder="点击「AI 生成执行单」，或手写本章场景节拍..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs leading-relaxed focus:border-indigo-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                </>
              )}

              {rightTab === "audit" && (
                <>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">0-Token 静态硬规则门禁</span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                          hardGuardIssues.some((i) => i.severity === "blocking")
                            ? "bg-rose-100 text-rose-700"
                            : hardGuardIssues.length > 0
                              ? "bg-amber-100 text-amber-800"
                              : "bg-emerald-100 text-emerald-700"
                        }`}
                      >
                        {hardGuardIssues.length === 0 ? "全部通过" : `${hardGuardIssues.length} 项提示`}
                      </span>
                    </div>
                    {hardGuardIssues.length === 0 ? (
                      <p className="text-[11px] text-slate-500">
                        已核验已故角色、已耗物品、到期伏笔与套话密度，零冲突。
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {hardGuardIssues.map((iss) => (
                          <div
                            key={iss.id}
                            className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                              iss.severity === "blocking"
                                ? "border-rose-300 bg-rose-50 text-rose-800"
                                : iss.severity === "warning"
                                  ? "border-amber-200 bg-amber-50 text-amber-800"
                                  : "border-slate-200 bg-white text-slate-600"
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
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAudit()}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {busy ? "正在 7 维审查..." : "执行防吃书证据审稿"}
                  </button>

                  {chapter.audit_report ? (
                    <div className="space-y-3">
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                        <span className="font-semibold text-slate-900">总评：</span>
                        {chapter.audit_report.summary}
                      </div>

                      {chapter.audit_report.findings.length === 0 ? (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                          未发现设定冲突或逻辑漏洞，可直接进入「4 结算」。
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>点击卡片勾选待修问题</span>
                            <span>
                              已选 {selectedFindings.length} / {chapter.audit_report.findings.length}
                            </span>
                          </div>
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
                                    ? "border-indigo-300 bg-indigo-50/40"
                                    : "border-slate-200 bg-white opacity-70 hover:opacity-100"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                                    <span
                                      className={`flex h-4 w-4 items-center justify-center rounded border ${
                                        checked
                                          ? "border-indigo-600 bg-indigo-600 text-white"
                                          : "border-slate-300"
                                      }`}
                                    >
                                      {checked && <Check className="h-3 w-3" />}
                                    </span>
                                    {DIMENSION_LABEL[f.dimension] ?? f.dimension} · L{f.line_start}-L{f.line_end}
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                      f.severity === "blocking"
                                        ? "bg-red-100 text-red-700"
                                        : f.severity === "warning"
                                          ? "bg-amber-100 text-amber-800"
                                          : "bg-slate-100 text-slate-600"
                                    }`}
                                  >
                                    {f.severity === "blocking" ? "阻塞" : f.severity === "warning" ? "警告" : "建议"} ·{" "}
                                    {f.scope === "structural" ? "结构" : "局部"}
                                  </span>
                                </div>
                                <p className="mt-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-slate-600">
                                  「{f.quote}」
                                </p>
                                <p className="mt-1.5 text-slate-800">
                                  <span className="font-medium">冲突({f.conflict_ref})：</span>
                                  {f.reason}
                                </p>
                                <p className="mt-1 text-emerald-700">建议：{f.suggestion}</p>
                              </div>
                            );
                          })}
                        </>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs leading-relaxed text-slate-500">
                      写完草稿后点上方按钮，AI 会对照世界铁律、人物信息边界、道具数量与伏笔逐行出具证据报告。
                    </p>
                  )}
                </>
              )}

              {rightTab === "revise" && (
                <>
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-800">选择修订策略</label>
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
                            ? "border-indigo-500 bg-indigo-50/50"
                            : "border-slate-200 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <p className="text-xs font-semibold text-slate-900">{m.title}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">{m.desc}</p>
                      </button>
                    ))}
                  </div>

                  <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    当前已挂载 <span className="font-semibold text-slate-900">{selectedFindings.length}</span>{" "}
                    条审稿问题单
                  </p>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-800">附加改稿要求</label>
                    <textarea
                      rows={3}
                      value={reviseInstruction}
                      onChange={(e) => setReviseInstruction(e.target.value)}
                      placeholder="例如：把第二段试探改得更干脆，减少内心解说..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runReviseSSE()}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    {streamingRole === "reviser" ? "流式修订中..." : "执行流式修订"}
                  </button>
                </>
              )}

              {rightTab === "settle" && (
                <>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runSettle()}
                      className="flex-1 rounded-xl border border-slate-300 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {busy ? "抽取中..." : "1. 抽取增量 Diff"}
                    </button>
                    <button
                      type="button"
                      disabled={busy || !editableDiff}
                      onClick={() => void runCommit()}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-40"
                    >
                      <BookOpenCheck className="h-3.5 w-3.5" /> 2. 提交正史
                    </button>
                  </div>

                  {editableDiff && diffSel ? (
                    <div className="space-y-3 text-xs">
                      <div>
                        <label className="mb-1 block font-semibold text-slate-800">本章剧情摘要</label>
                        <textarea
                          rows={2}
                          value={editableDiff.chapter_summary}
                          onChange={(e) =>
                            setEditableDiff({ ...editableDiff, chapter_summary: e.target.value })
                          }
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 focus:border-indigo-500 focus:bg-white focus:outline-none"
                        />
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-800">变更审批清单</span>
                        <button
                          type="button"
                          onClick={() => {
                            if (!diffJsonMode) {
                              setRawDiffText(JSON.stringify(editableDiff, null, 2));
                              setRawDiffError("");
                            }
                            setDiffJsonMode((v) => !v);
                          }}
                          className="text-[11px] font-medium text-indigo-600 hover:underline"
                        >
                          {diffJsonMode ? "切回可视审批卡片" : "高级 JSON 编辑"}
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
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] focus:border-indigo-500 focus:outline-none"
                          />
                          {rawDiffError && <p className="mt-1 text-[11px] text-red-600">{rawDiffError}</p>}
                        </div>
                      ) : (
                        <div className="space-y-2">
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
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs leading-relaxed text-slate-500">
                      定稿后点「1. 抽取增量 Diff」，系统只从正文提取客观变化供你审批，再原子写入设定圣经与快照。
                    </p>
                  )}
                </>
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
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
      <p className="mb-1.5 text-[11px] font-semibold text-slate-500">{title}</p>
      <div className="space-y-1">
        {items.map((item, idx) => {
          const on = checkedMap[idx] !== false;
          return (
            <label key={idx} className="flex cursor-pointer items-start gap-2 rounded-lg px-1.5 py-1 hover:bg-white">
              <input
                type="checkbox"
                checked={on}
                onChange={() => onToggle(idx)}
                className="mt-0.5 accent-indigo-600"
              />
              <span className={on ? "text-slate-900" : "text-slate-400 line-through"}>{render(item)}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
