/*
 * Zotero Bilingual Reflow - Block-IR Markdown Parser & Single-Column HTML Renderer
 * --------------------------------------------------------------------------------
 * Clean 4-stage pipeline:
 *   1. preprocessMarkdown()   Sanitize MinerU / PDF.js OCR artifacts & broken inline fractions
 *   2. tokenizeBlocks()       Convert Markdown lines into typed Block IR nodes
 *   3. normalizeBlockIR()     Cross-page paragraph stitching & math-fragment cleanup
 *   4. renderHtml()           Render Block IR to responsive single-column bilingual HTML
 */

var ZBRRenderer = (function () {
  // -------------------------------------------------------------------------
  // Shared Regex Rules
  // -------------------------------------------------------------------------

  const NOISE_PARA_RE =
    /^(\d+\s+of\s+\d+|Page\s+\d+|\[?https?:\/\/doi\.org\/|Provided proper attribution|\d+(?:st|nd|rd|th)\s+Conference on\s+|Proceedings of\s+|arXiv:\d{4}\.\d+)/i;

  const SKIP_TRANSLATION_RE =
    /^(Copyright:|Academic Editor:|Received:|Author Contributions:|Funding:|Data Availability|Conflicts of Interest:|Disclaimer\/|[∗*†‡]\s*(?:Equal contribution|Work performed|Corresponding author)|<sup>[∗*†‡]<\/sup>Equal contribution)/i;

  const CAPTION_RE = /^(?:Figure|Fig\.|Table|Algorithm)\s+\d+[.:]/i;
  const KNOWN_HEADING_RE = /^(Abstract|Highlights|References|Acknowledgments|Acknowledgements)$/i;

  // -------------------------------------------------------------------------
  // HTML & Inline Math Helpers
  // -------------------------------------------------------------------------

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function renderInlineMd(s) {
    s = s.replace(/\\\*/g, "*");
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>");
    return s;
  }

  function styleInlineMathVars(s) {
    if (s.includes("$")) return s;
    s = s.replace(/([A-Za-z][′'])\s*([a-z](?:,[a-z])?)\b/g, '<span class="mv"><i>$1</i><sub><i>$2</i></sub></span>');
    s = s.replace(/([A-Za-zαβγδεθλμστυφωΔΦΨΩ])(<sub>.*?<\/sub>)/g, '<span class="mv"><i>$1</i>$2</span>');
    s = s.replace(/(?<!<i>)([τλσθαβγμΔΩ])(?![<a-zA-Z])/g, '<span class="mv"><i>$1</i></span>');
    s = s.replace(/\b([jki])-th\b/g, '<span class="mv"><i>$1</i></span>-th');
    s = s.replace(/\b([mCMNW])\s*(=)/g, '<span class="mv"><i>$1</i></span> $2');
    s = s.replace(/\b([CMNW])\s+(is|are|denotes|annotated|个|是|为|表示)\b/g, '<span class="mv"><i>$1</i></span> $2');
    s = s.replace(/(matrix|矩阵)\s*\(\s*W\s*\)/g, '$1 (<span class="mv"><i>W</i></span>)');
    s = s.replace(/第\s*([jki])\s*个/g, '第 <span class="mv"><i>$1</i></span> 个');
    return s;
  }

  function escapeHtmlKeepMath(text) {
    let esc = escapeHtml(text);
    for (const tag of ["sub", "sup", "i", "b", "em", "strong"]) {
      esc = esc.replace(new RegExp(`&lt;${tag}&gt;`, "gi"), `<${tag}>`);
      esc = esc.replace(new RegExp(`&lt;/${tag}&gt;`, "gi"), `</${tag}>`);
    }
    esc = renderInlineMd(esc);
    return styleInlineMathVars(esc);
  }

  // -------------------------------------------------------------------------
  // Stage 1: Preprocess Markdown
  // -------------------------------------------------------------------------

  function preprocessMarkdown(mdText) {
    let s = String(mdText || "");
    s = s.replace(/<details>[\s\S]*?<\/details>/gi, "");
    s = s.replace(/<small><span[^>]*docvortex-page-footnote[^>]*>[\s\S]*?<\/span><\/small>/gi, "");
    s = s.replace(/<\/?u>/gi, "");
    s = s.replace(/\[?https?:\/\/doi\.org\/[^\s)\]]+\]?(?:\([^)]+\))?/gi, " ");
    // Normalize OCR stacked fraction artifacts (e.g. "√dk 1 ." -> "1/√d_k.")
    s = s.replace(/√([A-Za-z_]+)\s*\.\s*1\b/g, "1/√$1.");
    s = s.replace(/√([A-Za-z_]+)\s+1\s*\./g, "1/√$1.");
    s = s.replace(/√([A-Za-z_]+)\s+1\b/g, "1/√$1");
    s = s.replace(/√d(model|ff|k|v)\b/g, "√d<sub>$1</sub>");
    s = s.replace(/\bdf\s+f\b/g, "d<sub>ff</sub>");
    s = s.replace(/(!\[[^\]]*\]\([^)]+\))/g, "\n\n$1\n\n");
    s = s.replace(/\s+(#{1,4}\s+\d+\.)/g, "\n\n$1");
    s = s.replace(/^\s*[▶►]?\s*image content\s*$/gim, "");
    s = s.replace(/^\s*\d{1,3}\s*$/gm, "");
    s = s.replace(/```(?:txt|text|markdown)?\s*/g, "\n\n");
    s = s.replace(/\s*```/g, "\n\n");
    return s;
  }

  // -------------------------------------------------------------------------
  // Stage 2: Tokenize Markdown Lines into Block IR
  // -------------------------------------------------------------------------

  function isFormulaLikeLine(text) {
    const s = text.trim();
    if (!s || s.length > 130) return false;
    // Count ordinary English prose words (>= 3 letters, excluding common math function names)
    const proseWords = (s.match(/\b[A-Za-z]{3,}\b/g) || []).filter(
      (w) => !/^(?:softmax|max|min|log|exp|sin|cos|tan|arg|lim|sum|dim|mod|Concat|Attention|MultiHead|FFN|head|LayerNorm|Sublayer|ReLU|pos|where|and|for)$/i.test(w)
    );
    if (proseWords.length >= 4) return false;
    if (s.includes("=") && /[()[\]√∑∏∫∈≤≥×/]/.test(s)) return true;
    if (/^[√∑∏∫)\]}]|^\)\s*[A-Za-z]\s*\(\d+\)$/.test(s)) return true;
    if (/^[A-Za-z0-9_(),\s√^*/+-]+\(\d+\)$/.test(s) && /[=√()[\]]/.test(s)) return true;
    return false;
  }

  function tokenizeBlocks(cleanedMd) {
    const lines = cleanedMd.split(/\r?\n/);
    const blocks = [];
    let i = 0;
    const n = lines.length;
    let inReferences = false;
    let seenBodyHeading = false;

    while (i < n) {
      const line = lines[i].trimEnd();
      const stripped = line.trim();
      if (!stripped) {
        i++;
        continue;
      }

      // 1. Display math block: $$ ... $$
      if (stripped.startsWith("$$")) {
        const eqLines = [line];
        if (stripped.endsWith("$$") && stripped.length > 4) {
          blocks.push({ kind: "equation", text: stripped });
          i++;
          continue;
        }
        i++;
        while (i < n) {
          eqLines.push(lines[i]);
          if (lines[i].trim().endsWith("$$")) {
            i++;
            break;
          }
          i++;
        }
        blocks.push({ kind: "equation", text: eqLines.join("\n").trim() });
        continue;
      }

      // 2. Markdown headings: # ... ####
      const mh = stripped.match(/^(#{1,4})\s+(.*)$/);
      if (mh) {
        const level = mh[1].length;
        const htext = mh[2].trim();
        if (htext.includes("=") && /[()[\]∑∏∫∈≤≥]/.test(htext) && !/^\d+(?:\.\d+)*\.?\s/.test(htext)) {
          blocks.push({ kind: "equation", text: htext });
        } else if (htext.includes("@") || /<sup>[∗*†‡]<\/sup>/.test(htext)) {
          blocks.push({ kind: "meta", text: htext, skip_tr: true });
        } else {
          if (level >= 2) seenBodyHeading = true;
          if (/^references$/i.test(htext.replace(/\*/g, "").trim())) inReferences = true;
          blocks.push({ kind: "heading", level, text: htext, skip_tr: inReferences });
        }
        i++;
        continue;
      }

      // 3. Markdown image: ![alt](src)
      const mi = stripped.match(/^!\[(.*?)\]\((.*?)\)$/);
      if (mi) {
        blocks.push({ kind: "image", alt: mi[1], src: mi[2].trim() });
        i++;
        continue;
      }

      // 4. HTML table (supports both single-line <table>...</table> and multi-line)
      if (stripped.toLowerCase().startsWith("<table")) {
        const tLines = [line];
        i++;
        if (!stripped.toLowerCase().includes("</table>")) {
          while (i < n) {
            tLines.push(lines[i]);
            if (lines[i].toLowerCase().includes("</table>")) {
              i++;
              break;
            }
            i++;
          }
        }
        blocks.push({ kind: "html_raw", text: tLines.join("\n") });
        continue;
      }

      // 5. Bullet list item
      const mb = stripped.match(/^([-*•])\s+(.*)$/);
      if (mb) {
        const bLines = [mb[2].trim()];
        i++;
        while (i < n && lines[i].trim() && !/^([-*•#]|!\[|\$\$|<table)/i.test(lines[i].trim())) {
          bLines.push(lines[i].trim());
          i++;
        }
        blocks.push({ kind: "bullet", text: bLines.join(" "), skip_tr: inReferences });
        continue;
      }

      // 6. Regular paragraph / caption / pipe table / implicit heading
      const pLines = [stripped];
      i++;
      while (i < n) {
        const nxt = lines[i].trim();
        if (!nxt || /^(#{1,4}\s|[-*•]\s|!\[|\$\$|<table)/i.test(nxt)) break;
        pLines.push(nxt);
        i++;
      }
      const text = pLines.join(" ");
      const cleanCmp = text.replace(/\*/g, "").trim();

      if (NOISE_PARA_RE.test(cleanCmp)) continue;
      if (cleanCmp.toLowerCase() === "image content" || cleanCmp.toLowerCase() === "article") continue;

      if ((text.match(/\|/g) || []).length >= 4 && text.includes("---")) {
        blocks.push({ kind: "pipe_table", text });
        continue;
      }
      if (/^references$/i.test(cleanCmp)) {
        inReferences = true;
        seenBodyHeading = true;
        blocks.push({ kind: "heading", level: 2, text: cleanCmp, skip_tr: false });
        continue;
      }
      if (KNOWN_HEADING_RE.test(cleanCmp)) {
        seenBodyHeading = true;
        if (/^references$/i.test(cleanCmp)) inReferences = true;
        blocks.push({ kind: "heading", level: 2, text: cleanCmp, skip_tr: false });
        continue;
      }
      // Everything between the paper title (H1) and Abstract/first section heading is author/affiliation metadata
      if ((!seenBodyHeading && blocks.some((b) => b.kind === "heading" && b.level === 1) && cleanCmp.length < 180) || (cleanCmp.includes("@") && !inReferences)) {
        blocks.push({ kind: "meta", text, skip_tr: true });
        continue;
      }
      if (!inReferences && isFormulaLikeLine(cleanCmp)) {
        blocks.push({ kind: "equation", text });
        continue;
      }

      const skipTr = inReferences || SKIP_TRANSLATION_RE.test(cleanCmp);
      if (CAPTION_RE.test(cleanCmp)) {
        blocks.push({ kind: "caption", text, skip_tr: inReferences });
      } else if (cleanCmp.length < 120 && /^\d+(?:\.\d+)*\.?\s+[A-Z]/.test(cleanCmp) && !cleanCmp.endsWith(".") && !inReferences) {
        seenBodyHeading = true;
        const dots = (cleanCmp.match(/\./g) || []).length;
        blocks.push({ kind: "heading", level: dots >= 2 ? 3 : 2, text: cleanCmp, skip_tr: false });
      } else {
        blocks.push({ kind: "paragraph", text, skip_tr: skipTr });
      }
    }

    return blocks;
  }

  // -------------------------------------------------------------------------
  // Stage 3: Normalize Block IR (Cross-page stitch & math-fragment merge)
  // -------------------------------------------------------------------------

  function normalizeBlockIR(blocks) {
    const out = [];
    for (const blk of blocks) {
      const prev = out.length ? out[out.length - 1] : null;

      // Pass A: Stitch paragraphs broken across page breaks
      if (prev && prev.kind === "paragraph" && blk.kind === "paragraph" && !prev.skip_tr && !blk.skip_tr) {
        const prevT = prev.text.trimEnd();
        const currT = blk.text.trimStart();
        if (prevT && currT && !/[.?!:;"”]$/.test(prevT) && /^[a-z]/.test(currT)) {
          prev.text =
            prevT.endsWith("-") && !prevT.endsWith(" -")
              ? prevT.slice(0, -1) + currT
              : `${prevT} ${currT}`;
          continue;
        }
      }

      // Pass B: Merge short broken inline math-dimension fragments (e.g. "i ∈ Rdmodel×dk")
      if (prev && blk.kind === "paragraph" && blk.text.length < 45 && /[∈×≤≥]/.test(blk.text)) {
        if (prev.kind === "paragraph") {
          prev.text = `${prev.text.trimEnd()} ${blk.text.trimStart()}`;
          continue;
        }
        if (prev.kind === "equation") {
          continue;
        }
      }

      // Pass C: Merge consecutive plain-text equation fragments (from PDF.js extraction) into one equation card
      if (prev && prev.kind === "equation" && !prev.text.startsWith("$$")) {
        if (blk.kind === "equation" && !blk.text.startsWith("$$")) {
          prev.text = `${prev.text.trimEnd()} ${blk.text.trimStart()}`;
          continue;
        }
        // Trailing short math fragment directly after a plain-text equation (e.g. "i , KWK i , VWV i)")
        if (
          blk.kind === "paragraph" &&
          blk.text.length < 36 &&
          /[)\]},=]/.test(blk.text) &&
          !(blk.text.match(/\b[a-z]{4,}\b/g) || []).length
        ) {
          prev.text = `${prev.text.trimEnd()} ${blk.text.trimStart()}`;
          continue;
        }
      }

      out.push(blk);
    }
    return out;
  }

  function parseMarkdownBlocks(mdText) {
    const cleaned = preprocessMarkdown(mdText);
    const rawBlocks = tokenizeBlocks(cleaned);
    return normalizeBlockIR(rawBlocks);
  }

  // -------------------------------------------------------------------------
  // Stage 4: Render Block IR to Responsive Single-Column Bilingual HTML
  // -------------------------------------------------------------------------

  function renderPipeTable(raw) {
    const rowsRaw = raw.trim().replace(/^\||\|$/g, "").split(/\|\s*\|/).map((r) => r.trim()).filter(Boolean);
    const htmlRows = [];
    let headerDone = false;
    for (const r of rowsRaw) {
      const cells = r.split("|").map((c) => c.trim()).filter(Boolean);
      if (!cells.length) continue;
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) {
        headerDone = true;
        continue;
      }
      const tag = !headerDone && !htmlRows.length ? "th" : "td";
      htmlRows.push(`<tr>${cells.map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`).join("")}</tr>`);
    }
    if (!htmlRows.length) return `<div class="table-wrap"><pre>${escapeHtml(raw)}</pre></div>`;
    return `<div class="table-wrap"><table>${htmlRows.join("")}</table></div>`;
  }

  function resolveImage(src, imageMap) {
    if (!src) return "";
    if (/^(https?:\/\/|data:)/i.test(src)) return src;
    const norm = src.replace(/\\/g, "/").replace(/^\.\//, "");
    if (imageMap[norm]) return imageMap[norm];
    const base = norm.split("/").pop();
    if (base && imageMap[base]) return imageMap[base];
    return "";
  }

  function renderBlock(blk, imageMap) {
    switch (blk.kind) {
      case "equation":
        return `<div class="eq-card">${escapeHtmlKeepMath(blk.text.trim())}</div>`;
      case "image": {
        const src = resolveImage(blk.src, imageMap);
        if (!src) return "";
        const isFormula = (blk.alt || "").toLowerCase().includes("formula");
        return isFormula
          ? `<div class="eq-card"><img src="${src}" alt="Formula" /></div>`
          : `<div class="figure-box"><img src="${src}" alt="${escapeHtml(blk.alt || "Figure")}" /></div>`;
      }
      case "html_raw":
        return `<div class="table-wrap">${blk.text}</div>`;
      case "pipe_table":
        return renderPipeTable(blk.text);
      case "meta":
        return `<div class="meta-line">${escapeHtmlKeepMath(blk.text)}</div>`;
      case "heading": {
        const lvl = blk.level || 2;
        const tag = lvl === 1 ? "h1" : lvl === 2 ? "h2" : lvl === 3 ? "h3" : "h4";
        const cls = lvl === 1 ? "paper-title" : `sec-heading sec-h${Math.min(4, lvl)}`;
        const zhCls = lvl === 1 ? "title-zh" : "heading-zh";
        const en = escapeHtmlKeepMath(blk.text);
        const zh = blk.zh ? `<div class="${zhCls} zh-block">${escapeHtmlKeepMath(blk.zh)}</div>` : "";
        return `<${tag} class="${cls}"><span class="en-block">${en}</span>${zh}</${tag}>`;
      }
      case "bullet": {
        const en = escapeHtmlKeepMath(blk.text);
        const zh = blk.zh ? `<div class="para-zh zh-block">• ${escapeHtmlKeepMath(blk.zh)}</div>` : "";
        return `<div class="bullet-pair"><div class="para-en en-block">• ${en}</div>${zh}</div>`;
      }
      case "caption": {
        const en = escapeHtmlKeepMath(blk.text);
        const zh = blk.zh ? `<div class="caption-zh zh-block">${escapeHtmlKeepMath(blk.zh)}</div>` : "";
        return `<div class="caption-pair"><div class="caption-en en-block">${en}</div>${zh}</div>`;
      }
      default: {
        const en = escapeHtmlKeepMath(blk.text);
        const zh = blk.zh ? `<div class="para-zh zh-block">${escapeHtmlKeepMath(blk.zh)}</div>` : "";
        return `<div class="para-pair"><div class="para-en en-block">${en}</div>${zh}</div>`;
      }
    }
  }

  function renderHtml(title, blocks, imageMap = {}, opts = {}) {
    const fontSize = Number(opts.fontSize || 16) || 16;
    const katexBase = (opts.katexBase || "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist").replace(/\/+$/, "");
    const autoRenderUrl = opts.katexBase ? `${katexBase}/auto-render.min.js` : `${katexBase}/contrib/auto-render.min.js`;
    const bodyHtml = blocks.map((b) => renderBlock(b, imageMap)).filter(Boolean).join("\n");
    const escTitle = escapeHtml(title);

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escTitle} — Bilingual Reflow</title>
<link rel="stylesheet" href="${katexBase}/katex.min.css" />
<style>
  :root { --bg: #ffffff; --eq-bg: #f5f6f8; --text: #1c1e21; --zh-text: #2c3138; --zh-dot: #c8cdd4; --muted: #8a9099; --border: #ededf0; --font-size: ${fontSize}px; }
  [data-theme="sepia"] { --bg: #faf6ee; --eq-bg: #f1eadc; --text: #2c2418; --zh-text: #453a2a; --zh-dot: #cfc3ac; --border: #e8decb; }
  [data-theme="dark"] { --bg: #14161a; --eq-bg: #1f2329; --text: #e6e8ec; --zh-text: #bcc4d0; --zh-dot: #4b5563; --border: #262a32; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif; font-size: var(--font-size); line-height: 1.72; -webkit-font-smoothing: antialiased; }
  .toolbar { position: sticky; top: 0; z-index: 100; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; padding: 9px 22px; background: color-mix(in srgb, var(--bg) 94%, transparent); backdrop-filter: blur(12px); border-bottom: 1px solid var(--border); }
  .toolbar .title-mini { font-size: 13.5px; font-weight: 600; max-width: 48vw; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .toolbar .group { display: flex; gap: 5px; align-items: center; }
  .toolbar button { padding: 4px 10px; border: 1px solid var(--border); background: transparent; color: var(--text); border-radius: 7px; cursor: pointer; font-size: 12.5px; }
  .toolbar button.active { background: var(--text); color: var(--bg); border-color: var(--text); }
  .container { max-width: 720px; margin: 0 auto; padding: 34px 26px 90px; }
  .paper-title { margin: 0 0 22px; font-family: Georgia, "Times New Roman", serif; font-size: 1.62em; font-weight: 700; line-height: 1.34; padding-bottom: 18px; border-bottom: 1px solid var(--border); }
  .title-zh { margin-top: 10px; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; font-size: 0.72em; font-weight: 500; line-height: 1.5; color: var(--zh-text); }
  .meta-line { margin: 0 0 6px; font-family: Georgia, "Times New Roman", serif; font-size: 0.86em; line-height: 1.48; color: var(--muted); }
  .sec-heading { margin: 30px 0 12px; font-family: Georgia, "Times New Roman", serif; line-height: 1.38; color: var(--text); }
  .sec-h2 { font-size: 1.28em; font-weight: 700; margin-top: 32px; }
  .sec-h3 { font-size: 1.09em; font-weight: 600; font-style: italic; margin-top: 24px; }
  .sec-h4 { font-size: 1.0em; font-weight: 600; margin-top: 20px; }
  .heading-zh { margin-top: 3px; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; font-size: 0.84em; font-weight: 500; font-style: normal; color: var(--zh-text); }
  .para-pair, .bullet-pair { margin: 0 0 26px; }
  .bullet-pair { padding-left: 16px; margin-bottom: 18px; }
  .para-en { font-family: Georgia, "Times New Roman", "Noto Serif", serif; font-size: 1.0em; line-height: 1.62; color: var(--text); margin-bottom: 12px; }
  .para-zh { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; font-size: 0.94em; line-height: 2.08; color: var(--zh-text); text-decoration: underline dotted var(--zh-dot); text-underline-offset: 6px; text-decoration-thickness: 1px; }
  .para-zh .katex { text-decoration: none; color: var(--text); }
  .mv { font-family: "Cambria Math", "STIX Two Math", "Times New Roman", Georgia, serif; font-size: 1.03em; color: var(--text); text-decoration: none; padding: 0 1px; }
  .mv sub { font-size: 0.72em; line-height: 0; }
  .eq-card { margin: 20px 0 24px; padding: 20px 28px; background: var(--eq-bg); border-radius: 10px; overflow-x: auto; display: block; text-align: center; font-size: 1.02em; }
  .eq-card .katex-display { width: 100%; margin: 0.35em 0; }
  .eq-card img { width: auto; max-width: 100%; height: auto; max-height: 150px; display: block; margin: 0 auto; mix-blend-mode: multiply; }
  [data-theme="dark"] .eq-card img { filter: invert(0.92); mix-blend-mode: normal; }
  .caption-pair { margin: 10px 0 24px; font-size: 0.88em; color: var(--muted); line-height: 1.6; }
  .caption-zh { margin-top: 4px; color: var(--zh-text); text-decoration: underline dotted var(--zh-dot); text-underline-offset: 5px; }
  .figure-box { margin: 20px 0 10px; text-align: center; }
  .figure-box img { max-width: 100%; max-height: 440px; width: auto; height: auto; object-fit: contain; border-radius: 6px; }
  .table-wrap { margin: 18px 0 22px; overflow-x: auto; }
  .table-wrap table { width: 100%; border-collapse: collapse; font-size: 0.88em; }
  .table-wrap th, .table-wrap td { border: 1px solid var(--border); padding: 7px 10px; text-align: left; }
  body.mode-en .zh-block { display: none; }
  body.mode-zh .en-block { display: none; }
  @media (max-width: 640px) { .container { padding: 20px 18px 60px; } }
  @media print {
    body { background: #fff; font-size: 10.5pt; }
    .toolbar { display: none !important; }
    .container { margin: 0; padding: 0; max-width: 100%; }
    .figure-box img { max-height: 120mm; width: auto; max-width: 100%; }
    .para-pair, .bullet-pair, .figure-box, .eq-card { break-inside: avoid; }
    .eq-card { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
</head>
<body class="mode-both">
<div class="toolbar">
  <div class="title-mini">${escTitle}</div>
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
${bodyHtml}
</div>
<script src="${katexBase}/katex.min.js"></script>
<script src="${autoRenderUrl}"></script>
<script>
  if (typeof renderMathInElement === 'function') {
    renderMathInElement(document.body, {
      delimiters: [
        {left: '$$', right: '$$', display: true},
        {left: '$', right: '$', display: false},
        {left: '\\\\(', right: '\\\\)', display: false},
        {left: '\\\\[', right: '\\\\]', display: true}
      ],
      throwOnError: false
    });
  }
  let curSize = ${fontSize};
  function setMode(m) { document.body.className = 'mode-' + m; ['both','en','zh'].forEach(k => document.getElementById('btn-' + k).classList.toggle('active', k === m)); }
  function changeSize(delta) { curSize = Math.min(24, Math.max(12, curSize + delta)); document.documentElement.style.setProperty('--font-size', curSize + 'px'); }
  function setTheme(t) { if (t) document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme'); }
</script>
</body>
</html>`;
  }

  return {
    preprocessMarkdown,
    tokenizeBlocks,
    normalizeBlockIR,
    parseMarkdownBlocks,
    renderHtml,
  };
})();
