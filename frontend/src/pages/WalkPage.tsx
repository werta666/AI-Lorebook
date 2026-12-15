import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Brain,
  Check,
  Compass,
  GitBranch,
  MessageSquareText,
  Plus,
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

const MODE_OPTIONS: { key: WalkMode; label: string; shortLabel: string; desc: string; icon: typeof UserRound }[] = [
  {
    key: "roleplay",
    label: "代入世界体验",
    shortLabel: "代入世界",
    desc: "扮演设定角色走进世界试探 NPC 与规则，聊出真实反应再写入章节",
    icon: UserRound,
  },
  {
    key: "timeline",
    label: "时间线改写推演",
    shortLabel: "时间线推演",
    desc: "锚定某个历史节点做 What-If 假设，推演因果与伏笔连锁变化",
    icon: GitBranch,
  },
  {
    key: "interview",
    label: "责编采风访谈",
    shortLabel: "责编采风",
    desc: "构思模糊时由 AI 每次提 1-2 个具象问题，陪你聊出硬核细节",
    icon: MessageSquareText,
  },
];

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

  const [input, setInput] = useState("");
  const [streamingText, setStreamingText] = useState("");
  const [thinkingText, setThinkingText] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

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
      }
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  useEffect(() => {
    setActive(null);
    void loadAll();
  }, [project?.id]);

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
      notify(`已开启「${modeTitle}」`, "success");
      await loadAll();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const sendTurn = async (textOverride?: string) => {
    if (!active) return;
    const msg = (textOverride ?? input).trim();
    if (!textOverride) setInput("");
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setStreamingText("");
    setThinkingText("");

    const optimistic = msg
      ? {
          ...active,
          messages: [...active.messages, { role: "user" as const, content: msg, created_at: "" }],
        }
      : active;
    setActive(optimistic);

    let acc = "";
    await postSSE<WalkSession>(
      `/api/walk/${active.id}/turn`,
      { input: msg },
      {
        onThinking: (t) => setThinkingText((prev) => prev + t),
        onDelta: (t) => {
          acc += t;
          setStreamingText(acc);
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

  const quickPrompts =
    active?.mode === "interview"
      ? ["我想写一场主角被迫妥协的戏，帮我问出细节", "帮我梳理反派此刻的真实动机", "细节差不多了，帮我总结"]
      : active?.mode === "timeline"
        ? ["如果主角在这里没有退让而是直接掀桌呢？", "如果反派提前三天得知了这个秘密？", "评估这条分支最大的逻辑风险"]
        : ["我观察四周动静，先不急着开口", "我亮出底牌试探对方的真实态度", "起身离开，看看谁会追上来"];

  return (
    <div className="flex h-[calc(100vh-3rem)] overflow-hidden">
      {/* Left Session Sidebar */}
      <aside className="flex w-72 shrink-0 flex-col gap-4 overflow-y-auto border-r border-slate-200 bg-[#FAFBFD] p-4 xl:w-80">
        <div>
          <h2 className="text-sm font-bold text-slate-900">沉浸式入戏推演</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            先走入世界试演或边聊边定细节，再一键写入设定库与章节生文。
          </p>
        </div>

        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
          <p className="font-semibold text-slate-800">新建推演会话</p>
          <div className="grid grid-cols-3 gap-1">
            {MODE_OPTIONS.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setNewMode(m.key)}
                className={`rounded-lg px-1.5 py-1.5 text-[11px] font-medium transition-colors ${
                  newMode === m.key ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600 hover:text-slate-900"
                }`}
              >
                {m.shortLabel}
              </button>
            ))}
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">
            {MODE_OPTIONS.find((m) => m.key === newMode)?.desc}
          </p>

          {newMode === "roleplay" && (
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">代入身份</label>
              <input
                list="sf-walk-chars"
                value={newPersona}
                onChange={(e) => setNewPersona(e.target.value)}
                placeholder="输入或选择角色名"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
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
              <label className="mb-1 block text-[11px] text-slate-500">锚定时间线事件</label>
              <select
                value={newAnchor}
                onChange={(e) => setNewAnchor(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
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
            <label className="mb-1 block text-[11px] text-slate-500">关联章节（可选）</label>
            <select
              value={newChapterId}
              onChange={(e) => setNewChapterId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
            >
              <option value="">推演后自动新建章节</option>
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
            placeholder="会话主题（可选）"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void createSession()}
            className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-slate-900 py-2 font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" /> 开启推演
          </button>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-slate-500">历史推演 ({sessions.length})</p>
          {sessions.map((s) => (
            <div
              key={s.id}
              onClick={() => {
                setActive(s);
                setTargetChapterId(s.chapter_id || chapters[0]?.id || "");
              }}
              className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-xs transition-colors ${
                active?.id === s.id
                  ? "border-indigo-600 bg-indigo-600 text-white"
                  : "border-slate-200 bg-white text-slate-800 hover:bg-slate-50"
              }`}
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{s.title}</p>
                <p className={active?.id === s.id ? "text-indigo-100" : "text-slate-400"}>
                  {MODE_OPTIONS.find((m) => m.key === s.mode)?.shortLabel} · {s.messages.length} 轮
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
                className="p-1 opacity-60 hover:text-red-300 hover:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* Center Theater Chat */}
      <section className="lb-dot-canvas flex min-w-0 flex-1 flex-col">
        {!active ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <Compass className="h-6 w-6" />
            </div>
            <p className="mt-3 text-lg font-bold text-slate-900">在故事里先走一遭</p>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
              在左侧选择「代入世界」「时间线推演」或「责编采风」开启对话，聊出来的细节可直接写入设定库并生文。
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between border-b border-[var(--lb-border)] bg-[var(--lb-surface)] px-6 py-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{active.title}</h3>
                <p className="text-[11px] text-slate-500">
                  {MODE_OPTIONS.find((m) => m.key === active.mode)?.label}
                  {active.mode === "roleplay" ? ` · 代入：${active.persona}` : ""}
                </p>
              </div>
              {active.messages.length === 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendTurn("")}
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
                >
                  <Sparkles className="h-3.5 w-3.5" /> 由 AI 开场
                </button>
              )}
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-6 py-6">
              {active.messages.map((m, idx) => (
                <div
                  key={idx}
                  className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      m.role === "user"
                        ? "bg-[var(--lb-ai)] text-white shadow-xs"
                        : "sf-serif border border-[var(--lb-border)] bg-[var(--lb-surface)] text-[var(--lb-ink)] shadow-xs"
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))}
              {thinkingText && !streamingText && (
                <div className="flex justify-start">
                  <div className="inline-flex items-center gap-2 rounded-2xl border border-indigo-400/30 bg-indigo-50 px-4 py-2.5 text-xs text-indigo-700">
                    <Brain className="h-3.5 w-3.5 animate-pulse" />
                    AI 正在入戏推演构思（已思考 {thinkingText.length} 字）...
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
                  <div className="sf-serif max-w-[82%] rounded-2xl border border-indigo-300 bg-white px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap text-slate-900 shadow-sm">
                    {streamingText}
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-slate-200 bg-white p-4">
              <div className="mb-2.5 flex flex-wrap gap-1.5">
                {quickPrompts.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    disabled={busy}
                    onClick={() => void sendTurn(qp)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 hover:border-indigo-300 hover:text-indigo-700"
                  >
                    {qp}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <textarea
                  rows={2}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      if (input.trim() && !busy) void sendTurn();
                    }
                  }}
                  placeholder="输入你的行动、对白、假设改写，或回答责编问题（Enter 发送）..."
                  className="flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busy || !input.trim()}
                  onClick={() => void sendTurn()}
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" /> 发送
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Right Harvest Panel */}
      <aside className="flex w-88 shrink-0 flex-col gap-3 overflow-y-auto border-l border-slate-200 bg-white p-4 xl:w-96">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">沉淀细节 → 生文闭环</h3>
            <p className="text-[11px] text-slate-500">将对话成果变成设定与章节执行单</p>
          </div>
          <button
            type="button"
            disabled={busy || !active || active.messages.length === 0}
            onClick={() => void runHarvest()}
            className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5" /> 提炼沉淀
          </button>
        </div>

        {active?.harvest ? (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="mb-1 font-semibold text-slate-900">提炼出的新设定</p>
              <p className="sf-tabular text-slate-600">
                铁律 {active.harvest.world_rules?.length ?? 0} · 人物 {active.harvest.characters?.length ?? 0} · 物品{" "}
                {active.harvest.items?.length ?? 0} · 技能 {active.harvest.skills?.length ?? 0} · 时间线{" "}
                {active.harvest.timeline_events?.length ?? 0} · 伏笔 {active.harvest.plot_hooks?.length ?? 0} · 关系{" "}
                {active.harvest.relations?.length ?? 0}
              </p>
            </div>

            <div>
              <p className="mb-1 font-semibold text-slate-900">提炼的章节执行单 (Memo)</p>
              <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3 leading-relaxed text-slate-800">
                {active.harvest.chapter_memo || "（未生成 Memo）"}
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 p-3">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={applyBible}
                  onChange={(e) => setApplyBible(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>将新设定、时间线、伏笔与关系写入设定圣经</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={applyMemo}
                  onChange={(e) => setApplyMemo(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>将章节执行单写入目标章节并准备生文</span>
              </label>

              {applyMemo && (
                <select
                  value={targetChapterId}
                  onChange={(e) => setTargetChapterId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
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
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-slate-200 py-2 font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Check className="h-3.5 w-3.5" /> 仅写入入库
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void applyHarvestAndGo(true)}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 py-2 font-medium text-white hover:bg-emerald-700"
                >
                  去写作台生文 <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4 text-xs leading-relaxed text-slate-500">
            聊出令你满意的场景转折或新设定后，点击右上角「提炼沉淀」，AI 会自动汇总成结构化设定与章节执行单，一键直通正文创作。
          </div>
        )}
      </aside>
    </div>
  );
}
