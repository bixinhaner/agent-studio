/**
 * A card table as plain data for copying and download. Cells may hold inline
 * Markdown (`**bold**`, `code`, [links](…)); exports keep the words and drop
 * the marks, and links keep their URL so nothing is lost.
 */
export type TableGrid = { columns: string[]; rows: unknown[][]; width: number };

export function plainCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const raw = typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : JSON.stringify(value);
  return raw
    .replace(/\\n|\n/g, " ")
    .replace(/!?\[([^\]]*)\]\(<?([^)>\s]+)>?\)/g, (_, label: string, href: string) => (/^https?:/i.test(href) && label.trim() !== href ? `${label} (${href})` : label || href))
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function matrix(grid: TableGrid): string[][] {
  const head = grid.columns.length ? [Array.from({ length: grid.width }, (_, index) => plainCell(grid.columns[index]))] : [];
  return [...head, ...grid.rows.map((row) => Array.from({ length: grid.width }, (_, index) => plainCell(row[index])))];
}

function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function tableToCsv(grid: TableGrid): string {
  return matrix(grid).map((row) => row.map(csvField).join(",")).join("\r\n");
}

/** Tab-separated text: what Excel, Sheets and most editors paste into cells. */
export function tableToTsv(grid: TableGrid): string {
  return matrix(grid)
    .map((row) => row.map((cell) => cell.replace(/\t/g, " ")).join("\t"))
    .join("\n");
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** A plain HTML table, so rich editors (Word, Feishu, mail) paste a real table. */
export function tableToHtml(grid: TableGrid): string {
  const [head, ...body] = grid.columns.length ? matrix(grid) : [null, ...matrix(grid)];
  const headHtml = head ? `<thead><tr>${head.map((cell) => `<th>${escapeHtml(cell)}</th>`).join("")}</tr></thead>` : "";
  const bodyHtml = `<tbody>${body.map((row) => `<tr>${(row ?? []).map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody>`;
  return `<table>${headHtml}${bodyHtml}</table>`;
}

/** Copies the table as tab-separated text and, where the browser allows, as an HTML table too. */
export async function copyTableToClipboard(grid: TableGrid): Promise<boolean> {
  const tsv = tableToTsv(grid);
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([tsv], { type: "text/plain" }),
          "text/html": new Blob([tableToHtml(grid)], { type: "text/html" })
        })
      ]);
    } else {
      await navigator.clipboard?.writeText(tsv);
    }
    return true;
  } catch {
    return false;
  }
}

/** Downloads the table as UTF-8 CSV with a BOM, so Excel reads Chinese text correctly. */
export function downloadTableCsv(grid: TableGrid, name: string): void {
  const blob = new Blob(["﻿", tableToCsv(grid)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name.replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40) || "table"}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
