/* Zotero Bilingual Reflow - Preferences Pane Script */

(function () {
  const PREF_PREFIX = "extensions.zotero-bilingual-reflow.";
  const FIELDS = [
    { id: "zbr-mode", key: "mode", type: "string", def: "cloud" },
    { id: "zbr-mineruApiToken", key: "mineruApiToken", type: "string", def: "" },
    { id: "zbr-mineruApiBase", key: "mineruApiBase", type: "string", def: "https://mineru.net" },
    { id: "zbr-mineruModelVersion", key: "mineruModelVersion", type: "string", def: "vlm" },
    { id: "zbr-mineruIsOcr", key: "mineruIsOcr", type: "bool", def: false },
    { id: "zbr-serverUrl", key: "serverUrl", type: "string", def: "http://127.0.0.1:8895" },
    { id: "zbr-autoLaunch", key: "autoLaunch", type: "bool", def: false },
    { id: "zbr-pythonPath", key: "pythonPath", type: "string", def: "" },
    { id: "zbr-serverScriptPath", key: "serverScriptPath", type: "string", def: "" },
    { id: "zbr-mineruPath", key: "mineruPath", type: "string", def: "" },
    { id: "zbr-mineruTier", key: "mineruTier", type: "string", def: "flash" },
    { id: "zbr-translator", key: "translator", type: "string", def: "google" },
    { id: "zbr-llmApiBase", key: "llmApiBase", type: "string", def: "https://api.deepseek.com/v1" },
    { id: "zbr-llmApiKey", key: "llmApiKey", type: "string", def: "" },
    { id: "zbr-llmModel", key: "llmModel", type: "string", def: "deepseek-chat" },
    { id: "zbr-customPrompt", key: "customPrompt", type: "string", def: "" },
    { id: "zbr-targetLang", key: "targetLang", type: "string", def: "zh-CN" },
    { id: "zbr-outputFormat", key: "outputFormat", type: "string", def: "pdf" },
    { id: "zbr-fontSize", key: "fontSize", type: "int", def: 17 },
    { id: "zbr-browserPath", key: "browserPath", type: "string", def: "" },
    { id: "zbr-renameToZh", key: "renameToZh", type: "bool", def: true },
  ];

  function getPref(key, def) {
    const val = Zotero.Prefs.get(PREF_PREFIX + key, true);
    return val === undefined ? def : val;
  }

  function setPref(key, val) {
    Zotero.Prefs.set(PREF_PREFIX + key, val, true);
  }

  function updateVisibility() {
    const mode = document.getElementById("zbr-mode")?.value || "cloud";
    document.getElementById("zbr-cloud-section")?.classList.toggle("zbr-hidden", mode !== "cloud");
    document.getElementById("zbr-local-section")?.classList.toggle("zbr-hidden", mode !== "local");

    const engine = document.getElementById("zbr-translator")?.value || "google";
    document.getElementById("zbr-llm-section")?.classList.toggle("zbr-hidden", engine !== "openai");
  }

  function init() {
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
      } else {
        el.value = val == null ? "" : String(val);
        const evt = el.tagName.toLowerCase() === "select" ? "change" : "input";
        el.addEventListener(evt, () => {
          setPref(f.key, el.value.trim());
          if (f.key === "mode" || f.key === "translator") updateVisibility();
        });
      }
    }

    updateVisibility();

    const testBtn = document.getElementById("zbr-testBtn");
    const statusEl = document.getElementById("zbr-status");
    if (testBtn && statusEl) {
      testBtn.addEventListener("click", async () => {
        const url = (getPref("serverUrl", "http://127.0.0.1:8895") || "").replace(/\/+$/, "");
        statusEl.textContent = "Testing...";
        try {
          const resp = await Zotero.HTTP.request("GET", `${url}/health`, { timeout: 3000 });
          const data = JSON.parse(resp.responseText || "{}");
          if (resp.status === 200 && data.ok) {
            statusEl.textContent = `OK (MinerU: ${data.mineru_found ? "Found" : "Missing"}, Browser: ${data.browser_found ? "Found" : "Missing"})`;
          } else {
            statusEl.textContent = `Unexpected response (${resp.status})`;
          }
        } catch (e) {
          statusEl.textContent = `Cannot reach ${url} — start server.py first.`;
        }
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
