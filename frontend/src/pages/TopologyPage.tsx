import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Handle,
  Position,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  useNodesState,
  useEdgesState,
  ConnectionMode,
  MarkerType,
  type Node,
  type Edge,
  type NodeProps,
  type EdgeProps,
  type Connection,
  type ReactFlowInstance,
} from "@xyflow/react";
import {
  Anchor,
  ArrowRight,
  Clock,
  Compass,
  Crosshair,
  GitBranch,
  Grid3X3,
  Layers,
  ListFilter,
  Loader2,
  Network,
  Package,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Users,
} from "lucide-react";
import { api } from "../api/client";
import type { EntityType, Project, TopologyEdge, TopologyGraph, TopologyNode } from "../api/types";
import { useAppStore } from "../store/useAppStore";
import { EmptyState } from "../components/EmptyState";

type ViewMode = "canvas" | "matrix" | "list";
type LayoutMode = "layered" | "radial" | "focus";

interface TypeStyle {
  label: string;
  accent: string;
  bandBg: string;
  badgeBg: string;
  badgeText: string;
  border: string;
  minimapColor: string;
  icon: typeof Users;
}

const TYPE_META: Record<EntityType, TypeStyle> = {
  character: {
    label: "人物",
    accent: "#256ef4",
    bandBg: "bg-[var(--lb-ai)]",
    badgeBg: "lb-chip-blue",
    badgeText: "",
    border: "border-[var(--lb-chip-blue-border)]",
    minimapColor: "#256ef4",
    icon: Users,
  },
  item: {
    label: "物品",
    accent: "#d97706",
    bandBg: "bg-amber-500",
    badgeBg: "lb-chip-amber",
    badgeText: "",
    border: "border-[var(--lb-chip-amber-border)]",
    minimapColor: "#d97706",
    icon: Package,
  },
  skill: {
    label: "技能",
    accent: "#0284c7",
    bandBg: "bg-sky-500",
    badgeBg: "lb-chip-blue",
    badgeText: "",
    border: "border-[var(--lb-chip-blue-border)]",
    minimapColor: "#0284c7",
    icon: Sparkles,
  },
  hook: {
    label: "伏笔",
    accent: "#10b981",
    bandBg: "bg-emerald-500",
    badgeBg: "lb-chip-green",
    badgeText: "",
    border: "border-[var(--lb-chip-green-border)]",
    minimapColor: "#10b981",
    icon: Anchor,
  },
  timeline: {
    label: "时间线",
    accent: "#14b8a6",
    bandBg: "bg-teal-500",
    badgeBg: "lb-chip-teal",
    badgeText: "",
    border: "border-[var(--lb-chip-teal-border)]",
    minimapColor: "#14b8a6",
    icon: Clock,
  },
};

function localizeLoreText(raw: string): string {
  if (!raw) return "";
  const dict: Record<string, string> = {
    protagonist: "主角",
    antagonist: "反派",
    supporting: "重要配角",
    minor: "次要角色",
    alive: "活跃",
    active: "生效中",
    event: "时间节点",
    missing: "失踪",
    injured: "重伤",
    dead: "已故",
    intact: "完好",
    consumed: "已消耗",
    destroyed: "已损毁",
    lost: "遗失",
    seed: "构思种子",
    planted: "已埋设",
    advanced: "推进中",
    resolved: "已回收",
    superseded: "已废弃",
    immediate: "即时伏笔",
    "near-term": "近期伏笔",
    "mid-arc": "中卷伏笔",
    "slow-burn": "长线伏笔",
    endgame: "终局伏笔",
  };
  let out = raw;
  for (const [k, v] of Object.entries(dict)) {
    out = out.replace(new RegExp(`\\b${k}\\b`, "gi"), v);
  }
  return out;
}

const TYPE_ORDER: EntityType[] = ["character", "item", "skill", "hook", "timeline"];

type LoreNodeData = {
  raw: TopologyNode;
  degree: number;
  isSelected: boolean;
  isDimmed: boolean;
};

type LoreEdgeData = {
  raw: TopologyEdge;
  showLabel: boolean;
  highlighted: boolean;
  dimmed: boolean;
};

function statusDotClass(status: string): string {
  const s = (status || "").toLowerCase();
  if (["dead", "destroyed", "resolved", "已死亡", "已损毁", "已回收"].includes(s)) {
    return "bg-rose-400";
  }
  if (["missing", "injured", "advanced", "失踪", "重伤", "推进中"].includes(s)) {
    return "bg-amber-400";
  }
  return "bg-emerald-500";
}

function LoreNodeCard({ data }: NodeProps<Node<LoreNodeData>>) {
  const { raw, degree, isSelected, isDimmed } = data;
  const meta = TYPE_META[raw.type] ?? TYPE_META.character;
  const Icon = meta.icon;
  const subText = localizeLoreText(raw.subtitle || "");
  const statusText = localizeLoreText(raw.status || "");
  const monogram = raw.label ? raw.label.slice(0, 1) : "典";

  return (
    <div
      className={`lb-tactile-card group relative w-[224px] overflow-hidden rounded-2xl border bg-[var(--lb-surface)] transition-all duration-150 ${
        isSelected
          ? "border-[var(--lb-ai)] ring-2 ring-[var(--lb-ai-soft)]"
          : "border-[var(--lb-border-strong)] hover:border-[var(--lb-ai-border)]"
      } ${isDimmed ? "opacity-25" : "opacity-100"}`}
    >
      <div
        className="h-[2.5px] w-full opacity-90"
        style={{ background: `linear-gradient(90deg, ${meta.accent}, transparent)` }}
      />

      <Handle
        id="top"
        type="source"
        position={Position.Top}
        className="!h-2 !w-2 !border-[var(--lb-surface)] !bg-[var(--lb-ai)] !opacity-0 transition-opacity group-hover:!opacity-100"
      />
      <Handle
        id="right"
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-[var(--lb-surface)] !bg-[var(--lb-ai)] !opacity-0 transition-opacity group-hover:!opacity-100"
      />
      <Handle
        id="bottom"
        type="source"
        position={Position.Bottom}
        className="!h-2 !w-2 !border-[var(--lb-surface)] !bg-[var(--lb-ai)] !opacity-0 transition-opacity group-hover:!opacity-100"
      />
      <Handle
        id="left"
        type="source"
        position={Position.Left}
        className="!h-2 !w-2 !border-[var(--lb-surface)] !bg-[var(--lb-ai)] !opacity-0 transition-opacity group-hover:!opacity-100"
      />

      <div className="p-3">
        <div className="flex items-start gap-2.5">
          <div
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${meta.border} ${meta.badgeBg} ${meta.badgeText} text-xs font-bold`}
          >
            {raw.type === "character" ? monogram : <Icon className="h-4 w-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1.5">
              <span className={`text-[10px] font-semibold ${meta.badgeText}`}>
                {meta.label}
              </span>
              <span className="sf-tabular inline-flex items-center gap-1 rounded-full bg-[var(--lb-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--lb-ink-muted)]">
                {degree} 关联
              </span>
            </div>
            <div className="mt-0.5 truncate text-[13px] font-bold text-[var(--lb-ink)]">
              {raw.label}
            </div>
          </div>
        </div>

        {(subText || statusText) && (
          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--lb-border)] pt-2 text-[11px]">
            <span className="truncate text-[var(--lb-ink-muted)]">{subText || "已收录设定"}</span>
            {statusText && (
              <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-[var(--lb-ink-soft)]">
                <span className={`h-1.5 w-1.5 rounded-full ${statusDotClass(raw.status)}`} />
                {statusText}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function LoreEdgeLine({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}: EdgeProps<Edge<LoreEdgeData>>) {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const raw = data?.raw;
  const inferred = raw?.inferred ?? true;
  const strength = raw?.strength ?? 3;
  const highlighted = data?.highlighted ?? false;
  const dimmed = data?.dimmed ?? false;
  const showLabel = data?.showLabel ?? false;

  const stroke = highlighted
    ? "var(--lb-ai)"
    : inferred
      ? "#68707d"
      : "var(--lb-ai)";

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke,
          strokeWidth: highlighted ? Math.max(2, strength * 0.6) : inferred ? 1.25 : 1.75,
          strokeDasharray: inferred ? "5 4" : undefined,
          opacity: dimmed ? 0.16 : highlighted ? 0.95 : inferred ? 0.55 : 0.85,
          transition: "opacity 150ms ease, stroke-width 150ms ease",
        }}
      />
      {showLabel && raw?.label && !dimmed && (
        <EdgeLabelRenderer>
          <div
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: "none",
            }}
            className={`absolute whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10px] font-medium shadow-xs ${
              highlighted
                ? "border-[var(--lb-ai)] bg-[var(--lb-ai)] text-white"
                : inferred
                  ? "border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)]"
                  : "border-[var(--lb-ai-border)] bg-[var(--lb-surface)] text-[var(--lb-ai-ink)]"
            }`}
          >
            {raw.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const nodeTypes = { loreNode: LoreNodeCard };
const edgeTypes = { loreEdge: LoreEdgeLine };

function computePositions(
  nodes: TopologyNode[],
  edges: TopologyEdge[],
  mode: LayoutMode,
  focusId: string | null,
): Record<string, { x: number; y: number }> {
  const pos: Record<string, { x: number; y: number }> = {};
  if (nodes.length === 0) return pos;

  if (mode === "layered") {
    const colGap = 272;
    const rowGap = 128;
    TYPE_ORDER.forEach((type, colIdx) => {
      const group = nodes.filter((n) => n.type === type);
      const startY = -((group.length - 1) * rowGap) / 2;
      group.forEach((n, rowIdx) => {
        pos[n.id] = {
          x: colIdx * colGap,
          y: startY + rowIdx * rowGap,
        };
      });
    });
    return pos;
  }

  if (mode === "focus") {
    const centerId =
      (focusId && nodes.some((n) => n.id === focusId) && focusId) ||
      nodes.find((n) => n.type === "character")?.id ||
      nodes[0].id;

    pos[centerId] = { x: 0, y: 0 };

    const neighborIds = new Set<string>();
    edges.forEach((e) => {
      if (e.source_id === centerId) neighborIds.add(e.target_id);
      if (e.target_id === centerId) neighborIds.add(e.source_id);
    });

    const ring1 = nodes.filter((n) => n.id !== centerId && neighborIds.has(n.id));
    const ring2 = nodes.filter((n) => n.id !== centerId && !neighborIds.has(n.id));

    const r1 = Math.max(320, ring1.length * 44);
    ring1.forEach((n, idx) => {
      const angle = (idx / Math.max(1, ring1.length)) * Math.PI * 2 - Math.PI / 2;
      pos[n.id] = { x: Math.cos(angle) * r1, y: Math.sin(angle) * r1 };
    });

    const r2 = Math.max(r1 + 260, ring2.length * 42);
    ring2.forEach((n, idx) => {
      const angle = (idx / Math.max(1, ring2.length)) * Math.PI * 2 - Math.PI / 3;
      pos[n.id] = { x: Math.cos(angle) * r2, y: Math.sin(angle) * r2 };
    });
    return pos;
  }

  // radial: inner ring characters, middle ring items+skills, outer ring hooks+timeline
  const ringA = nodes.filter((n) => n.type === "character");
  const ringB = nodes.filter((n) => n.type === "item" || n.type === "skill");
  const ringC = nodes.filter((n) => n.type === "hook" || n.type === "timeline");

  const placeRing = (list: TopologyNode[], minRadius: number, phaseOffset: number) => {
    if (list.length === 0) return;
    if (list.length === 1 && minRadius === 260) {
      pos[list[0].id] = { x: 0, y: 0 };
      return;
    }
    // Guarantee at least ~235px arc spacing between card centers
    const r = Math.max(minRadius, (list.length * 235) / (Math.PI * 2));
    list.forEach((n, idx) => {
      const angle = phaseOffset + (idx / list.length) * Math.PI * 2;
      pos[n.id] = {
        x: Math.cos(angle) * r,
        y: Math.sin(angle) * r,
      };
    });
  };

  placeRing(ringA, 260, -Math.PI / 2);
  placeRing(ringB, 520, -Math.PI / 6);
  placeRing(ringC, 780, Math.PI / 10);
  return pos;
}

export function TopologyPage({ project }: { project: Project | null }) {
  const { notify, uiTheme, bibleVersion } = useAppStore();
  const currentProjectId = project?.id ?? "";
  const aiColor = uiTheme === "forest" ? "#1e8a6e" : uiTheme === "linen" ? "#0a59f7" : "#256ef4";
  const dotColor = uiTheme === "linen" ? "#b8c2cf" : "#303642";
  const rfInstanceRef = useRef<ReactFlowInstance<Node<LoreNodeData>, Edge<LoreEdgeData>> | null>(null);
  const autoFittedKeyRef = useRef("");

  const [graph, setGraph] = useState<TopologyGraph>({ nodes: [], edges: [] });
  const [loading, setLoading] = useState(false);
  const [mining, setMining] = useState(false);

  const [viewMode, setViewMode] = useState<ViewMode>("canvas");
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("layered");
  const [typeFilter, setTypeFilter] = useState<EntityType | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showAllLabels, setShowAllLabels] = useState(false);
  const [showInferred, setShowInferred] = useState(false);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [egoFocusOnly, setEgoFocusOnly] = useState(false);
  const [listFilter, setListFilter] = useState<"all" | "explicit" | "inferred">("all");

  // New explicit edge form state
  const [sourceId, setSourceId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [edgeLabel, setEdgeLabel] = useState("");
  const [edgeStrength, setEdgeStrength] = useState(3);
  const [edgeNotes, setEdgeNotes] = useState("");
  const [savingEdge, setSavingEdge] = useState(false);

  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<Node<LoreNodeData>>([]);
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState<Edge<LoreEdgeData>>([]);

  const loadGraph = useCallback(async () => {
    if (!currentProjectId) {
      setGraph({ nodes: [], edges: [] });
      return;
    }
    setLoading(true);
    try {
      const data = await api.getTopology(currentProjectId);
      setGraph({
        nodes: data.nodes ?? [],
        edges: data.edges ?? [],
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载关系拓扑失败", "error");
    } finally {
      setLoading(false);
    }
  }, [currentProjectId, notify]);

  useEffect(() => {
    setSelectedNodeId(null);
    setEgoFocusOnly(false);
    loadGraph();
  }, [loadGraph]);

  useEffect(() => {
    if (!selectedNodeId) setEgoFocusOnly(false);
  }, [selectedNodeId]);

  useEffect(() => {
    if (bibleVersion > 0) void loadGraph();
  }, [bibleVersion, loadGraph]);

  const nodeMap = useMemo(() => {
    const map = new Map<string, TopologyNode>();
    graph.nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [graph.nodes]);

  const degreeMap = useMemo(() => {
    const map = new Map<string, number>();
    graph.edges.forEach((e) => {
      map.set(e.source_id, (map.get(e.source_id) ?? 0) + 1);
      map.set(e.target_id, (map.get(e.target_id) ?? 0) + 1);
    });
    return map;
  }, [graph.edges]);

  const visibleNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return graph.nodes.filter((n) => {
      if (typeFilter !== "all" && n.type !== typeFilter) return false;
      if (q && !n.label.toLowerCase().includes(q) && !n.subtitle.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [graph.nodes, typeFilter, searchQuery]);

  const visibleNodeIdSet = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);

  const hasExplicitEdges = useMemo(() => graph.edges.some((e) => !e.inferred), [graph.edges]);

  const visibleEdges = useMemo(() => {
    return graph.edges.filter((e) => {
      if (!visibleNodeIdSet.has(e.source_id) || !visibleNodeIdSet.has(e.target_id)) return false;
      if (e.inferred && !showInferred && hasExplicitEdges) {
        if (!selectedNodeId || (e.source_id !== selectedNodeId && e.target_id !== selectedNodeId)) {
          return false;
        }
      }
      return true;
    });
  }, [graph.edges, visibleNodeIdSet, showInferred, hasExplicitEdges, selectedNodeId]);

  const connectedToSelected = useMemo(() => {
    const set = new Set<string>();
    if (!selectedNodeId) return set;
    set.add(selectedNodeId);
    visibleEdges.forEach((e) => {
      if (e.source_id === selectedNodeId) set.add(e.target_id);
      if (e.target_id === selectedNodeId) set.add(e.source_id);
    });
    return set;
  }, [selectedNodeId, visibleEdges]);

  const displayedNodes = useMemo(() => {
    if (!egoFocusOnly || !selectedNodeId) return visibleNodes;
    return visibleNodes.filter((n) => connectedToSelected.has(n.id));
  }, [egoFocusOnly, selectedNodeId, visibleNodes, connectedToSelected]);

  const displayedEdges = useMemo(() => {
    if (!egoFocusOnly || !selectedNodeId) return visibleEdges;
    return visibleEdges.filter((e) => e.source_id === selectedNodeId || e.target_id === selectedNodeId);
  }, [egoFocusOnly, selectedNodeId, visibleEdges]);

  // Sync React Flow nodes & edges whenever graph, layout, filter, or selection changes
  useEffect(() => {
    const positions = computePositions(displayedNodes, displayedEdges, layoutMode, selectedNodeId);

    const nextNodes: Node<LoreNodeData>[] = displayedNodes.map((n) => ({
      id: n.id,
      type: "loreNode",
      position: positions[n.id] ?? { x: 0, y: 0 },
      data: {
        raw: n,
        degree: degreeMap.get(n.id) ?? 0,
        isSelected: selectedNodeId === n.id,
        isDimmed: Boolean(selectedNodeId && !connectedToSelected.has(n.id)),
      },
    }));

    const nextEdges: Edge<LoreEdgeData>[] = displayedEdges.map((e) => {
      const touchesSelected = Boolean(
        selectedNodeId && (e.source_id === selectedNodeId || e.target_id === selectedNodeId),
      );
      const dimmed = Boolean(selectedNodeId && !touchesSelected);
      return {
        id: e.id,
        source: e.source_id,
        target: e.target_id,
        type: "loreEdge",
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: touchesSelected ? aiColor : e.inferred ? "#68707d" : aiColor,
        },
        data: {
          raw: e,
          highlighted: touchesSelected,
          dimmed,
          showLabel: showAllLabels || touchesSelected || !e.inferred,
        },
      };
    });

    setRfNodes(nextNodes);
    setRfEdges(nextEdges);
    if (nextNodes.length > 0 && autoFittedKeyRef.current !== `${currentProjectId}:${layoutMode}`) {
      autoFittedKeyRef.current = `${currentProjectId}:${layoutMode}`;
      window.setTimeout(() => {
        void rfInstanceRef.current?.fitView({ padding: 0.2, maxZoom: 1.08, duration: 220 });
      }, 60);
    }
  }, [
    displayedNodes,
    displayedEdges,
    layoutMode,
    selectedNodeId,
    connectedToSelected,
    degreeMap,
    showAllLabels,
    aiColor,
    setRfNodes,
    setRfEdges,
  ]);

  const selectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) ?? null : null;

  const selectedEdges = useMemo(() => {
    if (!selectedNodeId) return [];
    return graph.edges.filter(
      (e) => e.source_id === selectedNodeId || e.target_id === selectedNodeId,
    );
  }, [graph.edges, selectedNodeId]);

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target || conn.source === conn.target) return;
      setSourceId(conn.source);
      setTargetId(conn.target);
      const src = nodeMap.get(conn.source)?.label ?? "";
      const tgt = nodeMap.get(conn.target)?.label ?? "";
      notify(`已选定连线起点「${src}」→ 终点「${tgt}」，请在右侧填写关系标签并提交`, "info");
    },
    [nodeMap, notify],
  );

  const handleCreateRelation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentProjectId) return;
    if (!sourceId || !targetId || !edgeLabel.trim()) {
      notify("请选择起点、终点并填写关系标签", "error");
      return;
    }
    if (sourceId === targetId) {
      notify("起点和终点不能是同一个实体", "error");
      return;
    }
    const srcNode = nodeMap.get(sourceId);
    const tgtNode = nodeMap.get(targetId);
    if (!srcNode || !tgtNode) {
      notify("所选节点不存在", "error");
      return;
    }

    setSavingEdge(true);
    try {
      await api.createRelation(currentProjectId, {
        source_type: srcNode.type,
        source_id: srcNode.id,
        target_type: tgtNode.type,
        target_id: tgtNode.id,
        label: edgeLabel.trim(),
        strength: edgeStrength,
        notes: edgeNotes.trim(),
      });
      setEdgeLabel("");
      setEdgeNotes("");
      notify(`已创建关系：${srcNode.label} — ${edgeLabel.trim()} → ${tgtNode.label}`, "success");
      await loadGraph();
    } catch (err) {
      notify(err instanceof Error ? err.message : "创建关系失败", "error");
    } finally {
      setSavingEdge(false);
    }
  };

  const handleDeleteRelation = async (edge: TopologyEdge) => {
    if (edge.inferred) return;
    try {
      await api.deleteRelation(edge.id);
      notify(`已删除关系「${edge.label}」`, "success");
      await loadGraph();
    } catch (err) {
      notify(err instanceof Error ? err.message : "删除失败", "error");
    }
  };

  const handleAIMine = async () => {
    if (!currentProjectId) return;
    setMining(true);
    try {
      const res = await api.aiMineRelations(currentProjectId);
      notify(`AI 已挖掘并写入 ${res.length} 条新关系边`, "success");
      await loadGraph();
    } catch (err) {
      notify(err instanceof Error ? err.message : "AI 挖掘关系失败", "error");
    } finally {
      setMining(false);
    }
  };

  // Matrix lookup map (directed edge between row source -> col target)
  const matrixEdgeMap = useMemo(() => {
    const map = new Map<string, TopologyEdge[]>();
    visibleEdges.forEach((e) => {
      const k1 = `${e.source_id}::${e.target_id}`;
      map.set(k1, [...(map.get(k1) ?? []), e]);
    });
    return map;
  }, [visibleEdges]);

  const filteredListEdges = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visibleEdges.filter((e) => {
      if (listFilter === "explicit" && e.inferred) return false;
      if (listFilter === "inferred" && !e.inferred) return false;
      if (!q) return true;
      const sLabel = nodeMap.get(e.source_id)?.label.toLowerCase() ?? "";
      const tLabel = nodeMap.get(e.target_id)?.label.toLowerCase() ?? "";
      return (
        e.label.toLowerCase().includes(q) ||
        sLabel.includes(q) ||
        tLabel.includes(q) ||
        e.notes.toLowerCase().includes(q)
      );
    });
  }, [visibleEdges, listFilter, searchQuery, nodeMap]);

  if (!currentProjectId) {
    return (
      <div className="h-[calc(100vh-3rem)] flex items-center justify-center p-8">
        <EmptyState
          title="未选择作品"
          desc="请先在「作品书架」创建或选择一部作品，即可查看人物、道具、功法与伏笔的关系拓扑。"
        />
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-3rem)] min-h-[640px] flex flex-col bg-[#f6f7f9]">
      {/* Top Toolbar */}
      <div className="shrink-0 bg-white border-b border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* View Mode Switcher */}
          <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80">
            <button
              type="button"
              onClick={() => setViewMode("canvas")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                viewMode === "canvas"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              节点画布
            </button>
            <button
              type="button"
              onClick={() => setViewMode("matrix")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                viewMode === "matrix"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
              关系矩阵
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                viewMode === "list"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <ListFilter className="w-3.5 h-3.5" />
              关系清单
            </button>
          </div>

          {/* Type Filter Pills */}
          <div className="flex items-center gap-1 flex-wrap">
            <button
              type="button"
              onClick={() => setTypeFilter("all")}
              className={`px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                typeFilter === "all"
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              全部 {graph.nodes.length}
            </button>
            {TYPE_ORDER.map((t) => {
              const meta = TYPE_META[t];
              const count = graph.nodes.filter((n) => n.type === t).length;
              const active = typeFilter === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(active ? "all" : t)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                    active
                      ? `${meta.badgeBg} ${meta.badgeText} ${meta.border}`
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${meta.bandBg}`} />
                  {meta.label} {count}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索实体或关系..."
              className="w-44 pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400"
            />
          </div>

          {/* Layout & Label controls when in Canvas */}
          {viewMode === "canvas" && (
            <>
              <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setLayoutMode("layered")}
                  title="按实体类别分列排布"
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition ${
                    layoutMode === "layered"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  分层泳道
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode("radial")}
                  title="人物居内、道具技能居中、伏笔时间居外"
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition ${
                    layoutMode === "radial"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Compass className="w-3.5 h-3.5" />
                  星云放射
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode("focus")}
                  title="以选中实体为中心放射排布"
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition ${
                    layoutMode === "focus"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  焦点放射
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowInferred((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                  showInferred || !hasExplicitEdges
                    ? "border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)] text-[var(--lb-ai-ink)]"
                    : "border-[var(--lb-border)] bg-[var(--lb-surface)] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                }`}
                title="显示或隐藏设定同源隐式关联连线（点击节点时自动亮起关联边）"
              >
                <GitBranch className="w-3.5 h-3.5" />
                {showInferred ? "含隐式关联" : "仅核心显式关系"}
              </button>

              <button
                type="button"
                onClick={() => setShowAllLabels((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                  showAllLabels
                    ? "border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)] text-[var(--lb-ai-ink)]"
                    : "border-[var(--lb-border)] bg-[var(--lb-surface)] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                }`}
              >
                <Tag className="w-3.5 h-3.5" />
                {showAllLabels ? "全部边标签" : "智能边标签"}
              </button>

              {selectedNodeId && (
                <button
                  type="button"
                  onClick={() => setEgoFocusOnly((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                    egoFocusOnly
                      ? "lb-chip-blue"
                      : "border-[var(--lb-border)] bg-[var(--lb-surface)] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                  }`}
                  title="仅显示选中实体的 1 跳直接关联节点，排除大网络连线干扰"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {egoFocusOnly ? "显示全网" : "仅看 1 跳关联"}
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={handleAIMine}
            disabled={mining || loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 shadow-xs transition"
          >
            {mining ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <GitBranch className="w-3.5 h-3.5" />
            )}
            AI 挖掘隐含关系
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 flex">
        {/* Left Main Area */}
        <div className="flex-1 min-w-0 min-h-0 relative">
          {loading ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin mr-2 text-indigo-500" />
              加载关系拓扑中...
            </div>
          ) : graph.nodes.length === 0 ? (
            <div className="h-full flex items-center justify-center p-8">
              <div className="text-center max-w-sm">
                <Network className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                <div className="text-sm font-medium text-slate-700">当前作品尚无实体节点</div>
                <p className="text-xs text-slate-500 mt-1">
                  先在「设定圣经」或「沉浸构筑」中添加人物、道具、功法与伏笔，这里会自动生成关系网。
                </p>
              </div>
            </div>
          ) : viewMode === "canvas" ? (
            <div className="lb-dot-canvas w-full h-full bg-[var(--lb-bg)]">
              <ReactFlow
                nodes={rfNodes}
                edges={rfEdges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={handleConnect}
                onNodeClick={(_ev, node) =>
                  setSelectedNodeId((prev) => (prev === node.id ? null : node.id))
                }
                onPaneClick={() => setSelectedNodeId(null)}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                connectionMode={ConnectionMode.Loose}
                onInit={(inst) => {
                  rfInstanceRef.current = inst;
                }}
                fitView
                fitViewOptions={{ padding: 0.22, maxZoom: 1.12 }}
                minZoom={0.2}
                maxZoom={2}
                proOptions={{ hideAttribution: true }}
              >
                <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color={dotColor} />
                <Controls showInteractive={false} />
                <MiniMap
                  pannable
                  zoomable
                  nodeColor={(n) => {
                    const t = (n.data as LoreNodeData | undefined)?.raw?.type;
                    return (t && TYPE_META[t]?.minimapColor) || "#64748b";
                  }}
                />
              </ReactFlow>

              {/* Floating Legend & Hint */}
              <div className="pointer-events-none absolute bottom-3 left-14 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] px-3 py-1.5 text-[11px] text-[var(--lb-ink-muted)] shadow-xs backdrop-blur-md">
                <span className="font-medium text-[var(--lb-ink)] sf-tabular">
                  {visibleNodes.length} 节点 · {visibleEdges.length} 条关系
                </span>
                <span className="text-[var(--lb-border-strong)]">|</span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-4 h-0.5 bg-[var(--lb-ai)] inline-block" /> 显式关系
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-4 border-t border-dashed border-slate-400 inline-block" /> 设定推演
                </span>
                <span className="text-slate-400 hidden sm:inline">· 点击卡片聚焦关联 · 拖拽圆点连线</span>
              </div>
            </div>
          ) : viewMode === "matrix" ? (
            <div className="h-full overflow-auto p-5">
              <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      实体关系交叉矩阵 ({visibleNodes.length} × {visibleNodes.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      行代表起点实体，列代表终点实体。点击空白格可快速填好右侧关系创建表单。
                    </p>
                  </div>
                  {visibleNodes.length > 18 && (
                    <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                      建议用上方筛选单类实体，矩阵更紧凑
                    </span>
                  )}
                </div>
                <div className="overflow-auto max-h-[calc(100vh-14rem)]">
                  <table className="border-collapse text-xs">
                    <thead className="sticky top-0 z-20 bg-slate-50">
                      <tr>
                        <th className="sticky left-0 z-30 bg-slate-100 border-b border-r border-slate-200 px-3 py-2 text-left font-semibold text-slate-700 min-w-[140px]">
                          起点 \ 终点
                        </th>
                        {visibleNodes.map((col) => {
                          const meta = TYPE_META[col.type];
                          return (
                            <th
                              key={col.id}
                              onClick={() => setSelectedNodeId(col.id)}
                              className="border-b border-r border-slate-200 px-2 py-2 font-medium text-slate-700 min-w-[96px] max-w-[120px] cursor-pointer hover:bg-indigo-50/60"
                            >
                              <div className="flex items-center justify-center gap-1">
                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.bandBg}`} />
                                <span className="truncate">{col.label}</span>
                              </div>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {visibleNodes.map((row) => {
                        const rowMeta = TYPE_META[row.type];
                        return (
                          <tr key={row.id} className="hover:bg-slate-50/70">
                            <td
                              onClick={() => setSelectedNodeId(row.id)}
                              className="sticky left-0 z-10 bg-white border-b border-r border-slate-200 px-3 py-2 font-medium text-slate-800 cursor-pointer hover:text-indigo-700"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className={`w-2 h-2 rounded-full shrink-0 ${rowMeta.bandBg}`} />
                                <span className="truncate max-w-[116px]">{row.label}</span>
                              </div>
                            </td>
                            {visibleNodes.map((col) => {
                              if (row.id === col.id) {
                                return (
                                  <td
                                    key={col.id}
                                    className="border-b border-r border-slate-100 bg-slate-100/70 text-center text-slate-300"
                                  >
                                    —
                                  </td>
                                );
                              }
                              const cellEdges = matrixEdgeMap.get(`${row.id}::${col.id}`) ?? [];
                              if (cellEdges.length === 0) {
                                return (
                                  <td
                                    key={col.id}
                                    onClick={() => {
                                      setSourceId(row.id);
                                      setTargetId(col.id);
                                      setSelectedNodeId(row.id);
                                    }}
                                    title={`点击建立「${row.label} → ${col.label}」关系`}
                                    className="border-b border-r border-slate-100 text-center text-slate-300 hover:bg-indigo-50/60 hover:text-indigo-500 cursor-pointer transition"
                                  >
                                    +
                                  </td>
                                );
                              }
                              const first = cellEdges[0];
                              const bgStrength = first.inferred
                                ? "bg-slate-100 text-slate-700 border-slate-200"
                                : first.strength >= 4
                                  ? "bg-indigo-600 text-white border-indigo-600"
                                  : "bg-indigo-100 text-indigo-800 border-indigo-200";
                              return (
                                <td
                                  key={col.id}
                                  onClick={() => {
                                    setSelectedNodeId(row.id);
                                    setSourceId(row.id);
                                    setTargetId(col.id);
                                  }}
                                  className="border-b border-r border-slate-100 p-1 text-center cursor-pointer"
                                >
                                  <div
                                    className={`px-1.5 py-1 rounded-md border text-[10px] font-medium leading-tight ${bgStrength}`}
                                  >
                                    {first.label}
                                    {cellEdges.length > 1 ? ` +${cellEdges.length - 1}` : ""}
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            /* Relation List View */
            <div className="h-full overflow-auto p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-1">
                  {(
                    [
                      ["all", `全部 (${visibleEdges.length})`],
                      ["explicit", `显式自定义 (${visibleEdges.filter((e) => !e.inferred).length})`],
                      ["inferred", `设定推演 (${visibleEdges.filter((e) => e.inferred).length})`],
                    ] as const
                  ).map(([k, txt]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setListFilter(k)}
                      className={`px-3 py-1 rounded-lg text-xs font-medium transition ${
                        listFilter === k
                          ? "bg-indigo-600 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {txt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {filteredListEdges.map((edge) => {
                  const s = nodeMap.get(edge.source_id);
                  const t = nodeMap.get(edge.target_id);
                  if (!s || !t) return null;
                  const sMeta = TYPE_META[s.type];
                  const tMeta = TYPE_META[t.type];
                  return (
                    <div
                      key={edge.id}
                      onClick={() => setSelectedNodeId(s.id)}
                      className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs hover:border-indigo-300 transition cursor-pointer flex flex-col justify-between gap-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                            edge.inferred
                              ? "bg-slate-100 text-slate-600"
                              : "bg-indigo-50 text-indigo-700"
                          }`}
                        >
                          {edge.inferred ? "设定推演" : "显式关系"} · 强度 {edge.strength}/5
                        </span>
                        {!edge.inferred && (
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              handleDeleteRelation(edge);
                            }}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded-md hover:bg-rose-50"
                            title="删除该显式关系"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-1 rounded-lg text-xs font-semibold ${sMeta.badgeBg} ${sMeta.badgeText}`}
                        >
                          {s.label}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white text-[11px] font-medium">
                          {edge.label}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span
                          className={`px-2 py-1 rounded-lg text-xs font-semibold ${tMeta.badgeBg} ${tMeta.badgeText}`}
                        >
                          {t.label}
                        </span>
                      </div>

                      {edge.notes && (
                        <p className="text-xs text-slate-500 leading-relaxed">{edge.notes}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Side Inspector & Explicit Edge Form */}
        <aside className="w-80 shrink-0 bg-white border-l border-slate-200 flex flex-col min-h-0">
          {/* Inspector */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 border-b border-slate-200">
            {selectedNode ? (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full ${TYPE_META[selectedNode.type].badgeBg} ${TYPE_META[selectedNode.type].badgeText}`}
                    >
                      {TYPE_META[selectedNode.type].label}
                    </span>
                    <h3 className="text-base font-semibold text-slate-900 mt-1">
                      {selectedNode.label}
                    </h3>
                    {selectedNode.subtitle && (
                      <p className="text-xs text-slate-500 mt-0.5">{localizeLoreText(selectedNode.subtitle)}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedNodeId(null)}
                    className="text-xs text-slate-400 hover:text-slate-700"
                  >
                    清除
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSourceId(selectedNode.id)}
                    className="px-2 py-1.5 rounded-lg text-[11px] font-medium bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition"
                  >
                    设为起点
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetId(selectedNode.id)}
                    className="px-2 py-1.5 rounded-lg text-[11px] font-medium bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition"
                  >
                    设为终点
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode("canvas");
                      setLayoutMode("focus");
                    }}
                    className="px-2 py-1.5 rounded-lg text-[11px] font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition"
                  >
                    焦点排布
                  </button>
                </div>

                <div className="pt-2 border-t border-slate-100">
                  <div className="text-xs font-semibold text-slate-700 mb-2">
                    直接关联 ({selectedEdges.length})
                  </div>
                  <div className="space-y-1.5">
                    {selectedEdges.map((edge) => {
                      const isOut = edge.source_id === selectedNode.id;
                      const other = nodeMap.get(isOut ? edge.target_id : edge.source_id);
                      if (!other) return null;
                      return (
                        <div
                          key={edge.id}
                          className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-xs flex items-center justify-between gap-2"
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedNodeId(other.id)}
                            className="text-left min-w-0 flex-1"
                          >
                            <div className="flex items-center gap-1 text-slate-800 font-medium truncate">
                              <span className="text-slate-400">{isOut ? "→" : "←"}</span>
                              <span className="text-indigo-700">{edge.label}</span>
                              <span className="text-slate-400">·</span>
                              <span className="truncate">{other.label}</span>
                            </div>
                            {edge.notes && (
                              <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                {edge.notes}
                              </div>
                            )}
                          </button>
                          {!edge.inferred && (
                            <button
                              type="button"
                              onClick={() => handleDeleteRelation(edge)}
                              className="p-1 text-slate-400 hover:text-rose-600 shrink-0"
                              title="删除显式关系"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                    {selectedEdges.length === 0 && (
                      <div className="text-xs text-slate-400 py-3 text-center">暂无关联关系</div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="h-full flex flex-col justify-center items-center text-center py-8 px-3">
                <Crosshair className="w-7 h-7 text-slate-300 mb-2" />
                <div className="text-xs font-medium text-slate-700">点击任意节点查看详情</div>
                <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                  支持从节点边缘圆点直接拖线到另一个节点，或用「分层泳道 / 焦点放射」快速理清阵营与因果脉络。
                </p>
              </div>
            )}
          </div>

          {/* Add Explicit Edge Form */}
          <form onSubmit={handleCreateRelation} className="p-4 space-y-2.5 bg-slate-50/70">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-indigo-600" />
                新增显式关系边
              </h4>
              <span className="text-[10px] text-slate-400">写入 SQLite 账本</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={sourceId}
                onChange={(e) => setSourceId(e.target.value)}
                className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
              >
                <option value="">选择起点实体</option>
                {graph.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    [{TYPE_META[n.type].label}] {n.label}
                  </option>
                ))}
              </select>
              <select
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
              >
                <option value="">选择终点实体</option>
                {graph.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    [{TYPE_META[n.type].label}] {n.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={edgeLabel}
                onChange={(e) => setEdgeLabel(e.target.value)}
                placeholder="关系标签（如：旧主、克制、死敌）"
                className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
              />
              <select
                value={edgeStrength}
                onChange={(e) => setEdgeStrength(Number(e.target.value))}
                className="w-16 px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                title="关系权重 1-5"
              >
                {[1, 2, 3, 4, 5].map((s) => (
                  <option key={s} value={s}>
                    权重 {s}
                  </option>
                ))}
              </select>
            </div>

            <input
              type="text"
              value={edgeNotes}
              onChange={(e) => setEdgeNotes(e.target.value)}
              placeholder="备注说明（可选）"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
            />

            <button
              type="submit"
              disabled={savingEdge}
              className="w-full py-2 rounded-lg bg-[var(--lb-ai)] hover:bg-[var(--lb-ai-hover)] text-white text-xs font-medium disabled:opacity-50 transition"
            >
              {savingEdge ? "保存中..." : "添加关系边"}
            </button>
          </form>
        </aside>
      </div>
    </div>
  );
}
