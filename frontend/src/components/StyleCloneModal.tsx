import { useMemo, useState } from "react";
import { BookOpenCheck, Check, Layers, Sparkles, Upload } from "lucide-react";
import { api } from "../api/client";
import type { BookDeconstructResult, Project, StyleCloneResult } from "../api/types";
import { useAppStore } from "../store/useAppStore";
import { Modal } from "./Modal";

interface StyleCloneModalProps {
  open: boolean;
  onClose: () => void;
  project: Project;
  onApplied?: () => Promise<void> | void;
}

function calcLocalMetrics(samples: string) {
  const normalized = samples.replace(/\r\n/g, "\n");
  const cleanLen = normalized.replace(/\s+/g, "").length;
  const paragraphs = normalized
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
  const sentences = normalized
    .split(/[。！？!?…\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  let dialogueChars = 0;
  const quoteRe = /[“「"]([^”」"]*)[”」"]/g;
  for (const m of normalized.matchAll(quoteRe)) {
    dialogueChars += m[1].replace(/\s+/g, "").length;
  }
  const shortParas = paragraphs.filter((p) => p.replace(/\s+/g, "").length <= 45).length;

  return {
    charCount: cleanLen,
    avgSentLen: sentences.length > 0 ? Math.round((cleanLen / sentences.length) * 10) / 10 : 0,
    dialogueRatio: cleanLen > 0 ? Math.round((dialogueChars / cleanLen) * 1000) / 10 : 0,
    shortParaRatio:
      paragraphs.length > 0 ? Math.round((shortParas / paragraphs.length) * 1000) / 10 : 0,
  };
}

export function StyleCloneModal({ open, onClose, project, onApplied }: StyleCloneModalProps) {
  const { setTab, notify } = useAppStore();
  const [modeTab, setModeTab] = useState<"style" | "deconstruct">("style");
  const [samples, setSamples] = useState("");
  const [targetChapters, setTargetChapters] = useState(4);
  const [analyzing, setAnalyzing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [syncDeconStyle, setSyncDeconStyle] = useState(true);
  const [result, setResult] = useState<StyleCloneResult | null>(null);
  const [deconResult, setDeconResult] = useState<BookDeconstructResult | null>(null);

  const localMetrics = useMemo(() => calcLocalMetrics(samples), [samples]);
  const sopStep = useMemo(() => {
    if (applying) return 4;
    if ((modeTab === "style" && result) || (modeTab === "deconstruct" && deconResult)) return 4;
    if (analyzing) return 3;
    if (localMetrics.charCount >= 40) return 2;
    return 1;
  }, [applying, modeTab, result, deconResult, analyzing, localMetrics.charCount]);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const txt = typeof reader.result === "string" ? reader.result : "";
      setSamples(txt.slice(0, 8000));
    };
    reader.readAsText(file, "utf-8");
  };

  const runAnalyze = async () => {
    if (!samples.trim()) {
      notify("请先粘贴或导入至少一段参考样章", "error");
      return;
    }
    setAnalyzing(true);
    try {
      if (modeTab === "style") {
        const res = await api.aiStyleClone(project.id, samples);
        setResult(res);
        notify("已提取文风指纹，可微调后应用", "success");
      } else {
        const res = await api.aiDeconstruct(project.id, samples, targetChapters);
        setDeconResult(res);
        notify("已完成爆款叙事结构拆书，可一键落地卷纲与章纲", "success");
      }
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setAnalyzing(false);
    }
  };

  const applyToProject = async () => {
    if (!result) return;
    setApplying(true);
    try {
      await api.updateProject(project.id, {
        ...project,
        tone: result.tone || project.tone,
        style_guide: result.style_guide,
        prohibitions: result.prohibitions || project.prohibitions,
      });
      await onApplied?.();
      notify(`已将克隆文风写入《${project.title}》`, "success");
      onClose();
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setApplying(false);
    }
  };

  const applyDeconstruct = async () => {
    if (!deconResult) return;
    setApplying(true);
    try {
      const res = await api.applyDeconstruct(project.id, deconResult);
      if (syncDeconStyle && (deconResult.genre_formula || deconResult.pacing_rhythm)) {
        const extra = `【拆书骨架复用】卖点：${deconResult.genre_formula}；节奏：${deconResult.pacing_rhythm}`;
        const nextGuide = project.style_guide ? `${project.style_guide}\n${extra}` : extra;
        await api.updateProject(project.id, {
          ...project,
          style_guide: nextGuide,
        });
      }
      await onApplied?.();
      notify(`已落盘新卷「${res.volume.title}」及 ${res.chapters.length} 份蓝图章纲`, "success");
      onClose();
      setTab("outline");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setApplying(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`文风克隆与爆款拆书台 · 《${project.title}》`} wide>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setModeTab("style")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                modeTab === "style"
                  ? "bg-[var(--lb-ai)] text-white"
                  : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" /> 文风指纹克隆
            </button>
            <button
              type="button"
              onClick={() => setModeTab("deconstruct")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                modeTab === "deconstruct"
                  ? "bg-[var(--lb-ai)] text-white"
                  : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
              }`}
            >
              <BookOpenCheck className="h-3.5 w-3.5" /> 爆款结构拆书
            </button>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]">
            <Upload className="h-3.5 w-3.5" /> 读取本地 .txt / .md
            <input type="file" accept=".txt,.md" onChange={handleFile} className="hidden" />
          </label>
        </div>

        <p className="text-xs text-[var(--lb-ink-muted)]">
          {modeTab === "style"
            ? "粘贴 2–3 段标杆样章，实时测算句式节拍并提炼可直接注入写手的文风与禁忌规则。"
            : "遵循高 Star 拆书 SOP：导入样本 → 0 Token 节拍体检 → AI 结构反推 → 微调蓝图并落盘成卷。"}
        </p>

        {/* 4-Step Deconstructor SOP Bar */}
        <div className="grid grid-cols-4 gap-1.5 text-[11px]">
          {[
            { step: 1, label: "1. 导入标杆样本" },
            { step: 2, label: "2. 节拍量化体检" },
            { step: 3, label: "3. AI 结构反推" },
            { step: 4, label: "4. 微调落盘入库" },
          ].map(({ step, label }) => (
            <div
              key={step}
              className={`rounded-xl px-2.5 py-1.5 text-center font-semibold transition ${
                sopStep >= step
                  ? "lb-chip-blue"
                  : "border border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-soft)]"
              }`}
            >
              {label}
            </div>
          ))}
        </div>

        <textarea
          rows={6}
          value={samples}
          onChange={(e) => setSamples(e.target.value)}
          placeholder="粘贴目标风格或需要拆书的小说章节原文（建议 800-6000 字）..."
          className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3.5 text-xs leading-relaxed text-[var(--lb-ink)] placeholder:text-[var(--lb-ink-soft)] focus:border-[var(--lb-ai)] focus:outline-none"
        />

        {/* Real-time 0-Token Cadence Metrics */}
        <div className="sf-tabular grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3">
            <div className="text-base font-bold text-[var(--lb-ink)]">{localMetrics.charCount}</div>
            <div className="text-[11px] text-[var(--lb-ink-soft)]">样章有效字数</div>
          </div>
          <div className="rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3">
            <div className="text-base font-bold text-[var(--lb-ink)]">{localMetrics.avgSentLen} 字</div>
            <div className="text-[11px] text-[var(--lb-ink-soft)]">平均句长</div>
          </div>
          <div className="rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3">
            <div className="text-base font-bold text-[var(--lb-ink)]">{localMetrics.dialogueRatio}%</div>
            <div className="text-[11px] text-[var(--lb-ink-soft)]">对白占比</div>
          </div>
          <div className="rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3">
            <div className="text-base font-bold text-[var(--lb-ink)]">{localMetrics.shortParaRatio}%</div>
            <div className="text-[11px] text-[var(--lb-ink-soft)]">短段落占比 (&lt;=45字)</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {modeTab === "deconstruct" ? (
            <div className="flex items-center gap-2 text-xs text-[var(--lb-ink-muted)]">
              <span>反推蓝图集数：</span>
              {[3, 4, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setTargetChapters(n)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                    targetChapters === n
                      ? "bg-[var(--lb-ai)] text-white"
                      : "border border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)]"
                  }`}
                >
                  {n} 章
                </button>
              ))}
            </div>
          ) : (
            <span />
          )}

          <button
            type="button"
            disabled={analyzing || !samples.trim()}
            onClick={() => void runAnalyze()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--lb-ai)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--lb-ai-hover)] disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {analyzing
              ? modeTab === "style"
                ? "正在拆解文风指纹..."
                : "正在反推爆款骨架..."
              : modeTab === "style"
                ? "AI 提取文风指纹"
                : "AI 反推结构蓝图"}
          </button>
        </div>

        {modeTab === "style" && result && (
          <div className="space-y-3 rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--lb-ink)]">
                声线综述：{result.voice_summary}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {result.signature_techniques.map((t, i) => (
                  <span key={i} className="lb-chip-blue rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                    {t}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <label className="block text-xs">
                <span className="font-medium text-[var(--lb-ink-muted)]">叙事基调 (Tone)</span>
                <input
                  value={result.tone}
                  onChange={(e) => setResult({ ...result, tone: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-3 py-1.5 text-xs text-[var(--lb-ink)]"
                />
              </label>
              <label className="block text-xs">
                <span className="font-medium text-[var(--lb-ink-muted)]">红线禁忌 (Prohibitions)</span>
                <input
                  value={result.prohibitions}
                  onChange={(e) => setResult({ ...result, prohibitions: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-3 py-1.5 text-xs text-[var(--lb-ink)]"
                />
              </label>
            </div>

            <label className="block text-xs">
              <span className="font-medium text-[var(--lb-ink-muted)]">写手文风细则 (Style Guide)</span>
              <textarea
                rows={3}
                value={result.style_guide}
                onChange={(e) => setResult({ ...result, style_guide: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-3 py-2 text-xs leading-relaxed text-[var(--lb-ink)]"
              />
            </label>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={applying}
                onClick={() => void applyToProject()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                {applying ? "应用中..." : "一键应用到当前作品"}
              </button>
            </div>
          </div>
        )}

        {modeTab === "deconstruct" && deconResult && (
          <div className="space-y-3 rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-[11px] text-[var(--lb-ink-soft)]">核心卖点公式</span>
                <div className="font-bold text-[var(--lb-ink)]">{deconResult.genre_formula}</div>
              </div>
              <span className="lb-chip-blue rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                {deconResult.volume_template.title}
              </span>
            </div>

            {deconResult.golden_three.length > 0 && (
              <div className="grid gap-2 md:grid-cols-3">
                {deconResult.golden_three.map((g, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-2.5"
                  >
                    <span className="lb-chip-green rounded-full px-2 py-0.5 text-[10px] font-semibold">
                      黄金节拍 #{i + 1}
                    </span>
                    <p className="mt-1.5 leading-relaxed text-[var(--lb-ink)]">{g}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              <span className="text-[11px] font-semibold text-[var(--lb-ink-muted)]">章尾卡点公式：</span>
              {deconResult.cliffhanger_patterns.map((p, i) => (
                <span key={i} className="lb-chip-amber rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                  {p}
                </span>
              ))}
            </div>

            {deconResult.pacing_rhythm && (
              <p className="rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-2.5 text-[11px] leading-relaxed text-[var(--lb-ink-muted)]">
                <strong className="text-[var(--lb-ink)]">节奏规律：</strong>
                {deconResult.pacing_rhythm}
              </p>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--lb-ink)]">
                <Layers className="h-3.5 w-3.5 text-[var(--lb-ai)]" />
                <span>生成蓝图章节 ({deconResult.chapter_blueprints.length} 章)</span>
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {deconResult.chapter_blueprints.map((bp, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <input
                        value={bp.title}
                        onChange={(e) => {
                          const next = [...deconResult.chapter_blueprints];
                          next[i] = { ...bp, title: e.target.value };
                          setDeconResult({ ...deconResult, chapter_blueprints: next });
                        }}
                        className="flex-1 rounded-lg border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2 py-0.5 text-xs font-bold text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
                      />
                      <span className="lb-chip-amber shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold">
                        张力 {bp.target_tension}
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      value={bp.outline}
                      onChange={(e) => {
                        const next = [...deconResult.chapter_blueprints];
                        next[i] = { ...bp, outline: e.target.value };
                        setDeconResult({ ...deconResult, chapter_blueprints: next });
                      }}
                      className="w-full resize-none rounded-lg border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-1.5 text-[11px] leading-relaxed text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
                    />
                    {bp.hook_formula && (
                      <p className="text-[10px] text-[var(--lb-ai-ink)]">卡点：{bp.hook_formula}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--lb-ink-muted)]">
                <input
                  type="checkbox"
                  checked={syncDeconStyle}
                  onChange={(e) => setSyncDeconStyle(e.target.checked)}
                  className="accent-[var(--lb-ai)]"
                />
                <span>同步将卖点公式与节奏规律追加到本作「文风规范」</span>
              </label>

              <button
                type="button"
                disabled={applying}
                onClick={() => void applyDeconstruct()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                {applying ? "落盘写入中..." : "一键落地为新卷与章纲"}
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
