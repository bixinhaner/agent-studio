import { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Award,
  Calculator as CalculatorIcon,
  CircleAlert,
  CircleDashed,
  ImageOff,
  ExternalLink,
  Music,
  Play,
  VideoOff,
  RotateCcw,
  Search,
  Wrench,
  ArrowDownRight,
  ArrowUpRight,
  ChartColumn,
  Check,
  ChevronRight,
  CircleCheck,
  Copy,
  Download,
  Info,
  Lightbulb,
  OctagonX,
  Sparkles,
  Table2,
  TriangleAlert,
  X,
  type LucideIcon
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import { A2UI_REMARK_PLUGINS, A2uiLink } from "./a2ui-link-context";
import { createComponentImplementation, type ReactA2uiComponentProps } from "@a2ui/react";
import type { ComponentApi } from "@a2ui/web_core/catalog";
import { portalComponentApis } from "./a2ui-catalog";
import { buildCalculatorModel, evaluateCalculator, formatCalculatorValue } from "./a2ui-formula";
import { A2uiImageResolverContext, resolveA2uiMediaUrl } from "./a2ui-image-context";
import { PORTAL_ICONS, portalIcon } from "./a2ui-icons";
import { useA2uiChrome, type A2uiChrome } from "./a2ui-chrome";
import { tableToCsv, tableToHtml, tableToTsv } from "./a2ui-table-export";
import { fixEscapedLineBreaks } from "./a2ui-text";
import { PORTAL_LIKELIHOODS, type PortalA2uiComponentName } from "./a2ui-portal-components";
import "./a2ui-components.css";

/*
 * React renderers for agent-studio's own A2UI components
 * (`a2ui-portal-components.ts`). Values arrive resolved by the A2UI binder;
 * everything the model wrote is treated as untrusted display data: text goes
 * through React or Markdown without raw HTML, and malformed values degrade to
 * an empty state instead of throwing.
 */

type AnyProps = Record<string, unknown>;
type ChildRef = string | { id: string; basePath?: string };
type RendererProps = ReactA2uiComponentProps<AnyProps>;

const MAX_ROWS = 200;
const MAX_SERIES = 4;
const MAX_POINTS = 24;
const MAX_SLICES = 6;

function text(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const cleaned = value.replace(/[,，\s]/g, "").replace(/%$/, "");
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function record(value: unknown): AnyProps {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as AnyProps) : {};
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

const TONES = ["neutral", "info", "success", "warning", "danger", "brand"] as const;
type Tone = (typeof TONES)[number];

const inlineMarkdownComponents = {
  p: ({ children }: { children?: ReactNode }) => <>{children}</>,
  a: A2uiLink
};
const blockMarkdownComponents = { a: A2uiLink };

/** Inline Markdown (bold, code, links) for short cells and labels. */
function InlineMarkdown({ value }: { value: unknown }) {
  const source = fixEscapedLineBreaks(text(value));
  if (!source) return null;
  if (!/[*_`[~]/.test(source)) return <>{source}</>;
  return (
    <ReactMarkdown
      remarkPlugins={A2UI_REMARK_PLUGINS}
      allowedElements={["p", "strong", "em", "del", "code", "a", "br"]}
      unwrapDisallowed
      components={inlineMarkdownComponents}
    >
      {source}
    </ReactMarkdown>
  );
}

function BlockMarkdown({ value }: { value: unknown }) {
  const source = fixEscapedLineBreaks(text(value));
  if (!source) return null;
  return (
    <div className="a2ui-markdown">
      <ReactMarkdown remarkPlugins={A2UI_REMARK_PLUGINS} components={blockMarkdownComponents}>{source}</ReactMarkdown>
    </div>
  );
}

function renderChild(buildChild: RendererProps["buildChild"], child: unknown): ReactNode {
  if (typeof child === "string") return buildChild(child);
  const ref = child as ChildRef | undefined;
  if (ref && typeof ref === "object" && typeof ref.id === "string") return buildChild(ref.id, ref.basePath);
  return null;
}

// ---------------------------------------------------------------- Table

function rowCells(row: unknown, columns: string[]): unknown[] {
  if (Array.isArray(row)) return row;
  const values = record(row);
  if (columns.length && columns.some((column) => column in values)) return columns.map((column) => values[column]);
  return Object.values(values);
}

/** Copy (pastes as a table into Excel, Sheets or a document) and CSV download for a card table. */
function TableTools(props: { columns: string[]; rows: unknown[][]; width: number; caption: string }) {
  const c = useA2uiChrome();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const grid = () => ({ columns: props.columns, rows: props.rows, width: props.width });
  const copy = async () => {
    const tsv = tableToTsv(grid());
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/plain": new Blob([tsv], { type: "text/plain" }),
            "text/html": new Blob([tableToHtml(grid())], { type: "text/html" })
          })
        ]);
      } else {
        await navigator.clipboard?.writeText(tsv);
      }
      setCopied(true);
    } catch {
      return;
    }
  };
  const download = () => {
    const blob = new Blob(["\ufeff", tableToCsv(grid())], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(props.caption || props.columns[0] || "table").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40) || "table"}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="a2ui-x-table-tools">
      <button type="button" className="a2ui-x-link-button" data-lc-event="table_copy" onClick={() => void copy()}>
        {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        {copied ? c.copied : c.copyTable}
      </button>
      <button type="button" className="a2ui-x-link-button" data-lc-event="table_csv" onClick={download}>
        <Download size={14} aria-hidden="true" />
        {c.downloadCsv}
      </button>
    </div>
  );
}

function TableView({ props, showTools = true }: RendererProps & { showTools?: boolean }) {
  const c = useA2uiChrome();
  const columns = list(props.columns).map(text);
  const rows = list(props.rows).slice(0, MAX_ROWS).map((row) => rowCells(row, columns));
  const width = Math.max(columns.length, ...rows.map((row) => row.length), 0);
  const highlight = text(props.highlight).trim();
  const highlightLabel = text(props.highlightLabel).trim();
  const numericColumns = Array.from({ length: width }, (_, index) =>
    rows.length > 0 && rows.every((row) => row[index] === undefined || row[index] === "" || toNumber(row[index]) !== null)
  );
  if (!width) return <div className="a2ui-x-empty">{c.empty}</div>;
  return (
    <figure className="a2ui-x-table">
      {showTools ? <TableTools columns={columns} rows={rows} width={width} caption={text(props.caption)} /> : null}
      <div className="a2ui-x-table-scroll" tabIndex={0}>
        <table>
          {columns.length ? (
            <thead>
              <tr>
                {Array.from({ length: width }, (_, index) => (
                  <th key={index} scope="col" data-numeric={numericColumns[index] || undefined}>
                    {columns[index] ?? ""}
                  </th>
                ))}
              </tr>
            </thead>
          ) : null}
          <tbody>
            {rows.map((row, rowIndex) => {
              const highlighted = Boolean(highlight) && text(row[0]).replace(/\*/g, "").trim() === highlight.replace(/\*/g, "");
              return (
                <tr key={rowIndex} data-highlight={highlighted || undefined}>
                  {Array.from({ length: width }, (_, index) => (
                    <td key={index} data-numeric={numericColumns[index] || undefined}>
                      <InlineMarkdown value={row[index]} />
                      {highlighted && index === 0 ? (
                        highlightLabel ? (
                          <span className="a2ui-x-pick">{highlightLabel}</span>
                        ) : (
                          <span className="a2ui-x-pick" data-icon-only aria-label={c.recommended}>
                            <Award size={12} strokeWidth={2.4} aria-hidden="true" />
                          </span>
                        )
                      ) : null}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {props.caption ? (
        <figcaption>
          <InlineMarkdown value={props.caption} />
        </figcaption>
      ) : null}
    </figure>
  );
}

// ---------------------------------------------------------------- Chart

type Series = { key: string; values: (number | null)[] };
type ChartData = { labels: string[]; series: Series[] };

export function normalizeChartData(raw: unknown): ChartData {
  const rows = list(raw).slice(0, MAX_POINTS).map(record);
  const labels = rows.map((row, index) => text(row.label ?? row.name ?? row.x ?? row.category ?? index + 1));
  const keys: string[] = [];
  for (const row of rows) {
    for (const [key, value] of Object.entries(row)) {
      if (["label", "name", "x", "category"].includes(key) || keys.includes(key)) continue;
      if (toNumber(value) !== null) keys.push(key);
    }
  }
  const series = keys.slice(0, MAX_SERIES).map((key) => ({ key, values: rows.map((row) => toNumber(row[key])) }));
  return { labels, series };
}

/** Rounded axis ticks covering [min, max], always including zero. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  const low = Math.min(0, min);
  const high = Math.max(0, max);
  if (low === high) return [0, 1];
  const rawStep = (high - low) / count;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= rawStep) ?? rawStep;
  const ticks: number[] = [];
  for (let tick = Math.floor(low / step) * step; tick <= high + step * 1e-9; tick += step) {
    ticks.push(Number(tick.toPrecision(12)));
  }
  if (ticks[ticks.length - 1] < high) ticks.push(Number((ticks[ticks.length - 1] + step).toPrecision(12)));
  return ticks;
}

function formatValue(value: number | null, unit: string): string {
  if (value === null) return "—";
  const formatted = Math.abs(value) >= 1000 ? value.toLocaleString() : String(Number(value.toPrecision(6)));
  return unit ? `${formatted}${unit === "%" ? "" : " "}${unit}` : formatted;
}

function useElementWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const next = Math.round(element.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

type Tooltip = { x: number; y: number; title: string; rows: { key: string; value: string; color: number }[] };

function ChartTooltip({ tooltip, width }: { tooltip: Tooltip | null; width: number }) {
  if (!tooltip) return null;
  const left = Math.min(Math.max(tooltip.x, 70), Math.max(width - 70, 70));
  return (
    <div className="a2ui-x-chart-tooltip" style={{ left, top: tooltip.y }} role="status">
      <div className="a2ui-x-chart-tooltip-title">{tooltip.title}</div>
      {tooltip.rows.map((row) => (
        <div key={row.key} className="a2ui-x-chart-tooltip-row">
          <span className="a2ui-x-swatch" data-series={row.color} />
          <span>{row.key}</span>
          <strong>{row.value}</strong>
        </div>
      ))}
    </div>
  );
}

function Legend({ items }: { items: { key: string; detail?: string }[] }) {
  return (
    <div className="a2ui-x-legend">
      {items.map((item, index) => (
        <span key={item.key} className="a2ui-x-legend-item">
          <span className="a2ui-x-swatch" data-series={index + 1} />
          {item.key}
          {item.detail ? <span className="a2ui-x-legend-detail">{item.detail}</span> : null}
        </span>
      ))}
    </div>
  );
}

const AXIS_FONT = 11;

function truncateLabel(label: string, maxChars: number): string {
  return label.length > maxChars ? `${label.slice(0, Math.max(1, maxChars - 1))}…` : label;
}

function lastValue(series: Series): number | null {
  for (let index = series.values.length - 1; index >= 0; index -= 1) {
    if (series.values[index] !== null) return series.values[index];
  }
  return null;
}

/** Vertical bars, lines and areas share one value axis. */
function CartesianChart({ data, type, unit, width }: { data: ChartData; type: "bar" | "line" | "area"; unit: string; width: number }) {
  const [tooltip, setTooltip] = useState<Tooltip | null>(null);
  const height = 220;
  const values = data.series.flatMap((series) => series.values).filter((value): value is number => value !== null);
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const low = ticks[0];
  const high = ticks[ticks.length - 1];
  const tickLabels = ticks.map((tick) => formatValue(tick, ""));
  const left = Math.min(64, 12 + Math.max(...tickLabels.map((label) => label.length)) * 6.5);
  const right = 12;
  const top = 10;
  const bottom = 28;
  const plotWidth = Math.max(40, width - left - right);
  const plotHeight = height - top - bottom;
  const count = data.labels.length;
  const y = (value: number) => top + plotHeight - ((value - low) / (high - low || 1)) * plotHeight;
  const band = plotWidth / Math.max(count, 1);
  const xCenter = (index: number) => (type === "bar" ? left + band * index + band / 2 : left + (count <= 1 ? plotWidth / 2 : (plotWidth * index) / (count - 1)));
  const labelEvery = Math.max(1, Math.ceil((count * 56) / plotWidth));
  const maxLabelChars = Math.max(3, Math.floor((band * labelEvery) / 7));

  const pointTooltip = (index: number, yPos: number): Tooltip => ({
    x: xCenter(index),
    y: Math.max(0, yPos - 8),
    title: data.labels[index],
    rows: data.series.map((series, seriesIndex) => ({ key: series.key, value: formatValue(series.values[index], unit), color: seriesIndex + 1 }))
  });

  const onPointerMove = useCallback(
    (event: React.PointerEvent<SVGRectElement>) => {
      if (type === "bar") return;
      const rect = event.currentTarget.getBoundingClientRect();
      const offset = event.clientX - rect.left;
      const index = count <= 1 ? 0 : Math.round((offset / rect.width) * (count - 1));
      const clamped = Math.min(Math.max(index, 0), count - 1);
      const top = Math.min(...data.series.map((series) => (series.values[clamped] === null ? height : y(series.values[clamped] as number))));
      setTooltip(pointTooltip(clamped, top));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [type, count, data, width, unit]
  );

  const gradientId = useId().replace(/:/g, "");
  const zeroY = y(Math.max(low, Math.min(0, high)));
  const groupWidth = Math.min(band * 0.72, 24 * data.series.length + 2 * (data.series.length - 1));
  const barWidth = Math.max(2, (groupWidth - 2 * (data.series.length - 1)) / data.series.length);
  const activeIndex = tooltip ? data.labels.indexOf(tooltip.title) : -1;

  return (
    <div className="a2ui-x-chart-plot" onPointerLeave={() => setTooltip(null)}>
      <svg width={width} height={height} role="img" aria-label={data.series.map((series) => series.key).join("、")}>
        <defs>
          {data.series.map((series, seriesIndex) => (
            <linearGradient key={series.key} id={`${gradientId}-${seriesIndex}`} data-series={seriesIndex + 1} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" className="a2ui-x-stop-top" data-kind={type} />
              <stop offset="100%" className="a2ui-x-stop-bottom" data-kind={type} />
            </linearGradient>
          ))}
        </defs>
        {ticks.map((tick, index) => (
          <g key={tick}>
            <line className="a2ui-x-grid" x1={left} x2={left + plotWidth} y1={y(tick)} y2={y(tick)} data-zero={tick === 0 || undefined} />
            <text className="a2ui-x-axis" x={left - 6} y={y(tick)} dy="0.32em" textAnchor="end" fontSize={AXIS_FONT}>
              {tickLabels[index]}
            </text>
          </g>
        ))}
        {data.labels.map((label, index) =>
          index % labelEvery === 0 || (type !== "bar" && index === count - 1 && (count - 1) % labelEvery >= labelEvery / 2) ? (
            <text
              key={index}
              className="a2ui-x-axis"
              x={xCenter(index)}
              y={height - 10}
              textAnchor={type !== "bar" && count > 1 && index === 0 ? "start" : type !== "bar" && count > 1 && index === count - 1 ? "end" : "middle"}
              fontSize={AXIS_FONT}
            >
              {truncateLabel(label, maxLabelChars)}
              <title>{label}</title>
            </text>
          ) : null
        )}
        {type === "bar"
          ? data.series.map((series, seriesIndex) =>
              series.values.map((value, index) => {
                if (value === null) return null;
                const x = xCenter(index) - groupWidth / 2 + seriesIndex * (barWidth + 2);
                const yValue = y(value);
                const barTop = Math.min(yValue, zeroY);
                const barHeight = Math.max(1, Math.abs(zeroY - yValue));
                const radius = Math.min(4, barWidth / 2, barHeight);
                const up = value >= 0;
                const path = up
                  ? `M${x},${barTop + barHeight}V${barTop + radius}Q${x},${barTop} ${x + radius},${barTop}H${x + barWidth - radius}Q${x + barWidth},${barTop} ${x + barWidth},${barTop + radius}V${barTop + barHeight}Z`
                  : `M${x},${barTop}V${barTop + barHeight - radius}Q${x},${barTop + barHeight} ${x + radius},${barTop + barHeight}H${x + barWidth - radius}Q${x + barWidth},${barTop + barHeight} ${x + barWidth},${barTop + barHeight - radius}V${barTop}Z`;
                return (
                  <path
                    key={`${seriesIndex}-${index}`}
                    className="a2ui-x-mark a2ui-x-bar"
                    data-series={seriesIndex + 1}
                    data-dim={activeIndex >= 0 && activeIndex !== index ? true : undefined}
                    data-negative={up ? undefined : true}
                    style={{ fill: `url(#${gradientId}-${seriesIndex})`, animationDelay: `${Math.min(index * 30, 360)}ms` }}
                    d={path}
                  />
                );
              })
            )
          : data.series.map((series, seriesIndex) => {
              const points = series.values
                .map((value, index) => (value === null ? null : ([xCenter(index), y(value)] as const)))
                .filter((point): point is readonly [number, number] => point !== null);
              if (!points.length) return null;
              const line = points.map(([px, py], index) => `${index ? "L" : "M"}${px},${py}`).join("");
              return (
                <g key={series.key}>
                  {type === "area" ? (
                    <path
                      className="a2ui-x-area"
                      data-series={seriesIndex + 1}
                      style={{ fill: `url(#${gradientId}-${seriesIndex})` }}
                      d={`${line}L${points[points.length - 1][0]},${zeroY}L${points[0][0]},${zeroY}Z`}
                    />
                  ) : null}
                  <path className="a2ui-x-line" data-series={seriesIndex + 1} d={line} pathLength={1} />
                  {activeIndex < 0 ? (
                    <circle className="a2ui-x-dot a2ui-x-dot-end" data-series={seriesIndex + 1} cx={points[points.length - 1][0]} cy={points[points.length - 1][1]} r={4} />
                  ) : null}
                  {activeIndex < 0 && data.series.length <= 2 && lastValue(series) !== null ? (
                    <text
                      className="a2ui-x-end-label"
                      x={points[points.length - 1][0] - 6}
                      y={points[points.length - 1][1] - 10}
                      textAnchor="end"
                      fontSize={12}
                    >
                      {formatValue(lastValue(series), unit)}
                    </text>
                  ) : null}
                </g>
              );
            })}
        {type !== "bar" && activeIndex >= 0 ? (
          <g>
            <line className="a2ui-x-crosshair" x1={xCenter(activeIndex)} x2={xCenter(activeIndex)} y1={top} y2={top + plotHeight} />
            {data.series.map((series, seriesIndex) =>
              series.values[activeIndex] === null ? null : (
                <circle
                  key={series.key}
                  className="a2ui-x-dot"
                  data-series={seriesIndex + 1}
                  cx={xCenter(activeIndex)}
                  cy={y(series.values[activeIndex] as number)}
                  r={4}
                />
              )
            )}
          </g>
        ) : null}
        {type === "bar" ? (
          data.labels.map((label, index) => (
            <rect
              key={label + index}
              className="a2ui-x-hit"
              x={left + band * index}
              y={top}
              width={band}
              height={plotHeight}
              onPointerEnter={() => {
                const tops = data.series.map((series) => (series.values[index] === null ? zeroY : y(series.values[index] as number)));
                setTooltip(pointTooltip(index, Math.min(...tops)));
              }}
            />
          ))
        ) : (
          <rect className="a2ui-x-hit" x={left} y={top} width={plotWidth} height={plotHeight} onPointerMove={onPointerMove} />
        )}
      </svg>
      <ChartTooltip tooltip={tooltip} width={width} />
    </div>
  );
}

function HorizontalBarChart({ data, unit, width }: { data: ChartData; unit: string; width: number }) {
  const values = data.series.flatMap((series) => series.values).filter((value): value is number => value !== null);
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const labelWidth = Math.min(Math.round(width * 0.36), 9 + Math.max(...data.labels.map((label) => label.length)) * 13);
  const valueWidth = 12 + Math.max(...values.map((value) => formatValue(value, unit).length)) * 7;
  const plotWidth = Math.max(40, width - labelWidth - valueWidth - 8);
  const scale = (value: number) => (Math.abs(value) / (max - min || 1)) * plotWidth;
  const zeroX = labelWidth + 8 + scale(min);
  return (
    <div className="a2ui-x-hbar" role="list">
      {data.labels.map((label, index) => (
        <div key={label + index} className="a2ui-x-hbar-row" role="listitem">
          <span className="a2ui-x-hbar-label" style={{ width: labelWidth }} title={label}>
            {label}
          </span>
          <span className="a2ui-x-hbar-bars" style={{ width: plotWidth + valueWidth }}>
            {data.series.map((series, seriesIndex) => {
              const value = series.values[index];
              return (
                <span key={series.key} className="a2ui-x-hbar-line" title={`${series.key}: ${formatValue(value, unit)}`}>
                  <span className="a2ui-x-hbar-track" style={{ width: plotWidth }} aria-hidden="true" />
                  <span
                    className="a2ui-x-hbar-bar"
                    data-series={seriesIndex + 1}
                    data-negative={value !== null && value < 0 ? true : undefined}
                    style={{
                      animationDelay: `${Math.min(index * 40, 400)}ms`,
                      width: value === null ? 0 : Math.max(2, scale(value)),
                      marginLeft: value !== null && value < 0 ? zeroX - labelWidth - 8 - scale(value) : zeroX - labelWidth - 8
                    }}
                  />
                  <span className="a2ui-x-hbar-value">{formatValue(value, unit)}</span>
                </span>
              );
            })}
          </span>
        </div>
      ))}
    </div>
  );
}

function arcPath(cx: number, cy: number, outer: number, inner: number, start: number, end: number): string {
  const point = (radius: number, angle: number) => [cx + radius * Math.sin(angle), cy - radius * Math.cos(angle)] as const;
  const large = end - start > Math.PI ? 1 : 0;
  const [x1, y1] = point(outer, start);
  const [x2, y2] = point(outer, end);
  if (inner <= 0) return `M${cx},${cy}L${x1},${y1}A${outer},${outer} 0 ${large} 1 ${x2},${y2}Z`;
  const [x3, y3] = point(inner, end);
  const [x4, y4] = point(inner, start);
  return `M${x1},${y1}A${outer},${outer} 0 ${large} 1 ${x2},${y2}L${x3},${y3}A${inner},${inner} 0 ${large} 0 ${x4},${y4}Z`;
}

function PieChart({ data, unit, donut }: { data: ChartData; unit: string; donut: boolean }) {
  const c = useA2uiChrome();
  const [active, setActive] = useState(-1);
  const series = data.series[0];
  let slices = data.labels.map((label, index) => ({ label, value: Math.max(0, series?.values[index] ?? 0) })).filter((slice) => slice.value > 0);
  if (slices.length > MAX_SLICES) {
    const sorted = [...slices].sort((a, b) => b.value - a.value);
    const rest = sorted.slice(MAX_SLICES - 1).reduce((sum, slice) => sum + slice.value, 0);
    slices = [...sorted.slice(0, MAX_SLICES - 1), { label: c.other, value: rest }];
  }
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  if (!total) return <div className="a2ui-x-empty">{c.empty}</div>;
  const size = 168;
  const outer = size / 2 - 2;
  const inner = donut ? outer * 0.6 : 0;
  let angle = 0;
  const percent = (value: number) => `${Math.round((value / total) * 1000) / 10}%`;
  return (
    <div className="a2ui-x-pie">
      <svg width={size} height={size} role="img" aria-label={series?.key ?? ""} onPointerLeave={() => setActive(-1)}>
        <g className="a2ui-x-pie-sweep" style={{ transformOrigin: `${size / 2}px ${size / 2}px` }}>
        {slices.map((slice, index) => {
          const start = angle;
          angle += (slice.value / total) * Math.PI * 2;
          const end = slices.length === 1 ? start + Math.PI * 2 - 1e-4 : angle;
          return (
            <path
              key={slice.label}
              className="a2ui-x-mark a2ui-x-slice"
              data-series={(index % 8) + 1}
              data-dim={active >= 0 && active !== index ? true : undefined}
              d={arcPath(size / 2, size / 2, outer, inner, start, end)}
              onPointerEnter={() => setActive(index)}
            >
              <title>{`${slice.label}: ${formatValue(slice.value, unit)}（${percent(slice.value)}）`}</title>
            </path>
          );
        })}
        </g>
        {donut ? (
          <g className="a2ui-x-pie-center-group">
            <text className="a2ui-x-pie-center" x={size / 2} y={size / 2 - 4} textAnchor="middle">
              {active >= 0 ? percent(slices[active].value) : formatValue(total, unit)}
            </text>
            <text className="a2ui-x-pie-center-label" x={size / 2} y={size / 2 + 16} textAnchor="middle" fontSize={12}>
              {active >= 0 ? truncateLabel(slices[active].label, 8) : c.total}
            </text>
          </g>
        ) : null}
      </svg>
      <div className="a2ui-x-pie-legend">
        {slices.map((slice, index) => (
          <div key={slice.label} className="a2ui-x-pie-legend-row" data-active={active === index || undefined} onPointerEnter={() => setActive(index)}>
            <span className="a2ui-x-swatch" data-series={(index % 8) + 1} />
            <span className="a2ui-x-pie-legend-label">{slice.label}</span>
            <span className="a2ui-x-pie-legend-value">{formatValue(slice.value, unit)}</span>
            <span className="a2ui-x-pie-legend-share">{percent(slice.value)}</span>
            <span className="a2ui-x-pie-legend-bar" aria-hidden="true">
              <span data-series={(index % 8) + 1} style={{ width: percent(slice.value), animationDelay: `${index * 60}ms` }} />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ChartView({ props }: RendererProps) {
  const c = useA2uiChrome();
  const type = oneOf(props.type, ["bar", "hbar", "line", "area", "pie", "donut"] as const, "bar");
  const data = useMemo(() => normalizeChartData(props.data), [props.data]);
  const unit = text(props.unit);
  const title = text(props.title);
  const [showTable, setShowTable] = useState(false);
  const [ref, width] = useElementWidth<HTMLDivElement>(560);
  const empty = !data.series.length || !data.labels.length;
  const pie = type === "pie" || type === "donut";
  return (
    <figure className="a2ui-x-chart" ref={ref}>
      <div className="a2ui-x-chart-head">
        {title ? <figcaption className="a2ui-x-chart-title">{title}</figcaption> : <span />}
        {!empty ? (
          <button type="button" className="a2ui-x-link-button" data-lc-event="chart_data" aria-pressed={showTable} onClick={() => setShowTable((current) => !current)}>
            {showTable ? <ChartColumn size={14} aria-hidden="true" /> : <Table2 size={14} aria-hidden="true" />}
            {showTable ? c.showChart : c.showData}
          </button>
        ) : null}
      </div>
      {empty ? (
        <div className="a2ui-x-empty">{c.emptyChart}</div>
      ) : showTable ? (
        <TableView
          props={{
            columns: ["", ...(pie ? data.series.slice(0, 1) : data.series).map((series) => series.key)],
            rows: data.labels.map((label, index) => [label, ...(pie ? data.series.slice(0, 1) : data.series).map((series) => formatValue(series.values[index], unit))])
          }}
          buildChild={() => null}
          context={undefined as never}
          showTools
        />
      ) : pie ? (
        <PieChart data={data} unit={unit} donut={type === "donut"} />
      ) : type === "hbar" ? (
        <HorizontalBarChart data={data} unit={unit} width={width} />
      ) : (
        <CartesianChart data={data} type={type} unit={unit} width={width} />
      )}
      {!empty && !pie && !showTable && data.series.length > 1 ? (
        <div className="a2ui-x-chart-footer">
          <Legend items={data.series.map((series) => ({ key: series.key }))} />
        </div>
      ) : null}
    </figure>
  );
}

// ---------------------------------------------------------------- Small pieces

function deltaDirection(delta: string): "up" | "down" | null {
  const trimmed = delta.trim();
  if (/^[+↑▲]/.test(trimmed) || /上升|增长|提升|\b(up|rise|increase|higher)\b|naik/i.test(trimmed)) return "up";
  if (/^[-−↓▼]/.test(trimmed) || /下降|减少|降低|\b(down|drop|decrease|lower)\b|turun/i.test(trimmed)) return "down";
  return null;
}

/** A small trend line under a metric value. */
function Sparkline({ values, tone }: { values: number[]; tone: string }) {
  const gradientId = useId().replace(/:/g, "");
  if (values.length < 2) return null;
  const width = 120;
  const height = 32;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const x = (index: number) => (index / (values.length - 1)) * width;
  const y = (value: number) => height - 3 - ((value - min) / (max - min || 1)) * (height - 6);
  const line = values.map((value, index) => `${index ? "L" : "M"}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join("");
  return (
    <svg className="a2ui-x-spark" data-tone={tone} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" className="a2ui-x-spark-stop-top" />
          <stop offset="100%" className="a2ui-x-spark-stop-bottom" />
        </linearGradient>
      </defs>
      <path className="a2ui-x-spark-area" d={`${line}L${width},${height}L0,${height}Z`} style={{ fill: `url(#${gradientId})` }} />
      <path className="a2ui-x-spark-line" d={line} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function MetricView({ props }: RendererProps) {
  const delta = text(props.delta);
  const tone = oneOf(props.tone, ["positive", "negative", "neutral"] as const, "neutral");
  const direction = deltaDirection(delta);
  const trend = list(props.trend)
    .map(toNumber)
    .filter((value): value is number => value !== null)
    .slice(-MAX_POINTS);
  const DeltaIcon = direction === "up" ? ArrowUpRight : direction === "down" ? ArrowDownRight : null;
  return (
    <div className="a2ui-x-metric" data-tone={tone}>
      <div className="a2ui-x-metric-label">
        <InlineMarkdown value={props.label} />
      </div>
      <div className="a2ui-x-metric-value">{text(props.value)}</div>
      {delta ? (
        <div className="a2ui-x-metric-delta" data-tone={tone}>
          {DeltaIcon ? <DeltaIcon size={13} strokeWidth={2.4} aria-hidden="true" /> : null}
          {delta.replace(/^[↑↓▲▼]\s*/, "")}
        </div>
      ) : null}
      {props.caption ? (
        <div className="a2ui-x-metric-caption">
          <InlineMarkdown value={props.caption} />
        </div>
      ) : null}
      {trend.length > 1 ? <Sparkline values={trend} tone={tone} /> : null}
    </div>
  );
}

function BadgeView({ props }: RendererProps) {
  const tone: Tone = oneOf(props.tone, TONES, "neutral");
  return (
    <span className="a2ui-x-badge" data-tone={tone}>
      {tone !== "neutral" ? <span className="a2ui-x-badge-dot" aria-hidden="true" /> : null}
      {text(props.text)}
    </span>
  );
}

function ProgressView({ props }: RendererProps) {
  const value = toNumber(props.value) ?? 0;
  const max = toNumber(props.max) || 100;
  const ratio = Math.min(Math.max(value / max, 0), 1);
  const tone: Tone = oneOf(props.tone, TONES, "brand");
  const caption = text(props.caption) || `${Math.round(ratio * 100)}%`;
  const label = text(props.label);
  return (
    <div className="a2ui-x-progress" data-tone={tone}>
      <div className="a2ui-x-progress-head">
        <span className="a2ui-x-progress-label">
          <InlineMarkdown value={label} />
        </span>
        <span className="a2ui-x-progress-caption">{caption}</span>
      </div>
      <div className="a2ui-x-progress-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
        <div className="a2ui-x-progress-fill" style={{ width: `${ratio * 100}%` }} />
      </div>
    </div>
  );
}

const TONE_ICON: Record<Tone, LucideIcon> = {
  neutral: Lightbulb,
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: OctagonX,
  brand: Sparkles
};

function CalloutView({ props }: RendererProps) {
  const tone: Tone = oneOf(props.tone, TONES, "info");
  const title = text(props.title);
  const Icon = TONE_ICON[tone];
  return (
    <div className="a2ui-x-callout" data-tone={tone} role={tone === "danger" || tone === "warning" ? "note" : undefined}>
      <span className="a2ui-x-callout-icon" aria-hidden="true">
        <Icon size={16} strokeWidth={2.2} />
      </span>
      <div className="a2ui-x-callout-body">
        {title ? <div className="a2ui-x-callout-title">{title}</div> : null}
        <BlockMarkdown value={props.text} />
      </div>
    </div>
  );
}

const STEP_STATUSES = ["done", "current", "todo", "warning", "error"] as const;
type StepStatus = (typeof STEP_STATUSES)[number];
function stepLabel(c: A2uiChrome, status: StepStatus): string {
  return { done: c.stepDone, current: c.stepCurrent, todo: c.stepTodo, warning: c.stepWarning, error: c.stepError }[status];
}
const STEP_ICON: Partial<Record<StepStatus, LucideIcon>> = {
  done: Check,
  warning: TriangleAlert,
  error: X
};

function TimelineView({ props }: RendererProps) {
  const c = useA2uiChrome();
  const items = list(props.items).slice(0, 40).map(record);
  if (!items.length) return <div className="a2ui-x-empty">{c.emptySteps}</div>;
  const numbered = items.some((item) => typeof item.status === "string");
  return (
    <ol className="a2ui-x-timeline">
      {items.map((item, index) => {
        const status = typeof item.status === "string" ? oneOf(item.status, STEP_STATUSES, "todo") : null;
        const Icon = status ? STEP_ICON[status] : undefined;
        const detail = item.detail ?? item.description;
        return (
          <li key={index} className="a2ui-x-timeline-item" data-status={status ?? "plain"} style={{ animationDelay: `${Math.min(index * 50, 400)}ms` }}>
            <span className="a2ui-x-timeline-marker" aria-hidden="true">
              {Icon ? <Icon size={12} strokeWidth={3} /> : status === "todo" && numbered ? index + 1 : null}
            </span>
            <div className="a2ui-x-timeline-content">
              <div className="a2ui-x-timeline-head">
                <span className="a2ui-x-timeline-title">
                  <InlineMarkdown value={item.title ?? item.name ?? item.label} />
                </span>
                {status && status !== "todo" && status !== "done" ? (
                  <span className="a2ui-x-badge" data-tone={status === "current" ? "brand" : status === "warning" ? "warning" : "danger"}>
                    <span className="a2ui-x-badge-dot" aria-hidden="true" />
                    {text(item.statusLabel) || stepLabel(c, status)}
                  </span>
                ) : null}
                {item.time ? <span className="a2ui-x-timeline-time">{text(item.time)}</span> : null}
              </div>
              {detail ? <BlockMarkdown value={detail} /> : null}
            </div>
            {status === "done" || status === "todo" ? <span className="a2ui-sr-only">{text(item.statusLabel) || stepLabel(c, status)}</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

function keyValueItems(raw: unknown): { label: string; value: unknown }[] {
  if (Array.isArray(raw)) {
    return raw.map((entry) => {
      if (Array.isArray(entry)) return { label: text(entry[0]), value: entry[1] };
      const item = record(entry);
      return { label: text(item.label ?? item.key ?? item.name), value: item.value };
    });
  }
  return Object.entries(record(raw)).map(([label, value]) => ({ label, value }));
}

function KeyValueView({ props }: RendererProps) {
  const items = keyValueItems(props.items).slice(0, 60);
  const columns = toNumber(props.columns) === 2 ? 2 : 1;
  const c = useA2uiChrome();
  if (!items.length) return <div className="a2ui-x-empty">{c.empty}</div>;
  return (
    <dl className="a2ui-x-kv" data-columns={columns}>
      {items.map((item, index) => (
        <div key={index} className="a2ui-x-kv-row">
          <dt>{item.label}</dt>
          <dd>
            <InlineMarkdown value={item.value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function CodeBlockView({ props }: RendererProps) {
  const c = useA2uiChrome();
  const code = text(props.code);
  const language = text(props.language);
  const title = text(props.title);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <figure className="a2ui-x-code">
      <div className="a2ui-x-code-head">
        <span className="a2ui-x-code-title">
          {title || language || c.code}
          {title && language ? <span className="a2ui-x-code-lang">{language}</span> : null}
        </span>
        <button
          type="button"
          className="a2ui-x-link-button"
          data-lc-event="code_copy"
          onClick={() => {
            void navigator.clipboard?.writeText(code).then(() => setCopied(true), () => undefined);
          }}
        >
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied ? c.copied : c.copy}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </figure>
  );
}

function CollapsibleView({ props, buildChild }: RendererProps) {
  const [open, setOpen] = useState(props.open === true);
  return (
    <details className="a2ui-x-collapsible" open={open} onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}>
      <summary data-lc-event={open ? undefined : "collapsible_open"}>
        <ChevronRight className="a2ui-x-collapsible-chevron" size={16} aria-hidden="true" />
        <InlineMarkdown value={props.title} />
      </summary>
      <div className="a2ui-x-collapsible-body">{open ? renderChild(buildChild, props.child) : null}</div>
    </details>
  );
}


// ---------------------------------------------------------------- Summary

function SummaryView({ props }: RendererProps) {
  const tone: Tone = oneOf(props.tone, TONES, "brand");
  const Icon = tone === "brand" || tone === "neutral" ? Sparkles : TONE_ICON[tone];
  const tags = list(props.tags).map(text).filter(Boolean).slice(0, 6);
  return (
    <section className="a2ui-x-summary" data-tone={tone}>
      <span className="a2ui-x-summary-icon" aria-hidden="true">
        <Icon size={20} strokeWidth={2.2} />
      </span>
      <div className="a2ui-x-summary-body">
        <div className="a2ui-x-summary-headline">
          <InlineMarkdown value={props.headline} />
        </div>
        {props.detail ? (
          <div className="a2ui-x-summary-detail">
            <InlineMarkdown value={props.detail} />
          </div>
        ) : null}
        {tags.length ? (
          <div className="a2ui-x-summary-tags">
            {tags.map((tag) => (
              <span key={tag} className="a2ui-x-summary-tag">
                {tag}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Compare

type CompareItem = { name: string; tag: string; badge: string; summary: unknown; specs: { label: string; value: unknown }[]; pros: unknown[]; cons: unknown[] };

function compareItems(raw: unknown): CompareItem[] {
  return list(raw)
    .slice(0, 4)
    .map(record)
    .map((item) => ({
      name: text(item.name ?? item.title ?? item.label),
      tag: text(item.tag),
      badge: text(item.badge),
      summary: item.summary,
      specs: keyValueItems(item.specs),
      pros: list(item.pros).slice(0, 8),
      cons: list(item.cons).slice(0, 8)
    }))
    .filter((item) => item.name);
}

function CompareView({ props }: RendererProps) {
  const c = useA2uiChrome();
  const items = useMemo(() => compareItems(props.items), [props.items]);
  const recommend = text(props.recommend).trim();
  const labels = useMemo(() => {
    const ordered: string[] = [];
    items.forEach((item) => item.specs.forEach((spec) => !ordered.includes(spec.label) && ordered.push(spec.label)));
    return ordered.slice(0, 16);
  }, [items]);
  const title = text(props.title);
  if (!items.length) return <div className="a2ui-x-empty">{c.emptyCompare}</div>;
  return (
    <section className="a2ui-x-compare" style={{ ["--a2ui-compare-count" as string]: items.length }}>
      {title ? <div className="a2ui-x-section-title">{title}</div> : null}
      <div className="a2ui-x-compare-grid" role="list">
        {items.map((item, index) => {
          const recommended = Boolean(recommend) && item.name.trim() === recommend;
          const badge = item.badge || (recommended ? text(props.recommendLabel).trim() : "");
          return (
            <article key={`${item.name}-${index}`} className="a2ui-x-compare-item" role="listitem" data-recommended={recommended || undefined} data-badged={badge ? true : undefined} style={{ animationDelay: `${index * 70}ms` }}>
              {badge || recommended ? (
                <span className="a2ui-x-compare-ribbon" data-icon-only={badge ? undefined : true} aria-label={badge ? undefined : c.recommended}>
                  {recommended ? <Award size={12} strokeWidth={2.4} aria-hidden="true" /> : null}
                  {badge || null}
                </span>
              ) : null}
              <header className="a2ui-x-compare-head">
                <div className="a2ui-x-compare-name">
                  <InlineMarkdown value={item.name} />
                </div>
                {item.tag ? <span className="a2ui-x-compare-tag">{item.tag}</span> : null}
              </header>
              {item.summary ? (
                <p className="a2ui-x-compare-summary">
                  <InlineMarkdown value={item.summary} />
                </p>
              ) : null}
              {labels.length ? (
                <dl className="a2ui-x-compare-specs">
                  {labels.map((label) => {
                    const spec = item.specs.find((entry) => entry.label === label);
                    return (
                      <div key={label} className="a2ui-x-compare-spec">
                        <dt>{label}</dt>
                        <dd>{spec ? <InlineMarkdown value={spec.value} /> : "—"}</dd>
                      </div>
                    );
                  })}
                </dl>
              ) : null}
              {item.pros.length || item.cons.length ? (
                <ul className="a2ui-x-compare-points">
                  {item.pros.map((point, pointIndex) => (
                    <li key={`p${pointIndex}`} data-kind="pro">
                      <Check size={14} strokeWidth={2.6} aria-label={c.pro} />
                      <span>
                        <InlineMarkdown value={point} />
                      </span>
                    </li>
                  ))}
                  {item.cons.map((point, pointIndex) => (
                    <li key={`c${pointIndex}`} data-kind="con">
                      <X size={14} strokeWidth={2.6} aria-label={c.con} />
                      <span>
                        <InlineMarkdown value={point} />
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Checklist

function ChecklistView({ props }: RendererProps) {
  const items = useMemo(
    () =>
      list(props.items)
        .slice(0, 30)
        .map((entry) => (typeof entry === "string" ? { title: entry } : record(entry)))
        .map((entry) => ({ title: entry.title ?? entry.text ?? entry.label, detail: entry.detail, critical: entry.critical === true, tag: text(entry.tag) }))
        .filter((entry) => text(entry.title)),
    [props.items]
  );
  const [checked, setChecked] = useState<boolean[]>([]);
  const done = items.filter((_, index) => checked[index]).length;
  const ratio = items.length ? done / items.length : 0;
  const baseId = useId();
  const title = text(props.title);
  const c = useA2uiChrome();
  return (
    <section className="a2ui-x-checklist" data-complete={items.length > 0 && done === items.length ? true : undefined}>
      <header className="a2ui-x-checklist-head">
        <span className="a2ui-x-checklist-title">{title || c.checklist}</span>
        <span className="a2ui-x-checklist-count">
          {done === items.length && items.length ? <CircleCheck size={14} aria-hidden="true" /> : null}
          {done} / {items.length}
        </span>
      </header>
      <div className="a2ui-x-checklist-track" role="progressbar" aria-label={title || c.checklistProgress} aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={done}>
        <div className="a2ui-x-checklist-fill" style={{ width: `${ratio * 100}%` }} />
      </div>
      <ul className="a2ui-x-checklist-items">
        {items.map((item, index) => {
          const id = `${baseId}-${index}`;
          return (
            <li key={id} data-checked={checked[index] || undefined} data-critical={item.critical || undefined}>
              <input
                id={id}
                type="checkbox"
                data-lc-event="checklist_tick"
                checked={Boolean(checked[index])}
                onChange={(event) => {
                  const value = event.currentTarget.checked;
                  setChecked((current) => {
                    const next = [...current];
                    next[index] = value;
                    return next;
                  });
                }}
              />
              <label htmlFor={id}>
                <span className="a2ui-x-checklist-box" aria-hidden="true">
                  <Check size={13} strokeWidth={3} />
                </span>
                <span className="a2ui-x-checklist-text">
                  <span className="a2ui-x-checklist-item-title">
                    <InlineMarkdown value={item.title} />
                    {item.tag || item.critical ? <span className="a2ui-x-checklist-critical">{item.tag || c.critical}</span> : null}
                  </span>
                  {item.detail ? (
                    <span className="a2ui-x-checklist-detail">
                      <InlineMarkdown value={item.detail} />
                    </span>
                  ) : null}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- Diagnosis

type Likelihood = (typeof PORTAL_LIKELIHOODS)[number];
function likelihoodLabel(c: A2uiChrome, likelihood: Likelihood): string {
  return { high: c.likelihoodHigh, medium: c.likelihoodMedium, low: c.likelihoodLow }[likelihood];
}

function DiagnosisView({ props }: RendererProps) {
  const items = useMemo(
    () =>
      list(props.items)
        .slice(0, 12)
        .map(record)
        .map((entry) => ({
          cause: entry.cause ?? entry.title,
          likelihood: oneOf(entry.likelihood, PORTAL_LIKELIHOODS, "medium"),
          check: entry.check,
          fix: entry.fix,
          likelihoodLabel: text(entry.likelihoodLabel),
          detail: entry.detail
        }))
        .filter((entry) => text(entry.cause)),
    [props.items]
  );
  const [open, setOpen] = useState<number | null>(0);
  const title = text(props.title);
  const c = useA2uiChrome();
  const checkLabel = text(props.checkLabel) || c.howToCheck;
  const fixLabel = text(props.fixLabel) || c.howToFix;
  return (
    <section className="a2ui-x-diagnosis">
      {title ? <div className="a2ui-x-section-title">{title}</div> : null}
      <ol className="a2ui-x-diagnosis-items">
        {items.map((item, index) => {
          const expanded = open === index;
          const hasBody = Boolean(item.check || item.fix || item.detail);
          return (
            <li key={index} data-likelihood={item.likelihood} data-open={expanded || undefined} style={{ animationDelay: `${index * 60}ms` }}>
              <button type="button" className="a2ui-x-diagnosis-head" data-lc-event={expanded ? undefined : "diagnosis_open"} aria-expanded={hasBody ? expanded : undefined} disabled={!hasBody} onClick={() => setOpen(expanded ? null : index)}>
                <span className="a2ui-x-diagnosis-rank">{index + 1}</span>
                <span className="a2ui-x-diagnosis-cause">
                  <InlineMarkdown value={item.cause} />
                </span>
                <span className="a2ui-x-diagnosis-likelihood" title={item.likelihoodLabel || likelihoodLabel(c, item.likelihood)}>
                  <span className="a2ui-x-diagnosis-bars" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  {item.likelihoodLabel || likelihoodLabel(c, item.likelihood)}
                </span>
                {hasBody ? <ChevronRight className="a2ui-x-diagnosis-chevron" size={16} aria-hidden="true" /> : null}
              </button>
              {expanded && hasBody ? (
                <div className="a2ui-x-diagnosis-body">
                  {item.detail ? <BlockMarkdown value={item.detail} /> : null}
                  {item.check ? (
                    <div className="a2ui-x-diagnosis-part" data-part="check">
                      <span className="a2ui-x-diagnosis-label">
                        <Search size={13} aria-hidden="true" />
                        {checkLabel}
                      </span>
                      <BlockMarkdown value={item.check} />
                    </div>
                  ) : null}
                  {item.fix ? (
                    <div className="a2ui-x-diagnosis-part" data-part="fix">
                      <span className="a2ui-x-diagnosis-label">
                        <Wrench size={13} aria-hidden="true" />
                        {fixLabel}
                      </span>
                      <BlockMarkdown value={item.fix} />
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ---------------------------------------------------------------- Highlights

export const HIGHLIGHT_ICON_NAMES = Object.keys(PORTAL_ICONS);

function HighlightsView({ props }: RendererProps) {
  const items = list(props.items)
    .slice(0, 9)
    .map((entry) => (typeof entry === "string" ? { title: entry } : record(entry)))
    .filter((entry) => text(entry.title));
  const requested = toNumber(props.columns);
  const short = items.every((item) => text(item.detail).length <= 40);
  const columns = Math.max(1, Math.min(3, Math.trunc(requested ?? (short && items.length >= 3 ? 3 : 2))));
  return (
    <ul className="a2ui-x-highlights" style={{ ["--a2ui-highlight-columns" as string]: columns }}>
      {items.map((item, index) => {
        const Icon = portalIcon(item.icon) ?? Sparkles;
        const tone: Tone = oneOf(item.tone, TONES, "brand");
        return (
          <li key={index} className="a2ui-x-highlight" data-tone={tone} style={{ animationDelay: `${index * 55}ms` }}>
            <span className="a2ui-x-highlight-icon" aria-hidden="true">
              <Icon size={18} strokeWidth={2} />
            </span>
            <div className="a2ui-x-highlight-body">
              <div className="a2ui-x-highlight-title">
                <InlineMarkdown value={item.title} />
              </div>
              {item.detail ? (
                <div className="a2ui-x-highlight-detail">
                  <InlineMarkdown value={item.detail} />
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------- Figure

function FigureView({ props }: RendererProps) {
  const resolve = useContext(A2uiImageResolverContext);
  const src = text(props.src).trim();
  const caption = text(props.caption);
  const url = useMemo(() => resolveA2uiMediaUrl(src, "image", resolve), [resolve, src]);
  const [failed, setFailed] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const c = useA2uiChrome();
  const showImage = Boolean(url) && !failed;
  return (
    <figure className="a2ui-x-figure" data-zoomed={zoomed || undefined}>
      {showImage ? (
        <button type="button" className="a2ui-x-figure-frame" aria-label={zoomed ? c.zoomOut : c.zoomIn} data-lc-event={zoomed ? undefined : "image_zoom"} onClick={() => setZoomed((current) => !current)}>
          <img src={url!} alt={caption} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
        </button>
      ) : (
        <div className="a2ui-x-figure-missing">
          <ImageOff size={18} aria-hidden="true" />
          <span>{resolve || /^https?:/i.test(src) ? c.imageFailed : c.imageInChat}</span>
        </div>
      )}
      {caption ? (
        <figcaption>
          <InlineMarkdown value={caption} />
        </figcaption>
      ) : null}
    </figure>
  );
}

// ---------------------------------------------------------------- Icon and media
// Same properties as the A2UI basic Icon / Image / Video / AudioPlayer; drawn
// with bundled icons and able to show knowledge-base and conversation files.

const ICON_TONES = [...TONES, "inherit"] as const;

function IconView({ props }: RendererProps) {
  const name = props.name;
  const size = Math.max(12, Math.min(64, toNumber(props.size) ?? 18));
  const tone = oneOf(props.tone, ICON_TONES, "inherit");
  const svgPath = name && typeof name === "object" ? text((name as AnyProps).svgPath) : "";
  if (svgPath) {
    return (
      <span className="a2ui-x-icon" data-tone={tone} aria-hidden="true">
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
          <path d={svgPath} />
        </svg>
      </span>
    );
  }
  const Icon = portalIcon(name) ?? CircleDashed;
  return (
    <span className="a2ui-x-icon" data-tone={tone} aria-hidden="true">
      <Icon size={size} strokeWidth={2} />
    </span>
  );
}

const IMAGE_VARIANTS = ["icon", "avatar", "smallFeature", "mediumFeature", "largeFeature", "header"] as const;
const IMAGE_FITS: Record<string, string> = { contain: "contain", cover: "cover", fill: "fill", none: "none", scaleDown: "scale-down" };

function ImageView({ props }: RendererProps) {
  const resolve = useContext(A2uiImageResolverContext);
  const url = useMemo(() => resolveA2uiMediaUrl(props.url, "image", resolve), [props.url, resolve]);
  const [failed, setFailed] = useState(false);
  const variant = oneOf(props.variant, IMAGE_VARIANTS, "mediumFeature");
  const alt = text(props.description);
  const c = useA2uiChrome();
  if (!url || failed) {
    if (variant === "icon" || variant === "avatar") return <span className="a2ui-x-image-missing" data-variant={variant} aria-label={alt || undefined} />;
    return (
      <div className="a2ui-x-figure-missing" data-variant={variant}>
        <ImageOff size={18} aria-hidden="true" />
        <span>{alt || c.imageFailed}</span>
      </div>
    );
  }
  return (
    <img
      className="a2ui-x-image"
      data-variant={variant}
      src={url}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      style={{ objectFit: (IMAGE_FITS[text(props.fit)] ?? "cover") as never }}
      onError={() => setFailed(true)}
    />
  );
}

const VIDEO_PAGE_HOSTS = /(^|\.)(youtube\.com|youtu\.be|bilibili\.com|b23\.tv|vimeo\.com|v\.qq\.com|youku\.com|ixigua\.com|douyin\.com)$/i;

function videoPageHost(url: string): string | null {
  try {
    const host = new URL(url).hostname;
    return VIDEO_PAGE_HOSTS.test(host) ? host.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

function VideoView({ props }: RendererProps) {
  const resolve = useContext(A2uiImageResolverContext);
  const url = useMemo(() => resolveA2uiMediaUrl(props.url, "video", resolve), [props.url, resolve]);
  const poster = useMemo(() => resolveA2uiMediaUrl(props.posterUrl, "image", resolve), [props.posterUrl, resolve]);
  const [failed, setFailed] = useState(false);
  const pageHost = url ? videoPageHost(url) : null;
  const c = useA2uiChrome();
  if (url && pageHost) {
    return (
      <a className="a2ui-x-media-link" href={url} target="_blank" rel="noopener noreferrer">
        <span className="a2ui-x-media-link-icon" aria-hidden="true">
          <Play size={18} />
        </span>
        <span className="a2ui-x-media-link-body">
          <span className="a2ui-x-media-link-title">{c.playVideo}</span>
          <span className="a2ui-x-media-link-host">{pageHost}</span>
        </span>
        <ExternalLink size={14} aria-hidden="true" />
      </a>
    );
  }
  if (!url || failed) {
    return (
      <div className="a2ui-x-figure-missing">
        <VideoOff size={18} aria-hidden="true" />
        <span>{c.videoFailed}</span>
      </div>
    );
  }
  return <video className="a2ui-x-video" src={url} poster={poster ?? undefined} controls preload="metadata" playsInline onError={() => setFailed(true)} />;
}

function AudioPlayerView({ props }: RendererProps) {
  const resolve = useContext(A2uiImageResolverContext);
  const url = useMemo(() => resolveA2uiMediaUrl(props.url, "audio", resolve), [props.url, resolve]);
  const [failed, setFailed] = useState(false);
  const description = text(props.description);
  const c = useA2uiChrome();
  return (
    <div className="a2ui-x-audio">
      {description ? (
        <div className="a2ui-x-audio-title">
          <Music size={15} aria-hidden="true" />
          <InlineMarkdown value={description} />
        </div>
      ) : null}
      {url && !failed ? (
        <audio src={url} controls preload="metadata" onError={() => setFailed(true)} />
      ) : (
        <div className="a2ui-x-figure-missing">
          <span>{c.audioFailed}</span>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Calculator

function CalculatorView({ props }: RendererProps) {
  const model = useMemo(() => buildCalculatorModel(props.inputs, props.outputs, props.sweep), [props.inputs, props.outputs, props.sweep]);
  const defaults = useMemo(() => Object.fromEntries(model.inputs.map((input) => [input.key, input.value])), [model]);
  const [values, setValues] = useState<Record<string, number>>(defaults);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  useEffect(() => {
    setValues(defaults);
    setDrafts({});
  }, [defaults]);
  const results = useMemo(() => evaluateCalculator(model, values), [model, values]);
  const changed = model.inputs.some((input) => values[input.key] !== input.value);
  const baseId = useId();
  const [chartRef, chartWidth] = useElementWidth<HTMLDivElement>(560);
  const title = text(props.title);
  const c = useA2uiChrome();

  const sweepData = useMemo(() => {
    const sweep = model.sweep;
    if (!sweep) return null;
    const input = model.inputs.find((entry) => entry.key === sweep.input)!;
    const output = model.outputs.find((entry) => entry.key === sweep.output)!;
    const seriesKey = output.label;
    // Round x steps (1, 2, 2.5, 5 × 10^k) so the axis reads 0, 5, 10… not 4.211.
    const range = Math.abs(sweep.to - sweep.from);
    const rawStep = range / (sweep.points - 1);
    const magnitude = 10 ** Math.floor(Math.log10(rawStep));
    const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= rawStep) ?? rawStep;
    const direction = sweep.to >= sweep.from ? 1 : -1;
    const count = Math.min(24, Math.floor(range / step + 1e-9) + 1);
    const rows = Array.from({ length: count }, (_, index) => {
      const x = Number((sweep.from + direction * step * index).toPrecision(10));
      const y = evaluateCalculator(model, { ...values, [sweep.input]: x })[sweep.output];
      return { label: `${x}`, [seriesKey]: y === null ? null : Number(y.toFixed(output.precision)) };
    });
    return { data: normalizeChartData(rows), input, output };
  }, [model, values]);

  const setValue = (key: string, value: number) => setValues((current) => ({ ...current, [key]: value }));

  const primary = model.outputs.filter((output) => output.primary);
  const ordered = primary.length ? [...primary, ...model.outputs.filter((output) => !output.primary)] : model.outputs;

  return (
    <section className="a2ui-x-calc">
      <header className="a2ui-x-calc-head">
        <span className="a2ui-x-calc-badge" aria-hidden="true">
          <CalculatorIcon size={16} />
        </span>
        <span className="a2ui-x-calc-title">{title || c.calculator}</span>
        <span className="a2ui-x-calc-live">{c.liveCalc}</span>
        {changed ? (
          <button type="button" className="a2ui-x-link-button" onClick={() => { setValues(defaults); setDrafts({}); }}>
            <RotateCcw size={13} aria-hidden="true" />
            {c.reset}
          </button>
        ) : null}
      </header>
      <div className="a2ui-x-calc-inputs">
        {model.inputs.map((input) => {
          const id = `${baseId}-${input.key}`;
          const value = values[input.key] ?? input.value;
          const slider = input.min !== undefined && input.max !== undefined && input.max > input.min;
          return (
            <div key={input.key} className="a2ui-x-calc-input" data-kind={input.options ? "options" : slider ? "slider" : "number"}>
              <div className="a2ui-x-calc-input-head">
                <label htmlFor={id}>{input.label}</label>
                {!input.options ? (
                  <span className="a2ui-x-calc-number">
                    <input
                      id={id}
                      type="number"
                      inputMode="decimal"
                      value={drafts[input.key] ?? String(value)}
                      step={input.step ?? "any"}
                      onChange={(event) => {
                        const raw = event.currentTarget.value;
                        setDrafts((current) => ({ ...current, [input.key]: raw }));
                        const parsed = Number(raw);
                        if (raw.trim() && Number.isFinite(parsed)) setValue(input.key, parsed);
                      }}
                      onBlur={() => setDrafts((current) => {
                        const next = { ...current };
                        delete next[input.key];
                        return next;
                      })}
                    />
                    {input.unit ? <span className="a2ui-x-calc-unit">{input.unit}</span> : null}
                  </span>
                ) : null}
              </div>
              {input.options ? (
                <div className="a2ui-x-calc-options" role="radiogroup" aria-label={input.label}>
                  {input.options.map((option) => (
                    <button
                      key={`${option.label}-${option.value}`}
                      type="button"
                      role="radio"
                      aria-checked={value === option.value}
                      onClick={() => setValue(input.key, option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              ) : slider ? (
                <input
                  className="a2ui-x-calc-slider"
                  type="range"
                  aria-label={input.label}
                  min={input.min}
                  max={input.max}
                  step={input.step ?? (input.max! - input.min!) / 100}
                  value={Math.min(input.max!, Math.max(input.min!, value))}
                  style={{ ["--a2ui-range" as string]: `${((Math.min(input.max!, Math.max(input.min!, value)) - input.min!) / (input.max! - input.min!)) * 100}%` }}
                  onChange={(event) => {
                    setValue(input.key, Number(event.currentTarget.value));
                    setDrafts((current) => {
                      const next = { ...current };
                      delete next[input.key];
                      return next;
                    });
                  }}
                />
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="a2ui-x-calc-outputs" aria-live="polite">
        {ordered.map((output) => (
          <div key={output.key} className="a2ui-x-calc-output" data-primary={output.primary || undefined} data-error={output.error ? true : undefined}>
            <span className="a2ui-x-calc-output-label">{output.label}</span>
            <span className="a2ui-x-calc-output-value">
              {output.error ? "—" : formatCalculatorValue(results[output.key] ?? null, output.precision)}
              {output.unit && !output.error ? <span className="a2ui-x-calc-output-unit">{output.unit}</span> : null}
            </span>
            {output.error ? (
              <span className="a2ui-x-calc-output-hint" role="note">
                <CircleAlert size={12} aria-hidden="true" /> {c.formulaError}
              </span>
            ) : output.hint ? (
              <span className="a2ui-x-calc-output-hint">
                <InlineMarkdown value={output.hint} />
              </span>
            ) : null}
          </div>
        ))}
      </div>
      {sweepData ? (
        <figure className="a2ui-x-calc-sweep" ref={chartRef}>
          <figcaption className="a2ui-x-chart-title">
            {c.sweep(sweepData.output.label, sweepData.input.label)}
            {sweepData.output.unit ? `（${sweepData.output.unit}）` : ""}
          </figcaption>
          <CartesianChart data={sweepData.data} type="line" unit={sweepData.output.unit} width={chartWidth} />
        </figure>
      ) : null}
      {props.note || model.outputs.length ? (
        <details className="a2ui-x-calc-method">
          <summary>
            <CircleDashed size={13} aria-hidden="true" />
            {c.method}
          </summary>
          {props.note ? <BlockMarkdown value={props.note} /> : null}
          <ul className="a2ui-x-calc-formulas">
            {model.outputs.map((output) => (
              <li key={output.key}>
                <span>{output.label}</span>
                <code>{output.formula || "—"}</code>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

const RENDERERS: Record<PortalA2uiComponentName, (props: RendererProps) => ReactNode> = {
  Table: TableView,
  Chart: ChartView,
  Metric: MetricView,
  Badge: BadgeView,
  Progress: ProgressView,
  Callout: CalloutView,
  Timeline: TimelineView,
  KeyValue: KeyValueView,
  CodeBlock: CodeBlockView,
  Collapsible: CollapsibleView,
  Summary: SummaryView,
  Compare: CompareView,
  Checklist: ChecklistView,
  Diagnosis: DiagnosisView,
  Highlights: HighlightsView,
  Figure: FigureView,
  Calculator: CalculatorView,
  Icon: IconView,
  Image: ImageView,
  Video: VideoView,
  AudioPlayer: AudioPlayerView
};

let cachedImplementations: ComponentApi[] | undefined;

/** React implementations of agent-studio's components, for the render catalog. */
export function portalComponentImplementations(): ComponentApi[] {
  if (cachedImplementations) return cachedImplementations;
  cachedImplementations = portalComponentApis().map((api) => {
    const View = RENDERERS[api.name as PortalA2uiComponentName];
    // The adapter calls the render function directly; mounting the view as an
    // element gives each component its own hook scope.
    // The React host element is `display: contents`, so the flex weight a Row
    // or Column child asks for goes on this wrapper.
    const Render = (props: RendererProps) => {
      const weight = toNumber(props.props.weight);
      return (
        <div className="a2ui-x-item" style={weight && weight > 0 ? { flex: `${weight} 1 0%` } : undefined}>
          <View {...props} />
        </div>
      );
    };
    return createComponentImplementation(api as never, Render as never) as unknown as ComponentApi;
  });
  return cachedImplementations;
}
