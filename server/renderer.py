#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
MinerU Markdown -> Single-Column Bilingual Reflow HTML (with KaTeX & Formula Protection)
----------------------------------------------------------------------------------------
Takes a Markdown file produced by MinerU and turns it into a clean single-column
bilingual reading page:
  - Seamless white / sepia / dark reading themes
  - English serif paragraphs + translated text underneath with subtle dotted underline
  - Inline LaTeX ($...$) protected during translation via placeholders and rendered by KaTeX
  - Display equations ($$...$$) rendered inside soft light-gray rounded cards
  - 360-DPI auto-trimmed formula cropping from original PDF when MinerU emits formula images
  - Pluggable translation backends: Bing Edge Translate (free, direct in China)
    or OpenAI-compatible LLM API (DeepSeek/OpenAI/Ollama/etc.), with local JSON caching.
"""

import argparse
import base64
import hashlib
import html
import io
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import requests


def find_mineru_exe(explicit_path: str = "") -> Optional[Path]:
    """Locate the mineru CLI executable from explicit path, current venv, or PATH."""
    if explicit_path:
        p = Path(explicit_path).expanduser()
        if p.exists():
            return p

    env_path = os.environ.get("MINERU_EXE", "").strip()
    if env_path:
        p = Path(env_path).expanduser()
        if p.exists():
            return p

    # Check alongside current Python interpreter (same venv)
    py_dir = Path(sys.executable).resolve().parent
    for name in ("mineru.exe", "mineru"):
        candidate = py_dir / name
        if candidate.exists():
            return candidate

    found = shutil.which("mineru")
    if found:
        return Path(found)
    return None


# ---------------------------------------------------------------------------
# Formula Protection (never let the translator corrupt LaTeX!)
# ---------------------------------------------------------------------------

def protect_inline_math(text: str) -> Tuple[str, Dict[str, str]]:
    """Replace inline $...$ and \\(...\\) formulas with atomic placeholders."""
    store: Dict[str, str] = {}

    def _repl(match):
        key = f"XMATH{len(store)}X"
        store[key] = match.group(0)
        return key

    protected = re.sub(r"(?<!\$)\$(?!\$)([^$\n]+?)(?<!\$)\$(?!\$)", _repl, text)
    protected = re.sub(r"\\\((.+?)\\\)", _repl, protected)
    return protected, store


def restore_inline_math(text: str, store: Dict[str, str]) -> str:
    """Restore placeholders back into original LaTeX."""
    for key, val in store.items():
        pattern = re.compile(re.escape(key), re.IGNORECASE)
        text = pattern.sub(lambda _: f" {val} ", text)
    text = re.sub(r"\s+([，。；：、！？）])", r"\1", text)
    text = re.sub(r"([（])\s+", r"\1", text)
    text = re.sub(r"\s{2,}", " ", text).strip()
    return text


def preprocess_mineru_md(md_text: str) -> str:
    """Strip MinerU flash artifacts and normalize broken inline math before block parsing."""
    md_text = re.sub(r"<details>.*?</details>", "", md_text, flags=re.I | re.S)
    md_text = re.sub(
        r"<small><span[^>]*docvortex-page-footnote[^>]*>.*?</span></small>",
        "",
        md_text,
        flags=re.I | re.S,
    )
    # Strip stray <u>...</u> OCR underline artifacts inside words (e.g. pre-so<u>ftmax</u>)
    md_text = re.sub(r"</?u>", "", md_text, flags=re.I)
    # Remove inline DOI running footer leaks
    md_text = re.sub(
        r"\[?https?://doi\.org/[^\s\)\]]+\]?(?:\([^\)]+\))?",
        " ",
        md_text,
        flags=re.I,
    )
    # Fix stacked fraction extraction artifacts like "√dk . 1" or "√dk 1 ." -> "1/√d_k."
    md_text = re.sub(r"√([A-Za-z_]+)\s*\.\s*1\b", r"1/√\1.", md_text)
    md_text = re.sub(r"√([A-Za-z_]+)\s+1\s*\.", r"1/√\1.", md_text)
    md_text = re.sub(r"√([A-Za-z_]+)\s+1\b", r"1/√\1", md_text)
    # Normalize common subscripted sqrt variables (√dk -> √d<sub>k</sub>, √dmodel -> √d<sub>model</sub>)
    md_text = re.sub(r"√d(model|ff|k|v)\b", r"√d<sub>\1</sub>", md_text)
    # Normalize d_ff OCR split ("df f = 2048" -> "d<sub>ff</sub> = 2048")
    md_text = re.sub(r"\bdf\s+f\b", r"d<sub>ff</sub>", md_text)
    # Put inline ![alt](...) image references onto their own lines
    md_text = re.sub(r"(!\[[^\]]*\]\([^\)]+\))", r"\n\n\1\n\n", md_text)
    # Separate embedded numbered headings stuck mid-line
    md_text = re.sub(r"\s+(#{1,4}\s+\d+\.)", r"\n\n\1", md_text)
    # Strip stray OCR image content markers
    md_text = re.sub(r"(?m)^\s*[▶►]?\s*image content\s*$", "", md_text, flags=re.I)
    # Strip standalone page numbers on their own line (e.g. "4", "5") so cross-page paragraphs stitch cleanly
    md_text = re.sub(r"(?m)^\s*\d{1,3}\s*$", "", md_text)
    # Strip stray triple-backtick wrappers around prose/tables
    md_text = re.sub(r"```(?:txt|text|markdown)?\s*", "\n\n", md_text)
    md_text = re.sub(r"\s*```", "\n\n", md_text)
    return md_text


def render_inline_md(s: str) -> str:
    """Convert inline Markdown (**bold**, [text](url), \\*) cleanly after HTML escaping."""
    s = s.replace(r"\*", "*")
    s = re.sub(
        r"\[([^\]]+)\]\((https?://[^\s\)]+)\)",
        r'<a href="\2" target="_blank" rel="noopener">\1</a>',
        s,
    )
    s = re.sub(r"\*\*([^*]+?)\*\*", r"<strong>\1</strong>", s)
    return s


def style_inline_math_vars(s: str) -> str:
    """Beautify plain-text inline math variables extracted by MinerU flash tier."""
    if "$" in s:
        return s

    s = re.sub(
        r"([A-Za-z][′'])\s*([a-z](?:,[a-z])?)\b",
        r'<span class="mv"><i>\1</i><sub><i>\2</i></sub></span>',
        s,
    )
    s = re.sub(
        r"([A-Za-zαβγδεθλμστυφωΔΦΨΩ])(<sub>.*?</sub>)",
        r'<span class="mv"><i>\1</i>\2</span>',
        s,
    )
    s = re.sub(
        r"(?<!<i>)([τλσθαβγμΔΩ])(?![<a-zA-Z])",
        r'<span class="mv"><i>\1</i></span>',
        s,
    )
    s = re.sub(r"\b([jki])-th\b", r'<span class="mv"><i>\1</i></span>-th', s)
    s = re.sub(r"\b([mCMNW])\s*(=)", r'<span class="mv"><i>\1</i></span> \2', s)
    s = re.sub(
        r"\b([CMNW])\s+(is|are|denotes|annotated|个|是|为|表示)\b",
        r'<span class="mv"><i>\1</i></span> \2',
        s,
    )
    s = re.sub(r"(matrix|矩阵)\s*\(\s*W\s*\)", r'\1 (<span class="mv"><i>W</i></span>)', s)
    s = re.sub(r"第\s*([jki])\s*个", r'第 <span class="mv"><i>\1</i></span> 个', s)
    return s


def escape_html_keep_math(text: str) -> str:
    """Escape HTML tags while keeping safe inline formatting, links, bold, and math vars."""
    esc = html.escape(text, quote=False)
    for tag in ("sub", "sup", "i", "b", "em", "strong"):
        esc = esc.replace(f"&lt;{tag}&gt;", f"<{tag}>").replace(f"&lt;/{tag}&gt;", f"</{tag}>")
    esc = render_inline_md(esc)
    return style_inline_math_vars(esc)


# ---------------------------------------------------------------------------
# Pluggable Translator (Bing Edge Direct / OpenAI-compatible LLM) with cache
# ---------------------------------------------------------------------------

EDGE_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/113.0.0.0 Safari/537.36 Edg/113.0.1774.42"
)


def to_bing_lang(lang: str) -> str:
    l = (lang or "zh-CN").strip().lower()
    if l in {"zh-cn", "zh", "zh-hans", "zh-chs"}:
        return "zh-CHS"
    if l in {"zh-tw", "zh-hant", "zh-cht"}:
        return "zh-CHT"
    return lang or "zh-CHS"


class Translator:
    def __init__(
        self,
        cache_path: Path,
        provider: str = "bing",
        llm_api_base: str = "",
        llm_api_key: str = "",
        llm_model: str = "deepseek-chat",
        target_lang: str = "zh-CN",
    ):
        self.cache_path = cache_path
        self.provider = (provider or "bing").strip().lower()
        self.llm_api_base = (llm_api_base or "https://api.deepseek.com/v1").rstrip("/")
        self.llm_api_key = (llm_api_key or "").strip()
        self.llm_model = (llm_model or "deepseek-chat").strip()
        self.target_lang = (target_lang or "zh-CN").strip()
        self.cache: Dict[str, str] = {}
        if cache_path.exists():
            try:
                self.cache = json.loads(cache_path.read_text(encoding="utf-8"))
            except Exception:
                self.cache = {}

    def save_cache(self):
        self.cache_path.parent.mkdir(parents=True, exist_ok=True)
        self.cache_path.write_text(json.dumps(self.cache, ensure_ascii=False, indent=2), encoding="utf-8")

    def _cache_key(self, protected: str) -> str:
        is_llm = self.provider not in {"", "bing"}
        sig = f"{self.provider}|{self.llm_model if is_llm else ''}|{self.target_lang}|{protected}"
        return hashlib.md5(sig.encode("utf-8")).hexdigest()

    def translate_with_math(self, text: str) -> str:
        text = text.strip()
        if not text:
            return ""
        protected, store = protect_inline_math(text)
        key = self._cache_key(protected)
        if key in self.cache:
            zh_prot = self.cache[key]
        else:
            zh_prot = ""
            if self.provider not in {"", "bing"}:
                zh_prot = self._translate_openai(protected)
            if not zh_prot:
                zh_prot = self._translate_bing(protected)
            zh_prot = re.sub(r"</?g(?:\s+[^>]*)?>", "", zh_prot, flags=re.I)
            zh_prot = re.sub(r"\s*\n\s*", "", zh_prot).strip()
            if zh_prot:
                self.cache[key] = zh_prot
        return restore_inline_math(zh_prot, store) if zh_prot else ""

    def _translate_openai(self, text: str) -> str:
        if not self.llm_api_base:
            return ""
        try:
            headers = {"Content-Type": "application/json"}
            if self.llm_api_key:
                headers["Authorization"] = f"Bearer {self.llm_api_key}"
            lang_label = "Simplified Chinese" if self.target_lang.lower().startswith("zh") else self.target_lang
            payload = {
                "model": self.llm_model,
                "temperature": 0.1,
                "messages": [
                    {
                        "role": "system",
                        "content": (
                            f"You are an expert academic paper translator. Translate the user's text into "
                            f"accurate, fluent {lang_label}. Keep all placeholders like XMATH0X, citations, "
                            f"and inline HTML tags (<sub>, <sup>) completely intact. Output ONLY the translation."
                        ),
                    },
                    {"role": "user", "content": text},
                ],
            }
            r = requests.post(
                f"{self.llm_api_base}/chat/completions",
                headers=headers,
                json=payload,
                timeout=45,
            )
            r.raise_for_status()
            data = r.json()
            choices = data.get("choices") or []
            if choices:
                content = choices[0].get("message", {}).get("content", "")
                return content.strip()
        except Exception as e:
            print(f"  [LLM translate warn] {e}")
        return ""

    def _translate_bing_batch(self, texts: List[str]) -> Optional[List[str]]:
        try:
            r = requests.post(
                "https://edge.microsoft.com/translate/translatetext",
                params={"from": "", "to": to_bing_lang(self.target_lang), "isEnterpriseClient": "false"},
                headers={"Content-Type": "application/json", "User-Agent": EDGE_UA},
                json=texts,
                timeout=25,
            )
            r.raise_for_status()
            data = r.json()
            if isinstance(data, list) and len(data) == len(texts):
                return [str((item.get("translations") or [{}])[0].get("text") or "").strip() for item in data]
        except Exception as e:
            print(f"  [Bing batch warn] {e}")
        return None

    def _translate_bing(self, text: str) -> str:
        res = self._translate_bing_batch([text])
        return res[0] if res else ""

    def translate_blocks_fast(self, blocks: List[Dict], academic_heading_zh: Dict[str, str]):
        """Batch-translate with Bing (up to 12 segments/3800 chars per request) or 4-way concurrent LLM."""
        from concurrent.futures import ThreadPoolExecutor

        pending = []
        for b in blocks:
            clean_h = re.sub(r"^\d+(?:\.\d+)*\.?\s+", "", b["text"].strip()).strip().lower()
            if b["kind"] == "heading" and self.target_lang.lower().startswith("zh") and clean_h in academic_heading_zh:
                prefix = b["text"].strip()[: len(b["text"].strip()) - len(re.sub(r"^\d+(?:\.\d+)*\.?\s+", "", b["text"].strip()))]
                b["zh"] = f"{prefix}{academic_heading_zh[clean_h]}"
                continue
            trimmed = b["text"].strip()
            if not trimmed:
                b["zh"] = ""
                continue
            protected, store = protect_inline_math(trimmed)
            key = self._cache_key(protected)
            if key in self.cache:
                b["zh"] = restore_inline_math(self.cache[key], store)
                continue
            pending.append((b, protected, store, key))

        if not pending:
            return

        if self.provider in {"", "bing"}:
            batches = []
            cur, cur_chars = [], 0
            for job in pending:
                ln = len(job[1])
                if len(cur) >= 12 or (cur and cur_chars + ln > 3800):
                    batches.append(cur)
                    cur, cur_chars = [], 0
                cur.append(job)
                cur_chars += ln
            if cur:
                batches.append(cur)

            for bi, batch in enumerate(batches, 1):
                print(f"      [Bing batch {bi}/{len(batches)}] {len(batch)} segments...")
                res = self._translate_bing_batch([j[1] for j in batch])
                if res and len(res) == len(batch):
                    for (b, _, store, key), raw in zip(batch, res):
                        zh_prot = re.sub(r"</?g(?:\s+[^>]*)?>", "", raw, flags=re.I)
                        zh_prot = re.sub(r"\s*\n\s*", "", zh_prot).strip()
                        if zh_prot:
                            self.cache[key] = zh_prot
                            b["zh"] = restore_inline_math(zh_prot, store)
                        else:
                            b["zh"] = ""
                else:
                    for b, protected, store, key in batch:
                        b["zh"] = self.translate_with_math(b["text"])
        else:
            def _worker(job):
                b, protected, store, key = job
                zh_prot = self._translate_openai(protected) or self._translate_bing(protected)
                zh_prot = re.sub(r"</?g(?:\s+[^>]*)?>", "", zh_prot, flags=re.I)
                zh_prot = re.sub(r"\s*\n\s*", "", zh_prot).strip()
                if zh_prot:
                    self.cache[key] = zh_prot
                    b["zh"] = restore_inline_math(zh_prot, store)
                else:
                    b["zh"] = ""

            with ThreadPoolExecutor(max_workers=4) as ex:
                list(ex.map(_worker, pending))


# ---------------------------------------------------------------------------
# MinerU Markdown Parser
# ---------------------------------------------------------------------------

def parse_markdown_blocks(md_text: str) -> List[Dict]:
    """Parse MinerU Markdown into headings, display equations, images, tables, bullets, and paragraphs."""
    md_text = preprocess_mineru_md(md_text)
    lines = md_text.splitlines()
    blocks: List[Dict] = []
    i = 0
    n = len(lines)
    in_references = False

    while i < n:
        line = lines[i].rstrip()
        stripped = line.strip()

        if not stripped:
            i += 1
            continue

        # Display math block: $$ ... $$
        if stripped.startswith("$$"):
            eq_lines = [line]
            if stripped.endswith("$$") and len(stripped) > 4:
                blocks.append({"kind": "equation", "text": stripped})
                i += 1
                continue
            i += 1
            while i < n:
                eq_lines.append(lines[i])
                if lines[i].strip().endswith("$$"):
                    i += 1
                    break
                i += 1
            blocks.append({"kind": "equation", "text": "\n".join(eq_lines).strip()})
            continue

        # Headings: # ...
        m_h = re.match(r"^(#{1,4})\s+(.*)$", stripped)
        if m_h:
            level = len(m_h.group(1))
            htext = m_h.group(2).strip()
            # Equations misclassified by MinerU as headings (e.g. "## MultiHead(Q, K, V) = Concat(...)")
            if "=" in htext and re.search(r"[()\[\]∑∏∫∈≤≥]", htext) and not re.match(r"^\d+(?:\.\d+)*\.?\s", htext):
                blocks.append({"kind": "equation", "text": htext})
                i += 1
                continue
            # Emails / author names misclassified as headings -> render as compact metadata line
            is_author_or_email = bool("@" in htext or re.search(r"<sup>[∗*†‡]</sup>", htext))
            if is_author_or_email:
                blocks.append({"kind": "meta", "text": htext, "skip_tr": True})
                i += 1
                continue
            if re.match(r"^references$", re.sub(r"\*", "", htext).strip(), re.I):
                in_references = True
            blocks.append({"kind": "heading", "level": level, "text": htext, "skip_tr": in_references})
            i += 1
            continue

        # Image: ![alt](path)
        m_img = re.match(r"^!\[(.*?)\]\((.*?)\)$", stripped)
        if m_img:
            blocks.append({"kind": "image", "alt": m_img.group(1), "src": m_img.group(2).strip()})
            i += 1
            continue

        # HTML table (handle both single-line <table>...</table> and multi-line tables)
        if stripped.lower().startswith("<table"):
            t_lines = [line]
            i += 1
            if "</table>" not in stripped.lower():
                while i < n:
                    t_lines.append(lines[i])
                    if "</table>" in lines[i].lower():
                        i += 1
                        break
                    i += 1
            blocks.append({"kind": "html_raw", "text": "\n".join(t_lines)})
            continue

        # Bullet item
        m_b = re.match(r"^([-*•])\s+(.*)$", stripped)
        if m_b:
            b_lines = [m_b.group(2).strip()]
            i += 1
            while i < n and lines[i].strip() and not re.match(r"^([-*•#]|!\[|\$\$|<table)", lines[i].strip()):
                b_lines.append(lines[i].strip())
                i += 1
            blocks.append({"kind": "bullet", "text": " ".join(b_lines)})
            continue

        # Regular paragraph
        p_lines = [stripped]
        i += 1
        while i < n:
            nxt = lines[i].strip()
            if not nxt or re.match(r"^(#{1,4}\s|[-*•]\s|!\[|\$\$|<table)", nxt):
                break
            p_lines.append(nxt)
            i += 1
        text = " ".join(p_lines)
        clean_cmp = re.sub(r"\*", "", text).strip()
        if re.match(
            r"^(\d+\s+of\s+\d+|Page\s+\d+|\[?https?://doi\.org/|Provided proper attribution|"
            r"\d+(?:st|nd|rd|th)\s+Conference on\s+|Proceedings of\s+|arXiv:\d{4}\.\d+)",
            clean_cmp,
            re.I,
        ):
            continue
        if clean_cmp.lower() in {"image content", "article"}:
            continue

        # Flattened pipe table
        if text.count("|") >= 4 and "---" in text:
            blocks.append({"kind": "pipe_table", "text": text})
            continue

        skip_tr = in_references or bool(
            "@" in clean_cmp
            or re.match(
                r"^(Copyright:|Academic Editor:|Received:|Author Contributions:|Funding:|"
                r"Data Availability|Conflicts of Interest:|Disclaimer/|[∗*†‡]\s*(?:Equal contribution|Work performed|Corresponding author)|"
                r"<sup>[∗*†‡]</sup>Equal contribution)",
                clean_cmp,
                re.I,
            )
        )
        if re.match(r"^references$", clean_cmp, re.I):
            in_references = True
            blocks.append({"kind": "heading", "level": 2, "text": clean_cmp, "skip_tr": False})
            continue

        if re.match(r"^\*\*(Highlights|Abstract|References)\*\*$", text.strip(), re.I):
            htxt = clean_cmp
            if htxt.lower() == "references":
                in_references = True
            blocks.append({"kind": "heading", "level": 2, "text": htxt, "skip_tr": False})
        elif re.match(r"^(Figure|Fig\.|Table|Algorithm)\s+\d+[\.:]", clean_cmp, re.I):
            blocks.append({"kind": "caption", "text": text, "skip_tr": in_references})
        elif len(clean_cmp) < 120 and re.match(r"^\d+\.\s+[A-Z]", clean_cmp) and not clean_cmp.endswith(".") and not in_references:
            blocks.append({"kind": "heading", "level": 2, "text": clean_cmp, "skip_tr": False})
        elif len(clean_cmp) < 120 and re.match(r"^\d+\.\d+\.?\s+[A-Z]", clean_cmp) and not clean_cmp.endswith(".") and not in_references:
            blocks.append({"kind": "heading", "level": 2, "text": clean_cmp, "skip_tr": False})
        elif len(clean_cmp) < 120 and re.match(r"^\d+\.\d+\.\d+\.?\s+[A-Z]", clean_cmp) and not clean_cmp.endswith(".") and not in_references:
            blocks.append({"kind": "heading", "level": 3, "text": clean_cmp, "skip_tr": False})
        elif len(clean_cmp) < 100 and re.match(r"^\(\d+\)\s+[A-Z].*[:\.]$", clean_cmp) and not in_references:
            blocks.append({"kind": "heading", "level": 4, "text": clean_cmp, "skip_tr": False})
        elif clean_cmp in {"Abstract", "Highlights", "References", "Acknowledgments"}:
            if clean_cmp == "References":
                in_references = True
            blocks.append({"kind": "heading", "level": 2, "text": clean_cmp, "skip_tr": False})
        elif "@" in clean_cmp and not in_references:
            blocks.append({"kind": "meta", "text": text, "skip_tr": True})
        else:
            blocks.append({"kind": "paragraph", "text": text, "skip_tr": skip_tr})

    # Post-pass 1: Stitch paragraphs split across page breaks (prev lacks terminal punctuation, next starts lowercase)
    stitched: List[Dict] = []
    for blk in blocks:
        if (
            stitched
            and stitched[-1]["kind"] == "paragraph"
            and blk["kind"] == "paragraph"
            and not stitched[-1].get("skip_tr")
            and not blk.get("skip_tr")
        ):
            prev_t = stitched[-1]["text"].rstrip()
            curr_t = blk["text"].lstrip()
            if prev_t and curr_t and prev_t[-1] not in ".?!:;\"" and curr_t[0].islower():
                if prev_t.endswith("-") and not prev_t.endswith(" -"):
                    stitched[-1]["text"] = prev_t[:-1] + curr_t
                else:
                    stitched[-1]["text"] = prev_t + " " + curr_t
                continue
        # Post-pass 2: Merge broken short inline math-dimension fragments (e.g. "i ∈ Rdmodel×dk , W K")
        if (
            stitched
            and blk["kind"] == "paragraph"
            and len(blk["text"]) < 45
            and re.search(r"[∈×≤≥]", blk["text"])
            and stitched[-1]["kind"] in {"paragraph", "equation"}
        ):
            if stitched[-1]["kind"] == "paragraph":
                stitched[-1]["text"] = stitched[-1]["text"].rstrip() + " " + blk["text"].lstrip()
                continue
            else:
                # Skip stray OCR fragment directly following a cropped formula image
                continue
        stitched.append(blk)

    return stitched


def crop_crisp_formula_from_pdf(locator: str, pdf_path: Path, prev_text: str, next_text: str) -> str:
    """Re-render the exact formula band directly from the original PDF at 360 DPI using PyMuPDF."""
    m = re.search(r"/page:(\d+)/", locator)
    if not m or not pdf_path or not pdf_path.exists():
        return ""
    try:
        import pymupdf as fitz
        from PIL import Image, ImageChops

        doc = fitz.open(str(pdf_path))
        pno = int(m.group(1)) - 1
        if not (0 <= pno < len(doc)):
            doc.close()
            return ""
        page = doc[pno]
        pw, ph = page.rect.width, page.rect.height
        blocks = [b for b in page.get_text("blocks") if b[6] == 0]

        def find_anchor_y(snippet: str, want_bottom: bool):
            target_words = set(w.lower() for w in re.findall(r"[A-Za-z]{4,}", snippet or ""))
            if not target_words:
                return None
            best_score = 0
            best_y = None
            for b in blocks:
                bw = set(w.lower() for w in re.findall(r"[A-Za-z]{4,}", b[4]))
                if not bw:
                    continue
                overlap = len(target_words & bw)
                if overlap > best_score and overlap >= min(2, len(target_words)):
                    best_score = overlap
                    best_y = b[3] if want_bottom else b[1]
            return best_y

        y_top = find_anchor_y(prev_text, want_bottom=True)
        y_bot = find_anchor_y(next_text, want_bottom=False)
        if y_top is None or y_bot is None or y_bot <= y_top + 10:
            doc.close()
            return ""

        clip = fitz.Rect(pw * 0.08, max(0, y_top + 1), pw * 0.96, min(ph, y_bot - 1))
        pix = page.get_pixmap(clip=clip, dpi=360)
        im = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
        bg = Image.new("RGB", im.size, (255, 255, 255))
        diff = ImageChops.difference(im, bg)
        bbox = diff.getbbox()
        if bbox:
            pad = 12
            crop_box = (
                max(0, bbox[0] - pad),
                max(0, bbox[1] - pad),
                min(im.width, bbox[2] + pad),
                min(im.height, bbox[3] + pad),
            )
            im = im.crop(crop_box)
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        doc.close()
        return f"data:image/png;base64,{b64}"
    except Exception as e:
        print(f"  [PDF high-DPI crop warn] {e}")
        return ""


def crop_figure_from_pdf(locator: str, pdf_path: Path, prev_text: str, next_text: str) -> str:
    """
    Fallback figure cropper: when MinerU emits a doc:... figure reference that cannot be
    fetched via `mineru read`, render the exact figure band from the original PDF at 260 DPI
    (anchored above the Figure caption and below the preceding paragraph or top margin).
    """
    m = re.search(r"/page:(\d+)/", locator)
    if not m or not pdf_path or not pdf_path.exists():
        return ""
    try:
        import pymupdf as fitz
        from PIL import Image, ImageChops

        doc = fitz.open(str(pdf_path))
        pno = int(m.group(1)) - 1
        if not (0 <= pno < len(doc)):
            doc.close()
            return ""
        page = doc[pno]
        pw, ph = page.rect.width, page.rect.height
        blocks = [b for b in page.get_text("blocks") if b[6] == 0]

        def find_anchor_y(snippet: str, want_bottom: bool):
            target_words = set(w.lower() for w in re.findall(r"[A-Za-z0-9]{3,}", snippet or ""))
            if not target_words:
                return None
            best_score = 0
            best_y = None
            for b in blocks:
                bw = set(w.lower() for w in re.findall(r"[A-Za-z0-9]{3,}", b[4]))
                if not bw:
                    continue
                overlap = len(target_words & bw)
                if overlap > best_score and overlap >= min(2, len(target_words)):
                    best_score = overlap
                    best_y = b[3] if want_bottom else b[1]
            return best_y

        y_bot = find_anchor_y(next_text, want_bottom=False)
        if y_bot is None or y_bot < ph * 0.12:
            doc.close()
            return ""
        # Check if previous prose text is on this same page above the figure; ignore short diagram labels
        y_top = None
        if prev_text and len(prev_text.strip()) >= 45:
            cand = find_anchor_y(prev_text, want_bottom=True)
            if cand is not None and cand < y_bot - 60:
                y_top = cand
        if y_top is None:
            y_top = ph * 0.05

        clip = fitz.Rect(pw * 0.06, max(0, y_top + 2), pw * 0.94, min(ph, y_bot - 4))
        pix = page.get_pixmap(clip=clip, dpi=260)
        im = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
        bg = Image.new("RGB", im.size, (255, 255, 255))
        diff = ImageChops.difference(im, bg)
        bbox = diff.getbbox()
        if not bbox:
            doc.close()
            return ""
        pad = 14
        crop_box = (
            max(0, bbox[0] - pad),
            max(0, bbox[1] - pad),
            min(im.width, bbox[2] + pad),
            min(im.height, bbox[3] + pad),
        )
        im = im.crop(crop_box)
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        doc.close()
        return f"data:image/png;base64,{b64}"
    except Exception as e:
        print(f"  [PDF figure crop warn] {e}")
        return ""


def render_pipe_table(raw: str) -> str:
    """Convert flattened MinerU pipe table text into an HTML <table>."""
    rows_raw = [r.strip() for r in re.split(r"\|\s*\|", raw.strip().strip("|")) if r.strip()]
    html_rows = []
    header_done = False
    for r in rows_raw:
        cells = [c.strip() for c in r.split("|") if c.strip()]
        if not cells:
            continue
        if all(re.match(r"^:?-{2,}:?$", c) for c in cells):
            header_done = True
            continue
        tag = "th" if not header_done and not html_rows else "td"
        tds = "".join(f"<{tag}>{html.escape(c)}</{tag}>" for c in cells)
        html_rows.append(f"<tr>{tds}</tr>")
    if not html_rows:
        return f'<div class="table-wrap"><pre>{html.escape(raw)}</pre></div>'
    return f'<div class="table-wrap"><table>{"".join(html_rows)}</table></div>'


def resolve_image_src(
    src: str,
    base_dir: Path,
    mineru_exe: Optional[Path] = None,
    is_formula: bool = False,
    pdf_path: Optional[Path] = None,
    prev_text: str = "",
    next_text: str = "",
) -> str:
    if src.startswith(("http://", "https://", "data:")):
        return src
    if is_formula and src.startswith("doc:") and pdf_path:
        hi = crop_crisp_formula_from_pdf(src, pdf_path, prev_text, next_text)
        if hi:
            return hi
    if not is_formula and src.startswith("doc:") and pdf_path:
        fig = crop_figure_from_pdf(src, pdf_path, prev_text, next_text)
        if fig:
            return fig
    if src.startswith("doc:") and mineru_exe and mineru_exe.exists():
        try:
            with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
                tmp_png = Path(tf.name)
            r = subprocess.run(
                [str(mineru_exe), "read", src, "-f", "image", "-o", str(tmp_png)],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=30,
            )
            if r.returncode == 0 and tmp_png.exists() and tmp_png.stat().st_size > 100:
                b64 = base64.b64encode(tmp_png.read_bytes()).decode("ascii")
                tmp_png.unlink(missing_ok=True)
                return f"data:image/png;base64,{b64}"
            tmp_png.unlink(missing_ok=True)
        except Exception as e:
            print(f"  [MinerU image warn] {src}: {e}")
    img_path = (base_dir / src).resolve()
    if img_path.exists():
        mime, _ = mimetypes.guess_type(str(img_path))
        b64 = base64.b64encode(img_path.read_bytes()).decode("ascii")
        return f"data:{mime or 'image/png'};base64,{b64}"
    return src


# ---------------------------------------------------------------------------
# Single-Column Bilingual Reflow HTML Renderer
# ---------------------------------------------------------------------------

def render_bilingual_html(
    title: str,
    blocks: List[Dict],
    base_dir: Path,
    pdf_path: Optional[Path] = None,
    mineru_exe: Optional[Path] = None,
) -> str:
    parts: List[str] = []

    for idx, blk in enumerate(blocks):
        kind = blk["kind"]
        if kind == "equation":
            raw_eq = blk["text"].strip()
            parts.append(f'<div class="eq-card">{escape_html_keep_math(raw_eq)}</div>')
        elif kind == "image":
            is_formula = "formula" in blk["alt"].lower()
            prev_t = blocks[idx - 1].get("text", "") if idx > 0 else ""
            next_t = blocks[idx + 1].get("text", "") if idx + 1 < len(blocks) else ""
            src = resolve_image_src(
                blk["src"],
                base_dir,
                mineru_exe=mineru_exe,
                is_formula=is_formula,
                pdf_path=pdf_path,
                prev_text=prev_t,
                next_text=next_t,
            )
            if src.startswith("doc:"):
                # Skip unresolved internal doc: placeholder instead of showing broken image icon
                continue
            if is_formula:
                parts.append(f'<div class="eq-card"><img src="{src}" alt="Formula" /></div>')
            else:
                parts.append(f'<div class="figure-box"><img src="{src}" alt="{html.escape(blk["alt"])}" /></div>')
        elif kind == "html_raw":
            parts.append(f'<div class="table-wrap">{blk["text"]}</div>')
        elif kind == "pipe_table":
            parts.append(render_pipe_table(blk["text"]))
        elif kind == "heading":
            lvl = blk["level"]
            if lvl == 1:
                tag, cls, zh_cls = "h1", "paper-title", "title-zh"
            elif lvl == 2:
                tag, cls, zh_cls = "h2", "sec-heading sec-h2", "heading-zh"
            elif lvl == 3:
                tag, cls, zh_cls = "h3", "sec-heading sec-h3", "heading-zh"
            else:
                tag, cls, zh_cls = "h4", "sec-heading sec-h4", "heading-zh"
            en = escape_html_keep_math(blk["text"])
            zh = escape_html_keep_math(blk.get("zh", ""))
            zh_html = f'<div class="{zh_cls} zh-block">{zh}</div>' if zh else ""
            parts.append(f'<{tag} class="{cls}"><span class="en-block">{en}</span>{zh_html}</{tag}>')
        elif kind == "bullet":
            en = escape_html_keep_math(blk["text"])
            zh = escape_html_keep_math(blk.get("zh", ""))
            zh_html = f'<div class="para-zh zh-block">• {zh}</div>' if zh else ""
            parts.append(f'<div class="bullet-pair"><div class="para-en en-block">• {en}</div>{zh_html}</div>')
        elif kind == "meta":
            en = escape_html_keep_math(blk["text"])
            parts.append(f'<div class="meta-line">{en}</div>')
        elif kind == "caption":
            en = escape_html_keep_math(blk["text"])
            zh = escape_html_keep_math(blk.get("zh", ""))
            zh_html = f'<div class="caption-zh zh-block">{zh}</div>' if zh else ""
            parts.append(f'<div class="caption-pair"><div class="caption-en en-block">{en}</div>{zh_html}</div>')
        else:
            en = escape_html_keep_math(blk["text"])
            zh = escape_html_keep_math(blk.get("zh", ""))
            zh_html = f'<div class="para-zh zh-block">{zh}</div>' if zh else ""
            parts.append(f'<div class="para-pair"><div class="para-en en-block">{en}</div>{zh_html}</div>')

    body_html = "\n".join(parts)
    esc_title = html.escape(title)

    local_katex = (Path(__file__).resolve().parent.parent / "zotero-plugin" / "vendor" / "katex")
    if (local_katex / "katex.min.js").exists():
        katex_base = local_katex.as_uri()
        auto_render_url = f"{katex_base}/auto-render.min.js"
    else:
        katex_base = "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist"
        auto_render_url = f"{katex_base}/contrib/auto-render.min.js"

    return f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>{esc_title} — Bilingual Reflow</title>
<link rel="stylesheet" href="{katex_base}/katex.min.css" />
<style>
  :root {{
    --bg: #ffffff;
    --eq-bg: #f5f6f8;
    --text: #1c1e21;
    --zh-text: #2c3138;
    --zh-dot: #c8cdd4;
    --muted: #8a9099;
    --border: #ededf0;
    --font-size: 16px;
  }}
  [data-theme="sepia"] {{
    --bg: #faf6ee;
    --eq-bg: #f1eadc;
    --text: #2c2418;
    --zh-text: #453a2a;
    --zh-dot: #cfc3ac;
    --border: #e8decb;
  }}
  [data-theme="dark"] {{
    --bg: #14161a;
    --eq-bg: #1f2329;
    --text: #e6e8ec;
    --zh-text: #bcc4d0;
    --zh-dot: #4b5563;
    --border: #262a32;
  }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    font-size: var(--font-size);
    line-height: 1.72;
    -webkit-font-smoothing: antialiased;
  }}
  .toolbar {{
    position: sticky;
    top: 0;
    z-index: 100;
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    justify-content: space-between;
    padding: 9px 22px;
    background: color-mix(in srgb, var(--bg) 94%, transparent);
    backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--border);
  }}
  .toolbar .title-mini {{
    font-size: 13.5px;
    font-weight: 600;
    color: var(--text);
    max-width: 48vw;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }}
  .toolbar .group {{ display: flex; gap: 5px; align-items: center; }}
  .toolbar button {{
    padding: 4px 10px;
    border: 1px solid var(--border);
    background: transparent;
    color: var(--text);
    border-radius: 7px;
    cursor: pointer;
    font-size: 12.5px;
  }}
  .toolbar button.active {{
    background: var(--text);
    color: var(--bg);
    border-color: var(--text);
  }}
  .container {{
    max-width: 720px;
    margin: 0 auto;
    padding: 34px 26px 90px;
  }}
  .paper-title {{
    margin: 0 0 22px;
    font-family: Georgia, "Times New Roman", serif;
    font-size: 1.62em;
    font-weight: 700;
    line-height: 1.34;
    padding-bottom: 18px;
    border-bottom: 1px solid var(--border);
  }}
  .title-zh {{
    margin-top: 10px;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    font-size: 0.72em;
    font-weight: 500;
    line-height: 1.5;
    color: var(--zh-text);
  }}
  .sec-heading {{
    margin: 30px 0 12px;
    font-family: Georgia, "Times New Roman", serif;
    line-height: 1.38;
    color: var(--text);
  }}
  .sec-h2 {{ font-size: 1.28em; font-weight: 700; margin-top: 32px; }}
  .sec-h3 {{ font-size: 1.09em; font-weight: 600; font-style: italic; margin-top: 24px; }}
  .sec-h4 {{ font-size: 1.0em; font-weight: 600; margin-top: 20px; }}
  .heading-zh {{
    margin-top: 3px;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    font-size: 0.84em;
    font-weight: 500;
    font-style: normal;
    color: var(--zh-text);
  }}
  .para-pair, .bullet-pair {{ margin: 0 0 26px; }}
  .meta-line {{
    margin: 0 0 6px;
    font-family: Georgia, "Times New Roman", serif;
    font-size: 0.86em;
    line-height: 1.48;
    color: var(--muted);
  }}
  .bullet-pair {{ padding-left: 16px; margin-bottom: 18px; }}
  .para-en {{
    font-family: Georgia, "Times New Roman", "Noto Serif", serif;
    font-size: 1.0em;
    line-height: 1.62;
    color: var(--text);
    margin-bottom: 12px;
  }}
  .para-zh {{
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    font-size: 0.94em;
    line-height: 2.08;
    color: var(--zh-text);
    text-decoration: underline dotted var(--zh-dot);
    text-underline-offset: 6px;
    text-decoration-thickness: 1px;
  }}
  .para-zh .katex {{ text-decoration: none; color: var(--text); }}
  .mv {{
    font-family: "Cambria Math", "STIX Two Math", "Times New Roman", Georgia, serif;
    font-size: 1.03em;
    color: var(--text);
    text-decoration: none;
    padding: 0 1px;
  }}
  .mv sub {{ font-size: 0.72em; line-height: 0; }}
  .eq-card {{
    margin: 20px 0 24px;
    padding: 20px 28px;
    background: var(--eq-bg);
    border-radius: 10px;
    overflow-x: auto;
    display: block;
    text-align: center;
    font-size: 1.02em;
  }}
  .eq-card img {{
    width: auto;
    max-width: 100%;
    height: auto;
    max-height: 150px;
    display: block;
    margin: 0 auto;
    mix-blend-mode: multiply;
    image-rendering: -webkit-optimize-contrast;
  }}
  [data-theme="dark"] .eq-card img {{ filter: invert(0.92); mix-blend-mode: normal; }}
  .eq-card .katex-display {{ width: 100%; margin: 0.35em 0; }}
  .caption-pair {{
    margin: 10px 0 24px;
    font-size: 0.88em;
    color: var(--muted);
    line-height: 1.6;
  }}
  .caption-zh {{
    margin-top: 4px;
    color: var(--zh-text);
    text-decoration: underline dotted var(--zh-dot);
    text-underline-offset: 5px;
  }}
  .figure-box {{ margin: 20px 0 10px; text-align: center; }}
  .figure-box img {{ max-width: 100%; max-height: 440px; width: auto; height: auto; object-fit: contain; border-radius: 6px; }}
  .table-wrap {{ margin: 18px 0 22px; overflow-x: auto; }}
  .table-wrap table {{ width: 100%; border-collapse: collapse; font-size: 0.88em; }}
  .table-wrap th, .table-wrap td {{ border: 1px solid var(--border); padding: 7px 10px; text-align: left; }}
  body.mode-en .zh-block {{ display: none; }}
  body.mode-zh .en-block {{ display: none; }}
  @media (max-width: 640px) {{ .container {{ padding: 20px 18px 60px; }} }}
  @media print {{
    body {{ background: #fff; font-size: 10.5pt; }}
    .toolbar {{ display: none !important; }}
    .container {{ margin: 0; padding: 0; max-width: 100%; }}
    .figure-box img {{ max-height: 120mm; width: auto; max-width: 100%; }}
    .para-pair, .bullet-pair, .figure-box, .eq-card {{ break-inside: avoid; }}
    .eq-card {{ -webkit-print-color-adjust: exact; print-color-adjust: exact; }}
  }}
</style>
</head>
<body class="mode-both">
<div class="toolbar">
  <div class="title-mini">{esc_title}</div>
  <div class="group">
    <button id="btn-both" class="active" onclick="setMode('both')">双语</button>
    <button id="btn-en" onclick="setMode('en')">英文</button>
    <button id="btn-zh" onclick="setMode('zh')">中文</button>
    <button onclick="changeSize(-1)">A-</button>
    <button onclick="changeSize(1)">A+</button>
    <button onclick="setTheme('')">白</button>
    <button onclick="setTheme('sepia')">护眼</button>
    <button onclick="setTheme('dark')">暗色</button>
    <button onclick="window.print()">导出 PDF</button>
  </div>
</div>
<div class="container">
{body_html}
</div>
<script src="{katex_base}/katex.min.js"></script>
<script src="{auto_render_url}"></script>
<script>
  if (typeof renderMathInElement === 'function') {{
    renderMathInElement(document.body, {{
      delimiters: [
        {{left: '$$', right: '$$', display: true}},
        {{left: '$', right: '$', display: false}},
        {{left: '\\\\(', right: '\\\\)', display: false}},
        {{left: '\\\\[', right: '\\\\]', display: true}}
      ],
      throwOnError: false
    }});
  }}
  let curSize = 16;
  function setMode(m) {{
    document.body.className = 'mode-' + m;
    ['both','en','zh'].forEach(k => document.getElementById('btn-' + k).classList.toggle('active', k === m));
  }}
  function changeSize(delta) {{
    curSize = Math.min(24, Math.max(12, curSize + delta));
    document.documentElement.style.setProperty('--font-size', curSize + 'px');
  }}
  function setTheme(t) {{
    if (t) document.documentElement.setAttribute('data-theme', t);
    else document.documentElement.removeAttribute('data-theme');
  }}
</script>
</body>
</html>
"""


def main():
    parser = argparse.ArgumentParser(description="Convert MinerU Markdown into single-column bilingual reflow HTML")
    parser.add_argument("md", help="Input Markdown file path (from MinerU)")
    parser.add_argument("--pdf", default=None, help="Optional original PDF path for 360-DPI formula cropping")
    parser.add_argument("--output", "-o", default=None, help="Output HTML path")
    parser.add_argument("--mineru", default="", help="Optional MinerU executable path")
    parser.add_argument("--translator", default="bing", choices=["bing", "openai"], help="Translation backend")
    parser.add_argument("--llm-api-base", default="", help="OpenAI-compatible API base URL")
    parser.add_argument("--llm-api-key", default="", help="OpenAI-compatible API key")
    parser.add_argument("--llm-model", default="deepseek-chat", help="OpenAI-compatible model name")
    parser.add_argument("--target-lang", default="zh-CN", help="Target language code")
    args = parser.parse_args()

    md_path = Path(args.md)
    if not md_path.exists():
        print(f"Error: Markdown not found: {md_path}")
        sys.exit(1)

    out_path = Path(args.output) if args.output else md_path.with_name(f"{md_path.stem}_bilingual.html")
    cache_path = Path(__file__).parent / "translation_cache.json"
    mineru_exe = find_mineru_exe(args.mineru)

    md_text = md_path.read_text(encoding="utf-8")
    blocks = parse_markdown_blocks(md_text)
    title = md_path.stem
    for b in blocks:
        if b["kind"] == "heading" and b["level"] == 1:
            title = b["text"]
            break

    translatable = [
        b for b in blocks
        if b["kind"] in {"heading", "paragraph", "bullet", "caption"} and not b.get("skip_tr")
    ]
    print(f"[1/2] Parsed {len(blocks)} blocks ({len(translatable)} translatable) from {md_path.name}")

    ACADEMIC_HEADING_ZH = {
        "abstract": "摘要",
        "introduction": "引言",
        "related work": "相关工作",
        "background": "研究背景",
        "method": "方法",
        "methods": "方法",
        "methodology": "方法论",
        "experiments": "实验",
        "results": "实验结果",
        "discussion": "讨论",
        "conclusion": "结论",
        "conclusions": "结论",
        "acknowledgments": "致谢",
        "acknowledgements": "致谢",
        "references": "参考文献",
        "highlights": "研究亮点",
    }

    translator = Translator(
        cache_path=cache_path,
        provider=args.translator,
        llm_api_base=args.llm_api_base,
        llm_api_key=args.llm_api_key,
        llm_model=args.llm_model,
        target_lang=args.target_lang,
    )
    translator.translate_blocks_fast(translatable, ACADEMIC_HEADING_ZH)
    translator.save_cache()

    print(f"[2/2] Rendering Bilingual Reflow HTML -> {out_path}")
    pdf_path = Path(args.pdf) if args.pdf else None
    html_out = render_bilingual_html(title, blocks, md_path.parent, pdf_path=pdf_path, mineru_exe=mineru_exe)
    out_path.write_text(html_out, encoding="utf-8")

    title_zh = ""
    for b in blocks:
        if b["kind"] == "heading" and b["level"] == 1 and b.get("zh"):
            title_zh = b["zh"]
            break
    meta_path = out_path.with_suffix(".meta.json")
    meta_path.write_text(
        json.dumps({"title_en": title, "title_zh": title_zh}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    print(f"DONE! Saved: {out_path} ({out_path.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
