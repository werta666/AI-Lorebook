import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  Activity,
  Anchor,
  ArrowDownUp,
  ArrowLeftRight,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  GitFork,
  Layers,
  ListChecks,
  Loader2,
  PenTool,
  ShieldAlert,
  Sparkles,
  Zap,
} from "lucide-react";
import { api } from "../api/client";
import type {
  Chapter,
  ChapterPacingPoint,
  Character,
  PlotHook,
  Project,
  TimelineEvent,
  Volume,
  WorldRule,
} from "../api/types";
import { useAppStore } from "../store/useAppStore";
import { AutopilotModal } from "../components/AutopilotModal";
import { EmptyState } from "../components/EmptyState";
import { PacingCurvePanel } from "../components/PacingCurvePanel";

type ViewMode = "tree" | "outline" | "pacing";
type Direction = "TB" | "LR";
type ChapterFilter = "all" | "generated" | "pending";

type LogicSelection =
  | { kind: "volume"; item: Volume }
  | { kind: "chapter"; item: Chapter }
  | { kind: "timeline"; item: TimelineEvent }
  | { kind: "hook"; item: PlotHook };

function isChapterGenerated(ch: Chapter): boolean {
  return (
    ch.status === "committed" ||
    ch.status === "audited" ||
    ch.status === "drafted" ||
    (ch.word_count ?? 0) > 0 ||
    Boolean(ch.draft_content?.trim()) ||
    Boolean(ch.canon_content?.trim())
  );
}

function chapterBadge(ch: Chapter) {
  if (ch.status === "committed") {
    return {
      label: "已定稿",
      dot: "bg-emerald-500",
      pill: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
      border: "border-emerald-500/35",
      dashed: false,
    };
  }
  if (ch.status === "audited") {
    return {
      label: "已审校",
      dot: "bg-[var(--lb-ai)]",
      pill: "bg-[var(--lb-ai-soft)] text-[var(--lb-ai-ink)] border-[var(--lb-ai-border)]",
      border: "border-[var(--lb-ai-border)]",
      dashed: false,
    };
  }
  if (ch.status === "drafted" || (ch.word_count ?? 0) > 0) {
    return {
      label: "已生成",
      dot: "bg-amber-400",
      pill: "bg-amber-500/15 text-amber-400 border-amber-500/30",
      border: "border-amber-500/35",
      dashed: false,
    };
  }
  return {
    label: "待生成",
    dot: "bg-[var(--lb-ink-soft)]",
    pill: "bg-[var(--lb-elevated)] text-[var(--lb-ink-soft)] border-[var(--lb-border)]",
    border: "border-[var(--lb-border)]",
    dashed: true,
  };
}

type RootNodeData = {
  title: string;
  genre: string;
  ruleCount: number;
  committed: number;
  generated: number;
  total: number;
  totalWords: number;
  dir: Direction;
};

type VolumeNodeData = {
  vol: Volume;
  chapterCount: number;
  generatedCount: number;
  selected: boolean;
  dir: Direction;
};

type ChapterNodeData = {
  ch: Chapter;
  charNames: string[];
  targetWords: number;
  selected: boolean;
  dir: Direction;
};

type TimelineLeafData = {
  ev: TimelineEvent;
  selected: boolean;
  dir: Direction;
};

type HookLeafData = {
  hook: PlotHook;
  overdue: boolean;
  selected: boolean;
  dir: Direction;
};

function LogicRootNode({ data }: NodeProps<Node<RootNodeData>>) {
  const pct = data.total > 0 ? Math.round((data.generated / data.total) * 100) : 0;
  const commitPct = data.total > 0 ? Math.round((data.committed / data.total) * 100) : 0;
  return (
    <div className="lb-tactile-card relative w-[256px] overflow-hidden rounded-2xl border border-[var(--lb-ai-border)] bg-[var(--lb-surface)]">
      <div
        className="h-[3px] w-full"
        style={{ background: "linear-gradient(90deg, var(--lb-accent), var(--lb-ai))" }}
      />
      <Handle
        id="out"
        type="source"
        position={data.dir === "TB" ? Position.Bottom : Position.Right}
        className="!opacity-0"
      />
      <div className="p-4">
        <div className="flex items-center justify-between text-[10px]">
          <span className="inline-flex items-center gap-1 font-semibold text-[var(--lb-ai-ink)]">
            <BookOpen className="h-3 w-3" /> 作品逻辑根
          </span>
          <span className="rounded-full bg-[var(--lb-elevated)] px-2 py-0.5 text-[10px] text-[var(--lb-ink-muted)]">
            {data.genre || "长篇"}
          </span>
        </div>
        <div className="sf-serif mt-2 text-lg font-bold tracking-tight text-[var(--lb-ink)]">
          {data.title}
        </div>

        <div className="mt-3 space-y-1.5">
          <div className="sf-tabular flex justify-between text-[10px] text-[var(--lb-ink-muted)]">
            <span>全书推进 ({data.generated}/{data.total})</span>
            <span className="font-semibold text-[var(--lb-ink)]">{pct}%</span>
          </div>
          <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-[var(--lb-elevated)]">
            <div className="absolute inset-y-0 left-0 rounded-full bg-[var(--lb-ai)]/55" style={{ width: `${pct}%` }} />
            <div className="absolute inset-y-0 left-0 rounded-full bg-emerald-500" style={{ width: `${commitPct}%` }} />
          </div>
        </div>

        <div className="sf-tabular mt-3 grid grid-cols-3 divide-x divide-[var(--lb-border)] border-t border-[var(--lb-border)] pt-2.5 text-center">
          <div>
            <div className="text-xs font-bold text-[var(--lb-ink)]">{data.ruleCount}</div>
            <div className="text-[10px] font-medium text-[var(--lb-ink-muted)]">铁律</div>
          </div>
          <div>
            <div className="text-xs font-bold text-emerald-400">{data.committed}</div>
            <div className="text-[10px] font-medium text-[var(--lb-ink-muted)]">定稿</div>
          </div>
          <div>
            <div className="text-xs font-bold text-[var(--lb-accent)]">
              {(data.totalWords / 1000).toFixed(1)}k
            </div>
            <div className="text-[10px] font-medium text-[var(--lb-ink-muted)]">总字数</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function LogicVolumeNode({ data }: NodeProps<Node<VolumeNodeData>>) {
  const volPct = data.chapterCount > 0 ? Math.round((data.generatedCount / data.chapterCount) * 100) : 0;
  return (
    <div
      className={`lb-tactile-card relative w-[232px] overflow-hidden rounded-2xl border bg-[var(--lb-surface)] transition ${
        data.selected
          ? "border-[var(--lb-ai)] ring-2 ring-[var(--lb-ai-soft)]"
          : "border-[var(--lb-border-strong)]"
      }`}
    >
      <div className="absolute inset-y-0 left-0 w-[3px] bg-[var(--lb-ai)]" />
      <Handle
        id="in"
        type="target"
        position={data.dir === "TB" ? Position.Top : Position.Left}
        className="!opacity-0"
      />
      <Handle
        id="out"
        type="source"
        position={data.dir === "TB" ? Position.Bottom : Position.Right}
        className="!opacity-0"
      />
      <div className="p-3.5 pl-4">
        <div className="flex items-center justify-between gap-2 text-[10px]">
          <span className="sf-tabular inline-flex items-center gap-1 rounded-md bg-[var(--lb-ai-soft)] px-1.5 py-0.5 font-semibold text-[var(--lb-ai-ink)]">
            <Layers className="h-3 w-3" /> VOL.{String(data.vol.sort_order).padStart(2, "0")}
          </span>
          <span className="sf-tabular text-[var(--lb-ink-soft)]">
            {data.generatedCount}/{data.chapterCount} 章
          </span>
        </div>
        <div className="mt-1.5 text-[13px] font-bold text-[var(--lb-ink)]">{data.vol.title}</div>
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--lb-elevated)]">
          <div className="h-full rounded-full bg-[var(--lb-ai)]" style={{ width: `${volPct}%` }} />
        </div>
        {data.vol.irreversible_change && (
          <div className="lb-chip-rose mt-2 line-clamp-2 rounded-lg px-2 py-1 text-[10px] font-medium leading-snug">
            不可逆转折：{data.vol.irreversible_change}
          </div>
        )}
      </div>
    </div>
  );
}

function LogicChapterNode({ data }: NodeProps<Node<ChapterNodeData>>) {
  const { ch, charNames, targetWords, selected, dir } = data;
  const st = chapterBadge(ch);
  const topColor =
    ch.status === "committed"
      ? "#10b981"
      : isChapterGenerated(ch)
        ? "var(--lb-ai)"
        : "rgba(148,163,184,0.35)";
  const wordPct = targetWords > 0 ? Math.min(100, Math.round(((ch.word_count || 0) / targetWords) * 100)) : 0;

  return (
    <div
      className={`lb-tactile-card relative w-[236px] overflow-hidden rounded-2xl border bg-[var(--lb-surface)] transition ${
        st.dashed ? "border-dashed" : ""
      } ${selected ? "border-[var(--lb-ai)] ring-2 ring-[var(--lb-ai-soft)]" : st.border}`}
    >
      <div className="h-[2.5px] w-full" style={{ backgroundColor: topColor }} />
      <Handle
        id="in"
        type="target"
        position={dir === "TB" ? Position.Top : Position.Left}
        className="!opacity-0"
      />
      <Handle
        id="out"
        type="source"
        position={dir === "TB" ? Position.Bottom : Position.Right}
        className="!opacity-0"
      />
      <div className="p-3.5">
        <div className="flex items-center justify-between gap-1.5">
          <span className="sf-tabular rounded-md bg-[var(--lb-elevated)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--lb-ink)]">
            CH.{String(ch.chapter_number).padStart(2, "0")}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${st.pill}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} />
            {st.label}
          </span>
        </div>

        <div className="mt-1.5 text-[13px] font-bold leading-snug text-[var(--lb-ink)]">
          {ch.title}
        </div>

        <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--lb-ink-muted)]">
          {ch.summary || ch.outline || "暂无章纲说明"}
        </p>

        {charNames.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {charNames.slice(0, 3).map((nm) => (
              <span
                key={nm}
                className="rounded-md border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--lb-ink-muted)]"
              >
                {nm}
              </span>
            ))}
            {charNames.length > 3 && (
              <span className="px-1 py-0.5 text-[10px] text-[var(--lb-ink-soft)]">
                +{charNames.length - 3}
              </span>
            )}
          </div>
        )}

        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--lb-border)] pt-2 text-[10px] text-[var(--lb-ink-soft)]">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--lb-elevated)]">
            <div
              className="h-full rounded-full"
              style={{ width: `${wordPct}%`, backgroundColor: topColor }}
            />
          </div>
          <span className="sf-tabular shrink-0">{ch.word_count || 0} 字</span>
        </div>
      </div>
    </div>
  );
}

function LogicTimelineNode({ data }: NodeProps<Node<TimelineLeafData>>) {
  const { ev, selected, dir } = data;
  return (
    <div
      className={`lb-tactile-card relative w-[212px] overflow-hidden rounded-xl border bg-[var(--lb-surface)] p-3 pl-3.5 ${
        selected
          ? "border-[var(--lb-ai)] ring-2 ring-[var(--lb-ai-soft)]"
          : "border-teal-500/35"
      }`}
    >
      <div className="absolute inset-y-0 left-0 w-[3px] bg-teal-500" />
      <Handle
        id="in"
        type="target"
        position={dir === "TB" ? Position.Top : Position.Left}
        className="!opacity-0"
      />
      <Handle
        id="out"
        type="source"
        position={dir === "TB" ? Position.Bottom : Position.Right}
        className="!opacity-0"
      />
      <div className="flex items-center gap-1 text-[10px] font-semibold text-teal-400">
        <Clock className="h-3 w-3 shrink-0" />
        <span className="truncate">{ev.story_time || `事件 #${ev.sort_order}`}</span>
      </div>
      <div className="mt-1 text-xs font-semibold leading-snug text-[var(--lb-ink)]">{ev.title}</div>
    </div>
  );
}

function LogicHookNode({ data }: NodeProps<Node<HookLeafData>>) {
  const { hook, overdue, selected, dir } = data;
  const resolved = hook.status === "resolved" || hook.status === "已回收";
  const barCls = overdue ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div
      className={`lb-tactile-card relative w-[212px] overflow-hidden rounded-xl border bg-[var(--lb-surface)] p-3 pl-3.5 ${
        selected
          ? "border-[var(--lb-ai)] ring-2 ring-[var(--lb-ai-soft)]"
          : overdue
            ? "border-amber-500/50"
            : resolved
              ? "border-emerald-500/40"
              : "border-[var(--lb-border)]"
      }`}
    >
      <div className={`absolute inset-y-0 left-0 w-[3px] ${barCls}`} />
      <Handle
        id="in"
        type="target"
        position={dir === "TB" ? Position.Top : Position.Left}
        className="!opacity-0"
      />
      <div className="flex items-center justify-between gap-1 text-[10px]">
        <span
          className={`inline-flex items-center gap-1 font-semibold ${
            overdue ? "text-amber-400" : "text-emerald-400"
          }`}
        >
          <Anchor className="h-3 w-3" /> {resolved ? "伏笔已收" : "伏笔"}
        </span>
        <span className="sf-tabular rounded bg-[var(--lb-elevated)] px-1.5 py-0.5 text-[9px] text-[var(--lb-ink-soft)]">
          Ch.{hook.planted_chapter || 0} → Ch.{hook.expected_payoff_chapter || "?"}
        </span>
      </div>
      <div className="mt-1 text-xs font-semibold leading-snug text-[var(--lb-ink)]">{hook.title}</div>
      {overdue && (
        <div className="mt-1 text-[10px] font-medium text-amber-400">待推进 / 临近回收</div>
      )}
    </div>
  );
}

const logicNodeTypes = {
  root: LogicRootNode,
  volume: LogicVolumeNode,
  chapter: LogicChapterNode,
  timeline: LogicTimelineNode,
  hook: LogicHookNode,
};

export function LogicTreePage({ project }: { project: Project | null }) {
  const { uiTheme, setChapterId, setTab, notify, bibleVersion } = useAppStore();
  const [loading, setLoading] = useState(false);

  const [viewMode, setViewMode] = useState<ViewMode>("tree");
  const [direction, setDirection] = useState<Direction>("TB");
  const [chapterFilter, setChapterFilter] = useState<ChapterFilter>("all");
  const [showTimeline, setShowTimeline] = useState(true);
  const [showHooks, setShowHooks] = useState(true);

  const [volumes, setVolumes] = useState<Volume[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [hooks, setHooks] = useState<PlotHook[]>([]);
  const [chars, setChars] = useState<Character[]>([]);
  const [rules, setRules] = useState<WorldRule[]>([]);
  const [pacingPoints, setPacingPoints] = useState<ChapterPacingPoint[]>([]);

  const [selection, setSelection] = useState<LogicSelection | null>(null);
  const [autopilotOpen, setAutopilotOpen] = useState(false);
  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<Node>([]);
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const loadAll = useCallback(async () => {
    if (!project) return;
    setLoading(true);
    try {
      const [vs, cs, evs, hks, chs, rls, pac] = await Promise.all([
        api.listVolumes(project.id),
        api.listChapters(project.id),
        api.listTimeline(project.id),
        api.listHooks(project.id),
        api.listCharacters(project.id),
        api.listRules(project.id),
        api.getProjectPacing(project.id),
      ]);
      setVolumes((vs ?? []).slice().sort((a, b) => a.sort_order - b.sort_order));
      setChapters((cs ?? []).slice().sort((a, b) => a.chapter_number - b.chapter_number));
      setTimeline((evs ?? []).slice().sort((a, b) => a.sort_order - b.sort_order));
      setHooks(hks ?? []);
      setChars(chs ?? []);
      setRules(rls ?? []);
      setPacingPoints(pac ?? []);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setLoading(false);
    }
  }, [project?.id, notify]);

  useEffect(() => {
    setSelection(null);
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (bibleVersion > 0) void loadAll();
  }, [bibleVersion, loadAll]);

  const charMap = useMemo(() => {
    const m = new Map<string, Character>();
    chars.forEach((c) => m.set(c.id, c));
    return m;
  }, [chars]);

  const visibleChapters = useMemo(() => {
    return chapters.filter((c) => {
      if (chapterFilter === "generated") return isChapterGenerated(c);
      if (chapterFilter === "pending") return !isChapterGenerated(c);
      return true;
    });
  }, [chapters, chapterFilter]);

  const stats = useMemo(() => {
    const committed = chapters.filter((c) => c.status === "committed").length;
    const generated = chapters.filter((c) => isChapterGenerated(c)).length;
    const pending = Math.max(0, chapters.length - generated);
    const totalWords = chapters.reduce((s, c) => s + (c.word_count || 0), 0);
    return { committed, generated, pending, totalWords };
  }, [chapters]);

  const aiColor = uiTheme === "forest" ? "#1e8a6e" : uiTheme === "linen" ? "#0a59f7" : "#256ef4";
  const dotColor = uiTheme === "linen" ? "#c8d0dc" : "#2c323d";
  const maxChapterNum = chapters.reduce((m, c) => Math.max(m, c.chapter_number), 0);

  // Build hierarchical tree graph (Volumes -> Chapters -> Timeline / Hooks)
  useEffect(() => {
    if (!project) return;

    type Lane = { id: string; vol: Volume | null; chaps: Chapter[] };
    const lanes: Lane[] = volumes.map((v) => ({
      id: `vol-${v.id}`,
      vol: v,
      chaps: visibleChapters.filter((c) => c.volume_id === v.id),
    }));
    const orphanChaps = visibleChapters.filter(
      (c) => !c.volume_id || !volumes.some((v) => v.id === c.volume_id),
    );
    if (orphanChaps.length > 0 || lanes.length === 0) {
      lanes.push({ id: "vol-orphan", vol: null, chaps: orphanChaps });
    }

    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const selectedId = selection ? `${selection.kind}-${selection.item.id}` : "";

    const attachChapterLeafNodes = (
      ch: Chapter,
      chX: number,
      chY: number,
      slotOffset: { count: number },
    ) => {
      const chNodeId = `chapter-${ch.id}`;

      if (showTimeline) {
        const chEvents = timeline.filter((ev) => ev.chapter_id === ch.id);
        chEvents.forEach((ev) => {
          const evId = `timeline-${ev.id}`;
          const pos =
            direction === "TB"
              ? { x: chX + 10, y: chY + 215 + slotOffset.count * 100 }
              : { x: chX + 295, y: chY + slotOffset.count * 96 };
          slotOffset.count += 1;
          nodes.push({
            id: evId,
            type: "timeline",
            position: pos,
            data: { ev, selected: selectedId === evId, dir: direction },
          });
          edges.push({
            id: `e-${chNodeId}-${evId}`,
            source: chNodeId,
            target: evId,
            type: "smoothstep",
            style: { stroke: "#14b8a6", strokeWidth: 1.4, opacity: 0.8 },
            markerEnd: { type: MarkerType.ArrowClosed, width: 11, height: 11, color: "#14b8a6" },
          });
        });
      }

      if (showHooks) {
        const boundHookSet = new Set(ch.bound_entities?.hook_ids ?? []);
        const chHooks = hooks.filter(
          (h) => h.planted_chapter === ch.chapter_number || boundHookSet.has(h.id),
        );
        // Deduplicate per chapter and place cleanly
        const seen = new Set<string>();
        chHooks.forEach((hk) => {
          const hkNodeId = `hook-${hk.id}--${ch.id}`;
          if (seen.has(hkNodeId)) return;
          seen.add(hkNodeId);
          const overdue =
            (hk.status === "planted" || hk.status === "advanced") &&
            hk.expected_payoff_chapter > 0 &&
            maxChapterNum >= hk.expected_payoff_chapter;
          const pos =
            direction === "TB"
              ? { x: chX + 10, y: chY + 215 + slotOffset.count * 100 }
              : { x: chX + 295, y: chY + slotOffset.count * 96 };
          slotOffset.count += 1;
          nodes.push({
            id: hkNodeId,
            type: "hook",
            position: pos,
            data: {
              hook: hk,
              overdue,
              selected: selection?.kind === "hook" && selection.item.id === hk.id,
              dir: direction,
            },
          });
          edges.push({
            id: `e-${chNodeId}-${hkNodeId}`,
            source: chNodeId,
            target: hkNodeId,
            type: "smoothstep",
            style: {
              stroke: overdue ? "#f59e0b" : "#10b981",
              strokeWidth: 1.35,
              strokeDasharray: hk.planted_chapter === ch.chapter_number ? undefined : "4 3",
              opacity: 0.85,
            },
            markerEnd: {
              type: MarkerType.ArrowClosed,
              width: 10,
              height: 10,
              color: overdue ? "#f59e0b" : "#10b981",
            },
          });
        });
      }
    };

    if (direction === "TB") {
      const chW = 248;
      const laneGap = 48;
      const laneWidths = lanes.map((l) => Math.max(240, l.chaps.length * chW));
      const totalW =
        laneWidths.reduce((s, w) => s + w, 0) + Math.max(0, lanes.length - 1) * laneGap;

      nodes.push({
        id: "logic-root",
        type: "root",
        position: { x: totalW / 2 - 120, y: 0 },
        data: {
          title: project.title,
          genre: project.genre,
          ruleCount: rules.length,
          committed: stats.committed,
          generated: stats.generated,
          total: chapters.length,
          totalWords: stats.totalWords,
          dir: "TB",
        },
      });

      let cursorX = 0;
      lanes.forEach((lane, idx) => {
        const w = laneWidths[idx];
        const laneCenterX = cursorX + w / 2;
        let volSource = "logic-root";

        if (lane.vol) {
          const volId = `volume-${lane.vol.id}`;
          const genCount = lane.chaps.filter((c) => isChapterGenerated(c)).length;
          nodes.push({
            id: volId,
            type: "volume",
            position: { x: laneCenterX - 116, y: 230 },
            data: {
              vol: lane.vol,
              chapterCount: lane.chaps.length,
              generatedCount: genCount,
              selected: selectedId === volId,
              dir: "TB",
            },
          });
          edges.push({
            id: `e-root-${volId}`,
            source: "logic-root",
            target: volId,
            type: "smoothstep",
            style: { stroke: aiColor, strokeWidth: 1.6, opacity: 0.75 },
            markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: aiColor },
          });
          volSource = volId;
        }

        const chStartX = laneCenterX - (lane.chaps.length * chW) / 2;
        lane.chaps.forEach((ch, cIdx) => {
          const chX = chStartX + cIdx * chW + 10;
          const chY = lane.vol ? 410 : 230;
          const chNodeId = `chapter-${ch.id}`;
          const charNames = (ch.bound_entities?.character_ids ?? [])
            .map((id) => charMap.get(id)?.name)
            .filter(Boolean) as string[];

          nodes.push({
            id: chNodeId,
            type: "chapter",
            position: { x: chX, y: chY },
            data: { ch, charNames, targetWords: project.target_words || 3000, selected: selectedId === chNodeId, dir: "TB" },
          });

          const gen = isChapterGenerated(ch);
          edges.push({
            id: `e-${volSource}-${chNodeId}`,
            source: volSource,
            target: chNodeId,
            type: "smoothstep",
            style: {
              stroke: gen ? aiColor : "#68707d",
              strokeWidth: gen ? 1.5 : 1.15,
              strokeDasharray: gen ? undefined : "5 4",
              opacity: gen ? 0.85 : 0.55,
            },
            markerEnd: {
              type: MarkerType.ArrowClosed,
              width: 11,
              height: 11,
              color: gen ? aiColor : "#68707d",
            },
          });

          attachChapterLeafNodes(ch, chX, chY, { count: 0 });
        });

        cursorX += w + laneGap;
      });
    } else {
      // Left-to-right causal tree with per-chapter leaf-aware spacing
      const countLeaves = (ch: Chapter) => {
        let c = 0;
        if (showTimeline) c += timeline.filter((ev) => ev.chapter_id === ch.id).length;
        if (showHooks) {
          const boundHookSet = new Set(ch.bound_entities?.hook_ids ?? []);
          c += hooks.filter((h) => h.planted_chapter === ch.chapter_number || boundHookSet.has(h.id)).length;
        }
        return c;
      };
      let cursorY = 0;
      const laneCenters: number[] = [];

      lanes.forEach((lane) => {
        const chHeights = lane.chaps.map((ch) => Math.max(185, countLeaves(ch) * 102 + 28));
        const laneH = Math.max(165, chHeights.reduce((s, h) => s + h, 0));
        const laneCenterY = cursorY + laneH / 2 - 55;
        laneCenters.push(laneCenterY);
        let volSource = "logic-root";

        if (lane.vol) {
          const volId = `volume-${lane.vol.id}`;
          const genCount = lane.chaps.filter((c) => isChapterGenerated(c)).length;
          nodes.push({
            id: volId,
            type: "volume",
            position: { x: 300, y: laneCenterY },
            data: {
              vol: lane.vol,
              chapterCount: lane.chaps.length,
              generatedCount: genCount,
              selected: selectedId === volId,
              dir: "LR",
            },
          });
          edges.push({
            id: `e-root-${volId}`,
            source: "logic-root",
            target: volId,
            type: "smoothstep",
            style: { stroke: aiColor, strokeWidth: 1.6, opacity: 0.75 },
            markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: aiColor },
          });
          volSource = volId;
        }

        let chCursorY = cursorY;
        lane.chaps.forEach((ch, cIdx) => {
          const chX = lane.vol ? 590 : 320;
          const chY = chCursorY;
          chCursorY += chHeights[cIdx];
          const chNodeId = `chapter-${ch.id}`;
          const charNames = (ch.bound_entities?.character_ids ?? [])
            .map((id) => charMap.get(id)?.name)
            .filter(Boolean) as string[];

          nodes.push({
            id: chNodeId,
            type: "chapter",
            position: { x: chX, y: chY },
            data: { ch, charNames, targetWords: project.target_words || 3000, selected: selectedId === chNodeId, dir: "LR" },
          });

          const gen = isChapterGenerated(ch);
          edges.push({
            id: `e-${volSource}-${chNodeId}`,
            source: volSource,
            target: chNodeId,
            type: "smoothstep",
            style: {
              stroke: gen ? aiColor : "#68707d",
              strokeWidth: gen ? 1.5 : 1.15,
              strokeDasharray: gen ? undefined : "5 4",
              opacity: gen ? 0.85 : 0.55,
            },
            markerEnd: {
              type: MarkerType.ArrowClosed,
              width: 11,
              height: 11,
              color: gen ? aiColor : "#68707d",
            },
          });

          attachChapterLeafNodes(ch, chX, chY, { count: 0 });
        });

        cursorY += laneH + 40;
      });

      const rootY = cursorY > 0 ? cursorY / 2 - 70 : 0;
      nodes.unshift({
        id: "logic-root",
        type: "root",
        position: { x: 0, y: rootY },
        data: {
          title: project.title,
          genre: project.genre,
          ruleCount: rules.length,
          committed: stats.committed,
          generated: stats.generated,
          total: chapters.length,
          totalWords: stats.totalWords,
          dir: "LR",
        },
      });
    }

    // Add causal timeline-to-timeline edges when both exist in canvas
    if (showTimeline) {
      const nodeIdSet = new Set(nodes.map((n) => n.id));
      timeline.forEach((ev) => {
        if (ev.causal_parent_id) {
          const sId = `timeline-${ev.causal_parent_id}`;
          const tId = `timeline-${ev.id}`;
          if (nodeIdSet.has(sId) && nodeIdSet.has(tId)) {
            edges.push({
              id: `e-causal-${ev.id}`,
              source: sId,
              target: tId,
              type: "smoothstep",
              style: { stroke: "#14b8a6", strokeWidth: 1.4, strokeDasharray: "4 3" },
              markerEnd: { type: MarkerType.ArrowClosed, width: 10, height: 10, color: "#14b8a6" },
            });
          }
        }
      });
    }

    setRfNodes(nodes);
    setRfEdges(edges);
  }, [
    project,
    volumes,
    visibleChapters,
    chapters.length,
    timeline,
    hooks,
    rules.length,
    stats.committed,
    stats.generated,
    stats.totalWords,
    direction,
    showTimeline,
    showHooks,
    selection,
    charMap,
    aiColor,
    maxChapterNum,
    setRfNodes,
    setRfEdges,
  ]);

  if (!project) {
    return (
      <div className="p-6">
        <EmptyState title="未选择作品" desc="请先在「作品书架」创建或选定一部作品。" />
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-3rem)] min-h-[640px] flex-col bg-[var(--lb-bg)]">
      {/* Top HarmonyOS Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--lb-border)] bg-[var(--lb-surface)] px-5 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-1">
            <button
              type="button"
              onClick={() => setViewMode("tree")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
                viewMode === "tree"
                  ? "bg-[var(--lb-surface)] text-[var(--lb-ai-ink)] shadow-xs"
                  : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
              }`}
            >
              <GitFork className="h-3.5 w-3.5" /> 逻辑树画布
            </button>
            <button
              type="button"
              onClick={() => setViewMode("outline")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
                viewMode === "outline"
                  ? "bg-[var(--lb-surface)] text-[var(--lb-ai-ink)] shadow-xs"
                  : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
              }`}
            >
              <ListChecks className="h-3.5 w-3.5" /> 因果脉络表
            </button>
            <button
              type="button"
              onClick={() => setViewMode("pacing")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
                viewMode === "pacing"
                  ? "bg-[var(--lb-surface)] text-[var(--lb-ai-ink)] shadow-xs"
                  : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
              }`}
            >
              <Activity className="h-3.5 w-3.5" /> 节奏心电图
            </button>
          </div>

          <div className="inline-flex items-center rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-1">
            {(
              [
                ["all", `全部 (${chapters.length})`],
                ["generated", `已生成 (${stats.generated})`],
                ["pending", `待生成 (${stats.pending})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setChapterFilter(k)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  chapterFilter === k
                    ? "bg-[var(--lb-ai)] text-white"
                    : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {viewMode === "tree" && (
            <>
              <button
                type="button"
                onClick={() => setDirection((d) => (d === "TB" ? "LR" : "TB"))}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]"
              >
                {direction === "TB" ? (
                  <>
                    <ArrowDownUp className="h-3.5 w-3.5 text-[var(--lb-ai)]" /> 纵向逻辑树
                  </>
                ) : (
                  <>
                    <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--lb-ai)]" /> 横向因果流
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowTimeline((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                  showTimeline
                    ? "lb-chip-teal"
                    : "border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                }`}
              >
                <Clock className="h-3.5 w-3.5" /> 时间线
              </button>

              <button
                type="button"
                onClick={() => setShowHooks((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                  showHooks
                    ? "lb-chip-green"
                    : "border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                }`}
              >
                <Anchor className="h-3.5 w-3.5" /> 伏笔链
              </button>
            </>
          )}
        </div>

        <div className="sf-tabular flex items-center gap-3 text-xs text-[var(--lb-ink-muted)]">
          <button
            type="button"
            onClick={() => setAutopilotOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--lb-ai)] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[var(--lb-ai-hover)]"
          >
            <Zap className="h-3.5 w-3.5" /> 批量连写待生成章节
          </button>
          <span className="inline-flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            已定稿 {stats.committed}
          </span>
          <span>·</span>
          <span className="inline-flex items-center gap-1">
            <FileText className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
            已生成 {stats.generated}
          </span>
          <span>·</span>
          <span>累计 {stats.totalWords.toLocaleString()} 字</span>
        </div>
      </div>

      {/* Main Split Area */}
      <div className="flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          {loading ? (
            <div className="flex h-full items-center justify-center text-sm text-[var(--lb-ink-muted)]">
              <Loader2 className="mr-2 h-5 w-5 animate-spin text-[var(--lb-ai)]" />
              正在构建全书逻辑树...
            </div>
          ) : viewMode === "tree" ? (
            <div className="lb-dot-canvas h-full w-full bg-[var(--lb-bg)]">
              <ReactFlow
                nodes={rfNodes}
                edges={rfEdges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                nodeTypes={logicNodeTypes}
                onNodeClick={(_ev, node) => {
                  const data = node.data as Record<string, unknown>;
                  if (node.type === "volume" && data.vol) {
                    setSelection({ kind: "volume", item: data.vol as Volume });
                  } else if (node.type === "chapter" && data.ch) {
                    setSelection({ kind: "chapter", item: data.ch as Chapter });
                  } else if (node.type === "timeline" && data.ev) {
                    setSelection({ kind: "timeline", item: data.ev as TimelineEvent });
                  } else if (node.type === "hook" && data.hook) {
                    setSelection({ kind: "hook", item: data.hook as PlotHook });
                  }
                }}
                onPaneClick={() => setSelection(null)}
                fitView
                fitViewOptions={{ padding: 0.16, maxZoom: 1.08 }}
                minZoom={0.2}
                maxZoom={1.8}
                proOptions={{ hideAttribution: true }}
              >
                <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color={dotColor} />
                <Controls showInteractive={false} />
                <MiniMap
                  pannable
                  zoomable
                  nodeColor={(n) => {
                    if (n.type === "root" || n.type === "volume") return aiColor;
                    if (n.type === "timeline") return "#14b8a6";
                    if (n.type === "hook") return "#10b981";
                    const ch = (n.data as ChapterNodeData | undefined)?.ch;
                    return ch && isChapterGenerated(ch) ? aiColor : "#68707d";
                  }}
                />
              </ReactFlow>

              <div className="pointer-events-none absolute bottom-3 left-14 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)]/92 px-3 py-1.5 text-[11px] text-[var(--lb-ink-muted)] backdrop-blur-md">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" /> 已定稿
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--lb-ai)]" /> 草稿/已审校
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--lb-ink-soft)]" /> 虚线=待生成
                </span>
                <span className="text-[var(--lb-ink-soft)]">· 点击任意节点查看详情并直达写作台</span>
              </div>
            </div>
          ) : viewMode === "pacing" ? (
            <PacingCurvePanel
              points={pacingPoints}
              loading={loading}
              onJumpToChapter={(cid) => {
                setChapterId(cid);
                setTab("studio");
              }}
            />
          ) : (
            /* Causal Outline Table Mode */
            <div className="h-full overflow-y-auto p-6 space-y-5">
              <div className="rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--lb-ink)]">
                  <ShieldAlert className="h-4 w-4 text-rose-400" />
                  核心铁律约束 ({rules.filter((r) => r.priority === 1).length} 条 P1)
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {rules
                    .filter((r) => r.priority === 1)
                    .map((r) => (
                      <span
                        key={r.id}
                        className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-300"
                      >
                        {r.title}
                      </span>
                    ))}
                </div>
              </div>

              {volumes.map((v) => {
                const vChaps = visibleChapters.filter((c) => c.volume_id === v.id);
                return (
                  <div
                    key={v.id}
                    className="rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--lb-border)] pb-3">
                      <div>
                        <span className="text-xs font-semibold text-[var(--lb-ai-ink)]">
                          第 {v.sort_order} 卷
                        </span>
                        <h3 className="text-base font-bold text-[var(--lb-ink)]">{v.title}</h3>
                      </div>
                      {v.irreversible_change && (
                        <span className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-300">
                          卷末转折：{v.irreversible_change}
                        </span>
                      )}
                    </div>

                    <div className="space-y-2.5 pl-4 border-l-2 border-[var(--lb-border-strong)]">
                      {vChaps.map((ch) => {
                        const st = chapterBadge(ch);
                        const chHooks = hooks.filter(
                          (h) =>
                            h.planted_chapter === ch.chapter_number ||
                            ch.bound_entities?.hook_ids?.includes(h.id),
                        );
                        return (
                          <div
                            key={ch.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3.5"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="sf-tabular text-xs font-bold text-[var(--lb-ink)]">
                                  第{ch.chapter_number}章 · {ch.title}
                                </span>
                                <span className={`rounded-full border px-2 py-0.5 text-[10px] ${st.pill}`}>
                                  {st.label}
                                </span>
                                <span className="sf-tabular text-[11px] text-[var(--lb-ink-soft)]">
                                  {ch.word_count || 0} 字
                                </span>
                              </div>
                              <p className="text-xs text-[var(--lb-ink-muted)]">
                                {ch.summary || ch.outline || "暂无细纲"}
                              </p>
                              {chHooks.length > 0 && (
                                <div className="flex flex-wrap gap-1 pt-1">
                                  {chHooks.map((h) => (
                                    <span
                                      key={h.id}
                                      className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-400"
                                    >
                                      伏笔：{h.title}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                setChapterId(ch.id);
                                setTab("studio");
                              }}
                              className="inline-flex items-center gap-1 rounded-xl bg-[var(--lb-ai)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--lb-ai-hover)]"
                            >
                              <PenTool className="h-3 w-3" /> 写作台
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Inspector Drawer */}
        <aside className="w-80 shrink-0 overflow-y-auto border-l border-[var(--lb-border)] bg-[var(--lb-surface)] p-4">
          {!selection ? (
            <div className="flex h-full flex-col items-center justify-center text-center px-3">
              <Sparkles className="h-7 w-7 text-[var(--lb-ai)] mb-2 opacity-80" />
              <div className="text-xs font-semibold text-[var(--lb-ink)]">点击逻辑树节点查看详情</div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--lb-ink-soft)]">
                可直观查看全书从分卷、章节、时间线到伏笔的因果推进链，分辨哪些章节已定稿、哪些尚待生成。
              </p>
            </div>
          ) : selection.kind === "chapter" ? (
            <div className="space-y-4 text-xs">
              <div>
                <div className="flex items-center justify-between">
                  <span className="sf-tabular font-semibold text-[var(--lb-ai-ink)]">
                    第 {selection.item.chapter_number} 章
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] ${chapterBadge(selection.item).pill}`}
                  >
                    {chapterBadge(selection.item).label}
                  </span>
                </div>
                <h3 className="sf-serif mt-1 text-base font-bold text-[var(--lb-ink)]">
                  {selection.item.title}
                </h3>
                <p className="sf-tabular mt-0.5 text-[11px] text-[var(--lb-ink-soft)]">
                  当前字数：{selection.item.word_count || 0} 字
                </p>
              </div>

              <div className="space-y-2 border-t border-[var(--lb-border)] pt-3">
                <div className="text-[11px] font-semibold text-[var(--lb-ink-muted)]">章节细纲</div>
                <p className="leading-relaxed text-[var(--lb-ink)]">
                  {selection.item.outline || "尚未填写细纲"}
                </p>
              </div>

              {selection.item.summary && (
                <div className="space-y-1 border-t border-[var(--lb-border)] pt-3">
                  <div className="text-[11px] font-semibold text-emerald-400">正史摘要</div>
                  <p className="leading-relaxed text-[var(--lb-ink-muted)]">{selection.item.summary}</p>
                </div>
              )}

              <div className="space-y-2 border-t border-[var(--lb-border)] pt-3">
                <div className="text-[11px] font-semibold text-[var(--lb-ink-muted)]">绑定角色</div>
                <div className="flex flex-wrap gap-1">
                  {(selection.item.bound_entities?.character_ids ?? []).map((cid) => (
                    <span
                      key={cid}
                      className="rounded-md bg-[var(--lb-ai-soft)] px-2 py-0.5 text-[11px] text-[var(--lb-ai-ink)]"
                    >
                      {charMap.get(cid)?.name ?? cid}
                    </span>
                  ))}
                  {(selection.item.bound_entities?.character_ids?.length ?? 0) === 0 && (
                    <span className="text-[var(--lb-ink-soft)]">暂无绑定</span>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-2 border-t border-[var(--lb-border)] pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setChapterId(selection.item.id);
                    setTab("studio");
                  }}
                  className="w-full rounded-xl bg-[var(--lb-ai)] py-2 font-medium text-white hover:bg-[var(--lb-ai-hover)]"
                >
                  进入沉浸写作台 →
                </button>
                <button
                  type="button"
                  onClick={() => setTab("outline")}
                  className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] py-2 font-medium text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]"
                >
                  编辑切片绑定与细纲
                </button>
              </div>
            </div>
          ) : selection.kind === "volume" ? (
            <div className="space-y-3 text-xs">
              <span className="text-[11px] font-semibold text-[var(--lb-ai-ink)]">
                第 {selection.item.sort_order} 卷
              </span>
              <h3 className="sf-serif text-base font-bold text-[var(--lb-ink)]">
                {selection.item.title}
              </h3>
              {selection.item.summary && (
                <p className="leading-relaxed text-[var(--lb-ink-muted)]">{selection.item.summary}</p>
              )}
              {selection.item.irreversible_change && (
                <div className="border-l-2 border-rose-500 pl-2.5 text-[var(--lb-ink-muted)]">
                  <div className="font-semibold text-rose-400">本卷不可逆转折</div>
                  <p className="mt-0.5">{selection.item.irreversible_change}</p>
                </div>
              )}
            </div>
          ) : selection.kind === "timeline" ? (
            <div className="space-y-3 text-xs">
              <span className="text-[11px] font-semibold text-teal-400">
                {selection.item.story_time}
              </span>
              <h3 className="text-base font-bold text-[var(--lb-ink)]">{selection.item.title}</h3>
              <p className="leading-relaxed text-[var(--lb-ink-muted)]">
                {selection.item.description || "暂无事件描述"}
              </p>
              {selection.item.location && (
                <div className="text-[var(--lb-ink-soft)]">地点：{selection.item.location}</div>
              )}
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <span className="text-[11px] font-semibold text-emerald-400">
                伏笔追踪 · {selection.item.status}
              </span>
              <h3 className="text-base font-bold text-[var(--lb-ink)]">{selection.item.title}</h3>
              <p className="leading-relaxed text-[var(--lb-ink-muted)]">{selection.item.premise}</p>
              <div className="sf-tabular text-[var(--lb-ink-soft)]">
                埋设：第 {selection.item.planted_chapter || 0} 章 · 预期回收：第{" "}
                {selection.item.expected_payoff_chapter || "?"} 章
              </div>
              {selection.item.notes && (
                <p className="border-t border-[var(--lb-border)] pt-2 text-[var(--lb-ink-soft)]">
                  {selection.item.notes}
                </p>
              )}
            </div>
          )}
        </aside>
      </div>
      <AutopilotModal
        open={autopilotOpen}
        onClose={() => setAutopilotOpen(false)}
        project={project}
        chapters={chapters}
        defaultVolumeId={volumes[0]?.id ?? ""}
        onCompleted={loadAll}
      />
    </div>
  );
}
