"use client";

import { createContext, useContext, useEffect, useId, useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { CopilotChat, CopilotChatView, useAgent, useInterrupt } from "@copilotkit/react-core/v2";
import { Markdown } from "@copilotkit/react-ui";
import { buildFaultAgentTurns } from "@/lib/fault-agent-turns";
import type { ActivityMessage, Interrupt } from "@ag-ui/client";
import { Activity, Bot, Check, CircleAlert, Clock3, FileText, History, LoaderCircle, ShieldCheck, Wrench, X } from "lucide-react";
import type {
  ApprovalInput,
  ApprovalRequest,
} from "@/lib/approval";
import { parseApprovalRequest, validateApprovalDecision } from "@/lib/approval";
import { isStepOutput, parseAgentRunActivity, reduceActivityDelta, reduceActivitySnapshot, type AgentRunEvent, type AgentRunActivity, type ActivitySyncFailure, type ActivitySyncState } from "@/lib/activity";
import { useRef } from "react";
import { appendMessageText, storeToolResult } from "@/lib/activity-details";

type ArtifactPart = { data?: unknown; text?: string; raw?: string; url?: string; filename?: string; mediaType?: string };
type ArtifactUpdate = { taskId: string; artifact: { artifactId?: string; name?: string; description?: string; parts: ArtifactPart[] } };

/** 在浏览器控制台记录活动同步失败原因及关联标识。
 * @param event 失败阶段对应的事件类型。
 * @param messageId 活动消息标识。
 * @param failure reducer 返回的失败原因。
 * @returns 无返回值。
 */
function logActivitySyncFailure(event: string, messageId: string, failure: ActivitySyncFailure) {
  console.warn(JSON.stringify({
    timestamp: new Date().toISOString(),
    level: "WARN",
    log_type: "business",
    event: `activity.sync.${event}.failed`,
    messageId,
    reason: failure.reason,
    detail: failure.detail,
    message: `活动同步失败：${failure.reason}${failure.detail ? `，${failure.detail}` : ""}`,
  }));
}

/**
 * 校验 A2A 产物更新事件载荷。
 * @param value CUSTOM 事件中的业务数据。
 * @returns 数据符合产物更新结构时返回载荷，否则返回 null。
 */
function parseArtifactUpdate(value: unknown): ArtifactUpdate | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (typeof data.taskId !== "string" || !data.taskId || !data.artifact || typeof data.artifact !== "object" || Array.isArray(data.artifact)) return null;
  const artifact = data.artifact as Record<string, unknown>;
  if (!Array.isArray(artifact.parts)) return null;
  const parts = artifact.parts.filter((part): part is ArtifactPart => Boolean(part) && typeof part === "object" && !Array.isArray(part));
  return { taskId: data.taskId, artifact: { artifactId: typeof artifact.artifactId === "string" ? artifact.artifactId : undefined, name: typeof artifact.name === "string" ? artifact.name : undefined, description: typeof artifact.description === "string" ? artifact.description : undefined, parts } };
}

/**
 * 按 MIME 类型解析产物分片的展示内容。
 * @param part A2A 产物内容分片。
 * @returns 可用于抽屉展示的文本内容。
 */
function artifactPartContent(part: ArtifactPart): string {
  if (part.text !== undefined) return part.text;
  if (part.data !== undefined) return displayValue(part.data);
  if (part.raw !== undefined) return part.mediaType === "application/octet-stream" ? `Base64 数据（${part.raw.length} 个字符）` : part.raw;
  if (part.url) return part.url;
  return "暂无可展示的内容";
}

/**
 * 将二进制产物转换为浏览器下载链接。
 * @param part 包含 base64 原始数据或远程地址的产物分片。
 * @returns 可下载的 data URL 或远程 URL；无二进制数据时返回空字符串。
 */
function artifactDownloadUrl(part: ArtifactPart): string {
  if (part.url) return part.url;
  if (!part.raw) return "";
  return `data:${part.mediaType || "application/octet-stream"};base64,${part.raw}`;
}

/**
 * 生成产物查看入口及内容抽屉。
 * @param artifacts A2A 产物更新事件列表。
 * @returns 产物链接和对应的右侧抽屉。
 */
function ArtifactLinks({ artifacts }: { artifacts: ArtifactUpdate[] }) {
  const [selected, setSelected] = useState<ArtifactUpdate["artifact"] | null>(null);
  const titleId = useId();
  if (!artifacts.length) return null;
  const latest = new Map<string, ArtifactUpdate["artifact"]>();
  for (const item of artifacts) latest.set(item.artifact.artifactId ?? `${item.taskId}:${item.artifact.name ?? "artifact"}`, item.artifact);
  return <>
    <div className="fault-agent-artifact-links" aria-label="任务产物">{[...latest.values()].map((artifact, index) => {
      const binaryParts = artifact.parts.filter((part) => part.mediaType === "application/zip" || part.mediaType === "application/octet-stream");
      const previewParts = artifact.parts.some((part) => !binaryParts.includes(part));
      return <div className="fault-agent-artifact-item" key={`${artifact.artifactId ?? artifact.name}:${index}`}>
        {previewParts && <button className="fault-agent-artifact-link" type="button" onClick={() => setSelected(artifact)}><FileText size={15} aria-hidden="true" /><span>{artifact.name || artifact.description || "查看任务产物"}</span><span aria-hidden="true">↗</span></button>}
        {binaryParts.map((part, partIndex) => <a className="fault-agent-artifact-link" key={`${part.filename ?? part.mediaType}:${partIndex}`} href={artifactDownloadUrl(part)} download={part.filename || artifact.name || "artifact"} target={part.url ? "_blank" : undefined} rel={part.url ? "noreferrer" : undefined}><FileText size={15} aria-hidden="true" /><span>下载 {part.filename || artifact.name || "二进制文件"}</span><span aria-hidden="true">↓</span></a>)}
      </div>;
    })}</div>
    {selected && <div className="artifact-drawer-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }} onKeyDown={(event) => { if (event.key === "Escape") setSelected(null); }}><aside className="artifact-drawer" role="dialog" aria-modal="true" aria-labelledby={titleId}><header><div><span className="activity-kicker">任务产物</span><h3 id={titleId}>{selected.name || "产物详情"}</h3></div><button type="button" aria-label="关闭产物详情" onClick={() => setSelected(null)}>×</button></header>{selected.description && <p className="artifact-drawer-description">{selected.description}</p>}<div className="artifact-drawer-content">{selected.parts.map((part, index) => {
      const mediaType = part.mediaType || (part.data !== undefined ? "application/json" : part.url ? "text/uri-list" : "text/plain");
      const content = artifactPartContent(part);
      if (mediaType === "application/zip" || mediaType === "application/octet-stream") return null;
      return <section className="artifact-part" key={`${part.filename ?? mediaType}:${index}`}><div className="artifact-part-heading"><b>{part.filename || mediaType}</b><span>{mediaType}</span></div>{part.url ? <a className="artifact-file-link" href={part.url} target="_blank" rel="noreferrer">打开文件链接</a> : mediaType === "text/markdown" ? <Markdown content={content} /> : mediaType === "application/json" ? <pre className="artifact-json">{content}</pre> : <pre className={mediaType === "text/x-diff" ? "artifact-diff" : "artifact-text"}>{content}</pre>}</section>;
    })}</div></aside></div>}
  </>;
}

/**
 * 管理AgentActivity相关状态和副作用。
 * @param agent agent 参数。
 * @param isReady isReady 参数。
 * @returns 执行结果。
 */
function useAgentActivity(agent: ReturnType<typeof useAgent>["agent"], isReady: boolean) {
  const [runUsers, setRunUsers] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, string>>({});
  const [runErrors, setRunErrors] = useState<Record<string, string>>({});
  const [failedRuns, setFailedRuns] = useState<Record<string, boolean>>({});
  const [activities, setActivities] = useState<Record<string, { activity: AgentRunActivity; sync: ActivitySyncState }>>({});
  const [toolResults, setToolResults] = useState<Record<string, unknown>>({});
  const [messageText, setMessageText] = useState<Record<string, string>>({});
  const [artifactUpdates, setArtifactUpdates] = useState<ArtifactUpdate[]>([]);
  const messageTextCache = useRef<Record<string, string>>({});
  const activeRunId = useRef<string | null>(null);

  useEffect(() => {
    if (!isReady) return;
    const snapshots = new Map<string, { activity: ActivityMessage | null; sync: ActivitySyncState }>();
    setActivities({});
    setRunUsers({});
    setResults({});
    setRunErrors({});
    setFailedRuns({});
    setToolResults({});
    setMessageText({});
    setArtifactUpdates([]);
    messageTextCache.current = {};
    activeRunId.current = null;
        /**
 * 执行 save 相关处理。
 * @param message message 参数。
 * @param sync sync 参数。
 * @returns 执行结果。
 */
        const save = (message: ActivityMessage | null, sync: ActivitySyncState) => {
      const parsed = parseAgentRunActivity(message?.content);
      if (parsed) setActivities((current) => ({ ...current, [parsed.run.runId]: { activity: parsed, sync } }));
    };
        /**
 * 执行 hydrate 相关处理。
 * @param messages messages 参数。
 * @returns 执行结果。
 */
        const hydrate = (messages: readonly (typeof agent.messages)[number][]) => {
      let userId: string | undefined;
      for (const message of messages) {
        if (message.role === "user") userId = message.id;
        if (message.role !== "activity") continue;
        const parsed = parseAgentRunActivity(message.content);
        if (!parsed) continue;
        snapshots.set(message.id, { activity: message, sync: "ready" });
        if (userId) {
          const owner = userId;
          setRunUsers((current) => ({ ...current, [parsed.run.runId]: owner }));
        }
        save(message, "ready");
      }
    };
    hydrate(agent.messages);
    const subscription = agent.subscribe({
      onRunStartedEvent: ({ event, messages }) => {
        // RUN_STARTED.input.messages 也可能携带已有活动基线，先同步到本地补丁缓存。
        hydrate(messages);
        activeRunId.current = event.runId;
        const user = [...messages].reverse().find((message) => message.role === "user");
        if (user) setRunUsers((current) => ({ ...current, [event.runId]: user.id }));
      },
      onRunFinishedEvent: ({ event }) => {
        if (typeof event.result === "string" && event.result.trim()) {
          const text = event.result;
          setResults((current) => ({ ...current, [event.runId]: text }));
        }
      },
      onRunErrorEvent: ({ event }) => {
        const runId = activeRunId.current;
        if (runId) {
          setFailedRuns((current) => ({ ...current, [runId]: true }));
          setRunErrors((current) => ({ ...current, [runId]: event.message }));
        }
      },
      onMessagesSnapshotEvent: ({ event }) => hydrate(event.messages),
      onTextMessageContentEvent: ({ event, textMessageBuffer }) => {
        const messages = appendMessageText(messageTextCache.current, event.messageId, event.delta);
        const currentBuffer = textMessageBuffer || messages[event.messageId];
        messageTextCache.current = { ...messages, [event.messageId]: currentBuffer };
        setMessageText((current) => ({ ...current, [event.messageId]: currentBuffer }));
      },
      onToolCallResultEvent: ({ event }) => {
        setToolResults((current) => storeToolResult(current, event.toolCallId, event.content));
      },
      onCustomEvent: ({ event }) => {
        if (event.name !== "a2a_artifact_update") return;
        const update = parseArtifactUpdate(event.value);
        if (update) setArtifactUpdates((current) => [...current, update]);
      },
      onActivitySnapshotEvent: ({ event }) => {
        if (event.activityType !== "agent_run") return;
        const previous = snapshots.get(event.messageId);
        const result = reduceActivitySnapshot(previous?.activity ?? null, event, previous?.sync ?? "ready");
        if (result.failure) logActivitySyncFailure("snapshot", event.messageId, result.failure);
        snapshots.set(event.messageId, result);
        save(result.activity, result.sync);
      },
      onActivityDeltaEvent: ({ event, activityMessage }) => {
        if (event.activityType !== "agent_run") return;
        // AG-UI 在触发回调前已确认活动消息存在，可用它补齐 RUN_STARTED 中未同步的基线。
        const previous = snapshots.get(event.messageId);
        const baseline = previous?.activity ?? activityMessage ?? null;
        const result = reduceActivityDelta(baseline, event, previous?.sync ?? "ready");
        if (result.failure && result.failure.reason !== "already_out_of_sync")
          logActivitySyncFailure("delta", event.messageId, result.failure);
        snapshots.set(event.messageId, result);
        save(result.activity, result.sync);
      },
    });
    return () => subscription.unsubscribe();
  }, [agent, isReady, agent.threadId]);

  return { activities, runUsers, results, runErrors, failedRuns, toolResults, messageText, artifactUpdates };
}

const statusLabels: Record<string, string> = {
  queued: "排队中",
  running: "进行中",
  awaiting_approval: "等待审批",
  awaiting_input: "等待补充信息",
  awaiting_auth: "等待授权",
  completed: "已完成",
  failed: "执行失败",
  cancelled: "已取消",
  rejected: "已拒绝",
};

const eventTypeLabels: Record<string, string> = {
  mode_selection: "模式选择",
  model_inference: "模型分析",
  reasoning: "推理",
  model_summary: "模型总结",
  tool_execution: "工具执行",
  a2a_tool_execution: "远端工具调用",
  a2a_task: "远端任务",
  system_step: "系统步骤",
  approval: "人工审批",
};

/**
 * 执行 StatusIcon 相关处理。
 * @param { status, type } { status, type } 参数。
 * @returns 执行结果。
 */
function StatusIcon({ status, type }: { status: string; type: string }) {
  if (status === "running") return <LoaderCircle className="activity-status-icon is-spinning" size={16} />;
  if (status === "awaiting_approval") return <ShieldCheck className="activity-status-icon" size={16} />;
  if (status === "failed") return <CircleAlert className="activity-status-icon" size={16} />;
  if (status === "cancelled") return <X className="activity-status-icon" size={16} />;
  if (status === "completed") return <Check className="activity-status-icon" size={16} />;
  if (type === "tool_execution" || type === "a2a_tool_execution") return <Wrench className="activity-status-icon" size={16} />;
  if (type === "approval") return <ShieldCheck className="activity-status-icon" size={16} />;
  if (type === "model_inference" || type === "reasoning" || type === "model_summary") return <Bot className="activity-status-icon" size={16} />;
  return <Activity className="activity-status-icon" size={16} />;
}

/**
 * 执行 displayValue 相关处理。
 * @param value value 参数。
 * @returns 执行结果。
 */
function displayValue(value: unknown): string {
  if (typeof value === "string") return value;
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

/**
 * 执行 EventDetails 相关处理。
 * @param { item, content, onOpen } { item, content, onOpen } 参数。
 * @returns 执行结果。
 */
function EventDetails({ item, content, onOpen }: { item: AgentRunEvent; content?: unknown; onOpen: (title: string, content: unknown) => void }) {
  if ((item.type === "reasoning" || item.type === "model_summary") && isStepOutput(item.output) && item.output.messages.length) {
    const messages = item.output.messages.map(({ type, text }) => `${type === "reasoning" ? "推理摘要" : "助手回复"}\n${text}`);
    return <button type="button" className="activity-event-details-button" onClick={() => onOpen(item.title, messages.join("\n\n"))}>查看详细内容</button>;
  }
  if (item.type === "a2a_task" && item.output) {
    const progress = item.output as { taskId?: string; status?: { state?: unknown; message?: unknown }; update?: unknown };
    const state = progress.status?.state;
    const stateLabel = typeof state === "number"
      ? ["未指定", "已提交", "执行中", "已完成", "执行失败", "已取消", "等待输入", "已拒绝", "等待授权"][state] ?? String(state)
      : typeof state === "string" ? state.replace("TASK_STATE_", "").toLowerCase().replaceAll("_", " ") : "状态未知";
    const update = progress.update as Record<string, unknown> | undefined;
    const message = update?.message ?? progress.status?.message;
    const artifact = update?.artifact;
    return <div className="activity-a2a-summary">
      <p>远端任务：{stateLabel}{progress.taskId ? <> · <code>{progress.taskId}</code></> : null}</p>
      {message !== undefined && <button type="button" className="activity-event-details-button" onClick={() => onOpen("远端任务消息", message)}>查看任务消息</button>}
      {artifact !== undefined && <button type="button" className="activity-event-details-button" onClick={() => onOpen("任务产物", artifact)}>查看任务产物</button>}
      {!message && !artifact && <button type="button" className="activity-event-details-button" onClick={() => onOpen("远端任务详情", item.output)}>查看任务详情</button>}
    </div>;
  }
  const details: Array<[string, unknown]> = [];
  const output = item.output as Record<string, unknown> | null | undefined;
  if (item.input && Object.keys(item.input).length) details.push(["输入摘要", item.input]);
  if (output?.text) details.push(["回复", output.text]);
  if (output?.structuredContent) details.push(["结构化结果", output.structuredContent]);
  if (Array.isArray(output?.content) && output.content.length) details.push(["结果内容", output.content]);
  if (Array.isArray(output?.resources) && output.resources.length) details.push(["资源", output.resources]);
  if (item.type === "reasoning" && Array.isArray(output?.summary) && output.summary.length) details.push(["推理摘要", output.summary]);
  if (item.error) details.push(["错误摘要", item.error]);
  if (content !== undefined) {
    const title = item.type === "tool_execution"
      ? "工具调用结果"
      : item.type === "a2a_tool_execution"
        ? "远端工具调用结果"
        : "模型回复";
    details.splice(0, details.length, [title, content]);
  }
  if (!details.length) return null;
  return <button type="button" className="activity-event-details-button" onClick={() => onOpen(details[0][0], details[0][1])}>查看详细内容</button>;
}

/**
 * 执行 ActivityTimeline 相关处理。
 * @param { activity, sync, expanded, onExpandedChange, toolResults, messageText, recentEvents } { activity, sync, expanded, onExpandedChange, toolResults, messageText, recentEvents } 参数。
 * @returns 执行结果。
 */
function ActivityTimeline({ activity, sync, expanded, onExpandedChange, toolResults, messageText, recentEvents, onOpenHistory }: { activity: AgentRunActivity | null; sync: ActivitySyncState; expanded: boolean; onExpandedChange: (expanded: boolean) => void; toolResults: Record<string, unknown>; messageText: Record<string, string>; recentEvents?: ReadonlySet<AgentRunEvent>; onOpenHistory?: (trigger: HTMLButtonElement) => void }) {
  const openApproval = useContext(ApprovalContext);
  const detailTitleId = useId();
  const [detail, setDetail] = useState<{ title: string; content: unknown } | null>(null);
  if (!activity) {
    return <div className="activity-empty-state compact"><span><Clock3 size={17} /></span><p>执行时间线暂不可用。</p></div>;
  }
  const sortedEvents = [...activity.events].sort((a, b) => a.sequence - b.sequence);
  const visibleEvents = recentEvents ? sortedEvents.filter((event) => recentEvents.has(event)) : sortedEvents;
  const runStatus = statusLabels[activity.run.status] ?? activity.run.status;
  return (
    <section className="activity-timeline" aria-live="polite">
      <details className="activity-timeline-fold" open={expanded} onToggle={(event) => { if (event.currentTarget.open !== expanded) onExpandedChange(event.currentTarget.open); }}>
      <summary className="activity-timeline-heading">
        <div><time className="activity-kicker" dateTime={activity.run.startedAt}>{recentEvents ? formatActivityTime(activity.run.startedAt) : new Date(activity.run.startedAt).toLocaleString("zh-CN", { hour12: false })}</time><h3><span>执行时间线</span> <span className="activity-event-count">{visibleEvents.length}{recentEvents !== undefined && visibleEvents.length < sortedEvents.length ? ` / ${sortedEvents.length}` : ""} 步</span></h3></div>
        <span className="activity-timeline-heading-actions">
          {onOpenHistory && <button className="fault-agent-history-button" type="button" aria-label="查看此回复的历史时间线" title="历史记录" onClick={(event) => onOpenHistory(event.currentTarget)}><History size={15} aria-hidden="true" /></button>}
          <span className={`activity-run-status status-${activity.run.status}`}><i />{runStatus}</span>
        </span>
      </summary>
      {sync === "needs_snapshot" && <div className="activity-sync-notice"><FileText size={14} />活动增量暂不可用，等待完整快照同步。</div>}
      <div className="activity-run-meta"><span><b>Run</b><code>{activity.run.runId}</code></span><span><b>开始于</b>{formatActivityTime(activity.run.startedAt)}</span></div>
      {activity.run.error && <p className="activity-run-error">{activity.run.error}</p>}
      {sortedEvents.length === 0 ? <div className="activity-empty-state compact"><span><Activity size={17} /></span><p>任务已启动，正在等待第一个执行步骤…</p></div> : (
        <ol className="activity-event-list">
          {visibleEvents.map((item, index) => (
            <li key={item.id} className={`activity-event status-${item.status}`}>
              <div className="activity-event-rail"><span className="activity-event-marker"><StatusIcon status={item.status} type={item.type} /></span>{index < visibleEvents.length - 1 && <i />}</div>
              <article className={`activity-event-card${item.status === "awaiting_approval" && item.type === "tool_execution" ? " is-approval-action" : ""}`} onClick={item.status === "awaiting_approval" && item.type === "tool_execution" ? () => openApproval(item) : undefined} onKeyDown={item.status === "awaiting_approval" && item.type === "tool_execution" ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openApproval(item); } } : undefined} role={item.status === "awaiting_approval" && item.type === "tool_execution" ? "button" : undefined} tabIndex={item.status === "awaiting_approval" && item.type === "tool_execution" ? 0 : undefined}>
                <div className="activity-event-topline"><span className="activity-event-type">{eventTypeLabels[item.type] ?? "执行步骤"}</span><time>{formatActivityTime(item.startedAt)}</time></div>
                <div className="activity-event-title-row"><h4>{item.title}</h4><span className={`activity-event-status status-${item.status}`}>{statusLabels[item.status] ?? item.status}</span></div>
                {item.tool && <p className="activity-tool-label"><Wrench size={12} />{item.tool.name}{item.tool.server ? <span>· {item.tool.server}</span> : null}</p>}
                {item.type === "approval" && item.approval && <p className="activity-approval-ref"><ShieldCheck size={12} />{item.approval.requestId ? <>审批单 <code>{item.approval.requestId}</code></> : "需要人工审批"}</p>}
                {item.status === "awaiting_approval" && item.type === "tool_execution" && <p className="activity-approval-ref"><ShieldCheck size={12} />需要审批 · 点击查看并处理</p>}
                <EventDetails item={item} content={item.type === "tool_execution" || item.type === "a2a_tool_execution" ? toolResults[item.correlation?.toolCallId ?? ""] : item.type === "model_inference" ? ((item.output as { text?: string } | null | undefined)?.text ?? messageText[item.correlation?.messageId ?? ""]) : undefined} onOpen={(title, content) => setDetail({ title, content })} />
              </article>
            </li>
          ))}
        </ol>
      )}
      </details>
      {detail && <div className="activity-detail-backdrop" role="presentation" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); setDetail(null); } }} onMouseDown={(event) => { if (event.target === event.currentTarget) setDetail(null); }}><section className="activity-detail-dialog" role="dialog" aria-modal="true" aria-labelledby={detailTitleId}><header><h3 id={detailTitleId}>{detail.title}</h3><button type="button" aria-label="关闭" onClick={() => setDetail(null)}>×</button></header><pre>{displayValue(detail.content)}</pre></section></div>}
    </section>
  );
}

/**
 * 执行 formatActivityTime 相关处理。
 * @param value value 参数。
 * @returns 执行结果。
 */
function formatActivityTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(date);
}

/**
 * 执行 readRequest 相关处理。
 * @param interrupt interrupt 参数。
 * @returns 执行结果。
 */
function readRequest(interrupt: Interrupt): ApprovalRequest | null {
  const metadata = interrupt.metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const metadataRecord = metadata as Record<string, unknown>;
  const langgraph = metadataRecord.langgraph;
  const raw = langgraph && typeof langgraph === "object" && !Array.isArray(langgraph)
    ? (langgraph as Record<string, unknown>).raw
    : undefined;
  return parseApprovalRequest(raw) ?? parseApprovalRequest(metadataRecord.approvalRequest);
}

/**
 * 处理ApprovalField相关逻辑。
 * @param {
  input,
  value,
  onChange,
} {
  input,
  value,
  onChange,
} 参数。
 * @returns 函数执行结果。
 */
function ApprovalField({
  input,
  value,
  onChange,
}: {
  input: ApprovalInput;
  value: boolean | string | string[] | undefined;
  onChange: (value: boolean | string | string[]) => void;
}) {
  if (input.type === "confirm") {
    if (input.mustBeTrue) return null;
    return (
      <fieldset className="approval-field">
        <legend>{input.label}{input.required ? " *" : ""}</legend>
        <label><input type="radio" name={`approval-${input.key}`} checked={value === true} onChange={() => onChange(true)} /> 是</label>
        {!input.mustBeTrue && <label><input type="radio" name={`approval-${input.key}`} checked={value === false} onChange={() => onChange(false)} /> 否</label>}
        {input.description && <small>{input.description}</small>}
      </fieldset>
    );
  }
  if (input.type === "single_select") {
    return (
      <label className="approval-field">
        <span>{input.label}{input.required ? " *" : ""}</span>
        <select value={typeof value === "string" ? value : ""} required={input.required} onChange={(event) => onChange(event.target.value)}>
          <option value="" disabled={input.required}>{input.placeholder ?? "请选择"}</option>
          {input.options?.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
        </select>
        {input.description && <small>{input.description}</small>}
      </label>
    );
  }
  if (input.type === "multi_select") {
    const selected = Array.isArray(value) ? value : [];
    return (
      <div className="approval-field">
        <fieldset>
          <legend>{input.label}{input.required ? " *" : ""}</legend>
          {input.options?.map((option) => (
            <label key={option.value}>
              <input
                type="checkbox"
                checked={selected.includes(option.value)}
                onChange={(event) => onChange(event.target.checked ? [...selected, option.value] : selected.filter((item) => item !== option.value))}
              />
              {option.label}
            </label>
          ))}
        </fieldset>
        {input.description && <small>{input.description}</small>}
      </div>
    );
  }
  return (
    <label className="approval-field">
      <span>{input.label}{input.required ? " *" : ""}</span>
      <textarea
        value={typeof value === "string" ? value : ""}
        placeholder={input.placeholder}
        maxLength={input.maxLength}
        required={input.required}
        onChange={(event) => onChange(event.target.value)}
      />
      {input.description && <small>{input.description}</small>}
      {input.maxLength !== undefined && <small>{typeof value === "string" ? value.length : 0}/{input.maxLength}</small>}
    </label>
  );
}

/**
 * 处理ApprovalCard相关逻辑。
 * @param {
  request,
  interruptId,
  message,
  resolve,
  cancel,
} {
  request,
  interruptId,
  message,
  resolve,
  cancel,
} 参数。
 * @returns 函数执行结果。
 */
function ApprovalCard({
  request,
  interruptId,
  message,
  resolve,
  cancel,
}: {
  request: ApprovalRequest | null;
  interruptId: string;
  message?: string;
  resolve: (value: unknown, id?: string) => unknown;
  cancel: (id?: string) => unknown;
}) {
  const [answers, setAnswers] = useState<Record<string, boolean | string | string[]>>({});
  const [error, setError] = useState("");

  if (!request) {
    return (
      <div className="pod-restart-approval" role="alertdialog" aria-labelledby={`approval-title-${interruptId}`}>
        <div className="approval-body">
          <strong id={`approval-title-${interruptId}`}>无法读取审批请求</strong>
          <p>请求结构缺失或版本不受支持，不能提交审批。</p>
        </div>
        <div className="approval-actions"><button type="button" className="button secondary" onClick={() => void cancel(interruptId)}>关闭</button></div>
      </div>
    );
  }

    /**
 * 执行 decide 相关处理。
 * @param status status 参数。
 * @returns 执行结果。
 */
    const decide = (status: "approved" | "rejected") => {
    const submittedAnswers = status === "approved"
      ? { ...answers, ...Object.fromEntries(request.inputs.filter((input) => input.type === "confirm" && input.mustBeTrue).map((input) => [input.key, true])) }
      : answers;
    const validationError = validateApprovalDecision(request, status, submittedAnswers);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError("");
    void resolve({
      request_id: request.request_id,
      status,
      ...(status === "approved" ? { answers: submittedAnswers } : {}),
    }, interruptId);
  };

  return (
    <div className="pod-restart-approval" role="alertdialog" aria-labelledby={`approval-title-${interruptId}`}>
      <header className="approval-heading">
        <span className="approval-icon"><ShieldCheck size={18} /></span>
        <div><span className="approval-kicker">需要人工审批</span><strong id={`approval-title-${interruptId}`}>{request.title}</strong></div>
        <span className="approval-badge">待审核</span>
      </header>
      <div className="approval-body">
        {message && <p className="approval-message">{message}</p>}
        <dl className="approval-summary">
          <div><dt>执行动作</dt><dd>{request.action}</dd></div>
          <div><dt>判断原因</dt><dd>{request.rationale}</dd></div>
          <div><dt>方案与影响</dt><dd>{request.change_plan}</dd></div>
        </dl>
        {request.evidence.length > 0 && (
          <details className="approval-evidence">
            <summary>查看执行证据（{request.evidence.length} 项）</summary>
            {request.evidence.map((item, index) => (
              <pre key={index}>{JSON.stringify(item, null, 2)}</pre>
            ))}
          </details>
        )}
        <div className="approval-fields">
          {request.inputs.map((input) => (
            <ApprovalField
              key={input.key}
              input={input}
              value={answers[input.key]}
              onChange={(value) => setAnswers((current) => ({ ...current, [input.key]: value }))}
            />
          ))}
        </div>
        {error && <p role="alert" className="approval-error">{error}</p>}
      </div>
      <div className="approval-actions">
        <button type="button" className="button secondary" onClick={() => void cancel(interruptId)}>取消</button>
        <button type="button" className="button secondary" onClick={() => decide("rejected")}>拒绝</button>
        <button type="button" className="button danger" onClick={() => decide("approved")}>批准并继续</button>
      </div>
    </div>
  );
}

const ApprovalContext = createContext<(event: AgentRunEvent) => void>(() => {});

/**
 * 执行 FaultAgentChatView 相关处理。
 * @param props props 参数。
 * @returns 执行结果。
 */
function FaultAgentChatView(props: ComponentProps<typeof CopilotChatView>) { return <CopilotChatView {...props} />; }

/**
 * 执行 ApprovalLayer 相关处理。
 * @param { interrupts, resolve, cancel } { interrupts, resolve, cancel } 参数。
 * @returns 执行结果。
 */
function ApprovalLayer({ interrupts, resolve, cancel }: { interrupts: Interrupt[]; resolve: (value: unknown, id?: string) => unknown; cancel: (id?: string) => unknown }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = interrupts.find((item) => item.id === selectedId);
  useEffect(() => { if (selectedId && !interrupts.some((item) => item.id === selectedId)) setSelectedId(null); }, [interrupts, selectedId]);
  // 按活动上的审批请求 ID 精确查找对应的 LangGraph 中断。
  useEffect(() => { approvalOpener.current = (event) => {
    const requestId = event.type === "approval" ? event.approval?.requestId : event.request_id;
    if (!requestId) return;
    const match = interrupts.find((item) => { const request = readRequest(item); return request?.request_id === requestId; });
    if (match) setSelectedId(match.id);
  }; return () => { approvalOpener.current = null; }; }, [interrupts]);
  return selected ? <div className="approval-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedId(null); }}><section className="approval-modal" role="dialog" aria-modal="true"><ApprovalCard request={readRequest(selected)} interruptId={selected.id} message={selected.message} resolve={(value, id) => { const result = resolve(value, id); setSelectedId(null); return result; }} cancel={(id) => { const result = cancel(id); setSelectedId(null); return result; }} /><button className="approval-modal-close" type="button" aria-label="关闭审批框" onClick={() => setSelectedId(null)}>×</button></section></div> : null;
}

const approvalOpener: { current: ((event: AgentRunEvent) => void) | null } = { current: null };

/**
 * 执行 FaultAgent 相关处理。
 * @returns 执行结果。
 */
/** 渲染运维 Agent 聊天，并可按告警 ID 自动发起诊断。
 * @param props 可选的告警诊断 ID 和弹窗展示标记。
 * @returns 包含聊天、执行时间线及历史侧栏的助手面板。
 */
export default function FaultAgent({ diagnosticAlertId, inDialog = false }: { diagnosticAlertId?: number; inDialog?: boolean }) {
  const { agent, isReady } = useAgent();
  const { activities, runUsers, results, runErrors, failedRuns, toolResults, messageText, artifactUpdates } = useAgentActivity(agent, isReady);
  const [expandedRuns, setExpandedRuns] = useState<Record<string, boolean>>({});
  const [historyExpandedRuns, setHistoryExpandedRuns] = useState<Record<string, boolean>>({});
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyId = useId();
  const historyButton = useRef<HTMLButtonElement>(null);
  const historyTrigger = useRef<HTMLButtonElement | null>(null);
  const [historyRunIds, setHistoryRunIds] = useState<string[]>([]);
  const historyCloseButton = useRef<HTMLButtonElement>(null);
  const startedDiagnostic = useRef<number | null>(null);

  useEffect(() => {
    if (!isReady || diagnosticAlertId === undefined || startedDiagnostic.current === diagnosticAlertId) return;
    startedDiagnostic.current = diagnosticAlertId;
    agent.addMessage({
      id: `diagnose-alert-${diagnosticAlertId}-${Date.now()}`,
      role: "user",
      content: `请诊断告警 ID ${diagnosticAlertId}。`,
    });
    void agent.runAgent();
  }, [agent, diagnosticAlertId, isReady]);

  useEffect(() => {
    if (historyOpen) historyCloseButton.current?.focus();
  }, [historyOpen]);

  /**
   * 关闭历史抽屉并将焦点移回历史记录按钮。
   * @returns 无返回值。
   */
  function closeHistory(): void {
    setHistoryOpen(false);
    historyTrigger.current?.focus();
    historyTrigger.current = null;
  }

    /**
 * 执行 openApproval 相关处理。
 * @param event event 参数。
 * @returns 执行结果。
 */
    const openApproval = (event: AgentRunEvent) => approvalOpener.current?.(event);
  const approval = useInterrupt({
    renderInChat: false,
    enabled: ({ name }) => name === "on_interrupt",
    render: ({ interrupt, interrupts, resolve, cancel }) => {
      const pending = interrupts.length ? interrupts : interrupt ? [interrupt] : [];
      return <ApprovalLayer interrupts={pending} resolve={resolve} cancel={cancel} />;
    },
  });

  // 聊天预览和历史抽屉共用活动数据，各自保留展开状态。
  return (
    <section className={`panel fault-agent${inDialog ? " fault-agent-dialog" : ""}`}>
      <div className="panel-heading">
        <div className="list-title">
          <h2>故障分析助手</h2>
          <span className="count-pill">智能诊断</span>
        </div>
      </div>
      <p>可查询活动告警、读取 Pod 日志并结合上下文分析故障原因。</p>
      <ApprovalContext.Provider value={openApproval}>
        {approval}
        {historyOpen && createPortal(
          <aside
            id={historyId}
            className="fault-agent-history"
            aria-labelledby={`${historyId}-title`}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !event.defaultPrevented) {
                event.preventDefault();
                event.stopPropagation();
                closeHistory();
              }
            }}
          >
            <header className="fault-agent-history-heading">
              <h2 id={`${historyId}-title`}>历史时间线</h2>
              <button ref={historyCloseButton} type="button" className="fault-agent-history-button" aria-label="关闭历史时间线" onClick={closeHistory}>
                <X size={18} aria-hidden="true" />
              </button>
            </header>
            <div className="fault-agent-history-content">
              {!historyRunIds.length && <p className="fault-agent-pending">暂无执行记录。</p>}
              {historyRunIds.map((runId, index) => {
                const entry = activities[runId];
                if (!entry) return null;
                const { activity, sync } = entry;
                return (
                <ActivityTimeline
                  key={activity.run.runId}
                  activity={activity}
                  sync={sync}
                  toolResults={toolResults}
                  messageText={messageText}
                  expanded={historyExpandedRuns[activity.run.runId] ?? index === 0}
                  onExpandedChange={(expanded) => setHistoryExpandedRuns((current) => ({ ...current, [activity.run.runId]: expanded }))}
                />
                );
              })}
            </div>
          </aside>,
          document.body,
        )}
        <CopilotChat
          chatView={FaultAgentChatView}
          labels={{ chatInputPlaceholder: "例如：production/payment-api 最近有哪些故障？" }}
          messageView={{ children: ({ messages }) => {
            const turns = buildFaultAgentTurns(messages, activities, runUsers, results, failedRuns, runErrors);
            return <div className="fault-agent-conversation">
              {!turns.length && <div className="fault-agent-welcome"><span className="fault-agent-welcome-icon"><Bot size={28} /></span><h3>从一个问题开始排查</h3><p>描述故障现象，或询问近期告警与资源瓶颈。<br />执行过程和分析结果会按轮次保留在这里。</p></div>}
              {turns.map((turn, index) => <section className="fault-agent-turn" key={turn.user.id} aria-label={`第 ${index + 1} 轮对话`}>
                <div className="fault-agent-question"><span className="fault-agent-turn-label">你</span><p>{turn.user.content}</p></div>
                <div className="fault-agent-reply">
                  <div className="fault-agent-reply-heading"><span className="fault-agent-avatar"><Bot size={17} /></span><b>故障分析助手</b><span>第 {index + 1} 轮</span></div>
                  {turn.runs.map(({ activity, sync }) => {
                    const runId = activity.run.runId;
                    // 每条运行记录独立选取最近三步，保留历史轮次的时间线入口。
                    const recentEvents = new Set([...activity.events]
                      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt) || b.sequence - a.sequence)
                      .slice(0, 3));
                    return (
                      <ActivityTimeline
                        key={runId}
                        activity={activity}
                        sync={sync}
                        toolResults={toolResults}
                        messageText={messageText}
                        recentEvents={recentEvents}
                        onOpenHistory={(trigger) => {
                          historyTrigger.current = trigger;
                          setHistoryRunIds(turn.runs.map(({ activity: runActivity }) => runActivity.run.runId));
                          setHistoryOpen(true);
                        }}
                        expanded={expandedRuns[runId] ?? true}
                        onExpandedChange={(expanded) => setExpandedRuns((current) => ({ ...current, [runId]: expanded }))}
                      />
                    );
                  })}
                  {turn.reply ? <section className="fault-agent-conclusion"><span className="activity-kicker">分析回复</span><Markdown content={turn.reply} /></section> : <p className="fault-agent-pending" role="status">{turn.failed || turn.runs.some(({ activity }) => activity.run.status === "failed") ? "本轮执行失败，请查看历史时间线中的错误详情。" : turn.runs.some(({ activity }) => activity.run.status === "completed") ? "本轮执行已结束，未返回文本回复。" : turn.runs.some(({ activity }) => activity.run.status === "cancelled") ? "本轮执行已取消。" : "正在分析，执行进展将在时间线中显示…"}</p>}
                  <ArtifactLinks artifacts={artifactUpdates.filter((item) => turn.runs.some(({ activity }) => activity.events.some((event) => event.type === "a2a_task" && (event.output as { taskId?: string } | null)?.taskId === item.taskId)))}/>
                </div>
              </section>)}
            </div>;
          } }}
        />
      </ApprovalContext.Provider>
    </section>
  );
}
