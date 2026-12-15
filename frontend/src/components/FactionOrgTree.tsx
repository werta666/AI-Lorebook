import { useEffect, useMemo } from "react";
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
import { FolderTree, Shield, Users } from "lucide-react";
import type { Character } from "../api/types";
import { useAppStore } from "../store/useAppStore";

interface BranchGroup {
  branchName: string;
  members: Character[];
}

interface ParentFactionGroup {
  parentName: string;
  branches: BranchGroup[];
  totalMembers: number;
}

const ORG_ROOT_MARKERS = ["宗", "门", "派", "教", "殿", "府", "帮", "盟", "宫", "谷", "家", "司", "院", "阁", "会", "社", "局"];

function splitRawFaction(raw: string): { parent: string; branch: string } {
  const s = (raw || "").trim();
  if (!s) return { parent: "未归属势力", branch: "散修 / 独立" };

  for (const sep of ["/", "·", "-", "—", ":", "："]) {
    if (s.includes(sep)) {
      const idx = s.indexOf(sep);
      const p = s.slice(0, idx).trim();
      const b = s.slice(idx + 1).trim() || "本部";
      if (p) return { parent: p, branch: b };
    }
  }

  for (const marker of ORG_ROOT_MARKERS) {
    const idx = s.indexOf(marker);
    if (idx >= 1 && idx + marker.length < s.length) {
      const parent = s.slice(0, idx + marker.length).trim();
      const branch = s.slice(idx + marker.length).trim();
      if (branch.length >= 1) {
        return { parent, branch };
      }
    }
  }

  if (s.includes("鬼市") && s.length > 2 && !s.endsWith("鬼市")) {
    const idx = s.indexOf("鬼市");
    return { parent: s.slice(0, idx + 2), branch: s.slice(idx + 2).trim() || "本部" };
  }

  return { parent: s, branch: "核心成员" };
}

function buildFactionTree(characters: Character[]): ParentFactionGroup[] {
  const rawSplits = characters.map((ch) => ({
    ch,
    ...splitRawFaction(ch.faction),
  }));

  // Merge suffix-matching standalone parent names (e.g. "鬼市" into "幽冥鬼市")
  const parentNames = Array.from(new Set(rawSplits.map((x) => x.parent)));
  const canonicalParent = (p: string) => {
    const longer = parentNames.find((cand) => cand !== p && cand.length > p.length && cand.endsWith(p));
    return longer ?? p;
  };

  const parentMap = new Map<string, Map<string, Character[]>>();
  for (const item of rawSplits) {
    const p = canonicalParent(item.parent);
    if (!parentMap.has(p)) parentMap.set(p, new Map());
    const bMap = parentMap.get(p)!;
    const list = bMap.get(item.branch) ?? [];
    list.push(item.ch);
    bMap.set(item.branch, list);
  }

  const result: ParentFactionGroup[] = [];
  for (const [parentName, bMap] of parentMap.entries()) {
    const branches: BranchGroup[] = [];
    let totalMembers = 0;
    for (const [branchName, members] of bMap.entries()) {
      totalMembers += members.length;
      branches.push({ branchName, members });
    }
    result.push({ parentName, branches, totalMembers });
  }
  result.sort((a, b) => b.totalMembers - a.totalMembers);
  return result;
}

function statusDotColor(status: string): string {
  const s = (status || "").toLowerCase();
  if (["dead", "已死亡", "死亡", "已故"].includes(s)) return "bg-rose-500";
  if (["missing", "injured", "失踪", "重伤", "负伤"].includes(s)) return "bg-amber-400";
  return "bg-emerald-500";
}

function roleShort(role: string): string {
  const r = (role || "").toLowerCase();
  if (r === "protagonist") return "主角";
  if (r === "antagonist") return "反派";
  if (r === "supporting") return "核心";
  if (r === "minor") return "次要";
  return role || "角色";
}

type OrgRootData = { title: string; factions: number; total: number };
type OrgFactionData = { name: string; branchCount: number; memberCount: number };
type OrgBranchData = {
  parentName: string;
  branchName: string;
  members: Character[];
  onSelect: (ch: Character) => void;
};

function OrgRootNode({ data }: NodeProps<Node<OrgRootData>>) {
  return (
    <div className="lb-tactile-card relative rounded-2xl border border-[var(--lb-ai-border)] bg-[var(--lb-surface)] px-5 py-3 text-center">
      <Handle id="bottom" type="source" position={Position.Bottom} className="!opacity-0" />
      <div className="flex items-center justify-center gap-2 text-xs font-bold text-[var(--lb-ink)]">
        <Shield className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
        <span>{data.title} · 势力阵营架构</span>
      </div>
      <div className="sf-tabular mt-1 text-[11px] text-[var(--lb-ink-muted)]">
        共 {data.factions} 大势力 · {data.total} 位角色
      </div>
    </div>
  );
}

function OrgFactionNode({ data }: NodeProps<Node<OrgFactionData>>) {
  return (
    <div className="lb-tactile-card relative min-w-[210px] rounded-2xl border border-[var(--lb-border-strong)] bg-[var(--lb-surface)] px-4 py-2.5">
      <Handle id="top" type="target" position={Position.Top} className="!opacity-0" />
      <Handle id="bottom" type="source" position={Position.Bottom} className="!opacity-0" />
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--lb-ink)]">
          <FolderTree className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
          {data.name}
        </span>
        <span className="sf-tabular rounded-full bg-[var(--lb-ai-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--lb-ai-ink)]">
          {data.memberCount} 人 · {data.branchCount} 堂口
        </span>
      </div>
    </div>
  );
}

function OrgBranchNode({ data }: NodeProps<Node<OrgBranchData>>) {
  const activeCount = data.members.filter(
    (m) => !["dead", "已死亡", "已故"].includes((m.status || "").toLowerCase()),
  ).length;

  return (
    <div className="lb-tactile-card relative w-[308px] rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-3.5">
      <Handle id="top" type="target" position={Position.Top} className="!opacity-0" />
      <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-[var(--lb-border)] pb-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--lb-ink)]">
          <Users className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
          {data.branchName}
        </span>
        <span className="sf-tabular rounded-full bg-[var(--lb-elevated)] px-2 py-0.5 text-[10px] text-[var(--lb-ink-muted)]">
          {data.members.length} 人
        </span>
      </div>

      {/* 2-Column Compact Member Grid (Image 3 org-chart card density) */}
      <div className="grid grid-cols-2 gap-1.5">
        {data.members.map((ch) => (
          <button
            key={ch.id}
            type="button"
            onClick={() => data.onSelect(ch)}
            className="flex flex-col rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1.5 text-left transition hover:border-[var(--lb-ai-border)]"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1.5 truncate text-xs font-semibold text-[var(--lb-ink)]">
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotColor(ch.status)}`} />
                <span className="truncate">{ch.name}</span>
              </span>
              <span className="shrink-0 text-[9px] text-[var(--lb-ink-soft)]">
                {roleShort(ch.role)}
              </span>
            </div>
            <span className="mt-0.5 truncate text-[10px] text-[var(--lb-ink-muted)]">
              {ch.power_level || ch.location || "暂无境界"}
            </span>
          </button>
        ))}
      </div>

      <div className="mt-2.5 flex items-center justify-between border-t border-[var(--lb-border)] pt-2 text-[10px] text-[var(--lb-ink-soft)]">
        <span>归属：{data.parentName}</span>
        <span className="sf-tabular">存活/活跃 {activeCount}/{data.members.length}</span>
      </div>
    </div>
  );
}

const orgNodeTypes = {
  orgRoot: OrgRootNode,
  orgFaction: OrgFactionNode,
  orgBranch: OrgBranchNode,
};

export function FactionOrgTree({
  projectTitle,
  characters,
  onSelectCharacter,
}: {
  projectTitle: string;
  characters: Character[];
  onSelectCharacter: (ch: Character) => void;
}) {
  const { uiTheme } = useAppStore();
  const groups = useMemo(() => buildFactionTree(characters), [characters]);
  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<Node>([]);
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const aiColor = uiTheme === "forest" ? "#1e8a6e" : uiTheme === "linen" ? "#0a59f7" : "#256ef4";
  const dotColor = uiTheme === "linen" ? "#c8d0dc" : "#2c323d";

  useEffect(() => {
    if (groups.length === 0) {
      setRfNodes([]);
      setRfEdges([]);
      return;
    }

    const branchCardW = 308;
    const branchGap = 28;
    const factionGap = 54;

    // Compute subtree width per parent faction (max 3 branch cards per row if huge, else flat clean row)
    const factionMetrics = groups.map((g) => {
      const cols = g.branches.length > 3 ? 2 : g.branches.length;
      const width = Math.max(240, cols * branchCardW + Math.max(0, cols - 1) * branchGap);
      return { group: g, width, cols };
    });

    const totalW =
      factionMetrics.reduce((s, f) => s + f.width, 0) +
      Math.max(0, factionMetrics.length - 1) * factionGap;

    const nodes: Node[] = [
      {
        id: "org-root",
        type: "orgRoot",
        position: { x: totalW / 2 - 125, y: 0 },
        data: {
          title: projectTitle || "作品",
          factions: groups.length,
          total: characters.length,
        },
      },
    ];

    const edges: Edge[] = [];
    let cursorX = 0;

    factionMetrics.forEach(({ group, width, cols }, fIdx) => {
      const factionCenterX = cursorX + width / 2;
      const factionNodeId = `faction-${fIdx}`;
      const hasMultiBranch = group.branches.length > 1;

      if (hasMultiBranch) {
        nodes.push({
          id: factionNodeId,
          type: "orgFaction",
          position: { x: factionCenterX - 115, y: 120 },
          data: {
            name: group.parentName,
            branchCount: group.branches.length,
            memberCount: group.totalMembers,
          },
        });
        edges.push({
          id: `e-root-${factionNodeId}`,
          source: "org-root",
          target: factionNodeId,
          type: "smoothstep",
          style: { stroke: aiColor, strokeWidth: 1.5, opacity: 0.7 },
          markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: aiColor },
        });
      }

      const branchStartY = hasMultiBranch ? 235 : 135;
      group.branches.forEach((br, bIdx) => {
        const col = bIdx % cols;
        const row = Math.floor(bIdx / cols);
        const rowItems = Math.min(cols, group.branches.length - row * cols);
        const rowW = rowItems * branchCardW + (rowItems - 1) * branchGap;
        const rowStartX = factionCenterX - rowW / 2;

        // Estimate card height roughly so multi-row branches never overlap
        const approxMemberRows = Math.ceil(br.members.length / 2);
        const cardY = branchStartY + row * (135 + approxMemberRows * 48);
        const branchNodeId = `branch-${fIdx}-${bIdx}`;

        nodes.push({
          id: branchNodeId,
          type: "orgBranch",
          position: {
            x: rowStartX + col * (branchCardW + branchGap),
            y: cardY,
          },
          data: {
            parentName: group.parentName,
            branchName: hasMultiBranch ? br.branchName : group.parentName,
            members: br.members,
            onSelect: onSelectCharacter,
          },
        });

        const parentSource = hasMultiBranch ? factionNodeId : "org-root";
        edges.push({
          id: `e-${parentSource}-${branchNodeId}`,
          source: parentSource,
          target: branchNodeId,
          type: "smoothstep",
          style: { stroke: "#68707d", strokeWidth: 1.35, opacity: 0.75 },
          markerEnd: { type: MarkerType.ArrowClosed, width: 11, height: 11, color: "#68707d" },
        });
      });

      cursorX += width + factionGap;
    });

    setRfNodes(nodes);
    setRfEdges(edges);
  }, [groups, characters.length, projectTitle, aiColor, onSelectCharacter, setRfNodes, setRfEdges]);

  if (characters.length === 0) {
    return (
      <div className="flex h-80 items-center justify-center rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] text-xs text-[var(--lb-ink-soft)]">
        暂无角色数据，添加人物后自动构建阵营组织架构图。
      </div>
    );
  }

  return (
    <div className="relative h-[calc(100vh-16rem)] min-h-[540px] w-full overflow-hidden rounded-[22px] border border-[var(--lb-border)] lb-dot-canvas lb-tactile-card">
      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={orgNodeTypes}
        fitView
        fitViewOptions={{ padding: 0.18, maxZoom: 1.05 }}
        minZoom={0.25}
        maxZoom={1.8}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color={dotColor} />
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          nodeColor={(n) => (n.type === "orgRoot" || n.type === "orgFaction" ? aiColor : "#68707d")}
        />
      </ReactFlow>

      <div className="pointer-events-none absolute top-3 left-3 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)]/92 px-3 py-1.5 text-[11px] text-[var(--lb-ink-muted)] backdrop-blur-md">
        <span className="font-semibold text-[var(--lb-ink)]">势力阵营架构图</span>
        <span className="mx-2 text-[var(--lb-border-strong)]">|</span>
        <span>拖拽画布平移 · 点击卡片内任意角色可快速编辑</span>
      </div>
    </div>
  );
}
