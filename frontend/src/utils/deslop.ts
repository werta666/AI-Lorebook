export interface DeslopItem {
  phrase: string;
  count: number;
}

export interface DeslopReport {
  totalHits: number;
  densityPer1k: number;
  items: DeslopItem[];
}

export const SLOP_PHRASES = [
  "不由自主",
  "一丝不易察觉",
  "空气仿佛凝固",
  "时间仿佛静止",
  "内心五味杂陈",
  "嘴角微微上扬",
  "嘴角勾起一抹",
  "眼底闪过一丝",
  "眼中闪过一抹",
  "深吸一口气",
  "缓缓吐出一口浊气",
  "暗自下定决心",
  "一股莫名的",
  "涌上心头",
  "说不清道不明",
  "宛如实质",
  "令人窒息的压迫感",
  "心中翻涌",
  "一抹冷笑",
  "泛起一阵涟漪",
  "浑身一震",
  "瞳孔骤缩",
  "死一般的寂静",
  "下意识地",
  "莫名其妙地",
  "仿佛被一只无形的手",
];

export const DESLOP_PRESETS: { label: string; phrases: string[] }[] = [
  {
    label: "通用大模型套话",
    phrases: SLOP_PHRASES,
  },
  {
    label: "仙侠玄幻套话",
    phrases: [
      "恐怖如斯",
      "倒吸一口凉气",
      "眼神骤然冰冷",
      "杀意凛然",
      "气息节节攀升",
      "威压如渊如狱",
      "化作一道流光",
      "嘴角溢出一丝血迹",
    ],
  },
  {
    label: "悬疑心理套话",
    phrases: [
      "背脊一阵发凉",
      "头皮一阵发麻",
      "如坠冰窟",
      "细思极恐",
      "陷入了沉思",
      "总觉得哪里不对劲",
      "心跳如雷",
    ],
  },
];

const DESLOP_KEY = "lb_deslop_phrases_v1";

function emitDeslopUpdate() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("lb:lexicon-updated"));
  }
}

export function loadDeslopPhrases(): string[] {
  try {
    const raw = localStorage.getItem(DESLOP_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return Array.from(new Set(parsed.map((x) => String(x).trim()).filter(Boolean)));
      }
    }
  } catch {
    // fallback
  }
  return [...SLOP_PHRASES];
}

export function saveDeslopPhrases(list: string[]) {
  const uniq = Array.from(new Set(list.map((s) => s.trim()).filter(Boolean)));
  localStorage.setItem(DESLOP_KEY, JSON.stringify(uniq));
  emitDeslopUpdate();
}

export function resetDeslopPhrases(): string[] {
  const clean = [...SLOP_PHRASES];
  saveDeslopPhrases(clean);
  return clean;
}

export function importDeslopText(rawText: string): { phrases: string[]; added: number } {
  const incoming = rawText
    .split(/[\r\n,，;；]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && !s.startsWith("#") && !s.startsWith("//"));
  const cur = loadDeslopPhrases();
  const set = new Set(cur);
  let added = 0;
  for (const w of incoming) {
    if (!set.has(w)) {
      set.add(w);
      added++;
    }
  }
  const phrases = Array.from(set);
  saveDeslopPhrases(phrases);
  return { phrases, added };
}

export function scanDeslop(text: string, customPhrases?: string[]): DeslopReport {
  const clean = text.replace(/\s+/g, "");
  if (!clean) return { totalHits: 0, densityPer1k: 0, items: [] };

  const phrases = customPhrases ?? loadDeslopPhrases();
  const items: DeslopItem[] = [];
  let totalHits = 0;
  for (const phrase of phrases) {
    if (!phrase) continue;
    let idx = 0;
    let count = 0;
    while ((idx = text.indexOf(phrase, idx)) !== -1) {
      count++;
      idx += phrase.length;
    }
    if (count > 0) {
      totalHits += count;
      items.push({ phrase, count });
    }
  }
  items.sort((a, b) => b.count - a.count);
  const densityPer1k = Number(((totalHits / Math.max(1, clean.length)) * 1000).toFixed(1));
  return { totalHits, densityPer1k, items };
}
