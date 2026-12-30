/* Zotero Bilingual Reflow - Preferences Pane Script (Native XUL Menulist + Presets + Save) */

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

  function applyPresetIfNeeded(engineValue) {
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
      // Clear preset URLs so user can type their own custom endpoint cleanly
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
    document.getElementById("zbr-llm-section")?.classList.toggle("zbr-hidden", engine === "google");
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
          if (f.key === "translator") {
            applyPresetIfNeeded(chosen);
          }
          if (f.key === "mode" || f.key === "translator") {
            updateVisibility();
          }
        });
      } else {
        el.value = val == null ? "" : String(val);
        el.addEventListener("input", () => setPref(f.key, el.value.trim()));
      }
    }

    updateVisibility();

    const saveBtn = document.getElementById("zbr-saveBtn");
    const saveStatus = document.getElementById("zbr-saveStatus");
    if (saveBtn) {
      saveBtn.addEventListener("command", () => {
        saveAllFields();
        if (saveStatus) {
          saveStatus.textContent = "✓ 配置已保存";
          setTimeout(() => {
            if (saveStatus.textContent === "✓ 配置已保存") saveStatus.textContent = "";
          }, 3000);
        }
      });
    }

    const testBtn = document.getElementById("zbr-testBtn");
    const statusEl = document.getElementById("zbr-status");
    if (testBtn && statusEl) {
      testBtn.addEventListener("command", async () => {
        saveAllFields();
        const url = (getPref("serverUrl", "http://127.0.0.1:8895") || "").replace(/\/+$/, "");
        statusEl.textContent = "测试连接中...";
        try {
          const resp = await Zotero.HTTP.request("GET", `${url}/health`, { timeout: 3000 });
          const data = JSON.parse(resp.responseText || "{}");
          if (resp.status === 200 && data.ok) {
            statusEl.textContent = `连接成功 (MinerU: ${data.mineru_found ? "已就绪" : "未找到"}, 浏览器: ${data.browser_found ? "已就绪" : "未找到"})`;
          } else {
            statusEl.textContent = `返回异常 (${resp.status})`;
          }
        } catch (e) {
          statusEl.textContent = `无法连接 ${url}，请确认 server.py 已启动`;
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
