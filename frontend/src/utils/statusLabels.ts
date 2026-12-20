const STATUS_LABELS: Record<string, string> = {
  // Chapters
  committed: "已定稿",
  canon: "已定稿",
  audited: "已审校",
  drafted: "草稿中",
  draft: "草稿中",
  planned: "构思中",
  // Characters
  alive: "存活",
  active: "活跃",
  missing: "失踪",
  dead: "已故",
  deceased: "已故",
  injured: "负伤",
  sealed: "封印",
  retired: "退场",
  // Items
  intact: "完好",
  consumed: "已消耗",
  destroyed: "已损毁",
  lost: "遗失",
  damaged: "受损",
  // Hooks
  planted: "已埋设",
  foreshadowed: "已埋设",
  escalating: "发酵中",
  pending: "待推进",
  resolved: "已回收",
  closed: "已回收",
  abandoned: "已废弃",
};

export function statusLabel(raw: string | undefined | null, fallback = "未知"): string {
  const key = (raw || "").trim().toLowerCase();
  if (!key) return fallback;
  return STATUS_LABELS[key] ?? raw ?? fallback;
}
