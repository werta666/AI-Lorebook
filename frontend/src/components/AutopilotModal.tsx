import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Square,
  Zap,
} from "lucide-react";
import { api } from "../api/client";
import type {
  AutopilotJob,
  AutopilotStage,
  Chapter,
  Project,
} from "../api/types";
import { useAppStore } from "../store/useAppStore";
import { Modal } from "./Modal";

const STAGES: { key: AutopilotStage; label: string }[] = [
  { key: "plan", label: "1 规划" },
  { key: "write", label: "2 写作" },
  { key: "audit", label: "3 审稿" },
  { key: "revise", label: "4 精修" },
  { key: "settle", label: "5 结算" },
];

interface AutopilotModalProps {
  open: boolean;
  onClose: () => void;
  project: Project;
  chapters: Chapter[];
  defaultVolumeId?: string;
  onCompleted?: () => Promise<void> | void;
}

export function AutopilotModal({
  open,
  onClose,
  project,
  chapters,
  defaultVolumeId = "",
  onCompleted,
}: AutopilotModalProps) {
  const { setTab, setChapterId, notify } = useAppStore();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [autoFixBlocking, setAutoFixBlocking] = useState(true);
  const [skipAIAudit, setSkipAIAudit] = useState(false);
  const [continueOnResidual, setContinueOnResidual] = useState(true);
  const [autoCommit, setAutoCommit] = useState(true);
  const [forceReplan, setForceReplan] = useState(false);
  const [targetCount, setTargetCount] = useState(0);
  const [autoRollVolume, setAutoRollVolume] = useState(true);
  const [chaptersPerVolume, setChaptersPerVolume] = useState(20);
  const [instruction, setInstruction] = useState("");

  const [addingStubs, setAddingStubs] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [activeJob, setActiveJob] = useState<AutopilotJob | null>(null);
  const lastCompletedRef = useRef<number>(-1);
  const prevStatusRef = useRef<string>("");

  const orderedChapters = useMemo(
    () => [...chapters].sort((a, b) => a.chapter_number - b.chapter_number),
    [chapters],
  );

  const running = activeJob?.status === "running";

  const refreshJobs = async () => {
    try {
      const jobs = await api.listAutopilotJobs(project.id);
      const latest = jobs[0] ?? null;
      setActiveJob(latest);
      if (latest) {
        const progressed = lastCompletedRef.current >= 0 && latest.completed > lastCompletedRef.current;
        const justFinished = prevStatusRef.current === "running" && latest.status !== "running";
        lastCompletedRef.current = latest.completed;
        prevStatusRef.current = latest.status;
        if (progressed || justFinished) {
          await onCompleted?.();
        }
        if (justFinished) {
          if (latest.status === "paused") {
            notify(latest.pause_reason || "检测到冲突或暂停，可断点续跑", "error");
          } else if (latest.status === "completed") {
            notify(`后台连写完成：${latest.completed}/${latest.total} 章`, "success");
          } else if (latest.status === "failed") {
            notify(latest.error_message || "后台连写任务失败", "error");
          }
        }
      }
    } catch {
      // Ignore transient poll errors while modal is open
    }
  };

  useEffect(() => {
    if (!open) return;
    lastCompletedRef.current = -1;
    prevStatusRef.current = "";
    const pending = orderedChapters
      .filter((c) => c.status !== "committed")
      .map((c) => c.id);
    setSelectedIds(pending.length > 0 ? pending : orderedChapters.slice(-1).map((c) => c.id));
    void refreshJobs();
  }, [open, project.id]);

  useEffect(() => {
    if (!open || !running) return;
    const timer = window.setInterval(() => {
      void refreshJobs();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [open, running, project.id]);

  const toggleId = (id: string) => {
    if (running) return;
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const addThreeStubs = async () => {
    if (running) return;
    setAddingStubs(true);
    try {
      const maxNum = orderedChapters.reduce((m, c) => Math.max(m, c.chapter_number), 0);
      const volId = defaultVolumeId || orderedChapters[0]?.volume_id || "";
      const createdIds: string[] = [];
      for (let i = 1; i <= 3; i++) {
        const ch = await api.createChapter(project.id, {
          volume_id: volId,
          chapter_number: maxNum + i,
          title: `第${maxNum + i}章（待 AI 规划）`,
          outline: "延续前章因果推进主线并埋设下章钩子。",
        });
        createdIds.push(ch.id);
      }
      await onCompleted?.();
      setSelectedIds((prev) => [...prev, ...createdIds]);
      notify("已追加 3 章占位并加入队列", "success");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setAddingStubs(false);
    }
  };

  const startQueue = async () => {
    if (selectedIds.length === 0 && targetCount <= 0) {
      notify("请勾选章节或设置长线目标章数", "error");
      return;
    }
    setSubmitting(true);
    try {
      const job = await api.startAutopilotJob(project.id, {
        chapter_ids: selectedIds,
        target_count: targetCount > 0 ? targetCount : undefined,
        auto_roll_volume: targetCount > 0 ? autoRollVolume : false,
        chapters_per_volume: chaptersPerVolume,
        auto_fix_blocking: autoFixBlocking,
        skip_ai_audit: skipAIAudit,
        continue_on_residual: continueOnResidual,
        auto_commit: autoCommit,
        force_replan: forceReplan,
        instruction,
      });
      lastCompletedRef.current = job.completed;
      prevStatusRef.current = job.status;
      setActiveJob(job);
      notify("后台长线连写已启动，关闭弹窗或刷新不断跑", "success");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const stopQueue = async () => {
    if (!activeJob) return;
    try {
      const updated = await api.cancelAutopilotJob(activeJob.id);
      setActiveJob(updated);
      notify("已请求中止后台任务", "info");
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const resumeQueue = async () => {
    if (!activeJob) return;
    setSubmitting(true);
    try {
      const resumed = await api.resumeAutopilotJob(activeJob.id);
      lastCompletedRef.current = resumed.completed;
      prevStatusRef.current = resumed.status;
      setActiveJob(resumed);
      notify("已从断点续跑", "success");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const queuedChapters = orderedChapters.filter((c) => selectedIds.includes(c.id));
  const canResume =
    activeJob != null &&
    (activeJob.status === "paused" || activeJob.status === "cancelled" || activeJob.status === "failed");
  const totalLabel = targetCount > 0 ? Math.max(targetCount, queuedChapters.length) : queuedChapters.length;

  return (
    <Modal open={open} onClose={onClose} title={`⚡ 千章长线后台连写 · 《${project.title}》`} wide>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-800">
        <span>后台持久化运行：关闭弹窗、切换页面或刷新浏览器均不中断；异常中断可一键断点续跑。</span>
        {activeJob && (
          <span className="font-semibold">
            状态：{activeJob.status} · {activeJob.completed}/{activeJob.total} 章
          </span>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Chapter Selection & Long-Form Controls */}
        <div className="space-y-3 lg:col-span-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900">
              待连写章节 ({selectedIds.length}/{orderedChapters.length})
            </span>
            <button
              type="button"
              disabled={running || addingStubs}
              onClick={() => void addThreeStubs()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <Plus className="h-3 w-3" /> {addingStubs ? "创建中..." : "追加 3 章占位"}
            </button>
          </div>

          <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
            {orderedChapters.length === 0 ? (
              <p className="py-5 text-center text-xs text-slate-400">暂无章节，可直接设下方「目标连写章数」自动开写。</p>
            ) : (
              orderedChapters.map((ch) => {
                const checked = selectedIds.includes(ch.id);
                const doneByJob = activeJob?.completed_ids?.includes(ch.id);
                const isPaused = activeJob?.status === "paused" && activeJob.paused_chapter_id === ch.id;
                const isRunning = running && activeJob?.current_chapter_id === ch.id;
                return (
                  <label
                    key={ch.id}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                      isPaused
                        ? "border-rose-400 bg-rose-50"
                        : isRunning
                          ? "border-indigo-500 bg-indigo-50"
                          : checked
                            ? "border-indigo-200 bg-white"
                            : "border-transparent bg-transparent opacity-70 hover:bg-white"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        disabled={running}
                        checked={checked}
                        onChange={() => toggleId(ch.id)}
                        className="accent-indigo-600"
                      />
                      <span className="truncate font-medium text-slate-900">
                        Ch.{ch.chapter_number} · {ch.title}
                      </span>
                    </div>
                    <span className="sf-tabular shrink-0 text-[10px] text-slate-500">
                      {doneByJob
                        ? "✓ 已完成"
                        : isPaused
                          ? "熔断暂停"
                          : isRunning
                            ? "推进中"
                            : ch.status === "committed"
                              ? "已定稿"
                              : `${ch.word_count}字`}
                    </span>
                  </label>
                );
              })
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">长线目标章数</span>
              <div className="flex items-center gap-1">
                {[0, 10, 30, 100].map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={running}
                    onClick={() => setTargetCount(n)}
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-medium border ${
                      targetCount === n
                        ? "border-indigo-600 bg-indigo-600 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300"
                    }`}
                  >
                    {n === 0 ? "按勾选" : `${n}章`}
                  </button>
                ))}
                <input
                  type="number"
                  min={0}
                  max={1000}
                  disabled={running}
                  value={targetCount}
                  onChange={(e) => setTargetCount(Math.max(0, Number(e.target.value) || 0))}
                  className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-center text-[11px]"
                />
              </div>
            </div>

            {targetCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2">
                <label className="flex cursor-pointer items-center gap-1.5 text-slate-700">
                  <input
                    type="checkbox"
                    disabled={running}
                    checked={autoRollVolume}
                    onChange={(e) => setAutoRollVolume(e.target.checked)}
                    className="accent-indigo-600"
                  />
                  <span>自动滚卷总结并开新故事线</span>
                </label>
                <div className="flex items-center gap-1 text-[11px] text-slate-600">
                  <span>每</span>
                  <input
                    type="number"
                    min={2}
                    max={100}
                    disabled={running || !autoRollVolume}
                    value={chaptersPerVolume}
                    onChange={(e) => setChaptersPerVolume(Math.max(2, Number(e.target.value) || 20))}
                    className="w-12 rounded-lg border border-slate-200 bg-white px-1.5 py-0.5 text-center text-[11px]"
                  />
                  <span>章换卷</span>
                </div>
              </div>
            )}

            <div className="space-y-1.5 border-t border-slate-200 pt-2">
              <label className="flex cursor-pointer items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  disabled={running}
                  checked={autoFixBlocking}
                  onChange={(e) => setAutoFixBlocking(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>遇阻塞冲突自动定点精修（最多 2 轮强自愈，仍冲突才熔断）</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  disabled={running}
                  checked={autoCommit}
                  onChange={(e) => setAutoCommit(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>审稿无阻塞后自动结算并提交正史</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  disabled={running}
                  checked={forceReplan}
                  onChange={(e) => setForceReplan(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>忽略已有规划，每章重新生成节拍</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  disabled={running}
                  checked={skipAIAudit}
                  onChange={(e) => setSkipAIAudit(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>快速模式：仅零 Token 静态硬检（跳过 AI 深度审稿，提速 2–3 倍）</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  disabled={running}
                  checked={continueOnResidual}
                  onChange={(e) => setContinueOnResidual(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>长线不断跑：2 轮外科自愈后仅剩 AI 疑点时记提示继续连写（死人复活仍熔断）</span>
              </label>
            </div>
          </div>

          <textarea
            rows={2}
            disabled={running}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="全局节奏指令（可选，例如：保持压迫悬疑节奏，章末留钩子）"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
          />

          <div className="flex gap-2">
            {running ? (
              <button
                type="button"
                onClick={() => void stopQueue()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-xs font-semibold text-white hover:bg-rose-700"
              >
                <Square className="h-3.5 w-3.5 fill-current" /> 中止后台任务
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting || totalLabel === 0}
                  onClick={() => void startQueue()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" /> 启动后台连写（{totalLabel} 章）
                </button>
                {canResume && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void resumeQueue()}
                    className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> 断点续跑
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Right: Visual Stage Stepper, Logs & Live Preview */}
        <div className="flex flex-col gap-3 lg:col-span-7">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="mb-2.5 flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                <Zap className="h-3.5 w-3.5 text-indigo-600" />
                {running && activeJob?.current_chapter_number
                  ? `第 ${activeJob.current_chapter_number} 章推进中 (${activeJob.completed}/${activeJob.total})`
                  : activeJob
                    ? `最近任务（${activeJob.status}）· 已完成 ${activeJob.completed}/${activeJob.total} 章`
                    : "5 阶段闭环 + 自动滚卷流水线就绪"}
              </span>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {STAGES.map((st) => {
                const curStage = activeJob?.current_stage || "";
                const isCur = running && curStage === st.key;
                const stageOrder = STAGES.findIndex((x) => x.key === curStage);
                const myOrder = STAGES.findIndex((x) => x.key === st.key);
                const passed = running && stageOrder > myOrder;
                return (
                  <div
                    key={st.key}
                    className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                      isCur
                        ? "border-indigo-500 bg-indigo-600 text-white"
                        : passed
                          ? "border-emerald-500/40 bg-emerald-50 text-emerald-700"
                          : "border-slate-200 bg-white text-slate-500"
                    }`}
                  >
                    {isCur && <Loader2 className="h-3 w-3 animate-spin" />}
                    {passed && <CheckCircle2 className="h-3 w-3" />}
                    <span>{st.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {activeJob && (activeJob.status === "paused" || activeJob.status === "failed") && (() => {
            const rawReason = activeJob.pause_reason || activeJob.error_message || "任务已暂停";
            const [headline, ...details] = rawReason.split("\n").filter(Boolean);
            return (
              <div className="space-y-2 rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-1.5 font-semibold text-rose-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{headline}</span>
                  </div>
                  {activeJob.paused_chapter_id && (
                    <button
                      type="button"
                      onClick={() => {
                        setChapterId(activeJob.paused_chapter_id);
                        onClose();
                        setTab("studio");
                      }}
                      className="shrink-0 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                    >
                      去写作台处理
                    </button>
                  )}
                </div>
                {details.length > 0 && (
                  <div className="space-y-1 border-t border-rose-200 pt-2">
                    {details.map((line, i) => (
                      <p key={`pause-detail-${i}`} className="text-[11px] leading-relaxed text-rose-700">
                        {line}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {(activeJob?.logs?.length ?? 0) > 0 && (
            <div className="max-h-28 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
              {(activeJob?.logs ?? []).slice(-10).map((line, i) => (
                <div key={`job-log-${i}`} className="truncate">
                  · {line}
                </div>
              ))}
            </div>
          )}

          <div className="flex min-h-[200px] flex-1 flex-col rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500">
              <span>实时流式生成预览</span>
              <span className="sf-tabular">{(activeJob?.live_preview || "").replace(/\s+/g, "").length} 字</span>
            </div>
            <div className="max-h-52 flex-1 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
              {activeJob?.live_preview ||
                "点击左侧「启动后台连写」，系统将自动完成：规划节拍 → 流式成文 → 静态与7维审稿 → 定点精修 → 增量结算入库 → 满卷自动总结并滚入下一卷。"}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
