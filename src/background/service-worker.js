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
      // SIMPLE TAG-DRIVEN EXTRACTION (no scoring, no broad class nuking)
      // ============================================================
      // Keep: headings, paragraphs, lists
      // Drop: nav/header/footer/aside and other obvious chrome
      {
        const url = location.href;
        const title = document.title || "";

        const root =
          document.querySelector("article") ||
          document.querySelector("main") ||
          document.body;

        const container = (root || document.body).cloneNode(true);
        container
          .querySelectorAll(
            [
              "nav",
              "header",
              "footer",
              "aside",
              "[role=banner]",
              "[role=navigation]",
              "[role=contentinfo]",
              "[role=complementary]",
              "script",
              "style",
              "noscript",
              "iframe",
              "svg",
              "canvas",
              "form",
              "button",
              "input",
              "textarea",
              "select",
            ].join(",")
          )
          .forEach((el) => el.remove());

        const clean = (s) =>
          (s || "")
            .replace(/\u00a0/g, " ")
            .replace(/[ \t]+\n/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();

        function ulToMd(ul) {
          const items = Array.from(ul.children).filter(
            (ch) => (ch.tagName || "").toLowerCase() === "li"
          );
          const lines = [];
          for (const li of items) {
            const txt = clean(li.innerText || li.textContent || "");
            if (!txt) continue;
            const formatted = txt
              .split("\n")
              .map((l, idx) => (idx === 0 ? `- ${l}` : `  ${l}`));
            lines.push(formatted.join("\n"));
          }
          return lines.join("\n");
        }

        function olToMd(ol) {
          const items = Array.from(ol.children).filter(
            (ch) => (ch.tagName || "").toLowerCase() === "li"
          );
          const lines = [];
          for (let i = 0; i < items.length; i++) {
            const li = items[i];
            const txt = clean(li.innerText || li.textContent || "");
            if (!txt) continue;
            const formatted = txt
              .split("\n")
              .map((l, idx) => (idx === 0 ? `${i + 1}. ${l}` : `   ${l}`));
            lines.push(formatted.join("\n"));
          }
          return lines.join("\n");
        }

        const blocks = Array.from(
          container.querySelectorAll("h1,h2,h3,p,ul,ol")
        );
        const parts = [];

        for (const el of blocks) {
          const tag = (el.tagName || "").toLowerCase();
          if (tag === "h1") {
            const t = clean(el.innerText || el.textContent || "");
            if (t) parts.push(`# ${t}`);
          } else if (tag === "h2") {
            const t = clean(el.innerText || el.textContent || "");
            if (t) parts.push(`## ${t}`);
          } else if (tag === "h3") {
            const t = clean(el.innerText || el.textContent || "");
            if (t) parts.push(`### ${t}`);
          } else if (tag === "p") {
            const t = clean(el.innerText || el.textContent || "");
            if (t) parts.push(t);
          } else if (tag === "ul") {
            const md = ulToMd(el);
            if (md) parts.push(md);
          } else if (tag === "ol") {
            const md = olToMd(el);
            if (md) parts.push(md);
          }
        }

        const markdown = parts.join("\n\n").trim() + "\n";
        const status = {
          method: "tags:h1,h2,h3,p,ul,ol",
          textLength: markdown.trim().length,
        };

        return { title, url, markdown, status };
      }

      // ============================================================
      // PHASE 1: DOM CLEANUP - Remove junk elements before extraction
      // ============================================================
      function removeJunk(root) {
        const selectors = [
          // Structural chrome
          "nav",
          "footer",
          "aside",
          // Keep in-article headers (titles/subtitles) — remove only outer headers
          "header:not(article header):not(main header):not([role=main] header)",
          "[role=banner]",
          "[role=navigation]",
          "[role=contentinfo]",
          "[role=complementary]",

          // Generic “noise” buckets (intentionally broad, not site-specific)
          "[class*='breadcrumb' i]",
          "[class*='pagination' i]",
          "[class*='cookie' i]",
          "[class*='consent' i]",
          "[class*='modal' i]",
          "[class*='popup' i]",
          "[class*='overlay' i]",

          // Ads / promos / newsletters / subscriptions
          "[class*='ad' i]",
          "[id*='ad' i]",
          "[class*='advert' i]",
          "[class*='promo' i]",
          "[class*='sponsor' i]",
          "[class*='subscribe' i]",
          "[id*='subscribe' i]",
          "[class*='newsletter' i]",
          "[class*='signup' i]",

          // Social + comments (broad but generic)
          "[class*='share' i]",
          "[id*='share' i]",
          "[class*='social' i]",
          "[class*='like' i]",
          "[class*='reaction' i]",
          "[class*='comment' i]",
          "[id*='comment' i]",
          "[aria-label*='comment' i]",
          "[aria-label*='reply' i]",
          "[aria-label*='share' i]",
          "[aria-label*='like' i]",
          "[aria-label*='subscribe' i]",

          // Search UI (but not content)
          "nav form",
          "header form",
          "footer form",
          "form[role=search]",
          "input[type=search]",

          // Always safe to remove
          "script",
          "style",
          "noscript",
          "iframe",
          "svg",
          "canvas",
          // Generic hidden helpers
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
      function scoreElement(el) {
        // Simple, generic scoring: reward text + paragraphs + headings; penalize link-heavy blocks.
        const text = (el.innerText || "").trim();
        if (text.length < 200) return 0;

        const pCount = el.querySelectorAll("p").length;
        const headingCount = el.querySelectorAll(
          "h1, h2, h3, h4, h5, h6"
        ).length;
        const liCount = el.querySelectorAll("li").length;

        const links = el.querySelectorAll("a");
        const linkText = Array.from(links)
          .map((a) => (a.innerText || "").trim())
          .join(" ")
          .trim();
        const linkLen = linkText.length;
        const textLen = text.length;
        const linkPenalty = linkLen / Math.max(1, textLen);

        const htmlLen = (el.innerHTML || "").length;
        const density = textLen / Math.max(1, htmlLen);

        let score =
          textLen +
          pCount * 200 +
          headingCount * 150 +
          liCount * 50 +
          density * 500 -
          linkPenalty * 1500;

        // Penalize feed-like containers (lots of nested articles)
        const nestedArticles = el.querySelectorAll("article").length;
        if (nestedArticles > 2) score -= 3000;

        return score;
      }

      function pickMainCandidate(doc) {
        const candidates = [];
        const add = (el, reason) => {
          if (!el) return;
          candidates.push({ el, reason, score: scoreElement(el) });
        };

        // Prefer semantic containers when they exist
        add(doc.querySelector("article"), "article");
        add(doc.querySelector("main"), "main");
        add(doc.querySelector("[role=main]"), "role=main");

        // Generic “common” containers (not site-specific)
        const common = [
          ".content",
          ".post",
          ".article",
          ".entry-content",
          ".markdown-body",
          ".docs",
          ".documentation",
          ".doc",
        ];
        for (const sel of common) add(doc.querySelector(sel), sel);

        // Heuristic: best-scoring among likely containers
        const pool = Array.from(
          doc.querySelectorAll("article, main, section, div")
        )
          .filter((el) => (el.innerText || "").trim().length >= 400)
          .slice(0, 200);

        let best = { el: null, reason: "scored", score: 0 };
        for (const el of pool) {
          const s = scoreElement(el);
          if (s > best.score) best = { el, reason: "scored", score: s };
        }
        if (best.el) candidates.push(best);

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

          // URL-only lines that look like asset/profile/tracking URLs
          /^https?:\/\/\S*(?:avatar|gravatar|profile|user|cdn|analytics|doubleclick)\S*$/i,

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

      // Pre-clean document so scoring doesn't get distracted by navigation/comments/etc.
      removeJunk(doc);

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
