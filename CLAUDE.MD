# Process KB Chrome Extension

## Project Overview

**Process KB** is a Chrome extension that extracts clean article content from web pages and converts it to Markdown format for knowledge management systems like Obsidian, Notion, or plain text notes.

## Tech Stack

- **Manifest Version**: 3 (Chrome Extension Manifest V3)
- **Languages**: JavaScript (ES6 modules)
- **APIs Used**:
  - `chrome.scripting` - Content extraction via executeScript
  - `chrome.storage.sync` - User settings persistence
  - `chrome.downloads` - Markdown file downloads
  - `chrome.tabs` - Active tab detection

## Architecture

```
process-kb-extension/
├── manifest.json           # Extension configuration
├── src/
│   ├── background/
│   │   └── service-worker.js    # Background service worker (extraction logic)
│   ├── popup/
│   │   ├── popup.html          # Extension popup UI
│   │   ├── popup.css           # Popup styling
│   │   └── popup.js            # Popup interactions
│   ├── options/
│   │   ├── options.html        # Settings page
│   │   ├── options.css         # Settings styling
│   │   └── options.js          # Settings logic
│   └── shared/
│       ├── util.js             # Shared utilities (filename, slugify)
│       └── html2md.js          # HTML to Markdown converter
├── assets/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── .docs/
    └── html-extraction-improvements.md
```

## Core Functionality

### 1. HTML Extraction
**Location**: `src/background/service-worker.js` (injected function inside `extractFromActiveTab()`)

The extension uses a **simple, tag-driven extractor** (optimized for “just give me the text”):

- **Root selection**: `article` → `main` → `body`
- **Chrome removal**: removes obvious UI containers like `nav`, `header`, `footer`, `aside` (plus a few form/media tags)
- **Kept content tags**: headings (`h1`/`h2`/`h3`), paragraphs (`p`), lists (`ul`/`ol`)
- **Deliberately avoids** broad class-based “junk” heuristics (e.g. selectors like `[class*="ad"]`) to prevent deleting real content on sites like Substack.

### 2. Markdown Conversion
**Location**: `src/background/service-worker.js`

Current conversion is **direct serialization** from the kept tags:
- `h1`/`h2`/`h3` → `#`/`##`/`###`
- `p` → paragraph blocks
- `ul`/`ol` → Markdown lists

### 3. File Naming
**Location**: `src/shared/util.js`

Format: `prefix_YYYYMMDD_domain_title.md`
- Example: `inbox_20251228_substack_my-llm-coding-workflow.md`
- Truncates title to keep total filename under 50 characters

## User Settings

Configurable via Options page (`chrome://extensions` → Details → Extension options):

- **Download subfolder**: Default `process-kb` in Downloads
- **Prefixes**: Custom categories (blog, docs, inbox, etc.)
- **Default prefix**: Auto-selected prefix
- **Strip images**: Remove image links from Markdown
- **Include frontmatter**: Add YAML metadata (title, source, date)

## Known Issues & Limitations

See [`.docs/html-extraction-improvements.md`](.docs/html-extraction-improvements.md) for detailed discussion of extraction challenges and solutions.

**Summary**: The extension is intentionally conservative. It may include the occasional inline “card” (e.g. stats blocks) because it does not try to aggressively identify and remove ads/promos by class-name heuristics.

Refer to the improvements document for implementation details, testing results, and future enhancement ideas.

## Development Notes

- The service worker injects extraction logic directly via `executeScript` to work in isolated content script context
- DOM parsing uses `DOMParser` for HTML-to-Markdown conversion
- All extraction runs in a cloned document to avoid mutating the visible page
- Settings sync across Chrome instances via `chrome.storage.sync`

## Installation (Developer Mode)

1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked**
4. Select the `process-kb-extension` folder
5. Extension icon appears in toolbar

## Usage

1. Navigate to an article/blog post
2. Click the extension icon
3. Select a prefix (or use default)
4. Click **Save .md** (downloads to configured folder)
5. Or click **Copy** to copy Markdown to clipboard

## Future Roadmap

See [`.docs/html-extraction-improvements.md`](.docs/html-extraction-improvements.md) → "Future Improvements" section for:
- Site-specific adapters
- Machine learning-based content detection
- User feedback integration
- Visual scoring enhancements
