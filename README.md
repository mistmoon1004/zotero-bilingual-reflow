# Zotero Bilingual Reflow（Zotero 单栏双语重排）

> 一键将 Zotero 中的双栏英文学术 PDF 通过 **MinerU** 深度解析，重排为类似阅读器风格的**单栏逐段中英双语 PDF**，并自动按中文标题重命名、挂载回原文献子附件，同步后可在 iPad / 手机端 Zotero 离线畅读。

## 核心特性

- **单栏重排，告别双栏缩放**：将复杂的双栏论文重排为清爽的单栏流式布局，非常适合平板（iPad）与小屏阅读。
- **公式与图表保护**：
  - 行内公式（`$...$`）在翻译阶段自动占位保护，由 KaTeX 渲染；
  - 独立公式块支持圆角卡片展示，遇到 MinerU 图片公式时自动从原 PDF **360 DPI 无损裁切**并自动去白边。
- **多引擎翻译 + 本地缓存**：
  - 支持任意 **OpenAI 兼容大模型 API**（DeepSeek、OpenAI、SiliconFlow、Ollama 等），学术翻译质量更高；
  - 内置免费 Google 翻译 + MyMemory 兜底，支持本地 JSON 缓存避免重复翻译。
- **Zotero 无缝集成**：
  - 右键文献或 PDF 附件 → 点击 **「生成单栏双语重排 PDF」**；
  - 转换完成后自动按中文标题命名并挂载为子附件（独立附件则保留原分类）；
  - 内置 Zotero 7+ 原生设置面板，可配置服务地址、翻译引擎、API Key、MinerU 路径与自动拉起。

---

## 快速开始

### 1. 安装 Zotero 插件

1. 前往 [Releases](https://github.com/mistmoon1004/zotero-bilingual-reflow/releases) 下载最新的 `zotero-bilingual-reflow-v*.xpi`。
2. 打开 Zotero 7+ → `工具` → `插件 (Plugins)` → 点击右上角齿轮 → `Install Plugin From File...`，选择下载的 `.xpi` 文件。

### 2. 启动本地后端服务

需要 **Python 3.10+**、**MinerU CLI** 以及 **Edge / Chrome / Chromium**（用于无头导出 PDF）。

**Windows：**
```bat
:: 首次运行安装依赖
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

> 提示：你也可以在 Zotero 的 `设置 → 双语重排 (Bilingual Reflow)` 中开启「服务未启动时自动静默拉起」，填入 `pythonw.exe`（或 `python3`）和 `server/server.py` 路径，即可完全无感使用。

### 3. 配置翻译引擎（推荐 DeepSeek / OpenAI）

在 Zotero 的 **设置 → 双语重排 (Bilingual Reflow)** 中：
- **Engine**：选择 `OpenAI-Compatible LLM`
- **API Base URL**：例如 `https://api.deepseek.com/v1`
- **API Key**：填入你的 API Key
- **Model**：例如 `deepseek-chat`
- 点击 **Test Connection / 测试连接** 确认服务与 MinerU / 浏览器均已就绪。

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
├── server/                 # 本地 Python 后端与重排渲染器
│   ├── server.py
│   ├── renderer.py
│   ├── config.example.json
│   └── requirements.txt
├── scripts/                # Windows / macOS / Linux 一键安装与启动脚本
├── build_xpi.py            # 本地打包 .xpi 脚本
├── updates.json            # Zotero 自动更新清单
└── .github/workflows/      # GitHub Actions 自动打包并发布 Release
```

## 本地打包插件

```bash
python build_xpi.py
# 生成 dist/zotero-bilingual-reflow-v1.0.0.xpi
```

## 开源协议

[MIT License](LICENSE)
