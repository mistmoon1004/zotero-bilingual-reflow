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

async function getSelectedPDFInfo() {
  let att = null;
  let parentItem = null;

  const pane = Zotero.getActiveZoteroPane();
  const items = pane ? pane.getSelectedItems() : [];
  if (items && items.length) {
    const item = items[0];
    if (item.isPDFAttachment ? item.isPDFAttachment() : (item.isAttachment() && item.attachmentContentType === "application/pdf")) {
      att = item;
      if (item.parentItemID) {
        parentItem = await Zotero.Items.getAsync(item.parentItemID);
      }
    } else if (item.isRegularItem()) {
      parentItem = item;
      const attIDs = item.getAttachments();
      for (const id of attIDs) {
        const candidate = await Zotero.Items.getAsync(id);
        if (candidate && (candidate.isPDFAttachment ? candidate.isPDFAttachment() : candidate.attachmentContentType === "application/pdf")) {
          att = candidate;
          break;
        }
      }
    }
  }

  // Fallback: if user is currently viewing a PDF inside Zotero's built-in Reader tab
  if (!att) {
    try {
      const win = Zotero.getMainWindow();
      const tabID = win && win.Zotero_Tabs ? win.Zotero_Tabs.selectedID : null;
      const reader = tabID && Zotero.Reader ? Zotero.Reader.getByTabID(tabID) : null;
      if (reader && reader.itemID) {
        const candidate = await Zotero.Items.getAsync(reader.itemID);
        if (candidate && (candidate.isPDFAttachment ? candidate.isPDFAttachment() : candidate.attachmentContentType === "application/pdf")) {
          att = candidate;
          if (candidate.parentItemID) {
            parentItem = await Zotero.Items.getAsync(candidate.parentItemID);
          }
        }
      }
    } catch (e) {
      log(`Reader tab fallback warn: ${e}`);
    }
  }

  if (!att) return null;
  const path = att.getFilePathAsync ? await att.getFilePathAsync() : att.getFilePath();
  if (!path) {
    return { att, parentItem: parentItem || att, path: null, missingFile: true };
  }
  return { att, parentItem: parentItem || att, path, missingFile: false };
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
  const contentType = filePath.toLowerCase().endsWith(".html") ? "text/html" : "application/pdf";
  const newAtt = await Zotero.Attachments.importFromFile({
    file: filePath,
    parentItemID: targetParentID,
    libraryID: info.att.libraryID,
    title: displayTitle,
    contentType,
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

  // 2. Parse Markdown blocks & batch/concurrent translate in pure JS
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

  await translator.translateBlocks(translatable, (done, total) => {
    const pct = 58 + Math.round((done / Math.max(1, total)) * 25);
    onProgress(pct, t(`正在批量翻译段落 (${done}/${total})...`, `Translating (${done}/${total})...`));
  });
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

  let lastCreatedAtt = null;
  try {
    if (outputFormat === "html") {
      const htmlContent = ZBRRenderer.renderHtml(titleEn, blocks, images, { fontSize });
      const htmlPath = PathUtils.join(tmpDir.path, "reflow.html");
      await IOUtils.writeUTF8(htmlPath, htmlContent);
      onProgress(92, t("正在挂载双语 HTML 附件...", "Attaching bilingual HTML..."));
      lastCreatedAtt = await attachOutputFile(info, htmlPath, `${baseTitle} (HTML)`);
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
      lastCreatedAtt = await attachOutputFile(info, pdfPath, baseTitle);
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
  return lastCreatedAtt;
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

  return await attachOutputFile(info, data.pdf_path, displayTitle);
}

// ---------------------------------------------------------------------------
// Main Entry Point
// ---------------------------------------------------------------------------

async function runConvert() {
  const info = await getSelectedPDFInfo();
  if (!info) {
    Zotero.alert(
      null,
      t("单栏双语重排", "Bilingual Reflow"),
      t("请先选中一篇带有 PDF 附件的文献，或直接选中 PDF 附件。", "Please select an item with a PDF attachment.")
    );
    return;
  }
  if (info.missingFile || !info.path) {
    Zotero.alert(
      null,
      t("单栏双语重排", "Bilingual Reflow"),
      t("该 PDF 文件尚未下载到本地（或链接路径已失效），请先双击打开下载后再转换。", "This PDF file is not available locally. Open it first to download, then try again.")
    );
    return;
  }

  const mode = String(getPref("mode", "cloud") || "cloud").toLowerCase();

  // Friendly onboarding: if Cloud mode is selected without a MinerU Token, guide directly to free token page
  if (mode !== "local" && !String(getPref("mineruApiToken", "") || "").trim()) {
    const ps = Services.prompt;
    const flags =
      ps.BUTTON_POS_0 * ps.BUTTON_TITLE_IS_STRING +
      ps.BUTTON_POS_1 * ps.BUTTON_TITLE_CANCEL;
    const choice = ps.confirmEx(
      null,
      t("请先填写 MinerU Token", "MinerU Token Required"),
      t(
        "尚未填写 MinerU 云端 API Token。\n\n请前往 mineru.net 免费申请 Token，粘贴到「编辑 → 设置 → 双语重排」中即可一键转换（或切至本地后端模式）。",
        "No MinerU API Token configured.\n\nGet a free token at mineru.net and paste it into Settings → Bilingual Reflow (or switch to Local Server mode)."
      ),
      flags,
      t("免费获取 Token", "Get Free Token"),
      "",
      "",
      null,
      {}
    );
    if (choice === 0) {
      Zotero.launchURL("https://mineru.net/apiManage/token");
    }
    return;
  }

  const pw = new Zotero.ProgressWindow({ closeOnClick: true });
  pw.changeHeadline(t("Zotero 单栏双语重排", "Zotero Bilingual Reflow"));
  const progress = new pw.ItemProgress(
    null,
    mode === "local"
      ? t(`准备本地解析：${info.att.getDisplayTitle()}...`, `Preparing local reflow: ${info.att.getDisplayTitle()}...`)
      : t(`准备云端解析：${info.att.getDisplayTitle()}...`, `Preparing cloud reflow: ${info.att.getDisplayTitle()}...`)
  );
  progress.setProgress(5);
  pw.show();

  try {
    let createdAtt = null;
    if (mode === "local") {
      createdAtt = await runLocalServerPipeline(info, progress);
    } else {
      createdAtt = await runCloudPipeline(info, progress);
    }
    if (createdAtt && createdAtt.id) {
      try {
        await Zotero.getActiveZoteroPane()?.selectItem(createdAtt.id);
      } catch (e) {}
    }
    progress.setProgress(100);
    progress.setText(t("完成！已自动选中新生成的双语附件。", "Done! Selected the new bilingual attachment."));
    pw.startCloseTimer(4000, true);
    setTimeout(() => { try { pw.close(); } catch (e) {} }, 4500);
  } catch (err) {
    log(`Error: ${err}`);
    progress.setError();
    const msg = String(err && err.message ? err.message : err);
    progress.setText(t(`导出失败：${msg}（点击关闭）`, `Export failed: ${msg} (click to close)`));
    pw.startCloseTimer(5000, true);
    setTimeout(() => { try { pw.close(); } catch (e) {} }, 5500);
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
