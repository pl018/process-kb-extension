# HTML Extraction & Markdown Conversion Improvements

## Overview

This document tracks the major improvements made to the HTML extraction and Markdown conversion logic to handle diverse website architectures, from semantic HTML blogs to CSS-styled React applications.

## Problem Summary

The extension was extracting unwanted content (navigation, comments, social widgets, related articles) instead of the main article body. Two specific failure modes emerged:

1. **Substack articles**: Extracted 30 lines of "Related Posts" section instead of the 450+ line article
2. **Simple HTML sites**: Initially worked, but improvements for React apps broke semantic HTML extraction

## Root Causes

### 1. Insufficient Junk Removal
Original junk removal was too conservative and missed:
- Social widgets (`.likes`, `.reactions`, `.share-buttons`)
- Comments sections (`.comments`, `.responses`, `#disqus`)
- Subscription prompts (`.subscribe`, `.newsletter`, `.cta`)
- Profile cards and related content sections
- Substack-specific feed elements (`.feed`, `.note-card`, `.restack`)
- Medium-specific UI elements (`.postActionsBar`, `.responsesWrapper`)

### 2. Weak Content Scoring
The scoring algorithm over-rewarded text density without considering:
- Article structure (proper heading hierarchy)
- Content vs navigation indicators
- Feed/timeline patterns (multiple `<article>` elements)
- Text block types (paragraphs vs link lists)

### 3. Single Architecture Bias
Initial improvements optimized for semantic HTML (requiring `<h1>` + `<h2>` tags) but broke CSS-styled apps that use styled `<div>` elements instead of semantic tags.

## Solutions Implemented

### Phase 1: Aggressive Junk Removal
**File**: `src/background/service-worker.js`, `src/content/extract.js`

Expanded removal selectors to include:
```javascript
// Social and sharing
".share", ".sharing", ".social", ".like-button", ".likes", ".reactions"

// Comments
".comments", ".comment-section", "#comments", "#disqus"

// Subscription prompts
".subscribe", ".newsletter", ".signup", ".paywall"

// Substack-specific
".feed", ".feed-item", ".note-card", "[class*='feed']", ".restack"

// Medium-specific
".postActionsBar", ".responsesWrapper", ".postRelatedContent"
```

Also added heuristic removal:
- Elements with very low text-to-link ratio (likely navigation)
- Empty elements after cleanup

### Phase 2: Improved Content Scoring
**Function**: `scoreElement()`

Enhanced scoring to reward:
- Article structure: H1 + multiple H2s (+3000 bonus)
- Paragraphs and text blocks (+80 per block)
- Code blocks and lists (technical content)
- Text length (but uncapped, unlike earlier version)

Penalties for:
- High link density (-2000)
- Feed patterns (multiple articles: -5000)
- Too many links (> 50: -1000)

### Phase 3: Two-Path Architecture Detection
**Function**: `hasArticleStructure()`, `countTextBlocks()`

Implemented dual detection paths:

**Path A: Semantic HTML** (simple blogs, documentation sites)
- Requires: H1 + 2 H2s + 3 paragraphs
- Example: HTMX blog (direct HTML in `<body>`)

**Path B: CSS-Styled Apps** (React, modern SPAs)
- Requires: 2000+ chars + 5 text-heavy blocks
- Counts styled divs with 50+ chars as paragraph-equivalents
- Example: Substack (styled `<div>` elements, no semantic tags)

```javascript
function countTextBlocks(el) {
  const paragraphs = el.querySelectorAll("p").length;
  let textDivs = 0;
  el.querySelectorAll("div, span").forEach((div) => {
    const directText = Array.from(div.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent || "")
      .join("")
      .trim();
    if (directText.length > 50) textDivs++;
  });
  return paragraphs + Math.floor(textDivs / 3);
}
```

### Phase 4: Enhanced Markdown Cleanup
**Function**: `cleanupMarkdown()`

Post-processing to remove:
- Standalone numbers (like counts: `675`, `33`, `80`)
- Relative timestamps (`8h`, `2d`)
- Profile links (`[/@username](/@username)`)
- Navigation text ("Subscribe", "Get app", "Sign in")
- Social metrics (`675 Likes∙`)
- Short timestamp lines (`Dec 4`)
- CDN/avatar URLs

Pattern-based link stripping:
```javascript
const stripLinkPatterns = [
  /\[([^\]]*)\]\(\/?@[^)]+\)/g,        // Profile links
  /\[([^\]]*)\]\(\/note\/[^)]+\)/g,    // Note links
  /\[([^\]]*)\]\(\/#[^)]*\)/g,         // Anchor-only links
];
```

Preamble detection:
- Detects noisy content before first heading
- Removes if average line length < 50 chars (likely navigation)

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
- `src/background/service-worker.js` (lines 30-362)
  - `removeJunk()`: Junk element removal
  - `countTextBlocks()`: Text block counting (NEW)
  - `scoreElement()`: Content scoring algorithm
  - `hasArticleStructure()`: Two-path detection (ENHANCED)
  - `pickMainCandidate()`: Container selection

### Content Script
- `src/content/extract.js` (mirrored changes from service worker)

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
