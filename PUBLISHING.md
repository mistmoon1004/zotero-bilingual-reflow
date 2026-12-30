# 公开发布到 GitHub 与 Zotero 插件商店指南

按以下 3 步即可将本插件正式公开发布，并收录进 Zotero 插件市场（Add-on Market）：

---

## 第 1 步：替换 GitHub 用户名占位符

在以下 3 个文件中，把 `mistmoon1004` 替换为你的真实 GitHub 用户名：
1. `zotero-plugin/manifest.json`（`homepage_url`、`author`、`update_url`）
2. `updates.json`（`update_link`）
3. `README.md`（Releases 链接）

---

## 第 2 步：推送到 GitHub 并触发自动发版

1. 在 GitHub 上新建一个**公开仓库（Public）**，命名为 `zotero-bilingual-reflow`。
2. 在本目录执行：
   ```bash
   git init
   git add .
   git commit -m "feat: initial release of Zotero Bilingual Reflow v1.0.0"
   git branch -M main
   git remote add origin https://github.com/mistmoon1004/zotero-bilingual-reflow.git
   git push -u origin main
   ```
3. 打标签并推送，GitHub Actions 会自动打包 `.xpi` 并创建 Release：
   ```bash
   git tag v1.0.0
   git push origin v1.0.0
   ```
4. 去仓库的 **Releases** 页面确认 `zotero-bilingual-reflow-v1.0.0.xpi` 已自动上传成功。

---

## 第 3 步：提交到 Zotero 插件商店（Add-on Market）

目前 Zotero 中文插件市场主要抓取自以下仓库：
- **`syt2/zotero-addons-scraper`**（Zotero 插件市场主流数据源）
- **`zotero-chinese/zotero-plugins`**（Zotero 中文社区插件索引）

在对应仓库提交 Issue 或 Pull Request，提供以下信息即可：
- **仓库地址**：`https://github.com/mistmoon1004/zotero-bilingual-reflow`
- **插件 ID**：`zotero-bilingual-reflow@github.com`
- **兼容版本**：Zotero 7+
- **中文名**：Zotero 单栏双语重排
- **一句话简介**：基于 MinerU 将双栏学术 PDF 一键重排为单栏中英双语 PDF，并自动挂载回 Zotero 子附件（适合 iPad/小屏阅读，支持 LLM 翻译与公式保护）。

> 建议在 README 中放 1~2 张「原双栏 PDF vs 单栏双语重排 PDF」的对比截图，审核通过率和用户安装量都会显著提升！
