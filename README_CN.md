<h1 align="center">Flow - 开源 ePub 阅读器</h1>

<h2 align="center">重新定义你的阅读体验</h2>

<p align="center">免费 · 开源 · 基于浏览器 · 注重隐私</p>

<p align="center"><img src="apps/website/public/screenshots/01.webp" alt="Flow 阅读器截图"/></p>

---

## 功能特性

- **滚动阅读** - 流畅的滚动式阅读体验（非分页式）
- **分章节笔记** - 按章节组织高亮标注和笔记
- **AI 智能分析** - 总结章节内容、提取金句、分析选段
- **WebDAV 同步** - 通过 WebDAV 在多台设备间同步数据
- **阅读进度同步** - 跨设备无缝继续阅读
- **离线阅读** - 支持 PWA，无网络也能阅读
- **书籍内搜索** - 全书全文检索
- **图片预览** - 点击预览书中的图片
- **自定义排版** - 可调节字体、字号和间距
- **高亮与标注** - 标记重要段落并添加笔记
- **多主题切换** - 明亮、暗黑、 sepia 护眼模式
- **书籍分享** - 通过链接分享或下载书籍
- **数据导出** - 导出笔记和阅读数据

## 关于本项目

本项目是 [Flow](https://github.com/pacexy/flow) 的增强分支版本，原作者为 [pacexy](https://github.com/pacexy)。在原有基础上增加了 WebDAV 同步、AI 文本分析、分章节笔记组织和改进的阅读体验等功能。

---

## 开发指南

### 环境要求

- [Node.js](https://nodejs.org) (>= 18.0.0)
- [pnpm](https://pnpm.io/installation)
- [Git](https://git-scm.com/downloads)

### 克隆仓库

```bash
git clone https://github.com/maquedexiju/flow-reader
cd flow-reader
```

### 安装依赖

```bash
pnpm install
```

### 配置环境变量

复制并重命名所有 `.env.local.example` 文件为 `.env.local`，然后配置环境变量：

```bash
cp apps/reader/.env.local.example apps/reader/.env.local
cp apps/website/.env.local.example apps/website/.env.local
```

编辑 `.env.local` 文件添加你的配置（如 Dropbox API 密钥等同步功能所需配置）。

### 运行应用

```bash
pnpm dev
```

阅读器将在 `http://localhost:7127` 运行，网站将在 `http://localhost:7117` 运行。

---

## 自主部署

### Docker 部署

使用 Docker Compose 是最简单的部署方式：

```bash
docker compose up -d
```

或手动构建并运行：

```bash
docker build -t flow .
docker run -p 3000:3000 --env-file apps/reader/.env.local flow
```

### 自定义 AI 提示词

你可以自定义阅读器中 AI 快捷操作使用的提示词。提示词文件位于：

```
apps/reader/src/ai/prompts/
├── system.ts           # 系统提示词
├── summarize.ts        # 总结章节
├── quotes.ts           # 提取金句
├── read-section.ts     # 阅读段落
└── analyze-selected.ts # 分析选段
```

编辑对应的 `.ts` 文件来修改提示词内容。`{{content}}` 占位符将在运行时被替换为实际文本内容。

修改提示词后，开发模式下更改会立即生效。生产环境需要重新构建应用。

---

## 参与贡献

我们欢迎各种形式的贡献！你可以通过以下方式参与：

- [提交 Bug 报告和功能建议](https://github.com/maquedexiju/flow-reader/issues/new)
- [提交 Pull Request](https://github.com/maquedexiju/flow-reader/pulls)

提交 PR 前请先阅读我们的贡献指南。

---

## 致谢

- 原作 [Flow](https://github.com/pacexy/flow) 作者 [pacexy](https://github.com/pacexy)
- [Epub.js](https://github.com/futurepress/epub.js/) - ePub 解析和渲染
- [React](https://github.com/facebook/react)
- [Next.js](https://nextjs.org/)
- [TypeScript](https://www.typescriptlang.org)
- [Vercel](https://vercel.com)
- [Turborepo](https://turbo.build/repo)

---

## 许可证

本项目采用 [GNU Affero General Public License v3.0](LICENSE) 许可证。

