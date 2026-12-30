<div align="center">

<img src="zotero-plugin/icon.svg" width="76" height="76" alt="Zotero Bilingual Reflow" />

<h2>Zotero Bilingual Reflow</h2>

[![Zotero 7-11](https://img.shields.io/badge/Zotero-7--11-cc2936?style=flat-square&logo=zotero&logoColor=white)](https://www.zotero.org/)
[![Release](https://img.shields.io/github/v/release/mistmoon1004/zotero-bilingual-reflow?style=flat-square&color=2563eb)](https://github.com/mistmoon1004/zotero-bilingual-reflow/releases)
[![License](https://img.shields.io/github/license/mistmoon1004/zotero-bilingual-reflow?style=flat-square)](LICENSE)

**在 Zotero 中右键一键将英文论文重排为单栏中英双语 PDF，并自动按中文标题挂回原文献子附件。**

📦 [下载最新版插件 (.xpi)](https://github.com/mistmoon1004/zotero-bilingual-reflow/releases/latest) · 📄 [完整全文样张 PDF（Attention Is All You Need）](docs/sample-attention-bilingual-reflow.pdf) · 🔗 [原版 arXiv PDF 对照](https://arxiv.org/pdf/1706.03762.pdf)

<img src="docs/demo-comparison.png" alt="原版 PDF 与单栏双语重排效果对比" width="840" />

</div>

---

平时在 iPad 上用 Zotero 看英文论文，双栏排版字太小，来回缩放很累；保留原版式的翻译插件在平板上还是双栏，而能单栏重排的商业阅读器又要同步到外部 App 且需要付费。

这个插件把 **本地 MinerU 解析 → 单栏逐段双语重排 → 无头浏览器导出 PDF → 自动回挂 Zotero 子附件** 串成了一步右键操作：

- 论文里的**插图、双语图注、表格和独立公式**都会保留（公式用 KaTeX 或从原 PDF 360 DPI 裁切，行内公式翻译前占位保护）。
- 翻译支持 **OpenAI 兼容接口**（DeepSeek、OpenAI、SiliconFlow、本地 Ollama 等），也自带免费的 Google / MyMemory 兜底，带本地缓存不重复翻。
- 转完自动按中文标题命名，挂到原条目下（单独的 PDF 也会留在原分类里），Zotero 同步后 iPad 直接就能看。

<details>
<summary>点击查看更多排版细节（公式卡片、双语列表）</summary>
<br />
<img src="docs/demo-formula-reflow.png" alt="公式卡片与双语列表效果" width="840" />
</details>

---

## 目录

- [快速开始（3 步跑通）](#快速开始3-步跑通)
- [插件设置说明](#插件设置说明)
- [常见问题](#常见问题)
- [项目结构与自行打包](#项目结构与自行打包)
- [致谢与开源协议](#致谢与开源协议)

---

## 快速开始（3 步跑通）

> 适用 **Zotero 7–11** 桌面端。需要本机有 **Python 3.10+**、**MinerU CLI**，以及 **Edge / Chrome / Chromium**（用于把重排后的 HTML 打印成 PDF）。

### 第 1 步：装 Zotero 插件

1. 前往 [Releases](https://github.com/mistmoon1004/zotero-bilingual-reflow/releases/latest) 下载 `zotero-bilingual-reflow-v*.xpi`（不需要解压）。
2. 打开 Zotero → **工具 → 插件**，直接把 `.xpi` 拖进窗口，或点右上角齿轮选 `Install Plugin From File...`。

### 第 2 步：启动本地后端

把仓库下载到本地后，运行对应系统的脚本（首次运行会自动建 `.venv` 并装依赖）：

| 系统 | 首次安装依赖 | 启动后端（默认 `127.0.0.1:8895`） |
| :--- | :--- | :--- |
| **Windows** | 双击 `scripts\install.bat` | 双击 `scripts\start_server.bat` |
| **macOS / Linux** | `./scripts/install.sh` | `./scripts/start_server.sh` |

> [!TIP]
> 如果不想每次手动开终端窗口，可以在 Zotero 的 **设置 → 双语重排** 里勾上「服务未启动时自动静默拉起」，填上 `pythonw.exe`（macOS/Linux 填 `python3`）和 `server/server.py` 的路径即可。

### 第 3 步：测试连接并右键转换

1. 打开 Zotero **设置 → 双语重排 (Bilingual Reflow)**，点击 **Test Connection / 测试连接**，看到 `OK (MinerU: Found, Browser: Found)` 就说明环境通了。
2. 回到文献列表，右键任意带 PDF 的文献（或直接右键 PDF 附件），点 **「生成单栏双语重排 PDF」**，等进度条走完就会自动挂到子附件里。

---

## 插件设置说明

在 Zotero **设置 → 双语重排 (Bilingual Reflow)** 中可以按需修改（也可以直接改 `server/config.json`）：

| 设置项 | 默认值 | 说明 |
| :--- | :--- | :--- |
| **Server URL** | `http://127.0.0.1:8895` | 本地或局域网后端地址 |
| **Auto-launch** | 关闭 | 后端没启动时由插件后台自动拉起（需填 Python 和 `server.py` 路径） |
| **Engine** | `google` | 选 `google` 免 Key 试译；日常看论文强烈建议切到 `openai` |
| **API Base / Key / Model** | DeepSeek 默认地址 | 任意 OpenAI 兼容接口都能填（DeepSeek、OpenAI、SiliconFlow、Ollama 等） |
| **MinerU CLI Path** | 留空自动探测 | 如果 `mineru` 装在单独的 conda/venv 里，直接填 `mineru.exe` / `mineru` 路径 |
| **MinerU Tier** | `flash` | `flash` 速度快，`standard` 精度更高 |
| **Rename to translated title** | 开启 | 导出后的 PDF 附件自动以翻译后的中文标题命名 |

---

## 常见问题

**Q：提示找不到 MinerU 怎么办？**  
确认本机已经装好 MinerU CLI。如果它不在系统 `PATH` 里，去 Zotero 设置里的 `MinerU CLI Path` 直接填绝对路径（比如 `D:\envs\mineru\Scripts\mineru.exe`）。

**Q：免费 Google 翻译超时或译文质量一般？**  
国内直连 Google 偶尔会抽风，而且机翻学术长句容易生硬。建议在设置里把 Engine 改成 `OpenAI-Compatible LLM`，填一个 DeepSeek 或硅基流动的 API Key，翻译质量和速度会好非常多，成本也很低。

**Q：为什么重排后的 PDF 里某张图没有显示？**  
正常情况下会先通过 MinerU 读取插图，读不到时会自动按图注位置从原 PDF 260 DPI 裁切补救；极少数跨页或无图注的扫描件可能会漏图，遇到具体论文欢迎提 Issue 附上链接一起改。

**Q：转换出来的 HTML 还能自己看吗？**  
可以，中间生成的单栏双语 HTML 会保留在 `server/work/<论文名>/` 下，用浏览器打开自带「双语/仅英文/仅中文」切换、字号调节和护眼/暗色模式。

---

## 项目结构与自行打包

```text
zotero-bilingual-reflow/
├── zotero-plugin/   # Zotero 7+ 插件前端（manifest、bootstrap、设置页）
├── server/          # 本地 Python 后端与重排渲染器（server.py、renderer.py）
├── scripts/         # Windows / macOS / Linux 安装与启动脚本
├── docs/            # 效果截图与全文样张 PDF
└── build_xpi.py     # 打包 .xpi 脚本
```

修改 `zotero-plugin/` 后，在根目录运行即可重新打出 `.xpi`：

```bash
python build_xpi.py
# 输出至 dist/zotero-bilingual-reflow-v*.xpi
```

---

## 致谢与开源协议

- 感谢 [MinerU](https://github.com/opendatalab/MinerU) 提供强大的 PDF 结构与公式解析能力。
- 感谢 [KaTeX](https://katex.org/) 与 [Zotero 中文社区](https://zotero-chinese.com/) 的插件开发生态参考。
- 本项目以 [MIT License](LICENSE) 开源，欢迎提 Issue 或 PR。
