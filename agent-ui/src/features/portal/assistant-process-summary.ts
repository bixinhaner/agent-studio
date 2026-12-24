import { isLocalToolPart, localToolOperation, localToolResultObject, safeLocalOperationPurpose } from "./workbench/local-tool-parts";

type UnknownRecord = Record<string, unknown>;

export type AssistantProcessStepKind = "reasoning" | "tool" | "source" | "meta" | "process" | "done" | "error" | "debug";

export type AssistantProcessCategory =
  | "search"
  | "command"
  | "tool"
  | "image-generate"
  | "image-inspect"
  | "plan"
  | "files"
  | "agent"
  | "context"
  | "local-read"
  | "local-write"
  | "local-open"
  | "other";

export type AssistantProcessStepStatus = "running" | "done" | "error";

export interface AssistantProcessStep {
  id: string;
  kind: AssistantProcessStepKind;
  category: AssistantProcessCategory;
  status: AssistantProcessStepStatus;
  /** Title as produced by the backend (English); used when no category label applies. */
  title: string;
  /** Short human subject, e.g. the search query or tool name. */
  subject?: string;
  /** Raw technical detail (command, tool args); shown only when the full trace is enabled. */
  detail?: string;
  startedAt?: number;
  endedAt?: number;
  /** Set for steps on the user's computer. */
  local?: { op: string; deviceName?: string };
}

/** One progress update from the assistant and the steps it took after saying it. */
export interface AssistantProcessPhase {
  id: string;
  /** Missing for steps taken before the first update, or whose time is unknown. */
  text?: string;
  steps: AssistantProcessStep[];
}

export interface AssistantProcessSkill {
  id: string;
  name: string;
  kind: "skill" | "capability";
}

export interface AssistantProcessSummary {
  skills: AssistantProcessSkill[];
  /** Model commentary / reasoning, in order, complete. */
  thoughts: string[];
  steps: AssistantProcessStep[];
  /** Every update in order, each with its steps; the newest is last. */
  phases: AssistantProcessPhase[];
  /** Computers the steps ran on. */
  devices: string[];
  counts: Partial<Record<AssistantProcessCategory, number>>;
  sourceCount: number;
  sources: Array<{ url: string; title: string }>;
  /** First to last recorded step timestamp, if timestamps exist. */
  durationMs?: number;
  /** Latest recorded step timestamp. */
  lastStepAt?: number;
  thinking: boolean;
  hasError: boolean;
  hasProcess: boolean;
}

type CatalogEntry = { category: AssistantProcessCategory; phase: "start" | "end" };

/** Step titles emitted by the portal stream and codex-execution-service, paired start/end. */
const STEP_TITLE_CATALOG: Record<string, CatalogEntry> = {
  "searching the web": { category: "search", phase: "start" },
  "search completed": { category: "search", phase: "end" },
  "running workspace operation": { category: "command", phase: "start" },
  "workspace operation completed": { category: "command", phase: "end" },
  "using tool": { category: "tool", phase: "start" },
  "tool step completed": { category: "tool", phase: "end" },
  "tool call completed": { category: "tool", phase: "end" },
  "generating image": { category: "image-generate", phase: "start" },
  "image generated": { category: "image-generate", phase: "end" },
  "inspecting image": { category: "image-inspect", phase: "start" },
  "image inspected": { category: "image-inspect", phase: "end" },
  "planning the work": { category: "plan", phase: "start" },
  "plan updated": { category: "plan", phase: "end" },
  "preparing file updates": { category: "files", phase: "start" },
  "files updated": { category: "files", phase: "end" },
  "working with another agent": { category: "agent", phase: "start" },
  "agent work updated": { category: "agent", phase: "end" },
  "context window is full. compressing context.": { category: "context", phase: "start" },
  "context compressed": { category: "context", phase: "end" }
};

/** Bookkeeping rows that carry no information for the reader. */
const HIDDEN_STEP_TITLES = new Set([
  "processing step",
  "response completed",
  "analyzing context",
  "preparing your workspace",
  "stopped"
]);

/** Data parts folded into the process summary instead of rendering on their own. */
export const SUMMARIZED_PROCESS_PART_NAMES = new Set([
  "codex_instruction_reads",
  "codex_commentary",
  "codex_trace_batch",
  "codex_process"
]);

const STEP_KINDS: AssistantProcessStepKind[] = ["reasoning", "tool", "source", "meta", "process", "done", "error", "debug"];

function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as UnknownRecord) : null;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asKind(value: unknown): AssistantProcessStepKind {
  return STEP_KINDS.includes(value as AssistantProcessStepKind) ? (value as AssistantProcessStepKind) : "process";
}

function asTime(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  // Older live answers saved a localized, minute-precision label here: useless for ordering.
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value.trim())) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function normalizeTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Legacy generic pairing: "Running X" / "X completed". */
export function processStepKey(title: string): string {
  return normalizeTitle(title)
    .replace(/^(running|starting|started|calling|searching|using|正在|开始)\s*/u, "")
    .replace(/\s*(completed|complete|finished|done|succeeded|已完成|完成)$/u, "")
    .replace(/[.…。]+$/u, "")
    .trim();
}

const GENERIC_START = /^(running|starting|calling|searching|using|generating|preparing|planning|working|inspecting|正在|开始)\b/iu;

function classify(title: string): CatalogEntry | null {
  return STEP_TITLE_CATALOG[normalizeTitle(title)] || null;
}

function subjectFor(category: AssistantProcessCategory, detail: string): string | undefined {
  if (!detail) return undefined;
  if (category === "search") return detail.replace(/\s*\.\.\.$/, "").trim() || undefined;
  if (category === "tool") {
    const tool = detail.match(/(?:^|\n)tool:\s*(.+)/i)?.[1]?.trim();
    return tool || undefined;
  }
  return undefined;
}

type RawStep = { id: string; kind: AssistantProcessStepKind; title: string; detail: string; at?: number };

function pushStep(steps: AssistantProcessStep[], raw: RawStep): void {
  const normalized = normalizeTitle(raw.title);
  if (HIDDEN_STEP_TITLES.has(normalized) && raw.kind !== "error") return;
  // The live stream logs a tool's arguments next to its start/finish rows: same step.
  if (normalized.startsWith("tool · ")) return;
  const entry = classify(raw.title);
  const category: AssistantProcessCategory = entry?.category || "other";
  const isStart = entry ? entry.phase === "start" : GENERIC_START.test(raw.title.trim());
  const isError = raw.kind === "error";
  // Steps can overlap (parallel searches), so look past the latest one.
  const previous = isStart || isError
    ? undefined
    : [...steps].reverse().find((step) =>
        step.status === "running" &&
        (entry
          ? step.category === category
          : step.category === "other" && processStepKey(step.title) === processStepKey(raw.title)));

  if (previous) {
    previous.status = "done";
    previous.title = raw.title;
    previous.detail = raw.detail || previous.detail;
    previous.subject = subjectFor(category, raw.detail) || previous.subject;
    previous.endedAt = raw.at ?? previous.endedAt;
    if (raw.kind !== "done") previous.kind = raw.kind;
    return;
  }

  steps.push({
    id: raw.id,
    kind: raw.kind,
    category,
    status: isError ? "error" : isStart ? "running" : "done",
    title: raw.title,
    subject: subjectFor(category, raw.detail),
    detail: raw.detail || undefined,
    startedAt: raw.at,
    endedAt: isStart ? undefined : raw.at
  });
}

const LOCAL_OPERATION_CATEGORY: Record<string, AssistantProcessCategory> = {
  exec: "command",
  process: "command",
  read: "local-read",
  list: "local-read",
  workspace_info: "local-read",
  write: "local-write",
  edit: "local-write",
  mkdir: "local-write",
  move: "local-write",
  delete: "local-write",
  open: "local-open"
};

/** Trace rows of local operations duplicate the operation itself; they only lend their time to older ones. */
const LOCAL_TRACE_DETAIL = /(?:^|\n)server:\s*local_computer\s*(?:\n|$)/;

function localStep(part: UnknownRecord, startedAt: number | undefined, running: boolean): AssistantProcessStep | null {
  const op = localToolOperation(part.toolName);
  // Checking on an earlier operation is bookkeeping, not a step of the work.
  if (op === "request_result") return null;
  const result = localToolResultObject(part.result);
  const finished = part.result !== undefined;
  const failed = part.isError === true || result.ok === false;
  const deviceName = asText(result.device_name) || undefined;
  return {
    id: asText(part.toolCallId) || `local-${op}`,
    kind: "tool",
    category: LOCAL_OPERATION_CATEGORY[op] ?? "tool",
    status: result.pending === true && running ? "running" : failed ? "error" : finished || !running ? "done" : "running",
    title: op,
    subject: safeLocalOperationPurpose(part.purpose ?? asRecord(part.args)?.purpose),
    startedAt,
    local: { op, ...(deviceName ? { deviceName } : {}) }
  };
}

export function countProcessSteps(steps: readonly AssistantProcessStep[]): Partial<Record<AssistantProcessCategory, number>> {
  const counts: Partial<Record<AssistantProcessCategory, number>> = {};
  for (const step of steps) counts[step.category] = (counts[step.category] || 0) + 1;
  return counts;
}

type TimedThought = { text: string; at?: number };

function buildPhases(thoughts: TimedThought[], steps: AssistantProcessStep[]): AssistantProcessPhase[] {
  const phases: AssistantProcessPhase[] = thoughts.map((thought, index) => ({ id: `phase-${index + 1}`, text: thought.text, steps: [] }));
  const before: AssistantProcessPhase = { id: "phase-before", steps: [] };
  const untimed: AssistantProcessPhase = { id: "phase-untimed", steps: [] };
  const anyTimed = thoughts.some((thought) => thought.at !== undefined);
  for (const step of steps) {
    if (step.startedAt === undefined || (!anyTimed && thoughts.length > 0)) {
      untimed.steps.push(step);
      continue;
    }
    let target = before;
    thoughts.forEach((thought, index) => {
      if (thought.at !== undefined && thought.at <= step.startedAt!) target = phases[index];
    });
    target.steps.push(step);
  }
  return [before, ...phases, untimed].filter((phase) => phase.text || phase.steps.length > 0);
}

export function summarizeAssistantProcess(content: unknown, options: { running?: boolean } = {}): AssistantProcessSummary {
  const skills: AssistantProcessSkill[] = [];
  const thoughts: string[] = [];
  const timedThoughts: TimedThought[] = [];
  const addThought = (text: string, at?: number) => {
    thoughts.push(text);
    timedThoughts.push({ text, at });
  };
  const localParts: UnknownRecord[] = [];
  const localTraceTimes = new Map<string, number>();
  const steps: AssistantProcessStep[] = [];
  const sourceUrls = new Set<string>();
  const sources: Array<{ url: string; title: string }> = [];
  let thinking = false;
  let hasError = false;
  let seq = 0;

  const parts = Array.isArray(content) ? content : [];
  for (const part of parts) {
    const item = asRecord(part);
    if (!item) continue;
    const type = asText(item.type);
    const name = asText(item.name);

    if (type === "source") {
      const url = asText(item.url);
      if (url && !sourceUrls.has(url)) {
        sourceUrls.add(url);
        sources.push({ url, title: asText(item.title) });
      }
      continue;
    }

    if (type === "reasoning") {
      const text = asText(item.text);
      if (text) addThought(text);
      continue;
    }

    if (isLocalToolPart(item)) {
      localParts.push(item);
      continue;
    }

    if (type !== "data" || !SUMMARIZED_PROCESS_PART_NAMES.has(name)) continue;
    const data = asRecord(item.data) || {};

    if (name === "codex_instruction_reads") {
      const reads = Array.isArray(data.reads) ? data.reads : [];
      reads.forEach((read, index) => {
        const entry = asRecord(read);
        const readName = asText(entry?.name);
        const kind = entry?.kind === "capability" ? "capability" : entry?.kind === "skill" ? "skill" : "";
        if (!readName || !kind) return;
        if (skills.some((skill) => skill.name === readName && skill.kind === kind)) return;
        skills.push({ id: asText(entry?.id) || `instruction-read-${index + 1}`, name: readName, kind });
      });
      continue;
    }

    if (name === "codex_commentary") {
      if (data.status === "streaming") thinking = true;
      const entries = Array.isArray(data.entries) ? data.entries : [];
      let added = 0;
      for (const rawEntry of entries) {
        const entry = asRecord(rawEntry);
        if (!entry) continue;
        if (entry.status === "streaming") thinking = true;
        const lines = Array.isArray(entry.lines) ? entry.lines.map(asText).filter(Boolean) : [];
        const text = asText(entry.text);
        const at = asTime(entry.last_event_at);
        // Live `lines` break wherever the stream paused, so the full text reads better.
        if (text) {
          addThought(text, at);
          added += 1;
        } else {
          lines.forEach((line) => addThought(line, at));
          added += lines.length;
        }
      }
      if (added === 0) {
        const lines = Array.isArray(data.lines) ? data.lines.map(asText).filter(Boolean) : [];
        const text = asText(data.text);
        if (lines.length > 0) lines.forEach((line) => addThought(line));
        else if (text) addThought(text);
      }
      continue;
    }

    if (name === "codex_trace_batch") {
      const rows = Array.isArray(data.rows) ? data.rows : [];
      for (const rawRow of rows) {
        const row = asRecord(rawRow);
        if (!row) continue;
        const kind = asKind(row.kind);
        if (kind === "error") hasError = true;
        const title = asText(row.title);
        if (!title) continue;
        const at = asTime(row.at_ms) ?? asTime(row.at);
        const detail = asText(row.detail);
        if (LOCAL_TRACE_DETAIL.test(detail)) {
          const callId = asText(row.id).replace(/-tool$/, "");
          if (at !== undefined && !localTraceTimes.has(callId)) localTraceTimes.set(callId, at);
          continue;
        }
        pushStep(steps, { id: asText(row.id) || `step-${++seq}`, kind, title, detail, at });
      }
      continue;
    }

    if (name === "codex_process") {
      const kind = asKind(data.kind);
      if (kind === "error") hasError = true;
      const title = asText(data.title);
      if (!title) continue;
      pushStep(steps, { id: `process-${++seq}`, kind, title, detail: asText(data.detail), at: asTime(data.at) });
    }
  }

  for (const part of localParts) {
    const startedAt = asTime(part.started_at) ?? localTraceTimes.get(asText(part.toolCallId));
    const step = localStep(part, startedAt, options.running === true);
    if (step) steps.push(step);
  }
  if (steps.every((step) => step.startedAt !== undefined)) steps.sort((left, right) => left.startedAt! - right.startedAt!);

  const phases = buildPhases(timedThoughts, steps);
  if (options.running) {
    // A step whose finish was never reported must not keep spinning after the assistant moved on.
    for (const phase of phases.slice(0, -1)) {
      for (const step of phase.steps) if (step.status === "running") step.status = "done";
    }
  }

  // Once the run is over nothing is still "running".
  if (!options.running) {
    for (const step of steps) if (step.status === "running") step.status = "done";
  }

  const counts = countProcessSteps(steps);

  const times = steps.flatMap((step) => [step.startedAt, step.endedAt]).filter((value): value is number => typeof value === "number");
  const durationMs = times.length >= 2 ? Math.max(...times) - Math.min(...times) : undefined;

  return {
    skills,
    thoughts,
    steps,
    phases,
    devices: [...new Set(steps.flatMap((step) => step.local?.deviceName ?? []))],
    counts,
    sourceCount: sourceUrls.size,
    sources,
    durationMs: durationMs && durationMs > 0 ? durationMs : undefined,
    lastStepAt: times.length > 0 ? Math.max(...times) : undefined,
    thinking,
    hasError,
    hasProcess: skills.length > 0 || thoughts.length > 0 || steps.length > 0
  };
}
