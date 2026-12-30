<div align="center">

<img src="zotero-plugin/icon.svg" width="84" height="84" alt="Zotero Bilingual Reflow Icon" />

# Zotero Bilingual Reflow（Zotero 单栏双语重排）

**一键将 Zotero 中的英文学术 PDF 深度解析并重排为单栏中英双语 PDF，自动按中文标题挂载回原文献子附件。**

[![Release](https://img.shields.io/github/v/release/mistmoon1004/zotero-bilingual-reflow?color=2563eb)](https://github.com/mistmoon1004/zotero-bilingual-reflow/releases)
[![Zotero](https://img.shields.io/badge/Zotero-7%2B-cc2936)](https://www.zotero.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981.svg)](LICENSE)

</div>

---

## 效果预览

> **完整全文对比 PDF（可直接在线预览或下载）**：
> - 原版英文 PDF：[Attention Is All You Need (arXiv:1706.03762)](https://arxiv.org/pdf/1706.03762.pdf)
> - 单栏双语重排全文 PDF：[sample-attention-bilingual-reflow.pdf](docs/sample-attention-bilingual-reflow.pdf)（完整转换样例，保留插图、公式卡片与逐段双语对照）

### 1. 原版学术 PDF vs 单栏双语重排 PDF（含插图与双语图注）
告别在 iPad / 手机上反复缩放论文，完整保留论文插图（如 Figure 2 架构图）、双语图注与逐段英中对照，并自动按中文标题挂载回 Zotero：

![Before and After Comparison](docs/demo-comparison.png)

### 2. 360-DPI 公式卡片与行内数学变量排版
行内公式在翻译时自动占位保护不被破坏，独立公式采用浅灰圆角卡片展示（支持 KaTeX 渲染与 360-DPI 原 PDF 无损裁切），中文译文带轻量虚线下划线，扫读体验极佳：

![Formula Cards and Bilingual Typography](docs/demo-formula-reflow.png)

---

## 为什么做这个插件？

| 方案 | 排版方式 | 是否需要第三方云端 App | 是否保留在 Zotero 附件体系 | 费用 |
| :--- | :--- | :--- | :--- | :--- |
| 传统双栏翻译插件 | 保留原双栏（小屏/平板字小） | 否 | 是 | 开源免费 |
| 商业双语阅读 App | 单栏双语重排 | **需要同步到外部 App** | 否 | 付费订阅 |
| **Zotero Bilingual Reflow** | **单栏逐段双语重排 + 公式卡片** | **否，全本地闭环** | **是，自动回挂子附件，iPad 原生 Zotero 直接看** | **开源免费** |

---

## 核心特性

- **单栏流式重排**：基于 **MinerU** 深度解析论文结构（标题层级、段落、图表、表格、公式），重排为清爽的单栏阅读排版，专为 iPad、平板与桌面长文阅读优化。
- **公式与图表保护**：
  - 行内公式（`$...$`）在翻译阶段自动占位保护，由 KaTeX 渲染；
  - 独立公式块渲染为浅灰圆角卡片；当 MinerU 输出公式图片时，自动从原 PDF **360 DPI 无损裁切**并去白边。
- **多引擎翻译 + 本地缓存**：
  - 支持任意 **OpenAI 兼容大模型 API**（DeepSeek、OpenAI、SiliconFlow、Ollama 等），附带学术翻译 Prompt，术语与公式占位更稳；
  - 内置免费 Google 翻译 + MyMemory 兜底，自动写入本地 JSON 缓存避免重复翻译。
- **Zotero 7+ 原生集成**：
  - 文献列表右键 → **「生成单栏双语重排 PDF」** 一键完成；
  - 自动按中文标题重命名并挂载为原文献子附件（若选中独立 PDF 则自动保留原分类）；
  - 内置 Zotero 7+ 原生设置面板，支持一键「测试连接」与后端自动静默拉起。

---

## 工作流程

```text
Zotero 右键一键触发
  └──▶ 本地 Python 后端 (127.0.0.1:8895)
        ├──▶ [1/3] MinerU 解析 PDF 结构、图表与公式
        ├──▶ [2/3] 公式占位保护 + LLM / Google 逐段翻译 → 渲染单栏双语 HTML
        └──▶ [3/3] 无头 Edge / Chrome 导出高清晰度单栏双语 PDF
  └──▶ 自动按中文标题重命名并挂载回 Zotero 子附件（同步后 iPad 直接阅读）
```

---

## 快速开始

### 1. 安装 Zotero 插件

1. 前往 [Releases](https://github.com/mistmoon1004/zotero-bilingual-reflow/releases) 下载最新的 `zotero-bilingual-reflow-v*.xpi`。
2. 打开 Zotero 7+ → `工具` → `插件 (Plugins)` → 点击右上角齿轮 → `Install Plugin From File...`，选择下载的 `.xpi` 文件。

### 2. 安装并启动本地后端

需要 **Python 3.10+**、**MinerU CLI** 以及 **Edge / Chrome / Chromium**（用于无头导出 PDF）。

**Windows：**
```bat
:: 首次运行：创建虚拟环境并安装依赖
scripts\install.bat

:: 启动本地后端（默认监听 http://127.0.0.1:8895）
scripts\start_server.bat
```

**macOS / Linux：**
```bash
chmod +x scripts/install.sh scripts/start_server.sh
./scripts/install.sh
./scripts/start_server.sh
```

> **进阶无感体验**：在 Zotero 的 `设置 → 双语重排 (Bilingual Reflow)` 中勾选「服务未启动时自动静默拉起」，填入 `pythonw.exe`（Windows）或 `python3`（macOS/Linux）以及 `server/server.py` 路径，之后无需手动开黑框，直接右键即可转换。

### 3. 配置翻译引擎（推荐 DeepSeek / OpenAI）

在 Zotero 的 **设置 → 双语重排 (Bilingual Reflow)** 中：
- **Engine**：选择 `OpenAI-Compatible LLM`
- **API Base URL**：例如 `https://api.deepseek.com/v1`
- **API Key**：填入你的 API Key
- **Model**：例如 `deepseek-chat`
- 点击 **Test Connection / 测试连接**，确认 `MinerU: Found` 与 `Browser: Found` 即可使用。

---

## 常见问题（FAQ）

- **Q：提示找不到 MinerU 怎么办？**
  请确保已安装 MinerU CLI 并位于系统 `PATH` 或当前 `.venv` 中，或者直接在 Zotero 设置页的 `MinerU CLI Path` 中填写 `mineru.exe` / `mineru` 的绝对路径。
- **Q：默认免费 Google 翻译国内连接不稳定怎么办？**
  强烈建议在设置页将翻译引擎切换为 `OpenAI-Compatible LLM`，填入 DeepSeek / SiliconFlow / 本地 Ollama 接口，速度更快且学术翻译质量显著提升。
- **Q：本地如何重新打包 `.xpi`？**
  在项目根目录运行 `python build_xpi.py`，产物会输出到 `dist/zotero-bilingual-reflow-v*.xpi`。

---

## 目录结构

```text
zotero-bilingual-reflow/
├── zotero-plugin/          # Zotero 7+ 插件源码（含原生设置面板）
│   ├── manifest.json
│   ├── bootstrap.js
│   ├── preferences.xhtml
│   ├── preferences.js
│   └── icon.svg
├── server/                 # 本地 Python 后端与单栏双语渲染器
│   ├── server.py
│   ├── renderer.py
│   ├── config.example.json
│   └── requirements.txt
├── scripts/                # Windows / macOS / Linux 一键安装与启动脚本
├── docs/                   # README 效果展示图
├── build_xpi.py            # 本地打包 .xpi 脚本
├── updates.json            # Zotero 自动更新清单
└── .github/workflows/      # GitHub Actions 自动打包并发布 Release
```

## 开源协议

[MIT License](LICENSE)
