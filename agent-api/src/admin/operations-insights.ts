import type { DepartmentRecord } from "../persistence/department-repository.js";
import type { OrganizationRecord } from "../persistence/organization-repository.js";
import type { SessionInsightRef } from "../persistence/session-repository.js";
import type { AuthenticatedUser } from "../persistence/user-repository.js";
import type { UsageEventRecord } from "../persistence/usage-event-repository.js";
import type { CodexQuotaSnapshotRecord } from "../persistence/codex-quota-snapshot-repository.js";
import { usageCacheShare, usageTotalTokens } from "../operations/usage-metrics.js";
import { DEFAULT_CODEX_QUOTA_SNAPSHOT_INTERVAL_MS } from "../operations/codex-quota-snapshot-service.js";
import { CODEX_BACKGROUND_FEATURE_TYPE } from "../operations/codex-background-usage.js";
import { USAGE_RESULT_CANCELLED, USAGE_RESULT_CLIENT_DISCONNECTED, isUsageFailure } from "../operations/usage-result-status.js";

export type OperationsInsightsFilters = {
  days: number;
  timeZone: string;
  organizationId?: string;
  model?: string;
  path?: string;
  entry?: string;
  query?: string;
  sessionPage: number;
  sessionPageSize: number;
  sessionSortKey?: OperationsInsightsSessionSortKey;
  sessionSortDirection?: SortDirection;
};

export type SortDirection = "asc" | "desc";
export type OperationsInsightsSessionSortKey =
  | "sessionId"
  | "userName"
  | "model"
  | "entryLabel"
  | "pathLabel"
  | "requestCount"
  | "inputTokens"
  | "cachedInputTokens"
  | "cacheWriteTokens"
  | "outputTokens"
  | "totalTokens"
  | "estimatedCost"
  | "internalCost"
  | "lastActiveAt";

export type OperationsInsightsSummary = {
  totalOrganizations: number;
  totalUsers: number;
  totalSessions: number;
  totalRequests: number;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCost: string;
  internalCost: string;
  incompleteCostRequestCount: number;
  /** Business requests by outcome; user-stopped and caller-disconnected turns are neither successes nor failures. */
  successfulRequestCount: number;
  failedRequestCount: number;
  cancelledRequestCount: number;
  /** External systems that closed the connection before the answer was ready. */
  callerDisconnectedRequestCount: number;
  /** success / (success + failed); user cancellations and caller disconnects are excluded. */
  successRate: number;
  /** Answers delayed because the model service rejected requests and Codex waited to retry (admin only). */
  upstreamWaitedRequestCount: number;
  upstreamWaitCount: number;
  upstreamWaitTotalMs: number;
  avgRequestsPerSession: number;
  avgTokensPerSession: number;
  avgInternalCostPerSession: string;
  avgTokensPerRequest: number;
  avgInternalCostPerRequest: string;
  cacheShare: number;
};

export type OperationsInsightsSecurityReviewSummary = {
  reviewJobCount: number;
  successfulReviewCount: number;
  recoveredReviewCount: number;
  unsuccessfulReviewCount: number;
  failedAttemptCount: number;
  affectedThreadCount: number;
  affectedUserCount: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCost: string;
  internalCost: string;
};

export type OperationsInsightsTrendPoint = {
  day: string;
  organizationCount: number;
  userCount: number;
  sessionCount: number;
  requestCount: number;
  totalTokens: number;
  estimatedCost: string;
  internalCost: string;
  successfulRequestCount: number;
  failedRequestCount: number;
  cancelledRequestCount: number;
  /** External systems that closed the connection before the answer was ready. */
  callerDisconnectedRequestCount: number;
  /** success / (success + failed); null on days with no finished answers. */
  successRate: number | null;
  cacheShare: number;
  quotaUsedPercent: number | null;
  quotaDeltaPercent: number | null;
  quotaResetAt: string | null;
  quotaResetEarly: boolean;
};

export type OperationsInsightsBreakdownRow = {
  key: string;
  label: string;
  organizationCount: number;
  userCount: number;
  sessionCount: number;
  requestCount: number;
  totalTokens: number;
  estimatedCost: string;
  internalCost: string;
  shareOfInternalCost: number;
};

export type OperationsInsightsOrganizationRow = {
  organizationId: string;
  organizationName: string;
  organizationSlug?: string;
  organizationType?: string;
  userCount: number;
  sessionCount: number;
  requestCount: number;
  totalTokens: number;
  estimatedCost: string;
  internalCost: string;
  avgTokensPerSession: number;
  avgInternalCostPerSession: string;
  cacheShare: number;
  topModel: string;
  topPath: string;
  lastActiveAt: string;
};

export type OperationsInsightsUserRow = {
  userId: string;
  userName: string;
  userEmail?: string;
  organizationId?: string;
  organizationName?: string;
  departmentName?: string;
  sessionCount: number;
  requestCount: number;
  totalTokens: number;
  estimatedCost: string;
  internalCost: string;
  avgTokensPerSession: number;
  avgInternalCostPerSession: string;
  cacheShare: number;
  topModel: string;
  topPath: string;
  lastActiveAt: string;
};

export type OperationsInsightsSessionRow = {
  sessionId: string;
  threadId?: string;
  organizationId?: string;
  organizationName?: string;
  userId?: string;
  userName: string;
  userEmail?: string;
  departmentName?: string;
  model: string;
  entryLabel: string;
  pathKey: string;
  pathLabel: string;
  requestCount: number;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCost: string;
  internalCost: string;
  avgTokensPerRequest: number;
  cacheShare: number;
  /** Times answers in this session waited on the model service (capacity / rate limit retries). */
  upstreamWaitCount: number;
  firstActiveAt: string;
  lastActiveAt: string;
};

export type OperationsInsightsResponse = {
  filters: OperationsInsightsFilters;
  window: {
    from: string;
    to: string;
    timeZone: string;
  };
  options: {
    organizations: Array<{ value: string; label: string }>;
    models: Array<{ value: string; label: string }>;
    paths: Array<{ value: string; label: string }>;
    entries: Array<{ value: string; label: string }>;
  };
  summary: OperationsInsightsSummary;
  securityReview: OperationsInsightsSecurityReviewSummary;
  trends: OperationsInsightsTrendPoint[];
  breakdowns: {
    paths: OperationsInsightsBreakdownRow[];
    models: OperationsInsightsBreakdownRow[];
    entries: OperationsInsightsBreakdownRow[];
  };
  organizations: OperationsInsightsOrganizationRow[];
  users: OperationsInsightsUserRow[];
  sessions: {
    items: OperationsInsightsSessionRow[];
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
};

export type BuildOperationsInsightsInput = {
  usageEvents: UsageEventRecord[];
  sessionsById: Map<string, SessionInsightRef>;
  organizationsById: Map<string, OrganizationRecord>;
  usersById: Map<string, AuthenticatedUser>;
  departmentsById: Map<string, DepartmentRecord | null>;
  filters: OperationsInsightsFilters;
  quotaSnapshots?: CodexQuotaSnapshotRecord[];
  quotaSnapshotIntervalMs?: number;
  now?: Date;
};

type LabeledEntity = {
  key: string;
  label: string;
};

type NormalizedEvent = {
  id: string;
  featureType: string;
  reviewId?: string;
  createdAt: string;
  createdAtMs: number;
  day: string;
  organizationId?: string;
  organizationName?: string;
  organizationSlug?: string;
  organizationType?: string;
  userId?: string;
  userName: string;
  userEmail?: string;
  departmentId?: string;
  departmentName?: string;
  sessionId: string;
  /** False for events that are not a user question (Codex background memory work); they still add tokens and cost. */
  countsAsRequest: boolean;
  /** False when sessionId is only the per-event fallback of a background event, so it must not count as a session. */
  hasSession: boolean;
  threadId?: string;
  model: string;
  entryKey: string;
  entryLabel: string;
  pathKey: string;
  pathLabel: string;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCost: number;
  internalCost: number;
  incompleteCost: boolean;
  upstreamWaitCount: number;
  upstreamWaitMs: number;
  resultStatus: string;
};

type AggregateState = {
  requestCount: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCost: number;
  internalCost: number;
  sessionIds: Set<string>;
  userIds: Set<string>;
  organizationIds: Set<string>;
};

type SessionAggregateState = {
  sessionId: string;
  threadId?: string;
  organizationId?: string;
  organizationName?: string;
  userId?: string;
  userName: string;
  userEmail?: string;
  departmentName?: string;
  model: string;
  entryKey: string;
  entryLabel: string;
  pathKey: string;
  pathLabel: string;
  requestCount: number;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCost: number;
  internalCost: number;
  upstreamWaitCount: number;
  firstActiveAt: string;
  firstActiveAtMs: number;
  lastActiveAt: string;
  lastActiveAtMs: number;
};

type OrganizationAggregateState = {
  organizationId: string;
  organizationName: string;
  organizationSlug?: string;
  organizationType?: string;
  requestCount: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCost: number;
  internalCost: number;
  sessionIds: Set<string>;
  userIds: Set<string>;
  lastActiveAt: string;
  lastActiveAtMs: number;
  modelCounts: Map<string, number>;
  pathCounts: Map<string, number>;
};

type UserAggregateState = {
  userId: string;
  userName: string;
  userEmail?: string;
  organizationId?: string;
  organizationName?: string;
  departmentName?: string;
  requestCount: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCost: number;
  internalCost: number;
  sessionIds: Set<string>;
  lastActiveAt: string;
  lastActiveAtMs: number;
  modelCounts: Map<string, number>;
  pathCounts: Map<string, number>;
};

function trimOrUndefined(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function hasIncompleteCost(metadata: unknown): boolean {
  const costProfile = asRecord(asRecord(metadata)?._costProfile);
  return costProfile?.costCompleteness === "partial_missing_cache_write_tokens" ||
    asRecord(asRecord(metadata)?._usageAccounting)?.status === "pending_reconciliation";
}

function toNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function formatDecimal(value: number): string {
  return Number.isFinite(value) ? value.toFixed(6) : "0.000000";
}

function formatRatio(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Number(value.toFixed(4));
}

function formatAverage(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Number(value.toFixed(2));
}

function compareText(left: string | undefined, right: string | undefined): number {
  return (left || "").localeCompare(right || "", "zh-CN", { numeric: true, sensitivity: "base" });
}

function compareSessionRows(
  left: OperationsInsightsSessionRow,
  right: OperationsInsightsSessionRow,
  key: OperationsInsightsSessionSortKey,
  direction: SortDirection
): number {
  let ranked = 0;
  switch (key) {
    case "sessionId":
      ranked = compareText(left.sessionId, right.sessionId);
      break;
    case "userName":
      ranked = compareText(`${left.userName} ${left.organizationName || ""}`, `${right.userName} ${right.organizationName || ""}`);
      break;
    case "model":
      ranked = compareText(left.model, right.model);
      break;
    case "entryLabel":
      ranked = compareText(left.entryLabel, right.entryLabel);
      break;
    case "pathLabel":
      ranked = compareText(left.pathLabel, right.pathLabel);
      break;
    case "requestCount":
      ranked = left.requestCount - right.requestCount;
      break;
    case "inputTokens":
      ranked = left.inputTokens - right.inputTokens;
      break;
    case "cachedInputTokens":
      ranked = left.cachedInputTokens - right.cachedInputTokens;
      break;
    case "cacheWriteTokens":
      ranked = left.cacheWriteTokens - right.cacheWriteTokens;
      break;
    case "outputTokens":
      ranked = left.outputTokens - right.outputTokens;
      break;
    case "totalTokens":
      ranked = left.totalTokens - right.totalTokens;
      break;
    case "estimatedCost":
      ranked = toNumber(left.estimatedCost) - toNumber(right.estimatedCost);
      break;
    case "internalCost":
      ranked = toNumber(left.internalCost) - toNumber(right.internalCost);
      break;
    case "lastActiveAt":
      ranked = new Date(left.lastActiveAt).getTime() - new Date(right.lastActiveAt).getTime();
      break;
  }

  const sorted = direction === "asc" ? ranked : -ranked;
  return (
    sorted ||
    new Date(right.lastActiveAt).getTime() - new Date(left.lastActiveAt).getTime() ||
    compareText(left.sessionId, right.sessionId)
  );
}

function toIsoString(value: string | Date): string {
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return new Date().toISOString();
  return parsed.toISOString();
}

// Building an Intl.DateTimeFormat costs far more than formatting with one, and this runs once per usage event.
const dayFormatters = new Map<string, Intl.DateTimeFormat>();

function dayFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = dayFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    });
    // Time zones come from request input; keep the cache bounded.
    if (dayFormatters.size >= 100) dayFormatters.clear();
    dayFormatters.set(timeZone, formatter);
  }
  return formatter;
}

function toDateKeyInTimeZone(value: string | Date, timeZone: string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
  try {
    const formatter = dayFormatter(timeZone);
    const parts = formatter.formatToParts(date);
    const year = parts.find((part) => part.type === "year")?.value ?? "0000";
    const month = parts.find((part) => part.type === "month")?.value ?? "01";
    const day = parts.find((part) => part.type === "day")?.value ?? "01";
    return `${year}-${month}-${day}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function quotaSeriesKey(snapshot: CodexQuotaSnapshotRecord): string {
  const resetAtMs = Date.parse(snapshot.resetAt);
  if (!Number.isFinite(resetAtMs)) return `${snapshot.credentialHash}:${snapshot.resetAt}`;
  // The upstream reset epoch can differ by a few seconds between hourly reads.
  // Minute precision keeps one quota window together without merging real resets.
  const normalizedResetAt = Math.round(resetAtMs / 60_000);
  return `${snapshot.credentialHash}:${normalizedResetAt}`;
}

export type QuotaTrendFields = {
  quotaUsedPercent: number | null;
  quotaDeltaPercent: number | null;
  // Exact old-window expiry, or for an early reset the latest moment it could have happened.
  quotaResetAt: string | null;
  quotaResetEarly: boolean;
};

type QuotaReset = { at: string; early: boolean };

export function buildQuotaTrendFields(
  snapshots: CodexQuotaSnapshotRecord[],
  timeZone: string,
  samplingIntervalMs: number = DEFAULT_CODEX_QUOTA_SNAPSHOT_INTERVAL_MS
): Map<string, QuotaTrendFields> {
  type SnapshotWithDay = { snapshot: CodexQuotaSnapshotRecord; day: string; observedAtMs: number };
  type QuotaSeries = {
    items: SnapshotWithDay[];
    predecessor?: QuotaSeries;
    reset: QuotaReset | null;
  };
  const byDay = new Map<string, SnapshotWithDay[]>();
  const seriesByKey = new Map<string, QuotaSeries>();
  for (const snapshot of snapshots) {
    const observedAtMs = Date.parse(snapshot.observedAt);
    if (!Number.isFinite(observedAtMs)) continue;
    const item = { snapshot, day: toDateKeyInTimeZone(snapshot.observedAt, timeZone), observedAtMs };
    const dayItems = byDay.get(item.day) ?? [];
    dayItems.push(item);
    byDay.set(item.day, dayItems);
    const seriesKey = quotaSeriesKey(snapshot);
    const series = seriesByKey.get(seriesKey) ?? { items: [], reset: null };
    series.items.push(item);
    seriesByKey.set(seriesKey, series);
  }

  const seriesByCredential = new Map<string, QuotaSeries[]>();
  for (const series of seriesByKey.values()) {
    series.items.sort((left, right) => left.observedAtMs - right.observedAtMs);
    const credentialHash = series.items[0].snapshot.credentialHash;
    const list = seriesByCredential.get(credentialHash) ?? [];
    list.push(series);
    seriesByCredential.set(credentialHash, list);
  }
  for (const list of seriesByCredential.values()) {
    list.sort((left, right) => left.items[0].observedAtMs - right.items[0].observedAtMs);
    list.forEach((series, index) => {
      const predecessor = list[index - 1];
      if (!predecessor) return;
      series.predecessor = predecessor;
      series.reset = detectQuotaReset(predecessor.items.at(-1)!, series.items[0]);
    });
  }
  // A reading from the previous day only serves as the baseline when it is the adjacent
  // sample; longer gaps would push earlier usage into this day.
  const maxBaselineGapMs = samplingIntervalMs * 2;

  const result = new Map<string, QuotaTrendFields>();
  for (const [day, items] of byDay) {
    items.sort((left, right) => left.observedAtMs - right.observedAtMs);
    const latest = items.at(-1);
    if (!latest) continue;
    // One quota window may end and another start within the same day, so the
    // daily change sums each window's own consumption instead of only the last one.
    const daySeries = (seriesByCredential.get(latest.snapshot.credentialHash) ?? []).filter((series) =>
      series.items.some((item) => item.day === day)
    );
    let delta = 0;
    let quotaReset: QuotaReset | null = null;
    for (const series of daySeries) {
      const sameDay = series.items.filter((item) => item.day === day);
      const firstOfDay = sameDay[0];
      const lastOfDay = sameDay.at(-1)!;
      const startedToday = series.items[0] === firstOfDay;
      let baseline = firstOfDay.snapshot.usedPercent;
      const predecessorLast = series.predecessor?.items.at(-1);
      if (startedToday && series.reset) {
        quotaReset = series.reset;
        // A fresh window starts from zero, so the first reading already counts, but only when
        // sampling was continuous; after a collection gap that usage belongs to earlier days.
        if (predecessorLast && firstOfDay.observedAtMs - predecessorLast.observedAtMs <= maxBaselineGapMs) {
          baseline = 0;
        }
      } else {
        // An upstream resetsAt shift without a reset keeps counting from the previous window.
        const previous = startedToday
          ? predecessorLast
          : series.items.filter((item) => item.observedAtMs < firstOfDay.observedAtMs).at(-1);
        if (previous && firstOfDay.observedAtMs - previous.observedAtMs <= maxBaselineGapMs) {
          baseline = previous.snapshot.usedPercent;
        }
      }
      delta += Math.max(0, lastOfDay.snapshot.usedPercent - baseline);
    }
    result.set(day, {
      quotaUsedPercent: latest.snapshot.usedPercent,
      quotaDeltaPercent: daySeries.length > 0 ? delta : null,
      quotaResetAt: quotaReset?.at ?? null,
      quotaResetEarly: quotaReset?.early ?? false
    });
  }
  return result;
}

// Reset facts come from the upstream rate limit (resetsAt / windowDurationMins / usedPercent),
// so policy changes such as early resets or a different window length need no code change.
// Upstream starts a window lazily: until the first request after a reset, every read reports
// resetsAt = now + window, so consecutive untouched windows are one idle window, not resets.
function detectQuotaReset(
  previous: { snapshot: CodexQuotaSnapshotRecord; observedAtMs: number },
  next: { snapshot: CodexQuotaSnapshotRecord; observedAtMs: number }
): QuotaReset | null {
  const windowStartedAt = quotaWindowStartedAt(next.snapshot);
  const windowStartedAtMs = windowStartedAt ? Date.parse(windowStartedAt) : Number.NaN;
  // Allow the same reset-epoch jitter as quotaSeriesKey.
  const startedAfterPreviousReading = windowStartedAtMs >= previous.observedAtMs - 60_000;
  const usageDropped = next.snapshot.usedPercent < previous.snapshot.usedPercent;
  if (!usageDropped && !(startedAfterPreviousReading && previous.snapshot.usedPercent > 0)) return null;

  const previousResetAtMs = Date.parse(previous.snapshot.resetAt);
  if (Number.isFinite(previousResetAtMs) && previousResetAtMs <= next.observedAtMs) {
    return { at: new Date(previousResetAtMs).toISOString(), early: false };
  }
  const latestPossibleMs = Number.isFinite(windowStartedAtMs)
    ? Math.min(windowStartedAtMs, next.observedAtMs)
    : next.observedAtMs;
  return { at: new Date(Math.max(latestPossibleMs, previous.observedAtMs)).toISOString(), early: true };
}

function quotaWindowStartedAt(snapshot: CodexQuotaSnapshotRecord): string | null {
  const resetAtMs = Date.parse(snapshot.resetAt);
  if (!Number.isFinite(resetAtMs) || !(snapshot.windowDurationMins > 0)) return null;
  return new Date(resetAtMs - snapshot.windowDurationMins * 60_000).toISOString();
}

function fallbackUserName(userId?: string, user?: AuthenticatedUser): string {
  const direct = trimOrUndefined(user?.displayName) || trimOrUndefined(user?.email);
  if (direct) return direct;
  return userId || "未关联用户";
}

function pathFromSession(session?: SessionInsightRef): LabeledEntity | undefined {
  const snapshot = session?.providerSnapshot;
  if (!snapshot) return undefined;
  if (snapshot.source === "local_auth") {
    return {
      key: `local_auth:${snapshot.kind}`,
      label: "AI 助手工作台 · 服务器本地登录态"
    };
  }

  const kindLabel =
    snapshot.kind === "azure_openai"
      ? "Azure OpenAI"
      : snapshot.kind === "openai_api"
        ? "OpenAI API"
        : "服务器本地登录态";
  const suffix = trimOrUndefined(snapshot.integrationSlug) ? ` · ${snapshot.integrationSlug}` : "";
  return {
    key: `integration:${snapshot.kind}:${trimOrUndefined(snapshot.integrationSlug) ?? "managed"}`,
    label: `AI 助手工作台 · 管理台集成 · ${kindLabel}${suffix}`
  };
}

function entryFromEvent(record: UsageEventRecord): LabeledEntity {
  const metadata = asRecord(record.metadata);
  const source = trimOrUndefined(typeof metadata?.source === "string" ? metadata.source : undefined);
  if (source === "chat_stream") {
    return { key: "chat_stream", label: "AI 助手工作台" };
  }
  if (source === "zendesk") {
    return { key: "zendesk", label: "Zendesk 自动回复" };
  }
  if (source === "openai_compatible_api" || record.featureType === "external_openai_api") {
    return { key: "external_openai_api", label: "外部 OpenAI API" };
  }
  return {
    key: trimOrUndefined(record.featureType) ?? "unknown",
    label: trimOrUndefined(record.featureType) ?? "未知入口"
  };
}

function pathFromEvent(record: UsageEventRecord): LabeledEntity {
  const metadata = asRecord(record.metadata);
  const source = trimOrUndefined(typeof metadata?.source === "string" ? metadata.source : undefined);
  if (source === "zendesk") {
    const slug = trimOrUndefined(typeof metadata?.integrationSlug === "string" ? metadata.integrationSlug : undefined);
    return {
      key: slug ? `zendesk:${slug}` : "zendesk",
      label: slug ? `Zendesk 自动回复 · ${slug}` : "Zendesk 自动回复"
    };
  }
  if (source === "openai_compatible_api" || record.featureType === "external_openai_api") {
    const slug = trimOrUndefined(typeof metadata?.integrationSlug === "string" ? metadata.integrationSlug : undefined);
    return {
      key: slug ? `external_openai_api:${slug}` : "external_openai_api",
      label: slug ? `外部 OpenAI API · ${slug}` : "外部 OpenAI API"
    };
  }
  const entry = entryFromEvent(record);
  return {
    key: entry.key,
    label: entry.label
  };
}

function dominantLabel(counts: Map<string, number>, fallback = "—"): string {
  let topLabel = fallback;
  let topCount = -1;
  for (const [label, count] of counts.entries()) {
    if (count > topCount || (count === topCount && label.localeCompare(topLabel, "zh-CN") < 0)) {
      topLabel = label;
      topCount = count;
    }
  }
  return topLabel;
}

function matchesQuery(record: NormalizedEvent, query: string): boolean {
  const haystacks = [
    record.organizationName,
    record.organizationSlug,
    record.userName,
    record.userEmail,
    record.departmentName,
    record.sessionId,
    record.threadId,
    record.model,
    record.entryLabel,
    record.pathLabel
  ]
    .map((item) => (item || "").toLowerCase())
    .filter(Boolean);
  return haystacks.some((item) => item.includes(query));
}

function upstreamWaitFromMetadata(metadata: Record<string, unknown> | undefined): { upstreamWaitCount: number; upstreamWaitMs: number } {
  const waits = asRecord(metadata?.upstreamWaits);
  const count = typeof waits?.count === "number" && Number.isFinite(waits.count) ? Math.max(0, waits.count) : 0;
  const totalWaitMs = typeof waits?.totalWaitMs === "number" && Number.isFinite(waits.totalWaitMs) ? Math.max(0, waits.totalWaitMs) : 0;
  return { upstreamWaitCount: count, upstreamWaitMs: count > 0 ? totalWaitMs : 0 };
}

function normalizeEvents(input: BuildOperationsInsightsInput): NormalizedEvent[] {
  const now = input.now ?? new Date();
  const cutoffMs = now.getTime() - input.filters.days * 24 * 60 * 60 * 1000;
  const normalized: NormalizedEvent[] = [];

  for (const record of input.usageEvents) {
    const createdAt = toIsoString(record.createdAt);
    const createdAtMs = new Date(createdAt).getTime();
    if (!Number.isFinite(createdAtMs) || createdAtMs < cutoffMs) {
      continue;
    }

    if (input.filters.organizationId && trimOrUndefined(record.organizationId) !== input.filters.organizationId) {
      continue;
    }
    if (input.filters.model && record.model !== input.filters.model) {
      continue;
    }

    const session = trimOrUndefined(record.sessionId) ? input.sessionsById.get(record.sessionId!) : undefined;
    const organizationId = trimOrUndefined(record.organizationId);
    const organization = organizationId ? input.organizationsById.get(organizationId) : undefined;
    const userId = trimOrUndefined(record.userId);
    const user = userId ? input.usersById.get(userId) : undefined;
    const departmentId = trimOrUndefined(record.departmentIdSnapshot);
    const department = departmentId ? input.departmentsById.get(departmentId) ?? undefined : undefined;
    const metadata = asRecord(record.metadata);
    const source = trimOrUndefined(typeof metadata?.source === "string" ? metadata.source : undefined);
    const actorName = trimOrUndefined(typeof metadata?.actorName === "string" ? metadata.actorName : undefined);
    const entry = entryFromEvent(record);
    const path = pathFromSession(session) ?? pathFromEvent(record);
    const totalTokens = usageTotalTokens(record.inputTokens, record.outputTokens);

    const item: NormalizedEvent = {
      id: record.id,
      featureType: record.featureType,
      reviewId: trimOrUndefined(typeof metadata?.reviewId === "string" ? metadata.reviewId : undefined),
      createdAt,
      createdAtMs,
      day: toDateKeyInTimeZone(createdAt, input.filters.timeZone),
      organizationId,
      organizationName: organization?.name ?? organizationId,
      organizationSlug: organization?.slug,
      organizationType: organization?.type,
      userId,
      userName: source === "zendesk" ? actorName ?? "Zendesk 自动回复" : fallbackUserName(userId, user),
      userEmail: trimOrUndefined(user?.email),
      departmentId,
      departmentName: department?.name ?? departmentId,
      sessionId: trimOrUndefined(record.sessionId) ?? `event:${record.id}`,
      countsAsRequest: record.featureType !== CODEX_BACKGROUND_FEATURE_TYPE,
      hasSession: Boolean(trimOrUndefined(record.sessionId)) || record.featureType !== CODEX_BACKGROUND_FEATURE_TYPE,
      threadId: trimOrUndefined(record.threadId) ?? trimOrUndefined(session?.threadId),
      model: record.model,
      entryKey: entry.key,
      entryLabel: entry.label,
      pathKey: path.key,
      pathLabel: path.label,
      inputTokens: record.inputTokens,
      cachedInputTokens: record.cachedInputTokens,
      cacheWriteTokens: record.cacheWriteTokens ?? 0,
      outputTokens: record.outputTokens,
      totalTokens,
      estimatedCost: toNumber(record.estimatedCost),
      internalCost: toNumber(record.internalCost),
      incompleteCost: hasIncompleteCost(record.metadata),
      ...upstreamWaitFromMetadata(metadata),
      resultStatus: record.resultStatus
    };

    if (input.filters.path && item.pathKey !== input.filters.path) {
      continue;
    }
    if (input.filters.entry && item.entryKey !== input.filters.entry) {
      continue;
    }
    if (input.filters.query && !matchesQuery(item, input.filters.query.toLowerCase())) {
      continue;
    }

    normalized.push(item);
  }

  return normalized.sort((left, right) => right.createdAtMs - left.createdAtMs);
}

function buildSecurityReviewSummary(records: NormalizedEvent[]): OperationsInsightsSecurityReviewSummary {
  const reviewIds = new Set<string>();
  const successfulReviewIds = new Set<string>();
  const failedReviewIds = new Set<string>();
  const affectedThreadIds = new Set<string>();
  const affectedUserIds = new Set<string>();
  let failedAttemptCount = 0;
  let inputTokens = 0;
  let cachedInputTokens = 0;
  let outputTokens = 0;
  let estimatedCost = 0;
  let internalCost = 0;

  for (const record of records) {
    const reviewId = record.reviewId ?? `event:${record.id}`;
    reviewIds.add(reviewId);
    if (record.resultStatus === "success") successfulReviewIds.add(reviewId);
    else {
      failedReviewIds.add(reviewId);
      failedAttemptCount += 1;
    }
    if (record.threadId) affectedThreadIds.add(record.threadId);
    if (record.userId) affectedUserIds.add(record.userId);
    inputTokens += record.inputTokens;
    cachedInputTokens += record.cachedInputTokens;
    outputTokens += record.outputTokens;
    estimatedCost += record.estimatedCost;
    internalCost += record.internalCost;
  }

  return {
    reviewJobCount: reviewIds.size,
    successfulReviewCount: successfulReviewIds.size,
    recoveredReviewCount: [...failedReviewIds].filter((reviewId) => successfulReviewIds.has(reviewId)).length,
    unsuccessfulReviewCount: [...reviewIds].filter((reviewId) => !successfulReviewIds.has(reviewId)).length,
    failedAttemptCount,
    affectedThreadCount: affectedThreadIds.size,
    affectedUserCount: affectedUserIds.size,
    inputTokens,
    cachedInputTokens,
    outputTokens,
    totalTokens: usageTotalTokens(inputTokens, outputTokens),
    estimatedCost: formatDecimal(estimatedCost),
    internalCost: formatDecimal(internalCost)
  };
}

function ensureAggregateState(target: Map<string, AggregateState>, key: string): AggregateState {
  const existing = target.get(key);
  if (existing) return existing;
  const created: AggregateState = {
    requestCount: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    estimatedCost: 0,
    internalCost: 0,
    sessionIds: new Set<string>(),
    userIds: new Set<string>(),
    organizationIds: new Set<string>()
  };
  target.set(key, created);
  return created;
}

function applyToAggregate(target: AggregateState, record: NormalizedEvent): void {
  if (record.countsAsRequest) target.requestCount += 1;
  target.inputTokens += record.inputTokens;
  target.cachedInputTokens += record.cachedInputTokens;
  target.outputTokens += record.outputTokens;
  target.totalTokens += record.totalTokens;
  target.estimatedCost += record.estimatedCost;
  target.internalCost += record.internalCost;
  if (record.hasSession) target.sessionIds.add(record.sessionId);
  if (record.userId) target.userIds.add(record.userId);
  if (record.organizationId) target.organizationIds.add(record.organizationId);
}

export function buildOperationsInsights(input: BuildOperationsInsightsInput): OperationsInsightsResponse {
  const normalized = normalizeEvents(input);
  const securityReviewEvents = normalized.filter((record) => record.featureType === "security_review");
  const filtered = normalized.filter((record) => record.featureType !== "security_review");
  const securityReview = buildSecurityReviewSummary(securityReviewEvents);
  const now = input.now ?? new Date();
  const summaryRequests = filtered.filter((record) => record.countsAsRequest);
  const summaryRequestCount = summaryRequests.length;
  const successfulRequestCount = summaryRequests.filter((record) => record.resultStatus === "success").length;
  const failedRequestCount = summaryRequests.filter((record) => isUsageFailure(record.resultStatus)).length;
  const cancelledRequestCount = summaryRequests.filter((record) => record.resultStatus === USAGE_RESULT_CANCELLED).length;
  const callerDisconnectedRequestCount = summaryRequests.filter(
    (record) => record.resultStatus === USAGE_RESULT_CLIENT_DISCONNECTED
  ).length;
  const upstreamWaitedRequests = summaryRequests.filter((record) => record.upstreamWaitCount > 0);
  const upstreamWaitCount = upstreamWaitedRequests.reduce((sum, record) => sum + record.upstreamWaitCount, 0);
  const upstreamWaitTotalMs = upstreamWaitedRequests.reduce((sum, record) => sum + record.upstreamWaitMs, 0);
  const sessionBuckets = new Map<string, SessionAggregateState>();
  const organizationBuckets = new Map<string, OrganizationAggregateState>();
  const userBuckets = new Map<string, UserAggregateState>();
  const pathBuckets = new Map<string, AggregateState>();
  const modelBuckets = new Map<string, AggregateState>();
  const entryBuckets = new Map<string, AggregateState>();
  const trendBuckets = new Map<
    string,
    {
      day: string;
      requestCount: number;
      successfulRequestCount: number;
      failedRequestCount: number;
      cancelledRequestCount: number;
      callerDisconnectedRequestCount: number;
      sessionIds: Set<string>;
      userIds: Set<string>;
      organizationIds: Set<string>;
      inputTokens: number;
      cachedInputTokens: number;
      totalTokens: number;
      estimatedCost: number;
      internalCost: number;
    }
  >();

  const pathLabels = new Map<string, string>();
  const modelLabels = new Map<string, string>();
  const entryLabels = new Map<string, string>();

  let inputTokens = 0;
  let cachedInputTokens = 0;
  let cacheWriteTokens = 0;
  let outputTokens = 0;
  let estimatedCost = 0;
  let internalCost = 0;
  let incompleteCostRequestCount = 0;

  for (const record of filtered) {
    inputTokens += record.inputTokens;
    cachedInputTokens += record.cachedInputTokens;
    cacheWriteTokens += record.cacheWriteTokens;
    outputTokens += record.outputTokens;
    estimatedCost += record.estimatedCost;
    internalCost += record.internalCost;
    if (record.incompleteCost) incompleteCostRequestCount += 1;

    pathLabels.set(record.pathKey, record.pathLabel);
    modelLabels.set(record.model, record.model);
    entryLabels.set(record.entryKey, record.entryLabel);

    const requestUnit = record.countsAsRequest ? 1 : 0;

    applyToAggregate(ensureAggregateState(pathBuckets, record.pathKey), record);
    applyToAggregate(ensureAggregateState(modelBuckets, record.model), record);
    applyToAggregate(ensureAggregateState(entryBuckets, record.entryKey), record);

    // Background memory work has no session of its own; its cost still lands in the totals above.
    const sessionExisting = record.hasSession ? sessionBuckets.get(record.sessionId) : undefined;
    if (sessionExisting) {
      sessionExisting.requestCount += requestUnit;
      sessionExisting.inputTokens += record.inputTokens;
      sessionExisting.cachedInputTokens += record.cachedInputTokens;
      sessionExisting.cacheWriteTokens += record.cacheWriteTokens;
      sessionExisting.outputTokens += record.outputTokens;
      sessionExisting.totalTokens += record.totalTokens;
      sessionExisting.estimatedCost += record.estimatedCost;
      sessionExisting.internalCost += record.internalCost;
      sessionExisting.upstreamWaitCount += record.upstreamWaitCount;
      if (record.createdAtMs < sessionExisting.firstActiveAtMs) {
        sessionExisting.firstActiveAt = record.createdAt;
        sessionExisting.firstActiveAtMs = record.createdAtMs;
      }
      if (record.createdAtMs > sessionExisting.lastActiveAtMs) {
        sessionExisting.lastActiveAt = record.createdAt;
        sessionExisting.lastActiveAtMs = record.createdAtMs;
      }
    } else if (record.hasSession) {
      sessionBuckets.set(record.sessionId, {
        sessionId: record.sessionId,
        threadId: record.threadId,
        organizationId: record.organizationId,
        organizationName: record.organizationName,
        userId: record.userId,
        userName: record.userName,
        userEmail: record.userEmail,
        departmentName: record.departmentName,
        model: record.model,
        entryKey: record.entryKey,
        entryLabel: record.entryLabel,
        pathKey: record.pathKey,
        pathLabel: record.pathLabel,
        requestCount: requestUnit,
        inputTokens: record.inputTokens,
        cachedInputTokens: record.cachedInputTokens,
        cacheWriteTokens: record.cacheWriteTokens,
        outputTokens: record.outputTokens,
        totalTokens: record.totalTokens,
        estimatedCost: record.estimatedCost,
        internalCost: record.internalCost,
        upstreamWaitCount: record.upstreamWaitCount,
        firstActiveAt: record.createdAt,
        firstActiveAtMs: record.createdAtMs,
        lastActiveAt: record.createdAt,
        lastActiveAtMs: record.createdAtMs
      });
    }

    if (record.organizationId) {
      const existing = organizationBuckets.get(record.organizationId);
      if (existing) {
        existing.requestCount += requestUnit;
        existing.inputTokens += record.inputTokens;
        existing.cachedInputTokens += record.cachedInputTokens;
        existing.outputTokens += record.outputTokens;
        existing.totalTokens += record.totalTokens;
        existing.estimatedCost += record.estimatedCost;
        existing.internalCost += record.internalCost;
        if (record.hasSession) existing.sessionIds.add(record.sessionId);
        if (record.userId) existing.userIds.add(record.userId);
        existing.modelCounts.set(record.model, (existing.modelCounts.get(record.model) ?? 0) + requestUnit);
        existing.pathCounts.set(record.pathLabel, (existing.pathCounts.get(record.pathLabel) ?? 0) + requestUnit);
        if (record.createdAtMs > existing.lastActiveAtMs) {
          existing.lastActiveAt = record.createdAt;
          existing.lastActiveAtMs = record.createdAtMs;
        }
      } else {
        organizationBuckets.set(record.organizationId, {
          organizationId: record.organizationId,
          organizationName: record.organizationName ?? record.organizationId,
          organizationSlug: record.organizationSlug,
          organizationType: record.organizationType,
          requestCount: requestUnit,
          inputTokens: record.inputTokens,
          cachedInputTokens: record.cachedInputTokens,
          outputTokens: record.outputTokens,
          totalTokens: record.totalTokens,
          estimatedCost: record.estimatedCost,
          internalCost: record.internalCost,
          sessionIds: new Set<string>(record.hasSession ? [record.sessionId] : []),
          userIds: new Set<string>(record.userId ? [record.userId] : []),
          lastActiveAt: record.createdAt,
          lastActiveAtMs: record.createdAtMs,
          modelCounts: new Map<string, number>([[record.model, requestUnit]]),
          pathCounts: new Map<string, number>([[record.pathLabel, requestUnit]])
        });
      }
    }

    if (record.userId) {
      const existing = userBuckets.get(record.userId);
      if (existing) {
        existing.requestCount += requestUnit;
        existing.inputTokens += record.inputTokens;
        existing.cachedInputTokens += record.cachedInputTokens;
        existing.outputTokens += record.outputTokens;
        existing.totalTokens += record.totalTokens;
        existing.estimatedCost += record.estimatedCost;
        existing.internalCost += record.internalCost;
        if (record.hasSession) existing.sessionIds.add(record.sessionId);
        existing.modelCounts.set(record.model, (existing.modelCounts.get(record.model) ?? 0) + requestUnit);
        existing.pathCounts.set(record.pathLabel, (existing.pathCounts.get(record.pathLabel) ?? 0) + requestUnit);
        if (record.createdAtMs > existing.lastActiveAtMs) {
          existing.lastActiveAt = record.createdAt;
          existing.lastActiveAtMs = record.createdAtMs;
        }
      } else {
        userBuckets.set(record.userId, {
          userId: record.userId,
          userName: record.userName,
          userEmail: record.userEmail,
          organizationId: record.organizationId,
          organizationName: record.organizationName,
          departmentName: record.departmentName,
          requestCount: requestUnit,
          inputTokens: record.inputTokens,
          cachedInputTokens: record.cachedInputTokens,
          outputTokens: record.outputTokens,
          totalTokens: record.totalTokens,
          estimatedCost: record.estimatedCost,
          internalCost: record.internalCost,
          sessionIds: new Set<string>(record.hasSession ? [record.sessionId] : []),
          lastActiveAt: record.createdAt,
          lastActiveAtMs: record.createdAtMs,
          modelCounts: new Map<string, number>([[record.model, requestUnit]]),
          pathCounts: new Map<string, number>([[record.pathLabel, requestUnit]])
        });
      }
    }

    let trend = trendBuckets.get(record.day);
    if (!trend) {
      trend = {
        day: record.day,
        requestCount: 0,
        successfulRequestCount: 0,
        failedRequestCount: 0,
        cancelledRequestCount: 0,
        callerDisconnectedRequestCount: 0,
        sessionIds: new Set<string>(),
        userIds: new Set<string>(),
        organizationIds: new Set<string>(),
        inputTokens: 0,
        cachedInputTokens: 0,
        totalTokens: 0,
        estimatedCost: 0,
        internalCost: 0
      };
      trendBuckets.set(record.day, trend);
    }
    trend.requestCount += requestUnit;
    if (record.countsAsRequest) {
      if (record.resultStatus === "success") trend.successfulRequestCount += 1;
      else if (record.resultStatus === USAGE_RESULT_CANCELLED) trend.cancelledRequestCount += 1;
      else if (record.resultStatus === USAGE_RESULT_CLIENT_DISCONNECTED) trend.callerDisconnectedRequestCount += 1;
      else if (isUsageFailure(record.resultStatus)) trend.failedRequestCount += 1;
    }
    trend.inputTokens += record.inputTokens;
    trend.cachedInputTokens += record.cachedInputTokens;
    trend.totalTokens += record.totalTokens;
    trend.estimatedCost += record.estimatedCost;
    trend.internalCost += record.internalCost;
    if (record.hasSession) trend.sessionIds.add(record.sessionId);
    if (record.userId) trend.userIds.add(record.userId);
    if (record.organizationId) trend.organizationIds.add(record.organizationId);
  }

  const totalTokens = usageTotalTokens(inputTokens, outputTokens);
  const totalSessions = sessionBuckets.size;
  const totalUsers = userBuckets.size;
  const totalOrganizations = organizationBuckets.size;
  const pathRows = [...pathBuckets.entries()]
    .map(([key, value]) => ({
      key,
      label: pathLabels.get(key) ?? key,
      organizationCount: value.organizationIds.size,
      userCount: value.userIds.size,
      sessionCount: value.sessionIds.size,
      requestCount: value.requestCount,
      totalTokens: value.totalTokens,
      estimatedCost: formatDecimal(value.estimatedCost),
      internalCost: formatDecimal(value.internalCost),
      shareOfInternalCost: internalCost > 0 ? formatRatio(value.internalCost / internalCost) : 0
    }))
    .sort((left, right) =>
      toNumber(right.internalCost) - toNumber(left.internalCost) ||
      right.requestCount - left.requestCount ||
      left.label.localeCompare(right.label, "zh-CN")
    );
  const modelRows = [...modelBuckets.entries()]
    .map(([key, value]) => ({
      key,
      label: modelLabels.get(key) ?? key,
      organizationCount: value.organizationIds.size,
      userCount: value.userIds.size,
      sessionCount: value.sessionIds.size,
      requestCount: value.requestCount,
      totalTokens: value.totalTokens,
      estimatedCost: formatDecimal(value.estimatedCost),
      internalCost: formatDecimal(value.internalCost),
      shareOfInternalCost: internalCost > 0 ? formatRatio(value.internalCost / internalCost) : 0
    }))
    .sort((left, right) =>
      toNumber(right.internalCost) - toNumber(left.internalCost) ||
      right.requestCount - left.requestCount ||
      left.label.localeCompare(right.label, "zh-CN")
    );
  const entryRows = [...entryBuckets.entries()]
    .map(([key, value]) => ({
      key,
      label: entryLabels.get(key) ?? key,
      organizationCount: value.organizationIds.size,
      userCount: value.userIds.size,
      sessionCount: value.sessionIds.size,
      requestCount: value.requestCount,
      totalTokens: value.totalTokens,
      estimatedCost: formatDecimal(value.estimatedCost),
      internalCost: formatDecimal(value.internalCost),
      shareOfInternalCost: internalCost > 0 ? formatRatio(value.internalCost / internalCost) : 0
    }))
    .sort((left, right) =>
      toNumber(right.internalCost) - toNumber(left.internalCost) ||
      right.requestCount - left.requestCount ||
      left.label.localeCompare(right.label, "zh-CN")
    );

  const organizationRows = [...organizationBuckets.values()]
    .map((bucket) => ({
      organizationId: bucket.organizationId,
      organizationName: bucket.organizationName,
      organizationSlug: bucket.organizationSlug,
      organizationType: bucket.organizationType,
      userCount: bucket.userIds.size,
      sessionCount: bucket.sessionIds.size,
      requestCount: bucket.requestCount,
      totalTokens: bucket.totalTokens,
      estimatedCost: formatDecimal(bucket.estimatedCost),
      internalCost: formatDecimal(bucket.internalCost),
      avgTokensPerSession: formatAverage(bucket.sessionIds.size ? bucket.totalTokens / bucket.sessionIds.size : 0),
      avgInternalCostPerSession: formatDecimal(bucket.sessionIds.size ? bucket.internalCost / bucket.sessionIds.size : 0),
      cacheShare: formatRatio(usageCacheShare(bucket.inputTokens, bucket.cachedInputTokens)),
      topModel: dominantLabel(bucket.modelCounts),
      topPath: dominantLabel(bucket.pathCounts),
      lastActiveAt: bucket.lastActiveAt
    }))
    .sort((left, right) =>
      toNumber(right.internalCost) - toNumber(left.internalCost) ||
      right.sessionCount - left.sessionCount ||
      left.organizationName.localeCompare(right.organizationName, "zh-CN")
    );

  const userRows = [...userBuckets.values()]
    .map((bucket) => ({
      userId: bucket.userId,
      userName: bucket.userName,
      userEmail: bucket.userEmail,
      organizationId: bucket.organizationId,
      organizationName: bucket.organizationName,
      departmentName: bucket.departmentName,
      sessionCount: bucket.sessionIds.size,
      requestCount: bucket.requestCount,
      totalTokens: bucket.totalTokens,
      estimatedCost: formatDecimal(bucket.estimatedCost),
      internalCost: formatDecimal(bucket.internalCost),
      avgTokensPerSession: formatAverage(bucket.sessionIds.size ? bucket.totalTokens / bucket.sessionIds.size : 0),
      avgInternalCostPerSession: formatDecimal(bucket.sessionIds.size ? bucket.internalCost / bucket.sessionIds.size : 0),
      cacheShare: formatRatio(usageCacheShare(bucket.inputTokens, bucket.cachedInputTokens)),
      topModel: dominantLabel(bucket.modelCounts),
      topPath: dominantLabel(bucket.pathCounts),
      lastActiveAt: bucket.lastActiveAt
    }))
    .sort((left, right) =>
      toNumber(right.internalCost) - toNumber(left.internalCost) ||
      right.sessionCount - left.sessionCount ||
      left.userName.localeCompare(right.userName, "zh-CN")
    );

  const sessionRows = [...sessionBuckets.values()]
    .map((bucket) => ({
      sessionId: bucket.sessionId,
      threadId: bucket.threadId,
      organizationId: bucket.organizationId,
      organizationName: bucket.organizationName,
      userId: bucket.userId,
      userName: bucket.userName,
      userEmail: bucket.userEmail,
      departmentName: bucket.departmentName,
      model: bucket.model,
      entryLabel: bucket.entryLabel,
      pathKey: bucket.pathKey,
      pathLabel: bucket.pathLabel,
      requestCount: bucket.requestCount,
      inputTokens: bucket.inputTokens,
      cachedInputTokens: bucket.cachedInputTokens,
      cacheWriteTokens: bucket.cacheWriteTokens,
      outputTokens: bucket.outputTokens,
      totalTokens: bucket.totalTokens,
      estimatedCost: formatDecimal(bucket.estimatedCost),
      internalCost: formatDecimal(bucket.internalCost),
      avgTokensPerRequest: formatAverage(bucket.requestCount ? bucket.totalTokens / bucket.requestCount : 0),
      cacheShare: formatRatio(usageCacheShare(bucket.inputTokens, bucket.cachedInputTokens)),
      upstreamWaitCount: bucket.upstreamWaitCount,
      firstActiveAt: bucket.firstActiveAt,
      lastActiveAt: bucket.lastActiveAt
    }))
    .sort((left, right) =>
      compareSessionRows(
        left,
        right,
        input.filters.sessionSortKey ?? "lastActiveAt",
        input.filters.sessionSortDirection ?? "desc"
      )
    );

  const totalPages = Math.max(1, Math.ceil(sessionRows.length / input.filters.sessionPageSize));
  const safePage = Math.min(Math.max(1, input.filters.sessionPage), totalPages);
  const start = (safePage - 1) * input.filters.sessionPageSize;
  const pagedSessions = sessionRows.slice(start, start + input.filters.sessionPageSize);

  const quotaTrendFields = buildQuotaTrendFields(
    input.quotaSnapshots ?? [],
    input.filters.timeZone,
    input.quotaSnapshotIntervalMs
  );

  const trends = [...trendBuckets.values()]
    .map((bucket) => ({
      day: bucket.day,
      organizationCount: bucket.organizationIds.size,
      userCount: bucket.userIds.size,
      sessionCount: bucket.sessionIds.size,
      requestCount: bucket.requestCount,
      totalTokens: bucket.totalTokens,
      estimatedCost: formatDecimal(bucket.estimatedCost),
      internalCost: formatDecimal(bucket.internalCost),
      successfulRequestCount: bucket.successfulRequestCount,
      failedRequestCount: bucket.failedRequestCount,
      cancelledRequestCount: bucket.cancelledRequestCount,
      callerDisconnectedRequestCount: bucket.callerDisconnectedRequestCount,
      successRate:
        bucket.successfulRequestCount + bucket.failedRequestCount
          ? formatRatio(bucket.successfulRequestCount / (bucket.successfulRequestCount + bucket.failedRequestCount))
          : null,
      cacheShare: formatRatio(usageCacheShare(bucket.inputTokens, bucket.cachedInputTokens)),
      quotaUsedPercent: quotaTrendFields.get(bucket.day)?.quotaUsedPercent ?? null,
      quotaDeltaPercent: quotaTrendFields.get(bucket.day)?.quotaDeltaPercent ?? null,
      quotaResetAt: quotaTrendFields.get(bucket.day)?.quotaResetAt ?? null,
      quotaResetEarly: quotaTrendFields.get(bucket.day)?.quotaResetEarly ?? false
    }))
    .sort((left, right) => left.day.localeCompare(right.day));

  const options = {
    organizations: organizationRows.map((item) => ({
      value: item.organizationId,
      label: item.organizationSlug ? `${item.organizationName} (${item.organizationSlug})` : item.organizationName
    })),
    models: modelRows.map((item) => ({ value: item.key, label: item.label })),
    paths: pathRows.map((item) => ({ value: item.key, label: item.label })),
    entries: entryRows.map((item) => ({ value: item.key, label: item.label }))
  };

  return {
    filters: {
      ...input.filters,
      sessionPage: safePage
    },
    window: {
      from: new Date(now.getTime() - input.filters.days * 24 * 60 * 60 * 1000).toISOString(),
      to: now.toISOString(),
      timeZone: input.filters.timeZone
    },
    options,
    summary: {
      totalOrganizations,
      totalUsers,
      totalSessions,
      totalRequests: summaryRequestCount,
      inputTokens,
      cachedInputTokens,
      cacheWriteTokens,
      outputTokens,
      totalTokens,
      estimatedCost: formatDecimal(estimatedCost),
      internalCost: formatDecimal(internalCost),
      incompleteCostRequestCount,
      successfulRequestCount,
      failedRequestCount,
      cancelledRequestCount,
      callerDisconnectedRequestCount,
      successRate: formatRatio(
        successfulRequestCount + failedRequestCount ? successfulRequestCount / (successfulRequestCount + failedRequestCount) : 0
      ),
      upstreamWaitedRequestCount: upstreamWaitedRequests.length,
      upstreamWaitCount,
      upstreamWaitTotalMs,
      avgRequestsPerSession: formatAverage(totalSessions ? summaryRequestCount / totalSessions : 0),
      avgTokensPerSession: formatAverage(totalSessions ? totalTokens / totalSessions : 0),
      avgInternalCostPerSession: formatDecimal(totalSessions ? internalCost / totalSessions : 0),
      avgTokensPerRequest: formatAverage(summaryRequestCount ? totalTokens / summaryRequestCount : 0),
      avgInternalCostPerRequest: formatDecimal(summaryRequestCount ? internalCost / summaryRequestCount : 0),
      cacheShare: formatRatio(usageCacheShare(inputTokens, cachedInputTokens))
    },
    securityReview,
    trends,
    breakdowns: {
      paths: pathRows,
      models: modelRows,
      entries: entryRows
    },
    organizations: organizationRows,
    users: userRows,
    sessions: {
      items: pagedSessions,
      page: safePage,
      pageSize: input.filters.sessionPageSize,
      totalItems: sessionRows.length,
      totalPages
    }
  };
}
