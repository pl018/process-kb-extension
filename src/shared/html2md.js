// Lightweight HTML -> Markdown converter (no external deps).
// Covers headings, paragraphs, links, emphasis, strong, lists, code/pre, blockquotes, hr, images (optional).
// Not a full HTML converter, but good enough for blog posts and many docs pages.

function normalizeWhitespace(s) {
  return s.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function escapeMdText(text) {
  // Escape characters that commonly break markdown rendering.
  return text.replace(/([\\`*_{}[\]()#+\-.!>])/g, "\\$1");
}

function textFrom(node) {
  return node.textContent || "";
}

function nodeName(node) {
  return (node.nodeName || "").toLowerCase();
}

function isBlock(name) {
  return ["p","div","section","article","main","header","footer","aside","nav","pre","blockquote","ul","ol","li","table","hr","h1","h2","h3","h4","h5","h6"].includes(name);
}

function walk(node, ctx) {
  const name = nodeName(node);

  // Text node
  if (node.nodeType === Node.TEXT_NODE) {
    const t = node.nodeValue || "";
    if (!t.trim()) return "";
    return escapeMdText(t);
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return "";

  // Skip hidden-ish
  const style = node.getAttribute("style") || "";
  if (/display\s*:\s*none/i.test(style) || /visibility\s*:\s*hidden/i.test(style)) return "";

  // Handle line breaks
  if (name === "br") return "  \n";

  // Headings
  if (/^h[1-6]$/.test(name)) {
    const level = parseInt(name.slice(1), 10);
    const content = inner(node, { ...ctx, inHeading: true });
    return `\n\n${"#".repeat(level)} ${normalizeWhitespace(content)}\n\n`;
  }

  // Horizontal rule
  if (name === "hr") return "\n\n---\n\n";

  // Code / pre
  if (name === "code" && ctx.inPre) {
    // Inside <pre><code>
    return node.textContent || "";
  }
  if (name === "pre") {
    const code = node.querySelector("code");
    const raw = code ? (code.textContent || "") : (node.textContent || "");
    // Try to detect language from class like language-js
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

  // Strong / em
  if (name === "strong" || name === "b") {
    const content = inner(node, ctx);
    return `**${content}**`;
  }
  if (name === "em" || name === "i") {
    const content = inner(node, ctx);
    return `*${content}*`;
  }

  // Links
  if (name === "a") {
    const href = node.getAttribute("href") || "";
    const label = normalizeWhitespace(inner(node, ctx)) || href;
    // If href is missing, treat as text
    if (!href) return label;
    return `[${label}](${href})`;
  }

  // Images (optional)
  if (name === "img") {
    if (ctx.stripImages) return "";
    const alt = node.getAttribute("alt") || "";
    const src = node.getAttribute("src") || "";
    if (!src) return "";
    return `![${escapeMdText(alt)}](${src})`;
  }

  // Blockquote
  if (name === "blockquote") {
    const content = normalizeWhitespace(inner(node, ctx));
    const quoted = content.split("\n").map(line => `> ${line}`).join("\n");
    return `\n\n${quoted}\n\n`;
  }

  // Lists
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
    // handled by parent
    return normalizeWhitespace(inner(node, ctx));
  }

  // Tables: keep as plain text (MVP)
  if (name === "table") {
    const content = normalizeWhitespace(node.textContent || "");
    return content ? `\n\n${content}\n\n` : "";
  }

  // Paragraph-ish
  if (name === "p") {
    const content = normalizeWhitespace(inner(node, ctx));
    return content ? `\n\n${content}\n\n` : "";
  }

  // Default: recurse
  const content = inner(node, ctx);
  // If it's a block, ensure separation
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

export function htmlToMarkdown(html, options = {}) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const body = doc.body;
  const ctx = {
    stripImages: !!options.stripImages,
    inPre: false,
    inHeading: false
  };

  // Mark <pre> context for nested <code>
  for (const pre of Array.from(body.querySelectorAll("pre"))) {
    // no-op; handled in walk via ctx passed; but we set ctx.inPre when walking children manually (not needed now)
  }

  let md = "";
  for (const child of Array.from(body.childNodes)) {
    md += walk(child, ctx);
  }
  md = normalizeWhitespace(md);

  // Minor cleanup: reduce excessive blank lines
  md = md.replace(/\n{3,}/g, "\n\n").trim() + "\n";
  return md;
}
