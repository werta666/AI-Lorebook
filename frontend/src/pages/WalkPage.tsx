import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Brain,
  Check,
  Clapperboard,
  Compass,
  Feather,
  Flame,
  GitBranch,
  MessageSquareText,
  PackageCheck,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  UserRound,
} from "lucide-react";
import { api, postSSE } from "../api/client";
import type {
  Chapter,
  Character,
  Project,
  TimelineEvent,
  WalkMode,
  WalkSession,
} from "../api/types";
import { useAppStore } from "../store/useAppStore";
import { EmptyState } from "../components/EmptyState";

type IntensityKey = "suspense" | "action" | "emotion" | "mystery";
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
  const m = raw.match(/---\s*ACTIONS\s*---/i);
  if (!m || m.index === undefined) {
    return { body: raw.trim(), actions: [] };
  }
  const body = raw.slice(0, m.index).trim();
  const tail = raw.slice(m.index + m[0].length);
  const actions = tail
    .split("\n")
    .map((line) => line.trim().replace(/^\d+[.)、]\s*/, ""))
    .filter((line) => line.length >= 2 && line.length <= 60)
    .slice(0, 3);
  return { body, actions };
}

export function WalkPage({ project }: { project: Project | null }) {
  const { currentChapterId, setChapterId, setTab, notify } = useAppStore();
  const [sessions, setSessions] = useState<WalkSession[]>([]);
  const [active, setActive] = useState<WalkSession | null>(null);
  const [chars, setChars] = useState<Character[]>([]);
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);

  const [newMode, setNewMode] = useState<WalkMode>("roleplay");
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

  const [applyBible, setApplyBible] = useState(true);
  const [applyMemo, setApplyMemo] = useState(true);
  const [targetChapterId, setTargetChapterId] = useState("");

  const loadAll = async () => {
    if (!project) return;
    try {
      const [ws, cs, evs, chs] = await Promise.all([
        api.listWalks(project.id),
        api.listCharacters(project.id),
        api.listTimeline(project.id),
        api.listChapters(project.id),
      ]);
      setSessions(ws);
      setChars(cs);
      setEvents(evs);
      setChapters(chs);
      if (!newPersona && cs.length > 0) setNewPersona(cs[0].name);
      if (ws.length > 0 && (!active || !ws.some((x) => x.id === active.id))) {
        setActive(ws[0]);
        setTargetChapterId(ws[0].chapter_id || chs[0]?.id || "");
        setComposeTargetId(ws[0].chapter_id || "");
      }
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  useEffect(() => {
    setActive(null);
    setComposedChapter(null);
    setComposeStream("");
    setComposeWords(project?.target_words || 2500);
    void loadAll();
  }, [project?.id]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [active?.messages.length, streamingText]);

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
        persona: newPersona || "主角",
        anchor_timeline_id: newAnchor,
        chapter_id: newChapterId,
        title,
      });
      setNewTitle("");
      setActive(created);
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
    setComposedChapter(null);

    let acc = "";
    await postSSE<Chapter>(
      `/api/walk/${active.id}/compose`,
      {
        chapter_id: composeTargetId,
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
          setComposedChapter(ch);
          setComposeStream(ch.draft_content || acc);
          setChapterId(ch.id);
          await loadAll();
          notify(`已基于推演实录生成第${ch.chapter_number}章《${ch.title}》(${ch.word_count}字)`, "success");
        },
        onError: (err) => {
          setComposing(false);
          abortRef.current = null;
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

  return (
    <div className="flex h-[calc(100vh-3rem)] overflow-hidden bg-[var(--lb-bg)]">
      {/* Left Session Sidebar */}
      <aside className="flex w-72 shrink-0 flex-col gap-4 overflow-y-auto border-r border-[var(--lb-border)] bg-[var(--lb-surface)] p-4 xl:w-80">
        <div>
          <h2 className="text-sm font-bold text-[var(--lb-ink)]">沉浸式入戏推演</h2>
          <p className="mt-0.5 text-xs text-[var(--lb-ink-muted)]">
            先代入世界试演对戏与改写因果，再一键直出正史成片。
          </p>
        </div>

        <div className="space-y-2.5 rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3 text-xs">
          <p className="font-semibold text-[var(--lb-ink)]">新建推演剧场</p>
          <div className="grid grid-cols-3 gap-1">
            {MODE_OPTIONS.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setNewMode(m.key)}
                className={`rounded-lg px-1.5 py-1.5 text-[11px] font-medium transition-colors ${
                  newMode === m.key
                    ? "bg-[var(--lb-ai)] text-white"
                    : "bg-[var(--lb-surface)] text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                }`}
              >
                {m.shortLabel}
              </button>
            ))}
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--lb-ink-muted)]">
            {MODE_OPTIONS.find((m) => m.key === newMode)?.desc}
          </p>

          {newMode === "roleplay" && (
            <div>
              <label className="mb-1 block text-[11px] text-[var(--lb-ink-soft)]">代入身份</label>
              <input
                list="sf-walk-chars"
                value={newPersona}
                onChange={(e) => setNewPersona(e.target.value)}
                placeholder="输入或选择角色名"
                className="w-full rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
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
                className="w-full rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)]"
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
              className="w-full rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)]"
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
            className="w-full rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void createSession()}
            className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-[var(--lb-ai)] py-2 font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
          >
            <Plus className="h-3.5 w-3.5" /> 开启推演场次
          </button>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[var(--lb-ink-soft)]">历史场次 ({sessions.length})</p>
          {sessions.map((s) => (
            <div
              key={s.id}
              onClick={() => {
                setActive(s);
                setTargetChapterId(s.chapter_id || chapters[0]?.id || "");
                setComposeTargetId(s.chapter_id || "");
                setComposedChapter(null);
                setComposeStream("");
              }}
              className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-xs transition-colors ${
                active?.id === s.id
                  ? "border-[var(--lb-ai)] bg-[var(--lb-ai-soft)] text-[var(--lb-ai-ink)]"
                  : "border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]"
              }`}
            >
              <div className="min-w-0">
                <p className="truncate font-semibold">{s.title}</p>
                <p className="text-[11px] text-[var(--lb-ink-muted)]">
                  {MODE_OPTIONS.find((m) => m.key === s.mode)?.shortLabel} · {Math.ceil(s.messages.length / 2)} 幕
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
      </aside>

      {/* Center Cinema Theater */}
      <section className="lb-dot-canvas flex min-w-0 flex-1 flex-col">
        {!active ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)] text-[var(--lb-ai)]">
              <Compass className="h-7 w-7" />
            </div>
            <p className="sf-serif mt-4 text-xl font-bold text-[var(--lb-ink)]">先入戏，再成片</p>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--lb-ink-muted)]">
              选择角色身份或时间线锚点开启对戏，随时下达「幕后导演指令」控场或回退重选；聊透之后在右侧点击「一键成片」，直接升华为完整正史章节。
            </p>
          </div>
        ) : (
          <>
            {/* Cinema Stage Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--lb-border)] bg-[var(--lb-surface)] px-5 py-2.5">
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--lb-ai-border)] bg-[var(--lb-ai-soft)] text-xs font-bold text-[var(--lb-ai-ink)]">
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
              {parsedMessages.map((m, idx) =>
                m.role === "user" ? (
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
                          <Clapperboard className="h-3 w-3" /> 第 {Math.floor(idx / 2) + 1} 幕 · 现场演绎
                        </span>
                        <span className="sf-tabular">{m.body.replace(/\s+/g, "").length} 字</span>
                      </div>
                      <div className="sf-serif border-l-2 border-[var(--lb-ai)] px-5 py-3.5 text-sm leading-relaxed whitespace-pre-wrap text-[var(--lb-ink)]">
                        {m.body}
                      </div>
                    </div>
                  </div>
                ),
              )}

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
                    <div className="sf-serif border-l-2 border-[var(--lb-ai)] px-5 py-3.5 text-sm leading-relaxed whitespace-pre-wrap text-[var(--lb-ink)]">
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
                  className={`ml-auto rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                    showDirector || directorNote.trim()
                      ? "border-[var(--lb-accent)] bg-amber-500/10 text-[var(--lb-accent)]"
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
                  className="w-full rounded-xl border border-amber-500/35 bg-amber-500/8 px-3 py-1.5 text-xs text-[var(--lb-ink)] placeholder:text-[var(--lb-ink-soft)] focus:border-[var(--lb-accent)] focus:outline-none"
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
      <aside className="flex w-96 shrink-0 flex-col border-l border-[var(--lb-border)] bg-[var(--lb-surface)]">
        <div className="grid grid-cols-2 border-b border-[var(--lb-border)] p-2 gap-1.5">
          <button
            type="button"
            onClick={() => setRightTab("compose")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
              rightTab === "compose"
                ? "bg-[var(--lb-ai)] text-white"
                : "text-[var(--lb-ink-muted)] hover:bg-[var(--lb-elevated)] hover:text-[var(--lb-ink)]"
            }`}
          >
            <Feather className="h-3.5 w-3.5" /> 一键成片
          </button>
          <button
            type="button"
            onClick={() => setRightTab("harvest")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
              rightTab === "harvest"
                ? "bg-[var(--lb-ai)] text-white"
                : "text-[var(--lb-ink-muted)] hover:bg-[var(--lb-elevated)] hover:text-[var(--lb-ink)]"
            }`}
          >
            <PackageCheck className="h-3.5 w-3.5" /> 提炼设定
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
          {rightTab === "compose" ? (
            <>
              <div className="rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3 space-y-2.5">
                <p className="font-semibold text-[var(--lb-ink)]">从入戏实录直出完整章节正文</p>
                <p className="text-[11px] leading-relaxed text-[var(--lb-ink-muted)]">
                  AI 将把左侧你亲历演出的对白、动作、物证与转折无痕转为小说成片，并严格校准全书视角与文风。
                </p>

                <div>
                  <label className="mb-1 block text-[11px] text-[var(--lb-ink-soft)]">落地目标章节</label>
                  <select
                    value={composeTargetId}
                    onChange={(e) => setComposeTargetId(e.target.value)}
                    className="w-full rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)]"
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
                    className="w-full rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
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
                              : "border-[var(--lb-border)] bg-[var(--lb-surface)] text-[var(--lb-ink-muted)]"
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
                      className="w-full rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2 py-1 text-[11px] text-[var(--lb-ink)]"
                    >
                      <option value="">跟随作品（{project.pov || "默认"}）</option>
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
                  className="w-full rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)] focus:border-[var(--lb-ai)] focus:outline-none"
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

              {(composeThinking || composeStream || composedChapter) && (
                <div className="space-y-2 rounded-xl border border-[var(--lb-ai-border)] bg-[var(--lb-elevated)] p-3">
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
                  <div className="sf-serif max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] p-3 text-xs leading-relaxed text-[var(--lb-ink)]">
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
            <>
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
                <div className="space-y-3 text-xs">
                  <div className="rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3">
                    <p className="mb-1 font-semibold text-[var(--lb-ink)]">提炼出的新设定</p>
                    <p className="sf-tabular text-[var(--lb-ink-muted)]">
                      铁律 {active.harvest.world_rules?.length ?? 0} · 人物 {active.harvest.characters?.length ?? 0} · 物品{" "}
                      {active.harvest.items?.length ?? 0} · 技能 {active.harvest.skills?.length ?? 0} · 时间线{" "}
                      {active.harvest.timeline_events?.length ?? 0} · 伏笔 {active.harvest.plot_hooks?.length ?? 0} · 关系{" "}
                      {active.harvest.relations?.length ?? 0}
                    </p>
                  </div>

                  <div>
                    <p className="mb-1 font-semibold text-[var(--lb-ink)]">提炼的章节执行单 (Memo)</p>
                    <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3 leading-relaxed text-[var(--lb-ink)]">
                      {active.harvest.chapter_memo || "（未生成 Memo）"}
                    </div>
                  </div>

                  <div className="space-y-2 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] p-3">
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
                        className="w-full rounded-lg border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2.5 py-1.5 text-xs text-[var(--lb-ink)]"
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
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] py-2 font-medium text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]"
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
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
