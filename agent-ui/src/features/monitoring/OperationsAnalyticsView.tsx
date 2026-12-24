import { Alert, Button, Empty, Input, Pagination, Segmented, Select, Spin, Tabs, Tag, Tooltip } from "antd";
import { ArrowDown, ArrowUp, ArrowUpDown, Info, RefreshCcw, Search, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useModelLabel } from "../../lib/use-model-labels";

import { formatUsdAmount } from "../../lib/formatters";
import { fetchOperationsInsights } from "./api";
import { OperationsTrendCharts } from "./OperationsTrendCharts";
import type {
  OperationsInsightsBreakdownRow,
  OperationsInsightsOrganizationRow,
  OperationsInsightsResponse,
  OperationsInsightsSessionRow,
  OperationsInsightsTrendPoint,
  OperationsInsightsUserRow
} from "./types";
import { formatLocalDateTime } from "./types";

const DAY_OPTIONS = [
  { label: "7天", value: 7 },
  { label: "30天", value: 30 },
  { label: "90天", value: 90 }
];

type OperationsAnalyticsTab = "overview" | "breakdowns" | "organizations" | "users" | "sessions" | "security";
type SortDirection = "asc" | "desc";
type SortValue = string | number | null | undefined;
type SortState<Key extends string> = {
  key: Key;
  direction: SortDirection;
};
type TrendSortKey = keyof Pick<
  OperationsInsightsTrendPoint,
  | "day"
  | "organizationCount"
  | "userCount"
  | "sessionCount"
  | "requestCount"
  | "successRate"
  | "cacheShare"
  | "totalTokens"
  | "estimatedCost"
  | "internalCost"
  | "quotaUsedPercent"
  | "quotaDeltaPercent"
>;
type OrganizationSortKey =
  | "organization"
  | "userCount"
  | "sessionCount"
  | "requestCount"
  | "totalTokens"
  | "estimatedCost"
  | "internalCost"
  | "topModel"
  | "topPath"
  | "cacheShare"
  | "lastActiveAt";
type UserSortKey =
  | "user"
  | "organizationName"
  | "departmentName"
  | "sessionCount"
  | "requestCount"
  | "totalTokens"
  | "estimatedCost"
  | "internalCost"
  | "topModel"
  | "topPath"
  | "cacheShare"
  | "lastActiveAt";
type SessionSortKey =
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

function formatCount(value: number): string {
  return new Intl.NumberFormat(undefined).format(value);
}

function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatCompact(value: number): string {
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 2 }).format(value);
}

function formatQuotaPercent(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : `${value.toFixed(0)}%`;
}

function formatQuotaDelta(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${value > 0 ? "+" : ""}${value.toFixed(0)} 个百分点`;
}

function quotaResetTooltip(resetAt: string, early: boolean): string {
  const time = formatLocalDateTime(resetAt);
  const reset = early ? `周额度提前重置，最晚于 ${time} 生效` : `周额度于 ${time} 到期重置`;
  return `${reset}；当日变化已合并重置前后的消耗`;
}

function resolveLocalTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function compareSortValues(left: SortValue, right: SortValue): number {
  if (left === right) return 0;
  if (left === null || left === undefined) return 1;
  if (right === null || right === undefined) return -1;
  if (typeof left === "number" && typeof right === "number") return left - right;
  return String(left).localeCompare(String(right), "zh-CN", { numeric: true, sensitivity: "base" });
}

function sortRows<Row, Key extends string>(
  rows: readonly Row[],
  sort: SortState<Key>,
  accessors: Record<Key, (row: Row) => SortValue>
): Row[] {
  const direction = sort.direction === "asc" ? 1 : -1;
  return [...rows].sort((left, right) => compareSortValues(accessors[sort.key](left), accessors[sort.key](right)) * direction);
}

function nextSortState<Key extends string>(
  current: SortState<Key>,
  key: Key,
  defaultDirection: SortDirection = "desc"
): SortState<Key> {
  if (current.key !== key) return { key, direction: defaultDirection };
  return { key, direction: current.direction === "desc" ? "asc" : "desc" };
}

function SortableHeader<Key extends string>(props: {
  label: string;
  sortKey: Key;
  sort: SortState<Key>;
  defaultDirection?: SortDirection;
  onSort: (key: Key, defaultDirection?: SortDirection) => void;
}) {
  const active = props.sort.key === props.sortKey;
  const Icon = active ? (props.sort.direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  const directionLabel = active ? (props.sort.direction === "asc" ? "升序" : "降序") : "未排序";
  return (
    <button
      type="button"
      className={`ops-analytics-sort-button ${active ? "is-active" : ""}`}
      aria-label={`${props.label}，${directionLabel}，点击切换排序`}
      aria-pressed={active}
      onClick={() => props.onSort(props.sortKey, props.defaultDirection)}
    >
      <span>{props.label}</span>
      <Icon size={13} />
    </button>
  );
}

type SummaryStat = { label: string; value: string; title?: string };

function SummaryCard(props: {
  label: string;
  value: string;
  valueTitle?: string;
  caption: string;
  stats: SummaryStat[];
  bar?: { label: string; segments: { key: string; share: number; label: string }[] };
}) {
  return (
    <article className="ops-summary-card">
      <span className="ops-summary-label">{props.label}</span>
      <strong className="ops-summary-value" title={props.valueTitle ?? props.value}>
        {props.value}
      </strong>
      <span className="ops-summary-caption">{props.caption}</span>
      {props.bar ? (
        <div className="ops-summary-bar" role="img" aria-label={props.bar.label}>
          {props.bar.segments
            .filter((segment) => segment.share > 0)
            .map((segment) => (
              <span
                key={segment.key}
                className={`ops-summary-bar-segment is-${segment.key}`}
                style={{ flexGrow: segment.share }}
                title={segment.label}
              />
            ))}
        </div>
      ) : null}
      <dl className="ops-summary-stats">
        {props.stats.map((stat) => (
          <div key={stat.label}>
            <dt>{stat.label}</dt>
            <dd title={stat.title ?? stat.value}>{stat.value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function SecurityReviewCostPanel(props: { data: OperationsInsightsResponse["securityReview"] }) {
  const metrics = [
    { label: "审核任务", value: formatCount(props.data.reviewJobCount), meta: `覆盖 ${formatCount(props.data.affectedThreadCount)} 个 Thread` },
    { label: "已成功任务", value: formatCount(props.data.successfulReviewCount), meta: `涉及 ${formatCount(props.data.affectedUserCount)} 个用户` },
    { label: "重试后成功", value: formatCount(props.data.recoveredReviewCount), meta: "曾失败，但后续尝试成功" },
    { label: "窗口内未成功", value: formatCount(props.data.unsuccessfulReviewCount), meta: "当前统计窗口未记录成功结果" },
    { label: "失败尝试", value: formatCount(props.data.failedAttemptCount), meta: "尝试次数，可与成功任务重叠" },
    { label: "安全 Tokens", value: formatCount(props.data.totalTokens), meta: `缓存输入 ${formatCount(props.data.cachedInputTokens)}` },
    { label: "预估价值", value: formatUsdAmount(props.data.estimatedCost), meta: "按审核模型单价折算" },
    { label: "内部价值", value: formatUsdAmount(props.data.internalCost), meta: "计入平台成本，不计入业务价值" }
  ];

  return (
    <section className="ops-analytics-security-cost" aria-labelledby="ops-security-cost-title">
      <header className="ops-analytics-security-cost-head">
        <span className="ops-analytics-security-cost-icon" aria-hidden="true">
          <ShieldCheck size={17} />
        </span>
        <div>
          <h3 id="ops-security-cost-title">安全审核开销</h3>
          <p>任务结果按 review 去重；失败尝试按每次调用计数，同一任务可以先失败、重试后成功。</p>
        </div>
      </header>
      <div className="ops-analytics-security-cost-grid">
        {metrics.map((metric) => (
          <article key={metric.label}>
            <span>{metric.label}</span>
            <strong title={metric.value}>{metric.value}</strong>
            <small>{metric.meta}</small>
          </article>
        ))}
      </div>
    </section>
  );
}

function BreakdownPanel(props: { title: string; subtitle: string; rows: OperationsInsightsBreakdownRow[]; emptyText: string }) {
  return (
    <section className="ops-analytics-panel">
      <div className="ops-analytics-panel-head">
        <div>
          <h3>{props.title}</h3>
          <p>{props.subtitle}</p>
        </div>
      </div>
      {props.rows.length ? (
        <div className="ops-analytics-breakdown-list">
          {props.rows.slice(0, 8).map((row) => (
            <article key={row.key} className="ops-analytics-breakdown-item">
              <div className="ops-analytics-breakdown-topline">
                <strong>{row.label}</strong>
                <span>{formatUsdAmount(row.internalCost)}</span>
              </div>
              <div className="ops-analytics-breakdown-bar">
                <span style={{ width: `${Math.max(4, row.shareOfInternalCost * 100)}%` }} />
              </div>
              <div className="ops-analytics-breakdown-meta">
                <span>{formatCount(row.sessionCount)} 会话</span>
                <span>{formatCount(row.requestCount)} 个问题</span>
                <span>{formatCount(row.totalTokens)} tokens</span>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="monitoring-empty">{props.emptyText}</p>
      )}
    </section>
  );
}

function TableShell(props: { title: string; subtitle: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="ops-analytics-table-section">
      <div className="ops-analytics-panel-head">
        <div>
          <h3>{props.title}</h3>
          <p>{props.subtitle}</p>
        </div>
        {props.action}
      </div>
      {props.children}
    </section>
  );
}

function renderOrgLabel(row: OperationsInsightsOrganizationRow): string {
  return row.organizationSlug ? `${row.organizationName} (${row.organizationSlug})` : row.organizationName;
}

function buildConversationRecordHref(row: OperationsInsightsSessionRow): string | null {
  const threadId = row.threadId?.trim();
  if (!threadId) return null;
  const params = new URLSearchParams();
  params.set("conversation", threadId);
  params.set("query", threadId);
  params.set("session", row.sessionId);
  return `#admin/conversations?${params.toString()}`;
}

const TREND_SORT_ACCESSORS: Record<TrendSortKey, (row: OperationsInsightsTrendPoint) => SortValue> = {
  day: (row) => row.day,
  organizationCount: (row) => row.organizationCount,
  userCount: (row) => row.userCount,
  sessionCount: (row) => row.sessionCount,
  requestCount: (row) => row.requestCount,
  successRate: (row) => row.successRate,
  cacheShare: (row) => row.cacheShare,
  totalTokens: (row) => row.totalTokens,
  estimatedCost: (row) => Number(row.estimatedCost),
  internalCost: (row) => Number(row.internalCost),
  quotaUsedPercent: (row) => row.quotaUsedPercent,
  quotaDeltaPercent: (row) => row.quotaDeltaPercent
};

const ORGANIZATION_SORT_ACCESSORS: Record<OrganizationSortKey, (row: OperationsInsightsOrganizationRow) => SortValue> = {
  organization: renderOrgLabel,
  userCount: (row) => row.userCount,
  sessionCount: (row) => row.sessionCount,
  requestCount: (row) => row.requestCount,
  totalTokens: (row) => row.totalTokens,
  estimatedCost: (row) => Number(row.estimatedCost),
  internalCost: (row) => Number(row.internalCost),
  topModel: (row) => row.topModel,
  topPath: (row) => row.topPath,
  cacheShare: (row) => row.cacheShare,
  lastActiveAt: (row) => Date.parse(row.lastActiveAt)
};

const USER_SORT_ACCESSORS: Record<UserSortKey, (row: OperationsInsightsUserRow) => SortValue> = {
  user: (row) => `${row.userName} ${row.userEmail || row.userId}`,
  organizationName: (row) => row.organizationName || "",
  departmentName: (row) => row.departmentName || "",
  sessionCount: (row) => row.sessionCount,
  requestCount: (row) => row.requestCount,
  totalTokens: (row) => row.totalTokens,
  estimatedCost: (row) => Number(row.estimatedCost),
  internalCost: (row) => Number(row.internalCost),
  topModel: (row) => row.topModel,
  topPath: (row) => row.topPath,
  cacheShare: (row) => row.cacheShare,
  lastActiveAt: (row) => Date.parse(row.lastActiveAt)
};

function sortAria<Key extends string>(sort: SortState<Key>, key: Key): "ascending" | "descending" | "none" {
  if (sort.key !== key) return "none";
  return sort.direction === "asc" ? "ascending" : "descending";
}

function TrendTable(props: { rows: OperationsInsightsTrendPoint[] }) {
  const [sort, setSort] = useState<SortState<TrendSortKey>>({ key: "day", direction: "desc" });
  const rows = useMemo(() => sortRows(props.rows, sort, TREND_SORT_ACCESSORS), [props.rows, sort]);
  const handleSort = (key: TrendSortKey, defaultDirection?: SortDirection) => setSort((current) => nextSortState(current, key, defaultDirection));

  return rows.length ? (
    <div className="monitoring-table-wrap">
      <table className="monitoring-table ops-analytics-sortable-table ops-analytics-trend-table">
        <thead>
          <tr>
            <th aria-sort={sortAria(sort, "day")}>
              <SortableHeader label="日期" sortKey="day" sort={sort} defaultDirection="asc" onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "organizationCount")}>
              <SortableHeader label="组织数" sortKey="organizationCount" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "userCount")}>
              <SortableHeader label="用户数" sortKey="userCount" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "sessionCount")}>
              <SortableHeader label="会话数" sortKey="sessionCount" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "requestCount")}>
              <SortableHeader label="问题次数" sortKey="requestCount" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "successRate")}>
              <SortableHeader label="成功率" sortKey="successRate" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "cacheShare")}>
              <SortableHeader label="缓存占比" sortKey="cacheShare" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "totalTokens")}>
              <SortableHeader label="总 tokens" sortKey="totalTokens" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "estimatedCost")}>
              <SortableHeader label="预估价值" sortKey="estimatedCost" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "internalCost")}>
              <SortableHeader label="内部价值" sortKey="internalCost" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "quotaUsedPercent")}>
              <SortableHeader label="周额度已用" sortKey="quotaUsedPercent" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "quotaDeltaPercent")}>
              <SortableHeader label="当日变化" sortKey="quotaDeltaPercent" sort={sort} onSort={handleSort} />
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.day}>
              <td>{row.day}</td>
              <td>{formatCount(row.organizationCount)}</td>
              <td>{formatCount(row.userCount)}</td>
              <td>{formatCount(row.sessionCount)}</td>
              <td>{formatCount(row.requestCount)}</td>
              <td>
                <Tooltip
                  title={`成功 ${formatCount(row.successfulRequestCount)} · 失败 ${formatCount(row.failedRequestCount)} · 用户中止 ${formatCount(row.cancelledRequestCount)} · 调用方断开 ${formatCount(row.callerDisconnectedRequestCount)}`}
                >
                  <span className="ops-analytics-rate-cell">
                    {row.successRate === null ? "—" : formatPercent(row.successRate)}
                    {row.failedRequestCount > 0 ? <small>失败 {formatCount(row.failedRequestCount)}</small> : null}
                  </span>
                </Tooltip>
              </td>
              <td>{formatPercent(row.cacheShare)}</td>
              <td>{formatCount(row.totalTokens)}</td>
              <td>{formatUsdAmount(row.estimatedCost)}</td>
              <td>{formatUsdAmount(row.internalCost)}</td>
              <td>{formatQuotaPercent(row.quotaUsedPercent)}</td>
              <td>
                {formatQuotaDelta(row.quotaDeltaPercent)}
                {row.quotaResetAt ? (
                  <Tooltip title={quotaResetTooltip(row.quotaResetAt, row.quotaResetEarly)}>
                    <Tag color="blue" bordered={false} style={{ marginInlineStart: 6, marginInlineEnd: 0 }}>
                      重置
                    </Tag>
                  </Tooltip>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty description="当前窗口内没有趋势数据" />
  );
}

function OrganizationTable(props: { rows: OperationsInsightsOrganizationRow[] }) {
  const modelLabel = useModelLabel();
  const [sort, setSort] = useState<SortState<OrganizationSortKey>>({ key: "internalCost", direction: "desc" });
  const rows = useMemo(() => sortRows(props.rows, sort, ORGANIZATION_SORT_ACCESSORS), [props.rows, sort]);
  const handleSort = (key: OrganizationSortKey, defaultDirection?: SortDirection) =>
    setSort((current) => nextSortState(current, key, defaultDirection));

  return props.rows.length ? (
    <div className="monitoring-table-wrap">
      <table className="monitoring-table ops-analytics-sortable-table">
        <thead>
          <tr>
            <th aria-sort={sortAria(sort, "organization")}>
              <SortableHeader label="组织" sortKey="organization" sort={sort} defaultDirection="asc" onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "userCount")}>
              <SortableHeader label="用户数" sortKey="userCount" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "sessionCount")}>
              <SortableHeader label="会话数" sortKey="sessionCount" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "requestCount")}>
              <SortableHeader label="问题次数" sortKey="requestCount" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "totalTokens")}>
              <SortableHeader label="总 tokens" sortKey="totalTokens" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "estimatedCost")}>
              <SortableHeader label="预估价值" sortKey="estimatedCost" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "internalCost")}>
              <SortableHeader label="内部价值" sortKey="internalCost" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "topModel")}>
              <SortableHeader label="主模型" sortKey="topModel" sort={sort} defaultDirection="asc" onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "topPath")}>
              <SortableHeader label="主路径" sortKey="topPath" sort={sort} defaultDirection="asc" onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "cacheShare")}>
              <SortableHeader label="缓存占比" sortKey="cacheShare" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "lastActiveAt")}>
              <SortableHeader label="最近活跃" sortKey="lastActiveAt" sort={sort} onSort={handleSort} />
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.organizationId}>
              <td>
                <div className="ops-analytics-cell-stack">
                  <strong>{renderOrgLabel(row)}</strong>
                  <span>{row.organizationType || "—"}</span>
                </div>
              </td>
              <td>{formatCount(row.userCount)}</td>
              <td>{formatCount(row.sessionCount)}</td>
              <td>{formatCount(row.requestCount)}</td>
              <td>{formatCount(row.totalTokens)}</td>
              <td>{formatUsdAmount(row.estimatedCost)}</td>
              <td>{formatUsdAmount(row.internalCost)}</td>
              <td>{modelLabel(row.topModel)}</td>
              <td>{row.topPath}</td>
              <td>{formatPercent(row.cacheShare)}</td>
              <td>{formatLocalDateTime(row.lastActiveAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty description="当前筛选下没有组织统计数据" />
  );
}

function UserTable(props: { rows: OperationsInsightsUserRow[] }) {
  const modelLabel = useModelLabel();
  const [sort, setSort] = useState<SortState<UserSortKey>>({ key: "internalCost", direction: "desc" });
  const rows = useMemo(() => sortRows(props.rows, sort, USER_SORT_ACCESSORS), [props.rows, sort]);
  const handleSort = (key: UserSortKey, defaultDirection?: SortDirection) => setSort((current) => nextSortState(current, key, defaultDirection));

  return props.rows.length ? (
    <div className="monitoring-table-wrap">
      <table className="monitoring-table ops-analytics-sortable-table">
        <thead>
          <tr>
            <th aria-sort={sortAria(sort, "user")}>
              <SortableHeader label="用户" sortKey="user" sort={sort} defaultDirection="asc" onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "organizationName")}>
              <SortableHeader label="组织" sortKey="organizationName" sort={sort} defaultDirection="asc" onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "departmentName")}>
              <SortableHeader label="部门" sortKey="departmentName" sort={sort} defaultDirection="asc" onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "sessionCount")}>
              <SortableHeader label="会话数" sortKey="sessionCount" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "requestCount")}>
              <SortableHeader label="问题次数" sortKey="requestCount" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "totalTokens")}>
              <SortableHeader label="总 tokens" sortKey="totalTokens" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "estimatedCost")}>
              <SortableHeader label="预估价值" sortKey="estimatedCost" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "internalCost")}>
              <SortableHeader label="内部价值" sortKey="internalCost" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "topModel")}>
              <SortableHeader label="主模型" sortKey="topModel" sort={sort} defaultDirection="asc" onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "topPath")}>
              <SortableHeader label="主路径" sortKey="topPath" sort={sort} defaultDirection="asc" onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "cacheShare")}>
              <SortableHeader label="缓存占比" sortKey="cacheShare" sort={sort} onSort={handleSort} />
            </th>
            <th aria-sort={sortAria(sort, "lastActiveAt")}>
              <SortableHeader label="最近活跃" sortKey="lastActiveAt" sort={sort} onSort={handleSort} />
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.userId}>
              <td>
                <div className="ops-analytics-cell-stack">
                  <strong>{row.userName}</strong>
                  <span>{row.userEmail || row.userId}</span>
                </div>
              </td>
              <td>{row.organizationName || "—"}</td>
              <td>{row.departmentName || "—"}</td>
              <td>{formatCount(row.sessionCount)}</td>
              <td>{formatCount(row.requestCount)}</td>
              <td>{formatCount(row.totalTokens)}</td>
              <td>{formatUsdAmount(row.estimatedCost)}</td>
              <td>{formatUsdAmount(row.internalCost)}</td>
              <td>{modelLabel(row.topModel)}</td>
              <td>{row.topPath}</td>
              <td>{formatPercent(row.cacheShare)}</td>
              <td>{formatLocalDateTime(row.lastActiveAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty description="当前筛选下没有用户统计数据" />
  );
}

function SessionTable(props: {
  rows: OperationsInsightsSessionRow[];
  sort: SortState<SessionSortKey>;
  onSort: (key: SessionSortKey, defaultDirection?: SortDirection) => void;
}) {
  const modelLabel = useModelLabel();
  return props.rows.length ? (
    <div className="monitoring-table-wrap">
      <table className="monitoring-table ops-analytics-sortable-table">
        <thead>
          <tr>
            <th aria-sort={sortAria(props.sort, "sessionId")}>
              <SortableHeader label="会话" sortKey="sessionId" sort={props.sort} defaultDirection="asc" onSort={props.onSort} />
            </th>
            <th aria-sort={sortAria(props.sort, "userName")}>
              <SortableHeader label="用户 / 组织" sortKey="userName" sort={props.sort} defaultDirection="asc" onSort={props.onSort} />
            </th>
            <th aria-sort={sortAria(props.sort, "model")}>
              <SortableHeader label="模型" sortKey="model" sort={props.sort} defaultDirection="asc" onSort={props.onSort} />
            </th>
            <th aria-sort={sortAria(props.sort, "entryLabel")}>
              <SortableHeader label="入口" sortKey="entryLabel" sort={props.sort} defaultDirection="asc" onSort={props.onSort} />
            </th>
            <th aria-sort={sortAria(props.sort, "pathLabel")}>
              <SortableHeader label="路径" sortKey="pathLabel" sort={props.sort} defaultDirection="asc" onSort={props.onSort} />
            </th>
            <th aria-sort={sortAria(props.sort, "requestCount")}>
              <SortableHeader label="问题次数" sortKey="requestCount" sort={props.sort} onSort={props.onSort} />
            </th>
            <th aria-sort={sortAria(props.sort, "inputTokens")}>
              <SortableHeader label="输入" sortKey="inputTokens" sort={props.sort} onSort={props.onSort} />
            </th>
            <th aria-sort={sortAria(props.sort, "cachedInputTokens")}>
              <SortableHeader label="缓存读取" sortKey="cachedInputTokens" sort={props.sort} onSort={props.onSort} />
            </th>
            <th aria-sort={sortAria(props.sort, "cacheWriteTokens")}>
              <SortableHeader label="缓存写入" sortKey="cacheWriteTokens" sort={props.sort} onSort={props.onSort} />
            </th>
            <th aria-sort={sortAria(props.sort, "outputTokens")}>
              <SortableHeader label="输出" sortKey="outputTokens" sort={props.sort} onSort={props.onSort} />
            </th>
            <th aria-sort={sortAria(props.sort, "totalTokens")}>
              <SortableHeader label="总 tokens" sortKey="totalTokens" sort={props.sort} onSort={props.onSort} />
            </th>
            <th aria-sort={sortAria(props.sort, "estimatedCost")}>
              <SortableHeader label="预估价值" sortKey="estimatedCost" sort={props.sort} onSort={props.onSort} />
            </th>
            <th aria-sort={sortAria(props.sort, "internalCost")}>
              <SortableHeader label="内部价值" sortKey="internalCost" sort={props.sort} onSort={props.onSort} />
            </th>
            <th aria-sort={sortAria(props.sort, "lastActiveAt")}>
              <SortableHeader label="最近活跃" sortKey="lastActiveAt" sort={props.sort} onSort={props.onSort} />
            </th>
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row) => {
            const detailHref = buildConversationRecordHref(row);
            return (
              <tr key={row.sessionId}>
                <td>
                  <div className="ops-analytics-cell-stack ops-analytics-code-stack">
                    {detailHref ? (
                      <a className="ops-analytics-session-link" href={detailHref} title="打开对话记录">
                        {row.sessionId}
                      </a>
                    ) : (
                      <strong>{row.sessionId}</strong>
                    )}
                    <span>{row.threadId || "无 thread"}</span>
                    {row.upstreamWaitCount ? (
                      <span title="模型服务拒绝请求（容量不足或限流）后等待重试的次数；详情见对话记录">
                        模型繁忙等待 {formatCount(row.upstreamWaitCount)} 次
                      </span>
                    ) : null}
                  </div>
                </td>
                <td>
                  <div className="ops-analytics-cell-stack">
                    <strong>{row.userName}</strong>
                    <span>{row.organizationName || "未关联组织"}</span>
                  </div>
                </td>
                <td>{modelLabel(row.model)}</td>
                <td>{row.entryLabel}</td>
                <td>{row.pathLabel}</td>
                <td>{formatCount(row.requestCount)}</td>
                <td>{formatCount(row.inputTokens)}</td>
                <td>{formatCount(row.cachedInputTokens)}</td>
                <td>{formatCount(row.cacheWriteTokens)}</td>
                <td>{formatCount(row.outputTokens)}</td>
                <td>
                  <div className="ops-analytics-cell-stack">
                    <strong>{formatCount(row.totalTokens)}</strong>
                    <span>均值 {formatCount(Math.round(row.avgTokensPerRequest))}/题</span>
                  </div>
                </td>
                <td>{formatUsdAmount(row.estimatedCost)}</td>
                <td>
                  <div className="ops-analytics-cell-stack">
                    <strong>{formatUsdAmount(row.internalCost)}</strong>
                    <span>缓存 {formatPercent(row.cacheShare)}</span>
                  </div>
                </td>
                <td>
                  <div className="ops-analytics-cell-stack">
                    <strong>{formatLocalDateTime(row.lastActiveAt)}</strong>
                    <span>首条 {formatLocalDateTime(row.firstActiveAt)}</span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty description="当前筛选下没有会话台账" />
  );
}

export function OperationsAnalyticsView() {
  const modelLabel = useModelLabel();
  const [days, setDays] = useState(30);
  const [organizationId, setOrganizationId] = useState<string | undefined>();
  const [model, setModel] = useState<string | undefined>();
  const [path, setPath] = useState<string | undefined>();
  const [entry, setEntry] = useState<string | undefined>();
  const [query, setQuery] = useState("");
  const [sessionPage, setSessionPage] = useState(1);
  const [sessionPageSize, setSessionPageSize] = useState(20);
  const [sessionSort, setSessionSort] = useState<SortState<SessionSortKey>>({ key: "lastActiveAt", direction: "desc" });
  const [activeTab, setActiveTab] = useState<OperationsAnalyticsTab>("overview");
  const [refreshToken, setRefreshToken] = useState(0);
  const loadedRefreshTokenRef = useRef(refreshToken);

  const [data, setData] = useState<OperationsInsightsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState("");

  // Wait for a typing pause so each keystroke does not start its own request.
  const [deferredQuery, setDeferredQuery] = useState("");
  useEffect(() => {
    const next = query.trim();
    if (next === deferredQuery) return;
    const timer = window.setTimeout(() => setDeferredQuery(next), next ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [query, deferredQuery]);
  const timeZone = useMemo(() => resolveLocalTimeZone(), []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorText("");
    const refresh = loadedRefreshTokenRef.current !== refreshToken;
    loadedRefreshTokenRef.current = refreshToken;

    fetchOperationsInsights({
      days,
      timezone: timeZone,
      organizationId,
      model,
      path,
      entry,
      query: deferredQuery || undefined,
      sessionPage,
      sessionPageSize,
      sessionSortKey: sessionSort.key,
      sessionSortDirection: sessionSort.direction,
      refresh
    })
      .then((response) => {
        if (!active) return;
        setData(response);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setErrorText(error instanceof Error ? error.message : "加载运营分析失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    days,
    timeZone,
    organizationId,
    model,
    path,
    entry,
    deferredQuery,
    sessionPage,
    sessionPageSize,
    sessionSort.key,
    sessionSort.direction,
    refreshToken
  ]);

  const handleSessionSort = (key: SessionSortKey, defaultDirection?: SortDirection) => {
    setSessionSort((current) => nextSortState(current, key, defaultDirection));
    setSessionPage(1);
  };

  const valueHint =
    data && data.summary.estimatedCost === "0.000000" && data.summary.internalCost === "0.000000"
      ? "当前价值为 0，说明模型定价尚未配置或未命中成本档。"
      : "价值按每 1M tokens 的模型定价折算；内部价值 = 预估价值 × 内部成本系数。";
  const summary = data?.summary;
  const finishedAnswers = summary ? summary.successfulRequestCount + summary.failedRequestCount + summary.cancelledRequestCount + summary.callerDisconnectedRequestCount : 0;

  return (
    <div className="admin-page-container ops-analytics-page">
      <section className="ops-analytics-toolbar" aria-label="筛选">
        <Segmented
          className="ops-analytics-days"
          size="small"
          aria-label="时间窗口"
          value={days}
          options={DAY_OPTIONS}
          onChange={(value) => {
            setDays(Number(value));
            setSessionPage(1);
          }}
        />
        <Select
          size="small"
          allowClear
          aria-label="组织"
          placeholder="全部组织"
          popupMatchSelectWidth={false}
          value={organizationId}
          options={data?.options.organizations ?? []}
          onChange={(value) => {
            setOrganizationId(value);
            setSessionPage(1);
          }}
        />
        <Select
          size="small"
          allowClear
          aria-label="模型"
          placeholder="全部模型"
          popupMatchSelectWidth={false}
          value={model}
          options={(data?.options.models ?? []).map((option) => ({ ...option, label: modelLabel(option.value) }))}
          onChange={(value) => {
            setModel(value);
            setSessionPage(1);
          }}
        />
        <Select
          size="small"
          allowClear
          aria-label="路径"
          placeholder="全部路径"
          popupMatchSelectWidth={false}
          value={path}
          options={data?.options.paths ?? []}
          onChange={(value) => {
            setPath(value);
            setSessionPage(1);
          }}
        />
        <Select
          size="small"
          allowClear
          aria-label="入口"
          placeholder="全部入口"
          popupMatchSelectWidth={false}
          value={entry}
          options={data?.options.entries ?? []}
          onChange={(value) => {
            setEntry(value);
            setSessionPage(1);
          }}
        />
        <Input
          className="ops-analytics-search"
          size="small"
          allowClear
          aria-label="搜索"
          name="ops-analytics-search"
          autoComplete="off"
          spellCheck={false}
          prefix={<Search size={14} aria-hidden="true" />}
          value={query}
          placeholder="搜索用户、组织、会话、线程或路径"
          onChange={(event) => {
            setQuery(event.target.value);
            setSessionPage(1);
          }}
        />
        <Tooltip title="重新拉取">
          <Button
            size="small"
            aria-label="重新拉取"
            loading={loading && Boolean(data)}
            icon={<RefreshCcw size={14} aria-hidden="true" />}
            onClick={() => setRefreshToken((current) => current + 1)}
          />
        </Tooltip>
      </section>

      {errorText ? <Alert type="error" showIcon className="admin-alert-inline" message={errorText} /> : null}

      {loading && !data ? (
        <div className="ops-analytics-loading">
          <Spin size="large" />
        </div>
      ) : null}

      {data && summary ? (
        <>
          <section className="ops-summary-grid" aria-label="业务运营关键指标">
            <SummaryCard
              label="回答成功率"
              value={summary.successfulRequestCount + summary.failedRequestCount ? formatPercent(summary.successRate) : "—"}
              caption={
                summary.upstreamWaitedRequestCount
                  ? `成功 ÷（成功 + 失败），用户中止和调用方断开不计入；${formatCount(summary.upstreamWaitedRequestCount)} 个回答因模型繁忙等待重试 ${formatCount(summary.upstreamWaitCount ?? 0)} 次，约 ${formatCount(Math.round((summary.upstreamWaitTotalMs ?? 0) / 60_000))} 分钟`
                  : "成功 ÷（成功 + 失败），用户中止和调用方断开不计入"
              }
              bar={
                finishedAnswers
                  ? {
                      label: `成功 ${formatCount(summary.successfulRequestCount)}，失败 ${formatCount(summary.failedRequestCount)}，用户中止 ${formatCount(summary.cancelledRequestCount)}，调用方断开 ${formatCount(summary.callerDisconnectedRequestCount)}`,
                      segments: [
                        { key: "success", share: summary.successfulRequestCount / finishedAnswers, label: `成功 ${formatCount(summary.successfulRequestCount)}` },
                        { key: "failed", share: summary.failedRequestCount / finishedAnswers, label: `失败 ${formatCount(summary.failedRequestCount)}` },
                        { key: "cancelled", share: summary.cancelledRequestCount / finishedAnswers, label: `用户中止 ${formatCount(summary.cancelledRequestCount)}` },
                        { key: "disconnected", share: summary.callerDisconnectedRequestCount / finishedAnswers, label: `调用方断开 ${formatCount(summary.callerDisconnectedRequestCount)}` }
                      ]
                    }
                  : undefined
              }
              stats={[
                { label: "成功", value: formatCount(summary.successfulRequestCount) },
                { label: "失败", value: formatCount(summary.failedRequestCount) },
                { label: "用户中止", value: formatCount(summary.cancelledRequestCount) },
                { label: "调用方断开", value: formatCount(summary.callerDisconnectedRequestCount), title: "外部系统在回答完成前断开连接，通常是对方设置的超时" }
              ]}
            />
            <SummaryCard
              label="问题次数"
              value={formatCount(summary.totalRequests)}
              caption={`每会话 ${summary.avgRequestsPerSession} 个问题`}
              stats={[
                { label: "活跃用户", value: formatCount(summary.totalUsers) },
                { label: "有效会话", value: formatCount(summary.totalSessions) },
                { label: "活跃组织", value: formatCount(summary.totalOrganizations) }
              ]}
            />
            <SummaryCard
              label="缓存占比"
              value={formatPercent(summary.cacheShare)}
              caption="缓存命中的输入 tokens 占全部输入"
              bar={{
                label: `缓存命中 ${formatPercent(summary.cacheShare)}`,
                segments: [
                  { key: "cached", share: summary.cacheShare, label: `缓存命中 ${formatPercent(summary.cacheShare)}` },
                  { key: "uncached", share: 1 - summary.cacheShare, label: `未命中 ${formatPercent(1 - summary.cacheShare)}` }
                ]
              }}
              stats={[
                { label: "总 tokens", value: formatCompact(summary.totalTokens), title: formatCount(summary.totalTokens) },
                { label: "每问题", value: formatCompact(Math.round(summary.avgTokensPerRequest)), title: `${formatCount(Math.round(summary.avgTokensPerRequest))} tokens` },
                { label: "缓存写入", value: formatCompact(summary.cacheWriteTokens), title: formatCount(summary.cacheWriteTokens) }
              ]}
            />
            <SummaryCard
              label="内部价值"
              value={formatUsdAmount(summary.internalCost)}
              caption="计入平台成本的业务使用价值"
              stats={[
                { label: "预估价值", value: formatUsdAmount(summary.estimatedCost) },
                { label: "每问题", value: formatUsdAmount(summary.avgInternalCostPerRequest) }
              ]}
            />
          </section>

          <p className="ops-analytics-context-line">
            <span>
              {formatLocalDateTime(data.window.from)} – {formatLocalDateTime(data.window.to)}
            </span>
            <span aria-hidden="true">·</span>
            <span>仅统计用户与渠道请求，不含后台安全审核</span>
            <Tooltip title={valueHint}>
              <button type="button" className="ops-analytics-context-help" aria-label={`价值口径：${valueHint}`}>
                <Info size={13} aria-hidden="true" />
                价值口径
              </button>
            </Tooltip>
          </p>

          <Tabs
            className="ops-analytics-tabs"
            activeKey={activeTab}
            onChange={(key) => setActiveTab(key as OperationsAnalyticsTab)}
            items={[
              {
                key: "overview",
                label: "趋势总览",
                children: (
                  <div className="ops-analytics-tab-panel ops-analytics-overview">
                    <OperationsTrendCharts rows={data.trends} />
                    <TableShell
                      title="每日明细"
                      subtitle="按本地时区汇总；成功率不含用户中止和调用方断开，悬停可看各类次数。周额度来自上游小时快照，未采集时显示 —。"
                    >
                      <TrendTable rows={data.trends} />
                    </TableShell>
                  </div>
                )
              },
              {
                key: "breakdowns",
                label: "分布",
                children: (
                  <div className="ops-analytics-breakdown-grid ops-analytics-tab-panel">
                    <BreakdownPanel
                      title="路径分布"
                      subtitle="看问题最终落到哪条运行路径，适合查 Azure / 本地登录态 / 外部 API 的占比。"
                      rows={data.breakdowns.paths}
                      emptyText="当前窗口内没有路径分布数据"
                    />
                    <BreakdownPanel
                      title="模型分布"
                      subtitle="看哪些模型在吞掉 tokens 和价值预算。"
                      rows={data.breakdowns.models.map((row) => ({ ...row, label: modelLabel(row.key) }))}
                      emptyText="当前窗口内没有模型分布数据"
                    />
                    <BreakdownPanel
                      title="入口分布"
                      subtitle="区分 AI 助手工作台和外部 OpenAI API 的消耗结构。"
                      rows={data.breakdowns.entries}
                      emptyText="当前窗口内没有入口分布数据"
                    />
                  </div>
                )
              },
              {
                key: "organizations",
                label: "组织",
                children: (
                  <TableShell title="组织透视" subtitle="适合运营看哪个组织最耗资源、最常用什么模型、主要走哪条路径。">
                    <OrganizationTable rows={data.organizations} />
                  </TableShell>
                )
              },
              {
                key: "users",
                label: "用户",
                children: (
                  <TableShell title="用户透视" subtitle="适合排查个人使用强度、模型偏好、缓存命中和最近活跃。">
                    <UserTable rows={data.users} />
                  </TableShell>
                )
              },
              {
                key: "sessions",
                label: "会话台账",
                children: (
                  <TableShell
                    title="会话台账"
                    subtitle="仅列出真实业务会话；security_review 等后台任务不进入台账。点击会话 ID 可打开对应对话记录。"
                    action={
                      <div className="ops-analytics-session-meta">
                        <span>共 {formatCount(data.sessions.totalItems)} 条</span>
                      </div>
                    }
                  >
                    <SessionTable rows={data.sessions.items} sort={sessionSort} onSort={handleSessionSort} />
                    {data.sessions.totalItems > 0 ? (
                      <div className="ops-analytics-pagination">
                        <Pagination
                          current={data.sessions.page}
                          pageSize={data.sessions.pageSize}
                          total={data.sessions.totalItems}
                          showSizeChanger
                          pageSizeOptions={["10", "20", "50", "100"]}
                          onChange={(page, nextPageSize) => {
                            setSessionPage(page);
                            if (nextPageSize !== sessionPageSize) {
                              setSessionPageSize(nextPageSize);
                            }
                          }}
                        />
                      </div>
                    ) : null}
                  </TableShell>
                )
              },
              {
                key: "security",
                label: "安全审核",
                children: <SecurityReviewCostPanel data={data.securityReview} />
              }
            ]}
          />
        </>
      ) : null}
    </div>
  );
}

export default OperationsAnalyticsView;
