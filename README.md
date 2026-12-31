<div align="center">

<img src="zotero-plugin/icon.svg" width="76" height="76" alt="Zotero Bilingual Reflow" />

<h2>Zotero Bilingual Reflow</h2>

[![Zotero 7-11](https://img.shields.io/badge/Zotero-7--11-cc2936?style=flat-square&logo=zotero&logoColor=white)](https://www.zotero.org/)
[![Release](https://img.shields.io/github/v/release/mistmoon1004/zotero-bilingual-reflow?style=flat-square&color=2563eb)](https://github.com/mistmoon1004/zotero-bilingual-reflow/releases)
[![License](https://img.shields.io/github/license/mistmoon1004/zotero-bilingual-reflow?style=flat-square)](LICENSE)

**在 Zotero 中右键一键将英文论文重排为单栏中英双语 PDF，适合平板与小屏阅读。**

[下载插件 (.xpi)](https://github.com/mistmoon1004/zotero-bilingual-reflow/releases/latest) · [全文样张](docs/sample-attention-bilingual-reflow.pdf) · [原版论文](https://arxiv.org/pdf/1706.03762.pdf)

<img src="docs/demo-comparison.png" alt="原版 PDF 与单栏双语重排效果对比" width="840" />

</div>

---

平时在 iPad 或小屏设备上用 Zotero 看英文论文，双栏排版字太小、来回缩放不太方便。这个插件把 **MinerU 解析 → 单栏逐段双语重排 → 导出 PDF / HTML → 自动挂回 Zotero 子附件** 串成了一步右键操作：

- **默认纯云端，零本地部署**：装完 `.xpi` 填一个免费的 MinerU API Token 就能用，无需安装 Python 或开黑框，完整保留插图、表格与 LaTeX 公式。
- **批量高速翻译 + 离线 KaTeX**：Bing 微软翻译支持国内直连批量数组提交（免 Key 免代理，提速 5–10 倍），LLM 支持 4 路并发；内置离线 KaTeX 字体，不依赖外网 CDN。
- **本地一键自部署兜底**：如果云端额度不够或需要离线解析，双击 `scripts/start_server.bat`（内置 `uv` 自动装 Python 与 MinerU）即可切到本地模式。

<details>
<summary>点击查看更多排版细节（插图与公式卡片）</summary>
<br />
<img src="docs/demo-formula-reflow.png" alt="插图与公式卡片效果" width="840" />
</details>

---

## 目录

- [快速开始（零本地部署）](#快速开始零本地部署)
- [进阶：切换本地后端部署](#进阶切换本地后端部署)
- [插件设置说明](#插件设置说明)
- [常见问题](#常见问题)
- [项目结构与自行打包](#项目结构与自行打包)
- [致谢与开源协议](#致谢与开源协议)

---

## 快速开始（零本地部署）

> 适用 **Zotero 7–11** 桌面端。导出 PDF 会自动调用系统自带的 Edge / Chrome / Chromium；如果只想导出可交互网页，也可以直接把输出格式选为 HTML。

### 第 1 步：安装插件

1. 前往 [Releases](https://github.com/mistmoon1004/zotero-bilingual-reflow/releases/latest) 下载 `zotero-bilingual-reflow-v*.xpi`（无需解压）。
2. 打开 Zotero → **工具 → 插件**，将 `.xpi` 拖进窗口，或点右上角齿轮选 `Install Plugin From File...`。

### 第 2 步：填写免费的 MinerU API Token

1. 在 Zotero 打开 **编辑 → 设置 → 双语重排 (Bilingual Reflow)**，点击 **「免费获取 Token」** 前往 [mineru.net](https://mineru.net/apiManage/token) 免费创建一个 API Token。
2. 粘贴到 `MinerU Token` 中，点 **「测试连接」** 确认连通后保存即可。

### 第 3 步：右键转换

回到文献列表（或在已打开的 PDF 阅读器标签页中），右键任意带 PDF 的文献 → 点击 **「生成单栏双语重排 PDF」**，等待进度条走完即可在原条目下看到新生成的双语附件。

---

## 进阶：切换本地后端部署

如果云端免费额度不够用，或者有未发表论文希望**完全离线在本地解析**，可以切换到本地后端模式。启动脚本内置 `uv` 自动引导，**无需提前安装 Python**，首次运行会自动拉取独立 Python 3.12 并通过国内镜像装好依赖：

| 系统 | 一键启动（默认 `127.0.0.1:8895`） |
| :--- | :--- |
| **Windows** | 双击 `scripts\start_server.bat` |
| **macOS / Linux** | `./scripts/start_server.sh` |

2. 在 Zotero **设置 → 双语重排** 中将 `Mode` 切换为 **`Local Server`**，点 `Test Local Server` 确认连通即可（也可勾选自动静默拉起，免去每次手动开终端）。

---

## 插件设置说明

| 设置项 | 默认值 | 说明 |
| :--- | :--- | :--- |
| **Mode** | `cloud` | `cloud` 零本地部署（MinerU 官方 API）；`local` 连接本地 Python 后端 |
| **MinerU API Token / Base** | `https://mineru.net` | 云端模式必填 Token；支持自定义 API Base 指向自建代理 |
| **Model / Force OCR** | `vlm` / 关闭 | 可选 `vlm` 或 `pipeline`；扫描版 PDF 可勾选强制 OCR |
| **Engine** | `bing` | 默认 Bing 微软翻译（免 Key、国内直连）；也可切换 DeepSeek / OpenAI / 硅基流动 / 智谱 / Ollama / 自定义兼容接口 |
| **Output Format** | `pdf` | 支持 `PDF`、`HTML`（自带双语/护眼/暗色切换）或 `PDF + HTML` |
| **Base Font Size** | `16` | 正文基础字号（12–24 px，默认采用 W3C 标准 16px） |
| **Use translated title** | 关闭 | 开启后导出附件自动使用译文标题命名 |

---

## 常见问题

**Q：云端模式报错或提示额度不足？**  
先检查 `MinerU API Token` 是否填写正确、是否过期；若当日云端免费额度用完，可按上方说明切换为 `Local Server` 模式在本地解析。

**Q：想换其他翻译引擎怎么办？**  
默认使用免 Key 国内直连的 Bing 微软翻译；也可以在设置里切换 DeepSeek、OpenAI、硅基流动、智谱 GLM、Ollama 或自定义 OpenAI 兼容接口，点「获取模型」选择模型并用「测试翻译」验证。

**Q：提示找不到 Edge / Chrome 无法导出 PDF？**  
可以在设置里的 `Browser Path` 手动填浏览器路径，或者直接把 `Output Format` 切换为 `HTML`（Zotero 7 原生支持直接打开阅读）。

---

## 项目结构与自行打包

```text
zotero-bilingual-reflow/
├── zotero-plugin/
│   ├── manifest.json          # 插件元数据
│   ├── bootstrap.js           # 插件入口（云端 / 本地双模式调度）
│   ├── preferences.xhtml/js   # Zotero 7+ 原生设置页
│   └── modules/               # 纯 JS 模块（MinerU 云端、翻译、重排渲染、PDF 导出）
├── server/                    # 可选本地 Python 后端（server.py、renderer.py）
├── scripts/                   # Windows / macOS / Linux 一键安装与启动脚本
├── docs/                      # 效果截图与全文样张 PDF
└── build_xpi.py               # 打包 .xpi 脚本
```

修改 `zotero-plugin/` 后，在根目录运行即可重新打包：

```bash
python build_xpi.py
# 输出至 dist/zotero-bilingual-reflow-v*.xpi
```

---

## 致谢与开源协议

- 感谢 [MinerU](https://github.com/opendatalab/MinerU) 提供强大的 PDF 结构与公式解析能力。
- 感谢 [KaTeX](https://katex.org/) 与 [Zotero 中文社区](https://zotero-chinese.com/) 的插件开发生态参考。
- 本项目以 [MIT License](LICENSE) 开源，欢迎提 Issue 或 PR。
