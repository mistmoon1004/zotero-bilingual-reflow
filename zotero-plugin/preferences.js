/* Zotero Bilingual Reflow - Preferences Script */

(function () {
  const PREF_PREFIX = "extensions.zotero-bilingual-reflow.";
  const MANUAL_MODEL_VALUE = "__manual__";

  const LLM_PRESETS = {
    deepseek: {
      apiBase: "https://api.deepseek.com/v1",
      models: ["deepseek-chat", "deepseek-reasoner"],
    },
    openai: {
      apiBase: "https://api.openai.com/v1",
      models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
    },
    siliconflow: {
      apiBase: "https://api.siliconflow.cn/v1",
      models: ["Qwen/Qwen2.5-7B-Instruct", "Qwen/Qwen2.5-72B-Instruct", "deepseek-ai/DeepSeek-V3"],
    },
    zhipu: {
      apiBase: "https://open.bigmodel.cn/api/paas/v4",
      models: ["glm-4-flash", "glm-4-plus", "glm-4-air"],
    },
    ollama: {
      apiBase: "http://127.0.0.1:11434/v1",
      models: ["qwen2.5:7b", "qwen2.5:14b", "llama3.1:8b"],
    },
  };

  const FIELDS = [
    { id: "zbr-mode", key: "mode", type: "menulist", def: "cloud" },
    { id: "zbr-mineruApiToken", key: "mineruApiToken", type: "string", def: "" },
    { id: "zbr-mineruApiBase", key: "mineruApiBase", type: "string", def: "https://mineru.net" },
    { id: "zbr-mineruModelVersion", key: "mineruModelVersion", type: "menulist", def: "vlm" },
    { id: "zbr-mineruIsOcr", key: "mineruIsOcr", type: "bool", def: false },
    { id: "zbr-serverUrl", key: "serverUrl", type: "string", def: "http://127.0.0.1:8895" },
    { id: "zbr-autoLaunch", key: "autoLaunch", type: "bool", def: true },
    { id: "zbr-pythonPath", key: "pythonPath", type: "string", def: "" },
    { id: "zbr-serverScriptPath", key: "serverScriptPath", type: "string", def: "" },
    { id: "zbr-mineruPath", key: "mineruPath", type: "string", def: "" },
    { id: "zbr-mineruTier", key: "mineruTier", type: "menulist", def: "flash" },
    { id: "zbr-translator", key: "translator", type: "menulist", def: "bing" },
    { id: "zbr-llmApiBase", key: "llmApiBase", type: "string", def: "https://api.deepseek.com/v1" },
    { id: "zbr-llmApiKey", key: "llmApiKey", type: "string", def: "" },
    { id: "zbr-llmModel", key: "llmModel", type: "string", def: "deepseek-chat" },
    { id: "zbr-customPrompt", key: "customPrompt", type: "string", def: "" },
    { id: "zbr-targetLang", key: "targetLang", type: "string", def: "zh-CN" },
    { id: "zbr-outputFormat", key: "outputFormat", type: "menulist", def: "pdf" },
    { id: "zbr-fontSize", key: "fontSize", type: "int", def: 16 },
    { id: "zbr-browserPath", key: "browserPath", type: "string", def: "" },
    { id: "zbr-renameToZh", key: "renameToZh", type: "bool", def: false },
  ];

  function getPref(key, def) {
    const val = Zotero.Prefs.get(PREF_PREFIX + key, true);
    return val === undefined ? def : val;
  }

  function setPref(key, val) {
    Zotero.Prefs.set(PREF_PREFIX + key, val, true);
  }

  function populateModelMenu(models, selectedModel) {
    const selectEl = document.getElementById("zbr-llmModelSelect");
    const popupEl = document.getElementById("zbr-llmModelPopup");
    const manualInput = document.getElementById("zbr-llmModel");
    if (!selectEl || !popupEl) return;

    while (popupEl.firstChild) {
      popupEl.removeChild(popupEl.firstChild);
    }

    const unique = Array.from(new Set((models || []).filter(Boolean)));
    const cur = (selectedModel || "").trim();
    if (cur && !unique.includes(cur)) {
      unique.unshift(cur);
    }

    for (const m of unique) {
      const mi = document.createXULElement("menuitem");
      mi.setAttribute("value", m);
      mi.setAttribute("label", m);
      popupEl.appendChild(mi);
    }

    const manualItem = document.createXULElement("menuitem");
    manualItem.setAttribute("value", MANUAL_MODEL_VALUE);
    manualItem.setAttribute("label", "手动输入模型名...");
    popupEl.appendChild(manualItem);

    if (cur && unique.includes(cur)) {
      selectEl.value = cur;
      if (manualInput) manualInput.value = cur;
    } else if (unique.length > 0) {
      selectEl.value = unique[0];
      if (manualInput) manualInput.value = unique[0];
      setPref("llmModel", unique[0]);
    } else {
      selectEl.value = MANUAL_MODEL_VALUE;
    }
    updateManualModelVisibility();
  }

  function updateManualModelVisibility() {
    const selectEl = document.getElementById("zbr-llmModelSelect");
    const customRow = document.getElementById("zbr-llm-custom-model-row");
    if (!selectEl || !customRow) return;
    customRow.classList.toggle("zbr-hidden", selectEl.value !== MANUAL_MODEL_VALUE);
  }

  function applyPreset(engineValue, preserveExistingModel) {
    const preset = LLM_PRESETS[engineValue];
    const baseEl = document.getElementById("zbr-llmApiBase");
    const modelInput = document.getElementById("zbr-llmModel");
    if (!baseEl) return;

    if (preset) {
      baseEl.value = preset.apiBase;
      baseEl.readOnly = true;
      setPref("llmApiBase", preset.apiBase);
      const savedModel = preserveExistingModel ? String(getPref("llmModel", "") || "").trim() : "";
      const chosen = savedModel && preset.models.includes(savedModel) ? savedModel : preset.models[0];
      populateModelMenu(preset.models, chosen);
      setPref("llmModel", chosen);
    } else if (engineValue === "custom") {
      baseEl.readOnly = false;
      const knownBases = Object.values(LLM_PRESETS).map((p) => p.apiBase);
      if (!preserveExistingModel && knownBases.includes(baseEl.value.trim())) {
        baseEl.value = "";
        setPref("llmApiBase", "");
      }
      const curModel = preserveExistingModel ? String(getPref("llmModel", "") || "").trim() : "";
      populateModelMenu(curModel ? [curModel] : [], curModel);
      if (!curModel && modelInput) {
        modelInput.value = "";
        setPref("llmModel", "");
      }
    }
  }

  function updateVisibility() {
    const mode = document.getElementById("zbr-mode")?.value || "cloud";
    document.getElementById("zbr-cloud-section")?.classList.toggle("zbr-hidden", mode !== "cloud");
    document.getElementById("zbr-local-section")?.classList.toggle("zbr-hidden", mode !== "local");

    const engine = document.getElementById("zbr-translator")?.value || "bing";
    document.getElementById("zbr-llm-section")?.classList.toggle("zbr-hidden", engine === "bing");

    const baseEl = document.getElementById("zbr-llmApiBase");
    if (baseEl) {
      baseEl.readOnly = engine !== "custom";
    }
    updateManualModelVisibility();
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
    const selectEl = document.getElementById("zbr-llmModelSelect");
    const manualEl = document.getElementById("zbr-llmModel");
    if (selectEl) {
      const val = selectEl.value === MANUAL_MODEL_VALUE ? String(manualEl?.value || "").trim() : String(selectEl.value || "").trim();
      setPref("llmModel", val);
    }
  }

  async function fetchModels(statusEl) {
    saveAllFields();
    const apiBase = String(getPref("llmApiBase", "") || "").replace(/\/+$/, "");
    const apiKey = String(getPref("llmApiKey", "") || "").trim();
    if (!apiBase) {
      statusEl.textContent = "请先填写 API 地址";
      return;
    }
    statusEl.textContent = "正在获取模型列表...";
    try {
      const headers = {};
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const resp = await Zotero.HTTP.request("GET", `${apiBase}/models`, {
        headers,
        timeout: 15000,
        successCodes: false,
      });
      if (resp.status < 200 || resp.status >= 300) {
        statusEl.textContent = `✗ 获取模型失败 (HTTP ${resp.status})`;
        return;
      }
      const data = JSON.parse(resp.responseText || "{}");
      const rawList = Array.isArray(data.data) ? data.data : Array.isArray(data.models) ? data.models : [];
      const ids = rawList
        .map((m) => (typeof m === "string" ? m : m?.id || m?.name || ""))
        .filter(Boolean)
        .sort();
      if (!ids.length) {
        statusEl.textContent = "✗ 未返回可用模型";
        return;
      }
      const curModel = String(getPref("llmModel", "") || "").trim();
      const target = ids.includes(curModel) ? curModel : ids[0];
      populateModelMenu(ids, target);
      setPref("llmModel", target);
      statusEl.textContent = `✓ 已获取 ${ids.length} 个模型`;
    } catch (e) {
      statusEl.textContent = `✗ 获取失败：${e.message || e}`;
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
          statusEl.textContent = "✓ 连接正常";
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
    const engine = String(getPref("translator", "bing") || "bing").toLowerCase();
    statusEl.textContent = "测试中...";

    try {
      if (engine === "bing") {
        const url = "https://edge.microsoft.com/translate/translatetext?from=zh-CHS&to=en&isEnterpriseClient=false";
        const resp = await Zotero.HTTP.request("POST", url, {
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/113.0.0.0 Safari/537.36 Edg/113.0.1774.42",
          },
          body: JSON.stringify(["你好"]),
          timeout: 12000,
        });
        const data = JSON.parse(resp.responseText || "[]");
        const out = data?.[0]?.translations?.[0]?.text || "";
        statusEl.textContent = out ? `✓ 测试通过（你好 → ${out.trim().slice(0, 24)}）` : "✗ Bing 无返回";
      } else {
        const apiBase = String(getPref("llmApiBase", "") || "").replace(/\/+$/, "");
        const apiKey = String(getPref("llmApiKey", "") || "").trim();
        const model = String(getPref("llmModel", "") || "").trim();
        if (!apiBase || !model) {
          statusEl.textContent = "请先填写 API 地址并选择模型";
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
              { role: "system", content: "Translate the user's text into English. Output only the translation." },
              { role: "user", content: "你好" },
            ],
          }),
          timeout: 20000,
          successCodes: false,
        });
        if (resp.status >= 200 && resp.status < 300) {
          const data = JSON.parse(resp.responseText || "{}");
          const out = data?.choices?.[0]?.message?.content?.trim() || "";
          statusEl.textContent = out ? `✓ 测试通过（你好 → ${out.slice(0, 24)}）` : "✓ 连接正常";
        } else {
          statusEl.textContent = `✗ 请求失败 (HTTP ${resp.status})`;
        }
      }
    } catch (e) {
      statusEl.textContent = `✗ 连接失败：${e.message || e}`;
    }
  }

  function init() {
    const root = document.getElementById("zbr-prefs-root");
    if (!root || root.dataset.zbrInit === "1") return;
    root.dataset.zbrInit = "1";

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
          if (f.key === "translator") applyPreset(chosen, false);
          if (f.key === "mode" || f.key === "translator") updateVisibility();
        });
      } else {
        el.value = val == null ? "" : String(val);
        el.addEventListener("input", () => setPref(f.key, el.value.trim()));
      }
    }

    // Initialize model dropdown for current translator
    const curEngine = String(getPref("translator", "bing") || "bing");
    if (curEngine !== "bing") {
      applyPreset(curEngine, true);
    }

    const modelSelect = document.getElementById("zbr-llmModelSelect");
    const manualModelInput = document.getElementById("zbr-llmModel");
    if (modelSelect) {
      modelSelect.addEventListener("command", () => {
        if (modelSelect.value !== MANUAL_MODEL_VALUE) {
          if (manualModelInput) manualModelInput.value = modelSelect.value;
          setPref("llmModel", modelSelect.value);
        }
        updateManualModelVisibility();
      });
    }

    updateVisibility();

    const advToggle = document.getElementById("zbr-adv-toggle");
    const advSection = document.getElementById("zbr-adv-section");
    if (advToggle && advSection) {
      advToggle.addEventListener("click", () => {
        const hidden = advSection.classList.toggle("zbr-hidden");
        advToggle.textContent = hidden ? "▶ 高级设置（通常无需修改）" : "▼ 高级设置";
      });
    }

    const getTokenBtn = document.getElementById("zbr-getTokenBtn");
    if (getTokenBtn) {
      getTokenBtn.addEventListener("command", () => {
        Zotero.launchURL("https://mineru.net/apiManage/token");
      });
    }

    const transStatus = document.getElementById("zbr-transStatus");
    const fetchModelsBtn = document.getElementById("zbr-fetchModelsBtn");
    if (fetchModelsBtn && transStatus) {
      fetchModelsBtn.addEventListener("command", () => fetchModels(transStatus));
    }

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
    if (testTransBtn && transStatus) {
      testTransBtn.addEventListener("command", () => testTranslation(transStatus));
    }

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
