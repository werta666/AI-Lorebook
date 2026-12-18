import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  Check,
  CheckCircle2,
  Clapperboard,
  Compass,
  Feather,
  Flame,
  GitBranch,
  Lock,
  Maximize2,
  MessageSquareText,
  Minimize2,
  Network,
  Package,
  PackageCheck,
  PanelLeft,
  PanelLeftClose,
  PanelRight,
  PanelRightClose,
  Plus,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  UserRound,
} from "lucide-react";
import { api, postSSE } from "../api/client";
import type {
  Chapter,
  Character,
  Item,
  Project,
  Skill,
  TimelineEvent,
  TopologyGraph,
  WalkContextSnapshot,
  WalkMode,
  WalkRuleMode,
  WalkSession,
} from "../api/types";
import { useAppStore } from "../store/useAppStore";
import { EmptyState } from "../components/EmptyState";

type IntensityKey = "suspense" | "action" | "emotion" | "mystery";
type LeftPanelTab = "dossier" | "sessions";
type RightPanelTab = "compose" | "harvest";

const MODE_OPTIONS: { key: WalkMode; label: string; shortLabel: string; desc: string; icon: typeof UserRound }[] = [
  {
    key: "roleplay",
    label: "代入世界体验",
    shortLabel: "代入世界",
    desc: "扮演设定角色走进现场，试探 NPC 与规则后再直出成片",
    icon: UserRound,
  },
  {
    key: "timeline",
    label: "时间线改写推演",
    shortLabel: "时间线推演",
    desc: "锚定历史节点做 What-If 假设，推演因果与伏笔连锁变化",
    icon: GitBranch,
  },
  {
    key: "interview",
    label: "责编采风访谈",
    shortLabel: "责编采风",
    desc: "构思模糊时由 AI 每次提 1-2 个具象问题，聊出硬核细节",
    icon: MessageSquareText,
  },
];

const INTENSITY_OPTIONS: { key: IntensityKey; label: string; hint: string }[] = [
  { key: "suspense", label: "暗涌悬疑", hint: "强调潜台词与压迫感" },
  { key: "action", label: "冲突爆发", hint: "强调动作代价与空间站位" },
  { key: "emotion", label: "心理暗战", hint: "强调留白与情绪博弈" },
  { key: "mystery", label: "抽丝剥茧", hint: "强调物证异常与试探" },
];

function parseWalkActions(raw: string): { body: string; actions: string[] } {
  const stateMatch = raw.match(/---\s*STATE\s*---/i);
  const actMatch = raw.match(/---\s*ACTIONS\s*---/i);

  let bodyEnd = raw.length;
  if (stateMatch?.index !== undefined && stateMatch.index < bodyEnd) {
    bodyEnd = stateMatch.index;
  }
  if (actMatch?.index !== undefined && actMatch.index < bodyEnd) {
    bodyEnd = actMatch.index;
  }
  const body = raw.slice(0, bodyEnd).trim();
  if (!actMatch || actMatch.index === undefined) {
    return { body, actions: [] };
  }
  let tail = raw.slice(actMatch.index + actMatch[0].length);
  const tailStateMatch = tail.match(/---\s*STATE\s*---/i);
  if (tailStateMatch?.index !== undefined) {
    tail = tail.slice(0, tailStateMatch.index);
  }
  const actions = tail
    .split("\n")
    .map((line) => line.trim().replace(/^\d+[.)、]\s*/, ""))
    .filter((line) => line.length >= 2 && line.length <= 60)
    .slice(0, 3);
  return { body, actions };
}

function questStatusMeta(status: string, resolvedCh: number): { label: string; chip: string; muted?: boolean } {
  switch (status) {
    case "completed":
      return {
        label: resolvedCh > 0 ? `Ch.${resolvedCh} 已完成` : "已完成",
        chip: "lb-chip-green",
        muted: true,
      };
    case "harder":
      return { label: "OOC 导致变困难", chip: "lb-chip-amber" };
    case "failed":
      return { label: "支线已失败", chip: "lb-chip-rose", muted: true };
    case "overdue":
      return { label: "已逾期危急", chip: "lb-chip-amber" };
    default:
      return { label: "进行中", chip: "lb-chip-blue" };
  }
}

export function WalkPage({ project }: { project: Project | null }) {
  const { currentChapterId, setChapterId, setTab, notify, bibleVersion } = useAppStore();
  const [sessions, setSessions] = useState<WalkSession[]>([]);
  const [active, setActive] = useState<WalkSession | null>(null);
  const [chars, setChars] = useState<Character[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [topology, setTopology] = useState<TopologyGraph>({ nodes: [], edges: [] });
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [showLeft, setShowLeft] = useState(true);
  const [leftTab, setLeftTab] = useState<LeftPanelTab>("dossier");
  const [showRight, setShowRight] = useState(() =>
    typeof window === "undefined" ? true : window.innerWidth >= 1380,
  );
  const isFocusMode = !showLeft && !showRight;
  const [walkContext, setWalkContext] = useState<WalkContextSnapshot | null>(null);

  const [newMode, setNewMode] = useState<WalkMode>("roleplay");
  const [newRuleMode, setNewRuleMode] = useState<WalkRuleMode>("strict_ooc");
  const [newPersona, setNewPersona] = useState("");
  const [newAnchor, setNewAnchor] = useState("");
  const [newChapterId, setNewChapterId] = useState(currentChapterId);
  const [newTitle, setNewTitle] = useState("");

  const [intensity, setIntensity] = useState<IntensityKey>("suspense");
  const [showDirector, setShowDirector] = useState(false);
  const [directorNote, setDirectorNote] = useState("");
  const [input, setInput] = useState("");
  const [streamingText, setStreamingText] = useState("");
  const [thinkingText, setThinkingText] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);

  const [rightTab, setRightTab] = useState<RightPanelTab>("compose");
  const [composeTargetId, setComposeTargetId] = useState("");
  const [composeTitle, setComposeTitle] = useState("");
  const [composeWords, setComposeWords] = useState<number>(project?.target_words || 2500);
  const [composePOV, setComposePOV] = useState("");
  const [composeInstruction, setComposeInstruction] = useState("");
  const [composeStream, setComposeStream] = useState("");
  const [composeThinking, setComposeThinking] = useState("");
  const [composing, setComposing] = useState(false);
  const [composedChapter, setComposedChapter] = useState<Chapter | null>(null);
  const [composeError, setComposeError] = useState("");

  const [applyBible, setApplyBible] = useState(true);
  const [applyMemo, setApplyMemo] = useState(true);
  const [targetChapterId, setTargetChapterId] = useState("");

  const loadAll = async () => {
    if (!project) return;
    try {
      const [ws, cs, its, sks, topo, evs, chs] = await Promise.all([
        api.listWalks(project.id),
        api.listCharacters(project.id),
        api.listItems(project.id),
        api.listSkills(project.id),
        api.getTopology(project.id),
        api.listTimeline(project.id),
        api.listChapters(project.id),
      ]);
      setSessions(ws);
      setChars(cs);
      setItems(its);
      setSkills(sks);
      setTopology(topo);
      setEvents(evs);
      setChapters(chs);
      if (!newPersona && cs.length > 0) setNewPersona(cs[0].name);
      if (ws.length > 0 && (!active || !ws.some((x) => x.id === active.id))) {
        setActive(ws[0]);
        setTargetChapterId(ws[0].chapter_id || chs[0]?.id || "");
        setComposeTargetId(ws[0].chapter_id || "");
        setLeftTab("dossier");
      } else if (ws.length === 0) {
        setLeftTab("sessions");
      }
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  useEffect(() => {
    setActive(null);
    setComposedChapter(null);
    setComposeStream("");
    setComposeError("");
    setComposeWords(Math.min(2500, project?.target_words || 2500));
    void loadAll();
  }, [project?.id]);

  useEffect(() => {
    if (!project || bibleVersion === 0) return;
    void Promise.all([
      api.listCharacters(project.id),
      api.listItems(project.id),
      api.listSkills(project.id),
      api.getTopology(project.id),
      api.listTimeline(project.id),
    ])
      .then(([cs, its, sks, topo, evs]) => {
        setChars(cs);
        setItems(its);
        setSkills(sks);
        setTopology(topo);
        setEvents(evs);
      })
      .catch(() => {});
  }, [bibleVersion]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [active?.messages.length, streamingText]);

  const refreshContext = async (
    projId: string,
    opts?: { chapterId?: string; persona?: string; sessionId?: string },
  ) => {
    try {
      const snap = await api.getWalkContext(projId, {
        chapter_id: opts?.chapterId,
        persona: opts?.persona,
        session_id: opts?.sessionId,
      });
      setWalkContext(snap);
    } catch {
      // non-fatal; dossier fallback remains visible
    }
  };

  useEffect(() => {
    if (!project) {
      setWalkContext(null);
      return;
    }
    const chId = active?.chapter_id || newChapterId || currentChapterId || chapters[0]?.id || "";
    const pers = active?.persona || newPersona || chars[0]?.name || "";
    void refreshContext(project.id, {
      chapterId: chId,
      persona: pers,
      sessionId: active?.id,
    });
  }, [
    project?.id,
    active?.id,
    active?.chapter_id,
    active?.persona,
    active?.messages.length,
    active?.rule_mode,
    newChapterId,
    newPersona,
    chapters.length,
    chars.length,
  ]);

  const parsedMessages = useMemo(() => {
    if (!active) return [];
    return active.messages.map((m) =>
      m.role === "assistant"
        ? { ...m, ...parseWalkActions(m.content) }
        : { ...m, body: m.content, actions: [] as string[] },
    );
  }, [active]);

  const dynamicActions = useMemo(() => {
    for (let i = parsedMessages.length - 1; i >= 0; i--) {
      if (parsedMessages[i].role === "assistant" && parsedMessages[i].actions.length > 0) {
        return parsedMessages[i].actions;
      }
    }
    if (active?.mode === "interview") {
      return ["我想写一场主角被迫妥协的戏，帮我问出细节", "帮我梳理反派此刻的真实动机", "细节差不多了，帮我总结"];
    }
    if (active?.mode === "timeline") {
      return ["如果主角在这里没有退让而是直接掀桌呢？", "如果反派提前三天得知了这个秘密？", "评估这条分支最大的逻辑风险"];
    }
    return ["我观察四周动静，先不急着开口", "亮出底牌试探对方的真实态度", "转身离开，看看谁会追上来"];
  }, [parsedMessages, active?.mode]);

  const personaDossier = useMemo(() => {
    const targetName = (active?.persona || newPersona || "").trim();
    if (!targetName) return null;
    const c =
      chars.find((x) => x.name === targetName) ||
      chars.find((x) => x.name.includes(targetName) || x.aliases?.includes(targetName));
    if (!c) return null;

    const ownedItems = items.filter(
      (it) => it.owner_character_id === c.id || it.owner_character_id === c.name,
    );
    const ownedSkills = skills.filter(
      (sk) => sk.owner_character_id === c.id || sk.owner_character_id === c.name,
    );
    const labelMap = new Map(topology.nodes.map((n) => [n.id, n.label]));
    const ties = topology.edges
      .filter((e) => !e.inferred && (e.source_id === c.id || e.target_id === c.id))
      .map((e) => ({
        id: e.id,
        other: labelMap.get(e.source_id === c.id ? e.target_id : e.source_id) || "未知",
        label: e.label,
      }));
    const roleLabel =
      c.role === "protagonist"
        ? "主角"
        : c.role === "antagonist"
          ? "反派"
          : c.role === "supporting"
            ? "重要配角"
            : "次要角色";
    return { char: c, roleLabel, ownedItems, ownedSkills, ties };
  }, [active?.persona, newPersona, chars, items, skills, topology]);

  if (!project) {
    return (
      <div className="p-6">
        <EmptyState title="未选择作品" desc="请先在「作品书架」创建或选定一部作品。" />
      </div>
    );
  }

  const createSession = async () => {
    const modeTitle = MODE_OPTIONS.find((m) => m.key === newMode)?.label ?? "推演";
    const title =
      newTitle.trim() ||
      (newMode === "roleplay"
        ? `代入「${newPersona || "主角"}」试演`
        : newMode === "timeline"
          ? "时间线分支推演"
          : "章节细节采风");
    try {
      const created = await api.createWalk(project.id, {
        mode: newMode,
        rule_mode: newRuleMode,
        persona: newPersona || "主角",
        anchor_timeline_id: newAnchor,
        chapter_id: newChapterId,
        title,
      });
      setNewTitle("");
      setActive(created);
      setLeftTab("dossier");
      setTargetChapterId(created.chapter_id || chapters[0]?.id || "");
      setComposeTargetId(created.chapter_id || "");
      setComposedChapter(null);
      setComposeStream("");
      notify(`已开启「${modeTitle}」`, "success");
      await loadAll();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const quickStartCurrentChapter = async () => {
    const chId = currentChapterId || chapters[0]?.id || "";
    const persona = newPersona || chars[0]?.name || "主角";
    const ch = chapters.find((c) => c.id === chId);
    const title = ch ? `代入「${persona}」· ${ch.title}` : `代入「${persona}」试演`;
    try {
      const created = await api.createWalk(project.id, {
        mode: "roleplay",
        rule_mode: "strict_ooc",
        persona,
        chapter_id: chId,
        title,
      });
      setActive(created);
      setLeftTab("dossier");
      setTargetChapterId(chId);
      setComposeTargetId(chId);
      setComposedChapter(null);
      setComposeStream("");
      notify(`已代入「${persona}」开演（《穿书自救》5 次 OOC 严格模式）`, "success");
      await loadAll();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const sendTurn = async (textOverride?: string) => {
    if (!active || busy || composing) return;
    const msg = (textOverride ?? input).trim();
    const note = directorNote.trim();
    if (!textOverride) setInput("");
    setDirectorNote("");

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setStreamingText("");
    setThinkingText("");

    const displayInput = msg || "（请推进当前场景）";
    const optimisticText = note ? `${displayInput}\n[导演指令] ${note}` : displayInput;
    setActive({
      ...active,
      messages: [...active.messages, { role: "user" as const, content: optimisticText, created_at: "" }],
    });

    let acc = "";
    await postSSE<WalkSession>(
      `/api/walk/${active.id}/turn`,
      { input: msg, director_note: note, intensity },
      {
        onThinking: (t) => setThinkingText((prev) => prev + t),
        onDelta: (t) => {
          acc += t;
          setStreamingText(parseWalkActions(acc).body);
        },
        onDone: (ws) => {
          setActive(ws);
          setStreamingText("");
          setThinkingText("");
          setBusy(false);
          abortRef.current = null;
          setSessions((prev) => prev.map((x) => (x.id === ws.id ? ws : x)));
          if (project) {
            void refreshContext(project.id, {
              chapterId: ws.chapter_id || newChapterId || chapters[0]?.id || "",
              persona: ws.persona,
              sessionId: ws.id,
            });
          }
        },
        onError: (err) => {
          setBusy(false);
          setStreamingText("");
          setThinkingText("");
          abortRef.current = null;
          notify(err, err === "已停止生成" ? "info" : "error");
        },
      },
      ctrl.signal,
    );
  };

  const rewindTurn = async () => {
    if (!active || busy || composing || active.messages.length === 0) return;
    setBusy(true);
    try {
      const updated = await api.rewindWalk(active.id);
      setActive(updated);
      setSessions((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      if (project) {
        void refreshContext(project.id, {
          chapterId: updated.chapter_id || newChapterId || chapters[0]?.id || "",
          persona: updated.persona,
          sessionId: updated.id,
        });
      }
      notify("已回退上一轮推演，可重选动作分支", "info");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const runCompose = async () => {
    if (!active || busy || composing) return;
    if (active.messages.length === 0) {
      notify("请先至少完成一轮入戏推演后再一键成片", "error");
      return;
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setComposing(true);
    setComposeStream("");
    setComposeThinking("");
    setComposeError("");
    setComposedChapter(null);

    let acc = "";
    await postSSE<Chapter>(
      `/api/walk/${active.id}/compose`,
      {
        chapter_id: composeTargetId,
        create_new: composeTargetId === "",
        chapter_title: composeTitle.trim() || active.title,
        target_words: composeWords,
        pov: composePOV,
        instruction: composeInstruction,
      },
      {
        onThinking: (t) => setComposeThinking((p) => p + t),
        onDelta: (t) => {
          acc += t;
          setComposeStream(acc);
        },
        onDone: async (ch) => {
          setComposing(false);
          abortRef.current = null;
          setComposeError("");
          setComposedChapter(ch);
          setComposeStream(ch.draft_content || acc);
          setChapterId(ch.id);
          await loadAll();
          notify(`已基于推演实录生成第${ch.chapter_number}章《${ch.title}》(${ch.word_count}字)`, "success");
        },
        onError: (err) => {
          setComposing(false);
          abortRef.current = null;
          if (err !== "已停止生成") {
            setComposeError(err || "成片生成失败，请检查模型设置后重试");
          }
          notify(err, err === "已停止生成" ? "info" : "error");
        },
      },
      ctrl.signal,
    );
  };

  const runHarvest = async () => {
    if (!active) return;
    setBusy(true);
    try {
      const updated = await api.harvestWalk(active.id);
      setActive(updated);
      notify("已提炼新设定与章节执行单", "success");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const applyHarvestAndGo = async (jumpToStudio: boolean) => {
    if (!active?.harvest) return;
    setBusy(true);
    try {
      const res = await api.applyWalkHarvest(active.id, {
        chapter_id: targetChapterId,
        chapter_title: active.title,
        apply_bible: applyBible,
        apply_memo: applyMemo,
        harvest: active.harvest,
      });
      if (res.chapter) setChapterId(res.chapter.id);
      notify("提炼成果已落地入库", "success");
      if (jumpToStudio) setTab("studio");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const switchRuleMode = async (nextMode: WalkRuleMode) => {
    if (!active || busy || composing || active.rule_mode === nextMode) return;
    try {
      const updated = await api.setWalkRuleMode(active.id, nextMode);
      setActive(updated);
      setSessions((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      notify(
        nextMode === "strict_ooc"
          ? "已切换为《穿书自救》严格人设模式（OOC 限 5 次）"
          : "已切换为「自由强执推演」模式",
        "info",
      );
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  return (
    <div className="flex h-[calc(100vh-3rem)] overflow-hidden bg-[var(--lb-bg)]">
      {/* Left Session Sidebar: Clean 2-Tab Drawer (Zero Nested Cards) */}
      {showLeft && (
      <aside className="flex w-72 shrink-0 flex-col overflow-hidden border-r border-[var(--lb-border)] bg-[var(--lb-surface)] xl:w-80">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--lb-border)] px-3 py-2">
          <div className="grid flex-1 grid-cols-2 rounded-xl bg-[var(--lb-elevated)] p-0.5 text-xs font-semibold">
            {[
              { key: "dossier" as LeftPanelTab, label: "角色局势" },
              { key: "sessions" as LeftPanelTab, label: `场次 (${sessions.length})` },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setLeftTab(t.key)}
                className={`rounded-lg py-1.5 transition ${
                  leftTab === t.key
                    ? "bg-[var(--lb-surface)] text-[var(--lb-ai-ink)] shadow-xs"
                    : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowLeft(false)}
            title="收起左侧栏"
            className="rounded-lg p-1.5 text-[var(--lb-ink-soft)] transition hover:bg-[var(--lb-elevated)] hover:text-[var(--lb-ink)]"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[var(--lb-border)] text-xs">
          {leftTab === "dossier" ? (
            !personaDossier && !walkContext ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-[var(--lb-ink-muted)]">尚未建立角色或推演场次</p>
                <button
                  type="button"
                  onClick={() => setLeftTab("sessions")}
                  className="rounded-xl bg-[var(--lb-ai)] px-4 py-2 font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
                >
                  前往创建场次
                </button>
              </div>
            ) : (
              <>
                {/* Persona Header */}
                {personaDossier && (
                  <div className="px-4 py-3.5 space-y-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--lb-ai)] text-xs font-bold text-white">
                        {personaDossier.char.name.slice(0, 1)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-bold text-[var(--lb-ink)]">
                            {personaDossier.char.name}
                          </span>
                          <span className="lb-chip-blue rounded-full px-2 py-0.5 text-[10px] font-semibold">
                            {personaDossier.roleLabel}
                          </span>
                        </div>
                        <p className="truncate text-[11px] text-[var(--lb-ink-muted)]">
                          {personaDossier.char.power_level || "未知境界"} · {personaDossier.char.faction || "散修"}
                        </p>
                      </div>
                    </div>
                    {personaDossier.char.personality && (
                      <p className="text-[11px] leading-relaxed text-[var(--lb-ink-muted)]">
                        <span className="font-semibold text-[var(--lb-ink)]">性格：</span>
                        {personaDossier.char.personality}
                      </p>
                    )}
                    {personaDossier.char.motivation && (
                      <p className="text-[11px] leading-relaxed text-[var(--lb-ink-muted)]">
                        <span className="font-semibold text-[var(--lb-ink)]">执念：</span>
                        {personaDossier.char.motivation}
                      </p>
                    )}
                  </div>
                )}

                {/* 5-Strike OOC Meter */}
                {active && (active.rule_mode !== "free" || (active.state?.ooc_count ?? 0) > 0) && (
                  <div className="px-4 py-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--lb-ink)]">
                        <ShieldAlert className="h-3.5 w-3.5 text-rose-500" />
                        穿书人设 · OOC 警戒
                      </span>
                      <span
                        className={`sf-tabular rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          (active.state?.ooc_count ?? 0) >= (active.state?.max_ooc || 5)
                            ? "lb-chip-rose"
                            : (active.state?.ooc_count ?? 0) > 0
                              ? "lb-chip-amber"
                              : "lb-chip-green"
                        }`}
                      >
                        {active.state?.ooc_count ?? 0}/{active.state?.max_ooc || 5} 次
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {Array.from({ length: active.state?.max_ooc || 5 }).map((_, idx) => {
                        const hits = active.state?.ooc_count ?? 0;
                        const lit = idx < hits;
                        return (
                          <div
                            key={idx}
                            className={`h-1.5 rounded-full transition ${
                              lit
                                ? hits >= 4
                                  ? "bg-rose-500"
                                  : "bg-amber-500"
                                : "bg-[var(--lb-elevated)]"
                            }`}
                          />
                        );
                      })}
                    </div>
                    {active.state?.npc_awakenings && active.state.npc_awakenings.length > 0 && (
                      <div className="space-y-1 pt-0.5">
                        {active.state.npc_awakenings.map((aw) => (
                          <div key={aw.name} className="lb-chip-rose rounded-lg px-2.5 py-1.5 text-[11px] leading-snug">
                            <span className="font-bold">
                              {aw.name}（{aw.status}）：
                            </span>
                            {aw.note || "已脱离原定剧本自主应对"}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Chapter & Quest Reality Tracker */}
                {walkContext && (
                  <div className="px-4 py-3 space-y-2 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="lb-chip-blue rounded-full px-2 py-0.5 text-[10px] font-semibold">
                        {walkContext.chapter_number > 0
                          ? `第 ${walkContext.chapter_number} 章《${walkContext.chapter_title}》`
                          : "卷内推演锚点"}
                      </span>
                      {walkContext.volume_range && (
                        <span className="text-[10px] text-[var(--lb-ink-soft)]">
                          {walkContext.volume_title} · {walkContext.volume_range}
                        </span>
                      )}
                    </div>
                    {walkContext.mainline_goal && (
                      <p className="leading-relaxed text-[var(--lb-ink-muted)]">
                        <span className="font-semibold text-[var(--lb-ink)]">主线：</span>
                        {walkContext.mainline_goal}
                      </p>
                    )}
                    {walkContext.quests.length > 0 && (
                      <div className="divide-y divide-[var(--lb-border)] pt-1">
                        {walkContext.quests.map((q) => {
                          const st = questStatusMeta(q.status, q.resolved_chapter);
                          return (
                            <div
                              key={q.id || q.title}
                              className={`py-2 first:pt-1 last:pb-0 ${st.muted ? "opacity-60" : ""}`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span
                                  className={`truncate font-semibold text-[var(--lb-ink)] ${
                                    st.muted ? "line-through" : ""
                                  }`}
                                >
                                  {q.title}
                                </span>
                                <span className={`${st.chip} shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold`}>
                                  {q.status_label || st.label}
                                </span>
                              </div>
                              {(q.note || q.premise) && (
                                <p className="mt-0.5 line-clamp-2 text-[10px] text-[var(--lb-ink-muted)]">
                                  {q.note || q.premise}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Items, Skills & Ties */}
                {personaDossier && (
                  <div className="px-4 py-3 space-y-3 text-[11px]">
                    <div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--lb-ink)]">
                        <Package className="h-3.5 w-3.5 text-amber-500" /> 随身物品（点击代入调用）
                      </span>
                      {(walkContext?.items ?? []).length === 0 && personaDossier.ownedItems.length === 0 ? (
                        <p className="mt-1 text-[10px] text-[var(--lb-ink-soft)]">暂无登记随身器物</p>
                      ) : walkContext ? (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {walkContext.items.map((it) => {
                            const usable = it.usable && it.remaining > 0;
                            const durTag = it.durability === "consumable" ? "一次性" : "持久";
                            return (
                              <button
                                key={it.id}
                                type="button"
                                disabled={!active || !usable}
                                title={`${it.status_label} · ${it.reason || it.description}`}
                                onClick={() =>
                                  setInput((prev) => `${prev ? `${prev} ` : ""}我取出「${it.name}」，`)
                                }
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
                                  usable
                                    ? "lb-chip-amber hover:opacity-90 disabled:opacity-50"
                                    : "lb-chip-neutral opacity-60 line-through cursor-not-allowed"
                                }`}
                              >
                                {!usable && <Lock className="h-2.5 w-2.5" />}
                                <span>{it.name}</span>
                                <span className="opacity-85">
                                  {usable
                                    ? `(${durTag}${it.remaining > 1 ? `×${it.remaining}` : ""})`
                                    : "(已耗尽)"}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {personaDossier.ownedItems.map((it) => (
                            <button
                              key={it.id}
                              type="button"
                              disabled={!active}
                              title={`${it.grade || it.category} · ${it.description}`}
                              onClick={() =>
                                setInput((prev) => `${prev ? `${prev} ` : ""}我取出「${it.name}」，`)
                              }
                              className="lb-chip-amber rounded-full px-2.5 py-1 text-[10px] font-semibold transition hover:opacity-90 disabled:opacity-50"
                            >
                              {it.name}
                              {it.quantity > 1 ? ` ×${it.quantity}` : ""}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--lb-ink)]">
                        <Sparkles className="h-3.5 w-3.5 text-[var(--lb-ai)]" /> 掌握功法（点击施展）
                      </span>
                      {personaDossier.ownedSkills.length === 0 ? (
                        <p className="mt-1 text-[10px] text-[var(--lb-ink-soft)]">暂无登记专属功法</p>
                      ) : (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {personaDossier.ownedSkills.map((sk) => (
                            <button
                              key={sk.id}
                              type="button"
                              disabled={!active}
                              title={`熟练度:${sk.proficiency || "未知"} | 代价:${sk.cost_cooldown || "无"}`}
                              onClick={() =>
                                setInput((prev) => `${prev ? `${prev} ` : ""}我运转「${sk.name}」，`)
                              }
                              className="lb-chip-blue rounded-full px-2.5 py-1 text-[10px] font-semibold transition hover:opacity-90 disabled:opacity-50"
                            >
                              {sk.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {personaDossier.ties.length > 0 && (
                      <div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--lb-ink)]">
                          <Network className="h-3.5 w-3.5 text-[var(--lb-ai)]" /> 核心人脉与敌我
                        </span>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {(walkContext?.ties.length ? walkContext.ties : personaDossier.ties).map((t) => {
                            const aw = active?.state?.npc_awakenings?.find((a) => a.name === t.other);
                            return (
                              <span
                                key={`${t.other}-${t.label}`}
                                title={aw ? `觉醒态度：${aw.status} ${aw.note || ""}` : undefined}
                                className={`${
                                  aw ? "lb-chip-rose" : "lb-chip-neutral"
                                } rounded-full px-2 py-0.5 text-[10px] font-medium`}
                              >
                                {t.other}·{t.label}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )
          ) : (
            <>
              {/* Sessions Tab: New Theater Form (Flat on Drawer Surface) */}
              <div className="p-4 space-y-2.5">
                <p className="font-semibold text-[var(--lb-ink)]">新建推演剧场</p>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--lb-elevated)] p-0.5">
                  {MODE_OPTIONS.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setNewMode(m.key)}
                      className={`rounded-lg py-1.5 text-[11px] font-medium transition-colors ${
                        newMode === m.key
                          ? "bg-[var(--lb-ai)] text-white"
                          : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                      }`}
                    >
                      {m.shortLabel}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] leading-relaxed text-[var(--lb-ink-muted)]">
                  {MODE_OPTIONS.find((m) => m.key === newMode)?.desc}
                </p>

                <div>
                  <label className="mb-1 block text-[11px] text-[var(--lb-ink-soft)]">执行规则（可随时切换）</label>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setNewRuleMode("strict_ooc")}
                      className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                        newRuleMode === "strict_ooc"
                          ? "bg-[var(--lb-ai)] text-white"
                          : "border border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)]"
                      }`}
                    >
                      穿书人设 (5次OOC)
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewRuleMode("free")}
                      className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                        newRuleMode === "free"
                          ? "bg-[var(--lb-ai)] text-white"
                          : "border border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)]"
                      }`}
                    >
                      自由强执推演
                    </button>
                  </div>
                </div>

                {newMode === "roleplay" && (
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--lb-ink-soft)]">代入身份</label>
                    <input
                      list="sf-walk-chars"
                      value={newPersona}
                      onChange={(e) => setNewPersona(e.target.value)}
                      placeholder="输入或选择角色名"
                      className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
                    />
                    <datalist id="sf-walk-chars">
                      {chars.map((c) => (
                        <option key={c.id} value={c.name} />
                      ))}
                    </datalist>
                  </div>
                )}

                {newMode === "timeline" && events.length > 0 && (
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--lb-ink-soft)]">锚定时间线事件</label>
                    <select
                      value={newAnchor}
                      onChange={(e) => setNewAnchor(e.target.value)}
                      className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)]"
                    >
                      <option value="">自由假设起点</option>
                      {events.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          [{ev.story_time}] {ev.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-[11px] text-[var(--lb-ink-soft)]">关联章节（可选）</label>
                  <select
                    value={newChapterId}
                    onChange={(e) => setNewChapterId(e.target.value)}
                    className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)]"
                  >
                    <option value="">成片/提炼时自动新建章节</option>
                    {chapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        第{c.chapter_number}章 {c.title}
                      </option>
                    ))}
                  </select>
                </div>

                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="剧场场次名（可选）"
                  className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void createSession()}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-[var(--lb-ai)] py-2 font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
                >
                  <Plus className="h-3.5 w-3.5" /> 开启推演场次
                </button>
              </div>

              <div className="p-4 space-y-2">
                <p className="text-[11px] font-semibold text-[var(--lb-ink-soft)]">历史场次 ({sessions.length})</p>
                {sessions.length === 0 ? (
                  <p className="text-[11px] text-[var(--lb-ink-soft)]">暂无历史场次</p>
                ) : (
                  <div className="space-y-1.5">
                    {sessions.map((s) => (
                      <div
                        key={s.id}
                        onClick={() => {
                          setActive(s);
                          setLeftTab("dossier");
                          setTargetChapterId(s.chapter_id || chapters[0]?.id || "");
                          setComposeTargetId(s.chapter_id || "");
                          setComposedChapter(null);
                          setComposeStream("");
                        }}
                        className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-xs transition-colors ${
                          active?.id === s.id
                            ? "border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)] text-[var(--lb-ai-ink)]"
                            : "border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{s.title}</p>
                          <p className="text-[11px] text-[var(--lb-ink-muted)]">
                            {MODE_OPTIONS.find((m) => m.key === s.mode)?.shortLabel} ·{" "}
                            {s.rule_mode === "free"
                              ? "自由强执"
                              : `穿书OOC ${s.state?.ooc_count ?? 0}/${s.state?.max_ooc || 5}`}{" "}
                            · {Math.ceil(s.messages.length / 2)} 幕
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            await api.deleteWalk(s.id);
                            if (active?.id === s.id) setActive(null);
                            await loadAll();
                          }}
                          className="p-1 text-[var(--lb-ink-soft)] hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </aside>
      )}

      {/* Center Cinema Theater */}
      <section className="lb-dot-canvas flex min-w-0 flex-1 flex-col">
        {!active ? (
          <>
            <div className="flex items-center justify-between border-b border-[var(--lb-border)] bg-[var(--lb-surface)] px-5 py-2.5">
              <span className="text-xs font-semibold text-[var(--lb-ink-muted)]">入戏剧场</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowLeft((v) => !v)}
                  title={showLeft ? "收起左侧场次与档案" : "展开左侧场次与档案"}
                  className={`rounded-lg border p-1.5 transition ${
                    showLeft
                      ? "lb-chip-blue"
                      : "border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                  }`}
                >
                  <PanelLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowRight((v) => !v)}
                  title={showRight ? "收起右侧成片与提炼" : "展开右侧成片与提炼"}
                  className={`rounded-lg border p-1.5 transition ${
                    showRight
                      ? "lb-chip-blue"
                      : "border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                  }`}
                >
                  <PanelRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (isFocusMode) {
                      setShowLeft(true);
                      setShowRight(true);
                    } else {
                      setShowLeft(false);
                      setShowRight(false);
                    }
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    isFocusMode
                      ? "bg-[var(--lb-ai)] text-white"
                      : "border border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                  }`}
                >
                  {isFocusMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                  <span>{isFocusMode ? "退出专注" : "专注对戏"}</span>
                </button>
              </div>
            </div>
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)] text-[var(--lb-ai)]">
              <Compass className="h-7 w-7" />
            </div>
            <p className="sf-serif mt-4 text-xl font-bold text-[var(--lb-ink)]">先入戏，再成片</p>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--lb-ink-muted)]">
              选择角色身份或时间线锚点开启对戏，随时下达「幕后导演指令」控场或回退重选；聊透之后在右侧点击「一键成片」，直接升华为完整正史章节。
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => void quickStartCurrentChapter()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--lb-ai)] px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[var(--lb-ai-hover)]"
              >
                <Sparkles className="h-4 w-4" /> 一键开演当前章（代入{chars[0]?.name || "主角"}）
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLeft(true);
                  setLeftTab("sessions");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] px-4 py-2.5 text-xs font-medium text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]"
              >
                自定义开场设置
              </button>
            </div>
          </div>
          </>
        ) : (
          <>
            {/* Cinema Stage Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--lb-border)] bg-[var(--lb-surface)] px-5 py-2.5">
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--lb-ai)] text-xs font-bold text-white">
                  {(active.persona || "演").slice(0, 1)}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[var(--lb-ink)]">{active.title}</h3>
                  <p className="text-[11px] text-[var(--lb-ink-muted)]">
                    {MODE_OPTIONS.find((m) => m.key === active.mode)?.label}
                    {active.mode === "roleplay" ? ` · 代入：${active.persona}` : ""}
                    {` · 共 ${Math.ceil(active.messages.length / 2)} 幕`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Sidebar Collapse & Focus Mode Controls */}
                <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-0.5">
                  <button
                    type="button"
                    onClick={() => setShowLeft((v) => !v)}
                    title={showLeft ? "收起左侧场次与档案" : "展开左侧场次与档案"}
                    className={`rounded-lg p-1.5 transition ${
                      showLeft
                        ? "bg-[var(--lb-ai)] text-white"
                        : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                    }`}
                  >
                    <PanelLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRight((v) => !v)}
                    title={showRight ? "收起右侧成片与提炼" : "展开右侧成片与提炼"}
                    className={`rounded-lg p-1.5 transition ${
                      showRight
                        ? "bg-[var(--lb-ai)] text-white"
                        : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                    }`}
                  >
                    <PanelRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isFocusMode) {
                        setShowLeft(true);
                        setShowRight(true);
                      } else {
                        setShowLeft(false);
                        setShowRight(false);
                      }
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                      isFocusMode
                        ? "bg-[var(--lb-ai)] text-white"
                        : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                    }`}
                  >
                    {isFocusMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                    <span>{isFocusMode ? "退出专注" : "专注对戏"}</span>
                  </button>
                </div>
                {/* Rule Mode Switcher: 《穿书自救》严格人设 vs 自由强执 */}
                <div className="inline-flex items-center rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-0.5">
                  <button
                    type="button"
                    disabled={busy || composing}
                    onClick={() => void switchRuleMode("strict_ooc")}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      active.rule_mode !== "free"
                        ? "bg-[var(--lb-ai)] text-white"
                        : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                    }`}
                  >
                    穿书人设 · OOC {active.state?.ooc_count ?? 0}/{active.state?.max_ooc || 5}
                  </button>
                  <button
                    type="button"
                    disabled={busy || composing}
                    onClick={() => void switchRuleMode("free")}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      active.rule_mode === "free"
                        ? "bg-[var(--lb-ai)] text-white"
                        : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                    }`}
                  >
                    自由强执
                  </button>
                </div>
                {/* 4-Way Scene Tension Selector */}
                <div className="inline-flex items-center rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-0.5">
                  {INTENSITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      title={opt.hint}
                      onClick={() => setIntensity(opt.key)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                        intensity === opt.key
                          ? "bg-[var(--lb-ai)] text-white"
                          : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                      }`}
                    >
                      {opt.key === "action" && <Flame className="h-3 w-3" />}
                      {opt.label}
                    </button>
                  ))}
                </div>

                {active.messages.length >= 2 && (
                  <button
                    type="button"
                    disabled={busy || composing}
                    onClick={() => void rewindTurn()}
                    title="撤销最后一轮对戏并回到上一分支点"
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--lb-ink-muted)] hover:border-[var(--lb-ai-border)] hover:text-[var(--lb-ink)] disabled:opacity-40"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> 回退一幕
                  </button>
                )}

                {active.messages.length === 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void sendTurn("")}
                    className="inline-flex items-center gap-1 rounded-xl bg-[var(--lb-ai)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> 由 AI 开场
                  </button>
                )}
              </div>
            </div>

            {/* Theater Stream */}
            <div className="flex-1 space-y-4 overflow-y-auto px-6 py-6">
              {parsedMessages.map((m, idx) => {
                const turnNo = Math.floor(idx / 2) + 1;
                const turnOOCs =
                  m.role === "assistant"
                    ? (active.state?.ooc_logs ?? []).filter((e) => e.turn === turnNo)
                    : [];
                return m.role === "user" ? (
                  <div key={idx} className="flex justify-end">
                    <div className="max-w-[78%] rounded-2xl rounded-tr-sm border border-[var(--lb-ai-border)] bg-[var(--lb-ai)] px-4 py-2.5 text-xs leading-relaxed whitespace-pre-wrap text-white shadow-xs">
                      {m.body}
                    </div>
                  </div>
                ) : (
                  <div key={idx} className="flex justify-start">
                    <div className="w-full max-w-[88%] overflow-hidden rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] shadow-xs">
                      <div className="flex items-center justify-between border-b border-[var(--lb-border)] bg-[var(--lb-elevated)] px-4 py-1.5 text-[10px] text-[var(--lb-ink-soft)]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--lb-ai-ink)]">
                          <Clapperboard className="h-3 w-3" /> 第 {turnNo} 幕 · 现场演绎
                        </span>
                        <span className="sf-tabular">{m.body.replace(/\s+/g, "").length} 字</span>
                      </div>
                      {turnOOCs.map((ooc, oIdx) => (
                        <div
                          key={oIdx}
                          className={`${
                            ooc.delta > 0 ? "lb-chip-rose" : "lb-chip-green"
                          } mx-4 mt-3 rounded-xl px-3.5 py-2 text-xs leading-relaxed`}
                        >
                          <div className="flex items-center gap-1.5 font-bold">
                            {ooc.delta > 0 ? (
                              <>
                                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                                <span>
                                  《穿书系统警告》触发 OOC 角色崩人设（+{ooc.delta} · 累计{" "}
                                  {active.state?.ooc_count ?? 0}/{active.state?.max_ooc || 5}）
                                </span>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                <span>《人设纠偏成功》违和度下降（{ooc.delta}）</span>
                              </>
                            )}
                          </div>
                          {ooc.reason && <p className="mt-1 text-[11px]">{ooc.reason}</p>}
                          {ooc.npc_reaction && (
                            <p className="mt-1 text-[11px] font-semibold">
                              NPC 自主觉醒反应：{ooc.npc_reaction}
                            </p>
                          )}
                        </div>
                      ))}
                      <div className="sf-serif px-5 py-4 text-sm leading-relaxed whitespace-pre-wrap text-[var(--lb-ink)]">
                        {m.body}
                      </div>
                    </div>
                  </div>
                );
              })}

              {thinkingText && !streamingText && (
                <div className="flex justify-start">
                  <div className="inline-flex items-center gap-2 rounded-2xl border border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)] px-4 py-2.5 text-xs text-[var(--lb-ai-ink)]">
                    <Brain className="h-3.5 w-3.5 animate-pulse" />
                    正在依据世界档案推演反应（思考 {thinkingText.length} 字）...
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="ml-2 inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-0.5 text-[11px] text-white"
                    >
                      <Square className="h-2.5 w-2.5 fill-current" /> 停止
                    </button>
                  </div>
                </div>
              )}

              {streamingText && (
                <div className="flex justify-start">
                  <div className="w-full max-w-[88%] overflow-hidden rounded-2xl border border-[var(--lb-ai-border)] bg-[var(--lb-surface)] shadow-sm">
                    <div className="sf-serif px-5 py-4 text-sm leading-relaxed whitespace-pre-wrap text-[var(--lb-ink)]">
                      {streamingText}
                    </div>
                  </div>
                </div>
              )}
              <div ref={chatBottomRef} />
            </div>

            {/* Bottom Controls: Dynamic Actions + Director Note + Input */}
            <div className="border-t border-[var(--lb-border)] bg-[var(--lb-surface)] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-semibold text-[var(--lb-accent)]">场景建议动作</span>
                {dynamicActions.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    disabled={busy || composing}
                    onClick={() => void sendTurn(qp)}
                    className="rounded-lg border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1 text-[11px] text-[var(--lb-ink)] transition hover:border-[var(--lb-ai-border)] hover:text-[var(--lb-ai-ink)] disabled:opacity-40"
                  >
                    {qp}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowDirector((v) => !v)}
                  className={`ml-auto rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                    showDirector || directorNote.trim()
                      ? "lb-chip-amber"
                      : "border-[var(--lb-border)] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                  }`}
                >
                  导演暗线指令
                </button>
              </div>

              {showDirector && (
                <input
                  value={directorNote}
                  onChange={(e) => setDirectorNote(e.target.value)}
                  placeholder="幕后导演控制（例：让反派借故试探残玉，暂不撕破脸；正文不会泄露此条）"
                  className="w-full rounded-xl border border-[var(--lb-chip-amber-border)] bg-[var(--lb-elevated)] px-3 py-1.5 text-xs text-[var(--lb-ink)] placeholder:text-[var(--lb-ink-soft)] focus:border-[var(--lb-accent)] focus:outline-none"
                />
              )}

              <div className="flex gap-2">
                <textarea
                  rows={2}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      if (input.trim() && !busy && !composing) void sendTurn();
                    }
                  }}
                  placeholder="输入你的动作、试探台词、时间线假设或回答（Enter 发送，Shift+Enter 换行）..."
                  className="flex-1 resize-none rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-3 py-2 text-xs text-[var(--lb-ink)] placeholder:text-[var(--lb-ink-soft)] focus:border-[var(--lb-ai)] focus:outline-none"
                />
                {busy ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" /> 停止
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={composing || !input.trim()}
                    onClick={() => void sendTurn()}
                    className="inline-flex items-center gap-1 rounded-xl bg-[var(--lb-ai)] px-4 text-xs font-semibold text-white hover:bg-[var(--lb-ai-hover)] disabled:opacity-40"
                  >
                    <Send className="h-3.5 w-3.5" /> 发送
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </section>

      {/* Right Workbench: One-Click Finished Prose & Structured Harvest */}
      {showRight && (
      <aside className="flex w-96 shrink-0 flex-col border-l border-[var(--lb-border)] bg-[var(--lb-surface)]">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--lb-border)] px-3 py-2">
          <div className="grid flex-1 grid-cols-2 rounded-xl bg-[var(--lb-elevated)] p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setRightTab("compose")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition ${
                rightTab === "compose"
                  ? "bg-[var(--lb-surface)] text-[var(--lb-ai-ink)] shadow-xs"
                  : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
              }`}
            >
              <Feather className="h-3.5 w-3.5" /> 一键成片
            </button>
            <button
              type="button"
              onClick={() => setRightTab("harvest")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition ${
                rightTab === "harvest"
                  ? "bg-[var(--lb-surface)] text-[var(--lb-ai-ink)] shadow-xs"
                  : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
              }`}
            >
              <PackageCheck className="h-3.5 w-3.5" /> 提炼设定
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowRight(false)}
            title="收起右侧栏"
            className="rounded-lg p-1.5 text-[var(--lb-ink-soft)] transition hover:bg-[var(--lb-elevated)] hover:text-[var(--lb-ink)]"
          >
            <PanelRightClose className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[var(--lb-border)] text-xs">
          {rightTab === "compose" ? (
            <>
              <div className="p-4 space-y-3">
                <div>
                  <p className="font-semibold text-[var(--lb-ink)]">从入戏实录直出完整章节正文</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[var(--lb-ink-muted)]">
                    AI 将把左侧你亲历演出的对白、动作、物证与转折无痕转为小说成片，并严格校准全书视角与文风。
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-[var(--lb-ink-soft)]">落地目标章节</label>
                  <select
                    value={composeTargetId}
                    onChange={(e) => setComposeTargetId(e.target.value)}
                    className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)]"
                  >
                    <option value="">自动新建下一章并写入草稿</option>
                    {chapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        覆盖第{c.chapter_number}章 · {c.title}
                      </option>
                    ))}
                  </select>
                </div>

                {!composeTargetId && (
                  <input
                    value={composeTitle}
                    onChange={(e) => setComposeTitle(e.target.value)}
                    placeholder={active?.title ? `新章标题（默认：${active.title}）` : "新章标题"}
                    className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
                  />
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--lb-ink-soft)]">成片目标字数</label>
                    <div className="flex gap-1">
                      {[1500, 2500, 3500].map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => setComposeWords(w)}
                          className={`sf-tabular flex-1 rounded-lg border py-1 text-[11px] font-medium ${
                            composeWords === w
                              ? "border-[var(--lb-ai)] bg-[var(--lb-ai-soft)] text-[var(--lb-ai-ink)]"
                              : "border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink-muted)]"
                          }`}
                        >
                          {w}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--lb-ink-soft)]">成片视角转换</label>
                    <select
                      value={composePOV}
                      onChange={(e) => setComposePOV(e.target.value)}
                      title={`作品默认视角：${project.pov || "默认"}`}
                      className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2 py-1 text-[11px] text-[var(--lb-ink)]"
                    >
                      <option value="">跟随作品默认</option>
                      <option value="第三人称有限">第三人称有限</option>
                      <option value="第一人称">第一人称</option>
                      <option value="第三人称全知">第三人称全知</option>
                    </select>
                  </div>
                </div>

                <textarea
                  rows={2}
                  value={composeInstruction}
                  onChange={(e) => setComposeInstruction(e.target.value)}
                  placeholder="附加成片要求（可选：例如保留某句台词、放慢末尾交锋）"
                  className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
                />

                {composing ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 font-semibold text-white hover:bg-rose-700"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" /> 停止成片生成
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy || !active || active.messages.length === 0}
                    onClick={() => void runCompose()}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--lb-ai)] py-2.5 font-semibold text-white hover:bg-[var(--lb-ai-hover)] disabled:opacity-40"
                  >
                    <Clapperboard className="h-3.5 w-3.5" />
                    基于 {Math.ceil((active?.messages.length ?? 0) / 2)} 幕实录一键成片
                  </button>
                )}
              </div>

              {composeError && (
                <div className="p-4 space-y-2">
                  <div className="lb-chip-rose flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-semibold">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>成片生成失败：{composeError}</span>
                  </div>
                  <button
                    type="button"
                    disabled={composing || busy}
                    onClick={() => void runCompose()}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700"
                  >
                    <RotateCcw className="h-3 w-3" /> 重新尝试成片
                  </button>
                </div>
              )}

              {(composeThinking || composeStream || composedChapter) && (
                <div className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[var(--lb-ai-ink)]">
                      {composing ? "成片实时流式输出中..." : "成片正文预览"}
                    </span>
                    <span className="sf-tabular text-[var(--lb-ink-muted)]">
                      {composeStream.replace(/\s+/g, "").length} 字
                    </span>
                  </div>
                  {composeThinking && !composeStream && (
                    <p className="text-[11px] text-[var(--lb-ink-soft)]">
                      已思考 {composeThinking.length} 字，正在组织正史叙事...
                    </p>
                  )}
                  <div className="sf-serif max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3 text-xs leading-relaxed text-[var(--lb-ink)]">
                    {composeStream}
                  </div>
                  {composedChapter && (
                    <button
                      type="button"
                      onClick={() => {
                        setChapterId(composedChapter.id);
                        setTab("studio");
                      }}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-700"
                    >
                      已写入第{composedChapter.chapter_number}章 · 去写作台审稿定稿 <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--lb-ink)]">沉淀细节 → 设定与大纲</h3>
                  <p className="text-[11px] text-[var(--lb-ink-muted)]">提取对话确立的新人物、道具、关系与 Memo</p>
                </div>
                <button
                  type="button"
                  disabled={busy || composing || !active || active.messages.length === 0}
                  onClick={() => void runHarvest()}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--lb-ai)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--lb-ai-hover)] disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" /> 提炼沉淀
                </button>
              </div>

              {active?.harvest ? (
                <div className="divide-y divide-[var(--lb-border)] text-xs">
                  <div className="py-2.5 first:pt-0">
                    <p className="mb-1 font-semibold text-[var(--lb-ink)]">提炼出的新设定</p>
                    <p className="sf-tabular text-[var(--lb-ink-muted)]">
                      铁律 {active.harvest.world_rules?.length ?? 0} · 人物 {active.harvest.characters?.length ?? 0} · 物品{" "}
                      {active.harvest.items?.length ?? 0} · 技能 {active.harvest.skills?.length ?? 0} · 时间线{" "}
                      {active.harvest.timeline_events?.length ?? 0} · 伏笔 {active.harvest.plot_hooks?.length ?? 0} · 关系{" "}
                      {active.harvest.relations?.length ?? 0}
                    </p>
                  </div>

                  <div className="py-2.5">
                    <p className="mb-1.5 font-semibold text-[var(--lb-ink)]">提炼的章节执行单 (Memo)</p>
                    <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3 leading-relaxed text-[var(--lb-ink)]">
                      {active.harvest.chapter_memo || "（未生成 Memo）"}
                    </div>
                  </div>

                  <div className="pt-2.5 space-y-2.5">
                    <label className="flex cursor-pointer items-center gap-2 text-[var(--lb-ink)]">
                      <input
                        type="checkbox"
                        checked={applyBible}
                        onChange={(e) => setApplyBible(e.target.checked)}
                        className="accent-[var(--lb-ai)]"
                      />
                      <span>将新设定、时间线、伏笔与关系写入设定圣经</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 text-[var(--lb-ink)]">
                      <input
                        type="checkbox"
                        checked={applyMemo}
                        onChange={(e) => setApplyMemo(e.target.checked)}
                        className="accent-[var(--lb-ai)]"
                      />
                      <span>将章节执行单写入目标章节并准备生文</span>
                    </label>

                    {applyMemo && (
                      <select
                        value={targetChapterId}
                        onChange={(e) => setTargetChapterId(e.target.value)}
                        className="w-full rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)]"
                      >
                        <option value="">自动新建下一章并写入 Memo</option>
                        {chapters.map((c) => (
                          <option key={c.id} value={c.id}>
                            覆盖写入：第{c.chapter_number}章 {c.title}
                          </option>
                        ))}
                      </select>
                    )}

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void applyHarvestAndGo(false)}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] py-2 font-medium text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]"
                      >
                        <Check className="h-3.5 w-3.5" /> 仅写入入库
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void applyHarvestAndGo(true)}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-700"
                      >
                        去写作台生文 <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[var(--lb-border-strong)] bg-[var(--lb-elevated)] p-4 text-xs leading-relaxed text-[var(--lb-ink-muted)]">
                  聊出满意转折后，可切回「一键成片」直接写正文，或点右上角「提炼沉淀」先抽取人物、物品、关系与章节 Memo 入库。
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
      )}
    </div>
  );
}
