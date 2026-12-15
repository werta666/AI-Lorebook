export interface DeslopItem {
  phrase: string;
  count: number;
}

export interface DeslopReport {
  totalHits: number;
  densityPer1k: number;
  items: DeslopItem[];
}

const SLOP_PHRASES = [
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

export function scanDeslop(text: string): DeslopReport {
  const clean = text.replace(/\s+/g, "");
  if (!clean) return { totalHits: 0, densityPer1k: 0, items: [] };

  const items: DeslopItem[] = [];
  let totalHits = 0;
  for (const phrase of SLOP_PHRASES) {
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
