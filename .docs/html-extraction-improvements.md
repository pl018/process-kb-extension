# HTML Extraction Notes

## Overview

This document tracks how the extension extracts “main content” from a page and converts it to Markdown.

## Current approach (tag-driven)

The extractor is intentionally simple and conservative:

- **Root selection**: `article` → `main` → `body`
- **Chrome removal**: removes obvious UI containers like `nav`, `header`, `footer`, `aside` (plus a few form/media tags)
- **Kept content tags**: headings (`h1`/`h2`/`h3`), paragraphs (`p`), lists (`ul`/`ol`)
- **No scoring**: we do not rank containers or use broad class-based “ad/junk” heuristics (to avoid deleting real content on sites like Substack)

## Why this approach

Some sites (notably Substack posts like “My LLM coding workflow going into 2026”) can have class names and wrapper structures where broad selectors (e.g. `[class*="ad"]`) accidentally match real article containers. A tag-driven approach avoids that failure mode and consistently returns the text users care about.

## Known limitations

- **Inline “cards”**: some pages include in-flow widgets (e.g. stats cards) that may still appear in extracted text. This is expected because we’re not aggressively filtering by class-name heuristics.
- **JS-heavy sites**: if content hasn’t rendered yet, the result can be short. Reload/scroll and try again.
- **Paywalls/auth**: content behind login/paywall won’t extract.

## Filename Format Changes

Updated to be more concise and consistent:

**Old Format:**
```
inbox__2025-12-28__substack.com__21-lessons-from-14-years-at-google-by-addy-osmani.md
```

**New Format:**
```
inbox_20251228_substack_21-lessons-from-14-years.md
```

Changes:
- Single underscores (not double)
- Compact date format (`YYYYMMDD`)
- Domain only (no TLD, no subdomain)
- Title truncated to fit 50-char total filename

## Testing Results

| Site Type | Before | After |
|-----------|--------|-------|
| **Substack** | 30 lines (related posts) | 450+ lines (full article) |
| **HTMX blog** | 17 lines (CTA box) | 178 lines (full article) |
| **Medium** | Mixed results | Clean extraction |
| **Documentation sites** | Good | Good (maintained) |

## Future Improvements

### Potential Enhancements
1. **Site-specific adapters**: Detect specific platforms (Substack, Medium, Ghost) and use tailored extraction rules
2. **Machine learning**: Train a model to identify article content vs navigation
3. **User feedback**: Allow users to report bad extractions and learn from them
4. **Visual scoring**: Use CSS positioning/visibility to score content importance
5. **Readability metrics**: Integrate Flesch-Kincaid or similar scoring

### Known Limitations
- Very JS-heavy sites may require page scroll/interaction before extraction
- Single-page apps with client-side routing may need special handling
- Paywalled content behind authentication won't extract
- Dynamic content loaded on scroll may be missed

## Files Modified

### Core Extraction Logic
- `src/background/service-worker.js`
  - Tag-driven extraction inside `extractFromActiveTab()`

### Notes
- There is intentionally **no separate content script**. Extraction runs via `chrome.scripting.executeScript()` from the service worker, to keep a single source of truth.

### Utilities
- `src/shared/util.js`
  - `formatDateYYYYMMDD()`: Changed from dashes to compact format
  - `getDomain()`: Extracts main domain without TLD
  - `buildFilename()`: Updated format with 50-char limit

## References

### Similar Projects
- [Mozilla Readability](https://github.com/mozilla/readability) - Firefox Reader View algorithm
- [Trafilatura](https://github.com/adbar/trafilatura) - Python web scraping library
- [Postlight Parser](https://github.com/postlight/parser) - Mercury Parser fork

### Useful Resources
- [Readability Scoring](https://en.wikipedia.org/wiki/Readability)
- [Content Extraction Benchmarks](https://trafilatura.readthedocs.io/en/latest/evaluation.html)
