// ============================================================
// DOM CLEANUP - Remove junk elements before extraction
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
// CONTENT SCORING - Find the main article container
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
  const headingCount = el.querySelectorAll("h1, h2, h3, h4, h5, h6").length;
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
  const pool = Array.from(doc.querySelectorAll("article, main, section, div"))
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
      if (parent.el.contains(child.el) && child.score > parent.score * 0.8) {
        parent.score -= 200;
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0] || { el: doc.body, reason: "body", score: 0 };
}

// ============================================================
// MAIN EXTRACTION FUNCTION
// ============================================================
export function extractMainContent() {
  const url = location.href;
  const title = document.title || "";

  // Clone document to avoid mutating the page
  const doc = document.cloneNode(true);
  doc.querySelectorAll("script, style, noscript, svg, canvas").forEach((el) =>
    el.remove()
  );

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

  // Return HTML for conversion by service worker
  const html = container.innerHTML || "";
  return { title, url, html, status };
}
