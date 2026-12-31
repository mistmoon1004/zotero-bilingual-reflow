/* Zotero Bilingual Reflow - Fast Batch/Concurrent Translator (Bing Batch + OpenAI-Compatible LLM) */

var ZBRTranslator = (function () {
  const EDGE_UA =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/113.0.0.0 Safari/537.36 Edg/113.0.1774.42";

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

  function toBingLang(lang) {
    const l = String(lang || "zh-CN").trim().toLowerCase();
    if (l === "zh-cn" || l === "zh" || l === "zh-hans" || l === "zh-chs") return "zh-CHS";
    if (l === "zh-tw" || l === "zh-hant" || l === "zh-cht") return "zh-CHT";
    return lang || "zh-CHS";
  }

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
      this.provider = (opts.translator || "bing").toLowerCase();
      this.apiBase = (opts.llmApiBase || "https://api.deepseek.com/v1").replace(/\/+$/, "");
      this.apiKey = (opts.llmApiKey || "").trim();
      this.model = (opts.llmModel || "deepseek-chat").trim();
      this.targetLang = (opts.targetLang || "zh-CN").trim();
      this.customPrompt = (opts.customPrompt || "").trim();
      this.concurrency = Math.max(1, Math.min(8, Number(opts.concurrency || 4) || 4));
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

    _matchAcademicHeading(text) {
      const trimmed = (text || "").trim();
      const withoutNum = trimmed.replace(/^\d+(?:\.\d+)*\.?\s+/, "").trim();
      const lower = withoutNum.toLowerCase();
      if (this.targetLang.toLowerCase().startsWith("zh") && ACADEMIC_HEADING_ZH[lower]) {
        const prefix = trimmed.slice(0, trimmed.length - withoutNum.length);
        return `${prefix}${ACADEMIC_HEADING_ZH[lower]}`;
      }
      return null;
    }

    _cacheKey(protectedText) {
      const isLlm = this.provider && this.provider !== "bing";
      return simpleHash(`${this.provider}|${isLlm ? this.model : ""}|${this.targetLang}|${protectedText}`);
    }

    async translateHeading(text) {
      const hit = this._matchAcademicHeading(text);
      if (hit) return hit;
      return this.translateWithMath(text);
    }

    async translateWithMath(text) {
      const trimmed = (text || "").trim();
      if (!trimmed) return "";
      const { protectedText, store } = protectInlineMath(trimmed);
      const key = this._cacheKey(protectedText);

      let zhProt = this.cache[key] || "";
      if (!zhProt) {
        const isLlm = this.provider && this.provider !== "bing";
        if (isLlm) {
          zhProt = await this._translateOpenAI(protectedText);
        }
        if (!zhProt) {
          zhProt = await this._translateBingSingle(protectedText);
        }
        zhProt = cleanTranslatedText(zhProt);
        if (zhProt) {
          this.cache[key] = zhProt;
        }
      }
      return zhProt ? restoreInlineMath(zhProt, store) : "";
    }

    /**
     * Fast batch/concurrent translation for an array of blocks ({ kind, text }).
     * - Bing: sends up to 12 segments (~3800 chars) per HTTP POST request (5-10x faster)
     * - LLM: runs up to `this.concurrency` parallel requests with retry
     */
    async translateBlocks(blocks, onProgress) {
      const total = blocks.length;
      if (!total) return;
      let done = 0;
      const pending = [];

      for (const blk of blocks) {
        if (blk.kind === "heading") {
          const hit = this._matchAcademicHeading(blk.text);
          if (hit) {
            blk.zh = hit;
            done++;
            continue;
          }
        }
        const trimmed = (blk.text || "").trim();
        if (!trimmed) {
          blk.zh = "";
          done++;
          continue;
        }
        const { protectedText, store } = protectInlineMath(trimmed);
        const key = this._cacheKey(protectedText);
        if (this.cache[key]) {
          blk.zh = restoreInlineMath(this.cache[key], store);
          done++;
          continue;
        }
        pending.push({ blk, protectedText, store, key });
      }

      onProgress?.(done, total);
      if (!pending.length) return;

      const isLlm = this.provider && this.provider !== "bing";
      if (!isLlm) {
        // Group into Bing batches (max 12 items and 3800 chars per request)
        const batches = [];
        let cur = [];
        let curChars = 0;
        for (const job of pending) {
          const len = job.protectedText.length;
          if (cur.length >= 12 || (cur.length > 0 && curChars + len > 3800)) {
            batches.push(cur);
            cur = [];
            curChars = 0;
          }
          cur.push(job);
          curChars += len;
        }
        if (cur.length) batches.push(cur);

        for (const batch of batches) {
          const results = await this._translateBingArray(batch.map((j) => j.protectedText));
          if (results && results.length === batch.length) {
            for (let i = 0; i < batch.length; i++) {
              const zhProt = cleanTranslatedText(results[i]);
              if (zhProt) {
                this.cache[batch[i].key] = zhProt;
                batch[i].blk.zh = restoreInlineMath(zhProt, batch[i].store);
              } else {
                batch[i].blk.zh = "";
              }
              done++;
            }
          } else {
            // Safe per-item fallback if a batch fails
            for (const job of batch) {
              const zhProt = cleanTranslatedText(await this._translateBingSingle(job.protectedText));
              if (zhProt) {
                this.cache[job.key] = zhProt;
                job.blk.zh = restoreInlineMath(zhProt, job.store);
              } else {
                job.blk.zh = "";
              }
              done++;
            }
          }
          onProgress?.(done, total);
        }
      } else {
        // Concurrent worker pool for LLM APIs
        let cursor = 0;
        const workerCount = Math.min(this.concurrency, pending.length);
        const workers = [];
        for (let w = 0; w < workerCount; w++) {
          workers.push(
            (async () => {
              while (cursor < pending.length) {
                const job = pending[cursor++];
                let zhProt = await this._translateOpenAI(job.protectedText);
                if (!zhProt) {
                  // Retry once on transient error, then fall back to Bing
                  await new Promise((r) => setTimeout(r, 800));
                  zhProt = await this._translateOpenAI(job.protectedText);
                }
                if (!zhProt) {
                  zhProt = await this._translateBingSingle(job.protectedText);
                }
                zhProt = cleanTranslatedText(zhProt);
                if (zhProt) {
                  this.cache[job.key] = zhProt;
                  job.blk.zh = restoreInlineMath(zhProt, job.store);
                } else {
                  job.blk.zh = "";
                }
                done++;
                onProgress?.(done, total);
              }
            })()
          );
        }
        await Promise.all(workers);
      }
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
        if (typeof Zotero !== "undefined" && Zotero.debug) {
          Zotero.debug(`[BilingualReflow] OpenAI translate warn: ${e}`);
        }
        return "";
      }
    }

    async _translateBingArray(texts) {
      try {
        const to = encodeURIComponent(toBingLang(this.targetLang));
        const url = `https://edge.microsoft.com/translate/translatetext?from=&to=${to}&isEnterpriseClient=false`;
        const resp = await Zotero.HTTP.request("POST", url, {
          headers: {
            "Content-Type": "application/json",
            "User-Agent": EDGE_UA,
          },
          body: JSON.stringify(texts),
          timeout: 25000,
        });
        const data = JSON.parse(resp.responseText || "[]");
        if (Array.isArray(data) && data.length === texts.length) {
          return data.map((item) => item?.translations?.[0]?.text || "");
        }
      } catch (e) {
        if (typeof Zotero !== "undefined" && Zotero.debug) {
          Zotero.debug(`[BilingualReflow] Bing batch warn: ${e}`);
        }
      }
      return null;
    }

    async _translateBingSingle(text) {
      const res = await this._translateBingArray([text]);
      return res && res[0] ? String(res[0]).trim() : "";
    }
  }

  return { Translator, protectInlineMath, restoreInlineMath, cleanTranslatedText, toBingLang };
})();
