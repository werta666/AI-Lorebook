import { useState } from "react";
import { Check, Columns3, Eye, GitCompareArrows, Loader2, Sparkles } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { Modal } from "./Modal";

interface VariantsModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  chapterId: string;
  chapterTitle: string;
  currentDraft: string;
  onAdoptFull: (text: string, label: string) => Promise<void> | void;
  onOpenDiffMerge: (variantText: string, label: string) => void;
  onOpenInStudioReader?: (index: number) => void;
}

export function VariantsModal({
  open,
  onClose,
  projectId,
  chapterId,
  chapterTitle,
  currentDraft,
  onAdoptFull,
  onOpenDiffMerge,
  onOpenInStudioReader,
}: VariantsModalProps) {
  const { variantJob, startVariantJob, markVariantRead } = useAppStore();
  const [count, setCount] = useState<2 | 3>(2);
  const [instruction, setInstruction] = useState("");

  const isRunningHere = variantJob.status === "running" && variantJob.chapterId === chapterId;
  const isAnyRunning = variantJob.status === "running";
  const variants =
    variantJob.status === "done" && variantJob.chapterId === chapterId
      ? variantJob.variants
      : [];

  const generate = () => {
    void startVariantJob({
      projectId,
      chapterId,
      chapterTitle,
      count,
      instruction: instruction.trim(),
    });
  };

  return (
    <Modal open={open} onClose={onClose} title={`多版本并发抽卡 · 《${chapterTitle}》`} wide>
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3">
          <div className="inline-flex rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-0.5">
            {([2, 3] as const).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setCount(n)}
                className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${
                  count === n
                    ? "bg-[var(--lb-ai)] text-white"
                    : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                }`}
              >
                {n} 路并发抽卡
              </button>
            ))}
          </div>

          <input
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="可选统一走向约束（例：必须在鬼市门口亮出半枚残玉试探陆九）"
            className="min-w-[220px] flex-1 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] px-3 py-1.5 text-xs text-[var(--lb-ink)] placeholder:text-[var(--lb-ink-soft)] focus:border-[var(--lb-ai)] focus:outline-none"
          />

          <button
            type="button"
            disabled={isAnyRunning}
            onClick={generate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--lb-ai)] px-4 py-2 font-semibold text-white shadow-xs transition hover:bg-[var(--lb-ai-hover)] disabled:opacity-50"
          >
            {isRunningHere ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {isRunningHere ? "后台生成中..." : "生成多版对比"}
          </button>

          {isAnyRunning && (
            <button
              type="button"
              onClick={onClose}
              className="lb-chip-blue rounded-xl px-3 py-2 text-[11px] font-semibold hover:opacity-90"
            >
              转入后台继续写作 →
            </button>
          )}
        </div>

        {isRunningHere ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)] py-12 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-[var(--lb-ai)]" />
            <p className="mt-3 font-bold text-[var(--lb-ai-ink)]">
              正在后台并发生成 {variantJob.count} 版草稿…
            </p>
            <p className="mt-1 max-w-md text-[11px] text-[var(--lb-ink-muted)]">
              现在可以直接关闭此弹窗去其他页面继续创作，生成完成后右下角悬浮球会自动提醒你一键对比。
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 rounded-xl bg-[var(--lb-ai)] px-4 py-1.5 font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
            >
              先关弹窗去忙别的
            </button>
          </div>
        ) : variants.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--lb-border)] bg-[var(--lb-elevated)] py-12 text-center">
            <Columns3 className="h-8 w-8 text-[var(--lb-ai)] opacity-80" />
            <p className="mt-2 font-semibold text-[var(--lb-ink)]">
              同章异步并发试演：潜台词版 / 高能冲突版 / 反转破局版
            </p>
            <p className="mt-1 max-w-md text-[11px] text-[var(--lb-ink-muted)]">
              提交后支持关闭弹窗继续工作，完成后右下角悬浮球通知，并在「沉浸写作台」顶部直接切换各版本全文对比。
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {onOpenInStudioReader && (
              <div className="flex items-center justify-between rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3.5 py-2">
                <span className="text-[11px] text-[var(--lb-ink-muted)]">
                  已就绪 {variants.length} 版：建议直接切回写作台正文纸张大屏阅览各版本文案
                </span>
                <button
                  type="button"
                  onClick={() => {
                    markVariantRead();
                    onOpenInStudioReader(0);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--lb-ai)] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
                >
                  <Eye className="h-3.5 w-3.5" /> 在沉浸写作台大屏对比阅览 →
                </button>
              </div>
            )}

            <div className={`grid gap-3 ${variants.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
              {variants.map((v, idx) => (
                <div
                  key={v.index}
                  className="flex flex-col overflow-hidden rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] shadow-xs"
                >
                  <div className="border-b border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3.5 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[var(--lb-ink)]">{v.label}</span>
                      <div className="flex items-center gap-1.5">
                        <span className="lb-chip-blue sf-tabular rounded-full px-2 py-0.5 text-[10px] font-semibold">
                          {v.word_count} 字
                        </span>
                        <span className="lb-chip-amber sf-tabular rounded-full px-2 py-0.5 text-[10px] font-semibold">
                          对话 {v.dialogue_ratio}%
                        </span>
                      </div>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[10px] text-[var(--lb-ink-muted)]">{v.angle}</p>
                  </div>

                  <div className="sf-serif max-h-[340px] flex-1 overflow-y-auto whitespace-pre-wrap p-3.5 text-xs leading-relaxed text-[var(--lb-ink)]">
                    {v.content}
                  </div>

                  <div className="flex items-center gap-2 border-t border-[var(--lb-border)] bg-[var(--lb-elevated)] p-2.5">
                    <button
                      type="button"
                      onClick={async () => {
                        markVariantRead();
                        await onAdoptFull(v.content, v.label);
                        onClose();
                      }}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[var(--lb-ai)] py-1.5 text-[11px] font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
                    >
                      <Check className="h-3.5 w-3.5" /> 整版入稿
                    </button>
                    {currentDraft.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          markVariantRead();
                          onOpenDiffMerge(v.content, v.label);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]"
                      >
                        <GitCompareArrows className="h-3.5 w-3.5" /> Diff 合并
                      </button>
                    )}
                    {onOpenInStudioReader && (
                      <button
                        type="button"
                        onClick={() => {
                          markVariantRead();
                          onOpenInStudioReader(idx);
                          onClose();
                        }}
                        title="在写作台主稿区大屏阅览此版"
                        className="rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-1.5 text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
