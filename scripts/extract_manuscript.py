#!/usr/bin/env python3
"""Extract readable text (and tables) from *.md, *.docx, *.pdf (and *.tex) manuscripts.

- `.md` / `.tex`: Native UTF-8 text read.
- `.docx`: Zero-dependency pure-Python XML extraction from `word/document.xml` (paragraphs + Markdown tables).
- `.pdf`: Uses `pypdf` or `pdfplumber` when installed, with graceful binary string fallback.
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

W_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def extract_docx_text(path: Path) -> str:
    """Extract paragraphs and tables from a .docx file using pure Python standard library."""
    blocks: list[str] = []
    with zipfile.ZipFile(path, "r") as zf:
        if "word/document.xml" not in zf.namelist():
            raise ValueError(f"Invalid .docx archive (missing word/document.xml): {path}")
        xml_bytes = zf.read("word/document.xml")

    root = ET.fromstring(xml_bytes)
    body = root.find(f"{W_NS}body")
    if body is None:
        return ""

    for child in body:
        if child.tag == f"{W_NS}p":
            style_el = child.find(f".//{W_NS}pStyle")
            style_val = style_el.attrib.get(f"{W_NS}val", "") if style_el is not None else ""
            texts = [t.text for t in child.iter(f"{W_NS}t") if t.text]
            line = "".join(texts).strip()
            if not line:
                continue
            low = style_val.lower()
            if "heading1" in low or low == "title":
                blocks.append(f"# {line}")
            elif "heading2" in low:
                blocks.append(f"## {line}")
            elif "heading3" in low:
                blocks.append(f"### {line}")
            else:
                blocks.append(line)

        elif child.tag == f"{W_NS}tbl":
            rows_md: list[list[str]] = []
            for tr in child.findall(f"{W_NS}tr"):
                cells: list[str] = []
                for tc in tr.findall(f"{W_NS}tc"):
                    cell_paras = []
                    for p in tc.findall(f".//{W_NS}p"):
                        p_txt = "".join(t.text for t in p.iter(f"{W_NS}t") if t.text).strip()
                        if p_txt:
                            cell_paras.append(p_txt)
                    cells.append(" ".join(cell_paras).replace("|", "\\|"))
                if cells:
                    rows_md.append(cells)
            if rows_md:
                col_count = max(len(r) for r in rows_md)
                norm_rows = [r + [""] * (col_count - len(r)) for r in rows_md]
                header = "| " + " | ".join(norm_rows[0]) + " |"
                sep = "| " + " | ".join(["---"] * col_count) + " |"
                body_rows = ["| " + " | ".join(r) + " |" for r in norm_rows[1:]]
                blocks.append("\n".join([header, sep, *body_rows]))

    return "\n\n".join(blocks)


def extract_pdf_text(path: Path) -> str:
    """Extract text from a .pdf manuscript using pypdf or pdfplumber."""
    try:
        import pypdf  # type: ignore

        reader = pypdf.PdfReader(str(path))
        pages = []
        for idx, page in enumerate(reader.pages, start=1):
            txt = (page.extract_text() or "").strip()
            if txt:
                pages.append(f"## [Page {idx}]\n\n{txt}")
        return "\n\n".join(pages)
    except ModuleNotFoundError:
        pass

    try:
        import pdfplumber  # type: ignore

        pages = []
        with pdfplumber.open(str(path)) as pdf:
            for idx, page in enumerate(pdf.pages, start=1):
                txt = (page.extract_text() or "").strip()
                if txt:
                    pages.append(f"## [Page {idx}]\n\n{txt}")
        return "\n\n".join(pages)
    except ModuleNotFoundError:
        return (
            f"[PDF Manuscript: {path.name}, size={path.stat().st_size} bytes. "
            f"Install pypdf in runtime to extract full PDF text.]"
        )


def extract_manuscript_text(path: Path, max_chars: int | None = None) -> str:
    """Read manuscript content regardless of whether it is .md, .docx, .pdf, or .tex."""
    if not path.is_file():
        raise FileNotFoundError(f"Manuscript file not found: {path}")

    ext = path.suffix.lower()
    if ext in {".md", ".tex", ".txt"}:
        text = path.read_text(encoding="utf-8-sig", errors="replace").replace("\r\n", "\n").replace("\r", "\n")
    elif ext == ".docx":
        text = extract_docx_text(path)
    elif ext == ".pdf":
        text = extract_pdf_text(path)
    else:
        raise ValueError(f"Unsupported manuscript format '{ext}'. Recommended: .md, .pdf, .docx")

    if max_chars is not None and len(text) > max_chars:
        # Preserve both opening sections (75%) and closing conclusions/limitations/references (25%)
        # so long PDFs do not lose their conclusions or bibliography during peer review.
        head_len = int(max_chars * 0.75)
        tail_len = max_chars - head_len
        omitted = len(text) - max_chars
        return (
            text[:head_len]
            + f"\n\n... [Middle {omitted} chars omitted to fit review token budget; opening & closing sections preserved] ...\n\n"
            + text[-tail_len:]
        )
    return text
