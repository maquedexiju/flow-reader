<h1 align="center">Flow - Open Source ePub Reader</h1>

<h2 align="center">Redefine your reading experience</h2>

<p align="center">Free. Open source. Browser-based. Privacy-focused.</p>

<p align="center"><img src="apps/website/public/screenshots/01.webp" alt="Flow Reader Screenshot"/></p>

---

## Features

- **Scrolling Reading** - Smooth scrolling reading experience (no pagination)
- **Chapter-based Notes** - Organize highlights and annotations by chapter
- **AI-Powered Analysis** - Summarize chapters, extract quotes, and analyze selected text
- **WebDAV Sync** - Synchronize your data across devices via WebDAV
- **Reading Progress Sync** - Seamlessly continue reading across multiple devices
- **Offline Reading** - PWA support for reading without internet connection
- **Search in Book** - Full-text search within your books
- **Image Preview** - Click to preview images in books
- **Custom Typography** - Adjustable fonts, sizes, and spacing
- **Highlight & Annotation** - Mark important passages and add notes
- **Multiple Themes** - Light, dark, and sepia reading themes
- **Book Sharing** - Share or download books via links
- **Data Export** - Export your notes and reading data

## About This Project

This project is an enhanced fork of [Flow](https://github.com/pacexy/flow) originally created by [pacexy](https://github.com/pacexy). It extends the original work with additional features including WebDAV synchronization, AI-powered text analysis, chapter-based note organization, and improved reading experience.

---

## Development

### Prerequisites

- [Node.js](https://nodejs.org) (>= 18.0.0)
- [pnpm](https://pnpm.io/installation)
- [Git](https://git-scm.com/downloads)

### Clone the Repository

```bash
git clone https://github.com/maquedexiju/flow-reader
cd flow-reader
```

### Install Dependencies

```bash
pnpm install
```

### Setup Environment Variables

Copy and rename all `.env.local.example` files to `.env.local` and configure the environment variables:

```bash
cp apps/reader/.env.local.example apps/reader/.env.local
cp apps/website/.env.local.example apps/website/.env.local
```

Edit the `.env.local` files to add your configuration (e.g., Dropbox API keys for sync features).

### Run the Application

```bash
pnpm dev
```

The reader will be available at `http://localhost:7127` and the website at `http://localhost:7117`.

---

## Self-Hosting

### Docker Deployment

The easiest way to self-host is using Docker Compose:

```bash
docker compose up -d
```

Or build and run manually:

```bash
docker build -t flow .
docker run -p 3000:3000 --env-file apps/reader/.env.local flow
```

### Customizing AI Prompts

You can customize the AI prompts used for quick actions in the reader. The prompt files are located at:

```
apps/reader/src/ai/prompts/
├── system.ts           # System prompt
├── summarize.ts        # Summarize chapter
├── quotes.ts           # Extract quotes
├── read-section.ts     # Read section
└── analyze-selected.ts # Analyze selected text
```

Edit the corresponding `.ts` file to modify the prompt content. The `{{content}}` placeholder will be replaced with the actual text content at runtime.

After modifying the prompts, changes take effect immediately in development mode. For production builds, rebuild the application.

---

## Contributing

We welcome contributions! Here are ways you can participate:

- [Submit bug reports and feature requests](https://github.com/maquedexiju/flow-reader/issues/new)
- [Submit pull requests](https://github.com/maquedexiju/flow-reader/pulls)

Please read our contributing guidelines before submitting PRs.

---

## Credits

- Original [Flow](https://github.com/pacexy/flow) by [pacexy](https://github.com/pacexy)
- [Epub.js](https://github.com/futurepress/epub.js/) - ePub parsing and rendering
- [React](https://github.com/facebook/react)
- [Next.js](https://nextjs.org/)
- [TypeScript](https://www.typescriptlang.org)
- [Vercel](https://vercel.com)
- [Turborepo](https://turbo.build/repo)

---

## License

This project is licensed under the [GNU Affero General Public License v3.0](LICENSE).

