/* Zotero Bilingual Reflow - Pluggable Pure-JS Translator with Formula Protection */

var ZBRTranslator = (function () {
  const ACADEMIC_HEADING_ZH = {
    abstract: "摘要",
    introduction: "引言",
    "related work": "相关工作",
    background: "研究背景",
    method: "方法",
    methods: "方法",
    methodology: "方法论",
    experiments: "实验",
    results: "实验结果",
    discussion: "讨论",
    conclusion: "结论",
    conclusions: "结论",
    acknowledgments: "致谢",
    acknowledgements: "致谢",
    references: "参考文献",
    highlights: "研究亮点",
  };

  function protectInlineMath(text) {
    const store = {};
    let idx = 0;
    const repl = (match) => {
      const key = `XMATH${idx++}X`;
      store[key] = match;
      return key;
    };
    let protectedText = text.replace(/(?<!\$)\$(?!\$)([^$\n]+?)(?<!\$)\$(?!\$)/g, repl);
    protectedText = protectedText.replace(/\\\((.+?)\\\)/g, repl);
    return { protectedText, store };
  }

  function restoreInlineMath(text, store) {
    let out = text;
    for (const [key, val] of Object.entries(store)) {
      const re = new RegExp(key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
      out = out.replace(re, () => ` ${val} `);
    }
    out = out.replace(/\s+([，。；：、！？）])/g, "$1");
    out = out.replace(/([（])\s+/g, "$1");
    return out.replace(/\s{2,}/g, " ").trim();
  }

  function cleanTranslatedText(raw) {
    return String(raw || "")
      .replace(/<\/?g(?:\s+[^>]*)?>/gi, "")
      .replace(/\s*\n\s*/g, "")
      .trim();
  }

  function simpleHash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }

  class Translator {
    constructor(opts) {
      this.provider = (opts.translator || "google").toLowerCase();
      this.apiBase = (opts.llmApiBase || "https://api.deepseek.com/v1").replace(/\/+$/, "");
      this.apiKey = (opts.llmApiKey || "").trim();
      this.model = (opts.llmModel || "deepseek-chat").trim();
      this.targetLang = (opts.targetLang || "zh-CN").trim();
      this.customPrompt = (opts.customPrompt || "").trim();
      this.cache = {};
      this.cachePath = null;
    }

    async loadCache() {
      try {
        if (typeof Zotero !== "undefined" && Zotero.DataDirectory && Zotero.DataDirectory.dir) {
          this.cachePath = PathUtils.join(Zotero.DataDirectory.dir, "zotero-bilingual-reflow-cache.json");
          if (await IOUtils.exists(this.cachePath)) {
            const txt = await IOUtils.readUTF8(this.cachePath);
            this.cache = JSON.parse(txt || "{}");
          }
        }
      } catch (e) {
        this.cache = {};
      }
    }

    async saveCache() {
      if (!this.cachePath) return;
      try {
        await IOUtils.writeUTF8(this.cachePath, JSON.stringify(this.cache));
      } catch (e) {}
    }

    async translateHeading(text) {
      const trimmed = text.trim();
      const withoutNum = trimmed.replace(/^\d+(?:\.\d+)*\.?\s+/, "").trim();
      const lower = withoutNum.toLowerCase();
      if (this.targetLang.toLowerCase().startsWith("zh") && ACADEMIC_HEADING_ZH[lower]) {
        const prefix = trimmed.slice(0, trimmed.length - withoutNum.length);
        return `${prefix}${ACADEMIC_HEADING_ZH[lower]}`;
      }
      return this.translateWithMath(trimmed);
    }

    async translateWithMath(text) {
      const trimmed = (text || "").trim();
      if (!trimmed) return "";
      const { protectedText, store } = protectInlineMath(trimmed);
      const isLlm = this.provider && this.provider !== "google";
      const key = simpleHash(`${this.provider}|${isLlm ? this.model : ""}|${this.targetLang}|${protectedText}`);

      let zhProt = this.cache[key] || "";
      if (!zhProt) {
        if (isLlm) {
          zhProt = await this._translateOpenAI(protectedText);
        }
        if (!zhProt) {
          zhProt = await this._translateGoogle(protectedText);
        }
        if (!zhProt) {
          zhProt = await this._translateMyMemory(protectedText);
        }
        zhProt = cleanTranslatedText(zhProt);
        if (zhProt) {
          this.cache[key] = zhProt;
        }
      }
      return zhProt ? restoreInlineMath(zhProt, store) : "";
    }

    async _translateOpenAI(text) {
      if (!this.apiBase) return "";
      try {
        const headers = { "Content-Type": "application/json" };
        if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;
        const langLabel = this.targetLang.toLowerCase().startsWith("zh") ? "Simplified Chinese" : this.targetLang;
        const systemPrompt =
          this.customPrompt ||
          `You are an expert academic paper translator. Translate the user's text into accurate, fluent ${langLabel}. Keep all placeholders like XMATH0X, citations, and inline HTML tags (<sub>, <sup>) completely intact. Output ONLY the translation.`;

        const resp = await Zotero.HTTP.request("POST", `${this.apiBase}/chat/completions`, {
          headers,
          body: JSON.stringify({
            model: this.model,
            temperature: 0.1,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: text },
            ],
          }),
          timeout: 45000,
        });
        const data = JSON.parse(resp.responseText || "{}");
        return data?.choices?.[0]?.message?.content?.trim() || "";
      } catch (e) {
        Zotero.debug(`[BilingualReflow] OpenAI translate warn: ${e}`);
        return "";
      }
    }

    async _translateGoogle(text) {
      try {
        const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${encodeURIComponent(this.targetLang)}&q=${encodeURIComponent(text)}`;
        const resp = await Zotero.HTTP.request("GET", url, { timeout: 15000 });
        const data = JSON.parse(resp.responseText || "[]");
        if (Array.isArray(data) && data.length) {
          if (typeof data[0] === "string") return data.join("").trim();
          if (Array.isArray(data[0])) return data.map((x) => (x && x[0] ? String(x[0]) : "")).join("").trim();
        }
      } catch (e) {
        Zotero.debug(`[BilingualReflow] Google translate warn: ${e}`);
      }
      return "";
    }

    async _translateMyMemory(text) {
      try {
        const sentences = text.split(/(?<=[.!?])\s+/);
        const chunks = [];
        let cur = "";
        for (const s of sentences) {
          if (cur.length + s.length + 1 <= 440) {
            cur = `${cur} ${s}`.trim();
          } else {
            if (cur) chunks.push(cur);
            cur = s.slice(0, 440);
          }
        }
        if (cur) chunks.push(cur);
        const out = [];
        for (const ch of chunks) {
          const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(ch)}&langpair=${encodeURIComponent(`en|${this.targetLang}`)}`;
          const resp = await Zotero.HTTP.request("GET", url, { timeout: 15000 });
          const data = JSON.parse(resp.responseText || "{}");
          const tr = data?.responseData?.translatedText?.trim();
          if (tr) out.push(tr);
        }
        return out.join("").trim();
      } catch (e) {
        return "";
      }
    }
  }

  return { Translator, protectInlineMath, restoreInlineMath, cleanTranslatedText };
})();
