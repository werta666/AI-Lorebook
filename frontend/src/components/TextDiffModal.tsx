import { useEffect, useMemo, useState } from "react";
import { Check, CheckCheck, Columns2, FileCode2, RotateCcw, X } from "lucide-react";
import { Modal } from "./Modal";

interface DiffLine {
  kind: "same" | "del" | "add";
  text: string;
}

interface ParaHunk {
  id: number;
  kind: "same" | "changed";
  beforeParas: string[];
  afterParas: string[];
}

function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const a = beforeText.replace(/\r\n/g, "\n").split("\n");
  const b = afterText.replace(/\r\n/g, "\n").split("\n");
  const m = a.length;
  const n = b.length;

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

function computeParagraphHunks(lines: DiffLine[]): ParaHunk[] {
  const hunks: ParaHunk[] = [];
  let hid = 0;
  let i = 0;
  while (i < lines.length) {
    if (lines[i].kind === "same") {
      const same: string[] = [];
      while (i < lines.length && lines[i].kind === "same") {
        same.push(lines[i].text);
        i++;
      }
      hunks.push({ id: hid++, kind: "same", beforeParas: same, afterParas: same });
    } else {
      const beforeParas: string[] = [];
      const afterParas: string[] = [];
      while (i < lines.length && lines[i].kind !== "same") {
        if (lines[i].kind === "del") beforeParas.push(lines[i].text);
        else afterParas.push(lines[i].text);
        i++;
      }
      hunks.push({ id: hid++, kind: "changed", beforeParas, afterParas });
    }
  }
  return hunks;
}

export function TextDiffModal({
  open,
  onClose,
  title = "文本逐段对比与采纳 (Diff)",
  beforeLabel = "上一版",
  afterLabel = "新修订版",
  beforeText,
  afterText,
  onRevert,
  onApplyMerged,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  beforeLabel?: string;
  afterLabel?: string;
  beforeText: string;
  afterText: string;
  onRevert?: () => void;
  onApplyMerged?: (mergedText: string) => void;
}) {
  const [viewTab, setViewTab] = useState<"hunks" | "lines">("hunks");
  const lines = useMemo(() => computeLineDiff(beforeText, afterText), [beforeText, afterText]);
  const hunks = useMemo(() => computeParagraphHunks(lines), [lines]);
  const changedHunks = useMemo(() => hunks.filter((h) => h.kind === "changed"), [hunks]);

  // choices[hunkId]: "after" (adopt new) | "before" (keep original)
  const [choices, setChoices] = useState<Record<number, "after" | "before">>({});

  useEffect(() => {
    if (!open) return;
    const init: Record<number, "after" | "before"> = {};
    for (const h of hunks) {
      if (h.kind === "changed") init[h.id] = "after";
    }
    setChoices(init);
  }, [open, beforeText, afterText]);

  const addedCount = lines.filter((l) => l.kind === "add").length;
  const delCount = lines.filter((l) => l.kind === "del").length;
  const adoptedCount = changedHunks.filter((h) => (choices[h.id] ?? "after") === "after").length;

  const setAllChoices = (val: "after" | "before") => {
    const next: Record<number, "after" | "before"> = {};
    for (const h of changedHunks) next[h.id] = val;
    setChoices(next);
  };

  const applyMerge = () => {
    const outLines: string[] = [];
    for (const h of hunks) {
      if (h.kind === "same") {
        outLines.push(...h.afterParas);
      } else {
        const pick = choices[h.id] ?? "after";
        outLines.push(...(pick === "after" ? h.afterParas : h.beforeParas));
      }
    }
    onApplyMerged?.(outLines.join("\n"));
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={title} wide>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-0.5">
              <button
                type="button"
                onClick={() => setViewTab("hunks")}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  viewTab === "hunks"
                    ? "bg-[var(--lb-ai)] text-white"
                    : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" /> 逐段采纳 ({changedHunks.length} 处)
              </button>
              <button
                type="button"
                onClick={() => setViewTab("lines")}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  viewTab === "lines"
                    ? "bg-[var(--lb-ai)] text-white"
                    : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                }`}
              >
                <FileCode2 className="h-3.5 w-3.5" /> 全文行对比
              </button>
            </div>

            <span className="lb-chip-rose sf-tabular rounded-full px-2.5 py-0.5 font-semibold">
              -{delCount} 行（{beforeLabel}）
            </span>
            <span className="lb-chip-green sf-tabular rounded-full px-2.5 py-0.5 font-semibold">
              +{addedCount} 行（{afterLabel}）
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {viewTab === "hunks" && onApplyMerged && changedHunks.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setAllChoices("after")}
                  className="lb-chip-green rounded-lg px-2.5 py-1 text-[11px] font-semibold hover:opacity-90"
                >
                  全部采纳新稿
                </button>
                <button
                  type="button"
                  onClick={() => setAllChoices("before")}
                  className="lb-chip-neutral rounded-lg px-2.5 py-1 text-[11px] font-semibold hover:opacity-90"
                >
                  全部保留原稿
                </button>
              </>
            )}
            {onRevert && (
              <button
                type="button"
                onClick={() => {
                  onRevert();
                  onClose();
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]"
              >
                <RotateCcw className="h-3 w-3" /> 整章撤回{beforeLabel}
              </button>
            )}
          </div>
        </div>

        {viewTab === "hunks" ? (
          <div className="max-h-[58vh] space-y-2.5 overflow-y-auto rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3.5 text-xs">
            {changedHunks.length === 0 ? (
              <div className="py-10 text-center text-[var(--lb-ink-muted)]">
                两版正文完全一致，没有可采纳差异。
              </div>
            ) : (
              hunks.map((h) => {
                if (h.kind === "same") {
                  const preview = h.afterParas.filter(Boolean);
                  if (preview.length === 0) return null;
                  return (
                    <div
                      key={h.id}
                      className="rounded-xl border border-transparent px-3 py-1.5 text-[11px] leading-relaxed text-[var(--lb-ink-soft)]"
                    >
                      {preview.length <= 2 ? (
                        preview.map((p, k) => <p key={k}>{p}</p>)
                      ) : (
                        <p>
                          ……（未改动 {preview.length} 段：{preview[0].slice(0, 28)}...）
                        </p>
                      )}
                    </div>
                  );
                }

                const pick = choices[h.id] ?? "after";
                return (
                  <div
                    key={h.id}
                    className="overflow-hidden rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] shadow-xs"
                  >
                    <div className="flex items-center justify-between border-b border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3.5 py-2">
                      <span className="font-semibold text-[var(--lb-ink)]">
                        修订块 #{changedHunks.findIndex((c) => c.id === h.id) + 1}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setChoices((p) => ({ ...p, [h.id]: "before" }))}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                            pick === "before"
                              ? "bg-[var(--lb-ink)] text-[var(--lb-bg)]"
                              : "lb-chip-neutral opacity-75 hover:opacity-100"
                          }`}
                        >
                          <X className="h-3 w-3" /> 保留{beforeLabel}
                        </button>
                        <button
                          type="button"
                          onClick={() => setChoices((p) => ({ ...p, [h.id]: "after" }))}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                            pick === "after"
                              ? "bg-emerald-600 text-white"
                              : "lb-chip-green opacity-75 hover:opacity-100"
                          }`}
                        >
                          <Check className="h-3 w-3" /> 采纳{afterLabel}
                        </button>
                      </div>
                    </div>

                    <div className="grid divide-y divide-[var(--lb-border)] md:grid-cols-2 md:divide-x md:divide-y-0">
                      <div
                        className={`p-3 transition ${
                          pick === "before" ? "bg-[var(--lb-surface)]" : "opacity-60"
                        }`}
                      >
                        <div className="mb-1.5 text-[10px] font-bold text-rose-500">
                          − {beforeLabel}
                        </div>
                        <div className="sf-serif space-y-1.5 text-xs leading-relaxed text-[var(--lb-ink)]">
                          {h.beforeParas.filter(Boolean).length === 0 ? (
                            <span className="italic text-[var(--lb-ink-soft)]">（原稿此处为空）</span>
                          ) : (
                            h.beforeParas.map((p, k) => (
                              <p
                                key={k}
                                className={
                                  pick === "after" ? "line-through opacity-75" : "font-medium"
                                }
                              >
                                {p}
                              </p>
                            ))
                          )}
                        </div>
                      </div>

                      <div
                        className={`p-3 transition ${
                          pick === "after" ? "bg-[var(--lb-surface)]" : "opacity-60"
                        }`}
                      >
                        <div className="mb-1.5 text-[10px] font-bold text-emerald-500">
                          + {afterLabel}
                        </div>
                        <div className="sf-serif space-y-1.5 text-xs leading-relaxed text-[var(--lb-ink)]">
                          {h.afterParas.filter(Boolean).length === 0 ? (
                            <span className="italic text-[var(--lb-ink-soft)]">（新稿已删除此段）</span>
                          ) : (
                            h.afterParas.map((p, k) => (
                              <p key={k} className={pick === "after" ? "font-medium" : ""}>
                                {p}
                              </p>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="max-h-[58vh] overflow-y-auto rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3 font-mono text-xs leading-relaxed">
            {lines.map((line, idx) => (
              <div
                key={idx}
                className={`whitespace-pre-wrap rounded px-2 py-0.5 ${
                  line.kind === "add"
                    ? "lb-chip-green my-0.5 border-0"
                    : line.kind === "del"
                      ? "lb-chip-rose my-0.5 border-0 line-through opacity-80"
                      : "text-[var(--lb-ink-muted)]"
                }`}
              >
                <span className="mr-2 inline-block w-3 select-none opacity-60">
                  {line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}
                </span>
                {line.text || " "}
              </div>
            ))}
          </div>
        )}

        {onApplyMerged && changedHunks.length > 0 && (
          <div className="flex items-center justify-between border-t border-[var(--lb-border)] pt-3 text-xs">
            <span className="text-[var(--lb-ink-muted)]">
              已选择采纳{" "}
              <strong className="text-[var(--lb-ink)]">
                {adoptedCount}/{changedHunks.length}
              </strong>{" "}
              处修订，其余保留原稿
            </span>
            <button
              type="button"
              onClick={applyMerge}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--lb-ai)] px-4 py-2 font-semibold text-white shadow-xs transition hover:bg-[var(--lb-ai-hover)]"
            >
              <CheckCheck className="h-4 w-4" /> 应用合并结果到草稿
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
