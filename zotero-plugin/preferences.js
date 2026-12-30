/* Zotero Bilingual Reflow - Preferences Script (Minimalist UI + Full Test Connection) */

(function () {
  const PREF_PREFIX = "extensions.zotero-bilingual-reflow.";

  const LLM_PRESETS = {
    deepseek: { apiBase: "https://api.deepseek.com/v1", model: "deepseek-chat" },
    openai: { apiBase: "https://api.openai.com/v1", model: "gpt-4o-mini" },
    siliconflow: { apiBase: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen2.5-7B-Instruct" },
    zhipu: { apiBase: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash" },
    ollama: { apiBase: "http://127.0.0.1:11434/v1", model: "qwen2.5:7b" },
  };

  const FIELDS = [
    { id: "zbr-mode", key: "mode", type: "menulist", def: "cloud" },
    { id: "zbr-mineruApiToken", key: "mineruApiToken", type: "string", def: "" },
    { id: "zbr-mineruApiBase", key: "mineruApiBase", type: "string", def: "https://mineru.net" },
    { id: "zbr-mineruModelVersion", key: "mineruModelVersion", type: "menulist", def: "vlm" },
    { id: "zbr-mineruIsOcr", key: "mineruIsOcr", type: "bool", def: false },
    { id: "zbr-serverUrl", key: "serverUrl", type: "string", def: "http://127.0.0.1:8895" },
    { id: "zbr-autoLaunch", key: "autoLaunch", type: "bool", def: false },
    { id: "zbr-pythonPath", key: "pythonPath", type: "string", def: "" },
    { id: "zbr-serverScriptPath", key: "serverScriptPath", type: "string", def: "" },
    { id: "zbr-mineruPath", key: "mineruPath", type: "string", def: "" },
    { id: "zbr-mineruTier", key: "mineruTier", type: "menulist", def: "flash" },
    { id: "zbr-translator", key: "translator", type: "menulist", def: "google" },
    { id: "zbr-llmApiBase", key: "llmApiBase", type: "string", def: "https://api.deepseek.com/v1" },
    { id: "zbr-llmApiKey", key: "llmApiKey", type: "string", def: "" },
    { id: "zbr-llmModel", key: "llmModel", type: "string", def: "deepseek-chat" },
    { id: "zbr-customPrompt", key: "customPrompt", type: "string", def: "" },
    { id: "zbr-targetLang", key: "targetLang", type: "string", def: "zh-CN" },
    { id: "zbr-outputFormat", key: "outputFormat", type: "menulist", def: "pdf" },
    { id: "zbr-fontSize", key: "fontSize", type: "int", def: 17 },
    { id: "zbr-browserPath", key: "browserPath", type: "string", def: "" },
    { id: "zbr-renameToZh", key: "renameToZh", type: "bool", def: true },
  ];

  let initialized = false;

  function getPref(key, def) {
    const val = Zotero.Prefs.get(PREF_PREFIX + key, true);
    return val === undefined ? def : val;
  }

  function setPref(key, val) {
    Zotero.Prefs.set(PREF_PREFIX + key, val, true);
  }

  function applyPreset(engineValue) {
    const preset = LLM_PRESETS[engineValue];
    const baseEl = document.getElementById("zbr-llmApiBase");
    const modelEl = document.getElementById("zbr-llmModel");
    if (!baseEl || !modelEl) return;

    if (preset) {
      baseEl.value = preset.apiBase;
      modelEl.value = preset.model;
      setPref("llmApiBase", preset.apiBase);
      setPref("llmModel", preset.model);
    } else if (engineValue === "custom") {
      const knownBases = Object.values(LLM_PRESETS).map((p) => p.apiBase);
      if (knownBases.includes(baseEl.value.trim())) {
        baseEl.value = "";
        modelEl.value = "";
        setPref("llmApiBase", "");
        setPref("llmModel", "");
      }
    }
  }

  function updateVisibility() {
    const mode = document.getElementById("zbr-mode")?.value || "cloud";
    document.getElementById("zbr-cloud-section")?.classList.toggle("zbr-hidden", mode !== "cloud");
    document.getElementById("zbr-local-section")?.classList.toggle("zbr-hidden", mode !== "local");

    const engine = document.getElementById("zbr-translator")?.value || "google";
    const isGoogle = engine === "google";
    const isCustom = engine === "custom";
    document.getElementById("zbr-llm-section")?.classList.toggle("zbr-hidden", isGoogle);
    // For built-in presets, hide URL/Model clutter unless user picks "custom" (still auto-filled & editable in custom)
    document.getElementById("zbr-llm-url-row")?.classList.toggle("zbr-hidden", !isCustom);
    document.getElementById("zbr-llm-model-row")?.classList.toggle("zbr-hidden", !isCustom);
  }

  function saveAllFields() {
    for (const f of FIELDS) {
      const el = document.getElementById(f.id);
      if (!el) continue;
      if (f.type === "bool") {
        setPref(f.key, Boolean(el.checked));
      } else if (f.type === "int") {
        const n = parseInt(el.value, 10);
        setPref(f.key, Number.isNaN(n) ? f.def : n);
      } else if (f.type === "menulist") {
        setPref(f.key, String(el.value || f.def));
      } else {
        setPref(f.key, String(el.value || "").trim());
      }
    }
  }

  async function testMinerUCloud(statusEl) {
    saveAllFields();
    const token = String(getPref("mineruApiToken", "") || "").trim();
    const baseUrl = String(getPref("mineruApiBase", "https://mineru.net") || "https://mineru.net").replace(/\/+$/, "");
    if (!token) {
      statusEl.textContent = "请先填写 MinerU Token";
      return;
    }
    statusEl.textContent = "测试中...";
    try {
      const resp = await Zotero.HTTP.request("GET", `${baseUrl}/api/v4/extract-results/batch/ping_check`, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 12000,
        successCodes: false,
      });
      if (resp.status === 401 || resp.status === 403) {
        statusEl.textContent = `✗ Token 无效或已过期 (HTTP ${resp.status})`;
      } else if (resp.status >= 200 && resp.status < 500) {
        const body = String(resp.responseText || "");
        if (/unauthorized|invalid token|token.*expired/i.test(body)) {
          statusEl.textContent = "✗ Token 无效或已过期";
        } else {
          statusEl.textContent = "✓ MinerU 云端连接正常";
        }
      } else {
        statusEl.textContent = `✗ 服务异常 (HTTP ${resp.status})`;
      }
    } catch (e) {
      statusEl.textContent = `✗ 无法连接 ${baseUrl}`;
    }
  }

  async function testLocalServer(statusEl) {
    saveAllFields();
    const url = String(getPref("serverUrl", "http://127.0.0.1:8895") || "http://127.0.0.1:8895").replace(/\/+$/, "");
    statusEl.textContent = "测试中...";
    try {
      const resp = await Zotero.HTTP.request("GET", `${url}/health`, { timeout: 3000 });
      const data = JSON.parse(resp.responseText || "{}");
      if (resp.status === 200 && data.ok) {
        statusEl.textContent = `✓ 连接成功（MinerU: ${data.mineru_found ? "就绪" : "未找到"}，浏览器: ${data.browser_found ? "就绪" : "未找到"}）`;
      } else {
        statusEl.textContent = `✗ 返回异常 (${resp.status})`;
      }
    } catch (e) {
      statusEl.textContent = `✗ 无法连接 ${url}`;
    }
  }

  async function testTranslation(statusEl) {
    saveAllFields();
    const engine = String(getPref("translator", "google") || "google").toLowerCase();
    const targetLang = String(getPref("targetLang", "zh-CN") || "zh-CN").trim();
    statusEl.textContent = "测试中...";

    try {
      if (engine === "google") {
        const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=en&tl=${encodeURIComponent(targetLang)}&q=${encodeURIComponent("Attention is all you need.")}`;
        const resp = await Zotero.HTTP.request("GET", url, { timeout: 10000 });
        const data = JSON.parse(resp.responseText || "[]");
        const out = Array.isArray(data)
          ? (typeof data[0] === "string" ? data.join("") : data.map((x) => x?.[0] || "").join(""))
          : "";
        statusEl.textContent = out ? `✓ 翻译正常（${out.trim().slice(0, 24)}）` : "✗ Google 无返回";
      } else {
        const apiBase = String(getPref("llmApiBase", "") || "").replace(/\/+$/, "");
        const apiKey = String(getPref("llmApiKey", "") || "").trim();
        const model = String(getPref("llmModel", "") || "").trim();
        if (!apiBase || !model) {
          statusEl.textContent = "请先填写 API 地址与模型名";
          return;
        }
        const headers = { "Content-Type": "application/json" };
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
        const resp = await Zotero.HTTP.request("POST", `${apiBase}/chat/completions`, {
          headers,
          body: JSON.stringify({
            model,
            temperature: 0.1,
            max_tokens: 32,
            messages: [
              { role: "system", content: "Translate into Simplified Chinese. Output only the translation." },
              { role: "user", content: "Hello world." },
            ],
          }),
          timeout: 20000,
          successCodes: false,
        });
        if (resp.status >= 200 && resp.status < 300) {
          const data = JSON.parse(resp.responseText || "{}");
          const out = data?.choices?.[0]?.message?.content?.trim() || "";
          statusEl.textContent = out ? `✓ 连接正常（${out.slice(0, 24)}）` : "✓ 连接正常";
        } else {
          statusEl.textContent = `✗ 请求失败 (HTTP ${resp.status})`;
        }
      }
    } catch (e) {
      statusEl.textContent = `✗ 连接失败：${e.message || e}`;
    }
  }

  function init() {
    if (initialized) return;
    const root = document.getElementById("zbr-prefs-root");
    if (!root) return;
    initialized = true;

    for (const f of FIELDS) {
      const el = document.getElementById(f.id);
      if (!el) continue;
      const val = getPref(f.key, f.def);

      if (f.type === "bool") {
        el.checked = Boolean(val);
        el.addEventListener("change", () => setPref(f.key, el.checked));
      } else if (f.type === "int") {
        el.value = String(val ?? f.def);
        el.addEventListener("input", () => {
          const n = parseInt(el.value, 10);
          if (!Number.isNaN(n)) setPref(f.key, n);
        });
      } else if (f.type === "menulist") {
        el.value = String(val || f.def);
        el.addEventListener("command", () => {
          const chosen = String(el.value || f.def);
          setPref(f.key, chosen);
          if (f.key === "translator") applyPreset(chosen);
          if (f.key === "mode" || f.key === "translator") updateVisibility();
        });
      } else {
        el.value = val == null ? "" : String(val);
        el.addEventListener("input", () => setPref(f.key, el.value.trim()));
      }
    }

    updateVisibility();

    // Collapsible advanced section
    const advToggle = document.getElementById("zbr-adv-toggle");
    const advSection = document.getElementById("zbr-adv-section");
    if (advToggle && advSection) {
      advToggle.addEventListener("click", () => {
        const hidden = advSection.classList.toggle("zbr-hidden");
        advToggle.textContent = hidden ? "▶ 高级设置（通常无需修改）" : "▼ 高级设置";
      });
    }

    // Open MinerU token page directly
    const getTokenBtn = document.getElementById("zbr-getTokenBtn");
    if (getTokenBtn) {
      getTokenBtn.addEventListener("command", () => {
        Zotero.launchURL("https://mineru.net/apiManage/token");
      });
    }

    // Test buttons
    const testCloudBtn = document.getElementById("zbr-testCloudBtn");
    const cloudStatus = document.getElementById("zbr-cloudStatus");
    if (testCloudBtn && cloudStatus) {
      testCloudBtn.addEventListener("command", () => testMinerUCloud(cloudStatus));
    }

    const testLocalBtn = document.getElementById("zbr-testLocalBtn");
    const localStatus = document.getElementById("zbr-localStatus");
    if (testLocalBtn && localStatus) {
      testLocalBtn.addEventListener("command", () => testLocalServer(localStatus));
    }

    const testTransBtn = document.getElementById("zbr-testTransBtn");
    const transStatus = document.getElementById("zbr-transStatus");
    if (testTransBtn && transStatus) {
      testTransBtn.addEventListener("command", () => testTranslation(transStatus));
    }

    // Save button
    const saveBtn = document.getElementById("zbr-saveBtn");
    const saveStatus = document.getElementById("zbr-saveStatus");
    if (saveBtn) {
      saveBtn.addEventListener("command", () => {
        saveAllFields();
        if (saveStatus) {
          saveStatus.textContent = "✓ 已保存";
          setTimeout(() => {
            if (saveStatus.textContent === "✓ 已保存") saveStatus.textContent = "";
          }, 3000);
        }
      });
    }
  }

  window.ZBRPrefsInit = init;
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
