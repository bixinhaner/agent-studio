#!/usr/bin/env python3
"""Build a publishable knowledge-set tree from preprocessed document units.

Input : <processed-root>/<...>/<doc>/doc.md + media/ (+ meta.json, ignored)
Output: <out-root>/<...>/<doc>/doc.md + media/  and  <out-root>/INDEX.md

What publishing does on top of the converter output (retrieval-oriented):
  * YAML front matter: title, product line, software version + status (latest / historical),
    doc type, language, source file. Lets the agent filter by version with rg.
  * Cleanup: table-of-contents link lists, bare <a id> anchors, internal #_Toc/#_Ref links,
    cover copyright / disclaimer / contact-us blocks, empty table rows, adjacent duplicate paragraphs.
  * Tables: span-free HTML tables become pipe tables; tables with row/col spans keep HTML but each
    <tr> is folded onto a single line, so an rg hit shows the whole row (parameter + value + note).
  * No meta.json in the output (keeps rg results clean); INDEX.md is the single catalog.
  * Superseded documents (registry "replaces") are left out; an optional allowlist limits the set.
  * --overrides-root: files there win over processed output (prod-only raw files, prod-edited doc.md).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
from collections import defaultdict
from pathlib import Path

VERSION_DIR_RE = re.compile(r"^(Bai[A-Za-z0-9_]*?|Nestrum)[ _]v?(\d+(?:\.\d+)+)")
DIR_ALIASES = {
    "OMC": ("BaiOMC", "12.2"),
    "BOSS": ("BaiBOSS", "8.1"),
    "CPE/BM": ("BaiCE_BM", "2.5"),
    "CPE/BG": ("BaiCE_BG", "2.0"),
    "CPE/BQ": ("BaiCE_BQ", "1.2"),
    "2G-GSM": ("BaiBS_AGS", "2.1"),
}
PRODUCT_LINES = [
    (re.compile(r"^BaiBS_(QRTB|QAFB)"), "4G eNB（旧软件平台）"),
    (re.compile(r"^(BaiBL|BaiBX|BaiBS_QAFA|BaiBS_QATA)"), "4G eNB"),
    (re.compile(r"^BaiBM"), "4G eNB（BU1810）"),
    (re.compile(r"^BaiBN"), "5G gNB"),
    (re.compile(r"^BaiCore"), "核心网 BaiCore"),
    (re.compile(r"^BaiWCG"), "融合网关 BaiWCG"),
    (re.compile(r"^BaiOMC"), "网管 BaiOMC"),
    (re.compile(r"^BaiBOSS"), "计费 BaiBOSS"),
    (re.compile(r"^BaiCE"), "CPE"),
    (re.compile(r"^BaiBS_AGS"), "2G GSM"),
    (re.compile(r"^Nestrum"), "Nestrum"),
]
# Families whose newest folder is still not the current product (kept for upgrade paths).
LEGACY_FAMILIES = {
    "BaiBS_QRTB": "旧软件平台，已由 BaiBLQ 系列取代；保留用于 QRTB→BLQ 升级路径",
    "BaiBS_QAFB": "旧软件平台，已由 BaiBS_QAFA 系列取代；保留用于升级路径",
}
DOC_TYPES = [
    (r"release ?notes?|发布说明", "发布说明"),
    (r"quick ?guide|快速", "快速指南"),
    (r"installation|安装", "安装指导"),
    (r"configuration guide|配置指导|配置指南", "配置指导"),
    (r"deployment|部署", "部署指导"),
    (r"upgrade|升级", "升级指导"),
    (r"user ?(guide|manual)|用户手册|操作手册|使用说明|使用手册", "用户手册"),
    (r"data ?sheet|规格", "产品规格"),
    (r"feat(ure|rue) ?(description|list)|特性", "特性描述"),
    (r"test ?case|测试用例", "测试用例"),
    (r"security|安全", "安全说明"),
    (r"alarm|告警", "告警列表"),
    (r"\bapi\b|接口|northbound|北向|南向", "接口文档"),
    (r"\bkpi\b|\bpm\b|指标", "性能指标"),
    (r"configuration|配置", "配置参数"),
    (r"faq|问题|troubleshoot|定位", "故障排查"),
    (r"training|培训|ppt|mods?_", "培训材料"),
]
PREAMBLE_DROP = {
    "copyright notice", "copyright", "disclaimer", "contact us", "trademark", "trademarks",
    "版权声明", "免责声明", "联系我们", "商标声明",
}
PREAMBLE_KEEP = {
    "about this document", "revision record", "revision history", "change history",
    "关于本文档", "前言", "修订记录", "修改记录", "版本记录",
}
TOC_TITLES = {
    "contents", "table of contents", "目录", "目 录",
    "list of figures", "list of tables", "figures", "tables", "图目录", "表目录", "插图目录", "表格目录",
}
TOC_LINK_RE = re.compile(r"^\[[^\]]*\]\(#_?[A-Za-z]+\d+\)$")
# Plain-text TOC entry: "图 1   仪表板首页<TAB>11" / "2.1 Login<TAB>12"
TOC_PAGE_ENTRY_RE = re.compile(r"^[^\t]{1,200}\t\s*\d{1,4}$")


def is_toc_entry(line: str) -> bool:
    return bool(TOC_LINK_RE.match(line) or TOC_PAGE_ENTRY_RE.match(line))
ANCHOR_RE = re.compile(r'<a id="[^"]*"></a>')
INTERNAL_LINK_RE = re.compile(r"\[([^\]]+)\]\(#_?(?:Toc|Ref|Hlk|bookmark)[A-Za-z0-9_]*\)")
COPYRIGHT_LINE_RE = re.compile(r"^(all rights reserved|copyright ©|版权所有)", re.I)
CELL_RE = re.compile(r"^\s*<(td|th)([^>]*)>(.*)</\1>\s*$")
EMPTY_CELL_RE = re.compile(r"^(?:&nbsp;|\s|<br\s*/?>)*$")
CJK_RE = re.compile(r"[一-鿿]")
LATIN_RE = re.compile(r"[A-Za-z]")


def version_key(v: str) -> tuple[int, ...]:
    return tuple(int(x) for x in v.split("."))


def family_of(rel_dir: str) -> tuple[str, str] | None:
    parts = rel_dir.split("/")
    if parts[0] == "Product-Document" and len(parts) > 1:
        for key in ("/".join(parts[1:3]), parts[1]):
            if key in DIR_ALIASES:
                return DIR_ALIASES[key]
    for part in parts:
        m = VERSION_DIR_RE.match(part)
        if m:
            return m.group(1), m.group(2)
    return None


def product_line(family: str) -> str:
    for rx, label in PRODUCT_LINES:
        if rx.search(family):
            return label
    return family


def doc_type(name: str, rel_dir: str) -> str:
    low = name.lower()
    for rx, label in DOC_TYPES:
        if re.search(rx, low):
            return label
    top = rel_dir.split("/")[0]
    return {"troubleshooting&faq": "故障排查", "Student-training": "培训材料", "Workshop": "培训材料"}.get(top, "产品文档")


ANNOTATION_LINE_RE = re.compile(r"^> 图|^> 界面路径|^!\[|<div class=\"image-annotation")


def language(text: str) -> str:
    text = "\n".join(l for l in text.splitlines() if not ANNOTATION_LINE_RE.search(l))
    cjk = len(CJK_RE.findall(text))
    lat = len(LATIN_RE.findall(text))
    if cjk <= lat * 0.02:
        return "en"
    return "zh" if cjk * 3 >= lat else "zh+en"


def yaml_str(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


# ---------------------------------------------------------------- cleanup

def drop_preamble_and_toc(lines: list[str]) -> list[str]:
    first_heading = next((i for i, l in enumerate(lines) if i > 0 and l.startswith("#")), len(lines))
    out: list[str] = []
    skipping = False
    i = 0
    while i < len(lines):
        line = lines[i]
        key = line.strip().lower()
        if i < first_heading:
            if key in PREAMBLE_DROP:
                skipping = True
                i += 1
                continue
            if skipping and (key in PREAMBLE_KEEP or key in TOC_TITLES or line.strip() == "---"):
                skipping = False
            if skipping:
                i += 1
                continue
            if COPYRIGHT_LINE_RE.match(line.strip()):
                i += 1
                continue
        title_key = re.sub(r"^#{1,6}\s+", "", key) if i > 0 else key
        if title_key in TOC_TITLES:
            j = i + 1
            while j < len(lines) and (not lines[j].strip() or lines[j].strip() == "---" or is_toc_entry(lines[j].strip())):
                j += 1
            nxt = lines[j].strip() if j < len(lines) else ""
            if any(is_toc_entry(l.strip()) for l in lines[i + 1 : j]) or nxt.startswith("#") or not nxt:
                i = j
                continue
        if TOC_LINK_RE.match(line.strip()):
            i += 1
            continue
        out.append(line)
        i += 1
    return out


def convert_tables(lines: list[str], stats: dict[str, int]) -> list[str]:
    out: list[str] = []
    i = 0
    while i < len(lines):
        if lines[i].strip() != "<table>":
            out.append(lines[i])
            i += 1
            continue
        j = i + 1
        rows: list[list[tuple[str, str, str]]] = []
        current: list[tuple[str, str, str]] | None = None
        ok = True
        while j < len(lines) and lines[j].strip() != "</table>":
            s = lines[j].strip()
            if s == "<tr>":
                current = []
            elif s == "</tr>":
                if current is not None:
                    rows.append(current)
                current = None
            else:
                m = CELL_RE.match(lines[j])
                if m and current is not None:
                    current.append((m.group(1), m.group(2).strip(), m.group(3)))
                else:
                    ok = False
            j += 1
        if j >= len(lines) or not ok:
            out.extend(lines[i : j + 1])
            i = j + 1
            continue
        rows = [r for r in rows if r and not all(EMPTY_CELL_RE.match(c[2]) for c in r)]
        if not rows:
            stats["tables_dropped_empty"] += 1
            i = j + 1
            continue
        has_span = any(attrs for r in rows for _, attrs, _ in r)
        width = len(rows[0])
        if not has_span and all(len(r) == width for r in rows):
            def cell(text: str) -> str:
                text = "" if EMPTY_CELL_RE.match(text) else text
                return text.replace("|", "\\|").strip()

            out.append("| " + " | ".join(cell(c[2]) for c in rows[0]) + " |")
            out.append("|" + "---|" * width)
            for r in rows[1:]:
                out.append("| " + " | ".join(cell(c[2]) for c in r) + " |")
            stats["tables_pipe"] += 1
        else:
            out.append("<table>")
            for r in rows:
                cells = "".join(f"<{tag}{(' ' + attrs) if attrs else ''}>{text}</{tag}>" for tag, attrs, text in r)
                out.append(f"<tr>{cells}</tr>")
            out.append("</table>")
            stats["tables_html_rows"] += 1
        i = j + 1
    return out


def dedupe_and_strip(lines: list[str], stats: dict[str, int]) -> list[str]:
    out: list[str] = []
    last_block = None
    for line in lines:
        if ANCHOR_RE.search(line):
            line = ANCHOR_RE.sub("", line)
            if not line.strip():
                continue
        line = INTERNAL_LINK_RE.sub(r"\1", line)
        s = line.strip()
        if s:
            is_structural = s.startswith(("|", "<", "!", "> 图像注解", "---"))
            if s == last_block and not is_structural and len(s) > 1:
                stats["duplicate_paragraphs"] += 1
                continue
            last_block = s
        elif out and not out[-1].strip():
            continue
        if s == "---":
            prev = next((l.strip() for l in reversed(out) if l.strip()), "")
            if prev in ("---", "") or prev.startswith("# "):
                continue
        out.append(line)
    while out and not out[-1].strip():
        out.pop()
    return out


RULE_HEADING_RE = re.compile(r"^(#{1,6}) (?:(\d+(?:\.\d+)*\.?) )?---\s*$")


def fix_heading_artifacts(lines: list[str], stats: dict[str, int]) -> list[str]:
    """Repair converter artifacts that render as bogus Markdown headings.

    - Word headings that start with a page break/rule come out as `# 8. ---` + title on the next line.
    - Script/config samples typed as plain paragraphs: consecutive `#` comment lines (MML templates)
      become a stack of headings, and a lone `#` (shell comment) becomes an empty heading.
    """
    out: list[str] = []
    in_fence = False
    i = 0
    while i < len(lines):
        line = lines[i]
        s = line.strip()
        if s.startswith("```"):
            in_fence = not in_fence
        if in_fence:
            out.append(line); i += 1; continue
        m = RULE_HEADING_RE.match(s)
        if m and i + 1 < len(lines) and lines[i + 1].strip():
            title = lines[i + 1].strip()
            number = m.group(2)
            if number and not re.match(r"^\d", title):
                title = f"{number} {title}"
            out.append(f"{m.group(1)} {title}")
            stats["rule_headings_fixed"] += 1
            i += 2
            continue
        if s.startswith("#") and i + 1 < len(lines) and lines[i + 1].strip().startswith("#"):
            j = i
            while j < len(lines) and lines[j].strip().startswith("#"):
                j += 1
            block = lines[i:j]
            if len(block) >= 3:
                out.extend(["```text", *block, "```"])
                stats["comment_blocks_fenced"] += 1
                i = j
                continue
        if s == "#":
            out.append("\\#")
            stats["empty_headings_escaped"] += 1
            i += 1
            continue
        out.append(line)
        i += 1
    return out


def clean_markdown(text: str, stats: dict[str, int]) -> str:
    lines = text.splitlines()
    lines = fix_heading_artifacts(lines, stats)
    lines = drop_preamble_and_toc(lines)
    lines = convert_tables(lines, stats)
    lines = dedupe_and_strip(lines, stats)
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------- build

def link_or_copy(src: Path, dst: Path) -> None:
    if dst.exists():
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--processed-root", required=True, type=Path)
    ap.add_argument("--out-root", required=True, type=Path)
    ap.add_argument("--registry", type=Path, action="append", default=[], help="Batch registry JSON(s) with dest/replaces_source.")
    ap.add_argument("--allowlist", type=Path, help="Text file of doc dirs (relative) to include; registry dests are added automatically.")
    ap.add_argument("--overrides-root", type=Path, help="Files here (relative layout) override/extend the processed output.")
    ap.add_argument(
        "--strict-allowlist",
        action="store_true",
        help="Publish only allowlisted units: registry dests, override-only units and loose override files are not added automatically (used for curated subsets such as Docs-Customer).",
    )
    ap.add_argument("--set-name", default="Docs")
    args = ap.parse_args()

    processed = args.processed_root.resolve()
    out_root = args.out_root.resolve()
    if out_root.exists() and any(out_root.iterdir()):
        print(f"refusing to write into non-empty {out_root}", file=sys.stderr)
        return 2

    superseded: set[str] = set()
    added: set[str] = set()
    for reg in args.registry:
        for item in json.loads(reg.read_text(encoding="utf-8")):
            dest_dir = os.path.splitext(item["dest"])[0]
            added.add(dest_dir)
            rep = item.get("replaces_source") or ""
            if rep and os.path.splitext(rep)[0] != dest_dir:
                superseded.add(os.path.splitext(rep)[0])
    allow: set[str] | None = None
    if args.allowlist:
        allow = {l.rstrip("\r").strip("/") for l in args.allowlist.read_text(encoding="utf-8").splitlines() if l.strip()}  # keep trailing spaces: some prod dir names end with one
        if not args.strict_allowlist:
            allow |= added

    overrides = args.overrides_root.resolve() if args.overrides_root else None
    stats: dict[str, int] = defaultdict(int)
    entries: list[dict[str, str]] = []

    units: dict[str, Path] = {
        p.parent.relative_to(processed).as_posix(): p.parent
        for p in processed.rglob("doc.md")
        if "run-logs" not in p.parts
    }
    override_units: set[str] = set()
    if overrides:
        for p in overrides.rglob("doc.md"):
            rel = p.parent.relative_to(overrides).as_posix()
            override_units.add(rel)
            if rel not in units:
                units[rel] = p.parent  # hand-written unit that only exists in prod
                if allow is not None and not args.strict_allowlist:
                    allow.add(rel)
    for rel in sorted(units):
        doc_dir = units[rel]
        if rel in superseded:
            stats["skipped_superseded"] += 1
            continue
        if allow is not None and rel not in allow:
            stats["skipped_not_allowlisted"] += 1
            continue
        src_md = doc_dir / "doc.md"
        if overrides and (overrides / rel / "doc.md").exists():
            src_md = overrides / rel / "doc.md"
            stats["override_doc_md"] += 1
        raw = src_md.read_text(encoding="utf-8")
        if not raw.strip():
            stats["skipped_empty"] += 1
            print(f"warning: empty doc.md skipped: {rel}", file=sys.stderr)
            continue
        meta = {}
        if (doc_dir / "meta.json").exists():
            meta = json.loads((doc_dir / "meta.json").read_text(encoding="utf-8"))
        body = clean_markdown(raw, stats)
        title_line = body.splitlines()[0] if body.startswith("# ") else ""
        title = title_line[2:].strip() if title_line else doc_dir.name
        fam = family_of(rel)
        source_rel = meta.get("source_relative_path") or rel
        entry = {
            "path": rel,
            "title": title,
            "family": fam[0] if fam else "",
            "version": fam[1] if fam else "",
            "product_line": product_line(fam[0]) if fam else "",
            "doc_type": doc_type(doc_dir.name, rel),
            "language": language(body[:20000]),
            "source": source_rel,
            "chars": str(len(body)),
            "images": str(len(list((doc_dir / "media").glob("*"))) if (doc_dir / "media").exists() else 0),
        }
        entries.append(entry)
        dst_dir = out_root / rel
        dst_dir.mkdir(parents=True, exist_ok=True)
        (dst_dir / "doc.md").write_text(body, encoding="utf-8")  # front matter added after status is known
        if (doc_dir / "media").exists():
            for f in (doc_dir / "media").iterdir():
                if f.is_file():
                    link_or_copy(f, dst_dir / "media" / f.name)
        stats["docs"] += 1

    raw_files: list[str] = []
    if overrides:
        for f in sorted(overrides.rglob("*")):
            if not f.is_file() or f.name in ("meta.json", "doc.md", ".DS_Store") or f.name.startswith("._"):
                continue
            rel = f.relative_to(overrides).as_posix()
            if any(rel.startswith(s + "/") for s in superseded):
                continue
            unit = next((u for u in override_units if rel.startswith(u + "/")), None)
            if unit is not None:
                if (out_root / unit / "doc.md").exists():
                    link_or_copy(f, out_root / rel)  # attachment or media of a published unit
                continue
            if args.strict_allowlist and allow is not None and rel not in allow:
                continue
            link_or_copy(f, out_root / rel)
            raw_files.append(rel)
            stats["raw_files"] += 1

    # version status per family
    versions: dict[str, set[str]] = defaultdict(set)
    for e in entries:
        if e["family"]:
            versions[e["family"]].add(e["version"])
    latest = {fam: max(vs, key=version_key) for fam, vs in versions.items()}
    for e in entries:
        fam, ver = e["family"], e["version"]
        if not fam:
            e["status"] = ""
        elif fam in LEGACY_FAMILIES:
            e["status"] = "历史版本：" + LEGACY_FAMILIES[fam]
        elif ver == latest[fam]:
            e["status"] = "当前最新"
        else:
            e["status"] = f"历史版本（当前最新 {latest[fam]}）"
        fm = ["---", f"title: {yaml_str(e['title'])}"]
        if fam:
            fm += [
                f"product_line: {yaml_str(e['product_line'])}",
                f"software: {yaml_str(fam + ' ' + ver)}",
                f"version_status: {yaml_str(e['status'])}",
            ]
        fm += [f"doc_type: {yaml_str(e['doc_type'])}", f"language: {e['language']}", f"source_file: {yaml_str(e['source'])}", "---", ""]
        p = out_root / e["path"] / "doc.md"
        p.write_text("\n".join(fm) + p.read_text(encoding="utf-8"), encoding="utf-8")

    write_index(out_root, args.set_name, entries, raw_files, latest)
    stats_out = dict(sorted(stats.items()))
    (out_root.parent / f"{out_root.name}.publish-report.json").write_text(
        json.dumps({"stats": stats_out, "superseded": sorted(superseded), "docs": entries, "raw_files": raw_files}, ensure_ascii=False, indent=1),
        encoding="utf-8",
    )
    print(json.dumps(stats_out, ensure_ascii=False))
    return 0


def write_index(out_root: Path, set_name: str, entries: list[dict[str, str]], raw_files: list[str], latest: dict[str, str]) -> None:
    lines = [
        f"# {set_name} 资料集索引",
        "",
        "本索引列出资料集中的全部文档。每篇文档是一个目录：`doc.md` 为正文，`media/` 为图片。",
        "`doc.md` 开头的 front matter 包含 title、product_line、software（软件族与版本）、",
        "version_status（当前最新 / 历史版本 / 旧软件平台）、doc_type、language、source_file。",
        "正文中图片下方的 `> 图像注解 / 界面路径 / 图中文字 / 图中标注` 是对图片内容的文字说明。",
        "“当前最新”指该软件族在本资料集中收录的最高版本，不代表产品线的最新发布。",
        "",
        "## 产品线与最新版本",
        "",
        "| 软件族 | 产品线 | 资料集中的版本 | 当前最新 |",
        "|---|---|---|---|",
    ]
    fam_versions: dict[str, set[str]] = defaultdict(set)
    for e in entries:
        if e["family"]:
            fam_versions[e["family"]].add(e["version"])
    for fam in sorted(fam_versions):
        vs = ", ".join(sorted(fam_versions[fam], key=version_key))
        cur = "—（" + LEGACY_FAMILIES[fam] + "）" if fam in LEGACY_FAMILIES else latest[fam]
        lines.append(f"| {fam} | {product_line(fam)} | {vs} | {cur} |")
    lines.append("")
    groups: dict[str, list[dict[str, str]]] = defaultdict(list)
    for e in entries:
        parts = e["path"].split("/")
        key = "/".join(parts[:2]) if parts[0] == "Product-Document" and len(parts) > 2 else parts[0]
        groups[key].append(e)
    for key in sorted(groups):
        lines += [f"## {key}", ""]
        for e in sorted(groups[key], key=lambda x: x["path"]):
            meta = " · ".join(x for x in (f"{e['family']} {e['version']}".strip(), e["status"], e["doc_type"], e["language"]) if x)
            lines.append(f"- `{e['path']}/doc.md` — {e['title']}（{meta}）")
        lines.append("")
    if raw_files:
        lines += ["## 原始文件（未转换，按需用对应工具读取）", ""]
        lines += [f"- `{r}`" for r in raw_files]
        lines.append("")
    (out_root / "INDEX.md").write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main())
