import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChartColumn,
  Check,
  ChevronRight,
  CircleCheck,
  Copy,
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
import remarkGfm from "remark-gfm";
import { createComponentImplementation, type ReactA2uiComponentProps } from "@a2ui/react";
import type { ComponentApi } from "@a2ui/web_core/catalog";
import { portalComponentApis } from "./a2ui-catalog";
import type { PortalA2uiComponentName } from "./a2ui-portal-components";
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
  p: ({ children }: { children?: ReactNode }) => <>{children}</>
};

/** Inline Markdown (bold, code, links) for short cells and labels. */
function InlineMarkdown({ value }: { value: unknown }) {
  const source = text(value);
  if (!source) return null;
  if (!/[*_`[~]/.test(source)) return <>{source}</>;
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      allowedElements={["p", "strong", "em", "del", "code", "a", "br"]}
      unwrapDisallowed
      components={inlineMarkdownComponents}
    >
      {source}
    </ReactMarkdown>
  );
}

function BlockMarkdown({ value }: { value: unknown }) {
  const source = text(value);
  if (!source) return null;
  return (
    <div className="a2ui-markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{source}</ReactMarkdown>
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

function TableView({ props }: RendererProps) {
  const columns = list(props.columns).map(text);
  const rows = list(props.rows).slice(0, MAX_ROWS).map((row) => rowCells(row, columns));
  const width = Math.max(columns.length, ...rows.map((row) => row.length), 0);
  const highlight = text(props.highlight).trim();
  const numericColumns = Array.from({ length: width }, (_, index) =>
    rows.length > 0 && rows.every((row) => row[index] === undefined || row[index] === "" || toNumber(row[index]) !== null)
  );
  if (!width) return <div className="a2ui-x-empty">暂无数据</div>;
  return (
    <figure className="a2ui-x-table">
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
                      {highlighted && index === 0 ? <span className="a2ui-x-pick">推荐</span> : null}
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
  const [active, setActive] = useState(-1);
  const series = data.series[0];
  let slices = data.labels.map((label, index) => ({ label, value: Math.max(0, series?.values[index] ?? 0) })).filter((slice) => slice.value > 0);
  if (slices.length > MAX_SLICES) {
    const sorted = [...slices].sort((a, b) => b.value - a.value);
    const rest = sorted.slice(MAX_SLICES - 1).reduce((sum, slice) => sum + slice.value, 0);
    slices = [...sorted.slice(0, MAX_SLICES - 1), { label: "其他", value: rest }];
  }
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  if (!total) return <div className="a2ui-x-empty">暂无数据</div>;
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
              {active >= 0 ? truncateLabel(slices[active].label, 8) : "合计"}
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
          <button type="button" className="a2ui-x-link-button" aria-pressed={showTable} onClick={() => setShowTable((current) => !current)}>
            {showTable ? <ChartColumn size={14} aria-hidden="true" /> : <Table2 size={14} aria-hidden="true" />}
            {showTable ? "查看图表" : "查看数据"}
          </button>
        ) : null}
      </div>
      {empty ? (
        <div className="a2ui-x-empty">暂无可绘制的数据</div>
      ) : showTable ? (
        <TableView
          props={{
            columns: ["", ...(pie ? data.series.slice(0, 1) : data.series).map((series) => series.key)],
            rows: data.labels.map((label, index) => [label, ...(pie ? data.series.slice(0, 1) : data.series).map((series) => formatValue(series.values[index], unit))])
          }}
          buildChild={() => null}
          context={undefined as never}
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
  if (/^[+↑▲]/.test(trimmed) || /上升|增长|提升/.test(trimmed)) return "up";
  if (/^[-−↓▼]/.test(trimmed) || /下降|减少|降低/.test(trimmed)) return "down";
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
const STEP_LABEL: Record<StepStatus, string> = {
  done: "已完成",
  current: "进行中",
  todo: "待处理",
  warning: "需注意",
  error: "失败"
};
const STEP_ICON: Partial<Record<StepStatus, LucideIcon>> = {
  done: Check,
  warning: TriangleAlert,
  error: X
};

function TimelineView({ props }: RendererProps) {
  const items = list(props.items).slice(0, 40).map(record);
  if (!items.length) return <div className="a2ui-x-empty">暂无步骤</div>;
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
                    {STEP_LABEL[status]}
                  </span>
                ) : null}
                {item.time ? <span className="a2ui-x-timeline-time">{text(item.time)}</span> : null}
              </div>
              {detail ? <BlockMarkdown value={detail} /> : null}
            </div>
            {status === "done" || status === "todo" ? <span className="a2ui-sr-only">{STEP_LABEL[status]}</span> : null}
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
  if (!items.length) return <div className="a2ui-x-empty">暂无数据</div>;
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
          {title || language || "代码"}
          {title && language ? <span className="a2ui-x-code-lang">{language}</span> : null}
        </span>
        <button
          type="button"
          className="a2ui-x-link-button"
          onClick={() => {
            void navigator.clipboard?.writeText(code).then(() => setCopied(true), () => undefined);
          }}
        >
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied ? "已复制" : "复制"}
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
      <summary>
        <ChevronRight className="a2ui-x-collapsible-chevron" size={16} aria-hidden="true" />
        <InlineMarkdown value={props.title} />
      </summary>
      <div className="a2ui-x-collapsible-body">{open ? renderChild(buildChild, props.child) : null}</div>
    </details>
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
  Collapsible: CollapsibleView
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
