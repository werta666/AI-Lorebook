import { AlertCircle, Columns3, Loader2, Sparkles, X } from "lucide-react";
import { useAppStore } from "../store/useAppStore";

export function BackgroundTaskOrb() {
  const {
    variantJob,
    setProjectId,
    setChapterId,
    setTab,
    markVariantRead,
    clearVariantJob,
  } = useAppStore();

  if (variantJob.status === "idle") return null;

  const openResult = () => {
    if (variantJob.projectId) setProjectId(variantJob.projectId);
    if (variantJob.chapterId) setChapterId(variantJob.chapterId);
    setTab("studio");
    markVariantRead();
  };

  return (
    <div className="fixed right-24 bottom-6 z-40 flex items-center gap-2 sm:right-40">
      <div
        onClick={openResult}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") openResult();
        }}
        className={`lb-tactile-card group flex cursor-pointer items-center gap-2.5 rounded-full border px-4 py-2.5 text-xs font-semibold shadow-lg transition hover:scale-[1.02] ${
          variantJob.status === "error"
            ? "lb-chip-rose"
            : variantJob.status === "done"
              ? "border-[var(--lb-ai)] bg-[var(--lb-ai)] text-white"
              : "border-[var(--lb-ai-border)] bg-[var(--lb-surface)] text-[var(--lb-ink)]"
        }`}
      >
        {variantJob.status === "running" && (
          <>
            <Loader2 className="h-4 w-4 animate-spin text-[var(--lb-ai)]" />
            <span>
              后台并发生成 {variantJob.count} 版草稿中 · 《{variantJob.chapterTitle || "当前章节"}》
            </span>
          </>
        )}

        {variantJob.status === "done" && (
          <>
            <span className="relative flex h-2.5 w-2.5">
              {variantJob.unread && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-80" />
              )}
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-300" />
            </span>
            <Columns3 className="h-4 w-4" />
            <span>
              《{variantJob.chapterTitle || "本章节"}》{variantJob.variants.length} 版草稿已就绪 · 点击对比
            </span>
            <Sparkles className="h-3.5 w-3.5 opacity-85" />
          </>
        )}

        {variantJob.status === "error" && (
          <>
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="max-w-xs truncate">抽卡失败：{variantJob.error}</span>
          </>
        )}

        {variantJob.status !== "running" && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              clearVariantJob();
            }}
            aria-label="关闭悬浮通知"
            className="ml-1 rounded-full p-0.5 opacity-75 transition hover:bg-black/20 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
