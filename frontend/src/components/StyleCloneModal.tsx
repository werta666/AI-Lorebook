import { useMemo, useState } from "react";
import { Check, Sparkles, Upload } from "lucide-react";
import { api } from "../api/client";
import type { Project, StyleCloneResult } from "../api/types";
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
  const { notify } = useAppStore();
  const [samples, setSamples] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [result, setResult] = useState<StyleCloneResult | null>(null);

  const localMetrics = useMemo(() => calcLocalMetrics(samples), [samples]);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const txt = typeof reader.result === "string" ? reader.result : "";
      setSamples(txt.slice(0, 6000));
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
      const res = await api.aiStyleClone(project.id, samples);
      setResult(res);
      notify("已提取文风指纹，可微调后应用", "success");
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

  return (
    <Modal open={open} onClose={onClose} title={`样章拆书与文风克隆 · 《${project.title}》`} wide>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">
            粘贴 2–3 段标杆样章或导入 TXT，实时测算句式节拍并提炼可执行写手指令。
          </p>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
            <Upload className="h-3.5 w-3.5" /> 读取本地 .txt
            <input type="file" accept=".txt,.md" onChange={handleFile} className="hidden" />
          </label>
        </div>

        <textarea
          rows={7}
          value={samples}
          onChange={(e) => setSamples(e.target.value)}
          placeholder="粘贴目标风格的小说片段（建议 800-3000 字）..."
          className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
        />

        {/* Real-time 0-Token Cadence Metrics */}
        <div className="sf-tabular grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="text-base font-bold text-slate-900">{localMetrics.charCount}</div>
            <div className="text-[11px] text-slate-500">样章有效字数</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="text-base font-bold text-slate-900">{localMetrics.avgSentLen} 字</div>
            <div className="text-[11px] text-slate-500">平均句长</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="text-base font-bold text-slate-900">{localMetrics.dialogueRatio}%</div>
            <div className="text-[11px] text-slate-500">对白占比</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="text-base font-bold text-slate-900">{localMetrics.shortParaRatio}%</div>
            <div className="text-[11px] text-slate-500">短段落占比 (&lt;=45字)</div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={analyzing || !samples.trim()}
            onClick={() => void runAnalyze()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {analyzing ? "正在拆解文风指纹..." : "AI 提取文风指纹"}
          </button>
        </div>

        {result && (
          <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900">
                声线综述：{result.voice_summary}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {result.signature_techniques.map((t, i) => (
                  <span
                    key={i}
                    className="rounded-md border border-indigo-200 bg-white px-2 py-0.5 text-[11px] font-medium text-indigo-700"
                  >
                    {t}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <label className="block text-xs">
                <span className="font-medium text-slate-700">叙事基调 (Tone)</span>
                <input
                  value={result.tone}
                  onChange={(e) => setResult({ ...result, tone: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                />
              </label>
              <label className="block text-xs">
                <span className="font-medium text-slate-700">红线禁忌 (Prohibitions)</span>
                <input
                  value={result.prohibitions}
                  onChange={(e) => setResult({ ...result, prohibitions: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                />
              </label>
            </div>

            <label className="block text-xs">
              <span className="font-medium text-slate-700">写手文风细则 (Style Guide)</span>
              <textarea
                rows={3}
                value={result.style_guide}
                onChange={(e) => setResult({ ...result, style_guide: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed"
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
      </div>
    </Modal>
  );
}
