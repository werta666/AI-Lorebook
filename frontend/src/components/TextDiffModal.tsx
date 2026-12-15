import { useMemo } from "react";
import { RotateCcw } from "lucide-react";
import { Modal } from "./Modal";

interface DiffLine {
  kind: "same" | "del" | "add";
  text: string;
}

function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const a = beforeText.replace(/\r\n/g, "\n").split("\n");
  const b = afterText.replace(/\r\n/g, "\n").split("\n");
  const m = a.length;
  const n = b.length;

  // Guard against overly huge chapter line counts
  if (m * n > 250000) {
    return [
      ...a.map((text): DiffLine => ({ kind: "del", text })),
      ...b.map((text): DiffLine => ({ kind: "add", text })),
    ];
  }

  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ kind: "del", text: a[i] });
      i++;
    } else {
      out.push({ kind: "add", text: b[j] });
      j++;
    }
  }
  while (i < m) out.push({ kind: "del", text: a[i++] });
  while (j < n) out.push({ kind: "add", text: b[j++] });
  return out;
}

export function TextDiffModal({
  open,
  onClose,
  title = "文本修订对比 (Diff)",
  beforeLabel = "上一版",
  afterLabel = "当前版",
  beforeText,
  afterText,
  onRevert,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  beforeLabel?: string;
  afterLabel?: string;
  beforeText: string;
  afterText: string;
  onRevert?: () => void;
}) {
  const lines = useMemo(() => computeLineDiff(beforeText, afterText), [beforeText, afterText]);
  const addedCount = lines.filter((l) => l.kind === "add").length;
  const delCount = lines.filter((l) => l.kind === "del").length;

  return (
    <Modal open={open} onClose={onClose} title={title} wide>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3">
            <span className="rounded-md bg-rose-500/15 px-2 py-0.5 font-medium text-rose-400 sf-tabular">
              -{delCount} 行（{beforeLabel}）
            </span>
            <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-400 sf-tabular">
              +{addedCount} 行（{afterLabel}）
            </span>
          </div>
          {onRevert && (
            <button
              type="button"
              onClick={() => {
                onRevert();
                onClose();
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" /> 撤回至{beforeLabel}
            </button>
          )}
        </div>

        <div className="max-h-[60vh] overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-3 font-mono text-xs leading-relaxed">
          {lines.map((line, idx) => (
            <div
              key={idx}
              className={`whitespace-pre-wrap rounded px-2 py-0.5 ${
                line.kind === "add"
                  ? "bg-emerald-500/15 text-emerald-300"
                  : line.kind === "del"
                    ? "bg-rose-500/15 text-rose-300 line-through opacity-80"
                    : "text-slate-600"
              }`}
            >
              <span className="mr-2 inline-block w-3 select-none opacity-60">
                {line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}
              </span>
              {line.text || " "}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
