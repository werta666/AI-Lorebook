import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  FileText,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sliders,
  Trash2,
  Upload,
  Wand2,
  Zap,
} from "lucide-react";
import { api } from "../api/client";
import type { LLMProvider, Project, PromptTemplateInfo, RoleRoute, UsageStats } from "../api/types";
import { type UiTheme, useAppStore } from "../store/useAppStore";
import { LexiconCenterPanel } from "../components/LexiconCenterPanel";
import { StyleCloneModal } from "../components/StyleCloneModal";

type SettingsTab = "models" | "lexicons" | "prompts" | "usage";

const THEME_OPTIONS: { key: UiTheme; label: string; swatch: string }[] = [
  { key: "dark", label: "曜石黑", swatch: "#181B20" },
  { key: "linen", label: "雅川瓷白", swatch: "#F1F3F5" },
  { key: "forest", label: "雅丹玄青", swatch: "#16211E" },
];

const ROLE_META: Record<string, { name: string; duty: string }> = {
  architect: { name: "世界构筑师", duty: "灵感拆解为世界铁律、人物、物品与分卷骨架" },
  planner: { name: "章节规划师", duty: "编译章节执行单 (Memo) 与入戏推演对话" },
  writer: { name: "正文写手", duty: "逐章流式撰写小说正文（调用最频繁）" },
  auditor: { name: "防吃书审稿员", duty: "7 维证据化查漏（OOC / 时间线 / 道具 / 伏笔）" },
  reviser: { name: "定点修订师", duty: "局部修稿或语义去 AI 味润色" },
  settler: { name: "状态结算员", duty: "从正文与采风对话提取结构化增量入库" },
};

const PROVIDER_PRESETS = [
  { label: "DeepSeek", api_format: "openai_chat" as const, base_url: "https://api.deepseek.com/v1", models: "deepseek-chat, deepseek-reasoner" },
  { label: "OpenAI", api_format: "openai_chat" as const, base_url: "https://api.openai.com/v1", models: "gpt-4.1, gpt-4.1-mini" },
  { label: "Anthropic", api_format: "anthropic_messages" as const, base_url: "https://api.anthropic.com", models: "claude-sonnet-4-20250514" },
  { label: "本地 Ollama", api_format: "openai_chat" as const, base_url: "http://127.0.0.1:11434/v1", models: "qwen2.5:14b" },
];

export function SettingsPage({ project }: { project: Project | null }) {
  const { notify, uiTheme, setUiTheme } = useAppStore();
  const [subTab, setSubTab] = useState<SettingsTab>("models");
  const [providers, setProviders] = useState<LLMProvider[]>([]);
  const [routes, setRoutes] = useState<RoleRoute[]>([]);
  const [prompts, setPrompts] = useState<PromptTemplateInfo[]>([]);
  const [usage, setUsage] = useState<UsageStats | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [showPerRole, setShowPerRole] = useState(false);
  const [showAdvancedParams, setShowAdvancedParams] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [newProv, setNewProv] = useState({
    name: "",
    api_format: "openai_chat" as "openai_chat" | "anthropic_messages",
    base_url: "https://api.deepseek.com/v1",
    api_key: "",
    models: "deepseek-chat, deepseek-reasoner",
    is_default: true,
  });

  const [activeRole, setActiveRole] = useState("writer");
  const [promptDraft, setPromptDraft] = useState("");
  const [styleCloneOpen, setStyleCloneOpen] = useState(false);

  const loadAll = async () => {
    try {
      const [ps, rs, prs, us] = await Promise.all([
        api.listProviders(),
        api.listRoutes(),
        api.listPrompts(),
        api.getUsage(project?.id ?? ""),
      ]);
      setProviders(ps);
      setRoutes(rs);
      setPrompts(prs);
      setUsage(us);
      if (ps.length === 0) setShowAddForm(true);
      const cur = prs.find((x) => x.role === activeRole) ?? prs[0];
      if (cur) {
        setActiveRole(cur.role);
        setPromptDraft(cur.active_prompt);
      }
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  useEffect(() => {
    void loadAll();
  }, [project?.id]);

  const addProvider = async () => {
    if (!newProv.name.trim() || !newProv.base_url.trim()) {
      notify("请填写服务商名称和接口地址", "error");
      return;
    }
    try {
      const created = await api.createProvider({
        name: newProv.name.trim(),
        api_format: newProv.api_format,
        base_url: newProv.base_url.trim(),
        api_key: newProv.api_key.trim(),
        models: newProv.models
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        is_default: newProv.is_default,
      });
      setNewProv({ ...newProv, name: "", api_key: "" });
      setShowAddForm(false);
      notify("服务商已添加", "success");
      if (routes.every((r) => !r.provider_id) && created.models.length > 0) {
        const nextRoutes = routes.map((r) => ({ ...r, provider_id: created.id, model: created.models[0] }));
        await api.saveRoutes(nextRoutes);
      }
      await loadAll();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const syncModels = async (id: string) => {
    setBusyId("sync-" + id);
    try {
      const updated = await api.syncProviderModels(id);
      notify(`已同步 ${updated.models.length} 个可用模型`, "success");
      await loadAll();
    } catch (e) {
      notify(`拉取失败：${(e as Error).message}`, "error");
    } finally {
      setBusyId(null);
    }
  };

  const testProvider = async (id: string) => {
    setBusyId("test-" + id);
    try {
      const res = await api.testProvider(id);
      notify(`连接正常：模型回复「${res.reply || "OK"}」`, "success");
    } catch (e) {
      notify(`连接失败：${(e as Error).message}`, "error");
    } finally {
      setBusyId(null);
    }
  };

  const encodeChoice = (providerID: string, modelName: string) => `${providerID}::${modelName}`;

  const decodeChoice = (val: string): { provider_id: string; model: string } => {
    const idx = val.indexOf("::");
    if (idx < 0) return { provider_id: "", model: val };
    return { provider_id: val.slice(0, idx), model: val.slice(idx + 2) };
  };

  const handleGlobalModelChange = async (val: string) => {
    if (!val) return;
    const { provider_id, model } = decodeChoice(val);
    const next = routes.map((r) => ({ ...r, provider_id, model }));
    setRoutes(next);
    try {
      const saved = await api.saveRoutes(next);
      setRoutes(saved);
      const pName = providers.find((p) => p.id === provider_id)?.name ?? "";
      notify(`已切换全局使用模型：${pName} / ${model}`, "success");
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const saveRoutes = async () => {
    try {
      const saved = await api.saveRoutes(routes);
      setRoutes(saved);
      notify("模型配置已保存", "success");
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const writerRoute = routes.find((r) => r.role === "writer") ?? routes[0];
  const allSame =
    routes.length > 0 &&
    routes.every((r) => r.provider_id === writerRoute?.provider_id && r.model === writerRoute?.model);
  const activeChoice = writerRoute?.provider_id && writerRoute?.model
    ? encodeChoice(writerRoute.provider_id, writerRoute.model)
    : "";

  const currentPromptInfo = prompts.find((p) => p.role === activeRole);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--lb-border)] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--lb-ink)]">系统设置</h1>
          <p className="mt-1 text-sm text-[var(--lb-ink-muted)]">
            管理模型服务商与路由、敏感词/去 AI 味词库、提示词模板与整书排版导出。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] px-2 py-1.5">
            {THEME_OPTIONS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setUiTheme(t.key)}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition ${
                  uiTheme === t.key ? "lb-chip-blue" : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
                }`}
              >
                <span
                  style={{ backgroundColor: t.swatch }}
                  className="h-2.5 w-2.5 rounded-full border border-slate-400/50"
                />
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap rounded-xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-1 text-xs font-medium">
          {[
            { key: "models" as SettingsTab, label: "模型与服务商", icon: Cpu },
            { key: "lexicons" as SettingsTab, label: "词库与体检", icon: ShieldAlert },
            { key: "prompts" as SettingsTab, label: "提示词工坊", icon: FileText },
            { key: "usage" as SettingsTab, label: "账单与导出", icon: Receipt },
          ].map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition-colors ${
                subTab === key
                  ? "bg-[var(--lb-ai)] text-white"
                  : "text-[var(--lb-ink-muted)] hover:text-[var(--lb-ink)]"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          ))}
          </div>
        </div>
      </div>

      {subTab === "lexicons" && <LexiconCenterPanel />}

      {subTab === "models" && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">1. 模型服务商与可用模型池</h2>
                <p className="text-xs text-slate-500">
                  支持多个服务商并存，点击「同步模型」自动拉取该网关下所有可用模型。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddForm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" /> {showAddForm ? "收起" : "添加服务商"}
              </button>
            </div>

            {showAddForm && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="mb-3 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-medium text-slate-600">常见预设：</span>
                  {PROVIDER_PRESETS.map((pre) => (
                    <button
                      key={pre.label}
                      type="button"
                      onClick={() =>
                        setNewProv({
                          ...newProv,
                          name: pre.label,
                          api_format: pre.api_format,
                          base_url: pre.base_url,
                          models: pre.models,
                        })
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:border-indigo-400"
                    >
                      {pre.label}
                    </button>
                  ))}
                </div>

                <div className="grid gap-3 sm:grid-cols-6">
                  <input
                    placeholder="名称 (如 DeepSeek)"
                    value={newProv.name}
                    onChange={(e) => setNewProv({ ...newProv, name: e.target.value })}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                  <select
                    value={newProv.api_format}
                    onChange={(e) =>
                      setNewProv({ ...newProv, api_format: e.target.value as "openai_chat" | "anthropic_messages" })
                    }
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="openai_chat">OpenAI 兼容</option>
                    <option value="anthropic_messages">Anthropic</option>
                  </select>
                  <input
                    placeholder="Base URL"
                    value={newProv.base_url}
                    onChange={(e) => setNewProv({ ...newProv, base_url: e.target.value })}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm sm:col-span-2"
                  />
                  <input
                    type="password"
                    placeholder="API Key"
                    value={newProv.api_key}
                    onChange={(e) => setNewProv({ ...newProv, api_key: e.target.value })}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => void addProvider()}
                    className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
                  >
                    保存接入
                  </button>
                </div>
                <input
                  placeholder="可用模型（逗号分隔，保存后也可点「同步模型」自动拉取）"
                  value={newProv.models}
                  onChange={(e) => setNewProv({ ...newProv, models: e.target.value })}
                  className="mt-2.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                />
              </div>
            )}

            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {providers.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">{p.name}</span>
                        {p.is_default && (
                          <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-medium text-white">
                            默认
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500">
                        {p.api_format === "anthropic_messages" ? "Anthropic" : "OpenAI 兼容"}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs text-slate-500">{p.base_url}</p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {p.models.length === 0 ? (
                        <span className="text-xs text-slate-400">暂无模型，点击下方「同步模型」拉取</span>
                      ) : (
                        p.models.map((m) => (
                          <span
                            key={m}
                            className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700"
                          >
                            {m}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5 text-xs">
                    <span className="text-slate-500">Key: {p.api_key || "未填"}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyId === "sync-" + p.id}
                        onClick={() => void syncModels(p.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${busyId === "sync-" + p.id ? "animate-spin" : ""}`} />
                        同步模型
                      </button>
                      <button
                        type="button"
                        disabled={busyId === "test-" + p.id}
                        onClick={() => void testProvider(p.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        <Zap className="h-3 w-3 text-indigo-600" />
                        测试
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!confirm(`确认删除服务商「${p.name}」？`)) return;
                          await api.deleteProvider(p.id);
                          await loadAll();
                        }}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">2. 当前使用模型</h2>
                <p className="text-xs text-slate-500">
                  选定一个主力模型即可驱动全套创作流程；如需按环节分流省钱，再展开下方高级微调。
                </p>
              </div>

              {allSame && writerRoute?.model && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  当前全局生效：{providers.find((p) => p.id === writerRoute.provider_id)?.name} / {writerRoute.model}
                </span>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <label className="text-sm font-medium text-slate-800">全局主力模型：</label>
              <select
                value={allSame ? activeChoice : ""}
                onChange={(e) => void handleGlobalModelChange(e.target.value)}
                className="min-w-[280px] flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                <option value="">
                  {allSame ? "请选择服务商与模型..." : "当前为按环节混合模式（选择一项将统一覆盖）"}
                </option>
                {providers.map((p) => (
                  <optgroup key={p.id} label={`${p.name} (${p.models.length} 个模型)`}>
                    {p.models.map((m) => (
                      <option key={`${p.id}::${m}`} value={encodeChoice(p.id, m)}>
                        {p.name} / {m}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div className="mt-4 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setShowPerRole((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
              >
                <Sliders className="h-3.5 w-3.5 text-indigo-600" />
                <span>按环节分别指定模型（高级省钱模式）</span>
                {showPerRole ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>

              {showPerRole && (
                <div className="mt-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={showAdvancedParams}
                        onChange={(e) => setShowAdvancedParams(e.target.checked)}
                        className="accent-indigo-600"
                      />
                      显示温度 / 最大长度
                    </label>
                    <button
                      type="button"
                      onClick={() => void saveRoutes()}
                      className="rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
                    >
                      保存分流配置
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {routes.map((r, idx) => {
                      const meta = ROLE_META[r.role] ?? { name: r.role, duty: "" };
                      const val = r.provider_id && r.model ? encodeChoice(r.provider_id, r.model) : "";
                      return (
                        <div key={r.role} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs">
                          <div className="min-w-[200px] flex-1">
                            <span className="font-semibold text-slate-900">{meta.name}</span>
                            <span className="ml-2 text-slate-500">{meta.duty}</span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={val}
                              onChange={(e) => {
                                const parsed = decodeChoice(e.target.value);
                                const copy = [...routes];
                                copy[idx] = { ...r, ...parsed };
                                setRoutes(copy);
                              }}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                            >
                              <option value="">跟随默认</option>
                              {providers.map((p) => (
                                <optgroup key={p.id} label={p.name}>
                                  {p.models.map((m) => (
                                    <option key={`${p.id}::${m}`} value={encodeChoice(p.id, m)}>
                                      {p.name} / {m}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>

                            {showAdvancedParams && (
                              <>
                                <input
                                  type="number"
                                  step="0.1"
                                  title="创意温度"
                                  value={r.temperature}
                                  onChange={(e) => {
                                    const copy = [...routes];
                                    copy[idx] = { ...r, temperature: Number(e.target.value) };
                                    setRoutes(copy);
                                  }}
                                  className="w-16 rounded border border-slate-200 px-2 py-1"
                                />
                                <input
                                  type="number"
                                  title="MaxTokens"
                                  value={r.max_tokens}
                                  onChange={(e) => {
                                    const copy = [...routes];
                                    copy[idx] = { ...r, max_tokens: Number(e.target.value) };
                                    setRoutes(copy);
                                  }}
                                  className="w-20 rounded border border-slate-200 px-2 py-1"
                                />
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {subTab === "prompts" && (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs lg:col-span-4">
            <div className="flex items-center justify-between px-2 py-1">
              <p className="text-xs font-semibold text-slate-500">选择环节提示词</p>
              {project && (
                <button
                  type="button"
                  onClick={() => setStyleCloneOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100"
                >
                  <Wand2 className="h-3 w-3" /> 样章文风克隆
                </button>
              )}
            </div>
            {prompts.map((p) => {
              const meta = ROLE_META[p.role];
              const active = activeRole === p.role;
              return (
                <button
                  key={p.role}
                  type="button"
                  onClick={() => {
                    setActiveRole(p.role);
                    setPromptDraft(p.active_prompt);
                  }}
                  className={`w-full rounded-xl p-3 text-left transition-colors ${
                    active ? "bg-indigo-600 text-white" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">{meta?.name ?? p.title}</span>
                    {p.is_customized && (
                      <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px]">已定制</span>
                    )}
                  </div>
                  <p className={`mt-1 text-xs ${active ? "text-indigo-100" : "text-slate-500"}`}>
                    {p.description}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
            {currentPromptInfo && (
              <div className="space-y-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                  <p className="font-semibold text-slate-900">{currentPromptInfo.title}</p>
                  <p className="mt-1 text-slate-600">融合来源：{currentPromptInfo.sources}</p>
                </div>
                <textarea
                  rows={18}
                  value={promptDraft}
                  onChange={(e) => setPromptDraft(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-4 font-mono text-xs leading-relaxed text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const list = await api.resetPrompt(currentPromptInfo.role);
                      setPrompts(list);
                      const fresh = list.find((x) => x.role === currentPromptInfo.role);
                      if (fresh) setPromptDraft(fresh.active_prompt);
                      notify("已恢复内置优化版", "success");
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> 恢复默认
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const list = await api.setPrompt(currentPromptInfo.role, promptDraft);
                      setPrompts(list);
                      notify("提示词覆盖已保存", "success");
                    }}
                    className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                  >
                    保存定制提示词
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === "usage" && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-base font-semibold text-slate-900">Token 用量与成本账单</h2>
            <p className="sf-tabular mt-1 text-xs text-slate-500">
              累计调用 {usage?.total_calls ?? 0} 次 · 输入 {usage?.total_prompt_tokens ?? 0} · 输出{" "}
              {usage?.total_completion_tokens ?? 0} · 预估费用 ${(usage?.total_estimated_cost ?? 0).toFixed(4)}
            </p>
            <div className="mt-4 space-y-2 text-xs">
              {usage?.by_role.length === 0 ? (
                <p className="text-slate-400">暂无调用记录。</p>
              ) : (
                usage?.by_role.map((r) => (
                  <div
                    key={r.role}
                    className="sf-tabular flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5"
                  >
                    <span className="font-medium text-slate-900">
                      {ROLE_META[r.role]?.name ?? r.role}（{r.calls} 次）
                    </span>
                    <span className="text-slate-600">
                      {r.prompt_tokens + r.completion_tokens} tokens · ${r.estimated_cost.toFixed(4)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-base font-semibold text-slate-900">整书正文与设定库导出</h2>
            <p className="mt-1 text-xs text-slate-500">
              导出纯正文或包含全套设定、关系边的完整备份。
            </p>
            {project ? (
              <div className="mt-4 flex flex-wrap gap-2.5">
                {[
                  { fmt: "epub", label: "导出 EPUB 电子书", primary: true },
                  { fmt: "docx", label: "导出 Word (.docx)", primary: true },
                  { fmt: "md", label: "导出 Markdown 全文", primary: false },
                  { fmt: "txt", label: "导出纯文本 TXT", primary: false },
                  { fmt: "json", label: "导出全套设定 JSON", primary: false },
                ].map(({ fmt, label, primary }) => (
                  <a
                    key={fmt}
                    href={`/api/projects/${project.id}/export?format=${fmt}`}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold transition ${
                      primary
                        ? "lb-chip-blue hover:opacity-90"
                        : "border border-[var(--lb-border)] bg-[var(--lb-elevated)] text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]"
                    }`}
                  >
                    <Download className="h-3.5 w-3.5" /> {label}
                  </a>
                ))}
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100">
                  <Upload className="h-3.5 w-3.5" /> 导入 JSON 备份恢复新书
                  <input
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = async () => {
                        try {
                          const parsed = JSON.parse(String(reader.result || "{}"));
                          const restored = await api.importProjectJSON(parsed);
                          notify(`已恢复作品《${restored.title}》，可在作品书架切换查看`, "success");
                        } catch (err) {
                          notify((err as Error).message || "JSON 备份格式无效", "error");
                        }
                      };
                      reader.readAsText(file, "utf-8");
                    }}
                  />
                </label>
              </div>
            ) : (
              <p className="mt-4 text-xs text-slate-400">请先选定作品。</p>
            )}
          </div>
        </div>
      )}
      {project && (
        <StyleCloneModal
          open={styleCloneOpen}
          onClose={() => setStyleCloneOpen(false)}
          project={project}
        />
      )}
    </div>
  );
}
