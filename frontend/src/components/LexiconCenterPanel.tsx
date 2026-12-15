import { useMemo, useState } from "react";
import {
  Download,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import {
  SENSITIVE_CATEGORIES,
  type SensitiveCategory,
  type SensitiveLexicon,
  exportSensitiveText,
  importSensitiveText,
  loadSensitiveLexicon,
  resetSensitiveLexicon,
  saveSensitiveLexicon,
} from "../utils/sensitive";
import {
  DESLOP_PRESETS,
  importDeslopText,
  loadDeslopPhrases,
  resetDeslopPhrases,
  saveDeslopPhrases,
} from "../utils/deslop";

export function LexiconCenterPanel() {
  const { notify } = useAppStore();

  const [lexicon, setLexicon] = useState<SensitiveLexicon>(() => loadSensitiveLexicon());
  const [activeCat, setActiveCat] = useState<"all" | SensitiveCategory>("all");
  const [importCat, setImportCat] = useState<SensitiveCategory>("外部导入/自定义");
  const [newWord, setNewWord] = useState("");
  const [searchWord, setSearchWord] = useState("");

  const [deslopList, setDeslopList] = useState<string[]>(() => loadDeslopPhrases());
  const [newSlop, setNewSlop] = useState("");

  const totalSensitive = useMemo(
    () => SENSITIVE_CATEGORIES.reduce((sum, c) => sum + (lexicon[c]?.length ?? 0), 0),
    [lexicon],
  );

  const visibleSensitive = useMemo(() => {
    const q = searchWord.trim().toLowerCase();
    const out: { category: SensitiveCategory; word: string }[] = [];
    const cats = activeCat === "all" ? SENSITIVE_CATEGORIES : [activeCat];
    for (const c of cats) {
      for (const w of lexicon[c] || []) {
        if (!q || w.toLowerCase().includes(q)) {
          out.push({ category: c, word: w });
          if (out.length >= 240) return out;
        }
      }
    }
    return out;
  }, [lexicon, activeCat, searchWord]);

  const addSensitiveWord = () => {
    const w = newWord.trim();
    if (!w) return;
    const target = activeCat === "all" ? importCat : activeCat;
    const next: SensitiveLexicon = {
      ...lexicon,
      [target]: Array.from(new Set([...(lexicon[target] || []), w])),
    };
    setLexicon(next);
    saveSensitiveLexicon(next);
    setNewWord("");
    notify(`已加入「${target}」词库：${w}`, "success");
  };

  const removeSensitiveWord = (cat: SensitiveCategory, word: string) => {
    const next: SensitiveLexicon = {
      ...lexicon,
      [cat]: (lexicon[cat] || []).filter((x) => x !== word),
    };
    setLexicon(next);
    saveSensitiveLexicon(next);
  };

  const handleImportSensitiveFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    let totalAdded = 0;
    let latest = lexicon;
    for (const f of files) {
      const text = await f.text();
      const res = importSensitiveText(text, importCat);
      latest = res.lexicon;
      totalAdded += res.added;
    }
    setLexicon(latest);
    notify(`已从 ${files.length} 个文件导入 ${totalAdded} 条新词汇至「${importCat}」`, "success");
  };

  const downloadSensitiveTxt = () => {
    const blob = new Blob([exportSensitiveText(lexicon)], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ai-lorebook-sensitive-lexicon.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const addDeslopPhrase = () => {
    const p = newSlop.trim();
    if (!p) return;
    const next = Array.from(new Set([...deslopList, p]));
    setDeslopList(next);
    saveDeslopPhrases(next);
    setNewSlop("");
  };

  const removeDeslopPhrase = (phrase: string) => {
    const next = deslopList.filter((x) => x !== phrase);
    setDeslopList(next);
    saveDeslopPhrases(next);
  };

  const applyDeslopPreset = (phrases: string[], label: string) => {
    const set = new Set(deslopList);
    let added = 0;
    for (const p of phrases) {
      if (!set.has(p)) {
        set.add(p);
        added++;
      }
    }
    const next = Array.from(set);
    setDeslopList(next);
    saveDeslopPhrases(next);
    notify(`已追加「${label}」${added} 条模板`, "success");
  };

  const handleImportDeslop = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const text = await f.text();
    const res = importDeslopText(text);
    setDeslopList(res.phrases);
    notify(`已导入 ${res.added} 条 AI 套话规则`, "success");
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Sensitive Word Lexicon Card */}
      <section className="rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4.5 w-4.5 text-rose-500" />
              <h2 className="text-base font-bold text-[var(--lb-ink)]">
                网文敏感词合规词库（Trie 字典树引擎）
              </h2>
              <span className="lb-chip-blue sf-tabular rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                共 {totalSensitive.toLocaleString()} 词
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--lb-ink-muted)]">
              直接支持导入 GitHub 开源 UTF-8 TXT 词库（如 <code>Konsheng/Sensitive-lexicon</code>、<code>fwwdn/sensitive-stop-words</code>，每行或逗号分隔），支持批量导入数万词毫秒扫描。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={importCat}
              onChange={(e) => setImportCat(e.target.value as SensitiveCategory)}
              className="rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)]"
              title="选择导入归属分类"
            >
              {SENSITIVE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  导入到：{c}
                </option>
              ))}
            </select>

            <label className="lb-chip-blue inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 font-semibold hover:opacity-90">
              <Upload className="h-3.5 w-3.5" /> 批量导入 .txt / .csv
              <input
                type="file"
                accept=".txt,.csv"
                multiple
                onChange={(e) => void handleImportSensitiveFiles(e)}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={downloadSensitiveTxt}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-1.5 font-medium text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]"
            >
              <Download className="h-3.5 w-3.5" /> 导出词库
            </button>

            <button
              type="button"
              onClick={() => {
                setLexicon(resetSensitiveLexicon());
                notify("已恢复默认敏感词库", "info");
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-1.5 font-medium text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
            >
              <RotateCcw className="h-3.5 w-3.5" /> 恢复默认
            </button>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveCat("all")}
            className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              activeCat === "all"
                ? "bg-[var(--lb-ai)] text-white"
                : "lb-chip-neutral hover:opacity-90"
            }`}
          >
            全部 ({totalSensitive})
          </button>
          {SENSITIVE_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCat(cat)}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                activeCat === cat
                  ? "bg-[var(--lb-ai)] text-white"
                  : "lb-chip-neutral hover:opacity-90"
              }`}
            >
              {cat} ({lexicon[cat]?.length ?? 0})
            </button>
          ))}
        </div>

        {/* Add & Search Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--lb-ink-soft)]" />
            <input
              value={searchWord}
              onChange={(e) => setSearchWord(e.target.value)}
              placeholder="检索当前词库词汇（大量导入时可筛选查看）..."
              className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] py-1.5 pr-3 pl-8 text-xs text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
            />
          </div>

          <input
            value={newWord}
            onChange={(e) => setNewWord(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addSensitiveWord()}
            placeholder="新增词汇..."
            className="w-44 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-1.5 text-xs text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
          />
          <button
            type="button"
            onClick={addSensitiveWord}
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--lb-ai)] px-3.5 py-1.5 font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
          >
            <Plus className="h-3.5 w-3.5" /> 添加词条
          </button>
        </div>

        {/* Chips Viewer */}
        <div className="max-h-56 overflow-y-auto rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3">
          {visibleSensitive.length === 0 ? (
            <p className="py-4 text-center text-[var(--lb-ink-soft)]">暂无匹配词条</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {visibleSensitive.map(({ category, word }) => (
                <span
                  key={`${category}-${word}`}
                  className="lb-chip-rose inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                >
                  <span className="opacity-70">[{category === "外部导入/自定义" ? "自定义" : category}]</span>
                  <span>{word}</span>
                  <button
                    type="button"
                    onClick={() => removeSensitiveWord(category, word)}
                    className="hover:opacity-75"
                    aria-label={`删除 ${word}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              {visibleSensitive.length >= 240 && (
                <span className="lb-chip-neutral rounded-full px-2.5 py-0.5 text-[11px]">
                  仅展示前 240 条，可用上方搜索精准检索…
                </span>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Deslop Phrases Card */}
      <section className="rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4.5 w-4.5 text-amber-500" />
              <h2 className="text-base font-bold text-[var(--lb-ink)]">
                去 AI 味高频套话词表
              </h2>
              <span className="lb-chip-amber sf-tabular rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                {deslopList.length} 条规则
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--lb-ink-muted)]">
              源自中文网文圈高频 LLM 套话清单，支持按题材一键追加或导入自定义套话词表，修改后写作台实时重算密度。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="lb-chip-amber inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 font-semibold hover:opacity-90">
              <Upload className="h-3.5 w-3.5" /> 导入 .txt
              <input
                type="file"
                accept=".txt,.csv"
                onChange={(e) => void handleImportDeslop(e)}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setDeslopList(resetDeslopPhrases());
                notify("已恢复默认 26 条 AI 腔词表", "info");
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-1.5 font-medium text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
            >
              <RotateCcw className="h-3.5 w-3.5" /> 恢复默认
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-[var(--lb-ink-muted)]">题材预设追加：</span>
          {DESLOP_PRESETS.map((pre) => (
            <button
              key={pre.label}
              type="button"
              onClick={() => applyDeslopPreset(pre.phrases, pre.label)}
              className="lb-chip-neutral rounded-full px-3 py-1 text-[11px] font-semibold hover:opacity-90"
            >
              + {pre.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input
            value={newSlop}
            onChange={(e) => setNewSlop(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addDeslopPhrase()}
            placeholder="新增需警惕的机械 AI 腔短语（如：忍不住嘴角抽搐）..."
            className="flex-1 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-1.5 text-xs text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
          />
          <button
            type="button"
            onClick={addDeslopPhrase}
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--lb-ai)] px-3.5 py-1.5 font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
          >
            <Plus className="h-3.5 w-3.5" /> 添加套话
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3">
          {deslopList.map((p) => (
            <span
              key={p}
              className="lb-chip-amber inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
            >
              <span>{p}</span>
              <button
                type="button"
                onClick={() => removeDeslopPhrase(p)}
                className="hover:opacity-75"
                aria-label={`移除 ${p}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      </section>
    </div>
  );
}
