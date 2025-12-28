function removeJunk(root) {
  const selectors = [
    "nav", "header", "footer", "aside",
    "[role=banner]", "[role=navigation]", "[role=contentinfo]",
    ".nav", ".navbar", ".header", ".footer", ".sidebar",
    ".toc", ".table-of-contents", ".breadcrumbs", ".breadcrumb",
    ".cookie", ".cookies", ".cookie-banner", ".consent",
    ".ads", ".advert", ".ad", ".promo",
    "form", "button", "input", "select", "textarea"
  ];
  for (const sel of selectors) {
    root.querySelectorAll(sel).forEach(el => el.remove());
  }
  // Remove empty elements
  root.querySelectorAll("*").forEach(el => {
    if (el.children.length === 0 && !(el.textContent || "").trim()) {
      // keep <img> etc? — nah for MVP
      el.remove();
    }
  });
}

function scoreElement(el) {
  // Simple heuristic: prefer lots of text and paragraphs, penalize links.
  const text = (el.innerText || "").trim();
  if (text.length < 200) return 0;

  const pCount = el.querySelectorAll("p").length;
  const liCount = el.querySelectorAll("li").length;
  const linkText = Array.from(el.querySelectorAll("a")).map(a => (a.innerText||"")).join(" ");
  const linkLen = linkText.trim().length;

  const textLen = text.length;
  const density = textLen / Math.max(1, (el.innerHTML || "").length);

  // Penalize heavy nav/link blocks
  const linkPenalty = linkLen / Math.max(1, textLen);

  return (textLen * 1.0) + (pCount * 200) + (liCount * 50) + (density * 500) - (linkPenalty * 1500);
}

function pickMainCandidate(doc) {
  const candidates = [];
  const add = (el, reason) => {
    if (!el) return;
    candidates.push({ el, reason, score: scoreElement(el) });
  };

  add(doc.querySelector("article"), "article");
  add(doc.querySelector("main"), "main");
  add(doc.querySelector("[role=main]"), "role=main");
  // Common content containers
  const common = [".content", ".post", ".article", ".markdown-body", ".docs", ".documentation", ".doc", ".entry-content"];
  for (const sel of common) add(doc.querySelector(sel), sel);

  // Heuristic: best-scoring among sections/divs
  const pool = Array.from(doc.querySelectorAll("article, main, section, div"))
    .filter(el => el && (el.innerText || "").trim().length >= 400)
    .slice(0, 250); // cap for performance

  let best = { el: null, reason: "scored", score: 0 };
  for (const el of pool) {
    const s = scoreElement(el);
    if (s > best.score) best = { el, reason: "scored", score: s };
  }
  if (best.el) candidates.push(best);

  // choose best score overall
  candidates.sort((a,b) => b.score - a.score);
  return candidates[0] || { el: doc.body, reason: "body", score: 0 };
}

export function extractMainContent() {
  const url = location.href;
  const title = document.title || "";
  // Clone to avoid mutating the page
  const doc = document.cloneNode(true);

  // Remove scripts/styles
  doc.querySelectorAll("script, style, noscript").forEach(el => el.remove());

  const chosen = pickMainCandidate(doc);
  const container = chosen.el ? chosen.el.cloneNode(true) : doc.body.cloneNode(true);

  removeJunk(container);

  const textLen = (container.innerText || "").trim().length;
  const status = {
    method: chosen.reason,
    score: chosen.score || 0,
    textLength: textLen
  };

  // Wrap in a minimal HTML doc for conversion
  const html = container.innerHTML || "";
  return { title, url, html, status };
}
