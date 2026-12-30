/* Zotero Bilingual Reflow - MinerU Cloud API v4 Client (Pure Zotero JS) */

var ZBRMinerUCloud = (function () {
  function joinPath(dir, name) {
    return PathUtils ? PathUtils.join(dir, name) : `${dir}/${name}`;
  }

  function makeTempDir(prefix) {
    const tmp = Services.dirsvc.get("TmpD", Components.interfaces.nsIFile);
    tmp.append(`${prefix}_${Date.now()}_${Math.floor(Math.random() * 10000)}`);
    if (!tmp.exists()) {
      tmp.create(Components.interfaces.nsIFile.DIRECTORY_TYPE, 0o755);
    }
    return tmp;
  }

  function uint8ToBase64(bytes) {
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function guessMime(name) {
    const lower = name.toLowerCase();
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    if (lower.endsWith(".webp")) return "image/webp";
    if (lower.endsWith(".svg")) return "image/svg+xml";
    return "image/png";
  }

  function getFetch() {
    if (typeof fetch === "function") return fetch;
    const win = typeof Zotero !== "undefined" && Zotero.getMainWindow ? Zotero.getMainWindow() : null;
    if (win && typeof win.fetch === "function") return win.fetch.bind(win);
    throw new Error("fetch API is unavailable in this Zotero environment.");
  }

  function readAllBytes(istream) {
    const bstream = Components.classes["@mozilla.org/binaryinputstream;1"]
      .createInstance(Components.interfaces.nsIBinaryInputStream);
    bstream.setInputStream(istream);
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const avail = bstream.available();
        if (avail <= 0) break;
        const arr = bstream.readByteArray(avail);
        const u8 = new Uint8Array(arr);
        chunks.push(u8);
        total += u8.length;
      }
    } finally {
      bstream.close();
      istream.close();
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    return merged;
  }

  function extractZip(zipFile) {
    const zr = Components.classes["@mozilla.org/libjar/zip-reader;1"]
      .createInstance(Components.interfaces.nsIZipReader);
    zr.open(zipFile);
    let mdText = "";
    const images = {};

    try {
      const entries = zr.findEntries("*");
      while (entries.hasMore()) {
        const entryName = entries.getNext();
        if (entryName.endsWith("/")) continue;
        const lower = entryName.toLowerCase();
        const isMd = lower.endsWith(".md");
        const isImg = /\.(png|jpe?g|webp|svg)$/i.test(lower);
        if (!isMd && !isImg) continue;

        const bytes = readAllBytes(zr.getInputStream(entryName));

        if (isMd && bytes.length > mdText.length) {
          mdText = new TextDecoder("utf-8").decode(bytes);
        } else if (isImg) {
          const dataUri = `data:${guessMime(entryName)};base64,${uint8ToBase64(bytes)}`;
          const norm = entryName.replace(/\\/g, "/");
          images[norm] = dataUri;
          const base = norm.split("/").pop();
          if (base) images[base] = dataUri;
          const idx = norm.indexOf("images/");
          if (idx >= 0) images[norm.slice(idx)] = dataUri;
        }
      }
    } finally {
      zr.close();
    }

    if (!mdText) {
      throw new Error("MinerU result zip did not contain a Markdown (.md) file.");
    }
    return { mdText, images };
  }

  async function parsePdf(pdfPath, opts, onProgress) {
    const token = (opts.apiToken || "").trim();
    if (!token) {
      throw new Error("请先在 Zotero 设置 → 双语重排 中填写 MinerU API Token（可在 mineru.net 免费申请），或切换到本地后端模式。");
    }
    const baseUrl = (opts.apiBase || "https://mineru.net").replace(/\/+$/, "");
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const fileName = pdfPath.split(/[\\/]/).pop() || "paper.pdf";
    onProgress?.(10, "正在向 MinerU 云端申请上传地址...");

    // Step 1: Request presigned upload URL
    const batchPayload = {
      enable_formula: true,
      enable_table: true,
      model_version: opts.modelVersion || "vlm",
      files: [
        {
          name: fileName,
          is_ocr: Boolean(opts.isOcr),
          data_id: `zbr_${Date.now()}`,
        },
      ],
    };

    const batchResp = await Zotero.HTTP.request("POST", `${baseUrl}/api/v4/file-urls/batch`, {
      headers,
      body: JSON.stringify(batchPayload),
      timeout: 30000,
    });
    const batchJson = JSON.parse(batchResp.responseText || "{}");
    if (batchJson.code && batchJson.code !== 0) {
      throw new Error(`MinerU API error (${batchJson.code}): ${batchJson.msg || batchResp.responseText}`);
    }
    const data = batchJson.data || batchJson;
    const batchId = data.batch_id;
    const urls = data.file_urls || data.files || [];
    const first = urls[0];
    const uploadUrl = typeof first === "string" ? first : (first?.url || first?.file_url);
    if (!batchId || !uploadUrl) {
      throw new Error(`MinerU 未返回有效的上传链接：${JSON.stringify(batchJson).slice(0, 200)}`);
    }

    // Step 2: PUT raw PDF bytes to OSS presigned URL (NO Authorization or extra headers!)
    onProgress?.(20, `正在上传 PDF 到 MinerU 云端：${fileName}...`);
    const _fetch = getFetch();
    const pdfBytes = await IOUtils.read(pdfPath);
    const putResp = await _fetch(uploadUrl, {
      method: "PUT",
      body: pdfBytes,
    });
    if (!putResp.ok) {
      throw new Error(`上传 PDF 到 MinerU 存储失败 (HTTP ${putResp.status})`);
    }

    // Step 3: Poll batch extraction status
    onProgress?.(30, "PDF 已上传，MinerU 云端正在解析版面与公式...");
    let zipUrl = "";
    const maxAttempts = 120; // up to ~10 minutes
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      await Zotero.Promise.delay(4000);
      const pollResp = await Zotero.HTTP.request(
        "GET",
        `${baseUrl}/api/v4/extract-results/batch/${encodeURIComponent(batchId)}`,
        { headers: { Authorization: `Bearer ${token}` }, timeout: 25000 }
      );
      const pollJson = JSON.parse(pollResp.responseText || "{}");
      const pData = pollJson.data || pollJson;
      const list = pData.extract_result || [];
      const item = list[0] || {};
      const state = item.state || pData.state || "pending";

      if (state === "done") {
        zipUrl = item.full_zip_url || item.zip_url || "";
        if (!zipUrl) {
          throw new Error("MinerU 解析完成但未返回结果压缩包链接。");
        }
        break;
      }
      if (state === "failed" || state === "error") {
        throw new Error(`MinerU 云端解析失败：${item.err_msg || JSON.stringify(item)}`);
      }
      const prog = item.extract_progress;
      if (prog && prog.total_pages) {
        const pct = Math.min(55, 30 + Math.round((prog.extracted_pages / prog.total_pages) * 25));
        onProgress?.(pct, `MinerU 云端解析中 (${prog.extracted_pages}/${prog.total_pages} 页)...`);
      } else {
        onProgress?.(Math.min(50, 30 + attempt), `MinerU 云端解析中（状态：${state}）...`);
      }
    }

    if (!zipUrl) {
      throw new Error("MinerU 云端解析超时，请稍后重试或切换到本地后端模式。");
    }

    // Step 4: Download result zip and extract Markdown + images
    onProgress?.(58, "正在下载 MinerU 解析结果（Markdown 与插图）...");
    const zipResp = await _fetch(zipUrl);
    if (!zipResp.ok) {
      throw new Error(`下载 MinerU 解析结果失败 (HTTP ${zipResp.status})`);
    }
    const zipBuf = new Uint8Array(await zipResp.arrayBuffer());
    const tmpDir = makeTempDir("zbr_mineru");
    const zipPath = joinPath(tmpDir.path, "result.zip");
    await IOUtils.write(zipPath, zipBuf);

    const zipFile = Components.classes["@mozilla.org/file/local;1"]
      .createInstance(Components.interfaces.nsIFile);
    zipFile.initWithPath(zipPath);

    try {
      return extractZip(zipFile);
    } finally {
      try {
        tmpDir.remove(true);
      } catch (e) {}
    }
  }

  return { parsePdf };
})();
