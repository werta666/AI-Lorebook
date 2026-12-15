import { useMemo, useState } from "react";
import { Activity, AlertTriangle, Anchor, ArrowRight, Flame, MessageSquare } from "lucide-react";
import type { ChapterPacingPoint } from "../api/types";

interface PacingCurvePanelProps {
  points: ChapterPacingPoint[];
  loading: boolean;
  onJumpToChapter: (chapterId: string) => void;
}

export function PacingCurvePanel({
  points,
  loading,
  onJumpToChapter,
}: PacingCurvePanelProps) {
  const [selectedIdx, setSelectedIdx] = useState<number>(0);

  const stats = useMemo(() => {
    if (points.length === 0) {
      return { avgTension: 0, peakPoint: null as ChapterPacingPoint | null, flatCount: 0 };
    }
    const avgTension = Math.round(
      points.reduce((s, p) => s + p.tension_score, 0) / points.length,
    );
    let peakPoint = points[0];
    let flatCount = 0;
    for (const p of points) {
      if (p.tension_score > peakPoint.tension_score) peakPoint = p;
      if (p.flat_warning) flatCount++;
    }
    return { avgTension, peakPoint, flatCount };
  }, [points]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-[var(--lb-ink-muted)]">
        正在测算全书节奏与张力心电图...
      </div>
    );
  }

  if (points.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center text-xs text-[var(--lb-ink-muted)]">
        <Activity className="mb-2 h-8 w-8 text-[var(--lb-ai)] opacity-75" />
        <p className="font-semibold text-[var(--lb-ink)]">尚无章节数据可绘制节奏曲线</p>
        <p className="mt-1">先在「卷纲章纲」或「写作台」创建并写入章节即可自动生成心跳曲线。</p>
      </div>
    );
  }

  const activePoint = points[Math.min(selectedIdx, points.length - 1)] ?? points[0];
  const W = Math.max(760, points.length * 105 + 110);
  const H = 310;
  const PAD_L = 52;
  const PAD_R = 44;
  const PAD_T = 34;
  const PAD_B = 54;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const xAt = (i: number) =>
    points.length === 1
      ? PAD_L + plotW / 2
      : PAD_L + (i / (points.length - 1)) * plotW;
  const yTension = (v: number) => PAD_T + ((100 - Math.max(0, Math.min(100, v))) / 100) * plotH;
  // polarity [-100..100] mapped into [0..100] mid = 50
  const yPolarity = (v: number) => PAD_T + ((100 - ((v + 100) / 2)) / 100) * plotH;

  const buildSmoothPath = (coords: { x: number; y: number }[]) => {
    if (coords.length === 0) return "";
    if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`;
    let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const p0 = coords[i];
      const p1 = coords[i + 1];
      const cx = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return d;
  };

  const tensionCoords = points.map((p, i) => ({ x: xAt(i), y: yTension(p.tension_score) }));
  const polCoords = points.map((p, i) => ({ x: xAt(i), y: yPolarity(p.emotion_polarity) }));
  const dlgCoords = points.map((p, i) => ({ x: xAt(i), y: yTension(p.dialogue_ratio) }));

  const tensionPath = buildSmoothPath(tensionCoords);
  const polPath = buildSmoothPath(polCoords);
  const dlgPath = buildSmoothPath(dlgCoords);
  const tensionArea =
    tensionCoords.length > 0
      ? `${tensionPath} L ${tensionCoords[tensionCoords.length - 1].x.toFixed(1)} ${(PAD_T + plotH).toFixed(1)} L ${tensionCoords[0].x.toFixed(1)} ${(PAD_T + plotH).toFixed(1)} Z`
      : "";

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5 text-xs">
      {/* KPI Header */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-4">
          <div className="text-[11px] text-[var(--lb-ink-soft)]">全书平均冲突张力</div>
          <div className="sf-tabular mt-1 text-2xl font-bold text-[var(--lb-ai)]">
            {stats.avgTension} <span className="text-xs font-normal text-[var(--lb-ink-soft)]">/ 100</span>
          </div>
        </div>
        <div className="rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-4">
          <div className="text-[11px] text-[var(--lb-ink-soft)]">最高爽点 / 爆发章</div>
          <div className="mt-1 truncate text-base font-bold text-[var(--lb-ink)]">
            {stats.peakPoint ? `第${stats.peakPoint.chapter_number}章 · ${stats.peakPoint.title}` : "—"}
          </div>
          {stats.peakPoint && (
            <span className="lb-chip-amber mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold">
              张力 {stats.peakPoint.tension_score}
            </span>
          )}
        </div>
        <div className="rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-4">
          <div className="text-[11px] text-[var(--lb-ink-soft)]">平水期连续预警章节</div>
          <div
            className={`sf-tabular mt-1 text-2xl font-bold ${
              stats.flatCount > 0 ? "text-rose-500" : "text-emerald-500"
            }`}
          >
            {stats.flatCount} 章
          </div>
          <div className="text-[10px] text-[var(--lb-ink-muted)]">
            {stats.flatCount > 0 ? "建议排查连续低冲突片段" : "节奏抑扬错落良好"}
          </div>
        </div>
        <div className="rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-4 space-y-1.5">
          <div className="text-[11px] font-semibold text-[var(--lb-ink)]">图例说明（0 Token 实时测算）</div>
          <div className="flex flex-wrap gap-1.5 text-[10px]">
            <span className="lb-chip-blue rounded-full px-2 py-0.5 font-semibold">● 冲突张力 (0-100)</span>
            <span className="lb-chip-green rounded-full px-2 py-0.5 font-semibold">● 情绪爽压波</span>
            <span className="lb-chip-amber rounded-full px-2 py-0.5 font-semibold">┈ 对白占比 %</span>
          </div>
        </div>
      </div>

      {/* Main SVG Waveform Chart */}
      <div className="rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-[var(--lb-ink)]">
            <Activity className="h-4 w-4 text-[var(--lb-ai)]" />
            <span>分章节奏心电图 · 点击任意节点查看诊断</span>
          </div>
          <span className="text-[11px] text-[var(--lb-ink-soft)]">
            ◆ 菱形标注本章埋设或回收伏笔
          </span>
        </div>

        <div className="overflow-x-auto pb-2">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-[310px] min-w-full"
            style={{ width: `${W}px` }}
          >
            <defs>
              <linearGradient id="lbTensionFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--lb-ai)" stopOpacity="0.24" />
                <stop offset="100%" stopColor="var(--lb-ai)" stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {/* Horizontal reference lines */}
            {[25, 50, 75, 100].map((val) => {
              const y = yTension(val);
              return (
                <g key={val}>
                  <line
                    x1={PAD_L}
                    x2={W - PAD_R}
                    y1={y}
                    y2={y}
                    stroke="var(--lb-border)"
                    strokeDasharray={val === 50 ? "4 4" : "2 4"}
                  />
                  <text
                    x={PAD_L - 8}
                    y={y + 3}
                    textAnchor="end"
                    fontSize="10"
                    fill="var(--lb-ink-soft)"
                  >
                    {val}
                  </text>
                </g>
              );
            })}

            {/* Flat warning vertical highlight zones */}
            {points.map((p, i) =>
              p.flat_warning ? (
                <rect
                  key={`fw-${p.chapter_id}`}
                  x={xAt(i) - 22}
                  y={PAD_T}
                  width={44}
                  height={plotH}
                  rx={8}
                  fill="rgba(244, 63, 94, 0.08)"
                />
              ) : null,
            )}

            {/* Area & Curves */}
            {tensionArea && <path d={tensionArea} fill="url(#lbTensionFill)" />}
            {dlgPath && (
              <path
                d={dlgPath}
                fill="none"
                stroke="#d97706"
                strokeWidth="2"
                strokeDasharray="5 4"
                strokeOpacity="0.85"
              />
            )}
            {polPath && (
              <path
                d={polPath}
                fill="none"
                stroke="#10b981"
                strokeWidth="2"
                strokeOpacity="0.88"
              />
            )}
            {tensionPath && (
              <path
                d={tensionPath}
                fill="none"
                stroke="var(--lb-ai)"
                strokeWidth="3"
                strokeLinecap="round"
              />
            )}

            {/* Interactive Chapter Nodes */}
            {points.map((p, i) => {
              const cx = xAt(i);
              const cy = yTension(p.tension_score);
              const isSel = activePoint?.chapter_id === p.chapter_id;
              return (
                <g
                  key={p.chapter_id}
                  className="cursor-pointer"
                  onClick={() => setSelectedIdx(i)}
                >
                  <line
                    x1={cx}
                    x2={cx}
                    y1={PAD_T}
                    y2={PAD_T + plotH}
                    stroke={isSel ? "var(--lb-ai)" : "transparent"}
                    strokeDasharray="3 3"
                  />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isSel ? 7 : 5}
                    fill={p.flat_warning ? "#f43f5e" : "var(--lb-ai)"}
                    stroke="var(--lb-surface)"
                    strokeWidth="2"
                  />
                  <text
                    x={cx}
                    y={cy - 11}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill={p.flat_warning ? "#f43f5e" : "var(--lb-ink)"}
                  >
                    {p.tension_score}
                  </text>

                  {/* Hook markers along bottom axis */}
                  {(p.hook_planted > 0 || p.hook_resolved > 0) && (
                    <polygon
                      points={`${cx},${PAD_T + plotH - 12} ${cx + 5},${PAD_T + plotH - 7} ${cx},${PAD_T + plotH - 2} ${cx - 5},${PAD_T + plotH - 7}`}
                      fill={p.hook_resolved > 0 ? "#10b981" : "#f59e0b"}
                    />
                  )}

                  <text
                    x={cx}
                    y={PAD_T + plotH + 18}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight={isSel ? "700" : "500"}
                    fill={isSel ? "var(--lb-ai)" : "var(--lb-ink)"}
                  >
                    Ch.{p.chapter_number}
                  </text>
                  <text
                    x={cx}
                    y={PAD_T + plotH + 34}
                    textAnchor="middle"
                    fontSize="10"
                    fill="var(--lb-ink-muted)"
                  >
                    {p.title.length > 6 ? `${p.title.slice(0, 6)}…` : p.title}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Selected Chapter Inspector Card */}
      {activePoint && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="lb-chip-blue rounded-full px-2.5 py-0.5 font-semibold">
                第 {activePoint.chapter_number} 章 · {activePoint.title}
              </span>
              {activePoint.flat_warning && (
                <span className="lb-chip-rose inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold">
                  <AlertTriangle className="h-3 w-3" /> 处于平水期节奏预警段
                </span>
              )}
              {activePoint.hook_planted > 0 && (
                <span className="lb-chip-amber inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold">
                  <Anchor className="h-3 w-3" /> 埋设 {activePoint.hook_planted} 条伏笔
                </span>
              )}
              {activePoint.hook_resolved > 0 && (
                <span className="lb-chip-green inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold">
                  <Anchor className="h-3 w-3" /> 回收 {activePoint.hook_resolved} 条伏笔
                </span>
              )}
            </div>

            <div className="sf-tabular flex flex-wrap items-center gap-4 text-[11px] text-[var(--lb-ink-muted)]">
              <span className="inline-flex items-center gap-1">
                <Flame className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
                冲突张力：<strong className="text-[var(--lb-ink)]">{activePoint.tension_score}</strong>/100
              </span>
              <span>
                情绪极性：
                <strong className={activePoint.emotion_polarity >= 0 ? "text-emerald-500" : "text-rose-500"}>
                  {activePoint.emotion_polarity >= 0 ? `+${activePoint.emotion_polarity}` : activePoint.emotion_polarity}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <MessageSquare className="h-3.5 w-3.5 text-amber-500" />
                对白密度：<strong className="text-[var(--lb-ink)]">{activePoint.dialogue_ratio}%</strong>
              </span>
              <span>短段落占比：{activePoint.short_para_ratio}%</span>
              <span>正文字数：{activePoint.word_count.toLocaleString()} 字</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onJumpToChapter(activePoint.chapter_id)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--lb-ai)] px-4 py-2 font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
          >
            前往写作台调优本章 <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
