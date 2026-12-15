import type { Character, Item, PlotHook } from "../api/types";
import { scanDeslop } from "./deslop";

export interface HardGuardIssue {
  id: string;
  severity: "blocking" | "warning" | "info";
  category: string;
  title: string;
  detail: string;
  entityName?: string;
}

export interface HardGuardInput {
  text: string;
  chapterNumber: number;
  targetWords: number;
  characters: Character[];
  items: Item[];
  hooks: PlotHook[];
}

export function runHardGuard(input: HardGuardInput): HardGuardIssue[] {
  const { text, chapterNumber, targetWords, characters, items, hooks } = input;
  const clean = text.replace(/\s+/g, "");
  if (!clean) return [];

  const issues: HardGuardIssue[] = [];

  // 1. Dead character appearing as active in draft
  for (const c of characters) {
    const status = (c.status || "").trim().toLowerCase();
    if (status !== "dead" && status !== "已故" && status !== "已死亡") continue;
    const names = [c.name, ...(Array.isArray(c.aliases) ? c.aliases : [])].filter(Boolean);
    const hit = names.find((n) => text.includes(n));
    if (hit) {
      issues.push({
        id: `dead-${c.id}`,
        severity: "blocking",
        category: "人物生死",
        title: `已故角色「${c.name}」出现于正文`,
        detail: `设定台账状态为「${c.status}」，正文出现「${hit}」。若非回忆或遗物提及，请修改。`,
        entityName: c.name,
      });
    }
  }

  // 2. Consumed / destroyed items reappearing
  for (const it of items) {
    if (it.status !== "consumed" && it.status !== "destroyed") continue;
    if (it.name && text.includes(it.name)) {
      issues.push({
        id: `item-${it.id}`,
        severity: "warning",
        category: "物品账本",
        title: `已${it.status === "consumed" ? "消耗" : "损毁"}物品「${it.name}」再现`,
        detail: `道具库标记「${it.name}」已失效，请确认正文仅为往事回忆提及。`,
        entityName: it.name,
      });
    }
  }

  // 3. Overdue active plot hooks not touched in this chapter
  for (const h of hooks) {
    if (h.status === "resolved" || h.status === "superseded") continue;
    if (h.expected_payoff_chapter > 0 && chapterNumber >= h.expected_payoff_chapter) {
      const key = h.title.slice(0, Math.min(4, h.title.length));
      if (key && !text.includes(key)) {
        issues.push({
          id: `hook-${h.id}`,
          severity: "warning",
          category: "到期伏笔",
          title: `伏笔《${h.title}》预期第 ${h.expected_payoff_chapter} 章回收`,
          detail: `当前第 ${chapterNumber} 章正文中暂未提及相关线索，可酌情推进或调整预期章号。`,
          entityName: h.title,
        });
      }
    }
  }

  // 4. Word count threshold
  if (targetWords > 0 && clean.length < Math.round(targetWords * 0.5)) {
    issues.push({
      id: "word-count-short",
      severity: "info",
      category: "篇幅目标",
      title: `当前正文字数偏短 (${clean.length}/${targetWords})`,
      detail: `不足目标字数的 50%，建议扩写场景感官或对白节拍。`,
    });
  }

  // 5. Deslop cadence warning
  const deslop = scanDeslop(text);
  if (deslop.densityPer1k >= 3.0 && deslop.totalHits > 0) {
    issues.push({
      id: "deslop-density",
      severity: "warning",
      category: "去 AI 味",
      title: `高频套话密度 ${deslop.densityPer1k}/千字 (${deslop.totalHits} 处)`,
      detail: `最高频：「${deslop.items
        .slice(0, 3)
        .map((x) => `${x.phrase}×${x.count}`)
        .join("、")}」`,
    });
  }

  return issues;
}
