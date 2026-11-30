#!/usr/bin/env python3
from __future__ import annotations

import argparse
import copy
import fnmatch
import hashlib
import html
import json
import os
import posixpath
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import zipfile
import zlib
import struct
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Iterable
import xml.etree.ElementTree as ET
from html.parser import HTMLParser

try:
    from PIL import Image
except ImportError:  # pragma: no cover - optional dependency in some environments
    Image = None

try:
    from openpyxl import load_workbook
except ImportError:  # pragma: no cover - optional dependency in some environments
    load_workbook = None

try:
    import xlrd
except ImportError:  # pragma: no cover - optional dependency in some environments
    xlrd = None

try:
    from pypdf import PdfReader
except ImportError:  # pragma: no cover - optional dependency in some environments
    PdfReader = None

try:
    import fitz
except ImportError:  # pragma: no cover - optional dependency in some environments
    fitz = None

try:
    from pptx import Presentation
    from pptx.enum.shapes import MSO_SHAPE_TYPE
except ImportError:  # pragma: no cover - optional dependency in some environments
    Presentation = None
    MSO_SHAPE_TYPE = None


FORMAT_VERSION = 3
CONVERTER_VERSION = "1.2.1"
SUPPORTED_SOURCE_EXTENSIONS = (".docx", ".txt", ".html", ".htm", ".xlsx", ".pdf", ".pptx", ".xls", ".doc")
DEFAULT_INCLUDE_GLOBS = [f"**/*{suffix}" for suffix in SUPPORTED_SOURCE_EXTENSIONS] + [f"*{suffix}" for suffix in SUPPORTED_SOURCE_EXTENSIONS]
DEFAULT_EXCLUDE_GLOBS = ["**/~$*", "~$*", "**/.~*", ".~*", "**/.DS_Store", ".DS_Store"]
DEFAULT_UNSUPPORTED_ANNOTATION_IMAGE_SUFFIXES = {".emf", ".wmf"}
DEFAULT_CONVERT_TO_PNG_ANNOTATION_IMAGE_SUFFIXES = {".bmp"}
IMAGE_ANNOTATION_SUPPORTED_SOURCE_EXTENSIONS = {".docx", ".pdf", ".pptx"}
XLSX_ROWS_PER_TABLE_BLOCK = 200
IMAGE_ANNOTATION_PROMPT_VERSION = "visual-v3"
IMAGE_ANNOTATION_SCHEMA_VERSION = 2
IMAGE_ANNOTATION_MAX_KEY_TEXT = 15
IMAGE_ANNOTATION_MAX_CALLOUTS = 6
TABLE_IMAGE_ANNOTATION_PLACEHOLDER_PATTERN = re.compile(r"<!-- image-annotation:(\d+) -->")
IMAGE_ANNOTATION_SCHEMA = {
    "type": "object",
    "properties": {
        "image_type": {"type": "string"},
        "summary": {"type": "string"},
        "ui_path": {"type": "string"},
        "key_text": {
            "type": "array",
            "items": {"type": "string"},
            "maxItems": IMAGE_ANNOTATION_MAX_KEY_TEXT,
        },
        "callouts": {
            "type": "array",
            "items": {"type": "string"},
            "maxItems": IMAGE_ANNOTATION_MAX_CALLOUTS,
        },
        "is_decorative": {"type": "boolean"},
    },
    "required": ["image_type", "summary", "ui_path", "key_text", "callouts", "is_decorative"],
    "additionalProperties": False,
}

GENERIC_TITLES = {
    "introduction",
    "aboutthisdocument",
    "revisionrecord",
    "copyrightnotice",
    "disclaimer",
    "概述",
    "关于本文档",
    "修订记录",
    "版权声明",
    "免责声明",
}
ROMAN_NUMERALS = (
    (1000, "M"),
    (900, "CM"),
    (500, "D"),
    (400, "CD"),
    (100, "C"),
    (90, "XC"),
    (50, "L"),
    (40, "XL"),
    (10, "X"),
    (9, "IX"),
    (5, "V"),
    (4, "IV"),
    (1, "I"),
)

NS = {
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
    "v": "urn:schemas-microsoft-com:vml",
    "cp": "http://schemas.openxmlformats.org/package/2006/metadata/core-properties",
    "dc": "http://purl.org/dc/elements/1.1/",
    "ep": "http://schemas.openxmlformats.org/officeDocument/2006/extended-properties",
    "cust": "http://schemas.openxmlformats.org/officeDocument/2006/custom-properties",
    "vt": "http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes",
}
PROJECT_ROOT = Path(__file__).resolve().parents[1]


def qn(prefix: str, local: str) -> str:
    return f"{{{NS[prefix]}}}{local}"


def iso_now() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def timestamp_now() -> str:
    return datetime.now(UTC).strftime("%Y%m%d-%H%M%S")


def normalize_text(value: str) -> str:
    value = value.replace("\u00A0", " ").replace("\u200B", "")
    value = value.replace("\r\n", "\n").replace("\r", "\n")
    return value


def clean_text(value: str) -> str:
    return re.sub(r"[ \t]+", " ", normalize_text(value)).strip()


def source_format_for_path(path: Path) -> str:
    return path.suffix.lower().lstrip(".")


def default_stats() -> dict[str, int]:
    return {
        "paragraphs": 0,
        "tables": 0,
        "images": 0,
        "lists": 0,
        "quotes": 0,
        "headings": 0,
        "textboxes": 0,
        "captions": 0,
        "table_rowspans": 0,
        "table_colspans": 0,
    }


def default_feature_flags() -> dict[str, bool]:
    return {
        "has_headers": False,
        "has_footers": False,
        "has_footnotes": False,
        "has_endnotes": False,
        "contains_textboxes": False,
        "contains_comments": False,
        "contains_complex_tables": False,
        "contains_image_annotations": False,
        "contains_heading_numbers": False,
        "contains_internal_links": False,
        "contains_fields": False,
        "contains_toc": False,
    }


def build_title_resolution(
    source_path: Path,
    *,
    content_title: str = "",
    core_title: str = "",
    source: str = "filename",
) -> dict[str, str | bool]:
    chosen_title = filename_title(source_path)
    return {
        "title": chosen_title,
        "source": source,
        "filename_title": chosen_title,
        "content_title": clean_text(content_title),
        "content_title_is_generic": bool(content_title and is_generic_title(content_title)),
        "core_title": clean_text(core_title),
        "core_title_is_generic": bool(core_title and is_generic_title(core_title)),
    }


def html_cell(value: str) -> str:
    text = normalize_text(value)
    if not text.strip():
        return "&nbsp;"
    return html.escape(text).replace("\n", "<br/>")


def render_html_table(rows: list[list[str]]) -> str:
    lines = ["<table>"]
    for row in rows:
        lines.append("  <tr>")
        for value in row:
            lines.append(f"    <td>{html_cell(value)}</td>")
        lines.append("  </tr>")
    lines.append("</table>")
    return "\n".join(lines)


def build_basic_metadata(
    *,
    source_root: Path,
    source_path: Path,
    output_dir: Path,
    markdown: str,
    title_resolution: dict[str, str | bool],
    stats: dict[str, object],
    feature_flags: dict[str, object],
    warnings: list[str],
    headings: list[dict[str, object]] | None = None,
    external_links: list[dict[str, str]] | None = None,
    internal_links: list[dict[str, str]] | None = None,
    images: list[dict[str, object]] | None = None,
    core_properties: dict[str, str] | None = None,
    document_properties: dict[str, str] | None = None,
    bookmarks: list[dict[str, object]] | None = None,
    fields: list[dict[str, object]] | None = None,
    headers: list[str] | None = None,
    footers: list[str] | None = None,
    footnotes: list[dict[str, str]] | None = None,
    endnotes: list[dict[str, str]] | None = None,
) -> dict[str, object]:
    source_stat = source_path.stat()
    source_sha256 = sha256_file(source_path)
    text_chars, word_count = markdown_text_metrics(markdown)
    stats = dict(stats)
    stats["text_chars"] = text_chars
    stats["word_count_approx"] = word_count
    return {
        "format_version": FORMAT_VERSION,
        "converter_version": CONVERTER_VERSION,
        "generated_at": iso_now(),
        "source_format": source_format_for_path(source_path),
        "source_name": source_path.name,
        "source_relative_path": source_path.relative_to(source_root).as_posix(),
        "source_sha256": source_sha256,
        "source_size_bytes": source_stat.st_size,
        "source_mtime_ns": source_stat.st_mtime_ns,
        "output_dir": str(output_dir),
        "title": title_resolution["title"],
        "title_resolution": title_resolution,
        "core_properties": core_properties or {},
        "document_properties": document_properties or {},
        "stats": stats,
        "headings": headings or [],
        "bookmarks": bookmarks or [],
        "external_links": external_links or [],
        "internal_links": internal_links or [],
        "fields": fields or [],
        "headers": headers or [],
        "footers": footers or [],
        "footnotes": footnotes or [],
        "endnotes": endnotes or [],
        "feature_flags": feature_flags,
        "images": images or [],
        "warnings": warnings,
    }


def alpha_index(value: int, uppercase: bool) -> str:
    if value <= 0:
        return str(value)
    letters: list[str] = []
    current = value
    while current > 0:
        current -= 1
        current, remainder = divmod(current, 26)
        letters.append(chr(ord("A") + remainder))
    rendered = "".join(reversed(letters))
    return rendered if uppercase else rendered.lower()


def roman_index(value: int, uppercase: bool) -> str:
    if value <= 0:
        return str(value)
    remaining = value
    parts: list[str] = []
    for integer, numeral in ROMAN_NUMERALS:
        while remaining >= integer:
            remaining -= integer
            parts.append(numeral)
    rendered = "".join(parts)
    return rendered if uppercase else rendered.lower()


def format_number_value(value: int, num_fmt: str) -> str:
    if num_fmt in {"decimal", "decimalEnclosedCircle", "decimalEnclosedParen"}:
        return str(value)
    if num_fmt == "decimalZero":
        return f"{value:02d}"
    if num_fmt == "upperLetter":
        return alpha_index(value, uppercase=True)
    if num_fmt == "lowerLetter":
        return alpha_index(value, uppercase=False)
    if num_fmt == "upperRoman":
        return roman_index(value, uppercase=True)
    if num_fmt == "lowerRoman":
        return roman_index(value, uppercase=False)
    return str(value)


def normalize_title_key(value: str) -> str:
    lowered = clean_text(value).lower()
    return re.sub(r"[^0-9a-z\u4e00-\u9fff]+", "", lowered)


def is_generic_title(value: str) -> bool:
    return normalize_title_key(value) in GENERIC_TITLES


def filename_title(path: Path) -> str:
    return clean_text(path.stem.replace("_", " "))


def bookmark_anchor_id(name: str) -> str:
    cleaned = re.sub(r"[^0-9A-Za-z_.:-]+", "-", clean_text(name)).strip("-")
    return cleaned or "bookmark"


def extract_bookmark_targets_from_instr(instr: str) -> list[str]:
    targets: list[str] = []
    patterns = [
        r"\b(?:REF|PAGEREF)\s+([^\s\\]+)",
        r"\bHYPERLINK\s+\\\\l\s+([^\s\\]+)",
        r"\bHYPERLINK\s+\\l\s+([^\s\\]+)",
    ]
    for pattern in patterns:
        for match in re.finditer(pattern, instr, flags=re.IGNORECASE):
            raw = clean_text(match.group(1)).strip('"')
            if raw and raw not in targets:
                targets.append(raw)
    return targets


def normalize_toc_link_text(text: str) -> str:
    normalized = clean_text(text)
    normalized = re.sub(r"\s+\d+$", "", normalized).strip()
    normalized = re.sub(r"(?<=[A-Za-z\u4e00-\u9fff）)])\d+$", "", normalized).strip()
    normalized = re.sub(r"^((?:\d+\.)+\d*|\d+\.)(?=[A-Za-z\u4e00-\u9fff])", r"\1 ", normalized)
    return normalized


def flatten_markdown_link_text(text: str) -> str:
    flattened = text
    pattern = re.compile(r"\[([^\]]+)\]\([^)]+\)")
    while True:
        updated = pattern.sub(r"\1", flattened)
        if updated == flattened:
            break
        flattened = updated
    return clean_text(flattened)


def collapse_adjacent_markdown_links(text: str) -> str:
    collapsed = text
    pattern = re.compile(r"\[([^\]]+)\]\((#[^)]+)\)\s+\[([^\]]+)\]\(\2\)")
    while True:
        updated = pattern.sub(lambda m: f"[{clean_text(m.group(1) + ' ' + m.group(3))}]({m.group(2)})", collapsed)
        if updated == collapsed:
            break
        collapsed = updated
    return collapsed


def markdown_image_alt_text(value: str, fallback: str) -> str:
    text = re.sub(r"\s+", " ", normalize_text(value or fallback)).strip()
    text = text.replace("[", "(").replace("]", ")")
    return text or "image"


def clean_legacy_doc_markdown(markdown: str) -> str:
    cleaned_lines: list[str] = []
    for raw_line in normalize_text(markdown).splitlines():
        line = raw_line.strip()
        if not line:
            cleaned_lines.append("")
            continue
        if line.startswith("HYPERLINK \\l "):
            match = re.match(r'^HYPERLINK\s+\\l\s+\S+\s+(.+)$', line)
            if match:
                visible = clean_text(match.group(1))
                if visible:
                    cleaned_lines.append(visible)
                continue
        cleaned_lines.append(raw_line)
    cleaned = "\n".join(cleaned_lines)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip() + "\n"
    return cleaned


def legacy_markdown_has_garbage(markdown: str) -> bool:
    sample = markdown[:4000]
    suspicious_chars = set("ˇ˚ﬂ⁄ƒ∆≈◊˝€‹›ﬁ‡‰Œœ±")
    suspicious = sum(1 for char in sample if char in suspicious_chars or 0xE000 <= ord(char) <= 0xF8FF)
    return suspicious >= 40


def is_legacy_readable_char(char: str) -> bool:
    codepoint = ord(char)
    return (
        char.isspace()
        or 0x20 <= codepoint <= 0x7E
        or 0x00A0 <= codepoint <= 0x024F
        or 0x4E00 <= codepoint <= 0x9FFF
        or 0x3000 <= codepoint <= 0x303F
        or 0xFF00 <= codepoint <= 0xFFEF
        or char in "，。、《》？；：‘’“”！（）【】—…·￥©®"
    )


def is_legacy_garbage_line(line: str) -> bool:
    compact = re.sub(r"\s+", "", line)
    if len(compact) < 24:
        return False
    readable = sum(1 for char in compact if is_legacy_readable_char(char))
    return readable / max(len(compact), 1) < 0.68


def extract_legacy_doc_utf16le_text(source_path: Path) -> str:
    raw = source_path.read_bytes().decode("utf-16le", errors="ignore")
    raw = raw.replace("\x00", "").replace("\r", "\n")
    start_positions = [raw.find(marker) for marker in ("引言", "目录", "1. ", "1 ", "概述", "Introduction") if raw.find(marker) >= 0]
    if start_positions:
        raw = raw[min(start_positions):]
    raw = re.sub(r"[\x01-\x08\x0b\x0c\x0e-\x1f]", "\n", raw)

    lines: list[str] = []
    previous_blank = False
    for raw_line in raw.splitlines():
        line = clean_text(raw_line)
        if not line:
            if not previous_blank:
                lines.append("")
            previous_blank = True
            continue
        previous_blank = False
        if is_legacy_garbage_line(line):
            continue
        lines.append(line)

    text = "\n".join(lines)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text


def parse_docproperty_name(instruction: str) -> str:
    match = re.search(r"\bDOCPROPERTY\s+(?:\"([^\"]+)\"|([^\s\\]+))", instruction, flags=re.IGNORECASE)
    if not match:
        return ""
    return clean_text(match.group(1) or match.group(2) or "")


def parse_includepicture_url(instruction: str) -> str:
    match = re.search(r"\bINCLUDEPICTURE\b.*?\"([^\"]+)\"", instruction, flags=re.IGNORECASE)
    if not match:
        return ""
    return clean_text(match.group(1))


def detect_docx_container(path: Path) -> tuple[str, str]:
    try:
        with path.open("rb") as handle:
            header = handle.read(16)
    except OSError as exc:
        return "unreadable", str(exc)

    if header.startswith(b"PK\x03\x04") and zipfile.is_zipfile(path):
        return "ooxml", "zip"
    if header.startswith(bytes.fromhex("d0cf11e0a1b11ae1")):
        return "ole", "legacy_ole"
    return "unknown", header.hex()


def looks_like_image_caption(text: str) -> bool:
    candidate = clean_text(text)
    if not candidate or len(candidate) > 160:
        return False
    return bool(
        re.match(
            r"^(图|Figure|FIGURE|Fig\.?|图片|Image)\s*[-\dA-Za-z一二三四五六七八九十（(]",
            candidate,
        )
    )


def markdown_text_metrics(markdown: str) -> tuple[int, int]:
    text = re.sub(r"!\[[^\]]*]\([^)]+\)", " ", markdown)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"^#+\s*", "", text, flags=re.MULTILINE)
    text = re.sub(r"\[\^([^\]]+)\]:", " ", text)
    text = re.sub(r"\[\^([^\]]+)\]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return len(text), len(text.split()) if text else 0


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while True:
            chunk = handle.read(1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def ensure_within_root(root: Path, target: Path) -> None:
    resolved_root = root.resolve()
    resolved_target = target.resolve()
    if resolved_root == resolved_target:
        raise ValueError(f"refusing to operate on root directly: {resolved_root}")
    if not str(resolved_target).startswith(f"{resolved_root}{Path('/')}"):
        raise ValueError(f"path escapes root: {resolved_target}")


def remove_empty_parents(start: Path, stop: Path) -> None:
    current = start
    resolved_stop = stop.resolve()
    while True:
        if current.resolve() == resolved_stop:
            return
        try:
            current.rmdir()
        except OSError:
            return
        current = current.parent


def markdown_image_paths(markdown: str) -> list[str]:
    return re.findall(r"!\[[^\]]*]\(([^)]+)\)", markdown)


def trim_context(value: str, limit: int = 320) -> str:
    value = clean_text(value)
    if len(value) <= limit:
        return value
    return f"{value[: limit - 1].rstrip()}…"


def extract_json_object(text: str) -> dict[str, object]:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    for line in reversed(lines):
        try:
            parsed = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(parsed, dict):
            return parsed
    raise ValueError("no JSON object found in codex output")


# Must be a model the Codex ChatGPT login accepts with image input. gpt-5.4-mini was retired for
# ChatGPT accounts in 2026 (400 model_not_found), which silently skipped every annotation.
# 2026-11 A/B on 20 real doc images (visual-v3): gpt-6-luna misread small screenshot text and
# invented log fields; gpt-6.1-sol at low effort had no factual errors at similar token cost.
DEFAULT_IMAGE_ANNOTATION_MODEL = "gpt-6.1-sol"
DEFAULT_IMAGE_ANNOTATION_REASONING_EFFORT = "low"


def codex_error_summary(output: str) -> str:
    """Codex prints a long banner first; the actionable part is the ERROR lines (or the tail)."""
    lines = [line.strip() for line in output.splitlines() if line.strip()]
    errors = [line for line in lines if line.startswith("ERROR")]
    picked = errors[-2:] if errors else lines[-3:]
    return clean_text(" ".join(dict.fromkeys(picked))) or "codex exec failed"


def is_annotation_setup_error(message: str) -> bool:
    """Errors that will hit every image (wrong model, signed out, missing CLI): stop instead of skipping."""
    lowered = message.lower()
    return any(
        marker in lowered
        for marker in (
            "model_not_found",
            "model is not supported",
            "not supported when using codex",
            "does not exist or you do not have access",
            "unauthorized",
            "not logged in",
            "please log in",
            "refresh_token",
            "no such file or directory",
        )
    )


def _tiny_png_bytes(width: int = 48, height: int = 24) -> bytes:
    row = b"\x00" + bytes([220, 40, 40]) * width
    raw = row * height

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def preflight_image_annotation(config: "ImageAnnotationConfig") -> None:
    """Annotate one generated image before touching documents, so a retired model or a signed-out
    Codex fails the run up front with a clear message instead of leaving every image unannotated."""
    with tempfile.TemporaryDirectory(prefix="docx-image-annotation-preflight-") as temp_dir:
        workspace = Path(temp_dir)
        image_path = workspace / "preflight.png"
        image_bytes = _tiny_png_bytes()
        image_path.write_bytes(image_bytes)
        annotator = CodexImageAnnotator(config, workspace)
        try:
            annotator.annotate(
                image_path,
                image_sha256=hashlib.sha256(image_bytes).hexdigest(),
                document_title="preflight",
                document_path="preflight.docx",
                heading_context=[],
                caption="",
                previous_text="",
                next_text="",
                alt_text="solid red rectangle",
                annotation_cache=None,
            )
        except Exception as exc:
            raise SystemExit(
                "Image annotation preflight failed with model "
                f"{config.model!r} via {config.command!r}: {clean_text(str(exc))[:400]}\n"
                "Pick a model this Codex login lists (codex app-server model/list, or try one with `codex exec -m <model>`) "
                "and pass --image-annotation-model, check `codex login status`, "
                "or rerun with --skip-image-annotation-preflight to bypass this check."
            ) from exc


def is_annotation_budget_error(message: str) -> bool:
    lowered = message.lower()
    return any(
        marker in lowered
        for marker in (
            "insufficient_quota",
            "rate limit",
            "rate_limit",
            "quota",
            "context_length_exceeded",
            "maximum context length",
            "token limit",
            "tokens",
        )
    )


@dataclass
class InlineToken:
    kind: str
    value: str
    data: dict[str, object] | None = None


class ImageAnnotationCache:
    def __init__(self, cache_path: Path) -> None:
        self.cache_path = cache_path
        self._lock = threading.Lock()
        self._entries: dict[tuple[str, str, str, int], dict[str, object]] = {}
        self._load()

    def _load(self) -> None:
        if not self.cache_path.exists():
            return
        try:
            lines = self.cache_path.read_text(encoding="utf-8").splitlines()
        except Exception:
            return
        for line in lines:
            if not line.strip():
                continue
            try:
                entry = json.loads(line)
            except json.JSONDecodeError:
                continue
            key = self._entry_key(entry)
            if key:
                self._entries[key] = entry

    def _entry_key(self, entry: dict[str, object]) -> tuple[str, str, str, int] | None:
        image_sha256 = entry.get("image_sha256")
        model = entry.get("model")
        prompt_version = entry.get("prompt_version")
        schema_version = entry.get("schema_version")
        if not (
            isinstance(image_sha256, str)
            and isinstance(model, str)
            and isinstance(prompt_version, str)
            and isinstance(schema_version, int)
        ):
            return None
        return (image_sha256, model, prompt_version, schema_version)

    def get(self, image_sha256: str, model: str, prompt_version: str, schema_version: int) -> dict[str, object] | None:
        key = (image_sha256, model, prompt_version, schema_version)
        with self._lock:
            entry = self._entries.get(key)
            if not entry:
                return None
            return copy.deepcopy(entry.get("annotation")) if isinstance(entry.get("annotation"), dict) else None

    def put(
        self,
        *,
        image_sha256: str,
        model: str,
        prompt_version: str,
        schema_version: int,
        annotation: dict[str, object],
    ) -> None:
        key = (image_sha256, model, prompt_version, schema_version)
        payload = {
            "cached_at": iso_now(),
            "image_sha256": image_sha256,
            "model": model,
            "prompt_version": prompt_version,
            "schema_version": schema_version,
            "annotation": annotation,
        }
        line = json.dumps(payload, ensure_ascii=False)
        self.cache_path.parent.mkdir(parents=True, exist_ok=True)
        with self._lock:
            if key in self._entries:
                return
            self._entries[key] = payload
            with self.cache_path.open("a", encoding="utf-8") as handle:
                handle.write(line + "\n")


@dataclass(frozen=True)
class ImageAnnotationConfig:
    enabled: bool
    model: str = DEFAULT_IMAGE_ANNOTATION_MODEL
    # Pinned so annotations don't inherit a costly default (e.g. xhigh) from the user's Codex config.
    reasoning_effort: str = DEFAULT_IMAGE_ANNOTATION_REASONING_EFFORT
    command: str = "codex"
    timeout_seconds: int = 180
    limit_per_doc: int | None = None
    # Concurrent Codex calls per document; long manuals otherwise annotate one image at a time.
    parallel: int = 1
    # Skip Codex startup network work (model list refresh, plugins, MCP servers, analytics).
    lean: bool = True
    fail_on_error: bool = False
    unsupported_suffixes: frozenset[str] = frozenset(DEFAULT_UNSUPPORTED_ANNOTATION_IMAGE_SUFFIXES)


@dataclass
class DocumentTask:
    source_root: Path
    source_path: Path
    output_root: Path
    force: bool
    image_annotation: ImageAnnotationConfig
    image_annotation_cache: ImageAnnotationCache | None = None


IMAGE_ANNOTATION_DOMAIN_CONTEXT = "\n".join(
    [
        "背景：这些图片来自 Baicells（佰才邦）的产品文档，面向技术支持工程师检索。",
        "- 产品线：4G eNB（Nova/Neutrino 系列，软件 BaiBLQ/BaiBLN/BaiBX/BaiBS_QAFA 等）、5G gNB（Aurora/Stellar 一体化、Pulsar BBU + Gamma RRU 分布式，软件 BaiBNQ/BaiBNN）、核心网 BaiCore/HaloB、融合网关 BaiWCG、网管 BaiOMC、计费 BaiBOSS、CPE（Atom/Photon，软件 BaiCE_*）、2G GSM（Nebula、BSC）。",
        "- 常见对象：Web 网管页面、OMC 页面、Linux 终端/日志、参数表、告警列表、组网拓扑、信令流程、安装示意图、设备面板/接口。",
        "- 常见术语：EARFCN/ARFCN、PCI、TAC、PLMN、Band/n48/n78、SAS/CBRS、S1/NG/X2/Xn、SCTP、GTP-U、IPsec、TR-069、SNMP、KPI、MML。",
    ]
)
IMAGE_ANNOTATION_TYPE_HINTS = "\n".join(
    [
        "按图片类型提取 key_text（逐字照抄图中可见文字，不翻译、不改写；看不清的字不要猜）：",
        "- 页面截图：菜单/页签名、字段名=取值（尤其被选中、被修改或被框出的项）、按钮名。",
        "- 终端/日志：命令本身、关键输出字段与取值、告警 ID 与名称、错误信息。",
        "- 表格截图：表头与关键行（参数名=取值）。",
        "- 拓扑/流程/信令图：网元或节点名、接口名、关键消息或步骤名、分支条件。",
        "- 型号/规格清单：列出所有型号及其规格，不要只挑几个。",
        "- 安装/设备图：部件名、接口/端口标签、步骤编号含义、尺寸与扭矩等数值。",
    ]
)


_LEAN_ARGS_LOCK = threading.Lock()
_LEAN_ARGS_CACHE: dict[str, list[str]] = {}


def codex_lean_exec_args(model: str) -> list[str]:
    """Per-call `-c` overrides that keep `codex exec` from doing startup network work.

    Measured 2026-11 (Codex CLI 0.165): each exec otherwise refreshes the online model list (~657 KB),
    syncs the remote plugin catalog, starts every MCP server in ~/.codex/config.toml and posts analytics —
    about 2.6 MB downloaded per image. With these overrides a call downloads ~20 KB.
    The user's Codex home and login stay untouched; only this process's config is overridden.
    """
    with _LEAN_ARGS_LOCK:
        if model in _LEAN_ARGS_CACHE:
            return _LEAN_ARGS_CACHE[model]
        args = ["-c", "features.plugins=false", "-c", "features.apps=false", "-c", "analytics.enabled=false"]
        codex_home = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
        try:
            import tomllib

            config = tomllib.loads((codex_home / "config.toml").read_text(encoding="utf-8"))
            for name in (config.get("mcp_servers") or {}):
                if re.fullmatch(r"[A-Za-z0-9_-]+", name):
                    args += ["-c", f"mcp_servers.{name}.enabled=false"]
        except (OSError, ValueError):
            pass
        try:
            cache = json.loads((codex_home / "models_cache.json").read_text(encoding="utf-8"))
            models = [m for m in cache.get("models") or [] if isinstance(m, dict) and m.get("slug") == model]
            if models:
                catalog_dir = Path(tempfile.mkdtemp(prefix="docx-image-annotation-catalog-"))
                catalog_path = catalog_dir / "models.json"
                catalog_path.write_text(json.dumps({"models": models}, ensure_ascii=False), encoding="utf-8")
                args += ["-c", f"model_catalog_json={catalog_path}"]
        except (OSError, ValueError):
            pass
        _LEAN_ARGS_CACHE[model] = args
        return args


class CodexImageAnnotator:
    def __init__(self, config: ImageAnnotationConfig, workspace_root: Path) -> None:
        self.config = config
        self.workspace_root = workspace_root
        self.schema_path = self._write_schema()
        self.lean_args = codex_lean_exec_args(config.model) if config.lean else []

    def _write_schema(self) -> Path:
        temp_dir = Path(tempfile.mkdtemp(prefix="docx-image-annotation-schema-"))
        schema_path = temp_dir / "schema.json"
        schema_path.write_text(json.dumps(IMAGE_ANNOTATION_SCHEMA, ensure_ascii=False, indent=2), encoding="utf-8")
        return schema_path

    def annotate(
        self,
        image_path: Path,
        *,
        image_sha256: str,
        document_title: str,
        document_path: str,
        heading_context: list[str],
        caption: str,
        previous_text: str,
        next_text: str,
        alt_text: str,
        annotation_cache: ImageAnnotationCache | None = None,
    ) -> dict[str, object]:
        if annotation_cache is not None:
            cached = annotation_cache.get(
                image_sha256=image_sha256,
                model=self.config.model,
                prompt_version=IMAGE_ANNOTATION_PROMPT_VERSION,
                schema_version=IMAGE_ANNOTATION_SCHEMA_VERSION,
            )
            if cached:
                cached["cache_hit"] = True
                return cached
        prompt = self._build_prompt(
            document_title=document_title,
            document_path=document_path,
            heading_context=heading_context,
            caption=caption,
            previous_text=previous_text,
            next_text=next_text,
            alt_text=alt_text,
        )
        prepared_image_path, prepared_temp_dir = self._prepare_annotation_input_image(image_path)
        command = [
            self.config.command,
            "exec",
            "--ephemeral",
            # The workspace is a temp/output folder, not a git repo; without this Codex refuses to run.
            "--skip-git-repo-check",
            *self.lean_args,
            "-m",
            self.config.model,
            "-c",
            f"model_reasoning_effort={self.config.reasoning_effort}",
            "-C",
            str(self.workspace_root),
            "--output-schema",
            str(self.schema_path),
            "-i",
            str(prepared_image_path),
            "-",
        ]
        try:
            completed = subprocess.run(
                command,
                input=prompt,
                text=True,
                capture_output=True,
                timeout=self.config.timeout_seconds,
                check=False,
            )
        finally:
            if prepared_temp_dir is not None:
                prepared_temp_dir.cleanup()
        if completed.returncode != 0:
            stderr = codex_error_summary(f"{completed.stderr or ''}\n{completed.stdout or ''}")
            raise RuntimeError(stderr)
        parsed = extract_json_object(completed.stdout)
        summary = clean_text(str(parsed.get("summary") or ""))
        image_type = clean_text(str(parsed.get("image_type") or "unknown"))
        key_text = [
            clean_text(str(item))
            for item in parsed.get("key_text") or []
            if clean_text(str(item))
        ]
        key_text = key_text[:IMAGE_ANNOTATION_MAX_KEY_TEXT]
        callouts = [
            clean_text(str(item))
            for item in parsed.get("callouts") or []
            if clean_text(str(item))
        ][:IMAGE_ANNOTATION_MAX_CALLOUTS]
        ui_path = clean_text(str(parsed.get("ui_path") or ""))
        is_decorative = bool(parsed.get("is_decorative"))
        return {
            "model": self.config.model,
            "image_type": image_type or "unknown",
            "summary": summary,
            "ui_path": ui_path,
            "key_text": key_text,
            "callouts": callouts,
            "is_decorative": is_decorative,
            "prompt_version": IMAGE_ANNOTATION_PROMPT_VERSION,
            "schema_version": IMAGE_ANNOTATION_SCHEMA_VERSION,
            "cache_hit": False,
            "generated_at": iso_now(),
        }

    def _prepare_annotation_input_image(self, image_path: Path) -> tuple[Path, tempfile.TemporaryDirectory[str] | None]:
        if image_path.suffix.lower() not in DEFAULT_CONVERT_TO_PNG_ANNOTATION_IMAGE_SUFFIXES:
            return image_path, None
        temp_dir = tempfile.TemporaryDirectory(prefix="docx-image-annotation-input-")
        converted_path = Path(temp_dir.name) / f"{image_path.stem}.png"
        try:
            self._convert_image_to_png(image_path, converted_path)
        except Exception:
            temp_dir.cleanup()
            raise
        return converted_path, temp_dir

    def _convert_image_to_png(self, source_path: Path, target_path: Path) -> None:
        if Image is None:
            raise RuntimeError("BMP annotation input requires Pillow to convert to PNG before sending to the LLM")
        with Image.open(source_path) as image:
            converted = image
            if image.mode == "P":
                converted = image.convert("RGBA")
            elif image.mode not in {"1", "L", "LA", "RGB", "RGBA"}:
                converted = image.convert("RGBA")
            converted.save(target_path, format="PNG")

    def _build_prompt(
        self,
        *,
        document_title: str,
        document_path: str,
        heading_context: list[str],
        caption: str,
        previous_text: str,
        next_text: str,
        alt_text: str,
    ) -> str:
        heading_lines = "\n".join(f"- {heading}" for heading in heading_context if heading) or "- (none)"
        parts = [
            "你在为企业知识库里的文档图片生成检索友好的结构化注解，结果会插入到 Markdown 中图片下方，供大模型检索和回答时引用。",
            "只根据图片和提供的文档上下文输出 JSON，不要输出额外解释。",
            "",
            IMAGE_ANNOTATION_DOMAIN_CONTEXT,
            "",
            "字段要求：",
            "- summary: 1-3 句中文，说明图片展示了什么、用于什么操作或得出什么结论；流程/信令图要说明流程类型（如 NG/N2 切换、Xn 切换、S1 切换、异系统切换、附着/注册）以及节点和走向；不要写图中和上下文都没有的信息。",
            "- ui_path: 若是页面截图，写出图中可见的菜单/导航路径（如 \"BTS Setting > Mobility Parameter > Inter-Freq\"）；看不到路径或不是页面截图时为空字符串。",
            f"- key_text: 最多 {IMAGE_ANNOTATION_MAX_KEY_TEXT} 条对检索和回答最有价值的图中文字，每条只写一个字段或一个对象（如 \"PCI=221\"），不要把多个字段拼在一条里；信息少时可以更少，没有就返回空数组。",
            f"- callouts: 最多 {IMAGE_ANNOTATION_MAX_CALLOUTS} 条，图中红框、箭头、高亮或手写标注所指的内容及其说明文字（作者强调的重点）；没有就返回空数组。",
            "- image_type: 简短英文 snake_case，如 ui_screenshot、terminal_screenshot、log_screenshot、table_screenshot、topology_diagram、sequence_diagram、flowchart、installation_diagram、device_diagram、device_photo、ui_icon、logo、decorative。",
            "- is_decorative: 仅当图片是 logo、装饰、封面背景或分隔图、不含技术信息时为 true（仍需给出简短 summary）；界面中的功能图标不算装饰。",
            "",
            IMAGE_ANNOTATION_TYPE_HINTS,
            "",
            f"文档标题: {document_title}",
            f"文档路径: {document_path}",
            f"图片 alt_text: {alt_text or '(none)'}",
            f"图片图注: {caption or '(none)'}",
            "当前图片所在标题路径:",
            heading_lines,
            f"图片前文: {previous_text or '(none)'}",
            f"图片后文: {next_text or '(none)'}",
        ]
        return "\n".join(parts)


class DocxMarkdownConverter:
    def __init__(self, source_root: Path, docx_path: Path, output_dir: Path) -> None:
        self.source_root = source_root
        self.docx_path = docx_path
        self.output_dir = output_dir
        self.media_dir = output_dir / "media"
        self.relative_path = docx_path.relative_to(source_root)
        self.warnings: list[str] = []
        self.stats = {
            "paragraphs": 0,
            "tables": 0,
            "images": 0,
            "lists": 0,
            "quotes": 0,
            "headings": 0,
            "textboxes": 0,
            "captions": 0,
            "table_rowspans": 0,
            "table_colspans": 0,
        }
        self.style_names: dict[str, str] = {}
        self.style_based_on: dict[str, str] = {}
        self.style_numpr_direct: dict[str, tuple[str | None, int | None]] = {}
        self.style_numpr_cache: dict[str, tuple[str | None, int | None]] = {}
        self.abstract_numbering: dict[str, dict[int, dict[str, object]]] = {}
        self.num_id_to_abstract: dict[str, str] = {}
        self.num_start_overrides: dict[str, dict[int, int]] = {}
        self.numbering_state: dict[str, dict[int, int]] = {}
        self.relationships: dict[str, str] = {}
        self.external_links: dict[str, str] = {}
        self.image_targets: dict[str, str] = {}
        self.image_alt_text: dict[str, str] = {}
        self.image_hashes: dict[str, str] = {}
        self.image_occurrences: list[dict[str, object]] = []
        self.image_occurrence_by_sequence: dict[int, dict[str, object]] = {}
        self.image_counter = 0
        self.image_sequence_counter = 0
        self.core_properties: dict[str, str] = {}
        self.document_properties: dict[str, str] = {}
        self.document_properties_lookup: dict[str, str] = {}
        self.heading_index: list[dict[str, object]] = []
        self.bookmarks_index: list[dict[str, object]] = []
        self.external_link_index: list[dict[str, str]] = []
        self.internal_link_index: list[dict[str, str]] = []
        self.field_index: list[dict[str, object]] = []
        self.referenced_bookmarks: set[str] = set()
        self.header_texts: list[str] = []
        self.footer_texts: list[str] = []
        self.footnote_map: dict[str, str] = {}
        self.endnote_map: dict[str, str] = {}
        self.referenced_footnote_ids: list[str] = []
        self.referenced_endnote_ids: list[str] = []
        self._seen_footnote_ids: set[str] = set()
        self._seen_endnote_ids: set[str] = set()
        self.pending_image_sequences: list[int] = []
        self.image_block_sequences: list[int] = []
        self.detected_content_title = ""
        self.rendered_blocks: list[str] = []
        self.rendered_markdown = ""
        self.feature_flags = {
            "has_headers": False,
            "has_footers": False,
            "has_footnotes": False,
            "has_endnotes": False,
            "contains_textboxes": False,
            "contains_comments": False,
            "contains_complex_tables": False,
            "contains_image_annotations": False,
            "contains_heading_numbers": False,
            "contains_internal_links": False,
            "contains_fields": False,
            "contains_toc": False,
        }

    def convert(self) -> dict[str, object]:
        if self.output_dir.exists():
            shutil.rmtree(self.output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.media_dir.mkdir(parents=True, exist_ok=True)
        source_stat = self.docx_path.stat()
        source_sha256 = sha256_file(self.docx_path)
        markdown = self._convert_docx()
        doc_path = self.output_dir / "doc.md"
        meta_path = self.output_dir / "meta.json"
        doc_path.write_text(markdown, encoding="utf-8")

        title_info = self._build_title_metadata(markdown)
        text_chars, word_count = markdown_text_metrics(markdown)
        self.stats["text_chars"] = text_chars
        self.stats["word_count_approx"] = word_count
        metadata = {
            "format_version": FORMAT_VERSION,
            "converter_version": CONVERTER_VERSION,
            "generated_at": iso_now(),
            "source_format": source_format_for_path(self.docx_path),
            "source_name": self.docx_path.name,
            "source_relative_path": self.relative_path.as_posix(),
            "source_sha256": source_sha256,
            "source_size_bytes": source_stat.st_size,
            "source_mtime_ns": source_stat.st_mtime_ns,
            "output_dir": str(self.output_dir),
            "title": title_info["title"],
            "title_resolution": title_info,
            "core_properties": self.core_properties,
            "document_properties": self.document_properties,
            "stats": self.stats,
            "headings": self.heading_index,
            "bookmarks": self.bookmarks_index,
            "external_links": self.external_link_index,
            "internal_links": self.internal_link_index,
            "fields": self.field_index,
            "headers": self.header_texts,
            "footers": self.footer_texts,
            "footnotes": [{"id": key, "text": value} for key, value in self.footnote_map.items()],
            "endnotes": [{"id": key, "text": value} for key, value in self.endnote_map.items()],
            "feature_flags": self.feature_flags,
            "images": self.image_occurrences,
            "warnings": self.warnings,
        }
        meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
        return metadata

    def _convert_docx(self) -> str:
        with zipfile.ZipFile(self.docx_path) as archive:
            self._load_styles(archive)
            self._load_numbering(archive)
            self._load_relationships(archive)
            self._load_core_properties(archive)
            self._load_supporting_parts(archive)
            document_xml = archive.read("word/document.xml")
            self.feature_flags["contains_comments"] = "word/comments.xml" in archive.namelist()
            document_root = ET.fromstring(document_xml)
            self._collect_document_references(document_root)
            body = document_root.find("w:body", NS)
            if body is None:
                raise ValueError(f"document body not found: {self.docx_path}")

            blocks = self._render_block_children(body, archive)

            self.detected_content_title = self._resolve_title_from_blocks(blocks)
            title = filename_title(self.docx_path)
            self._ensure_title_heading(blocks, title)
            self._seed_heading_index(title)
            self._append_referenced_notes(blocks)

            markdown = "\n\n".join(block.rstrip() for block in blocks if block and block.strip())
            markdown = re.sub(r"\n{3,}", "\n\n", markdown).strip() + "\n"
            self.rendered_blocks = list(blocks)
            self.rendered_markdown = markdown
            return markdown

    def _render_block_children(self, node: ET.Element, archive: zipfile.ZipFile) -> list[str]:
        blocks: list[str] = []
        for child in list(node):
            if child.tag == qn("w", "p"):
                rendered = self._render_paragraph(child, archive)
                if rendered:
                    blocks.extend(rendered)
            elif child.tag == qn("w", "tbl"):
                blocks.append(self._render_table(child, archive))
            elif list(child):
                blocks.extend(self._render_block_children(child, archive))
        return blocks

    def _load_styles(self, archive: zipfile.ZipFile) -> None:
        if "word/styles.xml" not in archive.namelist():
            return
        root = ET.fromstring(archive.read("word/styles.xml"))
        for style in root.findall("w:style", NS):
            style_id = style.get(qn("w", "styleId")) or ""
            name = style.find("w:name", NS)
            if style_id:
                self.style_names[style_id] = name.get(qn("w", "val")) if name is not None else style_id
                based_on = style.find("w:basedOn", NS)
                if based_on is not None and based_on.get(qn("w", "val")):
                    self.style_based_on[style_id] = based_on.get(qn("w", "val")) or ""
                ppr = style.find("w:pPr", NS)
                self.style_numpr_direct[style_id] = self._parse_num_pr(ppr.find("w:numPr", NS) if ppr is not None else None)

    def _load_numbering(self, archive: zipfile.ZipFile) -> None:
        numbering_name = "word/numbering.xml"
        if numbering_name not in archive.namelist():
            return
        root = ET.fromstring(archive.read(numbering_name))
        for abstract in root.findall("w:abstractNum", NS):
            abstract_id = abstract.get(qn("w", "abstractNumId")) or ""
            if not abstract_id:
                continue
            levels: dict[int, dict[str, object]] = {}
            for lvl in abstract.findall("w:lvl", NS):
                level_value = lvl.get(qn("w", "ilvl"))
                if level_value is None:
                    continue
                level = int(level_value)
                start = lvl.find("w:start", NS)
                lvl_text = lvl.find("w:lvlText", NS)
                num_fmt = lvl.find("w:numFmt", NS)
                suff = lvl.find("w:suff", NS)
                levels[level] = {
                    "start": int(start.get(qn("w", "val"), "1")) if start is not None else 1,
                    "lvl_text": lvl_text.get(qn("w", "val")) if lvl_text is not None else f"%{level + 1}",
                    "num_fmt": num_fmt.get(qn("w", "val")) if num_fmt is not None else "decimal",
                    "suff": suff.get(qn("w", "val")) if suff is not None else "tab",
                }
            if levels:
                self.abstract_numbering[abstract_id] = levels

        for num in root.findall("w:num", NS):
            num_id = num.get(qn("w", "numId")) or ""
            abstract_id_node = num.find("w:abstractNumId", NS)
            abstract_id = abstract_id_node.get(qn("w", "val")) if abstract_id_node is not None else None
            if not num_id or not abstract_id:
                continue
            self.num_id_to_abstract[num_id] = abstract_id
            overrides: dict[int, int] = {}
            for override in num.findall("w:lvlOverride", NS):
                level_value = override.get(qn("w", "ilvl"))
                start_override = override.find("w:startOverride", NS)
                if level_value is None or start_override is None:
                    continue
                overrides[int(level_value)] = int(start_override.get(qn("w", "val"), "1"))
            if overrides:
                self.num_start_overrides[num_id] = overrides

    def _parse_num_pr(self, num_pr: ET.Element | None) -> tuple[str | None, int | None]:
        if num_pr is None:
            return None, None
        num_id_node = num_pr.find("w:numId", NS)
        ilvl_node = num_pr.find("w:ilvl", NS)
        num_id = num_id_node.get(qn("w", "val")) if num_id_node is not None else None
        ilvl = int(ilvl_node.get(qn("w", "val"), "0")) if ilvl_node is not None else None
        if num_id in {None, "", "0"}:
            num_id = None
        return num_id, ilvl

    def _resolved_style_numpr(self, style_id: str | None) -> tuple[str | None, int | None]:
        if not style_id:
            return None, None
        cached = self.style_numpr_cache.get(style_id)
        if cached is not None:
            return cached
        direct_num_id, direct_ilvl = self.style_numpr_direct.get(style_id, (None, None))
        inherited_num_id, inherited_ilvl = self._resolved_style_numpr(self.style_based_on.get(style_id))
        resolved = (
            direct_num_id or inherited_num_id,
            direct_ilvl if direct_ilvl is not None else inherited_ilvl,
        )
        self.style_numpr_cache[style_id] = resolved
        return resolved

    def _effective_num_pr(self, paragraph: ET.Element, style_id: str | None) -> tuple[str | None, int | None]:
        ppr = paragraph.find("w:pPr", NS)
        direct_num_id, direct_ilvl = self._parse_num_pr(ppr.find("w:numPr", NS) if ppr is not None else None)
        style_num_id, style_ilvl = self._resolved_style_numpr(style_id)
        num_id = direct_num_id or style_num_id
        ilvl = direct_ilvl if direct_ilvl is not None else style_ilvl
        if num_id in {None, "", "0"}:
            return None, None
        # Word treats a numPr without w:ilvl as level 0 (common for "heading 1" styles);
        # skipping it left chapter headings unnumbered and every section rendered as "1.x".
        return num_id, 0 if ilvl is None else ilvl

    def _advance_numbering(self, num_id: str, ilvl: int) -> dict[str, object] | None:
        abstract_id = self.num_id_to_abstract.get(num_id)
        if not abstract_id:
            return None
        levels = self.abstract_numbering.get(abstract_id)
        if not levels or ilvl not in levels:
            return None

        for level in range(ilvl):
            if level not in levels:
                continue
            if level not in self.numbering_state.setdefault(num_id, {}):
                self.numbering_state[num_id][level] = self.num_start_overrides.get(num_id, {}).get(
                    level,
                    int(levels[level].get("start", 1)),
                )

        state = self.numbering_state.setdefault(num_id, {})
        for level in list(state.keys()):
            if level > ilvl:
                del state[level]

        start_value = self.num_start_overrides.get(num_id, {}).get(ilvl, int(levels[ilvl].get("start", 1)))
        state[ilvl] = start_value if ilvl not in state else int(state[ilvl]) + 1

        current_level = levels[ilvl]
        pattern = str(current_level.get("lvl_text") or f"%{ilvl + 1}")

        def replace(match: re.Match[str]) -> str:
            level = int(match.group(1)) - 1
            if level not in state:
                return ""
            level_def = levels.get(level, {})
            return format_number_value(int(state[level]), str(level_def.get("num_fmt") or "decimal"))

        rendered = re.sub(r"%(\d+)", replace, pattern).strip()
        return {
            "num_id": num_id,
            "ilvl": ilvl,
            "prefix": rendered,
            "num_fmt": str(current_level.get("num_fmt") or "decimal"),
        }

    def _paragraph_numbering(self, paragraph: ET.Element, style_id: str | None) -> dict[str, object] | None:
        num_id, ilvl = self._effective_num_pr(paragraph, style_id)
        if not num_id or ilvl is None:
            return None
        return self._advance_numbering(num_id, ilvl)

    def _heading_has_number_prefix(self, text: str, prefix: str) -> bool:
        candidate = clean_text(text)
        normalized_prefixes = {
            clean_text(prefix),
            clean_text(prefix).rstrip("."),
            clean_text(prefix).rstrip(".)"),
        }
        normalized_prefixes.discard("")
        return any(candidate == normalized or candidate.startswith(f"{normalized} ") for normalized in normalized_prefixes)

    def _load_relationships(self, archive: zipfile.ZipFile) -> None:
        rels_name = "word/_rels/document.xml.rels"
        if rels_name not in archive.namelist():
            return
        root = ET.fromstring(archive.read(rels_name))
        for rel in root:
            rel_id = rel.get("Id") or ""
            target = rel.get("Target") or ""
            rel_type = rel.get("Type") or ""
            if not rel_id or not target:
                continue
            if rel_type.endswith("/hyperlink"):
                self.external_links[rel_id] = target
            else:
                self.relationships[rel_id] = target

    def _load_core_properties(self, archive: zipfile.ZipFile) -> None:
        core_name = "docProps/core.xml"
        if core_name not in archive.namelist():
            root = None
        else:
            root = ET.fromstring(archive.read(core_name))
        if root is not None:
            for key in ("title", "subject", "creator", "description"):
                node = root.find(f"dc:{key}", NS) or root.find(f"cp:{key}", NS)
                if node is not None and node.text:
                    value = clean_text(node.text)
                    self.core_properties[key] = value
                    self._set_document_property(key, value)

        custom_name = "docProps/custom.xml"
        if custom_name in archive.namelist():
            custom_root = ET.fromstring(archive.read(custom_name))
            for prop in custom_root.findall("cust:property", NS):
                name = clean_text(prop.get("name") or "")
                if not name:
                    continue
                value = clean_text("".join(prop.itertext()))
                if value:
                    self._set_document_property(name, value)

        app_name = "docProps/app.xml"
        if app_name in archive.namelist():
            app_root = ET.fromstring(archive.read(app_name))
            for key in ("Company", "Manager", "Application", "AppVersion"):
                node = app_root.find(f"ep:{key}", NS)
                if node is not None and node.text:
                    self._set_document_property(key, clean_text(node.text))

    def _set_document_property(self, name: str, value: str) -> None:
        clean_name = clean_text(name)
        clean_value = clean_text(value)
        if not clean_name or not clean_value:
            return
        self.document_properties[clean_name] = clean_value
        self.document_properties_lookup[normalize_title_key(clean_name)] = clean_value

    def _lookup_document_property(self, name: str) -> str:
        return self.document_properties_lookup.get(normalize_title_key(name), "")

    def _load_supporting_parts(self, archive: zipfile.ZipFile) -> None:
        names = archive.namelist()
        header_names = sorted(name for name in names if re.match(r"word/header\d+\.xml$", name))
        footer_names = sorted(name for name in names if re.match(r"word/footer\d+\.xml$", name))
        footnote_name = "word/footnotes.xml"
        endnote_name = "word/endnotes.xml"

        self.feature_flags["has_headers"] = bool(header_names)
        self.feature_flags["has_footers"] = bool(footer_names)
        self.feature_flags["has_footnotes"] = footnote_name in names
        self.feature_flags["has_endnotes"] = endnote_name in names

        for header_name in header_names:
            text = self._extract_plain_text_from_part(archive.read(header_name))
            if text:
                self.header_texts.append(text)

        for footer_name in footer_names:
            text = self._extract_plain_text_from_part(archive.read(footer_name))
            if text:
                self.footer_texts.append(text)

        if footnote_name in names:
            self.footnote_map = self._extract_notes(archive.read(footnote_name))
        if endnote_name in names:
            self.endnote_map = self._extract_notes(archive.read(endnote_name))

    def _collect_document_references(self, root: ET.Element) -> None:
        for hyperlink in root.findall(".//w:hyperlink", NS):
            anchor = hyperlink.get(qn("w", "anchor"))
            if anchor:
                self.referenced_bookmarks.add(anchor)

        for field_simple in root.findall(".//w:fldSimple", NS):
            instr = clean_text(field_simple.get(qn("w", "instr")) or "")
            if not instr:
                continue
            targets = extract_bookmark_targets_from_instr(instr)
            property_name = parse_docproperty_name(instr)
            self.referenced_bookmarks.update(targets)
            display_text = clean_text("".join(node.text or "" for node in field_simple.findall(".//w:t", NS)))
            self.field_index.append(
                {
                    "kind": "fldSimple",
                    "instruction": instr,
                    "targets": targets,
                    "display_text": display_text,
                    "doc_property_name": property_name or None,
                    "doc_property_value": self._lookup_document_property(property_name) if property_name else None,
                }
            )
            self.feature_flags["contains_fields"] = True
            if " TOC " in f" {instr.upper()} " or instr.upper().startswith("TOC "):
                self.feature_flags["contains_toc"] = True

        for paragraph in root.findall(".//w:p", NS):
            instrs = [clean_text(node.text or "") for node in paragraph.findall(".//w:instrText", NS) if clean_text(node.text or "")]
            if not instrs:
                continue
            instr = " ".join(instrs)
            targets = extract_bookmark_targets_from_instr(instr)
            property_name = parse_docproperty_name(instr)
            self.referenced_bookmarks.update(targets)
            display_text = clean_text("".join(node.text or "" for node in paragraph.findall(".//w:t", NS)))
            self.field_index.append(
                {
                    "kind": "instrText",
                    "instruction": instr,
                    "targets": targets,
                    "display_text": display_text,
                    "doc_property_name": property_name or None,
                    "doc_property_value": self._lookup_document_property(property_name) if property_name else None,
                }
            )
            self.feature_flags["contains_fields"] = True
            if " TOC " in f" {instr.upper()} " or instr.upper().startswith("TOC "):
                self.feature_flags["contains_toc"] = True

    def _extract_plain_text_from_part(self, xml_bytes: bytes) -> str:
        root = ET.fromstring(xml_bytes)
        lines: list[str] = []
        for paragraph in root.findall(".//w:p", NS):
            text = clean_text("".join(node.text or "" for node in paragraph.findall(".//w:t", NS)))
            if text:
                lines.append(text)
        return "\n".join(lines)

    def _extract_notes(self, xml_bytes: bytes) -> dict[str, str]:
        root = ET.fromstring(xml_bytes)
        notes: dict[str, str] = {}
        for note in root:
            note_id = note.get(qn("w", "id")) or ""
            note_type = note.get(qn("w", "type"), "")
            if note_type in {"separator", "continuationSeparator", "continuationNotice"}:
                continue
            text = self._extract_plain_text_from_part(ET.tostring(note, encoding="utf-8"))
            if note_id and text:
                notes[note_id] = text
        return notes

    def _resolve_title_from_blocks(self, blocks: list[str]) -> str:
        for block in blocks:
            stripped = block.strip()
            if not stripped:
                continue
            if stripped.startswith("# "):
                return stripped[2:].strip()
            if not stripped.startswith("!"):
                first_line = stripped.splitlines()[0].strip()
                if first_line:
                    return re.sub(r"^#+\s*", "", first_line).strip()
        return filename_title(self.docx_path)

    def _build_title_metadata(self, markdown: str) -> dict[str, str | bool]:
        content_title = self.detected_content_title
        core_title = clean_text(self.core_properties.get("title", ""))
        chosen_title = filename_title(self.docx_path)
        return {
            "title": chosen_title,
            "source": "filename",
            "filename_title": chosen_title,
            "content_title": content_title,
            "content_title_is_generic": bool(content_title and is_generic_title(content_title)),
            "core_title": core_title,
            "core_title_is_generic": bool(core_title and is_generic_title(core_title)),
        }

    def _ensure_title_heading(self, blocks: list[str], title: str) -> None:
        if not blocks:
            blocks.append(f"# {title}")
            return
        first_non_empty_index = None
        for index, block in enumerate(blocks):
            if block and block.strip():
                first_non_empty_index = index
                break
        if first_non_empty_index is None:
            blocks.insert(0, f"# {title}")
            return
        first_block = blocks[first_non_empty_index].strip()
        if first_block.startswith("# "):
            return
        if clean_text(first_block.splitlines()[0]) == clean_text(title):
            blocks.insert(first_non_empty_index, f"# {title}")
            if first_non_empty_index + 1 < len(blocks):
                next_block = blocks[first_non_empty_index + 1].strip()
                if clean_text(next_block.splitlines()[0] if next_block else "") == clean_text(title):
                    del blocks[first_non_empty_index + 1]
        else:
            blocks.insert(first_non_empty_index, f"# {title}")

    def _seed_heading_index(self, title: str) -> None:
        if self.heading_index and clean_text(self.heading_index[0]["text"]) == clean_text(title):
            return
        self.stats["headings"] += 1
        self.heading_index.insert(0, {"level": 1, "number": None, "text": title, "full_text": title})

    def _append_referenced_notes(self, blocks: list[str]) -> None:
        if self.referenced_footnote_ids:
            blocks.append("## Footnotes")
            for note_id in self.referenced_footnote_ids:
                text = self.footnote_map.get(note_id)
                if text:
                    blocks.append(self._format_note_definition(f"fn-{note_id}", text))
        if self.referenced_endnote_ids:
            blocks.append("## Endnotes")
            for note_id in self.referenced_endnote_ids:
                text = self.endnote_map.get(note_id)
                if text:
                    blocks.append(self._format_note_definition(f"en-{note_id}", text))

    def _format_note_definition(self, label: str, text: str) -> str:
        lines = [clean_text(line) for line in normalize_text(text).splitlines() if clean_text(line)]
        if not lines:
            return f"[^{label}]:"
        first, *rest = lines
        formatted = [f"[^{label}]: {first}"]
        formatted.extend(f"    {line}" for line in rest)
        return "\n".join(formatted)

    def _paragraph_style(self, paragraph: ET.Element) -> tuple[str | None, str | None]:
        ppr = paragraph.find("w:pPr", NS)
        if ppr is None:
            return None, None
        pstyle = ppr.find("w:pStyle", NS)
        if pstyle is None:
            return None, None
        style_id = pstyle.get(qn("w", "val"))
        if not style_id:
            return None, None
        return style_id, self.style_names.get(style_id, style_id)

    def _paragraph_bookmarks(self, paragraph: ET.Element) -> list[dict[str, str]]:
        bookmarks: list[dict[str, str]] = []
        seen: set[str] = set()
        for bookmark in paragraph.findall(".//w:bookmarkStart", NS):
            name = clean_text(bookmark.get(qn("w", "name")) or "")
            if not name or name in seen or name == "_GoBack":
                continue
            if name.startswith("OLE_LINK") and name not in self.referenced_bookmarks:
                continue
            anchor = bookmark_anchor_id(name)
            bookmarks.append({"name": name, "anchor": anchor})
            seen.add(name)
        return bookmarks

    def _heading_level(self, style_id: str | None, style_name: str | None) -> int | None:
        for candidate in (style_name or "", style_id or ""):
            match = re.search(r"heading\s*([1-9])", candidate, re.IGNORECASE)
            if match:
                return int(match.group(1))
        return None

    def _is_quote_style(self, style_name: str | None) -> bool:
        if not style_name:
            return False
        lowered = style_name.lower()
        return "quote" in lowered or "引用" in style_name

    def _list_prefix(self, numbering: dict[str, object] | None) -> str | None:
        if not numbering:
            return None
        level = int(numbering.get("ilvl", 0))
        self.stats["lists"] += 1
        num_fmt = str(numbering.get("num_fmt") or "decimal")
        if num_fmt == "bullet":
            return f"{'  ' * level}- "
        prefix = clean_text(str(numbering.get("prefix") or ""))
        if not prefix:
            return f"{'  ' * level}- "
        return f"{'  ' * level}{prefix} "

    def _render_paragraph(self, paragraph: ET.Element, archive: zipfile.ZipFile) -> list[str]:
        self.stats["paragraphs"] += 1
        style_id, style_name = self._paragraph_style(paragraph)
        heading_level = self._heading_level(style_id, style_name)
        paragraph_bookmarks = self._paragraph_bookmarks(paragraph)
        quote_style = self._is_quote_style(style_name)
        numbering = self._paragraph_numbering(paragraph, style_id)
        list_prefix = None if heading_level else self._list_prefix(numbering)
        tokens = self._extract_inline_tokens(paragraph, archive)
        if not tokens:
            return []
        segments = self._tokens_to_segments(tokens)
        if not segments:
            return []

        outputs: list[str] = []
        for index, segment in enumerate(segments):
            if segment.kind == "image":
                outputs.append(segment.value)
                sequence = int(segment.data.get("sequence", 0)) if segment.data else 0
                if sequence:
                    self._mark_occurrence_container(sequence, "paragraph_block")
                    self.pending_image_sequences.append(sequence)
                    self.image_block_sequences.append(sequence)
                continue

            text = segment.value.strip()
            if not text:
                continue
            text = collapse_adjacent_markdown_links(text)
            is_caption = looks_like_image_caption(text)
            if is_caption and self.pending_image_sequences:
                self._assign_caption_to_pending_image(text)
                self.stats["captions"] += 1
            elif self.pending_image_sequences:
                self.pending_image_sequences.clear()
            if heading_level and index == 0 and len(segments) == 1:
                number_prefix = (
                    clean_text(str(numbering.get("prefix") or ""))
                    if numbering and str(numbering.get("num_fmt") or "") != "bullet"
                    else ""
                )
                full_text = text
                if number_prefix and not self._heading_has_number_prefix(text, number_prefix):
                    full_text = f"{number_prefix} {text}"
                    self.feature_flags["contains_heading_numbers"] = True
                self.stats["headings"] += 1
                self.heading_index.append(
                    {
                        "level": min(heading_level, 6),
                        "number": number_prefix or None,
                        "text": text,
                        "full_text": full_text,
                        "anchors": [bookmark["anchor"] for bookmark in paragraph_bookmarks] if paragraph_bookmarks else [],
                    }
                )
                outputs.append(f"{'#' * min(heading_level, 6)} {full_text}")
            elif quote_style:
                self.stats["quotes"] += 1
                outputs.append("\n".join(f"> {line}" if line else ">" for line in text.splitlines()))
            elif list_prefix and index == 0:
                lines = text.splitlines() or [text]
                first = f"{list_prefix}{lines[0]}"
                rest = [f"{' ' * len(list_prefix)}{line}" if line else "" for line in lines[1:]]
                outputs.append("\n".join([first, *rest]).rstrip())
            else:
                outputs.append(text)

        if outputs and paragraph_bookmarks:
            reference_text = clean_text(re.sub(r"^#+\s*", "", outputs[0].splitlines()[0]))
            for bookmark in paragraph_bookmarks:
                self.bookmarks_index.append(
                    {
                        "name": bookmark["name"],
                        "anchor": bookmark["anchor"],
                        "text": reference_text,
                        "heading_level": min(heading_level, 6) if heading_level else None,
                    }
                )
            outputs.insert(0, "\n".join(f'<a id="{bookmark["anchor"]}"></a>' for bookmark in paragraph_bookmarks))
        return outputs

    def _extract_inline_tokens(self, node: ET.Element, archive: zipfile.ZipFile) -> list[InlineToken]:
        tokens: list[InlineToken] = []
        self._append_child_sequence_tokens(list(node), tokens, archive)
        compact: list[InlineToken] = []
        for token in tokens:
            if token.kind == "text":
                if compact and compact[-1].kind == "text":
                    compact[-1].value += token.value
                else:
                    compact.append(token)
            else:
                compact.append(token)
        return compact

    def _append_child_sequence_tokens(self, children: list[ET.Element], tokens: list[InlineToken], archive: zipfile.ZipFile) -> None:
        index = 0
        while index < len(children):
            consumed, field_tokens = self._extract_field_sequence(children, index, archive)
            if consumed:
                tokens.extend(field_tokens)
                index += consumed
                continue
            self._append_node_tokens(children[index], tokens, archive)
            index += 1

    def _append_node_tokens(self, node: ET.Element, tokens: list[InlineToken], archive: zipfile.ZipFile) -> None:
        if node.tag in {qn("w", "drawing"), qn("w", "pict")}:
            tokens.extend(self._extract_embedded_tokens_from_node(node, archive))
            return
        children = list(node)
        if children:
            if node.tag == qn("w", "hyperlink"):
                rel_id = node.get(qn("r", "id"))
                anchor = node.get(qn("w", "anchor"))
                inner_tokens: list[InlineToken] = []
                self._append_child_sequence_tokens(children, inner_tokens, archive)
                if anchor and inner_tokens and all(token.kind == "text" for token in inner_tokens):
                    link_text = flatten_markdown_link_text("".join(token.value for token in inner_tokens))
                    if anchor.startswith("_Toc"):
                        link_text = normalize_toc_link_text(link_text)
                    target_anchor = bookmark_anchor_id(anchor)
                    if link_text:
                        self.feature_flags["contains_internal_links"] = True
                        self.internal_link_index.append({"text": link_text, "target": anchor, "href": f"#{target_anchor}"})
                        tokens.append(InlineToken("text", f"[{link_text}](#{target_anchor})"))
                    else:
                        tokens.append(InlineToken("text", f"#{target_anchor}"))
                    return
                if rel_id and rel_id in self.external_links and inner_tokens and all(token.kind == "text" for token in inner_tokens):
                    link_text = flatten_markdown_link_text("".join(token.value for token in inner_tokens))
                    link_url = self.external_links[rel_id]
                    if link_text:
                        self.external_link_index.append({"text": link_text, "url": link_url})
                        tokens.append(InlineToken("text", f"[{link_text}]({link_url})"))
                    else:
                        tokens.append(InlineToken("text", link_url))
                    return
                tokens.extend(inner_tokens)
                return
            self._append_child_sequence_tokens(children, tokens, archive)
            return

        if node.tag == qn("w", "t"):
            if node.text:
                tokens.append(InlineToken("text", normalize_text(node.text)))
            return
        if node.tag == qn("w", "instrText"):
            return
        if node.tag == qn("w", "tab"):
            tokens.append(InlineToken("text", "\t"))
            return
        if node.tag in {qn("w", "br"), qn("w", "cr")}:
            br_type = node.get(qn("w", "type"), "")
            tokens.append(InlineToken("text", "\n---\n" if br_type == "page" else "\n"))
            return
        if node.tag in {qn("w", "noBreakHyphen"), qn("w", "softHyphen")}:
            tokens.append(InlineToken("text", "-"))
            return
        if node.tag == qn("w", "footnoteReference"):
            note_id = node.get(qn("w", "id"))
            if note_id and note_id in self.footnote_map:
                if note_id not in self._seen_footnote_ids:
                    self._seen_footnote_ids.add(note_id)
                    self.referenced_footnote_ids.append(note_id)
                tokens.append(InlineToken("text", f"[^{f'fn-{note_id}'}]"))
            return
        if node.tag == qn("w", "endnoteReference"):
            note_id = node.get(qn("w", "id"))
            if note_id and note_id in self.endnote_map:
                if note_id not in self._seen_endnote_ids:
                    self._seen_endnote_ids.add(note_id)
                    self.referenced_endnote_ids.append(note_id)
                tokens.append(InlineToken("text", f"[^{f'en-{note_id}'}]"))
            return
    def _run_field_char_type(self, node: ET.Element) -> str | None:
        if node.tag != qn("w", "r"):
            return None
        fld_char = node.find("w:fldChar", NS)
        if fld_char is None:
            return None
        return fld_char.get(qn("w", "fldCharType"))

    def _extract_field_sequence(
        self,
        children: list[ET.Element],
        start_index: int,
        archive: zipfile.ZipFile,
    ) -> tuple[int, list[InlineToken]]:
        if self._run_field_char_type(children[start_index]) != "begin":
            return 0, []

        instruction_parts: list[str] = []
        result_tokens: list[InlineToken] = []
        mode = "instruction"
        index = start_index + 1
        while index < len(children):
            child = children[index]
            field_type = self._run_field_char_type(child)
            if field_type == "separate":
                mode = "result"
                index += 1
                continue
            if field_type == "end":
                instruction = clean_text("".join(instruction_parts))
                return index - start_index + 1, self._render_field_result(instruction, result_tokens)
            if mode == "instruction":
                for instr in child.findall(".//w:instrText", NS):
                    if instr.text:
                        instruction_parts.append(instr.text)
            else:
                instruction = clean_text("".join(instruction_parts))
                include_picture_url = parse_includepicture_url(instruction)
                self._append_field_result_node_tokens(child, result_tokens, archive, include_picture_url)
            index += 1
        return 0, []

    def _append_field_result_node_tokens(
        self,
        node: ET.Element,
        tokens: list[InlineToken],
        archive: zipfile.ZipFile,
        include_picture_url: str | None = None,
    ) -> None:
        if node.tag == qn("w", "hyperlink"):
            self._append_node_tokens(node, tokens, archive)
            return
        if node.tag in {qn("w", "drawing"), qn("w", "pict")}:
            tokens.extend(self._extract_embedded_tokens_from_node(node, archive, include_picture_url))
            return
        children = list(node)
        if children:
            for child in children:
                self._append_field_result_node_tokens(child, tokens, archive, include_picture_url)
            return
        if node.tag == qn("w", "t"):
            if node.text:
                tokens.append(InlineToken("text", normalize_text(node.text)))
            return
        if node.tag in {qn("w", "noBreakHyphen"), qn("w", "softHyphen")}:
            tokens.append(InlineToken("text", "-"))
            return
        if node.tag == qn("w", "tab"):
            tokens.append(InlineToken("text", "\t"))
            return
        if node.tag in {qn("w", "br"), qn("w", "cr")}:
            tokens.append(InlineToken("text", "\n"))
            return

    def _render_field_result(self, instruction: str, result_tokens: list[InlineToken]) -> list[InlineToken]:
        property_name = parse_docproperty_name(instruction)
        property_value = self._lookup_document_property(property_name) if property_name else ""
        include_picture_url = parse_includepicture_url(instruction)
        if not result_tokens:
            if property_value:
                return [InlineToken("text", property_value)]
            if include_picture_url:
                self.external_link_index.append({"text": include_picture_url, "url": include_picture_url})
                return [InlineToken("text", f"[{include_picture_url}]({include_picture_url})")]
            return []
        display_text = clean_text("".join(token.value for token in result_tokens if token.kind == "text"))
        if not display_text:
            if property_value:
                return [InlineToken("text", property_value)]
            return result_tokens
        if property_value and normalize_title_key(display_text) == normalize_title_key(property_name):
            display_text = property_value

        targets = extract_bookmark_targets_from_instr(instruction)
        if targets:
            target = targets[0]
            href = f"#{bookmark_anchor_id(target)}"
            self.feature_flags["contains_internal_links"] = True
            self.internal_link_index.append({"text": display_text, "target": target, "href": href})
            return [InlineToken("text", f"[{display_text}]({href})")]

        if "HYPERLINK" in instruction.upper() and display_text.startswith(("http://", "https://")):
            self.external_link_index.append({"text": display_text, "url": display_text})
            return [InlineToken("text", f"[{display_text}]({display_text})")]

        return result_tokens

    def _extract_embedded_tokens_from_node(
        self,
        node: ET.Element,
        archive: zipfile.ZipFile,
        source_url: str | None = None,
    ) -> list[InlineToken]:
        tokens: list[InlineToken] = []
        alt_text = ""

        for doc_pr in node.findall(".//wp:docPr", NS):
            alt_text = clean_text(doc_pr.get("descr") or doc_pr.get("title") or doc_pr.get("name") or "")
            if alt_text:
                break

        def visit(current: ET.Element) -> None:
            if current.tag == qn("w", "txbxContent"):
                blocks = self._render_textbox_content(current, archive)
                for block in blocks:
                    tokens.append(InlineToken("text", f"\n{block}\n"))
                return

            if current.tag == qn("a", "blip"):
                rel_id = current.get(qn("r", "embed")) or current.get(qn("r", "link"))
                if rel_id:
                    target = self.relationships.get(rel_id)
                    if not target:
                        self.warnings.append(f"missing relationship for image relId={rel_id} in {self.docx_path.name}")
                    else:
                        occurrence = self._extract_image_target(target, archive, alt_text, source_url)
                        if occurrence:
                            markdown_path = str(occurrence["output_path"])
                            markdown_alt = markdown_image_alt_text(alt_text, Path(markdown_path).stem)
                            tokens.append(
                                InlineToken(
                                    "image",
                                    f"![{markdown_alt}]({markdown_path})",
                                    {"sequence": occurrence["sequence"]},
                                )
                            )
                return

            if current.tag == qn("v", "imagedata"):
                rel_id = current.get(qn("r", "id"))
                if rel_id:
                    target = self.relationships.get(rel_id)
                    if not target:
                        self.warnings.append(f"missing relationship for image relId={rel_id} in {self.docx_path.name}")
                    else:
                        occurrence = self._extract_image_target(target, archive, alt_text, source_url)
                        if occurrence:
                            markdown_path = str(occurrence["output_path"])
                            markdown_alt = markdown_image_alt_text(alt_text, Path(markdown_path).stem)
                            tokens.append(
                                InlineToken(
                                    "image",
                                    f"![{markdown_alt}]({markdown_path})",
                                    {"sequence": occurrence["sequence"]},
                                )
                            )
                return

            for child in list(current):
                visit(child)

        visit(node)
        return tokens

    def _render_textbox_content(self, textbox: ET.Element, archive: zipfile.ZipFile) -> list[str]:
        blocks: list[str] = []
        for child in list(textbox):
            if child.tag == qn("w", "p"):
                rendered = self._render_paragraph(child, archive)
                if rendered:
                    blocks.extend(rendered)
            elif child.tag == qn("w", "tbl"):
                blocks.append(self._render_table(child, archive))
        if blocks:
            self.feature_flags["contains_textboxes"] = True
            self.stats["textboxes"] += 1
        return blocks

    def _extract_image_target(
        self,
        target: str,
        archive: zipfile.ZipFile,
        alt_text: str,
        source_url: str | None = None,
    ) -> dict[str, object] | None:
        normalized_target = posixpath.normpath(posixpath.join("word", target.replace("\\", "/")))
        if normalized_target.upper().endswith("NULL"):
            return None
        if normalized_target not in archive.namelist():
            self.warnings.append(f"image target not found: {normalized_target}")
            return None

        if normalized_target not in self.image_targets:
            self.image_counter += 1
            source_name = Path(normalized_target).name
            output_name = f"{self.image_counter:04d}-{source_name}"
            output_path = self.media_dir / output_name
            with archive.open(normalized_target) as src, output_path.open("wb") as dst:
                shutil.copyfileobj(src, dst)
            self.image_targets[normalized_target] = f"./media/{output_name}"
            self.image_alt_text[normalized_target] = alt_text
            self.image_hashes[normalized_target] = sha256_file(output_path)
            self.stats["images"] += 1
        elif alt_text and not self.image_alt_text.get(normalized_target):
            self.image_alt_text[normalized_target] = alt_text

        self.image_sequence_counter += 1
        occurrence = {
            "sequence": self.image_sequence_counter,
            "source_target": normalized_target,
            "output_path": self.image_targets[normalized_target],
            "alt_text": self.image_alt_text.get(normalized_target, alt_text),
            "content_sha256": self.image_hashes.get(normalized_target),
            "file_suffix": Path(str(self.image_targets[normalized_target])).suffix.lower(),
            "container": "unknown",
            "field_source_url": source_url or None,
        }
        self.image_occurrences.append(occurrence)
        self.image_occurrence_by_sequence[self.image_sequence_counter] = occurrence
        return occurrence

    def _mark_occurrence_container(self, sequence: int, container: str) -> None:
        occurrence = self.image_occurrence_by_sequence.get(sequence)
        if occurrence is not None:
            occurrence["container"] = container

    def _assign_caption_to_pending_image(self, caption: str) -> None:
        if not self.pending_image_sequences:
            return
        sequence = self.pending_image_sequences[-1]
        for occurrence in self.image_occurrences:
            if occurrence["sequence"] == sequence:
                occurrence["caption"] = caption
                alt_text = clean_text(str(occurrence.get("alt_text") or ""))
                if not alt_text or re.fullmatch(r"(图片|image)\s*\d+", alt_text, flags=re.IGNORECASE):
                    occurrence["alt_text"] = caption
                break
        self.pending_image_sequences.clear()

    def _tokens_to_segments(self, tokens: list[InlineToken]) -> list[InlineToken]:
        segments: list[InlineToken] = []
        text_buffer: list[str] = []

        def flush_text() -> None:
            if not text_buffer:
                return
            text = "".join(text_buffer)
            text = re.sub(r"[ \t]+\n", "\n", text)
            text = re.sub(r"\n{3,}", "\n\n", text)
            text = text.strip()
            if text:
                segments.append(InlineToken("text", text))
            text_buffer.clear()

        for token in tokens:
            if token.kind == "text":
                text_buffer.append(token.value)
            else:
                flush_text()
                segments.append(token)
        flush_text()
        return segments

    def _render_table(self, table: ET.Element, archive: zipfile.ZipFile) -> str:
        self.stats["tables"] += 1
        rows: list[list[dict[str, object]]] = []
        for row in table.findall("w:tr", NS):
            parsed_row: list[dict[str, object]] = []
            column = 0
            for cell in row.findall("w:tc", NS):
                attrs, colspan, vmerge = self._table_cell_attrs(cell)
                parsed_row.append(
                    {
                        "attrs": attrs,
                        "colspan": colspan,
                        "vmerge": vmerge,
                        "start_col": column,
                        "rowspan": 1,
                        "skip": False,
                        "content": self._render_table_cell(cell, archive),
                    }
                )
                column += colspan
            rows.append(parsed_row)

        open_merges: dict[int, dict[str, object]] = {}
        for row in rows:
            for cell in row:
                start_col = int(cell["start_col"])
                colspan = int(cell["colspan"])
                vmerge = cell["vmerge"]
                if vmerge == "continue":
                    source = open_merges.get(start_col)
                    if source and int(source["colspan"]) == colspan:
                        source["rowspan"] = int(source["rowspan"]) + 1
                        cell["skip"] = True
                        self.stats["table_rowspans"] += 1
                        for offset in range(colspan):
                            open_merges[start_col + offset] = source
                    else:
                        for offset in range(colspan):
                            open_merges[start_col + offset] = cell
                    continue

                for offset in range(colspan):
                    open_merges.pop(start_col + offset, None)
                if vmerge == "restart":
                    for offset in range(colspan):
                        open_merges[start_col + offset] = cell

        html_rows: list[str] = ["<table>"]
        for row in rows:
            html_rows.append("  <tr>")
            for cell in row:
                if cell["skip"]:
                    continue
                attrs = dict(cell["attrs"])
                if int(cell["rowspan"]) > 1:
                    attrs["rowspan"] = str(cell["rowspan"])
                attr_string = "".join(f' {key}="{value}"' for key, value in attrs.items())
                html_rows.append(f"    <td{attr_string}>{cell['content']}</td>")
            html_rows.append("  </tr>")
        html_rows.append("</table>")
        return "\n".join(html_rows)

    def _table_cell_attrs(self, cell: ET.Element) -> tuple[dict[str, str], int, str | None]:
        attrs: dict[str, str] = {}
        tc_pr = cell.find("w:tcPr", NS)
        if tc_pr is None:
            return attrs, 1, None
        colspan = 1
        grid_span = tc_pr.find("w:gridSpan", NS)
        if grid_span is not None:
            value = grid_span.get(qn("w", "val"))
            if value and value != "1":
                attrs["colspan"] = value
                colspan = int(value)
                self.feature_flags["contains_complex_tables"] = True
                self.stats["table_colspans"] += 1
        v_merge = tc_pr.find("w:vMerge", NS)
        merge_value = None
        if v_merge is not None:
            self.feature_flags["contains_complex_tables"] = True
            merge_value = v_merge.get(qn("w", "val"), "continue")
        return attrs, colspan, merge_value

    def _render_table_cell(self, cell: ET.Element, archive: zipfile.ZipFile) -> str:
        fragments: list[str] = []
        for child in list(cell):
            if child.tag == qn("w", "p"):
                tokens = self._extract_inline_tokens(child, archive)
                parts: list[str] = []
                for segment in self._tokens_to_segments(tokens):
                    if segment.kind == "text":
                        parts.append(collapse_adjacent_markdown_links(segment.value).replace("\n", "<br/>"))
                    else:
                        parts.append(segment.value)
                        sequence = int(segment.data.get("sequence", 0)) if segment.data else 0
                        if sequence:
                            self._mark_occurrence_container(sequence, "table_cell")
                            parts.append(f"<!-- image-annotation:{sequence} -->")
                text = "<br/>".join(part for part in parts if part)
                text = re.sub(r"^(?:<br/>)+", "", text)
                text = re.sub(r"(?:<br/>)+$", "", text)
                if text:
                    fragments.append(text)
            elif child.tag == qn("w", "tbl"):
                fragments.append(self._render_table(child, archive))
        return "<br/>".join(fragment for fragment in fragments if fragment) or "&nbsp;"


class TxtMarkdownConverter:
    def __init__(self, source_root: Path, source_path: Path, output_dir: Path) -> None:
        self.source_root = source_root
        self.source_path = source_path
        self.output_dir = output_dir
        self.media_dir = output_dir / "media"
        self.warnings: list[str] = []

    def convert(self) -> dict[str, object]:
        if self.output_dir.exists():
            shutil.rmtree(self.output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.media_dir.mkdir(parents=True, exist_ok=True)

        raw_text = self._read_text()
        title = filename_title(self.source_path)
        markdown = f"# {title}\n\n```text\n{raw_text.rstrip()}\n```\n" if raw_text.strip() else f"# {title}\n"
        doc_path = self.output_dir / "doc.md"
        meta_path = self.output_dir / "meta.json"
        doc_path.write_text(markdown, encoding="utf-8")

        line_count = len(normalize_text(raw_text).splitlines()) if raw_text else 0
        paragraph_count = len([part for part in re.split(r"\n\s*\n", normalize_text(raw_text)) if clean_text(part)]) if raw_text else 0
        stats = default_stats()
        stats["paragraphs"] = paragraph_count
        stats["headings"] = 1
        stats["line_count"] = line_count
        feature_flags = default_feature_flags()
        feature_flags["contains_code_block"] = True
        title_resolution = build_title_resolution(self.source_path)
        metadata = build_basic_metadata(
            source_root=self.source_root,
            source_path=self.source_path,
            output_dir=self.output_dir,
            markdown=markdown,
            title_resolution=title_resolution,
            stats=stats,
            feature_flags=feature_flags,
            warnings=self.warnings,
            headings=[{"level": 1, "number": None, "text": title, "full_text": title}],
            external_links=self._extract_external_links(raw_text),
        )
        meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
        return metadata

    def _read_text(self) -> str:
        last_error: Exception | None = None
        for encoding in ("utf-8", "utf-8-sig", "latin-1"):
            try:
                text = self.source_path.read_text(encoding=encoding)
                if encoding != "utf-8":
                    self.warnings.append(f"decoded text file using fallback encoding: {encoding}")
                return normalize_text(text)
            except UnicodeDecodeError as exc:
                last_error = exc
        raise RuntimeError(f"unable to decode text file: {last_error}") from last_error

    def _extract_external_links(self, text: str) -> list[dict[str, str]]:
        seen: set[str] = set()
        links: list[dict[str, str]] = []
        for url in re.findall(r"https?://[^\s)>\"']+", text or ""):
            if url in seen:
                continue
            seen.add(url)
            links.append({"text": url, "url": url})
        return links


class HtmlMarkdownParser(HTMLParser):
    BLOCK_TAGS = {
        "address",
        "article",
        "aside",
        "blockquote",
        "div",
        "dl",
        "fieldset",
        "figcaption",
        "figure",
        "footer",
        "form",
        "header",
        "hr",
        "main",
        "nav",
        "ol",
        "p",
        "pre",
        "section",
        "table",
        "tbody",
        "td",
        "tfoot",
        "th",
        "thead",
        "tr",
        "ul",
    }
    SKIP_TAGS = {"script", "style", "noscript"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.title_parts: list[str] = []
        self.headings: list[dict[str, object]] = []
        self.external_links: list[dict[str, str]] = []
        self._seen_links: set[tuple[str, str]] = set()
        self._skip_depth = 0
        self._in_title = False
        self._heading_level: int | None = None
        self._heading_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        attr_map = {name.lower(): value or "" for name, value in attrs}
        if tag in self.SKIP_TAGS:
            self._skip_depth += 1
            return
        if tag == "title":
            self._in_title = True
            return
        if self._skip_depth:
            return
        if tag in {"h1", "h2", "h3", "h4", "h5", "h6"}:
            self._ensure_blank_line()
            self._heading_level = int(tag[1])
            self._heading_parts = []
            self.parts.append("#" * self._heading_level + " ")
            return
        if tag == "br":
            self.parts.append("\n")
            return
        if tag == "li":
            self._ensure_line_start()
            self.parts.append("- ")
            return
        if tag == "a":
            href = clean_text(attr_map.get("href", ""))
            if href.startswith(("http://", "https://")):
                text = clean_text(attr_map.get("title", "") or href)
                key = (text, href)
                if key not in self._seen_links:
                    self._seen_links.add(key)
                    self.external_links.append({"text": text, "url": href})
            return
        if tag == "img":
            alt = clean_text(attr_map.get("alt", "") or attr_map.get("title", "") or attr_map.get("src", ""))
            if alt:
                self._ensure_line_start()
                self.parts.append(f"[Image: {alt}]")
            return
        if tag in self.BLOCK_TAGS:
            self._ensure_blank_line()

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag in self.SKIP_TAGS and self._skip_depth:
            self._skip_depth -= 1
            return
        if tag == "title":
            self._in_title = False
            return
        if self._skip_depth:
            return
        if self._heading_level is not None and tag == f"h{self._heading_level}":
            text = clean_text("".join(self._heading_parts))
            if text:
                self.headings.append({"level": self._heading_level, "number": None, "text": text, "full_text": text})
            self.parts.append("\n\n")
            self._heading_level = None
            self._heading_parts = []
            return
        if tag in self.BLOCK_TAGS or tag == "li":
            self._ensure_blank_line()

    def handle_data(self, data: str) -> None:
        if self._skip_depth:
            return
        text = clean_text(data)
        if not text:
            return
        if self._in_title:
            self.title_parts.append(text)
            return
        if self.parts and not self.parts[-1].endswith(("\n", " ", "(", "[", ":", "：", "/")):
            self.parts.append(" ")
        self.parts.append(text)
        if self._heading_level is not None:
            self._heading_parts.append(text)

    def markdown(self) -> str:
        text = "".join(self.parts)
        text = re.sub(r"[ \t]+\n", "\n", text)
        text = re.sub(r"\n{3,}", "\n\n", text)
        return text.strip()

    def title(self) -> str:
        return clean_text(" ".join(self.title_parts))

    def _ensure_line_start(self) -> None:
        if self.parts and not self.parts[-1].endswith("\n"):
            self.parts.append("\n")

    def _ensure_blank_line(self) -> None:
        if not self.parts:
            return
        current = "".join(self.parts[-2:])
        if current.endswith("\n\n"):
            return
        if current.endswith("\n"):
            self.parts.append("\n")
        else:
            self.parts.append("\n\n")


class HtmlMarkdownConverter:
    def __init__(self, source_root: Path, source_path: Path, output_dir: Path) -> None:
        self.source_root = source_root
        self.source_path = source_path
        self.output_dir = output_dir
        self.media_dir = output_dir / "media"
        self.warnings: list[str] = []

    def convert(self) -> dict[str, object]:
        if self.output_dir.exists():
            shutil.rmtree(self.output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.media_dir.mkdir(parents=True, exist_ok=True)

        raw_html = self._read_html()
        parser = HtmlMarkdownParser()
        parser.feed(raw_html)
        parser.close()

        title = parser.title() or filename_title(self.source_path)
        body_markdown = parser.markdown()
        markdown = f"# {title}\n\n{body_markdown}\n" if body_markdown else f"# {title}\n"
        doc_path = self.output_dir / "doc.md"
        meta_path = self.output_dir / "meta.json"
        doc_path.write_text(markdown, encoding="utf-8")

        stats = default_stats()
        stats["paragraphs"] = len([part for part in re.split(r"\n\s*\n", body_markdown) if clean_text(part)])
        stats["headings"] = 1 + len(parser.headings)
        feature_flags = default_feature_flags()
        title_resolution = build_title_resolution(
            self.source_path,
            content_title=title,
            core_title=title,
            source="html-title" if parser.title() else "filename",
        )
        metadata = build_basic_metadata(
            source_root=self.source_root,
            source_path=self.source_path,
            output_dir=self.output_dir,
            markdown=markdown,
            title_resolution=title_resolution,
            stats=stats,
            feature_flags=feature_flags,
            warnings=self.warnings,
            headings=[{"level": 1, "number": None, "text": title, "full_text": title}, *parser.headings],
            external_links=parser.external_links,
        )
        meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
        return metadata

    def _read_html(self) -> str:
        last_error: Exception | None = None
        for encoding in ("utf-8", "utf-8-sig", "gb18030", "latin-1"):
            try:
                text = self.source_path.read_text(encoding=encoding)
                if encoding != "utf-8":
                    self.warnings.append(f"decoded html file using fallback encoding: {encoding}")
                return normalize_text(text)
            except UnicodeDecodeError as exc:
                last_error = exc
        raise RuntimeError(f"unable to decode html file: {last_error}") from last_error


class XlsxMarkdownConverter:
    def __init__(self, source_root: Path, source_path: Path, output_dir: Path) -> None:
        self.source_root = source_root
        self.source_path = source_path
        self.output_dir = output_dir
        self.media_dir = output_dir / "media"
        self.warnings: list[str] = []
        self.external_links: list[dict[str, str]] = []
        self._seen_external_links: set[tuple[str, str]] = set()

    def convert(self) -> dict[str, object]:
        if load_workbook is None:
            raise RuntimeError("openpyxl is required to convert .xlsx files")
        if self.output_dir.exists():
            shutil.rmtree(self.output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.media_dir.mkdir(parents=True, exist_ok=True)

        workbook = load_workbook(self.source_path, data_only=True, read_only=False)
        title = filename_title(self.source_path)
        blocks = [f"# {title}"]
        headings = [{"level": 1, "number": None, "text": title, "full_text": title}]
        stats = default_stats()
        feature_flags = default_feature_flags()
        stats["headings"] = 1
        stats["worksheets"] = len(workbook.worksheets)

        for sheet in workbook.worksheets:
            headings.append({"level": 2, "number": None, "text": sheet.title, "full_text": sheet.title})
            stats["headings"] += 1
            sheet_blocks, sheet_stats, sheet_flags = self._render_sheet(sheet)
            blocks.extend(sheet_blocks)
            for key, value in sheet_stats.items():
                stats[key] = int(stats.get(key, 0)) + int(value)
            for key, value in sheet_flags.items():
                if value:
                    feature_flags[key] = True

        markdown = "\n\n".join(block.rstrip() for block in blocks if block and block.strip()).strip() + "\n"
        doc_path = self.output_dir / "doc.md"
        meta_path = self.output_dir / "meta.json"
        doc_path.write_text(markdown, encoding="utf-8")

        core_properties = {}
        document_properties = {}
        props = getattr(workbook, "properties", None)
        if props is not None:
            for key in ("title", "subject", "creator", "description", "keywords", "category", "lastModifiedBy"):
                value = clean_text(str(getattr(props, key, "") or ""))
                if not value:
                    continue
                if key in {"title", "subject", "creator", "description"}:
                    core_properties[key] = value
                document_properties[key] = value

        title_resolution = build_title_resolution(
            self.source_path,
            content_title=str(getattr(props, "title", "") or ""),
            core_title=str(getattr(props, "title", "") or ""),
        )
        metadata = build_basic_metadata(
            source_root=self.source_root,
            source_path=self.source_path,
            output_dir=self.output_dir,
            markdown=markdown,
            title_resolution=title_resolution,
            stats=stats,
            feature_flags=feature_flags,
            warnings=self.warnings,
            headings=headings,
            external_links=self.external_links,
            core_properties=core_properties,
            document_properties=document_properties,
        )
        meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
        return metadata

    def _render_sheet(self, sheet) -> tuple[list[str], dict[str, int], dict[str, bool]]:
        blocks = [f"## {sheet.title}"]
        stats = {"tables": 0, "paragraphs": 0, "lists": 0, "quotes": 0, "images": 0, "textboxes": 0, "captions": 0, "table_rowspans": 0, "table_colspans": 0}
        flags = {"contains_comments": False, "contains_complex_tables": False}
        merged_lookup: dict[tuple[int, int], tuple[int, int]] = {}
        for merged_range in sheet.merged_cells.ranges:
            bounds = merged_range.bounds
            for row in range(bounds[1], bounds[3] + 1):
                for col in range(bounds[0], bounds[2] + 1):
                    merged_lookup[(row, col)] = (bounds[1], bounds[0])
            flags["contains_complex_tables"] = True
            stats["table_rowspans"] += max(0, bounds[3] - bounds[1])
            stats["table_colspans"] += max(0, bounds[2] - bounds[0])

        max_row = int(sheet.max_row or 0)
        max_col = int(sheet.max_column or 0)
        used_row = 0
        used_col = 0
        for row in range(1, max_row + 1):
            row_has_content = False
            for col in range(1, max_col + 1):
                if self._cell_text(sheet, row, col, merged_lookup):
                    row_has_content = True
                    used_col = max(used_col, col)
            if row_has_content:
                used_row = row

        blocks.append(f"Rows: {used_row or 0}, Columns: {used_col or 0}")
        stats["paragraphs"] += 1
        if used_row == 0 or used_col == 0:
            blocks.append("_Empty sheet._")
            stats["paragraphs"] += 1
            return blocks, stats, flags

        rows: list[list[str]] = []
        for row in range(1, used_row + 1):
            values = [self._cell_text(sheet, row, col, merged_lookup) for col in range(1, used_col + 1)]
            if any(clean_text(value) for value in values):
                rows.append(values)

        if not rows:
            blocks.append("_Empty sheet._")
            stats["paragraphs"] += 1
            return blocks, stats, flags

        for start in range(0, len(rows), XLSX_ROWS_PER_TABLE_BLOCK):
            chunk = rows[start:start + XLSX_ROWS_PER_TABLE_BLOCK]
            row_start = start + 1
            row_end = start + len(chunk)
            if len(rows) > XLSX_ROWS_PER_TABLE_BLOCK:
                blocks.append(f"### Sheet Rows {row_start}-{row_end}")
                stats["paragraphs"] += 1
            blocks.append(render_html_table(chunk))
            stats["tables"] += 1
        return blocks, stats, flags

    def _cell_text(self, sheet, row: int, col: int, merged_lookup: dict[tuple[int, int], tuple[int, int]]) -> str:
        master_row, master_col = merged_lookup.get((row, col), (row, col))
        cell = sheet.cell(master_row, master_col)
        parts: list[str] = []
        if cell.value is not None:
            parts.append(self._stringify_cell_value(cell.value))
        hyperlink = getattr(cell, "hyperlink", None)
        target = clean_text(str(getattr(hyperlink, "target", "") or getattr(hyperlink, "location", "") or ""))
        if target:
            if not parts:
                parts.append(target)
            elif target not in parts[0]:
                parts.append(f"URL: {target}")
            label = clean_text(parts[0])
            key = (label or target, target)
            if key not in self._seen_external_links:
                self._seen_external_links.add(key)
                self.external_links.append({"text": label or target, "url": target})
        comment = getattr(cell, "comment", None)
        comment_text = clean_text(str(getattr(comment, "text", "") or ""))
        if comment_text:
            parts.append(f"Comment: {comment_text}")
        if comment_text:
            self.warnings.append(f"worksheet {sheet.title} contains cell comments")
        return "\n".join(part for part in parts if clean_text(part))

    def _stringify_cell_value(self, value: object) -> str:
        if value is None:
            return ""
        if isinstance(value, float) and value.is_integer():
            return str(int(value))
        if isinstance(value, datetime):
            return value.isoformat(sep=" ", timespec="seconds")
        return normalize_text(str(value))


class PdfMarkdownConverter:
    def __init__(self, source_root: Path, source_path: Path, output_dir: Path) -> None:
        self.source_root = source_root
        self.source_path = source_path
        self.output_dir = output_dir
        self.media_dir = output_dir / "media"
        self.warnings: list[str] = []
        self.rendered_blocks: list[str] = []
        self.image_block_sequences: list[int] = []
        self.image_occurrences: list[dict[str, object]] = []
        self.image_occurrence_by_sequence: dict[int, dict[str, object]] = {}
        self.image_counter = 0
        self.image_sequence_counter = 0
        self.image_hash_to_output: dict[str, str] = {}
        self.external_links: list[dict[str, str]] = []
        self._seen_external_links: set[tuple[str, str]] = set()

    def convert(self) -> dict[str, object]:
        if fitz is None:
            raise RuntimeError("PyMuPDF (fitz) is required to convert PDF files with image extraction")
        if self.output_dir.exists():
            shutil.rmtree(self.output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.media_dir.mkdir(parents=True, exist_ok=True)

        title = filename_title(self.source_path)
        page_records, document_properties = self._extract_pages()
        blocks = [f"# {title}"]
        headings = [{"level": 1, "number": None, "text": title, "full_text": title}]
        stats = default_stats()
        feature_flags = default_feature_flags()
        stats["headings"] = 1
        stats["pages"] = len(page_records)
        stats["images"] = 0
        feature_flags["contains_images"] = False
        feature_flags["contains_pdf_page_renders"] = False

        for page_record in page_records:
            index = int(page_record["page_number"])
            page_heading = f"Page {index}"
            headings.append({"level": 2, "number": None, "text": page_heading, "full_text": page_heading})
            stats["headings"] += 1
            blocks.append(f"## {page_heading}")

            page_blocks = list(page_record.get("blocks") or [])
            if not page_blocks:
                blocks.append("_No extractable page content._")
                stats["paragraphs"] += 1
                self.warnings.append(f"page {index} has no extractable content")
                continue

            page_has_text = False
            for block in page_blocks:
                kind = block.get("kind")
                if kind == "text":
                    text = normalize_text(str(block.get("text") or "")).strip()
                    if not text:
                        continue
                    blocks.append(text)
                    stats["paragraphs"] += 1
                    page_has_text = True
                elif kind == "image":
                    sequence = int(block.get("sequence") or 0)
                    occurrence = self.image_occurrence_by_sequence.get(sequence)
                    if not occurrence:
                        continue
                    image_path = str(occurrence["output_path"])
                    alt_text = markdown_image_alt_text(str(occurrence.get("alt_text") or ""), Path(image_path).stem)
                    blocks.append(f"![{alt_text}]({image_path})")
                    self.image_block_sequences.append(sequence)
                    feature_flags["contains_images"] = True
                    if occurrence.get("render_mode") == "page_render":
                        feature_flags["contains_pdf_page_renders"] = True

            if not page_has_text:
                self.warnings.append(f"page {index} has no extractable text")

        stats["images"] = len(self.image_hash_to_output)

        markdown = "\n\n".join(block.rstrip() for block in blocks if block and block.strip()).strip() + "\n"
        doc_path = self.output_dir / "doc.md"
        meta_path = self.output_dir / "meta.json"
        doc_path.write_text(markdown, encoding="utf-8")
        self.rendered_blocks = list(blocks)

        title_resolution = build_title_resolution(
            self.source_path,
            content_title=document_properties.get("title", ""),
            core_title=document_properties.get("title", ""),
        )
        metadata = build_basic_metadata(
            source_root=self.source_root,
            source_path=self.source_path,
            output_dir=self.output_dir,
            markdown=markdown,
            title_resolution=title_resolution,
            stats=stats,
            feature_flags=feature_flags,
            warnings=self.warnings,
            headings=headings,
            external_links=self.external_links,
            images=self.image_occurrences,
            core_properties={key: value for key, value in document_properties.items() if key in {"title", "subject", "author", "creator"}},
            document_properties=document_properties,
        )
        meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
        return metadata

    def _extract_pages(self) -> tuple[list[dict[str, object]], dict[str, str]]:
        document_properties: dict[str, str] = {}
        doc = fitz.open(self.source_path)
        fitz_metadata = doc.metadata or {}
        for key, value in fitz_metadata.items():
            cleaned_value = clean_text(str(value or ""))
            if cleaned_value:
                document_properties[str(key).lower()] = cleaned_value
        document_properties.setdefault("extractor", "pymupdf")

        if PdfReader is not None:
            try:
                reader = PdfReader(str(self.source_path))
                metadata = getattr(reader, "metadata", None) or {}
                for key, value in dict(metadata).items():
                    normalized_key = str(key).lstrip("/")
                    cleaned_value = clean_text(str(value or ""))
                    if cleaned_value:
                        document_properties.setdefault(normalized_key.lower(), cleaned_value)
            except Exception as exc:
                self.warnings.append(f"pypdf metadata extraction failed: {clean_text(str(exc))}")

        page_records: list[dict[str, object]] = []
        for page_number, page in enumerate(doc, start=1):
            page_blocks: list[dict[str, object]] = []
            page_has_text = False
            page_has_images = False
            page_seen_hashes: set[str] = set()
            text_dict = page.get_text("dict", sort=True)
            for block in text_dict.get("blocks", []):
                block_type = int(block.get("type", -1))
                if block_type == 0:
                    text = self._pdf_text_block_to_markdown(block)
                    if not text:
                        continue
                    page_blocks.append({"kind": "text", "text": text})
                    page_has_text = True
                    self._collect_external_links_from_text(text)
                elif block_type == 1:
                    occurrence = self._extract_pdf_embedded_image(block, page_number=page_number)
                    if not occurrence:
                        continue
                    page_blocks.append({"kind": "image", "sequence": occurrence["sequence"]})
                    page_has_images = True
                    if occurrence.get("content_sha256"):
                        page_seen_hashes.add(str(occurrence["content_sha256"]))

            if not page_has_images:
                xref_occurrences = self._extract_pdf_xref_fallback_images(doc, page, page_number, page_seen_hashes)
                for occurrence in xref_occurrences:
                    page_blocks.append({"kind": "image", "sequence": occurrence["sequence"]})
                    page_has_images = True

            if not page_has_images and not page_has_text and (page.get_drawings() or page.get_images(full=True)):
                occurrence = self._render_pdf_page_fallback(page, page_number)
                page_blocks.append({"kind": "image", "sequence": occurrence["sequence"]})
                page_has_images = True

            page_records.append(
                {
                    "page_number": page_number,
                    "blocks": page_blocks,
                    "has_text": page_has_text,
                    "has_images": page_has_images,
                }
            )
        doc.close()
        return page_records, document_properties

    def _pdf_text_block_to_markdown(self, block: dict[str, object]) -> str:
        lines_out: list[str] = []
        for line in block.get("lines", []):
            spans = line.get("spans", [])
            line_text = "".join(str(span.get("text") or "") for span in spans)
            cleaned = clean_text(line_text)
            if cleaned:
                lines_out.append(cleaned)
        return "\n".join(lines_out).strip()

    def _extract_pdf_embedded_image(self, block: dict[str, object], *, page_number: int) -> dict[str, object] | None:
        image_bytes = block.get("image")
        if not isinstance(image_bytes, (bytes, bytearray)) or not image_bytes:
            return None
        ext = clean_text(str(block.get("ext") or "png")).lower() or "png"
        bbox = [float(value) for value in block.get("bbox", [])] if block.get("bbox") else []
        return self._register_pdf_image(
            image_bytes=bytes(image_bytes),
            file_ext=ext,
            page_number=page_number,
            bbox=bbox,
            render_mode="embedded",
            alt_text=f"Page {page_number} image",
            source_ref=f"pdf-block-{page_number}-{block.get('number')}",
        )

    def _extract_pdf_xref_fallback_images(
        self,
        doc,
        page,
        page_number: int,
        page_seen_hashes: set[str],
    ) -> list[dict[str, object]]:
        occurrences: list[dict[str, object]] = []
        for index, image_info in enumerate(page.get_images(full=True), start=1):
            xref = int(image_info[0])
            try:
                extracted = doc.extract_image(xref)
            except Exception as exc:
                self.warnings.append(f"page {page_number} image xref {xref} extract failed: {clean_text(str(exc))}")
                continue
            image_bytes = extracted.get("image")
            if not isinstance(image_bytes, (bytes, bytearray)) or not image_bytes:
                continue
            image_hash = sha256_bytes(bytes(image_bytes))
            if image_hash in page_seen_hashes:
                continue
            page_seen_hashes.add(image_hash)
            bbox = []
            try:
                rects = page.get_image_rects(xref)
                if rects:
                    rect = rects[0]
                    bbox = [float(rect.x0), float(rect.y0), float(rect.x1), float(rect.y1)]
            except Exception:
                bbox = []
            occurrence = self._register_pdf_image(
                image_bytes=bytes(image_bytes),
                file_ext=clean_text(str(extracted.get("ext") or "png")).lower() or "png",
                page_number=page_number,
                bbox=bbox,
                render_mode="xref_fallback",
                alt_text=f"Page {page_number} image {index}",
                source_ref=f"xref-{xref}",
            )
            occurrences.append(occurrence)
        return occurrences

    def _render_pdf_page_fallback(self, page, page_number: int) -> dict[str, object]:
        matrix = fitz.Matrix(1.5, 1.5)
        pixmap = page.get_pixmap(matrix=matrix, alpha=False)
        image_bytes = pixmap.tobytes("png")
        return self._register_pdf_image(
            image_bytes=image_bytes,
            file_ext="png",
            page_number=page_number,
            bbox=[],
            render_mode="page_render",
            alt_text=f"Page {page_number} render",
            source_ref=f"page-render-{page_number}",
        )

    def _register_pdf_image(
        self,
        *,
        image_bytes: bytes,
        file_ext: str,
        page_number: int,
        bbox: list[float],
        render_mode: str,
        alt_text: str,
        source_ref: str,
    ) -> dict[str, object]:
        safe_ext = file_ext.lower().lstrip(".") or "png"
        if not re.fullmatch(r"[a-z0-9]+", safe_ext):
            safe_ext = "png"
        image_hash = sha256_bytes(image_bytes)
        output_rel = self.image_hash_to_output.get(image_hash)
        if output_rel is None:
            self.image_counter += 1
            output_name = f"{self.image_counter:04d}-page{page_number:03d}.{safe_ext}"
            output_path = self.media_dir / output_name
            output_path.write_bytes(image_bytes)
            output_rel = f"./media/{output_name}"
            self.image_hash_to_output[image_hash] = output_rel

        self.image_sequence_counter += 1
        occurrence = {
            "sequence": self.image_sequence_counter,
            "source_target": source_ref,
            "output_path": output_rel,
            "alt_text": alt_text,
            "content_sha256": image_hash,
            "file_suffix": Path(output_rel).suffix.lower(),
            "container": "pdf_block",
            "page_number": page_number,
            "bbox": bbox,
            "render_mode": render_mode,
        }
        self.image_occurrences.append(occurrence)
        self.image_occurrence_by_sequence[self.image_sequence_counter] = occurrence
        return occurrence

    def _collect_external_links_from_text(self, text: str) -> None:
        for url in re.findall(r"https?://[^\s)>\"']+", text or ""):
            key = (url, url)
            if key in self._seen_external_links:
                continue
            self._seen_external_links.add(key)
            self.external_links.append({"text": url, "url": url})


class PptxMarkdownConverter:
    def __init__(self, source_root: Path, source_path: Path, output_dir: Path) -> None:
        self.source_root = source_root
        self.source_path = source_path
        self.output_dir = output_dir
        self.media_dir = output_dir / "media"
        self.warnings: list[str] = []
        self.rendered_blocks: list[str] = []
        self.image_block_sequences: list[int] = []
        self.image_occurrences: list[dict[str, object]] = []
        self.image_occurrence_by_sequence: dict[int, dict[str, object]] = {}
        self.image_counter = 0
        self.image_sequence_counter = 0
        self.image_hash_to_output: dict[str, str] = {}
        self.external_links: list[dict[str, str]] = []
        self._seen_external_links: set[tuple[str, str]] = set()

    def convert(self) -> dict[str, object]:
        if Presentation is None or MSO_SHAPE_TYPE is None:
            raise RuntimeError("python-pptx is required to convert .pptx files")
        if self.output_dir.exists():
            shutil.rmtree(self.output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.media_dir.mkdir(parents=True, exist_ok=True)

        presentation = Presentation(str(self.source_path))
        core_title = clean_text(str(getattr(presentation.core_properties, "title", "") or ""))
        title = filename_title(self.source_path)
        blocks = [f"# {title}"]
        headings = [{"level": 1, "number": None, "text": title, "full_text": title}]
        stats = default_stats()
        stats["headings"] = 1
        stats["slides"] = len(presentation.slides)
        feature_flags = default_feature_flags()
        feature_flags["contains_images"] = False
        feature_flags["contains_speaker_notes"] = False

        for slide_number, slide in enumerate(presentation.slides, start=1):
            slide_title = self._slide_title(slide) or f"Slide {slide_number}"
            heading_text = f"Slide {slide_number}: {slide_title}" if slide_title != f"Slide {slide_number}" else slide_title
            blocks.append(f"## {heading_text}")
            headings.append({"level": 2, "number": None, "text": heading_text, "full_text": heading_text})
            stats["headings"] += 1

            slide_blocks = self._render_slide_shapes(slide, slide_number, stats, feature_flags)
            if slide_blocks:
                blocks.extend(slide_blocks)
            else:
                blocks.append("_No extractable slide content._")
                stats["paragraphs"] += 1

            notes_blocks = self._render_slide_notes(slide)
            if notes_blocks:
                feature_flags["contains_speaker_notes"] = True
                blocks.append("### Notes")
                stats["headings"] += 1
                blocks.extend(notes_blocks)
                stats["paragraphs"] += len(notes_blocks)

        stats["images"] = len(self.image_hash_to_output)
        if stats["images"] > 0:
            feature_flags["contains_images"] = True

        markdown = "\n\n".join(block.rstrip() for block in blocks if block and block.strip()).strip() + "\n"
        doc_path = self.output_dir / "doc.md"
        meta_path = self.output_dir / "meta.json"
        doc_path.write_text(markdown, encoding="utf-8")
        self.rendered_blocks = list(blocks)

        core_properties = {}
        document_properties = {}
        cp = presentation.core_properties
        for key in ("title", "subject", "author", "keywords", "comments", "category", "last_modified_by"):
            value = clean_text(str(getattr(cp, key, "") or ""))
            if not value:
                continue
            document_properties[key] = value
            if key in {"title", "subject", "author", "comments"}:
                core_properties[key] = value

        title_resolution = build_title_resolution(
            self.source_path,
            content_title=core_title,
            core_title=core_title,
        )
        metadata = build_basic_metadata(
            source_root=self.source_root,
            source_path=self.source_path,
            output_dir=self.output_dir,
            markdown=markdown,
            title_resolution=title_resolution,
            stats=stats,
            feature_flags=feature_flags,
            warnings=self.warnings,
            headings=headings,
            external_links=self.external_links,
            images=self.image_occurrences,
            core_properties=core_properties,
            document_properties=document_properties,
        )
        meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
        return metadata

    def _slide_title(self, slide) -> str:
        title_shape = getattr(slide.shapes, "title", None)
        if title_shape is not None:
            text = self._extract_shape_text(title_shape)
            if text:
                return clean_text(text.splitlines()[0])
        for shape in slide.shapes:
            text = self._extract_shape_text(shape)
            if text:
                return clean_text(text.splitlines()[0])
        return ""

    def _render_slide_shapes(self, slide, slide_number: int, stats: dict[str, int], feature_flags: dict[str, bool]) -> list[str]:
        blocks: list[str] = []
        for shape_index, shape in enumerate(slide.shapes, start=1):
            blocks.extend(self._render_shape(shape, slide_number, shape_index, stats, feature_flags))
        return blocks

    def _render_shape(
        self,
        shape,
        slide_number: int,
        shape_index: int,
        stats: dict[str, int],
        feature_flags: dict[str, bool],
    ) -> list[str]:
        blocks: list[str] = []
        shape_type = getattr(shape, "shape_type", None)

        if shape_type == MSO_SHAPE_TYPE.GROUP:
            for child_index, child in enumerate(shape.shapes, start=1):
                blocks.extend(self._render_shape(child, slide_number, int(f"{shape_index}{child_index}"), stats, feature_flags))
            return blocks

        if hasattr(shape, "has_table") and shape.has_table:
            rows: list[list[str]] = []
            for row in shape.table.rows:
                values = [self._extract_shape_text(cell) for cell in row.cells]
                rows.append(values)
            blocks.append(render_html_table(rows))
            stats["tables"] += 1
            return blocks

        if self._shape_has_image(shape):
            occurrence = self._extract_pptx_image(shape, slide_number, shape_index)
            if occurrence is not None:
                image_path = str(occurrence["output_path"])
                alt_text = markdown_image_alt_text(str(occurrence.get("alt_text") or ""), Path(image_path).stem)
                blocks.append(f"![{alt_text}]({image_path})")
                self.image_block_sequences.append(int(occurrence["sequence"]))
                return blocks

        text = self._extract_shape_text(shape)
        if text:
            blocks.append(text)
            stats["paragraphs"] += 1
            self._collect_external_links_from_text(text)
            return blocks

        return blocks

    def _render_slide_notes(self, slide) -> list[str]:
        try:
            notes_slide = slide.notes_slide
        except Exception:
            return []
        blocks: list[str] = []
        for shape in notes_slide.shapes:
            text = self._extract_shape_text(shape)
            if not text:
                continue
            cleaned = clean_text(text)
            if not cleaned or cleaned.lower() in {"click to add notes", "点击此处添加备注"}:
                continue
            blocks.append(text)
            self._collect_external_links_from_text(text)
        return blocks

    def _extract_shape_text(self, shape) -> str:
        text_frame = getattr(shape, "text_frame", None)
        if text_frame is not None:
            lines: list[str] = []
            for paragraph in text_frame.paragraphs:
                text = clean_text("".join(run.text for run in paragraph.runs) or paragraph.text or "")
                if not text:
                    continue
                level = int(getattr(paragraph, "level", 0) or 0)
                bullet = f"{'  ' * level}- " if level > 0 or len(text_frame.paragraphs) > 1 else ""
                lines.append(f"{bullet}{text}" if bullet else text)
            return "\n".join(lines).strip()
        if hasattr(shape, "text"):
            return clean_text(str(shape.text or ""))
        if hasattr(shape, "cells"):
            rows = [" | ".join(clean_text(cell.text) for cell in row.cells) for row in shape.rows]
            return "\n".join(row for row in rows if row.strip())
        return ""

    def _shape_has_image(self, shape) -> bool:
        # hasattr() only swallows AttributeError; python-pptx raises ValueError("no embedded image")
        # for linked pictures, which used to fail the whole deck.
        try:
            if hasattr(shape, "image"):
                return True
        except ValueError:
            return False
        shape_type = getattr(shape, "shape_type", None)
        return shape_type in {MSO_SHAPE_TYPE.PICTURE, MSO_SHAPE_TYPE.LINKED_PICTURE}

    def _extract_pptx_image(self, shape, slide_number: int, shape_index: int) -> dict[str, object] | None:
        try:
            image = shape.image
        except Exception:
            return None
        image_bytes = image.blob
        if not image_bytes:
            return None
        image_hash = sha256_bytes(image_bytes)
        output_rel = self.image_hash_to_output.get(image_hash)
        ext = clean_text(str(getattr(image, "ext", "") or "")).lower() or "png"
        if output_rel is None:
            self.image_counter += 1
            output_name = f"{self.image_counter:04d}-slide{slide_number:03d}.{ext}"
            output_path = self.media_dir / output_name
            output_path.write_bytes(image_bytes)
            output_rel = f"./media/{output_name}"
            self.image_hash_to_output[image_hash] = output_rel
        self.image_sequence_counter += 1
        occurrence = {
            "sequence": self.image_sequence_counter,
            "source_target": f"slide-{slide_number}-shape-{shape_index}",
            "output_path": output_rel,
            "alt_text": clean_text(getattr(shape, "name", "") or f"Slide {slide_number} image"),
            "content_sha256": image_hash,
            "file_suffix": Path(output_rel).suffix.lower(),
            "container": "pptx_block",
            "slide_number": slide_number,
        }
        self.image_occurrences.append(occurrence)
        self.image_occurrence_by_sequence[self.image_sequence_counter] = occurrence
        return occurrence

    def _collect_external_links_from_text(self, text: str) -> None:
        for url in re.findall(r"https?://[^\s)>\"']+", text or ""):
            key = (url, url)
            if key in self._seen_external_links:
                continue
            self._seen_external_links.add(key)
            self.external_links.append({"text": url, "url": url})


class XlsMarkdownConverter:
    def __init__(self, source_root: Path, source_path: Path, output_dir: Path) -> None:
        self.source_root = source_root
        self.source_path = source_path
        self.output_dir = output_dir
        self.media_dir = output_dir / "media"
        self.warnings: list[str] = []

    def convert(self) -> dict[str, object]:
        if xlrd is None:
            raise RuntimeError("xlrd is required to convert .xls files")
        if self.output_dir.exists():
            shutil.rmtree(self.output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.media_dir.mkdir(parents=True, exist_ok=True)

        workbook = xlrd.open_workbook(str(self.source_path), formatting_info=False)
        title = filename_title(self.source_path)
        blocks = [f"# {title}"]
        headings = [{"level": 1, "number": None, "text": title, "full_text": title}]
        stats = default_stats()
        feature_flags = default_feature_flags()
        stats["headings"] = 1
        stats["worksheets"] = workbook.nsheets

        for sheet in workbook.sheets():
            headings.append({"level": 2, "number": None, "text": sheet.name, "full_text": sheet.name})
            stats["headings"] += 1
            sheet_blocks, sheet_stats = self._render_sheet(workbook, sheet)
            blocks.extend(sheet_blocks)
            for key, value in sheet_stats.items():
                stats[key] = int(stats.get(key, 0)) + int(value)

        markdown = "\n\n".join(block.rstrip() for block in blocks if block and block.strip()).strip() + "\n"
        doc_path = self.output_dir / "doc.md"
        meta_path = self.output_dir / "meta.json"
        doc_path.write_text(markdown, encoding="utf-8")

        title_resolution = build_title_resolution(self.source_path)
        metadata = build_basic_metadata(
            source_root=self.source_root,
            source_path=self.source_path,
            output_dir=self.output_dir,
            markdown=markdown,
            title_resolution=title_resolution,
            stats=stats,
            feature_flags=feature_flags,
            warnings=self.warnings,
            headings=headings,
        )
        meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
        return metadata

    def _render_sheet(self, workbook, sheet) -> tuple[list[str], dict[str, int]]:
        blocks = [f"## {sheet.name}"]
        stats = {"tables": 0, "paragraphs": 1, "lists": 0, "quotes": 0, "images": 0, "textboxes": 0, "captions": 0, "table_rowspans": 0, "table_colspans": 0}
        used_rows: list[list[str]] = []
        max_col = 0
        for rowx in range(sheet.nrows):
            values = [self._cell_to_text(workbook, sheet, rowx, colx) for colx in range(sheet.ncols)]
            if any(clean_text(value) for value in values):
                used_rows.append(values)
                max_col = max(max_col, len(values))
        blocks.append(f"Rows: {len(used_rows)}, Columns: {max_col}")
        if not used_rows:
            blocks.append("_Empty sheet._")
            stats["paragraphs"] += 1
            return blocks, stats
        for start in range(0, len(used_rows), XLSX_ROWS_PER_TABLE_BLOCK):
            chunk = used_rows[start:start + XLSX_ROWS_PER_TABLE_BLOCK]
            row_start = start + 1
            row_end = start + len(chunk)
            if len(used_rows) > XLSX_ROWS_PER_TABLE_BLOCK:
                blocks.append(f"### Sheet Rows {row_start}-{row_end}")
                stats["paragraphs"] += 1
            blocks.append(render_html_table(chunk))
            stats["tables"] += 1
        return blocks, stats

    def _cell_to_text(self, workbook, sheet, rowx: int, colx: int) -> str:
        cell = sheet.cell(rowx, colx)
        ctype = cell.ctype
        value = cell.value
        if ctype == xlrd.XL_CELL_EMPTY:
            return ""
        if ctype == xlrd.XL_CELL_TEXT:
            return normalize_text(str(value))
        if ctype == xlrd.XL_CELL_NUMBER:
            if float(value).is_integer():
                return str(int(value))
            return str(value)
        if ctype == xlrd.XL_CELL_DATE:
            try:
                dt = xlrd.xldate_as_datetime(value, workbook.datemode)
                return dt.isoformat(sep=" ", timespec="seconds")
            except Exception:
                return str(value)
        if ctype == xlrd.XL_CELL_BOOLEAN:
            return "TRUE" if value else "FALSE"
        if ctype == xlrd.XL_CELL_ERROR:
            return f"#ERROR:{value}"
        return normalize_text(str(value))


class DocMarkdownConverter:
    def __init__(self, source_root: Path, source_path: Path, output_dir: Path) -> None:
        self.source_root = source_root
        self.source_path = source_path
        self.output_dir = output_dir

    def convert(self) -> dict[str, object]:
        with tempfile.TemporaryDirectory(prefix="legacy-doc-convert-") as temp_dir_name:
            temp_dir = Path(temp_dir_name)
            temp_docx = temp_dir / f"{self.source_path.stem}.docx"
            command = ["textutil", "-convert", "docx", str(self.source_path), "-output", str(temp_docx)]
            completed = subprocess.run(command, text=True, capture_output=True, check=False)
            if completed.returncode != 0 or not temp_docx.exists():
                message = clean_text(completed.stderr or completed.stdout or "textutil failed")
                raise RuntimeError(f"textutil doc conversion failed: {message}")

            converter = DocxMarkdownConverter(temp_dir, temp_docx, self.output_dir)
            metadata = converter.convert()

        doc_path = self.output_dir / "doc.md"
        markdown = clean_legacy_doc_markdown(doc_path.read_text(encoding="utf-8"))

        fallback_text = extract_legacy_doc_utf16le_text(self.source_path)
        if legacy_markdown_has_garbage(markdown) and len(fallback_text) > 500:
            title = filename_title(self.source_path)
            markdown = f"# {title}\n\n{fallback_text.rstrip()}\n"
            stats = default_stats()
            stats["paragraphs"] = len([part for part in re.split(r"\n\s*\n", fallback_text) if clean_text(part)])
            stats["headings"] = 1
            stats["line_count"] = len(fallback_text.splitlines())
            metadata = build_basic_metadata(
                source_root=self.source_root,
                source_path=self.source_path,
                output_dir=self.output_dir,
                markdown=markdown,
                title_resolution=build_title_resolution(self.source_path),
                stats=stats,
                feature_flags=default_feature_flags(),
                warnings=["textutil output looked garbled; extracted readable UTF-16LE text from legacy .doc"],
                headings=[{"level": 1, "number": None, "text": title, "full_text": title}],
                document_properties={"converted_from": "legacy-doc-utf16le-fallback"},
            )
        else:
            source_stat = self.source_path.stat()
            metadata["source_format"] = "doc"
            metadata["source_name"] = self.source_path.name
            metadata["source_relative_path"] = self.source_path.relative_to(self.source_root).as_posix()
            metadata["source_sha256"] = sha256_file(self.source_path)
            metadata["source_size_bytes"] = source_stat.st_size
            metadata["source_mtime_ns"] = source_stat.st_mtime_ns
            metadata["document_properties"] = dict(metadata.get("document_properties") or {})
            metadata["document_properties"]["converted_from"] = "legacy-doc-via-textutil"
            text_chars, word_count = markdown_text_metrics(markdown)
            metadata["stats"] = dict(metadata.get("stats") or {})
            metadata["stats"]["text_chars"] = text_chars
            metadata["stats"]["word_count_approx"] = word_count

        doc_path.write_text(markdown, encoding="utf-8")
        meta_path = self.output_dir / "meta.json"
        meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
        return metadata


def is_image_block(block: str) -> bool:
    return bool(re.fullmatch(r"!\[[^\]]*]\([^)]+\)", block.strip()))


def heading_context_for_block(blocks: list[str], index: int, limit: int = 3) -> list[str]:
    headings: list[str] = []
    for cursor in range(index - 1, -1, -1):
        block = blocks[cursor].strip()
        match = re.match(r"^(#{1,6})\s+(.+)$", block)
        if not match:
            continue
        heading_text = clean_text(match.group(2))
        if heading_text and heading_text not in headings:
            headings.append(heading_text)
        if len(headings) >= limit:
            break
    headings.reverse()
    return headings


def nearest_text_block(blocks: list[str], index: int, step: int) -> str:
    cursor = index + step
    while 0 <= cursor < len(blocks):
        candidate = blocks[cursor].strip()
        if candidate and not is_image_block(candidate):
            return trim_context(candidate)
        cursor += step
    return ""


def annotation_markdown_block(annotation: dict[str, object]) -> str:
    summary = clean_text(str(annotation.get("summary") or ""))
    if not summary:
        return ""
    lines = [f"> 图像注解：{summary}"]
    ui_path = clean_text(str(annotation.get("ui_path") or ""))
    if ui_path:
        lines.append(f"> 界面路径：{ui_path}")
    key_text = [clean_text(str(item)) for item in annotation.get("key_text") or [] if clean_text(str(item))]
    if key_text:
        lines.append(f"> 图中文字：{'；'.join(key_text)}")
    callouts = [clean_text(str(item)) for item in annotation.get("callouts") or [] if clean_text(str(item))]
    if callouts:
        lines.append(f"> 图中标注：{'；'.join(callouts)}")
    return "\n".join(lines)


def annotation_html_block(annotation: dict[str, object]) -> str:
    summary = clean_text(str(annotation.get("summary") or ""))
    if not summary:
        return ""
    parts = [
        f'<div class="image-annotation"><strong>图像注解：</strong>{html.escape(summary)}</div>'
    ]
    ui_path = clean_text(str(annotation.get("ui_path") or ""))
    if ui_path:
        parts.append(f'<div class="image-annotation-path"><strong>界面路径：</strong>{html.escape(ui_path)}</div>')
    key_text = [clean_text(str(item)) for item in annotation.get("key_text") or [] if clean_text(str(item))]
    if key_text:
        parts.append(
            f'<div class="image-annotation-text"><strong>图中文字：</strong>{html.escape("；".join(key_text))}</div>'
        )
    callouts = [clean_text(str(item)) for item in annotation.get("callouts") or [] if clean_text(str(item))]
    if callouts:
        parts.append(
            f'<div class="image-annotation-callouts"><strong>图中标注：</strong>{html.escape("；".join(callouts))}</div>'
        )
    return "".join(parts)


def strip_markup_to_text(block: str) -> str:
    text = re.sub(r"!\[[^\]]*]\([^)]+\)", " ", block)
    text = TABLE_IMAGE_ANNOTATION_PLACEHOLDER_PATTERN.sub(" ", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return trim_context(text)


def build_image_contexts(
    blocks: list[str],
    image_block_sequences: list[int],
    sequence_to_occurrence: dict[int, dict[str, object]],
) -> dict[int, dict[str, object]]:
    contexts: dict[int, dict[str, object]] = {}
    block_sequences = iter(image_block_sequences)
    next_block_sequence = next(block_sequences, None)

    for index, block in enumerate(blocks):
        stripped = block.strip()
        if is_image_block(stripped) and next_block_sequence is not None:
            contexts[next_block_sequence] = {
                "heading_context": heading_context_for_block(blocks, index),
                "previous_text": nearest_text_block(blocks, index, -1),
                "next_text": nearest_text_block(blocks, index, 1),
                "local_context_text": "",
                "container": "paragraph_block",
            }
            next_block_sequence = next(block_sequences, None)
            continue

        table_sequences = [int(match) for match in TABLE_IMAGE_ANNOTATION_PLACEHOLDER_PATTERN.findall(block)]
        if not table_sequences:
            continue
        table_text = strip_markup_to_text(block)
        for sequence in table_sequences:
            occurrence = sequence_to_occurrence.get(sequence) or {}
            contexts.setdefault(
                sequence,
                {
                    "heading_context": heading_context_for_block(blocks, index),
                    "previous_text": nearest_text_block(blocks, index, -1),
                    "next_text": nearest_text_block(blocks, index, 1),
                    "local_context_text": table_text,
                    "container": str(occurrence.get("container") or "table_cell"),
                },
            )
    return contexts


def replace_table_image_annotation_placeholders(
    markdown: str,
    sequence_to_occurrence: dict[int, dict[str, object]],
) -> str:
    def replace(match: re.Match[str]) -> str:
        sequence = int(match.group(1))
        occurrence = sequence_to_occurrence.get(sequence)
        if not occurrence:
            return ""
        annotation = occurrence.get("annotation")
        if not isinstance(annotation, dict) or annotation.get("is_decorative"):
            return ""
        if occurrence.get("container") != "table_cell":
            return ""
        return annotation_html_block(annotation)

    return TABLE_IMAGE_ANNOTATION_PLACEHOLDER_PATTERN.sub(replace, markdown)


def annotation_state_matches(meta: dict[str, object], config: ImageAnnotationConfig) -> bool:
    stored = meta.get("image_annotation")
    if not config.enabled:
        return not (isinstance(stored, dict) and stored.get("enabled"))
    if not isinstance(stored, dict):
        return False
    if int(stored.get("error_count") or 0) > 0:
        return False
    return (
        stored.get("enabled") is True
        and stored.get("model") == config.model
        and stored.get("prompt_version") == IMAGE_ANNOTATION_PROMPT_VERSION
        and stored.get("schema_version") == IMAGE_ANNOTATION_SCHEMA_VERSION
        and stored.get("limit_per_doc") == config.limit_per_doc
        and (
            stored.get("unsupported_suffixes") is None
            or stored.get("unsupported_suffixes") == sorted(config.unsupported_suffixes)
        )
    )


def annotate_document_images(
    *,
    doc_path: Path,
    meta_path: Path,
    metadata: dict[str, object],
    blocks: list[str],
    image_block_sequences: list[int],
    config: ImageAnnotationConfig,
    workspace_root: Path,
    annotation_cache: ImageAnnotationCache | None,
) -> dict[str, object]:
    if not config.enabled:
        return metadata

    images = metadata.get("images")
    if not isinstance(images, list):
        metadata["image_annotation"] = {
            "enabled": True,
            "model": config.model,
            "prompt_version": IMAGE_ANNOTATION_PROMPT_VERSION,
            "schema_version": IMAGE_ANNOTATION_SCHEMA_VERSION,
            "limit_per_doc": config.limit_per_doc,
            "unsupported_suffixes": sorted(config.unsupported_suffixes),
            "annotated_block_count": 0,
            "decorative_count": 0,
            "error_count": 0,
            "generated_at": iso_now(),
        }
        meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
        return metadata

    sequence_to_occurrence = {
        int(occurrence.get("sequence")): occurrence
        for occurrence in images
        if isinstance(occurrence, dict) and occurrence.get("sequence") is not None
    }
    contexts = build_image_contexts(blocks, image_block_sequences, sequence_to_occurrence)
    annotator = CodexImageAnnotator(config, workspace_root)
    annotated_blocks = 0
    decorative_count = 0
    error_count = 0
    cache_hit_count = 0
    inserted_blocks: list[str] = []
    standalone_image_block_count = 0
    doc_warnings = metadata.setdefault("warnings", [])
    if not isinstance(doc_warnings, list):
        doc_warnings = []
        metadata["warnings"] = doc_warnings

    limit = config.limit_per_doc if config.limit_per_doc and config.limit_per_doc > 0 else None

    def annotate_occurrence(occurrence: dict[str, object], image_path: Path, context: dict[str, object]) -> dict[str, object]:
        return annotator.annotate(
            image_path=image_path,
            image_sha256=str(occurrence.get("content_sha256") or sha256_file(image_path)),
            document_title=str(metadata.get("title") or ""),
            document_path=str(metadata.get("source_relative_path") or ""),
            heading_context=list(context.get("heading_context") or []),
            caption=clean_text(str(occurrence.get("caption") or "")),
            previous_text=str(context.get("previous_text") or ""),
            next_text=str(context.get("next_text") or ""),
            alt_text=clean_text(str(occurrence.get("alt_text") or "")),
            annotation_cache=annotation_cache,
        )

    # Prefetch annotations concurrently; results are still consumed (and cached) in document order below.
    prefetched: dict[int, object] = {}
    prefetch_pool: ThreadPoolExecutor | None = None
    if config.parallel > 1 and limit is None:
        jobs: list[tuple[int, dict[str, object], Path, dict[str, object]]] = []
        position = 0
        for block in blocks:
            if not is_image_block(block.strip()) or not image_block_sequences:
                continue
            position += 1
            if position > len(image_block_sequences):
                break
            seq = int(image_block_sequences[position - 1])
            occ = sequence_to_occurrence.get(seq)
            if occ is None:
                continue
            img = (doc_path.parent / str(occ.get("output_path") or "")).resolve()
            if img.suffix.lower() in config.unsupported_suffixes:
                continue
            jobs.append((seq, occ, img, contexts.get(seq, {})))
        queued = {seq for seq, *_ in jobs}
        for seq, occ in sorted(sequence_to_occurrence.items()):
            if occ.get("container") != "table_cell" or int(seq) in queued:
                continue
            img = (doc_path.parent / str(occ.get("output_path") or "")).resolve()
            if img.suffix.lower() in config.unsupported_suffixes:
                continue
            jobs.append((int(seq), occ, img, contexts.get(int(seq), {})))
        if len(jobs) > 1:
            prefetch_pool = ThreadPoolExecutor(max_workers=config.parallel)
            for seq, occ, img, ctx in jobs:
                prefetched[seq] = prefetch_pool.submit(annotate_occurrence, occ, img, ctx)

    for block in blocks:
        stripped = block.strip()
        inserted_blocks.append(block)
        if not is_image_block(stripped):
            continue
        if not image_block_sequences:
            continue
        standalone_image_block_count += 1
        sequence = image_block_sequences[standalone_image_block_count - 1]
        occurrence = sequence_to_occurrence.get(int(sequence))
        if occurrence is None:
            doc_warnings.append("missing image occurrence metadata for standalone image block")
            continue

        if limit is not None and annotated_blocks >= limit and occurrence.get("annotation_status") not in {"annotated", "cached"}:
            occurrence["annotation_status"] = "skipped_limit"
            continue

        image_rel_path = str(occurrence.get("output_path") or "")
        image_path = (doc_path.parent / image_rel_path).resolve()
        if image_path.suffix.lower() in config.unsupported_suffixes:
            occurrence["annotation_status"] = "skipped_unsupported_image_format"
            occurrence["annotation_skip_reason"] = f"unsupported image format for LLM annotation: {image_path.suffix.lower()}"
            continue
        context = contexts.get(int(sequence), {})
        try:
            future = prefetched.pop(int(sequence), None)
            annotation = future.result() if future is not None else annotate_occurrence(occurrence, image_path, context)
            occurrence["annotation"] = annotation
            occurrence["annotation_status"] = "cached" if annotation.get("cache_hit") else "annotated"
            occurrence["annotation_heading_context"] = list(context.get("heading_context") or [])
            if context.get("local_context_text"):
                occurrence["annotation_local_context_text"] = str(context["local_context_text"])
            annotated_blocks += 1
            if annotation.get("cache_hit"):
                cache_hit_count += 1
            elif annotation_cache is not None:
                annotation_cache.put(
                    image_sha256=str(occurrence.get("content_sha256") or sha256_file(image_path)),
                    model=config.model,
                    prompt_version=IMAGE_ANNOTATION_PROMPT_VERSION,
                    schema_version=IMAGE_ANNOTATION_SCHEMA_VERSION,
                    annotation={key: value for key, value in annotation.items() if key != "cache_hit"},
                )
            if annotation.get("is_decorative"):
                decorative_count += 1
            else:
                note_block = annotation_markdown_block(annotation)
                if note_block:
                    inserted_blocks.append(note_block)
        except Exception as exc:
            error_count += 1
            error_message = clean_text(str(exc))
            occurrence["annotation_status"] = "error"
            occurrence["annotation_error"] = error_message
            doc_warnings.append(
                f"image annotation failed for {image_rel_path}: {error_message}"
            )
            if config.fail_on_error or is_annotation_budget_error(error_message) or is_annotation_setup_error(error_message):
                if prefetch_pool is not None:
                    prefetch_pool.shutdown(wait=False, cancel_futures=True)
                raise RuntimeError(f"image annotation failed for {image_rel_path}: {error_message}") from exc

    updated_markdown = "\n\n".join(block.rstrip() for block in inserted_blocks if block and block.strip()).strip() + "\n"
    remaining = [
        occurrence
        for sequence, occurrence in sorted(sequence_to_occurrence.items())
        if occurrence.get("container") == "table_cell"
    ]
    for occurrence in remaining:
        if limit is not None and annotated_blocks >= limit and occurrence.get("annotation_status") not in {"annotated", "cached"}:
            occurrence["annotation_status"] = "skipped_limit"
            continue
        image_rel_path = str(occurrence.get("output_path") or "")
        image_path = (doc_path.parent / image_rel_path).resolve()
        if image_path.suffix.lower() in config.unsupported_suffixes:
            occurrence["annotation_status"] = "skipped_unsupported_image_format"
            occurrence["annotation_skip_reason"] = f"unsupported image format for LLM annotation: {image_path.suffix.lower()}"
            continue
        sequence = int(occurrence.get("sequence"))
        context = contexts.get(sequence, {})
        try:
            future = prefetched.pop(sequence, None)
            annotation = future.result() if future is not None else annotate_occurrence(occurrence, image_path, context)
            occurrence["annotation"] = annotation
            occurrence["annotation_status"] = "cached" if annotation.get("cache_hit") else "annotated"
            occurrence["annotation_heading_context"] = list(context.get("heading_context") or [])
            if context.get("local_context_text"):
                occurrence["annotation_local_context_text"] = str(context["local_context_text"])
            annotated_blocks += 1
            if annotation.get("cache_hit"):
                cache_hit_count += 1
            elif annotation_cache is not None:
                annotation_cache.put(
                    image_sha256=str(occurrence.get("content_sha256") or sha256_file(image_path)),
                    model=config.model,
                    prompt_version=IMAGE_ANNOTATION_PROMPT_VERSION,
                    schema_version=IMAGE_ANNOTATION_SCHEMA_VERSION,
                    annotation={key: value for key, value in annotation.items() if key != "cache_hit"},
                )
            if annotation.get("is_decorative"):
                decorative_count += 1
        except Exception as exc:
            error_count += 1
            error_message = clean_text(str(exc))
            occurrence["annotation_status"] = "error"
            occurrence["annotation_error"] = error_message
            doc_warnings.append(
                f"image annotation failed for {image_rel_path}: {error_message}"
            )
            if config.fail_on_error or is_annotation_budget_error(error_message) or is_annotation_setup_error(error_message):
                if prefetch_pool is not None:
                    prefetch_pool.shutdown(wait=False, cancel_futures=True)
                raise RuntimeError(f"image annotation failed for {image_rel_path}: {error_message}") from exc

    updated_markdown = replace_table_image_annotation_placeholders(updated_markdown, sequence_to_occurrence)
    doc_path.write_text(updated_markdown, encoding="utf-8")
    text_chars, word_count = markdown_text_metrics(updated_markdown)
    stats = metadata.setdefault("stats", {})
    if isinstance(stats, dict):
        stats["text_chars"] = text_chars
        stats["word_count_approx"] = word_count
        stats["image_annotations"] = annotated_blocks
        stats["image_annotation_cache_hits"] = cache_hit_count
    feature_flags = metadata.setdefault("feature_flags", {})
    if isinstance(feature_flags, dict):
        feature_flags["contains_image_annotations"] = annotated_blocks > 0
    if prefetch_pool is not None:
        prefetch_pool.shutdown(wait=True, cancel_futures=True)
    metadata["image_annotation"] = {
        "enabled": True,
        "model": config.model,
        "prompt_version": IMAGE_ANNOTATION_PROMPT_VERSION,
        "schema_version": IMAGE_ANNOTATION_SCHEMA_VERSION,
        "limit_per_doc": config.limit_per_doc,
        "unsupported_suffixes": sorted(config.unsupported_suffixes),
        "annotated_block_count": annotated_blocks,
        "cache_hit_count": cache_hit_count,
        "decorative_count": decorative_count,
        "error_count": error_count,
        "generated_at": iso_now(),
    }
    meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
    return metadata


def matches_globs(relative_path: str, patterns: Iterable[str]) -> bool:
    return any(fnmatch.fnmatch(relative_path, pattern) for pattern in patterns)


def discover_source_files(source_root: Path, scan_root: Path, include_globs: list[str], exclude_globs: list[str]) -> list[Path]:
    candidates = sorted(
        path
        for path in scan_root.rglob("*")
        if path.is_file() and path.suffix.lower() in SUPPORTED_SOURCE_EXTENSIONS
    )
    selected: list[Path] = []
    for path in candidates:
        relative = path.relative_to(source_root).as_posix()
        if not matches_globs(relative, include_globs):
            continue
        if exclude_globs and matches_globs(relative, exclude_globs):
            continue
        selected.append(path)
    return selected


def load_existing_meta(output_dir: Path) -> dict[str, object] | None:
    meta_path = output_dir / "meta.json"
    if not meta_path.exists():
        return None
    try:
        return json.loads(meta_path.read_text(encoding="utf-8"))
    except Exception:
        return None


def should_skip_conversion(
    source_path: Path,
    output_dir: Path,
    force: bool,
    image_annotation: ImageAnnotationConfig,
) -> bool:
    if force:
        return False
    meta = load_existing_meta(output_dir)
    doc_path = output_dir / "doc.md"
    if not meta or not doc_path.exists():
        return False
    try:
        stat = source_path.stat()
    except OSError:
        return False
    source_format = source_format_for_path(source_path)
    return (
        meta.get("converter_version") == CONVERTER_VERSION
        and meta.get("format_version") == FORMAT_VERSION
        and meta.get("source_format") in {None, source_format}
        and meta.get("source_size_bytes") == stat.st_size
        and meta.get("source_mtime_ns") == stat.st_mtime_ns
        and annotation_state_matches(meta, image_annotation)
    )


def validate_output_dir(output_dir: Path) -> list[str]:
    errors: list[str] = []
    doc_path = output_dir / "doc.md"
    meta_path = output_dir / "meta.json"
    if not doc_path.exists():
        errors.append("missing doc.md")
        return errors
    if not meta_path.exists():
        errors.append("missing meta.json")
        return errors

    markdown = doc_path.read_text(encoding="utf-8")
    if not markdown.strip():
        errors.append("doc.md is empty")
    if TABLE_IMAGE_ANNOTATION_PLACEHOLDER_PATTERN.search(markdown):
        errors.append("table image annotation placeholders remain in doc.md")
    internal_targets = set(re.findall(r"\]\(#([^)]+)\)", markdown))
    anchor_ids = set(re.findall(r'<a id="([^"]+)"></a>', markdown))
    missing_targets = sorted(internal_targets - anchor_ids)
    if missing_targets:
        errors.append(f"missing internal anchors: {', '.join(missing_targets[:5])}")

    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    if not meta.get("title"):
        errors.append("meta.json missing title")
    if not meta.get("source_relative_path"):
        errors.append("meta.json missing source_relative_path")
    if is_generic_title(str(meta.get("title") or "")):
        errors.append("title resolved to generic heading")

    for rel_path in markdown_image_paths(markdown):
        target = (output_dir / rel_path).resolve()
        if not target.exists():
            errors.append(f"missing markdown image target: {rel_path}")

    stats = meta.get("stats") or {}
    feature_flags = meta.get("feature_flags") or {}
    if feature_flags.get("contains_textboxes") and not stats.get("textboxes"):
        errors.append("textboxes detected but no textbox content extracted")
    if int(stats.get("images", 0)) >= 50 and int(stats.get("text_chars", 0)) < 500:
        errors.append("image-heavy document has unusually low text yield")
    return errors


def cleanup_markdown_output(output_dir: Path) -> None:
    doc_path = output_dir / "doc.md"
    if not doc_path.exists():
        return

    markdown = doc_path.read_text(encoding="utf-8")
    cleaned = TABLE_IMAGE_ANNOTATION_PLACEHOLDER_PATTERN.sub("", markdown)
    anchor_ids = set(re.findall(r'<a id="([^"]+)"></a>', cleaned))

    def unlink_missing_anchor(match: re.Match[str]) -> str:
        label = match.group(1)
        target = match.group(2)
        if target in anchor_ids:
            return match.group(0)
        return label

    cleaned = re.sub(r"\[([^\]\n]+)\]\(#([^)]+)\)", unlink_missing_anchor, cleaned)
    if cleaned != markdown:
        doc_path.write_text(cleaned, encoding="utf-8")


def build_output_dir(output_root: Path, source_root: Path, source_path: Path) -> Path:
    relative = source_path.relative_to(source_root)
    return output_root / relative.with_suffix("")


def build_converter(source_root: Path, source_path: Path, output_dir: Path):
    source_format = source_path.suffix.lower()
    if source_format == ".docx":
        return DocxMarkdownConverter(source_root, source_path, output_dir)
    if source_format == ".txt":
        return TxtMarkdownConverter(source_root, source_path, output_dir)
    if source_format in {".html", ".htm"}:
        return HtmlMarkdownConverter(source_root, source_path, output_dir)
    if source_format == ".xlsx":
        return XlsxMarkdownConverter(source_root, source_path, output_dir)
    if source_format == ".pdf":
        return PdfMarkdownConverter(source_root, source_path, output_dir)
    if source_format == ".pptx":
        return PptxMarkdownConverter(source_root, source_path, output_dir)
    if source_format == ".xls":
        return XlsMarkdownConverter(source_root, source_path, output_dir)
    if source_format == ".doc":
        return DocMarkdownConverter(source_root, source_path, output_dir)
    raise RuntimeError(f"unsupported source format: {source_format}")


def process_document(task: DocumentTask) -> dict[str, object]:
    output_dir = build_output_dir(task.output_root, task.source_root, task.source_path)
    relative = task.source_path.relative_to(task.source_root).as_posix()
    source_format = task.source_path.suffix.lower()
    if source_format == ".docx":
        container_kind, container_detail = detect_docx_container(task.source_path)
        if container_kind != "ooxml":
            if output_dir.exists():
                shutil.rmtree(output_dir)
            return {
                "source_relative_path": relative,
                "output_relative_path": output_dir.relative_to(task.output_root).as_posix(),
                "status": "unsupported",
                "title": filename_title(task.source_path),
                "warnings_count": 0,
                "images_count": 0,
                "validation_errors": [],
                "error": f"unsupported_container:{container_kind}:{container_detail}",
            }

    if should_skip_conversion(task.source_path, output_dir, task.force, task.image_annotation):
        meta = load_existing_meta(output_dir) or {}
        cleanup_markdown_output(output_dir)
        validation_errors = validate_output_dir(output_dir)
        return {
            "source_relative_path": relative,
            "output_relative_path": output_dir.relative_to(task.output_root).as_posix(),
            "status": "skipped",
            "title": meta.get("title") or task.source_path.stem,
            "warnings_count": len(meta.get("warnings") or []),
            "images_count": len(meta.get("images") or []),
            "validation_errors": validation_errors,
            "meta": meta,
        }

    converter = build_converter(task.source_root, task.source_path, output_dir)
    metadata = converter.convert()
    if task.image_annotation.enabled and source_format in IMAGE_ANNOTATION_SUPPORTED_SOURCE_EXTENSIONS:
        rendered_blocks = getattr(converter, "rendered_blocks", [])
        image_block_sequences = getattr(converter, "image_block_sequences", [])
        metadata = annotate_document_images(
            doc_path=output_dir / "doc.md",
            meta_path=output_dir / "meta.json",
            metadata=metadata,
            blocks=rendered_blocks,
            image_block_sequences=image_block_sequences,
            config=task.image_annotation,
            workspace_root=PROJECT_ROOT,
            annotation_cache=task.image_annotation_cache,
        )
    cleanup_markdown_output(output_dir)
    validation_errors = validate_output_dir(output_dir)
    return {
        "source_relative_path": relative,
        "output_relative_path": output_dir.relative_to(task.output_root).as_posix(),
        "status": "converted",
        "title": metadata.get("title") or task.source_path.stem,
        "warnings_count": len(metadata.get("warnings") or []),
        "images_count": len(metadata.get("images") or []),
        "validation_errors": validation_errors,
        "meta": metadata,
    }


def load_previous_manifest(manifest_path: Path) -> dict[str, object] | None:
    if not manifest_path.exists():
        return None
    try:
        return json.loads(manifest_path.read_text(encoding="utf-8"))
    except Exception:
        return None


def clean_deleted_outputs(
    output_root: Path,
    current_relative_paths: set[str],
    previous_manifest: dict[str, object] | None,
) -> list[str]:
    if not previous_manifest:
        return []
    deleted: list[str] = []
    for record in previous_manifest.get("documents", []):
        if not isinstance(record, dict):
            continue
        relative = record.get("source_relative_path")
        output_relative = record.get("output_relative_path")
        if not isinstance(relative, str) or relative in current_relative_paths or not isinstance(output_relative, str):
            continue
        output_dir = output_root / output_relative
        if output_dir.exists():
            ensure_within_root(output_root, output_dir)
            shutil.rmtree(output_dir)
            remove_empty_parents(output_dir.parent, output_root)
            deleted.append(relative)
    return deleted


def write_manifest(
    manifest_path: Path,
    source_root: Path,
    output_root: Path,
    summary: dict[str, object],
    documents: list[dict[str, object]],
) -> None:
    payload = {
        "format_version": FORMAT_VERSION,
        "converter_version": CONVERTER_VERSION,
        "generated_at": iso_now(),
        "source_root": str(source_root),
        "output_root": str(output_root),
        "summary": summary,
        "documents": documents,
    }
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def write_report(report_path: Path, summary: dict[str, object], documents: list[dict[str, object]]) -> None:
    payload = {
        "generated_at": iso_now(),
        "summary": summary,
        "failures": [doc for doc in documents if doc.get("status") == "failed"],
        "unsupported": [doc for doc in documents if doc.get("status") == "unsupported"],
        "validation_failures": [doc for doc in documents if doc.get("validation_errors")],
    }
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def append_progress(progress_path: Path, record: dict[str, object]) -> None:
    progress_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "recorded_at": iso_now(),
        "source_relative_path": record.get("source_relative_path"),
        "output_relative_path": record.get("output_relative_path"),
        "status": record.get("status"),
        "title": record.get("title"),
        "images_count": record.get("images_count"),
        "warnings_count": record.get("warnings_count"),
        "validation_errors": record.get("validation_errors") or [],
    }
    meta = record.get("meta")
    if isinstance(meta, dict):
        payload["image_annotation"] = meta.get("image_annotation")
    if record.get("error"):
        payload["error"] = record.get("error")
    with progress_path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(payload, ensure_ascii=False) + "\n")


def detect_subset_run(args: argparse.Namespace, source_root: Path, scan_root: Path) -> bool:
    if scan_root != source_root:
        return True
    if args.include_glob:
        return True
    if args.exclude_glob:
        return True
    return False


def default_run_log_paths(output_root: Path, run_id: str) -> tuple[Path, Path, Path]:
    run_logs = output_root / "run-logs"
    return (
        run_logs / f"manifest-{run_id}.json",
        run_logs / f"report-{run_id}.json",
        run_logs / f"progress-{run_id}.jsonl",
    )


def summarize_results(
    *,
    source_paths: list[Path],
    results: list[dict[str, object]],
    deleted_sources: list[str],
    workers: int,
    force: bool,
    clean_deleted: bool,
    image_annotation: ImageAnnotationConfig,
    output_root: Path,
    rebuilt_summary_only: bool = False,
) -> dict[str, object]:
    converted_count = sum(1 for item in results if item.get("status") == "converted")
    skipped_count = sum(1 for item in results if item.get("status") == "skipped")
    failed_count = sum(1 for item in results if item.get("status") == "failed")
    unsupported_count = sum(1 for item in results if item.get("status") == "unsupported")
    validation_failure_count = sum(1 for item in results if item.get("validation_errors"))

    return {
        "discovered_count": len(source_paths),
        "converted_count": converted_count,
        "skipped_count": skipped_count,
        "failed_count": failed_count,
        "unsupported_count": unsupported_count,
        "validation_failure_count": validation_failure_count,
        "deleted_output_count": len(deleted_sources),
        "workers": workers,
        "force": force,
        "clean_deleted": clean_deleted,
        "image_annotation_enabled": image_annotation.enabled,
        "image_annotation_model": image_annotation.model if image_annotation.enabled else None,
        "image_annotation_limit_per_doc": image_annotation.limit_per_doc if image_annotation.enabled else None,
        "image_annotation_fail_on_error": image_annotation.fail_on_error if image_annotation.enabled else None,
        "image_annotation_cache_path": str((output_root / ".image-annotation-cache.jsonl")) if image_annotation.enabled else None,
        "rebuilt_summary_only": rebuilt_summary_only,
    }


def rebuild_summary_results(
    *,
    source_root: Path,
    output_root: Path,
    source_paths: list[Path],
    image_annotation: ImageAnnotationConfig,
) -> list[dict[str, object]]:
    results: list[dict[str, object]] = []
    for source_path in source_paths:
        relative = source_path.relative_to(source_root).as_posix()
        output_dir = build_output_dir(output_root, source_root, source_path)
        if source_path.suffix.lower() == ".docx":
            container_kind, container_detail = detect_docx_container(source_path)
        else:
            container_kind, container_detail = "supported", source_path.suffix.lower()

        if source_path.suffix.lower() == ".docx" and container_kind != "ooxml":
            results.append(
                {
                    "source_relative_path": relative,
                    "output_relative_path": output_dir.relative_to(output_root).as_posix(),
                    "status": "unsupported",
                    "title": filename_title(source_path),
                    "warnings_count": 0,
                    "images_count": 0,
                    "validation_errors": [],
                    "error": f"unsupported_container:{container_kind}:{container_detail}",
                }
            )
            continue

        meta = load_existing_meta(output_dir)
        doc_path = output_dir / "doc.md"
        if not meta or not doc_path.exists():
            results.append(
                {
                    "source_relative_path": relative,
                    "output_relative_path": output_dir.relative_to(output_root).as_posix(),
                    "status": "failed",
                    "title": filename_title(source_path),
                    "warnings_count": len(meta.get("warnings") or []) if isinstance(meta, dict) else 0,
                    "images_count": len(meta.get("images") or []) if isinstance(meta, dict) else 0,
                    "validation_errors": validate_output_dir(output_dir) if output_dir.exists() else ["missing output directory"],
                    "error": "missing_converted_output",
                }
            )
            continue

        validation_errors = validate_output_dir(output_dir)
        results.append(
            {
                "source_relative_path": relative,
                "output_relative_path": output_dir.relative_to(output_root).as_posix(),
                "status": "converted",
                "title": meta.get("title") or source_path.stem,
                "warnings_count": len(meta.get("warnings") or []),
                "images_count": len(meta.get("images") or []),
                "validation_errors": validation_errors,
                "meta": meta,
            }
        )
    results.sort(key=lambda item: str(item.get("source_relative_path", "")))
    return results


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Recursively convert supported knowledge documents into doc.md + media + meta.json."
    )
    parser.add_argument("--source-root", required=True, type=Path, help="Root directory of source knowledge files.")
    parser.add_argument(
        "--scan-root",
        type=Path,
        help="Optional subdirectory to scan recursively. Defaults to --source-root.",
    )
    parser.add_argument("--output-root", required=True, type=Path, help="Directory where converted outputs are written.")
    parser.add_argument(
        "--manifest-json",
        type=Path,
        help="Optional path for a manifest JSON. Defaults to <output-root>/manifest.json for full runs, or run-logs/manifest-<timestamp>.json for subset runs.",
    )
    parser.add_argument(
        "--include-glob",
        action="append",
        default=[],
        help="Glob pattern relative to source root. May be repeated. Defaults to supported files recursively.",
    )
    parser.add_argument(
        "--exclude-glob",
        action="append",
        default=[],
        help="Glob pattern relative to source root to exclude. May be repeated.",
    )
    parser.add_argument("--workers", type=int, default=4, help="Number of worker threads. Default: 4.")
    parser.add_argument("--force", action="store_true", help="Rebuild all matched documents.")
    parser.add_argument(
        "--annotate-images",
        action="store_true",
        help="Call Codex vision to generate short inline image annotations in doc.md and meta.json.",
    )
    parser.add_argument(
        "--image-annotation-model",
        default=DEFAULT_IMAGE_ANNOTATION_MODEL,
        help=f"Model used for image annotation when --annotate-images is enabled. Default: {DEFAULT_IMAGE_ANNOTATION_MODEL}.",
    )
    parser.add_argument(
        "--image-annotation-reasoning-effort",
        default=DEFAULT_IMAGE_ANNOTATION_REASONING_EFFORT,
        help=f"Codex reasoning effort for image annotation. Default: {DEFAULT_IMAGE_ANNOTATION_REASONING_EFFORT}.",
    )
    parser.add_argument(
        "--image-annotation-command",
        default="codex",
        help="Codex CLI command used for image annotation. Default: codex.",
    )
    parser.add_argument(
        "--image-annotation-timeout",
        type=int,
        default=180,
        help="Timeout in seconds for each image annotation request. Default: 180.",
    )
    parser.add_argument(
        "--image-annotation-full-codex-startup",
        action="store_true",
        help="Do not pass the lean -c overrides to codex exec (debugging only; ~2.6 MB download per image).",
    )
    parser.add_argument(
        "--image-annotation-parallel",
        type=int,
        default=4,
        help="Concurrent image annotation requests per document (total is roughly workers x this). Default: 4.",
    )
    parser.add_argument(
        "--image-annotation-limit-per-doc",
        type=int,
        help="Optional cap on how many standalone images to annotate per document.",
    )
    parser.add_argument(
        "--image-annotation-fail-on-error",
        action="store_true",
        help="Fail the current document when any image annotation request fails. Budget/rate/token and model/login errors fail regardless.",
    )
    parser.add_argument(
        "--skip-image-annotation-preflight",
        action="store_true",
        help="Skip the one-image Codex check that runs before documents when --annotate-images is enabled.",
    )
    parser.add_argument(
        "--clean-deleted",
        action="store_true",
        help="Remove output directories whose source files no longer exist in the scanned set.",
    )
    parser.add_argument("--fail-fast", action="store_true", help="Stop after the first conversion failure.")
    parser.add_argument(
        "--report-json",
        type=Path,
        help="Optional path for a condensed run report JSON. Defaults to <output-root>/report.json when omitted.",
    )
    parser.add_argument(
        "--progress-jsonl",
        type=Path,
        help="Optional JSONL progress path. Defaults to <output-root>/progress.jsonl for full runs, or run-logs/progress-<timestamp>.jsonl for subset runs.",
    )
    parser.add_argument(
        "--rebuild-summary-only",
        action="store_true",
        help="Do not convert documents; rebuild manifest/report from current source files and existing outputs.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    source_root = args.source_root.resolve()
    scan_root = args.scan_root.resolve() if args.scan_root else source_root
    output_root = args.output_root.resolve()

    if not source_root.exists():
        raise SystemExit(f"source root does not exist: {source_root}")
    if not scan_root.exists():
        raise SystemExit(f"scan root does not exist: {scan_root}")
    if source_root not in {scan_root, *scan_root.parents}:
        raise SystemExit("--scan-root must be the same as or a child of --source-root")

    run_id = timestamp_now()
    subset_run = detect_subset_run(args, source_root, scan_root)
    default_manifest_path = output_root / "manifest.json"
    default_report_path = output_root / "report.json"
    default_progress_path = output_root / "progress.jsonl"
    if subset_run and not args.rebuild_summary_only:
        default_manifest_path, default_report_path, default_progress_path = default_run_log_paths(output_root, run_id)

    manifest_path = args.manifest_json.resolve() if args.manifest_json else default_manifest_path
    report_path = args.report_json.resolve() if args.report_json else default_report_path
    progress_path = args.progress_jsonl.resolve() if args.progress_jsonl else default_progress_path

    include_globs = args.include_glob or DEFAULT_INCLUDE_GLOBS
    exclude_globs = list(DEFAULT_EXCLUDE_GLOBS)
    exclude_globs.extend(args.exclude_glob or [])

    previous_manifest = load_previous_manifest(manifest_path)
    source_paths = discover_source_files(source_root, scan_root, include_globs, exclude_globs)
    current_relative_paths = {path.relative_to(source_root).as_posix() for path in source_paths}
    image_annotation = ImageAnnotationConfig(
        enabled=bool(args.annotate_images),
        model=args.image_annotation_model,
        reasoning_effort=args.image_annotation_reasoning_effort,
        command=args.image_annotation_command,
        timeout_seconds=args.image_annotation_timeout,
        limit_per_doc=args.image_annotation_limit_per_doc,
        parallel=max(1, int(args.image_annotation_parallel)),
        lean=not args.image_annotation_full_codex_startup,
        fail_on_error=bool(args.image_annotation_fail_on_error),
    )
    image_annotation_cache = ImageAnnotationCache(output_root / ".image-annotation-cache.jsonl") if image_annotation.enabled else None
    if image_annotation.enabled and not args.rebuild_summary_only and not args.skip_image_annotation_preflight:
        preflight_image_annotation(image_annotation)

    if args.rebuild_summary_only:
        results = rebuild_summary_results(
            source_root=source_root,
            output_root=output_root,
            source_paths=source_paths,
            image_annotation=image_annotation,
        )
        summary = summarize_results(
            source_paths=source_paths,
            results=results,
            deleted_sources=[],
            workers=0,
            force=False,
            clean_deleted=False,
            image_annotation=image_annotation,
            output_root=output_root,
            rebuilt_summary_only=True,
        )
        write_manifest(manifest_path, source_root, output_root, summary, results)
        write_report(report_path, summary, results)
        payload = {
            "ok": summary["failed_count"] == 0 and summary["validation_failure_count"] == 0,
            "summary": summary,
            "manifest_path": str(manifest_path),
            "report_path": str(report_path),
            "progress_path": None,
            "run_id": run_id,
            "subset_run": subset_run,
            "rebuild_summary_only": True,
        }
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return 1 if summary["failed_count"] or summary["validation_failure_count"] else 0

    progress_path.parent.mkdir(parents=True, exist_ok=True)
    progress_path.write_text("", encoding="utf-8")

    deleted_sources = clean_deleted_outputs(output_root, current_relative_paths, previous_manifest) if args.clean_deleted else []

    tasks = [
        DocumentTask(
            source_root=source_root,
            source_path=source_path,
            output_root=output_root,
            force=args.force,
            image_annotation=image_annotation,
            image_annotation_cache=image_annotation_cache,
        )
        for source_path in source_paths
    ]

    results: list[dict[str, object]] = []
    failures = 0

    if args.workers <= 1:
        iterator = tasks
        for task in iterator:
            try:
                result = process_document(task)
                results.append(result)
                append_progress(progress_path, result)
            except Exception as exc:  # pragma: no cover - CLI guard
                failures += 1
                result = {
                    "source_relative_path": task.source_path.relative_to(source_root).as_posix(),
                    "output_relative_path": build_output_dir(output_root, source_root, task.source_path).relative_to(output_root).as_posix(),
                    "status": "failed",
                    "error": f"{type(exc).__name__}: {exc}",
                    "validation_errors": [],
                }
                results.append(result)
                append_progress(progress_path, result)
                if args.fail_fast:
                    break
    else:
        with ThreadPoolExecutor(max_workers=args.workers) as executor:
            futures = {executor.submit(process_document, task): task for task in tasks}
            for future in as_completed(futures):
                task = futures[future]
                try:
                    result = future.result()
                    results.append(result)
                    append_progress(progress_path, result)
                except Exception as exc:  # pragma: no cover - CLI guard
                    failures += 1
                    result = {
                        "source_relative_path": task.source_path.relative_to(source_root).as_posix(),
                        "output_relative_path": build_output_dir(output_root, source_root, task.source_path).relative_to(output_root).as_posix(),
                        "status": "failed",
                        "error": f"{type(exc).__name__}: {exc}",
                        "validation_errors": [],
                    }
                    results.append(result)
                    append_progress(progress_path, result)
                    if args.fail_fast:
                        break

    results.sort(key=lambda item: str(item.get("source_relative_path", "")))
    summary = summarize_results(
        source_paths=source_paths,
        results=results,
        deleted_sources=deleted_sources,
        workers=args.workers,
        force=bool(args.force),
        clean_deleted=bool(args.clean_deleted),
        image_annotation=image_annotation,
        output_root=output_root,
    )

    write_manifest(manifest_path, source_root, output_root, summary, results)
    write_report(report_path, summary, results)

    payload = {
        "ok": summary["failed_count"] == 0 and summary["validation_failure_count"] == 0,
        "summary": summary,
        "manifest_path": str(manifest_path),
        "report_path": str(report_path),
        "progress_path": str(progress_path),
        "run_id": run_id,
        "subset_run": subset_run,
    }
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 1 if summary["failed_count"] or summary["validation_failure_count"] else 0


if __name__ == "__main__":
    sys.exit(main())
