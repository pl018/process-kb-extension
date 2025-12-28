const DEFAULTS = {
  downloadSubdir: "process-kb",
  prefixes: ["blog", "docs", "inbox"],
  defaultPrefix: "inbox",
  stripImages: true,
  includeFrontmatter: true
};

const el = (id) => document.getElementById(id);

function uniqueClean(prefixes) {
  const out = [];
  const seen = new Set();
  for (const p of prefixes) {
    const v = (p || "").trim();
    if (!v) continue;
    if (seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

function renderList(prefixes) {
  const ul = el("prefixList");
  ul.innerHTML = "";
  for (const p of prefixes) {
    const li = document.createElement("li");
    li.className = "item";

    const left = document.createElement("span");
    left.className = "pill";
    left.textContent = p;

    const btn = document.createElement("button");
    btn.textContent = "Remove";
    btn.addEventListener("click", () => {
      const updated = prefixes.filter(x => x !== p);
      setState({ prefixes: updated, defaultPrefix: updated.includes(state.defaultPrefix) ? state.defaultPrefix : (updated[0] || "inbox") });
    });

    li.appendChild(left);
    li.appendChild(btn);
    ul.appendChild(li);
  }
}

function renderDefaultSelect(prefixes, selected) {
  const sel = el("defaultPrefix");
  sel.innerHTML = "";
  for (const p of prefixes) {
    const opt = document.createElement("option");
    opt.value = p;
    opt.textContent = p;
    if (p === selected) opt.selected = true;
    sel.appendChild(opt);
  }
}

let state = { ...DEFAULTS };

function setState(patch) {
  state = { ...state, ...patch };
  state.prefixes = uniqueClean(state.prefixes);
  if (!state.prefixes.length) state.prefixes = ["inbox"];
  if (!state.prefixes.includes(state.defaultPrefix)) state.defaultPrefix = state.prefixes[0];

  el("downloadSubdir").value = state.downloadSubdir;
  el("includeFrontmatter").checked = !!state.includeFrontmatter;
  el("stripImages").checked = !!state.stripImages;

  renderList(state.prefixes);
  renderDefaultSelect(state.prefixes, state.defaultPrefix);
}

async function load() {
  const stored = await chrome.storage.sync.get(DEFAULTS);
  setState(stored);
}

async function save() {
  const payload = {
    downloadSubdir: el("downloadSubdir").value.trim() || "process-kb",
    prefixes: state.prefixes,
    defaultPrefix: el("defaultPrefix").value,
    includeFrontmatter: el("includeFrontmatter").checked,
    stripImages: el("stripImages").checked
  };

  await chrome.storage.sync.set(payload);
  el("status").textContent = "Saved.";
  setTimeout(() => (el("status").textContent = ""), 1200);
}

document.addEventListener("DOMContentLoaded", () => {
  load();

  el("addPrefix").addEventListener("click", () => {
    const v = el("newPrefix").value.trim();
    if (!v) return;
    el("newPrefix").value = "";
    setState({ prefixes: [...state.prefixes, v] });
  });

  el("defaultPrefix").addEventListener("change", () => {
    setState({ defaultPrefix: el("defaultPrefix").value });
  });

  el("save").addEventListener("click", () => save());
});
