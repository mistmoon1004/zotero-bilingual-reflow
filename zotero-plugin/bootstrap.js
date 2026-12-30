/* Zotero 7+ Bootstrap Plugin: Zotero Bilingual Reflow (Cloud-First + Optional Local Server) */

const PREF_PREFIX = "extensions.zotero-bilingual-reflow.";
const MENU_ID = "zotero-bilingual-reflow-menuitem";
const PREF_PANE_ID = "zotero-bilingual-reflow-prefs";
let PLUGIN_ID = "zotero-bilingual-reflow@github.com";
let PLUGIN_ROOT_URI = "";

function isZh() {
  try {
    return (Zotero.locale || "").toLowerCase().startsWith("zh");
  } catch (e) {
    return false;
  }
}

function t(zh, en) {
  return isZh() ? zh : en;
}

function log(msg) {
  Zotero.debug(`[BilingualReflow] ${msg}`);
}

function getPref(key, def) {
  const val = Zotero.Prefs.get(PREF_PREFIX + key, true);
  return val === undefined ? def : val;
}

function loadModules(rootURI) {
  const mods = [
    "modules/mineru-cloud.js",
    "modules/translator.js",
    "modules/reflow-renderer.js",
    "modules/pdf-exporter.js",
  ];
  for (const m of mods) {
    Services.scriptloader.loadSubScript(`${rootURI}${m}`);
  }
}

function getSelectedPDFInfo() {
  const pane = Zotero.getActiveZoteroPane();
  if (!pane) return null;
  const items = pane.getSelectedItems();
  if (!items || !items.length) return null;

  const item = items[0];
  let att = null;
  let parentItem = null;

  if (item.isAttachment() && item.attachmentContentType === "application/pdf") {
    att = item;
    if (item.parentItemID) {
      parentItem = Zotero.Items.get(item.parentItemID);
    }
  } else if (item.isRegularItem()) {
    parentItem = item;
    const attIDs = item.getAttachments();
    for (const id of attIDs) {
      const candidate = Zotero.Items.get(id);
      if (candidate && candidate.attachmentContentType === "application/pdf") {
        att = candidate;
        break;
      }
    }
  }

  if (!att) return null;
  const path = att.getFilePath();
  if (!path) return null;
  return { att, parentItem: parentItem || att, path };
}

function collectCollections(info) {
  const colSet = new Set();
  if (info.att.getCollections) {
    for (const cid of info.att.getCollections()) colSet.add(cid);
  }
  if (info.parentItem && info.parentItem.getCollections) {
    for (const cid of info.parentItem.getCollections()) colSet.add(cid);
  }
  const activeCol = Zotero.getActiveZoteroPane()?.getSelectedCollection();
  if (activeCol && activeCol.libraryID === info.att.libraryID) {
    colSet.add(activeCol.id);
  }
  return Array.from(colSet);
}

async function attachOutputFile(info, filePath, displayTitle) {
  const targetParentID = info.parentItem.isRegularItem() ? info.parentItem.id : undefined;
  const collections = collectCollections(info);
  const newAtt = await Zotero.Attachments.importFromFile({
    file: filePath,
    parentItemID: targetParentID,
    libraryID: info.att.libraryID,
    title: displayTitle,
    ...(targetParentID ? {} : { collections }),
  });
  if (!targetParentID && newAtt && collections.length > 0) {
    newAtt.setCollections(collections);
    await newAtt.saveTx();
  }
  return newAtt;
}

function sanitizeFileName(name) {
  return String(name || "bilingual_reflow")
    .replace(/[\\/:*?"<>|\r\n]+/g, "_")
    .replace(/^[ ._]+|[ ._]+$/g, "")
    .slice(0, 80) || "bilingual_reflow";
}

const KATEX_FILES = [
  "katex.min.css",
  "katex.min.js",
  "auto-render.min.js",
  "fonts/KaTeX_AMS-Regular.woff2",
  "fonts/KaTeX_Caligraphic-Bold.woff2",
  "fonts/KaTeX_Caligraphic-Regular.woff2",
  "fonts/KaTeX_Fraktur-Bold.woff2",
  "fonts/KaTeX_Fraktur-Regular.woff2",
  "fonts/KaTeX_Main-Bold.woff2",
  "fonts/KaTeX_Main-BoldItalic.woff2",
  "fonts/KaTeX_Main-Italic.woff2",
  "fonts/KaTeX_Main-Regular.woff2",
  "fonts/KaTeX_Math-BoldItalic.woff2",
  "fonts/KaTeX_Math-Italic.woff2",
  "fonts/KaTeX_SansSerif-Bold.woff2",
  "fonts/KaTeX_SansSerif-Italic.woff2",
  "fonts/KaTeX_SansSerif-Regular.woff2",
  "fonts/KaTeX_Script-Regular.woff2",
  "fonts/KaTeX_Size1-Regular.woff2",
  "fonts/KaTeX_Size2-Regular.woff2",
  "fonts/KaTeX_Size3-Regular.woff2",
  "fonts/KaTeX_Size4-Regular.woff2",
  "fonts/KaTeX_Typewriter-Regular.woff2",
];

async function stageLocalKatex(tmpDirPath) {
  if (!PLUGIN_ROOT_URI) return false;
  const _fetch = typeof fetch === "function" ? fetch : Zotero.getMainWindow()?.fetch?.bind(Zotero.getMainWindow());
  if (!_fetch) return false;
  try {
    const katexDir = PathUtils.join(tmpDirPath, "katex");
    const fontsDir = PathUtils.join(katexDir, "fonts");
    await IOUtils.makeDirectory(fontsDir, { ignoreExisting: true, createAncestors: true });
    for (const rel of KATEX_FILES) {
      const resp = await _fetch(`${PLUGIN_ROOT_URI}vendor/katex/${rel}`);
      if (!resp.ok) return false;
      const buf = new Uint8Array(await resp.arrayBuffer());
      const parts = rel.split("/");
      const dst = parts.length === 2 ? PathUtils.join(katexDir, parts[0], parts[1]) : PathUtils.join(katexDir, rel);
      await IOUtils.write(dst, buf);
    }
    return true;
  } catch (e) {
    log(`stageLocalKatex warn: ${e}`);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Cloud Mode (Zero Local Server: MinerU Cloud API v4 + Pure JS Pipeline)
// ---------------------------------------------------------------------------

async function runCloudPipeline(info, progress) {
  const onProgress = (pct, msg) => {
    progress.setProgress(pct);
    progress.setText(msg);
  };

  // 1. Parse PDF via MinerU Cloud API v4
  const { mdText, images } = await ZBRMinerUCloud.parsePdf(
    info.path,
    {
      apiToken: getPref("mineruApiToken", ""),
      apiBase: getPref("mineruApiBase", "https://mineru.net"),
      modelVersion: getPref("mineruModelVersion", "vlm"),
      isOcr: Boolean(getPref("mineruIsOcr", false)),
    },
    onProgress
  );

  // 2. Parse Markdown blocks & translate in pure JS
  const blocks = ZBRRenderer.parseMarkdownBlocks(mdText);
  let titleEn = info.att.getDisplayTitle().replace(/\.pdf$/i, "");
  for (const b of blocks) {
    if (b.kind === "heading" && b.level === 1) {
      titleEn = b.text;
      break;
    }
  }

  const translatable = blocks.filter(
    (b) => ["heading", "paragraph", "bullet", "caption"].includes(b.kind) && !b.skip_tr
  );

  const translator = new ZBRTranslator.Translator({
    translator: getPref("translator", "bing"),
    llmApiBase: getPref("llmApiBase", "https://api.deepseek.com/v1"),
    llmApiKey: getPref("llmApiKey", ""),
    llmModel: getPref("llmModel", "deepseek-chat"),
    targetLang: getPref("targetLang", "zh-CN"),
    customPrompt: getPref("customPrompt", ""),
  });
  await translator.loadCache();

  for (let i = 0; i < translatable.length; i++) {
    const b = translatable[i];
    const pct = 60 + Math.round(((i + 1) / Math.max(1, translatable.length)) * 22);
    onProgress(pct, t(`正在翻译段落 (${i + 1}/${translatable.length})...`, `Translating (${i + 1}/${translatable.length})...`));
    b.zh = b.kind === "heading" ? await translator.translateHeading(b.text) : await translator.translateWithMath(b.text);
  }
  await translator.saveCache();

  // 3. Render single-column bilingual HTML
  onProgress(84, t("正在生成单栏双语排版 HTML...", "Rendering bilingual reflow HTML..."));

  const tmpDir = Services.dirsvc.get("TmpD", Components.interfaces.nsIFile);
  tmpDir.append(`zbr_out_${Date.now()}`);
  if (!tmpDir.exists()) tmpDir.create(Components.interfaces.nsIFile.DIRECTORY_TYPE, 0o755);

  const outputFormat = String(getPref("outputFormat", "pdf") || "pdf").toLowerCase();
  const browserPath = String(getPref("browserPath", "") || "").trim();
  const fontSize = getPref("fontSize", 16);

  let titleZh = "";
  for (const b of blocks) {
    if (b.kind === "heading" && b.level === 1 && b.zh) {
      titleZh = b.zh.trim();
      break;
    }
  }

  const renameToZh = Boolean(getPref("renameToZh", false));
  const baseTitle =
    renameToZh && titleZh
      ? titleZh
      : `${info.att.getDisplayTitle().replace(/\.pdf$/i, "")} (Bilingual Reflow)`;

  try {
    if (outputFormat === "html") {
      const htmlContent = ZBRRenderer.renderHtml(titleEn, blocks, images, { fontSize });
      const htmlPath = PathUtils.join(tmpDir.path, "reflow.html");
      await IOUtils.writeUTF8(htmlPath, htmlContent);
      onProgress(92, t("正在挂载双语 HTML 附件...", "Attaching bilingual HTML..."));
      await attachOutputFile(info, htmlPath, `${baseTitle} (HTML)`);
    } else {
      // Stage bundled offline KaTeX next to reflow.html so headless PDF export never depends on external CDN
      const hasLocalKatex = await stageLocalKatex(tmpDir.path);
      const pdfHtmlContent = ZBRRenderer.renderHtml(titleEn, blocks, images, {
        fontSize,
        katexBase: hasLocalKatex ? "./katex" : "",
      });
      const htmlPath = PathUtils.join(tmpDir.path, "reflow.html");
      await IOUtils.writeUTF8(htmlPath, pdfHtmlContent);

      onProgress(88, t("正在导出高清晰度双语 PDF...", "Exporting bilingual PDF..."));
      const pdfPath = PathUtils.join(tmpDir.path, "reflow.pdf");
      await ZBRPdfExporter.htmlToPdf(htmlPath, pdfPath, browserPath);
      onProgress(94, t("正在挂载双语 PDF 为 Zotero 子附件...", "Attaching bilingual PDF..."));
      await attachOutputFile(info, pdfPath, baseTitle);
      if (outputFormat === "both") {
        const standaloneHtml = ZBRRenderer.renderHtml(titleEn, blocks, images, { fontSize });
        const standalonePath = PathUtils.join(tmpDir.path, "reflow_standalone.html");
        await IOUtils.writeUTF8(standalonePath, standaloneHtml);
        await attachOutputFile(info, standalonePath, `${baseTitle} (HTML)`);
      }
    }
  } finally {
    try {
      tmpDir.remove(true);
    } catch (e) {}
  }
}

// ---------------------------------------------------------------------------
// Local Server Mode (Optional Self-Hosted Python Backend)
// ---------------------------------------------------------------------------

async function isServerHealthy(serverUrl) {
  try {
    const r = await Zotero.HTTP.request("GET", `${serverUrl}/health`, { timeout: 1500 });
    return r.status === 200;
  } catch (e) {
    return false;
  }
}

async function ensureLocalServerRunning(serverUrl) {
  if (await isServerHealthy(serverUrl)) return true;

  const autoLaunch = Boolean(getPref("autoLaunch", true));
  const pythonPath = String(getPref("pythonPath", "") || "").trim();
  const serverScriptPath = String(getPref("serverScriptPath", "") || "").trim();
  if (!autoLaunch || !pythonPath || !serverScriptPath) return false;

  try {
    const exe = Components.classes["@mozilla.org/file/local;1"]
      .createInstance(Components.interfaces.nsIFile);
    exe.initWithPath(pythonPath);
    if (!exe.exists()) return false;
    const proc = Components.classes["@mozilla.org/process/util;1"]
      .createInstance(Components.interfaces.nsIProcess);
    proc.init(exe);
    proc.runAsync([serverScriptPath], 1);
  } catch (e) {
    return false;
  }

  for (let i = 0; i < 20; i++) {
    await Zotero.Promise.delay(400);
    if (await isServerHealthy(serverUrl)) return true;
  }
  return false;
}

async function runLocalServerPipeline(info, progress) {
  const serverUrl = String(getPref("serverUrl", "http://127.0.0.1:8895") || "http://127.0.0.1:8895").replace(/\/+$/, "");
  progress.setProgress(15);
  progress.setText(t(`正在连接本地后端：${serverUrl}...`, `Connecting to local server: ${serverUrl}...`));

  const ready = await ensureLocalServerRunning(serverUrl);
  if (!ready) {
    throw new Error(
      t(
        `无法连接本地后端 (${serverUrl})。请先启动 server.py，或在设置中切回云端模式。`,
        `Cannot reach local server (${serverUrl}). Start server.py or switch to Cloud mode in Preferences.`
      )
    );
  }

  progress.setProgress(30);
  progress.setText(t(`本地 MinerU 正在解析并翻译：${info.att.getDisplayTitle()}...`, `Parsing & translating locally...`));

  const rawTranslator = String(getPref("translator", "bing") || "bing").toLowerCase();
  const payload = {
    pdf_path: info.path,
    pages: "all",
    translator: rawTranslator === "bing" ? "bing" : "openai",
    llm_api_base: getPref("llmApiBase", "https://api.deepseek.com/v1"),
    llm_api_key: getPref("llmApiKey", ""),
    llm_model: getPref("llmModel", "deepseek-chat"),
    target_lang: getPref("targetLang", "zh-CN"),
    mineru_path: getPref("mineruPath", ""),
    mineru_tier: getPref("mineruTier", "flash"),
    browser_path: getPref("browserPath", ""),
    rename_to_zh: Boolean(getPref("renameToZh", false)),
  };

  const resp = await Zotero.HTTP.request("POST", `${serverUrl}/convert`, {
    body: JSON.stringify(payload),
    headers: { "Content-Type": "application/json" },
    timeout: 600000,
  });

  const data = JSON.parse(resp.responseText || "{}");
  if (!data.ok || !data.pdf_path) {
    throw new Error(data.error || t("后端未返回 PDF 路径", "Backend did not return a PDF path"));
  }

  progress.setProgress(88);
  progress.setText(t("正在挂载双语 PDF 为 Zotero 子附件...", "Attaching bilingual PDF..."));

  const renameToZh = Boolean(getPref("renameToZh", false));
  const displayTitle =
    renameToZh && data.title_zh && data.title_zh.trim()
      ? data.title_zh.trim()
      : `${info.att.getDisplayTitle().replace(/\.pdf$/i, "")} (Bilingual Reflow)`;

  await attachOutputFile(info, data.pdf_path, displayTitle);
}

// ---------------------------------------------------------------------------
// Main Entry Point
// ---------------------------------------------------------------------------

async function runConvert() {
  const info = getSelectedPDFInfo();
  if (!info) {
    Zotero.alert(
      null,
      t("单栏双语重排", "Bilingual Reflow"),
      t("请先选中一篇带有 PDF 附件的文献，或直接选中 PDF 附件。", "Please select an item with a PDF attachment.")
    );
    return;
  }

  const mode = String(getPref("mode", "cloud") || "cloud").toLowerCase();
  const pw = new Zotero.ProgressWindow();
  pw.changeHeadline(t("Zotero 单栏双语重排", "Zotero Bilingual Reflow"));
  const progress = new pw.ItemProgress(
    null,
    mode === "cloud"
      ? t(`准备云端解析：${info.att.getDisplayTitle()}...`, `Preparing cloud reflow: ${info.att.getDisplayTitle()}...`)
      : t(`准备本地解析：${info.att.getDisplayTitle()}...`, `Preparing local reflow: ${info.att.getDisplayTitle()}...`)
  );
  progress.setProgress(5);
  pw.show();

  try {
    if (mode === "local") {
      await runLocalServerPipeline(info, progress);
    } else {
      await runCloudPipeline(info, progress);
    }
    progress.setProgress(100);
    progress.setText(t("完成！已自动挂回原条目附件。", "Done! Attached to Zotero item."));
    pw.startCloseTimer(4500);
  } catch (err) {
    log(`Error: ${err}`);
    progress.setError();
    const msg = String(err && err.message ? err.message : err);
    progress.setText(t(`导出失败：${msg}`, `Export failed: ${msg}`));
    pw.startCloseTimer(8000);
  }
}

function addMenuItem(win) {
  const doc = win.document;
  const menu = doc.getElementById("zotero-itemmenu");
  if (!menu || doc.getElementById(MENU_ID)) return;

  const mi = doc.createXULElement("menuitem");
  mi.id = MENU_ID;
  mi.classList.add("menuitem-iconic");
  if (PLUGIN_ROOT_URI) {
    mi.setAttribute("image", `${PLUGIN_ROOT_URI}icon.svg`);
  }
  mi.setAttribute("label", t("生成单栏双语重排 PDF", "Export Bilingual Reflow PDF"));
  mi.addEventListener("command", () => {
    runConvert();
  });
  menu.appendChild(mi);
}

function removeMenuItem(win) {
  const mi = win.document.getElementById(MENU_ID);
  if (mi) mi.remove();
}

async function startup({ id, version, resourceURI, rootURI }, reason) {
  await Zotero.initializationPromise;
  PLUGIN_ID = id || PLUGIN_ID;
  PLUGIN_ROOT_URI = rootURI || (resourceURI ? resourceURI.spec : "");
  log(`Startup v${version} (${PLUGIN_ROOT_URI})`);

  try {
    loadModules(PLUGIN_ROOT_URI);
  } catch (e) {
    Zotero.logError(e);
  }

  try {
    if (Zotero.PreferencePanes && Zotero.PreferencePanes.register) {
      try {
        Zotero.PreferencePanes.unregister(PREF_PANE_ID);
      } catch (e) {}
      await Zotero.PreferencePanes.register({
        id: PREF_PANE_ID,
        pluginID: PLUGIN_ID,
        src: "preferences.xhtml",
        scripts: ["preferences.js"],
        label: t("双语重排 (Bilingual Reflow)", "Bilingual Reflow"),
        image: "icon.svg",
      });
    }
  } catch (e) {
    Zotero.logError(e);
  }

  for (const win of Zotero.getMainWindows()) {
    addMenuItem(win);
  }
}

function onMainWindowLoad({ window }) {
  addMenuItem(window);
}

function onMainWindowUnload({ window }) {
  removeMenuItem(window);
}

function shutdown({ id, version, rootURI }, reason) {
  log(`Shutdown v${version}`);
  try {
    if (Zotero.PreferencePanes && Zotero.PreferencePanes.unregister) {
      Zotero.PreferencePanes.unregister(PREF_PANE_ID);
    }
  } catch (e) {}

  for (const win of Zotero.getMainWindows()) {
    removeMenuItem(win);
  }
}

function install() {}
function uninstall() {}
