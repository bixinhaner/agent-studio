import { safeLocalOperationPurpose } from "../local-operation-purpose.js";
import {
  collectRuntimeCompletion,
  type RuntimeCompletionTextMode,
  type RuntimeStreamEvent,
  type RuntimeUsageSnapshot,
  streamRuntimeCompletionWithBestEffortUsage
} from "../live-runtime-session.js";
import type { CodexMemoryRunInput, CodexMemoryRunRecorder } from "../codex-memory/engine.js";
import type { CodexRunStreamOptions } from "../codex-runtime.js";
import { applyEnterpriseContextToPrompt, type EnterpriseContextResolution } from "../enterprise-context-service.js";
import {
  codexUserInputRequestFromItem,
  codexUserInputRequestToContentPart,
  type CodexUserInputRequest
} from "./codex-user-input-request.js";

export type CodexStreamCompletionInput = Parameters<typeof streamRuntimeCompletionWithBestEffortUsage>[0];
export type CodexCollectCompletionInput = Parameters<typeof collectRuntimeCompletion>[0];
export type CodexCompletionResult = { answer: string; usage?: RuntimeUsageSnapshot };
export type CodexCompletionMemoryInput = Omit<CodexMemoryRunInput, "answerText" | "completedAt">;
export type CodexRuntimeTurnOperation = "stream" | "collect";
export type CodexRuntimeTurnTrackerInput = {
  operation: CodexRuntimeTurnOperation;
  channel?: string;
  sessionId?: string;
  threadId?: string;
  codexThreadId?: string;
  organizationId?: string;
  userId?: string;
  model?: string;
  hasExternalContext?: boolean;
};
export type CodexRuntimeTurnTracker = {
  start(input: CodexRuntimeTurnTrackerInput): () => void;
};
export type CodexRuntimeWorkspacePreparer = {
  prepare(workspace: string): Promise<void>;
};
export type CodexTraceKind = "reasoning" | "tool" | "source" | "meta" | "process" | "done" | "error" | "debug";
export type CodexTraceRow = {
  id?: string;
  kind: CodexTraceKind;
  title: string;
  detail?: string;
  rawDetail?: string;
  at?: string;
};
export type CodexProjectedToolCall = {
  id?: string;
  name: string;
  server?: string;
  tool?: string;
  args: Record<string, unknown>;
  result?: unknown;
  errorMessage?: string;
};
export type CodexRuntimeEventProjection = {
  eventType: string;
  itemType: string;
  itemId?: string;
  agentMessagePhase?: string;
  answerDelta?: string;
  commentaryDelta?: {
    id?: string;
    text: string;
    append: boolean;
    status?: CodexCommentaryEntry["status"];
    at?: string;
    last_event_at?: number;
  };
  reasoningText?: string;
  completedAgentMessage?: {
    id?: string;
    text: string;
    phase?: string;
  };
  toolCall?: CodexProjectedToolCall;
  /** request_user_input_async question carried by a completed agent message. */
  userInputRequest?: CodexUserInputRequest;
  traceRows: CodexTraceRow[];
  liveCommentaryEntries?: CodexCommentaryEntry[];
};
export type CodexCommentaryEntry = {
  id: string;
  text: string;
  lines: string[];
  last_event_at?: number;
  status: "streaming" | "completed";
};
export type CodexRunProjectionFinalizeInput = {
  finalAnswer?: string;
};
export type CodexRunProjectionFinalized = {
  commentaryEntries: CodexCommentaryEntry[];
  liveCommentaryEntries: CodexCommentaryEntry[];
  traceRows: CodexTraceRow[];
  userInputRequests: CodexUserInputRequest[];
  contentParts: Record<string, unknown>[];
};
export type CodexRunProjectionOptions = {
  now?: () => number;
  streamAnswerDeltas?: boolean;
  /**
   * Channels with an interactive question card (portal) capture request_user_input_async
   * questions as dedicated content parts instead of answer/commentary text. Other channels
   * keep the question as plain text so the user can still reply in their next message.
   */
  captureUserInputRequests?: boolean;
  /** Portal turns bound to a local folder: stamped on local tool cards (device at the time). */
  localWorkspace?: { deviceName?: string | null } | null;
};

type RuntimeStreamSource<TThread> = {
  runStreamed(thread: TThread, message: string, options?: CodexRunStreamOptions): AsyncIterable<RuntimeStreamEvent>;
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function trimOrUndefined(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function normalizeAgentMessagePhase(value: unknown): string | undefined {
  const phase = trimOrUndefined(value);
  if (!phase) return undefined;
  return phase.replace(/[-\s]+/g, "_").toLowerCase();
}

function shortenText(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}...` : value;
}

function stringifyDetail(value: unknown, max = 1200): string | undefined {
  if (typeof value === "string") return shortenText(value, max);
  if (value === undefined || value === null) return undefined;
  try {
    return shortenText(JSON.stringify(value), max);
  } catch {
    return shortenText(String(value), max);
  }
}

function normalizeComparableText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function commentaryLinesFromText(value: string): string[] {
  return value
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function removeFinalAnswerFromCommentaryText(text: string, finalAnswer: string | undefined): string | undefined {
  const normalizedText = text.trim();
  const normalizedFinal = trimOrUndefined(finalAnswer);
  if (!normalizedText) return undefined;
  if (!normalizedFinal) return normalizedText;

  const comparableText = normalizeComparableText(normalizedText);
  const comparableFinal = normalizeComparableText(normalizedFinal);
  if (!comparableFinal) return normalizedText;
  if (comparableText === comparableFinal) return undefined;
  if (!comparableText.endsWith(comparableFinal)) return normalizedText;

  const exactIndex = normalizedText.lastIndexOf(normalizedFinal);
  if (exactIndex > 0) {
    return trimOrUndefined(normalizedText.slice(0, exactIndex));
  }

  const lines = normalizedText.split(/\n+/);
  while (lines.length > 0 && normalizeComparableText(lines.join("\n")).endsWith(comparableFinal)) {
    lines.pop();
  }
  return trimOrUndefined(lines.join("\n"));
}

function mcpToolCallDetail(input: { server?: string; tool?: string; errorMessage?: string }): string | undefined {
  return [
    input.server ? `server: ${input.server}` : "",
    input.tool ? `tool: ${input.tool}` : "",
    input.errorMessage ? `error: ${shortenText(input.errorMessage, 400)}` : ""
  ]
    .filter(Boolean)
    .join("\n") || undefined;
}

function itemTextDetail(item: Record<string, unknown> | undefined, max = 800): string | undefined {
  const text = trimOrUndefined(item?.text);
  return text ? shortenText(text, max) : undefined;
}

function imageGenerationDetail(item: Record<string, unknown> | undefined): string | undefined {
  const revisedPrompt = trimOrUndefined(item?.revised_prompt) ?? trimOrUndefined(item?.revisedPrompt);
  return revisedPrompt ? shortenText(revisedPrompt, 800) : undefined;
}

function friendlyRuntimeItemTraceRow(input: {
  itemType: string;
  itemId?: string;
  item: Record<string, unknown> | undefined;
  lifecycle: "started" | "completed";
}): CodexTraceRow | null | undefined {
  const { itemType, itemId, item, lifecycle } = input;
  const isStarted = lifecycle === "started";
  const trace = (index: string, row: Omit<CodexTraceRow, "id" | "at">): CodexTraceRow => traceRow(itemId, index, row);

  if (itemType === "user_message" || itemType === "hookPrompt") return null;

  if (itemType === "contextCompaction") {
    return trace("context", {
      kind: "meta",
      title: isStarted ? "Context window is full. Compressing context." : "Context compressed"
    });
  }

  if (
    itemType === "image_generation" ||
    itemType === "image_generation_call" ||
    itemType === "imageGeneration" ||
    itemType === "image_generation_end"
  ) {
    return trace("image", {
      kind: "tool",
      title: isStarted ? "Generating image" : "Image generated",
      detail: isStarted ? undefined : imageGenerationDetail(item)
    });
  }

  if (itemType === "image_view" || itemType === "imageView") {
    return trace("image-view", {
      kind: "tool",
      title: isStarted ? "Inspecting image" : "Image inspected"
    });
  }

  if (itemType === "plan" || itemType === "todo_list") {
    return trace("plan", {
      kind: "process",
      title: isStarted ? "Planning the work" : "Plan updated",
      detail: itemTextDetail(item)
    });
  }

  if (itemType === "command_execution") {
    const command = trimOrUndefined(item?.command);
    return trace("workspace", {
      kind: "process",
      title: isStarted ? "Running workspace operation" : "Workspace operation completed",
      detail: command ? `$ ${command}` : undefined
    });
  }

  if (itemType === "mcp_tool_call") {
    const server = trimOrUndefined(item?.server);
    const tool = trimOrUndefined(item?.tool);
    return trace("tool", {
      kind: "tool",
      title: isStarted ? "Using Tool" : "Tool step completed",
      detail: mcpToolCallDetail({ server, tool })
    });
  }

  if (itemType === "web_search") {
    const query = trimOrUndefined(item?.query);
    return trace("web-search", {
      kind: "process",
      title: isStarted ? "Searching the web" : "Search completed",
      detail: query
    });
  }

  if (itemType === "file_change") {
    return trace("file-change", {
      kind: "process",
      title: isStarted ? "Preparing file updates" : "Files updated"
    });
  }

  if (itemType === "collabAgentToolCall" || itemType === "subAgentActivity") {
    return trace("agent", {
      kind: "process",
      title: isStarted ? "Working with another agent" : "Agent work updated"
    });
  }

  if (itemType === "enteredReviewMode" || itemType === "exitedReviewMode") {
    return trace("review", {
      kind: "process",
      title: "Review mode updated"
    });
  }

  if (itemType === "sleep") {
    return trace("wait", {
      kind: "meta",
      title: "Waiting before continuing"
    });
  }

  return undefined;
}

function traceRow(
  itemId: string | undefined,
  index: string,
  row: Omit<CodexTraceRow, "id" | "at"> & { at?: string }
): CodexTraceRow {
  return {
    ...row,
    id: itemId ? `${itemId}-${index}` : undefined,
    at: row.at ?? new Date().toISOString()
  };
}

function runtimeTextDelta(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function projectCodexRuntimeEvent(event: RuntimeStreamEvent): CodexRuntimeEventProjection {
  const raw = asRecord(event.raw);
  const item = asRecord(raw?.item);
  const eventType = trimOrUndefined(event.type) ?? trimOrUndefined(raw?.type) ?? "";
  const itemType = trimOrUndefined(item?.type) ?? "";
  const itemId = trimOrUndefined(item?.id);
  const agentMessagePhase = itemType === "agent_message" ? normalizeAgentMessagePhase(item?.phase) : undefined;
  const isStarted = eventType === "item.started";
  const isCompleted = eventType === "item.completed";
  const traceRows: CodexTraceRow[] = [];
  const projection: CodexRuntimeEventProjection = {
    eventType,
    itemType,
    itemId,
    agentMessagePhase,
    answerDelta: itemType === "agent_message" ? runtimeTextDelta(event.delta) : undefined,
    traceRows
  };

  if (isStarted) {
    const lifecycleTrace = friendlyRuntimeItemTraceRow({ itemType, itemId, item, lifecycle: "started" });
    if (lifecycleTrace) traceRows.push(lifecycleTrace);
    if (lifecycleTrace !== undefined) return projection;
  }

  if (itemType === "agent_message" && isCompleted) {
    const text = trimOrUndefined(item?.text) ?? trimOrUndefined(event.text);
    const userInputRequest = codexUserInputRequestFromItem(item);
    if (userInputRequest) projection.userInputRequest = userInputRequest;
    if (text) {
      projection.completedAgentMessage = {
        id: itemId,
        text,
        phase: agentMessagePhase
      };
    }
    return projection;
  }

  if (itemType === "reasoning" && isCompleted) {
    const reasoningText = trimOrUndefined(item?.text) ?? trimOrUndefined(event.text);
    if (reasoningText) {
      projection.reasoningText = reasoningText;
      traceRows.push(traceRow(itemId, "reasoning", {
        kind: "reasoning",
        title: "Reasoning summary",
        detail: shortenText(reasoningText, 1800)
      }));
    }
    return projection;
  }

  if (itemType === "mcp_tool_call" && isCompleted) {
    const server = trimOrUndefined(item?.server);
    const tool = trimOrUndefined(item?.tool);
    const args = asRecord(item?.arguments) ?? {};
    const error = asRecord(item?.error);
    const errorMessage = trimOrUndefined(error?.message);
    const result = item?.result;
    const name = [server, tool].filter(Boolean).join(".") || "mcp_tool_call";
    const detail = mcpToolCallDetail({ server, tool });
    projection.toolCall = {
      id: itemId,
      name,
      server,
      tool,
      args,
      result,
      errorMessage
    };
    traceRows.push(traceRow(itemId, "tool", {
      kind: "tool",
      title: "Tool step completed",
      detail,
      rawDetail: errorMessage ? mcpToolCallDetail({ server, tool, errorMessage }) : undefined
    }));
    return projection;
  }

  if (itemType === "command_execution" && isCompleted) {
    const command = trimOrUndefined(item?.command);
    const exitCode = typeof item?.exit_code === "number" ? item.exit_code : undefined;
    const output = trimOrUndefined(item?.aggregated_output);
    traceRows.push(traceRow(itemId, "command", {
      kind: "process",
      title: "Workspace operation completed",
      detail:
        [command ? `$ ${command}` : "", exitCode !== undefined ? `exit_code=${exitCode}` : ""]
          .filter(Boolean)
          .join("\n") || undefined,
      rawDetail: output ? shortenText(output, 1800) : undefined
    }));
    return projection;
  }

  if (itemType === "web_search" && isCompleted) {
    const query = trimOrUndefined(item?.query);
    if (query) {
      traceRows.push(traceRow(itemId, "web-search", {
        kind: "process",
        title: "Search completed",
        detail: query
      }));
    }
    return projection;
  }

  if (itemType === "todo_list" && (isStarted || isCompleted)) {
    const items = Array.isArray(item?.items) ? item.items : [];
    const detail = items
      .slice(0, 20)
      .map((entry) => {
        const row = asRecord(entry);
        if (!row) return "";
        const text = trimOrUndefined(row.text);
        if (!text) return "";
        return `${row.completed === true ? "[x]" : "[ ]"} ${text}`;
      })
      .filter(Boolean)
      .join("\n");
    traceRows.push(traceRow(itemId, "todo", {
      kind: "process",
      title: "Plan updated",
      detail: detail || undefined
    }));
    return projection;
  }

  if (itemType === "file_change" && isCompleted) {
    const changes = Array.isArray(item?.changes) ? item.changes : [];
    const detail = changes
      .slice(0, 30)
      .map((entry) => {
        const row = asRecord(entry);
        const filePath = trimOrUndefined(row?.path);
        if (!filePath) return "";
        return `${trimOrUndefined(row?.kind) ?? "update"}: ${filePath}`;
      })
      .filter(Boolean)
      .join("\n");
    traceRows.push(traceRow(itemId, "file-change", {
      kind: "process",
      title: "Files updated",
      detail: detail || undefined
    }));
    return projection;
  }

  if (itemType === "error" && isCompleted) {
    const message = trimOrUndefined(item?.message) ?? trimOrUndefined(event.text);
    traceRows.push(traceRow(itemId, "error", {
      kind: "error",
      title: "Needs attention",
      detail: message ? shortenText(message, 1200) : undefined
    }));
    return projection;
  }

  if (isCompleted) {
    const lifecycleTrace = friendlyRuntimeItemTraceRow({ itemType, itemId, item, lifecycle: "completed" });
    if (lifecycleTrace) traceRows.push(lifecycleTrace);
    if (lifecycleTrace !== undefined) return projection;
  }

  if (
    itemType &&
    (isStarted || isCompleted) &&
    ![
      "agent_message",
      "reasoning",
      "mcp_tool_call",
      "command_execution",
      "web_search",
      "todo_list",
      "file_change",
      "error"
    ].includes(itemType)
  ) {
    traceRows.push(traceRow(itemId, "process", {
      kind: "process",
      title: "Processing step",
      detail: stringifyDetail(item, 800)
    }));
  }

  return projection;
}

export function codexTraceRowsToContentPart(rows: CodexTraceRow[]): Record<string, unknown> | undefined {
  const normalized = rows
    .map((row, index) => ({
      id: trimOrUndefined(row.id) ?? `codex-trace-row-${index + 1}`,
      kind: row.kind,
      title: trimOrUndefined(row.title) ?? "Processing step",
      detail: trimOrUndefined(row.detail),
      rawDetail: trimOrUndefined(row.rawDetail),
      at: trimOrUndefined(row.at)
    }))
    .filter((row) => row.title || row.detail || row.rawDetail);
  if (normalized.length === 0) return undefined;
  return {
    type: "data",
    name: "codex_trace_batch",
    data: {
      batch_id: 1,
      open: false,
      active_row_id: "",
      rows: normalized
    }
  };
}

function normalizeTraceRows(rows: CodexTraceRow[], input: CodexRunProjectionFinalizeInput = {}): CodexTraceRow[] {
  return rows
    .map((row) => {
      if (row.kind !== "reasoning") return row;
      const detail = row.detail ? removeFinalAnswerFromCommentaryText(row.detail, input.finalAnswer) : undefined;
      const rawDetail = row.rawDetail ? removeFinalAnswerFromCommentaryText(row.rawDetail, input.finalAnswer) : undefined;
      if (!detail && !rawDetail) return undefined;
      return {
        ...row,
        detail,
        rawDetail
      };
    })
    .filter((row): row is CodexTraceRow => Boolean(row));
}

function normalizeCommentaryEntries(
  entries: CodexCommentaryEntry[],
  input: CodexRunProjectionFinalizeInput = {}
): CodexCommentaryEntry[] {
  const finalComparable = normalizeComparableText(input.finalAnswer);
  const normalized: CodexCommentaryEntry[] = [];
  entries.forEach((entry, index) => {
    const text = removeFinalAnswerFromCommentaryText(trimOrUndefined(entry.text) ?? "", input.finalAnswer);
    if (!text) return;
    if (finalComparable && normalizeComparableText(text) === finalComparable) return;
    const lines = commentaryLinesFromText(text);
    const lastEventAt = typeof entry.last_event_at === "number" && Number.isFinite(entry.last_event_at) ? entry.last_event_at : undefined;
    normalized.push({
      id: trimOrUndefined(entry.id) ?? `codex-commentary-${index + 1}`,
      text,
      lines: lines.length > 0 ? lines : [text],
      ...(lastEventAt !== undefined ? { last_event_at: lastEventAt } : {}),
      status: "completed"
    });
  });
  return normalized;
}

export function codexCommentaryEntriesToContentPart(
  entries: CodexCommentaryEntry[],
  input: CodexRunProjectionFinalizeInput = {}
): Record<string, unknown> | undefined {
  const normalized = normalizeCommentaryEntries(entries, input);
  if (normalized.length === 0) return undefined;

  const texts = normalized.map((entry) => entry.text.trim()).filter(Boolean);
  const latestEventAt = normalized
    .map((entry) => entry.last_event_at)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value))
    .sort((left, right) => right - left)[0];
  return {
    type: "data",
    name: "codex_commentary",
    data: {
      id: "assistant-thoughts",
      text: texts.join("\n\n"),
      lines: texts,
      entries: normalized,
      open: false,
      status: "completed",
      last_event_at: latestEventAt
    }
  };
}

export class CodexRunProjection {
  private readonly traceRows: CodexTraceRow[] = [];
  private readonly localToolParts = new Map<string, Record<string, unknown>>();
  private readonly commentaryEntries: CodexCommentaryEntry[] = [];
  private readonly userInputRequests = new Map<string, CodexUserInputRequest>();
  private readonly agentMessagePhaseById = new Map<string, string>();
  private pendingLiveCommentaryEntry: CodexCommentaryEntry | undefined;
  private commentarySeq = 0;

  constructor(private readonly options: CodexRunProjectionOptions = {}) {}

  push(event: RuntimeStreamEvent): CodexRuntimeEventProjection {
    const projection = projectCodexRuntimeEvent(event);
    if (projection.userInputRequest && this.options.captureUserInputRequests) {
      const request = { ...projection.userInputRequest, askedAt: new Date(this.now()).toISOString() };
      projection.userInputRequest = request;
      this.userInputRequests.set(request.id, request);
      // The question is rendered as its own card, not as answer or commentary text.
      projection.completedAgentMessage = undefined;
      projection.answerDelta = undefined;
      return projection;
    }
    const agentMessagePhase = this.resolveAgentMessagePhase(projection);
    if (agentMessagePhase) {
      projection.agentMessagePhase = agentMessagePhase;
    }
    if (this.options.streamAnswerDeltas === false) {
      projection.answerDelta = undefined;
    } else if (agentMessagePhase && agentMessagePhase !== "final_answer") {
      const answerDelta = runtimeTextDelta(projection.answerDelta);
      if (answerDelta) {
        const eventAt = this.now();
        projection.commentaryDelta = {
          id: projection.itemId,
          text: answerDelta,
          append: true,
          status: "streaming",
          at: new Date(eventAt).toISOString(),
          last_event_at: eventAt
        };
        projection.answerDelta = undefined;
      }
    }
    this.traceRows.push(...projection.traceRows);
    this.recordStartedLocalTool(event, projection);
    if (projection.toolCall?.server === "local_computer") {
      const tool = projection.toolCall;
      let result: any = tool.result;
      try {
        if (typeof result === "string") result = JSON.parse(result);
        const text = result?.content?.find?.((part: any) => part.type === "text")?.text;
        if (typeof text === "string") result = JSON.parse(text);
      } catch { result = undefined; }
      // Persist the conversation result card, not file contents or command output.
      const device = this.options.localWorkspace;
      const summary = {
        ok: !tool.errorMessage && result?.ok !== false,
        // The computer this ran on, so the card stays accurate after the user switches folders.
        ...(device?.deviceName ? { device_name: device.deviceName } : {}),
        ...(typeof result?.path === "string" ? { path: result.path } : {}),
        ...(result?.pending ? { pending: true } : {}),
        ...(tool.errorMessage || typeof result?.error === "string" ? { error: tool.errorMessage || result.error } : {})
      };
      const toolCallId = tool.id || `local-${this.localToolParts.size}`;
      const purpose = safeLocalOperationPurpose(tool.args.purpose);
      const startedAt = this.localToolParts.get(toolCallId)?.started_at ?? this.now();
      this.localToolParts.set(toolCallId, {
        type: "tool-call", toolCallId, toolName: tool.name, args: {}, argsText: "{}",
        started_at: startedAt, ...(purpose ? { purpose } : {}),
        result: summary, ...(summary.ok ? {} : { isError: true })
      });
    }
    if (projection.completedAgentMessage) {
      if ((projection.completedAgentMessage.phase ?? agentMessagePhase) === "final_answer") {
        projection.liveCommentaryEntries = this.pendingLiveCommentaryEntry ? [this.pendingLiveCommentaryEntry] : [];
        this.pendingLiveCommentaryEntry = undefined;
        return projection;
      }
      const nextEntry = this.upsertCommentaryEntry(projection.completedAgentMessage);
      const hasKnownNonFinalPhase = Boolean(projection.completedAgentMessage.phase ?? agentMessagePhase);
      if (hasKnownNonFinalPhase) {
        projection.liveCommentaryEntries = [
          ...(this.pendingLiveCommentaryEntry ? [this.pendingLiveCommentaryEntry] : []),
          ...(nextEntry ? [nextEntry] : [])
        ];
        this.pendingLiveCommentaryEntry = undefined;
        return projection;
      }
      projection.liveCommentaryEntries = this.pendingLiveCommentaryEntry ? [this.pendingLiveCommentaryEntry] : [];
      this.pendingLiveCommentaryEntry = nextEntry;
    }
    return projection;
  }

  finalize(input: CodexRunProjectionFinalizeInput = {}): CodexRunProjectionFinalized {
    const commentaryEntries = normalizeCommentaryEntries(this.commentaryEntries, input);
    const liveCommentaryEntries = normalizeCommentaryEntries(
      this.pendingLiveCommentaryEntry ? [this.pendingLiveCommentaryEntry] : [],
      input
    );
    const traceRows = normalizeTraceRows(this.traceRows, input);
    const commentaryPart = codexCommentaryEntriesToContentPart(commentaryEntries);
    const tracePart = codexTraceRowsToContentPart(traceRows);
    const userInputRequests = [...this.userInputRequests.values()];
    return {
      commentaryEntries,
      liveCommentaryEntries,
      traceRows,
      userInputRequests,
      contentParts: [
        commentaryPart,
        tracePart,
        ...this.localToolParts.values(),
        ...userInputRequests.map(codexUserInputRequestToContentPart)
      ].filter((part): part is Record<string, unknown> => Boolean(part))
    };
  }

  reset(): void {
    this.traceRows.length = 0;
    this.localToolParts.clear();
    this.commentaryEntries.length = 0;
    this.userInputRequests.clear();
    this.pendingLiveCommentaryEntry = undefined;
    this.commentarySeq = 0;
    this.agentMessagePhaseById.clear();
  }

  /** Another device following this turn sees the step while it runs, placed under the right update. */
  private recordStartedLocalTool(event: RuntimeStreamEvent, projection: CodexRuntimeEventProjection): void {
    if (projection.itemType !== "mcp_tool_call" || projection.eventType !== "item.started") return;
    const item = asRecord(asRecord(event.raw)?.item);
    const tool = trimOrUndefined(item?.tool);
    if (item?.server !== "local_computer" || !tool || !projection.itemId || this.localToolParts.has(projection.itemId)) return;
    const purpose = safeLocalOperationPurpose(asRecord(item.arguments)?.purpose);
    this.localToolParts.set(projection.itemId, {
      type: "tool-call", toolCallId: projection.itemId, toolName: `local_computer.${tool}`, args: {}, argsText: "{}",
      started_at: this.now(), ...(purpose ? { purpose } : {})
    });
  }

  private resolveAgentMessagePhase(projection: CodexRuntimeEventProjection): string | undefined {
    if (projection.itemType !== "agent_message") return undefined;
    const phase = normalizeAgentMessagePhase(projection.agentMessagePhase);
    const itemId = trimOrUndefined(projection.itemId);
    if (phase && itemId) {
      this.agentMessagePhaseById.set(itemId, phase);
      return phase;
    }
    if (phase) return phase;
    return itemId ? this.agentMessagePhaseById.get(itemId) : undefined;
  }

  private upsertCommentaryEntry(message: { id?: string; text: string }): CodexCommentaryEntry | undefined {
    const text = trimOrUndefined(message.text);
    if (!text) return undefined;
    const id = trimOrUndefined(message.id) ?? `codex-commentary-${++this.commentarySeq}`;
    const lastEventAt = this.now();
    const next: CodexCommentaryEntry = {
      id,
      text,
      lines: commentaryLinesFromText(text),
      last_event_at: lastEventAt,
      status: "completed"
    };
    const existingIndex = this.commentaryEntries.findIndex((entry) => entry.id === id);
    if (existingIndex >= 0) {
      this.commentaryEntries[existingIndex] = next;
      return next;
    }
    this.commentaryEntries.push(next);
    return next;
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }
}

export class CodexExecutionService {
  constructor(private readonly dependencies: {
    memory?: CodexMemoryRunRecorder;
    runtimeTurnTracker?: CodexRuntimeTurnTracker;
    runtimeWorkspace?: CodexRuntimeWorkspacePreparer;
  } = {}) {}

  private enqueueMemoryRun(input: CodexCompletionMemoryInput | undefined, result: CodexCompletionResult): void {
    if (!input) return;
    const answerText = trimOrUndefined(result.answer);
    if (!answerText) return;
    void Promise.resolve(this.dependencies.memory?.enqueueRun({
      ...input,
      answerText,
      completedAt: new Date()
    })).catch((error) => {
      console.warn("codex memory enqueue failed", {
        channel: input.channel,
        sessionId: input.sessionId,
        threadId: input.threadId,
        detail: error instanceof Error ? error.message : String(error)
      });
    });
  }

  async streamCompletion(input: CodexStreamCompletionInput): Promise<void> {
    await streamRuntimeCompletionWithBestEffortUsage(input);
  }

  private startRuntimeTurn(operation: CodexRuntimeTurnOperation, memory: CodexCompletionMemoryInput | undefined): (() => void) | undefined {
    const tracker = this.dependencies.runtimeTurnTracker;
    if (!tracker) return undefined;
    try {
      return tracker.start({
        operation,
        channel: memory?.channel,
        sessionId: memory?.sessionId,
        threadId: memory?.threadId,
        codexThreadId: memory?.codexThreadId,
        organizationId: memory?.organizationId,
        userId: memory?.userId,
        model: memory?.model,
        hasExternalContext: memory?.hasExternalContext
      });
    } catch (error) {
      console.warn("codex runtime turn tracker failed to start", {
        operation,
        channel: memory?.channel,
        sessionId: memory?.sessionId,
        detail: error instanceof Error ? error.message : String(error)
      });
      return undefined;
    }
  }

  private finishRuntimeTurn(finish: (() => void) | undefined, operation: CodexRuntimeTurnOperation, memory: CodexCompletionMemoryInput | undefined): void {
    if (!finish) return;
    try {
      finish();
    } catch (error) {
      console.warn("codex runtime turn tracker failed to finish", {
        operation,
        channel: memory?.channel,
        sessionId: memory?.sessionId,
        detail: error instanceof Error ? error.message : String(error)
      });
    }
  }

  async streamFromRuntime<TThread>(input: Omit<CodexStreamCompletionInput, "events"> & {
    runtime: RuntimeStreamSource<TThread>;
    thread: TThread;
    prompt: string;
    workspace?: string;
    enterpriseContext?: EnterpriseContextResolution;
    memory?: CodexCompletionMemoryInput;
    signal?: AbortSignal;
    turnOptions?: Omit<CodexRunStreamOptions, "signal">;
  }): Promise<void> {
    const finishRuntimeTurn = this.startRuntimeTurn("stream", input.memory);
    try {
      if (input.workspace) {
        await this.dependencies.runtimeWorkspace?.prepare(input.workspace);
      }
      await streamRuntimeCompletionWithBestEffortUsage({
        events: input.runtime.runStreamed(input.thread, applyEnterpriseContextToPrompt(input.prompt, input.enterpriseContext), {
          ...input.turnOptions,
          signal: input.signal
        }),
        signal: input.signal,
        onEvent: input.onEvent,
        onDone: async (payload) => {
          await input.onDone?.(payload);
          this.enqueueMemoryRun(input.memory, payload);
        },
        recordUsage: input.recordUsage,
        onTelemetryError: input.onTelemetryError
      });
    } finally {
      this.finishRuntimeTurn(finishRuntimeTurn, "stream", input.memory);
    }
  }

  async collectCompletion(input: CodexCollectCompletionInput): Promise<CodexCompletionResult> {
    return await collectRuntimeCompletion(input);
  }

  async collectFromRuntime<TThread>(input: {
    runtime: RuntimeStreamSource<TThread>;
    thread: TThread;
    prompt: string;
    workspace?: string;
    textMode?: RuntimeCompletionTextMode;
    onEvent?(event: RuntimeStreamEvent): void | Promise<void>;
    onUsage?(usage: RuntimeUsageSnapshot, event: RuntimeStreamEvent): void | Promise<void>;
    onTextDelta?(delta: string, event: RuntimeStreamEvent): void | Promise<void>;
    enterpriseContext?: EnterpriseContextResolution;
    memory?: CodexCompletionMemoryInput;
  }): Promise<CodexCompletionResult> {
    const finishRuntimeTurn = this.startRuntimeTurn("collect", input.memory);
    try {
      if (input.workspace) {
        await this.dependencies.runtimeWorkspace?.prepare(input.workspace);
      }
      const result = await collectRuntimeCompletion({
        events: input.runtime.runStreamed(input.thread, applyEnterpriseContextToPrompt(input.prompt, input.enterpriseContext)),
        textMode: input.textMode,
        onEvent: input.onEvent,
        onUsage: input.onUsage,
        onTextDelta: input.onTextDelta
      });
      this.enqueueMemoryRun(input.memory, result);
      return result;
    } finally {
      this.finishRuntimeTurn(finishRuntimeTurn, "collect", input.memory);
    }
  }
}
