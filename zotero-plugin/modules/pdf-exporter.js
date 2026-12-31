/* Zotero Bilingual Reflow - Zero-Python Headless Browser PDF Exporter */

var ZBRPdfExporter = (function () {
  function fileExists(path) {
    if (!path) return false;
    try {
      const f = Components.classes["@mozilla.org/file/local;1"]
        .createInstance(Components.interfaces.nsIFile);
      f.initWithPath(path);
      return f.exists();
    } catch (e) {
      return false;
    }
  }

  function findBrowser(explicitPath) {
    if (explicitPath && fileExists(explicitPath)) return explicitPath;

    const candidates = Zotero.isWin
      ? [
          "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
          "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
        ]
      : Zotero.isMac
        ? [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
          ]
        : [
            "/usr/bin/google-chrome",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
            "/usr/bin/microsoft-edge",
          ];

    for (const c of candidates) {
      if (fileExists(c)) return c;
    }
    return null;
  }

  function pathToFileUrl(path) {
    const f = Components.classes["@mozilla.org/file/local;1"]
      .createInstance(Components.interfaces.nsIFile);
    f.initWithPath(path);
    return Services.io.newFileURI(f).spec;
  }

  async function runBrowserOnce(browserPath, args) {
    const exe = Components.classes["@mozilla.org/file/local;1"]
      .createInstance(Components.interfaces.nsIFile);
    exe.initWithPath(browserPath);

    const proc = Components.classes["@mozilla.org/process/util;1"]
      .createInstance(Components.interfaces.nsIProcess);
    proc.init(exe);

    await new Promise((resolve, reject) => {
      const observer = {
        observe(subject, topic) {
          if (topic === "process-finished") resolve();
          else reject(new Error(`Browser export failed: ${topic}`));
        },
      };
      try {
        // Use runwAsync for full Unicode path support on Windows
        if (typeof proc.runwAsync === "function") {
          proc.runwAsync(args, args.length, observer);
        } else {
          proc.runAsync(args, args.length, observer);
        }
      } catch (e) {
        reject(e);
      }
    });
  }

  async function waitForPdf(pdfPath, maxWaitMs = 4000) {
    const step = 200;
    const tries = Math.ceil(maxWaitMs / step);
    for (let i = 0; i < tries; i++) {
      if (await IOUtils.exists(pdfPath)) {
        const stat = await IOUtils.stat(pdfPath);
        if (stat && stat.size > 1024) {
          return true;
        }
      }
      await Zotero.Promise.delay(step);
    }
    return false;
  }

  async function htmlToPdf(htmlPath, pdfPath, explicitBrowserPath) {
    const browserPath = findBrowser(explicitBrowserPath);
    if (!browserPath) {
      throw new Error("未找到 Edge / Chrome / Chromium。请在插件设置中指定浏览器路径，或将输出格式切换为 HTML。");
    }

    const fileUrl = pathToFileUrl(htmlPath);
    const tmpProfile = Services.dirsvc.get("TmpD", Components.interfaces.nsIFile);
    tmpProfile.append(`zbr_edge_${Date.now()}`);
    if (!tmpProfile.exists()) {
      tmpProfile.create(Components.interfaces.nsIFile.DIRECTORY_TYPE, 0o755);
    }

    const attempts = [
      [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--no-pdf-header-footer",
        `--user-data-dir=${tmpProfile.path}`,
        `--print-to-pdf=${pdfPath}`,
        fileUrl,
      ],
      [
        "--headless=new",
        "--disable-gpu",
        "--no-pdf-header-footer",
        `--print-to-pdf=${pdfPath}`,
        fileUrl,
      ],
      [
        "--headless",
        "--disable-gpu",
        "--no-pdf-header-footer",
        `--print-to-pdf=${pdfPath}`,
        fileUrl,
      ],
    ];

    try {
      for (const args of attempts) {
        try {
          await runBrowserOnce(browserPath, args);
          if (await waitForPdf(pdfPath, 3500)) {
            return pdfPath;
          }
        } catch (e) {
          Zotero.debug(`[BilingualReflow] PDF export attempt warn: ${e}`);
        }
      }
    } finally {
      try {
        tmpProfile.remove(true);
      } catch (e) {}
    }

    throw new Error("无头浏览器未能生成 PDF 文件，请检查设置中的浏览器路径或切换为 HTML 输出。");
  }

  return { findBrowser, htmlToPdf };
})();
