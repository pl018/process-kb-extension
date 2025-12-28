export function slugify(input) {
  const s = (input || "").toString().trim().toLowerCase();
  if (!s) return "page";
  return s
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "page";
}

export function sanitizeFilename(name) {
  // Windows-safe, generally safe elsewhere.
  return (name || "page")
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160) || "page";
}

export function formatDateYYYYMMDD(d = new Date()) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}${mm}${dd}`;
}

export function getDomain(url) {
  try {
    const hostname = new URL(url).hostname.replace(/^www\./, "");
    // Extract main domain (remove TLD and subdomains)
    // e.g., "blog.example.com" -> "example", "substack.com" -> "substack"
    const parts = hostname.split(".");
    if (parts.length >= 2) {
      // Return second-to-last part (the main domain before TLD)
      return parts[parts.length - 2];
    }
    return parts[0] || "unknown";
  } catch {
    return "unknown";
  }
}

export function buildFilename({ prefix, dateStr, domain, titleSlug }) {
  const safePrefix = sanitizeFilename(prefix || "inbox").replace(/\s+/g, "-");
  const safeDomain = sanitizeFilename(domain).replace(/\s+/g, "-");
  const safeSlug = sanitizeFilename(titleSlug).replace(/\s+/g, "-");
  
  // Calculate max title length to keep total filename under 50 chars
  // Format: prefix_dateStr_domain_title.md
  // Account for: 3 underscores + ".md" (3 chars) = 6 extra chars
  const maxFilenameLength = 50;
  const baseLength = safePrefix.length + dateStr.length + safeDomain.length + 6; // 6 = 3 underscores + ".md"
  const maxTitleLength = maxFilenameLength - baseLength;
  
  const truncatedSlug = maxTitleLength > 0 && safeSlug.length > maxTitleLength
    ? safeSlug.slice(0, maxTitleLength).replace(/-+$/, "")
    : safeSlug;
  
  return `${safePrefix}_${dateStr}_${safeDomain}_${truncatedSlug}.md`;
}
