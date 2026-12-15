export type SensitiveCategory =
  | "涉政敏感"
  | "违法违禁"
  | "血腥暴力"
  | "低俗擦边"
  | "极端引导"
  | "外部导入/自定义";

export const SENSITIVE_CATEGORIES: SensitiveCategory[] = [
  "涉政敏感",
  "违法违禁",
  "血腥暴力",
  "低俗擦边",
  "极端引导",
  "外部导入/自定义",
];

export type SensitiveLexicon = Record<SensitiveCategory, string[]>;

export interface SensitiveHit {
  word: string;
  category: SensitiveCategory;
  count: number;
  firstIndex: number;
}

export interface SensitiveReport {
  totalHits: number;
  hits: SensitiveHit[];
}

const LEXICON_KEY = "lb_sensitive_lexicon_v2";
const LEGACY_CUSTOM_KEY = "lb_custom_sensitive_words";

const DEFAULT_LEXICON: SensitiveLexicon = {
  涉政敏感: [
    "中南海",
    "国家领导人",
    "政变",
    "颠覆政权",
    "分裂国家",
    "邪教组织",
    "非法集会",
  ],
  违法违禁: [
    "制毒",
    "贩毒",
    "冰毒",
    "海洛因",
    "造枪",
    "炸药配方",
    "洗钱黑产",
    "人口贩卖",
    "非法集资",
  ],
  血腥暴力: [
    "碎尸万段",
    "剥皮抽筋",
    "开膛破肚",
    "生吃活人",
    "活剐",
    "分尸",
    "血肉横飞",
    "脑浆迸裂",
    "虐杀",
  ],
  低俗擦边: [
    "春宵苦短",
    "娇喘连连",
    "香艳撩人",
    "衣衫尽褪",
    "酮体毕露",
    "强暴",
    "迷奸",
    "乱伦",
  ],
  极端引导: [
    "自杀方法",
    "教唆自残",
    "割腕教程",
    "无差别屠杀",
    "报复社会",
  ],
  "外部导入/自定义": [],
};

interface TrieNode {
  next: Map<string, TrieNode>;
  hits?: { word: string; category: SensitiveCategory }[];
}

let cachedSig = "";
let cachedRoot: TrieNode | null = null;

function cloneDefaults(): SensitiveLexicon {
  return {
    涉政敏感: [...DEFAULT_LEXICON["涉政敏感"]],
    违法违禁: [...DEFAULT_LEXICON["违法违禁"]],
    血腥暴力: [...DEFAULT_LEXICON["血腥暴力"]],
    低俗擦边: [...DEFAULT_LEXICON["低俗擦边"]],
    极端引导: [...DEFAULT_LEXICON["极端引导"]],
    "外部导入/自定义": [],
  };
}

export function notifyLexiconUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("lb:lexicon-updated"));
  }
}

export function loadSensitiveLexicon(): SensitiveLexicon {
  const base = cloneDefaults();
  try {
    const raw = localStorage.getItem(LEXICON_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SensitiveLexicon>;
      for (const cat of SENSITIVE_CATEGORIES) {
        if (Array.isArray(parsed[cat])) {
          base[cat] = Array.from(
            new Set(parsed[cat]!.map((w) => String(w).trim()).filter(Boolean)),
          );
        }
      }
      return base;
    }
    const legacy = localStorage.getItem(LEGACY_CUSTOM_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy);
      if (Array.isArray(parsed)) {
        base["外部导入/自定义"] = Array.from(
          new Set(parsed.map((w) => String(w).trim()).filter(Boolean)),
        );
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return base;
}

export function saveSensitiveLexicon(lex: SensitiveLexicon) {
  const clean = cloneDefaults();
  for (const cat of SENSITIVE_CATEGORIES) {
    clean[cat] = Array.from(
      new Set((lex[cat] || []).map((w) => w.trim()).filter(Boolean)),
    );
  }
  localStorage.setItem(LEXICON_KEY, JSON.stringify(clean));
  localStorage.setItem(LEGACY_CUSTOM_KEY, JSON.stringify(clean["外部导入/自定义"]));
  cachedSig = "";
  cachedRoot = null;
  notifyLexiconUpdated();
}

export function resetSensitiveLexicon(): SensitiveLexicon {
  const clean = cloneDefaults();
  saveSensitiveLexicon(clean);
  return clean;
}

export function importSensitiveText(
  rawText: string,
  targetCategory: SensitiveCategory = "外部导入/自定义",
): { lexicon: SensitiveLexicon; added: number; total: number } {
  const tokens = rawText
    .split(/[\r\n,，;；]+/)
    .map((line) => line.trim())
    .filter((w) => w.length >= 2 && !w.startsWith("#") && !w.startsWith("//"));
  const lex = loadSensitiveLexicon();
  const prevSet = new Set(lex[targetCategory]);
  let added = 0;
  for (const w of tokens) {
    if (!prevSet.has(w)) {
      prevSet.add(w);
      added++;
    }
  }
  lex[targetCategory] = Array.from(prevSet);
  saveSensitiveLexicon(lex);
  const total = SENSITIVE_CATEGORIES.reduce((s, c) => s + lex[c].length, 0);
  return { lexicon: lex, added, total };
}

export function exportSensitiveText(lex: SensitiveLexicon): string {
  const lines: string[] = [];
  for (const cat of SENSITIVE_CATEGORIES) {
    lines.push(`# ${cat}`);
    for (const w of lex[cat]) {
      lines.push(w);
    }
  }
  return lines.join("\n");
}

export function loadCustomSensitiveWords(): string[] {
  return loadSensitiveLexicon()["外部导入/自定义"];
}

export function saveCustomSensitiveWords(words: string[]) {
  const lex = loadSensitiveLexicon();
  lex["外部导入/自定义"] = Array.from(
    new Set(words.map((w) => w.trim()).filter(Boolean)),
  );
  saveSensitiveLexicon(lex);
}

function buildTrie(lex: SensitiveLexicon, extraCustom?: string[]): TrieNode {
  const sigParts: string[] = [];
  for (const cat of SENSITIVE_CATEGORIES) {
    sigParts.push(`${cat}:${lex[cat].length}:${lex[cat].slice(0, 4).join("|")}`);
  }
  if (extraCustom) {
    sigParts.push(`extra:${extraCustom.join("|")}`);
  }
  const sig = sigParts.join(";");
  if (cachedRoot && cachedSig === sig) {
    return cachedRoot;
  }

  const root: TrieNode = { next: new Map() };
  const insert = (word: string, category: SensitiveCategory) => {
    const w = word.trim();
    if (!w) return;
    let node = root;
    for (let i = 0; i < w.length; i++) {
      const ch = w[i];
      let child = node.next.get(ch);
      if (!child) {
        child = { next: new Map() };
        node.next.set(ch, child);
      }
      node = child;
    }
    if (!node.hits) node.hits = [];
    if (!node.hits.some((h) => h.word === w && h.category === category)) {
      node.hits.push({ word: w, category });
    }
  };

  for (const cat of SENSITIVE_CATEGORIES) {
    if (cat === "外部导入/自定义" && extraCustom) {
      for (const w of extraCustom) insert(w, cat);
    } else {
      for (const w of lex[cat]) insert(w, cat);
    }
  }

  cachedSig = sig;
  cachedRoot = root;
  return root;
}

export function scanSensitiveWords(
  text: string,
  customWords?: string[],
): SensitiveReport {
  if (!text.trim()) return { totalHits: 0, hits: [] };

  const lex = loadSensitiveLexicon();
  const root = buildTrie(lex, customWords);

  const hitMap = new Map<string, SensitiveHit>();
  let totalHits = 0;

  for (let i = 0; i < text.length; i++) {
    let node: TrieNode | undefined = root;
    for (let j = i; j < text.length; j++) {
      node = node.next.get(text[j]);
      if (!node) break;
      if (node.hits) {
        for (const entry of node.hits) {
          const key = `${entry.category}::${entry.word}`;
          const prev = hitMap.get(key);
          totalHits++;
          if (prev) {
            prev.count++;
          } else {
            hitMap.set(key, {
              word: entry.word,
              category: entry.category,
              count: 1,
              firstIndex: i,
            });
          }
        }
      }
    }
  }

  const hits = Array.from(hitMap.values()).sort((a, b) => a.firstIndex - b.firstIndex);
  return { totalHits, hits };
}
