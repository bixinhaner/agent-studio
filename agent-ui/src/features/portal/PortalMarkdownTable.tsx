import { useCallback, useContext, useEffect, useRef, useState, type TableHTMLAttributes } from "react";
import { Check, Copy, Download } from "lucide-react";
import { A2UI_CHROME, a2uiCardLanguage } from "../a2ui/a2ui-chrome";
import { copyTableToClipboard, downloadTableCsv, type TableGrid } from "../a2ui/a2ui-table-export";
import { trackLiveCardsEvent } from "../../lib/live-cards-telemetry";
import { usePortalI18n } from "./i18n";
import { ActiveThreadIdContext } from "./portal-contexts";

/** A cell's words, with a link's address kept when its label differs. */
function cellText(cell: Element): string {
  const anchors = [...cell.querySelectorAll("a[href]")] as HTMLAnchorElement[];
  let text = cell.textContent ?? "";
  for (const anchor of anchors) {
    const href = anchor.getAttribute("href") ?? "";
    const label = anchor.textContent ?? "";
    if (/^https?:/i.test(href) && label.trim() && label.trim() !== href) text = text.replace(label, `${label} (${href})`);
  }
  return text.replace(/\s+/g, " ").trim();
}

/** The table as it is shown, read from the page at the moment it is copied. */
export function readTableGrid(table: HTMLTableElement): TableGrid {
  const headRow = table.tHead?.rows[0];
  const columns = headRow ? [...headRow.cells].map(cellText) : [];
  const bodyRows = [...table.tBodies].flatMap((body) => [...body.rows]);
  const rows = bodyRows.map((row) => [...row.cells].map(cellText));
  const width = Math.max(columns.length, ...rows.map((row) => row.length), 0);
  return { columns, rows, width };
}

type PortalMarkdownTableProps = TableHTMLAttributes<HTMLTableElement> & { node?: unknown };

/**
 * A Markdown table in a portal answer, with the same copy and CSV tools as a
 * card table: the reader gets them whichever form the answer took. The tool
 * words follow the table's own language, like a card's.
 */
export function PortalMarkdownTable({ className, node: _node, ...props }: PortalMarkdownTableProps) {
  const tableRef = useRef<HTMLTableElement | null>(null);
  const activeThreadId = useContext(ActiveThreadIdContext);
  const [language, setLanguage] = useState<"zh" | "en">("zh");
  const [copied, setCopied] = useState(false);
  const { t } = usePortalI18n();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [overflow, setOverflow] = useState({ left: false, right: false });
  const scrollable = overflow.left || overflow.right;

  const measure = useCallback(() => {
    const box = scrollRef.current;
    if (!box) return;
    const left = box.scrollLeft > 1;
    const right = box.scrollLeft + box.clientWidth < box.scrollWidth - 1;
    setOverflow((current) => (current.left === left && current.right === right ? current : { left, right }));
  }, []);

  useEffect(() => {
    measure();
    if (typeof ResizeObserver === "undefined" || !scrollRef.current || !tableRef.current) return;
    const observer = new ResizeObserver(measure);
    observer.observe(scrollRef.current);
    observer.observe(tableRef.current);
    return () => observer.disconnect();
  }, [measure]);

  useEffect(() => {
    const text = tableRef.current?.textContent ?? "";
    setLanguage(a2uiCardLanguage(JSON.stringify(text)));
  });

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const c = A2UI_CHROME[language];
  const track = (type: "table_copy" | "table_csv") => trackLiveCardsEvent({ type, surface: "markdown", thread_id: activeThreadId || null });

  const copy = async () => {
    if (!tableRef.current) return;
    if (await copyTableToClipboard(readTableGrid(tableRef.current))) {
      setCopied(true);
      track("table_copy");
    }
  };
  const download = () => {
    if (!tableRef.current) return;
    const grid = readTableGrid(tableRef.current);
    downloadTableCsv(grid, grid.columns[0] || "table");
    track("table_csv");
  };

  return (
    <div className="portal-md-table">
      <div className="portal-md-table-tools">
        <button type="button" onClick={() => void copy()}>
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied ? c.copied : c.copyTable}
        </button>
        <button type="button" onClick={download}>
          <Download size={14} aria-hidden="true" />
          {c.downloadCsv}
        </button>
      </div>
      <div
        className={["portal-md-table-frame", scrollable ? "is-scrollable" : "", overflow.left ? "has-left" : "", overflow.right ? "has-right" : ""]
          .filter(Boolean)
          .join(" ")}
      >
        <div
          ref={scrollRef}
          className="markdown-table-scroll"
          onScroll={measure}
          {...(scrollable ? { tabIndex: 0, role: "region", "aria-label": t("table.scrollable") } : {})}
        >
          <table ref={tableRef} className={className ? `aui-md-table ${className}` : "aui-md-table"} {...props} />
        </div>
      </div>
    </div>
  );
}
