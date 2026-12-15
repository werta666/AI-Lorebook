import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Play,
  Plus,
  Square,
  Zap,
} from "lucide-react";
import { api, postSSE } from "../api/client";
import type {
  AutopilotChapterDoneEvent,
  AutopilotDoneEvent,
  AutopilotPausedEvent,
  AutopilotStage,
  AutopilotStepEvent,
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
  const [autoCommit, setAutoCommit] = useState(true);
  const [forceReplan, setForceReplan] = useState(false);
  const [instruction, setInstruction] = useState("");

  const [running, setRunning] = useState(false);
  const [addingStubs, setAddingStubs] = useState(false);
  const [activeStep, setActiveStep] = useState<AutopilotStepEvent | null>(null);
  const [doneMap, setDoneMap] = useState<Record<string, AutopilotChapterDoneEvent>>({});
  const [pausedInfo, setPausedInfo] = useState<AutopilotPausedEvent | null>(null);
  const [previewText, setPreviewText] = useState("");
  const [thinkChars, setThinkChars] = useState(0);
  const [finalSummary, setFinalSummary] = useState<AutopilotDoneEvent | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const lastStepChRef = useRef<string>("");

  const orderedChapters = useMemo(
    () => [...chapters].sort((a, b) => a.chapter_number - b.chapter_number),
    [chapters],
  );

  useEffect(() => {
    if (!open) return;
    const pending = orderedChapters
      .filter((c) => c.status !== "committed")
      .map((c) => c.id);
    setSelectedIds(pending.length > 0 ? pending : orderedChapters.slice(-1).map((c) => c.id));
    setPausedInfo(null);
    setFinalSummary(null);
  }, [open, orderedChapters.length]);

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
    if (selectedIds.length === 0) {
      notify("请至少勾选 1 个章节", "error");
      return;
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunning(true);
    setActiveStep(null);
    setDoneMap({});
    setPausedInfo(null);
    setFinalSummary(null);
    setPreviewText("");
    setThinkChars(0);
    lastStepChRef.current = "";

    await postSSE<AutopilotDoneEvent>(
      `/api/projects/${project.id}/ai/autopilot`,
      {
        chapter_ids: selectedIds,
        auto_fix_blocking: autoFixBlocking,
        auto_commit: autoCommit,
        force_replan: forceReplan,
        instruction,
      },
      {
        onDelta: (t) => {
          setPreviewText((prev) => prev + t);
        },
        onThinking: (t) => {
          setThinkChars((c) => c + t.length);
        },
        onEvent: (eventName, payload) => {
          if (eventName === "step") {
            const st = payload as AutopilotStepEvent;
            setActiveStep(st);
            if (st.stage === "write" && lastStepChRef.current !== `${st.chapter_id}-write`) {
              lastStepChRef.current = `${st.chapter_id}-write`;
              setPreviewText("");
            } else if (st.stage === "revise" && lastStepChRef.current !== `${st.chapter_id}-revise`) {
              lastStepChRef.current = `${st.chapter_id}-revise`;
              setPreviewText("");
            }
          } else if (eventName === "chapter_done") {
            const info = payload as AutopilotChapterDoneEvent;
            setDoneMap((m) => ({ ...m, [info.chapter_id]: info }));
          } else if (eventName === "paused") {
            setPausedInfo(payload as AutopilotPausedEvent);
          }
        },
        onDone: async (summary) => {
          abortRef.current = null;
          setRunning(false);
          setFinalSummary(summary);
          await onCompleted?.();
          if (summary.paused) {
            notify(summary.pause_reason || "检测到阻塞级冲突，队列已熔断暂停", "error");
          } else {
            notify(`批量连写完成：成功推进 ${summary.completed}/${summary.total} 章`, "success");
          }
        },
        onError: async (msg) => {
          abortRef.current = null;
          setRunning(false);
          await onCompleted?.();
          notify(msg, msg === "已停止生成" ? "info" : "error");
        },
      },
      ctrl.signal,
    );
  };

  const stopQueue = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
  };

  const queuedChapters = orderedChapters.filter((c) => selectedIds.includes(c.id));

  return (
    <Modal open={open} onClose={running ? stopQueue : onClose} title={`⚡ 无人值守批量连写队列 · 《${project.title}》`} wide>
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Chapter Selection & Rules */}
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

          <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
            {orderedChapters.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">暂无章节，点击右上角追加占位。</p>
            ) : (
              orderedChapters.map((ch) => {
                const checked = selectedIds.includes(ch.id);
                const doneInfo = doneMap[ch.id];
                const isPaused = pausedInfo?.chapter_id === ch.id;
                const isRunning = activeStep?.chapter_id === ch.id && running;
                return (
                  <label
                    key={ch.id}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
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
                      {doneInfo
                        ? doneInfo.committed
                          ? "✓ 已定稿"
                          : "✓ 已结算"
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
            <label className="flex cursor-pointer items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                disabled={running}
                checked={autoFixBlocking}
                onChange={(e) => setAutoFixBlocking(e.target.checked)}
                className="accent-indigo-600"
              />
              <span>遇阻塞冲突自动定点精修 1 轮（再失败则熔断）</span>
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
          </div>

          <textarea
            rows={2}
            disabled={running}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="全局节奏指令（可选，例如：保持压迫悬疑节奏，章末留钩子）"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
          />

          {running ? (
            <button
              type="button"
              onClick={stopQueue}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-xs font-semibold text-white hover:bg-rose-700"
            >
              <Square className="h-3.5 w-3.5 fill-current" /> 立即中止队列
            </button>
          ) : (
            <button
              type="button"
              disabled={queuedChapters.length === 0}
              onClick={() => void startQueue()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" /> 启动连写流水线（{queuedChapters.length} 章）
            </button>
          )}
        </div>

        {/* Right: Visual Stage Stepper & Live Stream */}
        <div className="flex flex-col gap-3 lg:col-span-7">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="mb-2.5 flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                <Zap className="h-3.5 w-3.5 text-indigo-600" />
                {activeStep
                  ? `第 ${activeStep.chapter_number} 章《${activeStep.title}》 (${activeStep.index + 1}/${activeStep.total})`
                  : finalSummary
                    ? `队列结束 · 完成 ${finalSummary.completed}/${finalSummary.total} 章`
                    : "5 阶段闭环流水线就绪"}
              </span>
              {thinkChars > 0 && (
                <span className="sf-tabular text-[11px] text-slate-500">
                  推理思考 {thinkChars} 字
                </span>
              )}
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {STAGES.map((st) => {
                const isCur = running && activeStep?.stage === st.key;
                const stageOrder = STAGES.findIndex((x) => x.key === activeStep?.stage);
                const myOrder = STAGES.findIndex((x) => x.key === st.key);
                const passed = activeStep && stageOrder > myOrder;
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

          {pausedInfo && (
            <div className="space-y-2 rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-rose-800">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{pausedInfo.reason}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setChapterId(pausedInfo.chapter_id);
                    onClose();
                    setTab("studio");
                  }}
                  className="shrink-0 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                >
                  去写作台处理
                </button>
              </div>
              <div className="space-y-1">
                {(pausedInfo.findings ?? []).slice(0, 3).map((f) => (
                  <p key={f.code} className="text-[11px] text-rose-700">
                    · [{f.code}] {f.reason}
                  </p>
                ))}
              </div>
            </div>
          )}

          <div className="flex min-h-[250px] flex-1 flex-col rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500">
              <span>实时流式生成预览</span>
              <span className="sf-tabular">{previewText.replace(/\s+/g, "").length} 字</span>
            </div>
            <div className="max-h-60 flex-1 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
              {previewText || "点击左侧「启动连写流水线」，系统将自动完成：规划节拍 → 流式成文 → 静态与7维审稿 → 定点精修 → 增量结算入库。"}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
