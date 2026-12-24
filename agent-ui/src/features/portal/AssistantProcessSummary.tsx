import { type ComponentProps, type FC, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type ThreadMessage } from "@assistant-ui/react";
import { AlertCircleIcon, BrainIcon, CheckIcon, ChevronDownIcon, CirclePauseIcon, PackageIcon, SparklesIcon } from "lucide-react";
import { useAuiState } from "@assistant-ui/store";
import { Popover } from "antd";
import { ArtifactFileList } from "../artifacts/ArtifactFileList";
import { type PortalLocale, type PortalMessageKey, usePortalI18n } from "./i18n";
import {
  type AssistantProcessCategory,
  type AssistantProcessPhase,
  type AssistantProcessSkill,
  type AssistantProcessStep,
  type AssistantProcessSummary,
  countProcessSteps,
  summarizeAssistantProcess,
  SUMMARIZED_PROCESS_PART_NAMES
} from "./assistant-process-summary";
import { answerDurationMs, answerOutcome, isStoppedPlaceholder, questionAskedAt } from "./answer-outcome";
import { InlineRichText } from "./InlineRichText";
import { isLocalToolPart } from "./workbench/local-tool-parts";
import { asRecord, shorten } from "./portal-value-utils";
import { type RuntimeSkillOption } from "./portal-types";
import { coerceDate, type PortalTranslate } from "./portal-formatting";
import { ProcessTracePreferencesContext, SkillComposerContext } from "./portal-contexts";

export const ReasoningPart: FC<any> = ({ text }) => {
  const value = typeof text === "string" ? text.trim() : "";
  if (!value) return null;
  return <SummarizedProcessPart reasoningText={text} />;
};

export const PROCESS_STEP_TITLE_ZH: Record<string, string> = {
  "Running workspace operation": "正在执行工作区操作",
  "Workspace operation completed": "工作区操作完成",
  "Processing step": "处理步骤",
  "Reasoning summary": "推理摘要",
  "Tool step completed": "工具步骤完成",
  "Waiting before continuing": "等待后继续",
  "Review mode updated": "更新审阅状态"
};

export function isSummarizedProcessContentPart(part: unknown): boolean {
  const item = asRecord(part);
  if (!item) return false;
  if (item.type === "reasoning") return typeof item.text === "string" && item.text.trim().length > 0;
  if (isLocalToolPart(item)) return true;
  return item.type === "data" && typeof item.name === "string" && SUMMARIZED_PROCESS_PART_NAMES.has(item.name);
}

/** File cards produced by the live run fade in with a "just generated" badge. */
export const MessageArtifactFileList: FC<ComponentProps<typeof ArtifactFileList>> = (props) => {
  const running = useAuiState((s) => (s.message as { status?: { type?: string } }).status?.type === "running");
  return <ArtifactFileList {...props} fresh={running} />;
};

/** Shown only on turns where Codex actually looked something up in the user's memory. */
export const MemoryContextChip: FC<{ data?: unknown }> = ({ data }) => {
  const { t } = usePortalI18n();
  // Older turns stored `item_count` for "memory available", which said nothing about the answer.
  if (asRecord(data)?.used !== true) return null;
  return (
    <div className="assistant-memory-chip" role="note">
      <BrainIcon size={14} aria-hidden="true" />
      <span title={t("memory.usedDetail")}>{t("memory.used")}</span>
    </div>
  );
};

/** Skill tags pinned above the answer; clicking one reveals what the skill does. */
export const AssistantSkillTags: FC<{ skills: AssistantProcessSkill[]; onShowSteps?: () => void }> = ({ skills, onShowSteps }) => {
  const { t } = usePortalI18n();
  const { availableSkills, automaticSkills } = useContext(SkillComposerContext);
  if (skills.length === 0) return null;
  const find = (name: string) => {
    const key = name.trim().toLowerCase();
    const match = (skill: RuntimeSkillOption) =>
      [skill.name, skill.label, skill.id, skill.presentation?.displayName].some((value) => value?.trim().toLowerCase() === key);
    const automatic = automaticSkills.find(match);
    return { skill: automatic ?? availableSkills.find(match), automatic: Boolean(automatic) };
  };
  return (
    <div className="assistant-skill-tags" role="group" aria-label={t("skillTag.used")}>
      {skills.map((item) => {
        const { skill, automatic } = find(item.name);
        const displayName = skill?.presentation?.displayName || item.name;
        const steps = skill?.presentation?.usageSteps ?? [];
        const content = (
          <div className="assistant-skill-tag-popover">
            <strong>{displayName}</strong>
            {skill?.presentation?.summary ? <p>{skill.presentation.summary}</p> : null}
            {steps.length ? (
              <>
                <span className="assistant-skill-tag-popover-label">{t("skillTag.steps")}</span>
                <ol>
                  {steps.map((step, index) => (
                    <li key={`${index}-${step.slice(0, 12)}`}>{step}</li>
                  ))}
                </ol>
              </>
            ) : null}
            {skill ? <small>{automatic ? t("skillTag.automatic") : t("skillTag.selected")}</small> : null}
          </div>
        );
        return (
          <Popover key={item.id} content={content} trigger="click" placement="bottomLeft" onOpenChange={(open) => open && !steps.length && onShowSteps?.()}>
            <button type="button" className={`assistant-skill-tag is-${item.kind}`}>
              <span className="assistant-skill-tag-icon" aria-hidden="true">
                {item.kind === "capability" ? <SparklesIcon size={13} /> : <PackageIcon size={13} />}
              </span>
              <span className="assistant-skill-tag-kind">{t("skillTag.used")}</span>
              <span className="assistant-skill-tag-name">{displayName}</span>
            </button>
          </Popover>
        );
      })}
    </div>
  );
};

/**
 * Commentary, trace, process, local computer and "instructions read" parts are folded into one
 * summary line. Only the first such part of a message renders it; the rest render nothing.
 */
export const SummarizedProcessPart: FC<{ data?: unknown; reasoningText?: string; toolCallId?: string }> = ({ data, reasoningText, toolCallId }) => {
  const isFirst = useAuiState((s) => {
    const content = s.message.content as readonly unknown[];
    const first = asRecord(content.find(isSummarizedProcessContentPart));
    if (!first) return false;
    if (reasoningText !== undefined) return first.type === "reasoning" && first.text === reasoningText;
    if (toolCallId !== undefined) return first.type === "tool-call" && first.toolCallId === toolCallId;
    return first.type === "data" && first.data === data;
  });
  return isFirst ? <AssistantProcessSummaryBlock /> : null;
};

export function useNowTicker(enabled: boolean, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [enabled, intervalMs]);
  return now;
}

export function sourceHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function formatProcessDuration(ms: number, t: PortalTranslate): string {
  const totalSeconds = Math.max(1, Math.round(ms / 1000));
  if (totalSeconds < 60) return t("process.seconds", { seconds: totalSeconds });
  return t("process.minutes", { minutes: Math.floor(totalSeconds / 60), seconds: totalSeconds % 60 });
}

export const PROCESS_CATEGORY_KEYS: Record<AssistantProcessCategory, { done: PortalMessageKey; running: PortalMessageKey; count?: PortalMessageKey }> = {
  search: { done: "process.step.search", running: "process.step.searchRunning", count: "process.count.search" },
  command: { done: "process.step.command", running: "process.step.commandRunning", count: "process.count.command" },
  tool: { done: "process.step.tool", running: "process.step.toolRunning", count: "process.count.tool" },
  "image-generate": { done: "process.step.imageGenerate", running: "process.step.imageGenerateRunning", count: "process.count.imageGenerate" },
  "image-inspect": { done: "process.step.imageInspect", running: "process.step.imageInspectRunning", count: "process.count.imageInspect" },
  plan: { done: "process.step.plan", running: "process.step.planRunning", count: "process.count.plan" },
  files: { done: "process.step.files", running: "process.step.filesRunning", count: "process.count.files" },
  agent: { done: "process.step.agent", running: "process.step.agentRunning", count: "process.count.agent" },
  context: { done: "process.step.context", running: "process.step.contextRunning", count: "process.count.context" },
  "local-read": { done: "localTool.read", running: "localTool.read", count: "process.count.localRead" },
  "local-write": { done: "localTool.write", running: "localTool.write", count: "process.count.localWrite" },
  "local-open": { done: "localTool.open", running: "localTool.open", count: "process.count.localOpen" },
  other: { done: "process.stepCount", running: "process.stepCount" }
};

const LOCAL_OPERATION_KEYS: Record<string, PortalMessageKey> = {
  workspace_info: "localTool.workspaceInfo",
  read: "localTool.read",
  list: "localTool.list",
  write: "localTool.write",
  edit: "localTool.edit",
  mkdir: "localTool.mkdir",
  move: "localTool.move",
  delete: "localTool.delete",
  exec: "localTool.exec",
  process: "localTool.process",
  open: "localTool.open"
};

export function processStepLabel(step: AssistantProcessStep, t: PortalTranslate, locale: PortalLocale): { action: string; subject?: string } {
  if (step.local) {
    const action = t(LOCAL_OPERATION_KEYS[step.local.op] ?? "localTool.task");
    if (step.status === "error") return { action: t("process.step.localIncomplete", { action }), subject: step.subject };
    return { action: step.status === "running" ? t("process.step.localRunning", { action }) : action, subject: step.subject };
  }
  if (step.status === "error") return { action: t("process.step.error") };
  if (step.category === "other") {
    const title = locale === "zh-CN" ? PROCESS_STEP_TITLE_ZH[step.title] || step.title : step.title;
    return { action: title };
  }
  const keys = PROCESS_CATEGORY_KEYS[step.category];
  return { action: t(step.status === "running" ? keys.running : keys.done), subject: step.subject };
}

export function processCountSegments(counts: AssistantProcessSummary["counts"], t: PortalTranslate): string[] {
  const segments: string[] = [];
  const order: AssistantProcessCategory[] = ["search", "tool", "command", "local-read", "local-write", "local-open", "image-generate", "image-inspect", "files", "agent", "plan", "context"];
  for (const category of order) {
    const count = counts[category];
    const key = PROCESS_CATEGORY_KEYS[category].count;
    if (count && key) segments.push(t(key, { count }));
  }
  const other = counts.other;
  if (other) segments.push(t(other === 1 ? "process.stepCount" : "process.stepCountPlural", { count: other }));
  return segments;
}

export function processSummarySegments(summary: AssistantProcessSummary, t: PortalTranslate): string[] {
  const segments = processCountSegments(summary.counts, t);
  if (summary.devices.length > 0) segments.push(t("process.onDevice", { device: summary.devices.join(", ") }));
  if (summary.sourceCount > 0) segments.push(t("process.sources", { count: summary.sourceCount }));
  return segments;
}

export const ProcessStepRow: FC<{ step: AssistantProcessStep; showRawDetail: boolean; live?: boolean }> = ({ step, showRawDetail, live }) => {
  const { locale, t } = usePortalI18n();
  const label = processStepLabel(step, t, locale);
  const running = step.status === "running";
  const rawDetail = showRawDetail && step.detail && step.category !== "search" ? step.detail : "";
  const text = (
    <span className="assistant-process-step-text">
      <span className={running && live ? "assistant-process-step-action is-live" : "assistant-process-step-action"}>{label.action}</span>
      {label.subject ? <span className="assistant-process-step-subject">{label.subject}</span> : null}
    </span>
  );
  return (
    <li className={`assistant-process-step is-${step.status}`}>
      <span className="assistant-process-step-icon" aria-hidden="true">
        {step.status === "done" ? <CheckIcon size={13} strokeWidth={2.6} /> : step.status === "error" ? <AlertCircleIcon size={13} /> : <span className="assistant-process-step-pulse" />}
      </span>
      {rawDetail ? (
        <details className="assistant-process-step-raw">
          <summary>{text}</summary>
          <pre>{shorten(rawDetail, 1600)}</pre>
        </details>
      ) : (
        text
      )}
    </li>
  );
};

/** What was done after one update: a single step as is, several as one count line that opens. */
const ProcessPhaseSteps: FC<{ steps: AssistantProcessStep[]; showRawDetail: boolean; live?: boolean }> = ({ steps, showRawDetail, live }) => {
  const { t } = usePortalI18n();
  const [open, setOpen] = useState(false);
  const finished = steps.filter((step) => step.status !== "running");
  const running = steps.filter((step) => step.status === "running");
  const failedCount = finished.filter((step) => step.status === "error").length;
  return (
    <div className="assistant-process-phase-steps">
      {finished.length > 1 ? (
        <button type="button" className="assistant-process-phase-toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          <span className="assistant-process-step-icon" aria-hidden="true"><CheckIcon size={13} strokeWidth={2.6} /></span>
          <span className="assistant-process-phase-count">
            {[
              ...processCountSegments(countProcessSteps(finished), t),
              ...(failedCount ? [t("process.count.incomplete", { count: failedCount })] : [])
            ].join(" · ")}
          </span>
          <ChevronDownIcon size={13} className="assistant-process-summary-chevron" aria-hidden="true" />
        </button>
      ) : null}
      {finished.length === 1 || (open && finished.length > 0) ? (
        <ol className={`assistant-process-steps${finished.length > 1 ? " is-nested" : ""}`}>
          {finished.map((step) => <ProcessStepRow key={step.id} step={step} showRawDetail={showRawDetail} />)}
        </ol>
      ) : null}
      {running.length > 0 ? (
        <ol className="assistant-process-steps">
          {running.map((step) => <ProcessStepRow key={step.id} step={step} showRawDetail={showRawDetail} live={live} />)}
        </ol>
      ) : null}
    </div>
  );
};

/** Every update stays visible in order, each followed by its own steps, so the newest progress is always last. */
export const ProcessPhases: FC<{ phases: AssistantProcessPhase[]; showRawDetail: boolean; live?: boolean }> = ({ phases, showRawDetail, live }) =>
  phases.length > 0 ? (
    <ol className="assistant-process-phases">
      {phases.map((phase) => (
        <li key={phase.id} className="assistant-process-phase">
          {phase.text ? <p className="assistant-process-phase-text"><InlineRichText text={phase.text} /></p> : null}
          {phase.steps.length > 0 ? <ProcessPhaseSteps steps={phase.steps} showRawDetail={showRawDetail} live={live} /> : null}
        </li>
      ))}
    </ol>
  ) : null;

/** Before the answer starts: every update so far with its steps, the current step last. */
export const AssistantWorkingPanel: FC<{ summary: AssistantProcessSummary; startedAt?: number }> = ({ summary, startedAt }) => {
  const { t } = usePortalI18n();
  const { showRawDetail } = useContext(ProcessTracePreferencesContext);
  const now = useNowTicker(true);
  const elapsedMs = startedAt ? now - startedAt : 0;
  const meta: string[] = [];
  if (summary.devices.length > 0) meta.push(t("process.onDevice", { device: summary.devices.join(", ") }));
  if (summary.sourceCount > 0) meta.push(t("process.sources", { count: summary.sourceCount }));
  if (elapsedMs >= 10_000) meta.push(t("process.live.elapsed", { duration: formatProcessDuration(elapsedMs, t) }));
  const hasRunningStep = summary.steps.some((step) => step.status === "running");

  return (
    <div className="assistant-process-working" role="status" aria-live="polite">
      <AssistantSkillTags skills={summary.skills} />
      <ProcessPhases phases={summary.phases} showRawDetail={showRawDetail} live />
      {!hasRunningStep ? (
        <span className="assistant-process-step-action is-live">{t("trace.thinking")}</span>
      ) : null}
      {meta.length > 0 || elapsedMs >= 60_000 ? (
        <div className="assistant-process-meta">
          {meta.join(" · ")}
          {elapsedMs >= 60_000 ? <span className="assistant-process-slow">{t("process.live.slow")}</span> : null}
        </div>
      ) : null}
    </div>
  );
};

export const AssistantProcessSummaryBlock: FC = () => {
  const { t } = usePortalI18n();
  const content = useAuiState((s) => s.message.content);
  const isRunning = useAuiState((s) => (s.message as { status?: { type?: string } }).status?.type === "running");
  const outcome = useAuiState((s) => answerOutcome(s.message));
  const askedAt = useAuiState((s) => questionAskedAt(s.thread.messages, s.message.id));
  const createdAt = useAuiState((s) => (s.message as ThreadMessage & { createdAt?: unknown }).createdAt);
  const wasRunningRef = useRef(isRunning);
  const [finishedAt, setFinishedAt] = useState<number>();
  useEffect(() => {
    if (wasRunningRef.current && !isRunning) setFinishedAt(Date.now());
    wasRunningRef.current = isRunning;
  }, [isRunning]);
  const { showRawDetail, collapseOnDone } = useContext(ProcessTracePreferencesContext);
  const summary = useMemo(() => summarizeAssistantProcess(content, { running: isRunning }), [content, isRunning]);
  const hasAnswerText = useMemo(
    () =>
      (content as readonly unknown[]).some((part) => {
        const item = asRecord(part);
        return item?.type === "text" && typeof item.text === "string" && item.text.trim().length > 0 && !isStoppedPlaceholder(item.text);
      }),
    [content]
  );
  const [open, setOpen] = useState(() => !collapseOnDone);
  const startedAt = useMemo(() => coerceDate(createdAt)?.getTime(), [createdAt]);

  if (!summary.hasProcess) return null;
  if (isRunning && !hasAnswerText) return <AssistantWorkingPanel summary={summary} startedAt={startedAt} />;

  const segments = processSummarySegments(summary, t);
  if (isRunning) {
    if (summary.durationMs) segments.push(t("process.duration", { duration: formatProcessDuration(summary.durationMs, t) }));
  } else {
    const durationMs = answerDurationMs({ askedAt, finishedAt: [finishedAt, startedAt, summary.lastStepAt], stepsMs: summary.durationMs });
    const duration = durationMs ? formatProcessDuration(durationMs, t) : "";
    if (outcome === "stopped") segments.unshift(duration ? t("process.stoppedIn", { duration }) : t("process.stopped"));
    else if (outcome === "failed") segments.unshift(duration ? t("process.failedIn", { duration }) : t("process.failed"));
    else if (duration) segments.unshift(t("process.completedIn", { duration }));
  }
  return (
    <>
    <AssistantSkillTags skills={summary.skills} onShowSteps={() => setOpen(true)} />
    <div className={`assistant-process-summary${open ? " is-open" : ""}${isRunning ? " is-running" : ""}${outcome === "stopped" || outcome === "failed" ? ` is-${outcome}` : ""}`}>
      <button
        type="button"
        className="assistant-process-summary-toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="assistant-process-summary-icon" aria-hidden="true">
          {isRunning ? (
            <span className="assistant-process-step-pulse" />
          ) : outcome === "stopped" ? (
            <CirclePauseIcon size={15} />
          ) : outcome === "failed" ? (
            <AlertCircleIcon size={15} />
          ) : (
            <CheckIcon size={15} strokeWidth={2.6} />
          )}
        </span>
        <span className="assistant-process-summary-text">
          {segments.map((segment) => (
            <span key={segment} className="assistant-process-summary-segment">{segment}</span>
          ))}
          {segments.length === 0 ? (
            <span className="assistant-process-summary-segment">{t("process.thoughtOnly")}</span>
          ) : null}
        </span>
        <ChevronDownIcon size={14} className="assistant-process-summary-chevron" aria-hidden="true" />
      </button>
      {open ? (
        <div className="assistant-process-details">
          <ProcessPhases phases={summary.phases} showRawDetail={showRawDetail} live={isRunning} />
          {summary.sources.length > 0 ? (
            <div className="assistant-process-sources">
              {summary.sources.map((source) => (
                <a key={source.url} className="assistant-process-source" href={source.url} target="_blank" rel="noreferrer" title={source.url}>
                  {source.title || sourceHostname(source.url)}
                </a>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
    </>
  );
};

export const SourcePart: FC<any> = ({ url, title }) => {
  const { t } = usePortalI18n();
  // With a process summary, sources are listed inside it instead of as a long link list.
  const hasProcessSummary = useAuiState((s) => (s.message.content as readonly unknown[]).some(isSummarizedProcessContentPart));
  const link = typeof url === "string" ? url.trim() : "";
  if (!link || hasProcessSummary) return null;
  const label = typeof title === "string" && title.trim() ? title.trim() : link;
  return (
    <p className="process-source">
      <a href={link} target="_blank" rel="noreferrer">
        {t("thread.source", { label })}
      </a>
    </p>
  );
};
