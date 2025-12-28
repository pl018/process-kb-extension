import {
  slugify,
  formatDateYYYYMMDD,
  getDomain,
  buildFilename,
} from "../shared/util.js";

const DEFAULTS = {
  downloadSubdir: "process-kb",
  prefixes: ["blog", "docs", "inbox"],
  defaultPrefix: "inbox",
  stripImages: true,
  includeFrontmatter: true,
};

async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULTS);
  return { ...DEFAULTS, ...stored };
}

async function extractFromActiveTab(stripImages) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("No active tab");

  const res = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: "ISOLATED",
    args: [stripImages],
    func: (stripImages) => {
      // ============================================================
      // PHASE 1: DOM CLEANUP - Remove junk elements before extraction
      // ============================================================
      function removeJunk(root) {
        const selectors = [
          // Navigation and layout
          "nav",
          "header",
          "footer",
          "aside",
          "[role=banner]",
          "[role=navigation]",
          "[role=contentinfo]",
          "[role=complementary]",
          ".navbar",
          ".nav",
          ".site-header",
          ".site-footer",
          ".sidebar",
          ".menu",
          ".breadcrumbs",
          ".breadcrumb",
          ".pagination",

          // Ads and promotions
          ".ads",
          ".ad",
          ".advertisement",
          ".advert",
          ".promo",
          ".sponsor",
          "[class*='ad-']",
          "[class*='-ad']",
          "[id*='ad-']",
          "[id*='-ad']",

          // Social and sharing
          ".share",
          ".sharing",
          ".social",
          ".share-buttons",
          ".social-share",
          ".like-button",
          ".likes",
          ".reactions",
          ".upvote",
          ".downvote",
          "[class*='share']",
          "[class*='social']",

          // Comments
          ".comments",
          ".comment",
          ".comment-section",
          ".comment-list",
          ".responses",
          "#comments",
          "#disqus",
          ".disqus",

          // Subscription and newsletter
          ".subscribe",
          ".subscription",
          ".newsletter",
          ".signup",
          ".paywall",
          ".premium-content",
          ".member-only",
          "[class*='subscribe']",
          "[class*='newsletter']",

          // Author/profile cards (but not inline author mentions)
          ".author-card",
          ".author-box",
          ".bio-card",
          ".profile-card",
          ".contributor",
          ".writer-info",

          // Related content
          ".related",
          ".recommended",
          ".more-posts",
          ".also-like",
          ".trending",
          ".popular",
          ".featured",

          // Modals and popups
          ".modal",
          ".popup",
          ".overlay",
          ".lightbox",
          ".dialog",
          "[class*='modal']",
          "[class*='popup']",

          // Cookies and consent
          ".cookie",
          ".cookies",
          ".cookie-banner",
          ".consent",
          ".gdpr",

          // Forms and inputs
          "form:not(article form)",
          "button",
          "input",
          "select",
          "textarea",

          // Script/style/meta
          "script",
          "style",
          "noscript",
          "iframe",
          "svg",

          // Substack-specific
          ".feed",
          ".feed-item",
          ".note-card",
          ".post-preview",
          "[class*='feed']",
          "[class*='note-']",
          ".restack",
          ".restacks",
          "[class*='restack']",
          ".subscribe-widget",
          ".subscription-widget",
          ".profile-hover-card",
          ".user-hover-card",

          // Medium-specific
          ".postActionsBar",
          ".js-postActionsBar",
          ".metabar",
          ".responsesWrapper",
          ".postRelatedContent",

          // Generic noise
          ".skip-link",
          ".sr-only",
          ".visually-hidden",
          "[aria-hidden='true']",
          "[hidden]",
        ];

        for (const sel of selectors) {
          try {
            root.querySelectorAll(sel).forEach((el) => el.remove());
          } catch (e) {
            /* skip invalid selectors */
          }
        }

        // Remove elements with very low text-to-link ratio (likely nav/footer chunks)
        root.querySelectorAll("div, section").forEach((el) => {
          const text = (el.innerText || "").trim();
          const links = el.querySelectorAll("a");
          if (
            links.length > 3 &&
            text.length < 200 &&
            text.length / Math.max(1, links.length) < 30
          ) {
            el.remove();
          }
        });

        // Remove empty elements
        root.querySelectorAll("*").forEach((el) => {
          if (el.children.length === 0 && !(el.textContent || "").trim()) {
            el.remove();
          }
        });
      }

      // ============================================================
      // PHASE 2: CONTENT SCORING - Find the main article container
      // ============================================================

      // Count text-heavy blocks (works for CSS-styled apps without semantic HTML)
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

      function scoreElement(el) {
        const text = (el.innerText || "").trim();
        if (text.length < 300) return -1000;

        const pCount = el.querySelectorAll("p").length;
        const textBlocks = countTextBlocks(el);
        const h1Count = el.querySelectorAll("h1").length;
        const h2Count = el.querySelectorAll("h2").length;
        const headingCount = el.querySelectorAll(
          "h1, h2, h3, h4, h5, h6"
        ).length;
        const liCount = el.querySelectorAll("li").length;
        const codeCount = el.querySelectorAll("pre, code").length;

        // Calculate link density
        const links = el.querySelectorAll("a");
        const linkText = Array.from(links)
          .map((a) => a.innerText || "")
          .join(" ")
          .trim();
        const linkDensity = linkText.length / Math.max(1, text.length);

        // Detect feed/timeline patterns
        const articleCount = el.querySelectorAll("article").length;
        const isFeedLike = articleCount > 2;

        // Base score on text length
        let score = text.length;

        // Reward article structure (semantic HTML bonus)
        if (h1Count >= 1 && h2Count >= 2) {
          score += 3000;
        } else if (h1Count === 1) {
          score += 500;
        }

        // Reward content elements (textBlocks helps CSS-styled apps)
        score += textBlocks * 80;
        score += pCount * 50;
        score += headingCount * 100;
        score += liCount * 20;
        score += codeCount * 30;

        // Penalties
        score -= linkDensity * 2000;
        if (isFeedLike) score -= 5000;
        if (links.length > 50) score -= 1000;

        return score;
      }

      function hasArticleStructure(el) {
        const h1 = el.querySelectorAll("h1").length;
        const h2 = el.querySelectorAll("h2").length;
        const p = el.querySelectorAll("p").length;
        const textBlocks = countTextBlocks(el);
        const text = (el.innerText || "").trim();

        // Path A: Semantic HTML (h1 + h2s + paragraphs)
        const hasSemantic = h1 >= 1 && h2 >= 2 && p >= 3;

        // Path B: CSS-styled apps (substantial text in blocks)
        const hasTextContent = text.length > 2000 && textBlocks >= 5;

        return (hasSemantic || hasTextContent) && text.length > 1000;
      }

      function pickMainCandidate(doc) {
        const candidates = [];
        const add = (el, reason, bonus = 0) => {
          if (el && !candidates.some((c) => c.el === el)) {
            const score = scoreElement(el) + bonus;
            candidates.push({ el, reason, score });
          }
        };

        // Check if body has article structure (simple blogs)
        if (hasArticleStructure(doc.body)) {
          add(doc.body, "body-article", 2000);
        }

        // Priority: Look for single article containers
        const articles = doc.querySelectorAll("article");
        if (articles.length === 1) {
          add(articles[0], "single-article", 1500);
        }

        // Standard content selectors
        const prioritySelectors = [
          ".post-content",
          ".article-content",
          ".entry-content",
          ".post-body",
          ".article-body",
          ".story-body",
          ".blog-post",
          ".blog-content",
          ".markdown-body",
          ".prose",
          ".rich-text",
          "[itemprop='articleBody']",
          "[class*='articleBody']",
          ".content-body",
          ".main-content",
        ];
        for (const sel of prioritySelectors) {
          const el = doc.querySelector(sel);
          if (el) add(el, sel, 1000);
        }

        // Fallback selectors
        add(doc.querySelector("article"), "article", 500);
        add(doc.querySelector("main"), "main", 500);
        add(doc.querySelector("[role=main]"), "role=main", 300);
        add(doc.querySelector(".content"), ".content");
        add(doc.querySelector(".post"), ".post");

        // Heuristic scoring of all potential containers
        const pool = Array.from(
          doc.querySelectorAll("article, main, section, div")
        )
          .filter((el) => {
            const text = (el.innerText || "").trim();
            return text.length >= 500;
          })
          .slice(0, 150);

        for (const el of pool) {
          add(el, "scored");
        }

        // Also add body as fallback
        add(doc.body, "body-fallback");

        // Sort by score
        candidates.sort((a, b) => b.score - a.score);

        // Prefer children only if parent lacks structure AND child is much better
        for (let i = 0; i < candidates.length; i++) {
          const parent = candidates[i];
          if (hasArticleStructure(parent.el)) continue;

          for (let j = i + 1; j < candidates.length; j++) {
            const child = candidates[j];
            if (
              parent.el.contains(child.el) &&
              child.score > parent.score * 0.8
            ) {
              parent.score -= 200;
            }
          }
        }

        candidates.sort((a, b) => b.score - a.score);
        return candidates[0] || { el: doc.body, reason: "body", score: 0 };
      }

      // ============================================================
      // PHASE 3: HTML TO MARKDOWN CONVERSION
      // ============================================================
      function normalizeWhitespace(s) {
        return s
          .replace(/\u00a0/g, " ")
          .replace(/[ \t]+\n/g, "\n")
          .replace(/\n{3,}/g, "\n\n")
          .trim();
      }

      function escapeMdText(text) {
        return text.replace(/([\\`*_{}[\]()#+\-.!>])/g, "\\$1");
      }

      function nodeName(node) {
        return (node.nodeName || "").toLowerCase();
      }

      function isBlock(name) {
        return [
          "p",
          "div",
          "section",
          "article",
          "main",
          "header",
          "footer",
          "aside",
          "nav",
          "pre",
          "blockquote",
          "ul",
          "ol",
          "li",
          "table",
          "hr",
          "h1",
          "h2",
          "h3",
          "h4",
          "h5",
          "h6",
          "figure",
          "figcaption",
        ].includes(name);
      }

      function walk(node, ctx) {
        const name = nodeName(node);

        if (node.nodeType === Node.TEXT_NODE) {
          const t = node.nodeValue || "";
          if (!t.trim()) return "";
          return escapeMdText(t);
        }

        if (node.nodeType !== Node.ELEMENT_NODE) return "";

        // Skip hidden elements
        const style = node.getAttribute("style") || "";
        if (
          /display\s*:\s*none/i.test(style) ||
          /visibility\s*:\s*hidden/i.test(style)
        )
          return "";

        // Skip certain element types entirely
        const skipTags = [
          "button",
          "input",
          "form",
          "svg",
          "canvas",
          "video",
          "audio",
          "iframe",
        ];
        if (skipTags.includes(name)) return "";

        if (name === "br") return "  \n";

        if (/^h[1-6]$/.test(name)) {
          const level = parseInt(name.slice(1), 10);
          const content = inner(node, { ...ctx, inHeading: true });
          const cleaned = normalizeWhitespace(content);
          if (!cleaned) return "";
          return `\n\n${"#".repeat(level)} ${cleaned}\n\n`;
        }

        if (name === "hr") return "\n\n---\n\n";

        if (name === "code" && ctx.inPre) return node.textContent || "";

        if (name === "pre") {
          const code = node.querySelector("code");
          const raw = code ? code.textContent || "" : node.textContent || "";
          if (!raw.trim()) return "";
          let lang = "";
          const cls =
            code?.getAttribute("class") || node.getAttribute("class") || "";
          const m = cls.match(/language-([a-z0-9_-]+)/i);
          if (m) lang = m[1];
          return `\n\n\`\`\`${lang}\n${raw.replace(/\n+$/, "")}\n\`\`\`\n\n`;
        }

        if (name === "code") {
          const raw = node.textContent || "";
          if (!raw.trim()) return "";
          return "`" + raw.replace(/`/g, "\\`") + "`";
        }

        if (name === "strong" || name === "b") {
          const content = inner(node, ctx);
          if (!content.trim()) return "";
          return `**${content}**`;
        }

        if (name === "em" || name === "i") {
          const content = inner(node, ctx);
          if (!content.trim()) return "";
          return `*${content}*`;
        }

        if (name === "a") {
          const href = node.getAttribute("href") || "";
          const label = normalizeWhitespace(inner(node, ctx));

          // Skip empty or useless links
          if (!label && !href) return "";
          if (!label) return "";

          // Skip profile/navigation links
          if (
            href.startsWith("/@") ||
            href.startsWith("/note/") ||
            href.startsWith("/profile/")
          ) {
            return label; // Keep text, drop link
          }

          // Skip anchor-only links
          if (href === "#" || href.startsWith("#")) return label;

          // Skip relative links that look like navigation
          if (/^\/[a-z-]{0,15}$/.test(href)) return label;

          return `[${label}](${href})`;
        }

        if (name === "img") {
          if (ctx.stripImages) return "";
          const alt = node.getAttribute("alt") || "";
          const src = node.getAttribute("src") || "";
          if (!src) return "";
          // Skip tracking pixels and tiny images
          const width = node.getAttribute("width");
          const height = node.getAttribute("height");
          if (
            (width && parseInt(width) < 10) ||
            (height && parseInt(height) < 10)
          )
            return "";
          return `![${escapeMdText(alt)}](${src})`;
        }

        if (name === "blockquote") {
          const content = normalizeWhitespace(inner(node, ctx));
          if (!content) return "";
          const quoted = content
            .split("\n")
            .map((line) => `> ${line}`)
            .join("\n");
          return `\n\n${quoted}\n\n`;
        }

        if (name === "ul") {
          const items = Array.from(node.children).filter(
            (ch) => nodeName(ch) === "li"
          );
          if (items.length === 0) return "";
          const out = items
            .map((li) => normalizeWhitespace(inner(li, ctx)))
            .filter((t) => t)
            .map((t) => `- ${t.replace(/\n/g, "\n  ")}`)
            .join("\n");
          return out ? `\n\n${out}\n\n` : "";
        }

        if (name === "ol") {
          const items = Array.from(node.children).filter(
            (ch) => nodeName(ch) === "li"
          );
          if (items.length === 0) return "";
          const out = items
            .map((li) => normalizeWhitespace(inner(li, ctx)))
            .filter((t) => t)
            .map((t, i) => `${i + 1}. ${t.replace(/\n/g, "\n   ")}`)
            .join("\n");
          return out ? `\n\n${out}\n\n` : "";
        }

        if (name === "li") {
          return normalizeWhitespace(inner(node, ctx));
        }

        if (name === "table") {
          const content = normalizeWhitespace(node.textContent || "");
          return content ? `\n\n${content}\n\n` : "";
        }

        if (name === "p") {
          const content = normalizeWhitespace(inner(node, ctx));
          return content ? `\n\n${content}\n\n` : "";
        }

        if (name === "figure") {
          return inner(node, ctx);
        }

        if (name === "figcaption") {
          const content = normalizeWhitespace(inner(node, ctx));
          return content ? `\n\n*${content}*\n\n` : "";
        }

        const content = inner(node, ctx);
        if (isBlock(name)) return `\n\n${content}\n\n`;
        return content;
      }

      function inner(node, ctx) {
        let out = "";
        for (const child of Array.from(node.childNodes)) {
          out += walk(child, ctx);
        }
        return out;
      }

      // ============================================================
      // PHASE 4: MARKDOWN POST-PROCESSING - Clean up the output
      // ============================================================
      function cleanupMarkdown(md) {
        let lines = md.split("\n");
        let cleaned = [];

        // Patterns to skip entirely
        const skipPatterns = [
          // Standalone numbers (likes, comments, timestamps)
          /^\\?\d{1,6}$/,

          // Relative time indicators
          /^\\?\d{1,2}[hdwmy]$/i,

          // Short timestamps like "Dec 4", "Dec 04"
          /^[A-Z][a-z]{2}\s+\d{1,2}(,?\s+\d{4})?$/,

          // Profile links: [/@user](/@user) or just /@user
          /^\[?\/?@[a-zA-Z0-9_-]+/,

          // Navigation text
          /^(Subscribe|Get app|Sign in|Sign up|Log in|Log out|Share|Copy link|More|Menu|Home|About|Contact|Terms|Privacy|Follow|Unfollow)$/i,

          // Subscription prompts
          /^By subscribing/i,
          /^(Already a subscriber|Not a subscriber)/i,

          // Social actions
          /^\d+\s*(Likes?|Comments?|Replies?|Shares?|Restacks?|Views?)[\s∙]*/i,

          // URL-only lines that look like CDN/image URLs (avatars, etc)
          /^(https?:\/\/)?substackcdn\.com/i,
          /^(https?:\/\/)?substack\.com\/profile/i,

          // Empty brackets or parentheses
          /^\[\s*\]$/,
          /^\(\s*\)$/,

          // Just punctuation
          /^[.,;:!?∙·•\-–—]+$/,

          // "For you" and similar feed headers
          /^For you$/i,
          /^What's on your mind/i,
          /^Discover more/i,

          // Very short lines that are just escaped special chars
          /^\\[.!?#*_\-]+$/,
        ];

        // Link patterns to convert to plain text
        const stripLinkPatterns = [
          /\[([^\]]*)\]\(\/?@[^)]+\)/g, // Profile links
          /\[([^\]]*)\]\(\/note\/[^)]+\)/g, // Note links
          /\[([^\]]*)\]\(\/profile\/[^)]+\)/g, // Profile links
          /\[([^\]]*)\]\(\/#[^)]*\)/g, // Anchor-only links
        ];

        for (let i = 0; i < lines.length; i++) {
          let line = lines[i];
          const trimmed = line.trim();

          // Skip empty lines (we'll normalize later)
          if (!trimmed) {
            cleaned.push(line);
            continue;
          }

          // Check skip patterns
          let skip = false;
          for (const pattern of skipPatterns) {
            if (pattern.test(trimmed)) {
              skip = true;
              break;
            }
          }
          if (skip) continue;

          // Strip certain link types but keep text
          for (const pattern of stripLinkPatterns) {
            line = line.replace(pattern, "$1");
          }

          // Remove image links that are just avatar/profile URLs
          line = line.replace(
            /!\[[^\]]*\]\([^)]*(?:avatar|profile|user)[^)]*\)/gi,
            ""
          );

          // Skip if line became empty after processing
          if (!line.trim()) continue;

          cleaned.push(line);
        }

        // Join and normalize whitespace
        let result = cleaned.join("\n");

        // Remove excessive blank lines
        result = result.replace(/\n{4,}/g, "\n\n\n");

        // Remove leading/trailing whitespace
        result = result.trim();

        // If the result starts with a lot of noise before the first heading,
        // try to find the first heading and trim before it
        const firstHeadingMatch = result.match(/^([\s\S]*?)(\n##?\s+.+)/);
        if (firstHeadingMatch) {
          const preamble = firstHeadingMatch[1];
          // If preamble is mostly short lines/noise, remove it
          const preambleLines = preamble.split("\n").filter((l) => l.trim());
          const avgLineLen =
            preambleLines.reduce((sum, l) => sum + l.length, 0) /
            Math.max(1, preambleLines.length);
          if (preambleLines.length > 5 && avgLineLen < 50) {
            // Looks like noise before the article
            result = result.slice(firstHeadingMatch[1].length).trim();
          }
        }

        return result + "\n";
      }

      function htmlToMarkdown(html, options = {}) {
        const doc = new DOMParser().parseFromString(html, "text/html");
        const body = doc.body;
        const ctx = {
          stripImages: !!options.stripImages,
          inPre: false,
          inHeading: false,
        };

        let md = "";
        for (const child of Array.from(body.childNodes)) {
          md += walk(child, ctx);
        }

        md = normalizeWhitespace(md);
        md = md.replace(/\n{3,}/g, "\n\n").trim() + "\n";
        md = cleanupMarkdown(md);

        return md;
      }

      // ============================================================
      // MAIN EXTRACTION LOGIC
      // ============================================================
      const url = location.href;
      const title = document.title || "";

      // Clone document to avoid mutating the page
      const doc = document.cloneNode(true);
      doc
        .querySelectorAll("script, style, noscript, svg, canvas")
        .forEach((el) => el.remove());

      // Find main content
      const chosen = pickMainCandidate(doc);
      const container = chosen.el
        ? chosen.el.cloneNode(true)
        : doc.body.cloneNode(true);

      // Clean up the container
      removeJunk(container);

      const textLen = (container.innerText || "").trim().length;
      const status = {
        method: chosen.reason,
        score: chosen.score || 0,
        textLength: textLen,
      };

      const html = container.innerHTML || "";
      const markdown = htmlToMarkdown(html, { stripImages });

      return { title, url, markdown, status };
    },
  });

  return res?.[0]?.result;
}

function buildFrontmatter({ title, url, dateStr }) {
  const safeTitle = (title || "").replace(/"/g, '\\"');
  return `---\ntitle: "${safeTitle}"\nsource: "${url}"\ndate: "${dateStr}"\n---\n\n`;
}

async function saveMarkdown({ markdown, filename, subdir }) {
  // Use data URL instead of blob URL (createObjectURL not available in service workers)
  const dataUrl = `data:text/markdown;charset=utf-8,${encodeURIComponent(
    markdown
  )}`;

  const downloadId = await chrome.downloads.download({
    url: dataUrl,
    filename: `${subdir}/${filename}`,
    saveAs: false,
  });

  return downloadId;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (msg?.type === "EXTRACT_AND_CONVERT") {
        const settings = await getSettings();
        const extracted = await extractFromActiveTab(settings.stripImages);

        if (!extracted?.markdown)
          throw new Error("Extraction returned empty markdown");

        const dateStr = formatDateYYYYMMDD(new Date());
        const domain = getDomain(extracted.url);
        const titleSlug = slugify(extracted.title);

        const filename = buildFilename({
          prefix: msg.prefix || settings.defaultPrefix,
          dateStr,
          domain,
          titleSlug,
        });

        const md =
          (settings.includeFrontmatter
            ? buildFrontmatter({
                title: extracted.title,
                url: extracted.url,
                dateStr,
              })
            : "") + extracted.markdown;

        if (msg.action === "copy") {
          // Clipboard write must be done in a document (popup), not service worker.
          sendResponse({
            ok: true,
            markdown: md,
            filename,
            status: extracted.status,
          });
          return;
        }

        const id = await saveMarkdown({
          markdown: md,
          filename,
          subdir: settings.downloadSubdir,
        });
        sendResponse({
          ok: true,
          downloadId: id,
          filename,
          status: extracted.status,
        });
        return;
      }

      if (msg?.type === "GET_SETTINGS") {
        const settings = await getSettings();
        sendResponse({ ok: true, settings });
        return;
      }

      if (msg?.type === "SAVE_SETTINGS") {
        await chrome.storage.sync.set(msg.settings || {});
        const settings = await getSettings();
        sendResponse({ ok: true, settings });
        return;
      }

      sendResponse({ ok: false, error: "Unknown message" });
    } catch (e) {
      sendResponse({ ok: false, error: e?.message || String(e) });
    }
  })();
  return true; // async
});
