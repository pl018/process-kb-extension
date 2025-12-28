import { slugify, formatDateYYYYMMDD, getDomain, buildFilename } from "../shared/util.js";

const DEFAULTS = {
  downloadSubdir: "process-kb",
  prefixes: ["blog", "docs", "inbox"],
  defaultPrefix: "inbox",
  stripImages: true,
  includeFrontmatter: true
};

async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULTS);
  return { ...DEFAULTS, ...stored };
}

async function extractFromActiveTab(stripImages) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("No active tab");

  // Inject module code by providing files and then running a function that calls extractMainContent
  // MV3: executeScript can run a function, but imports aren't supported there; so we inject file that defines extractMainContent.
  const res = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: "ISOLATED",
    // Inject the module file as a classic script by bundling? Not available.
    // So we inline a small wrapper that reimplements extraction if module import isn't possible.
    // We'll instead inject code by string that contains extraction logic copied from content/extract.js.
    args: [stripImages],
    func: (stripImages) => {
      function removeJunk(root) {
        // Comprehensive list of elements to remove
        const selectors = [
          // Navigation and structure
          "nav", "header", "footer", "aside",
          "[role=banner]", "[role=navigation]", "[role=contentinfo]", "[role=complementary]",
          ".nav", ".navbar", ".navigation", ".header", ".footer", ".sidebar", ".side-bar",
          ".toc", ".table-of-contents", ".breadcrumbs", ".breadcrumb",

          // Ads and promotions
          ".ads", ".advert", ".ad", ".advertisement", ".promo", ".promotion", ".sponsored",
          "[class*='advertisement']", "[id*='advertisement']",

          // Subscription and CTAs
          ".subscribe", ".subscription", ".newsletter", ".signup", ".sign-up", ".cta",
          "[class*='subscribe']", "[class*='newsletter']", "[class*='signup']",

          // Social and sharing
          ".share", ".social", ".sharing", ".social-share", ".share-buttons",
          "[class*='share']", "[class*='social']",

          // Comments
          ".comments", ".comment", ".comment-section", "#comments", "[class*='comment']",

          // Cookies and consent
          ".cookie", ".cookies", ".cookie-banner", ".consent", ".gdpr",

          // Related content
          ".related", ".recommended", ".suggestions", ".more-stories",
          "[class*='related']", "[class*='recommend']",

          // Forms and interactive elements
          "form", "button:not(pre button)", "input", "select", "textarea",

          // Author/meta (often duplicated)
          ".author-bio", ".byline:first-of-type", ".meta:first-of-type"
        ];

        for (const sel of selectors) {
          root.querySelectorAll(sel).forEach(el => el.remove());
        }

        // Remove elements with very high link density (likely navigation)
        root.querySelectorAll("*").forEach(el => {
          const text = (el.innerText || "").trim();
          const textLen = text.length;
          if (textLen > 0 && textLen < 300) {
            const linkText = Array.from(el.querySelectorAll("a")).map(a => (a.innerText||"")).join("");
            const linkRatio = linkText.length / textLen;
            // If >70% of text is links and it's short, probably navigation
            if (linkRatio > 0.7) el.remove();
          }
        });

        // Remove empty elements
        root.querySelectorAll("*").forEach(el => {
          if (el.children.length === 0 && !(el.textContent || "").trim()) el.remove();
        });
      }
      function scoreElement(el) {
        const text = (el.innerText || "").trim();
        if (text.length < 200) return 0;
        const pCount = el.querySelectorAll("p").length;
        const liCount = el.querySelectorAll("li").length;
        const linkText = Array.from(el.querySelectorAll("a")).map(a => (a.innerText||"")).join(" ");
        const linkLen = linkText.trim().length;
        const textLen = text.length;
        const density = textLen / Math.max(1, (el.innerHTML || "").length);
        const linkPenalty = linkLen / Math.max(1, textLen);
        return (textLen * 1.0) + (pCount * 200) + (liCount * 50) + (density * 500) - (linkPenalty * 1500);
      }
      function pickMainCandidate(doc) {
        const candidates = [];
        const add = (el, reason) => { if (el) candidates.push({ el, reason, score: scoreElement(el) }); };
        add(doc.querySelector("article"), "article");
        add(doc.querySelector("main"), "main");
        add(doc.querySelector("[role=main]"), "role=main");
        const common = [".content", ".post", ".article", ".markdown-body", ".docs", ".documentation", ".doc", ".entry-content"];
        for (const sel of common) add(doc.querySelector(sel), sel);

        const pool = Array.from(doc.querySelectorAll("article, main, section, div"))
          .filter(el => el && (el.innerText || "").trim().length >= 400)
          .slice(0, 250);
        let best = { el: null, reason: "scored", score: 0 };
        for (const el of pool) {
          const s = scoreElement(el);
          if (s > best.score) best = { el, reason: "scored", score: s };
        }
        if (best.el) candidates.push(best);
        candidates.sort((a,b) => b.score - a.score);
        return candidates[0] || { el: doc.body, reason: "body", score: 0 };
      }

      // HTML to Markdown converter (inlined to run in content script context where DOMParser is available)
      function normalizeWhitespace(s) {
        return s.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
      }
      function escapeMdText(text) {
        return text.replace(/([\\`*_{}[\]()#+\-.!>])/g, "\\$1");
      }
      function nodeName(node) {
        return (node.nodeName || "").toLowerCase();
      }
      function isBlock(name) {
        return ["p","div","section","article","main","header","footer","aside","nav","pre","blockquote","ul","ol","li","table","hr","h1","h2","h3","h4","h5","h6"].includes(name);
      }
      function walk(node, ctx) {
        const name = nodeName(node);
        if (node.nodeType === Node.TEXT_NODE) {
          const t = node.nodeValue || "";
          if (!t.trim()) return "";
          return escapeMdText(t);
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return "";
        const style = node.getAttribute("style") || "";
        if (/display\s*:\s*none/i.test(style) || /visibility\s*:\s*hidden/i.test(style)) return "";
        if (name === "br") return "  \n";
        if (/^h[1-6]$/.test(name)) {
          const level = parseInt(name.slice(1), 10);
          const content = inner(node, { ...ctx, inHeading: true });
          return `\n\n${"#".repeat(level)} ${normalizeWhitespace(content)}\n\n`;
        }
        if (name === "hr") return "\n\n---\n\n";
        if (name === "code" && ctx.inPre) return node.textContent || "";
        if (name === "pre") {
          const code = node.querySelector("code");
          const raw = code ? (code.textContent || "") : (node.textContent || "");
          let lang = "";
          const cls = (code?.getAttribute("class") || node.getAttribute("class") || "");
          const m = cls.match(/language-([a-z0-9_-]+)/i);
          if (m) lang = m[1];
          return `\n\n\`\`\`${lang}\n${raw.replace(/\n+$/,"")}\n\`\`\`\n\n`;
        }
        if (name === "code") {
          const raw = node.textContent || "";
          return "`" + raw.replace(/`/g, "\\`") + "`";
        }
        if (name === "strong" || name === "b") {
          const content = inner(node, ctx);
          return `**${content}**`;
        }
        if (name === "em" || name === "i") {
          const content = inner(node, ctx);
          return `*${content}*`;
        }
        if (name === "a") {
          const href = node.getAttribute("href") || "";
          const label = normalizeWhitespace(inner(node, ctx)) || href;
          if (!href) return label;
          return `[${label}](${href})`;
        }
        if (name === "img") {
          if (ctx.stripImages) return "";
          const alt = node.getAttribute("alt") || "";
          const src = node.getAttribute("src") || "";
          if (!src) return "";
          return `![${escapeMdText(alt)}](${src})`;
        }
        if (name === "blockquote") {
          const content = normalizeWhitespace(inner(node, ctx));
          const quoted = content.split("\n").map(line => `> ${line}`).join("\n");
          return `\n\n${quoted}\n\n`;
        }
        if (name === "ul") {
          const items = Array.from(node.children).filter(ch => nodeName(ch) === "li");
          const out = items.map(li => `- ${normalizeWhitespace(inner(li, ctx)).replace(/\n/g, "\n  ")}`).join("\n");
          return `\n\n${out}\n\n`;
        }
        if (name === "ol") {
          const items = Array.from(node.children).filter(ch => nodeName(ch) === "li");
          const out = items.map((li, i) => `${i+1}. ${normalizeWhitespace(inner(li, ctx)).replace(/\n/g, "\n   ")}`).join("\n");
          return `\n\n${out}\n\n`;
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
      function htmlToMarkdown(html, options = {}) {
        const doc = new DOMParser().parseFromString(html, "text/html");
        const body = doc.body;
        const ctx = {
          stripImages: !!options.stripImages,
          inPre: false,
          inHeading: false
        };
        let md = "";
        for (const child of Array.from(body.childNodes)) {
          md += walk(child, ctx);
        }
        md = normalizeWhitespace(md);
        md = md.replace(/\n{3,}/g, "\n\n").trim() + "\n";
        return md;
      }

      const url = location.href;
      const title = document.title || "";
      const doc = document.cloneNode(true);
      doc.querySelectorAll("script, style, noscript").forEach(el => el.remove());
      const chosen = pickMainCandidate(doc);
      const container = chosen.el ? chosen.el.cloneNode(true) : doc.body.cloneNode(true);
      removeJunk(container);
      const textLen = (container.innerText || "").trim().length;
      const status = { method: chosen.reason, score: chosen.score || 0, textLength: textLen };
      const html = container.innerHTML || "";
      const markdown = htmlToMarkdown(html, { stripImages });
      return { title, url, markdown, status };
    }
  });

  return res?.[0]?.result;
}

function buildFrontmatter({ title, url, dateStr }) {
  const safeTitle = (title || "").replace(/"/g, '\\"');
  return `---\ntitle: "${safeTitle}"\nsource: "${url}"\ndate: "${dateStr}"\n---\n\n`;
}

async function saveMarkdown({ markdown, filename, subdir }) {
  // Use data URL instead of blob URL (createObjectURL not available in service workers)
  const dataUrl = `data:text/markdown;charset=utf-8,${encodeURIComponent(markdown)}`;

  const downloadId = await chrome.downloads.download({
    url: dataUrl,
    filename: `${subdir}/${filename}`,
    saveAs: false
  });

  return downloadId;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (msg?.type === "EXTRACT_AND_CONVERT") {
        const settings = await getSettings();
        const extracted = await extractFromActiveTab(settings.stripImages);

        if (!extracted?.markdown) throw new Error("Extraction returned empty markdown");

        const dateStr = formatDateYYYYMMDD(new Date());
        const domain = getDomain(extracted.url);
        const titleSlug = slugify(extracted.title);

        const filename = buildFilename({
          prefix: msg.prefix || settings.defaultPrefix,
          dateStr,
          domain,
          titleSlug
        });

        const md = (settings.includeFrontmatter ? buildFrontmatter({ title: extracted.title, url: extracted.url, dateStr }) : "") + extracted.markdown;

        if (msg.action === "copy") {
          // Clipboard write must be done in a document (popup), not service worker.
          sendResponse({ ok: true, markdown: md, filename, status: extracted.status });
          return;
        }

        const id = await saveMarkdown({ markdown: md, filename, subdir: settings.downloadSubdir });
        sendResponse({ ok: true, downloadId: id, filename, status: extracted.status });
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
