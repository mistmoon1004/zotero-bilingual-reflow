/* Zotero 7+ Bootstrap Plugin: Zotero Bilingual Reflow */

const PREF_PREFIX = "extensions.zotero-bilingual-reflow.";
const MENU_ID = "zotero-bilingual-reflow-menuitem";
let PLUGIN_ID = "zotero-bilingual-reflow@github.com";
let PLUGIN_ROOT_URI = "";
let PREF_PANE_ID = null;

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

function getServerUrl() {
  return String(getPref("serverUrl", "http://127.0.0.1:8895") || "http://127.0.0.1:8895").replace(/\/+$/, "");
}

async function isServerHealthy(serverUrl) {
  try {
    const r = await Zotero.HTTP.request("GET", `${serverUrl}/health`, { timeout: 1500 });
    return r.status === 200;
  } catch (e) {
    return false;
  }
}

async function ensureServerRunning(serverUrl) {
  if (await isServerHealthy(serverUrl)) return true;

  const autoLaunch = Boolean(getPref("autoLaunch", false));
  const pythonPath = String(getPref("pythonPath", "") || "").trim();
  const serverScriptPath = String(getPref("serverScriptPath", "") || "").trim();

  if (!autoLaunch || !pythonPath || !serverScriptPath) {
    return false;
  }

  log("Server offline; auto-launching local Python server...");
  try {
    const exe = Components.classes["@mozilla.org/file/local;1"]
      .createInstance(Components.interfaces.nsIFile);
    exe.initWithPath(pythonPath);
    if (!exe.exists()) {
      log(`Python executable not found: ${pythonPath}`);
      return false;
    }
    const proc = Components.classes["@mozilla.org/process/util;1"]
      .createInstance(Components.interfaces.nsIProcess);
    proc.init(exe);
    proc.runAsync([serverScriptPath], 1);
  } catch (e) {
    log(`Auto-launch failed: ${e}`);
    return false;
  }

  for (let i = 0; i < 20; i++) {
    await Zotero.Promise.delay(400);
    if (await isServerHealthy(serverUrl)) {
      log("Local server is ready.");
      return true;
    }
  }
  return false;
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

async function runConvert() {
  const info = getSelectedPDFInfo();
  if (!info) {
    Zotero.alert(
      null,
      t("单栏双语重排导出", "Bilingual Reflow Export"),
      t("请先选中一篇带有 PDF 附件的文献，或直接选中 PDF 附件。", "Please select an item with a PDF attachment or a PDF attachment directly.")
    );
    return;
  }

  const serverUrl = getServerUrl();
  const pw = new Zotero.ProgressWindow();
  pw.changeHeadline(t("单栏双语重排 PDF 导出", "Bilingual Reflow PDF Export"));
  const progress = new pw.ItemProgress(
    null,
    t(`正在连接后端服务：${serverUrl}...`, `Connecting to backend: ${serverUrl}...`)
  );
  progress.setProgress(15);
  pw.show();

  try {
    const ready = await ensureServerRunning(serverUrl);
    if (!ready) {
      throw new Error(
        t(
          `无法连接后端服务 (${serverUrl})。请先启动 server.py，或在设置中开启自动启动并配置 Python 路径。`,
          `Cannot reach backend (${serverUrl}). Start server.py first or configure auto-launch in Preferences.`
        )
      );
    }

    progress.setProgress(30);
    progress.setText(
      t(
        `正在使用 MinerU 解析并翻译：${info.att.getDisplayTitle()}...`,
        `Parsing and translating: ${info.att.getDisplayTitle()}...`
      )
    );

    const payload = {
      pdf_path: info.path,
      pages: "all",
      translator: getPref("translator", "google"),
      llm_api_base: getPref("llmApiBase", "https://api.deepseek.com/v1"),
      llm_api_key: getPref("llmApiKey", ""),
      llm_model: getPref("llmModel", "deepseek-chat"),
      target_lang: getPref("targetLang", "zh-CN"),
      mineru_path: getPref("mineruPath", ""),
      mineru_tier: getPref("mineruTier", "flash"),
      rename_to_zh: Boolean(getPref("renameToZh", true)),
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

    progress.setProgress(85);
    progress.setText(t("正在挂载双语 PDF 为 Zotero 子附件...", "Attaching bilingual PDF to Zotero..."));

    const targetParentID = info.parentItem.isRegularItem() ? info.parentItem.id : undefined;

    // Preserve collection membership when attaching standalone PDFs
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
    const collections = Array.from(colSet);

    const renameToZh = Boolean(getPref("renameToZh", true));
    const displayTitle =
      renameToZh && data.title_zh && data.title_zh.trim()
        ? data.title_zh.trim()
        : `${info.att.getDisplayTitle().replace(/\.pdf$/i, "")} (Bilingual Reflow)`;

    const newAtt = await Zotero.Attachments.importFromFile({
      file: data.pdf_path,
      parentItemID: targetParentID,
      libraryID: info.att.libraryID,
      title: displayTitle,
      ...(targetParentID ? {} : { collections }),
    });

    if (!targetParentID && newAtt && collections.length > 0) {
      newAtt.setCollections(collections);
      await newAtt.saveTx();
    }

    progress.setProgress(100);
    progress.setText(
      t(
        "完成！已自动挂载为子附件，同步后可在平板/手机端直接阅读。",
        "Done! Attached to Zotero item and ready to sync across devices."
      )
    );
    pw.startCloseTimer(4500);
  } catch (err) {
    log(`Error: ${err}`);
    progress.setError();
    const msg = String(err && err.message ? err.message : err);
    if (msg.includes("NetworkError") || msg.includes("status 0") || msg.includes("NS_ERROR")) {
      progress.setText(
        t(
          `无法连接本地后端 (${serverUrl})，请确认 server.py 已启动。`,
          `Cannot reach local server (${serverUrl}). Make sure server.py is running.`
        )
      );
    } else {
      progress.setText(t(`导出失败：${msg}`, `Export failed: ${msg}`));
    }
    pw.startCloseTimer(7000);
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

function startup({ id, version, rootURI }, reason) {
  PLUGIN_ID = id || PLUGIN_ID;
  PLUGIN_ROOT_URI = rootURI || "";
  log(`Startup v${version}`);

  try {
    if (Zotero.PreferencePanes && Zotero.PreferencePanes.register) {
      PREF_PANE_ID = Zotero.PreferencePanes.register({
        pluginID: PLUGIN_ID,
        src: `${PLUGIN_ROOT_URI}preferences.xhtml`,
        scripts: [`${PLUGIN_ROOT_URI}preferences.js`],
        label: t("双语重排 (Bilingual Reflow)", "Bilingual Reflow"),
        image: `${PLUGIN_ROOT_URI}icon.svg`,
      });
    }
  } catch (e) {
    log(`PreferencePane register warning: ${e}`);
  }

  const wins = Zotero.getMainWindows();
  for (const win of wins) {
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
    if (PREF_PANE_ID && Zotero.PreferencePanes && Zotero.PreferencePanes.unregister) {
      Zotero.PreferencePanes.unregister(PREF_PANE_ID);
      PREF_PANE_ID = null;
    }
  } catch (e) {
    log(`PreferencePane unregister warning: ${e}`);
  }

  const wins = Zotero.getMainWindows();
  for (const win of wins) {
    removeMenuItem(win);
  }
}

function install() {}
function uninstall() {}
