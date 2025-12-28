const el = (id) => document.getElementById(id);

async function bg(msg) {
  return await chrome.runtime.sendMessage(msg);
}

function setStatus(text, isError = false) {
  const s = el("status");
  s.textContent = text || "";
  s.style.color = isError ? "crimson" : "";
}

function fillPrefixes(prefixes, selected) {
  const sel = el("prefixSelect");
  sel.innerHTML = "";
  for (const p of prefixes) {
    const opt = document.createElement("option");
    opt.value = p;
    opt.textContent = p;
    if (p === selected) opt.selected = true;
    sel.appendChild(opt);
  }
}

async function loadSettings() {
  const res = await bg({ type: "GET_SETTINGS" });
  if (!res.ok) throw new Error(res.error);
  return res.settings;
}

async function extractAndConvert(action) {
  setStatus("Working...");
  const prefix = el("prefixSelect").value;

  const res = await bg({ type: "EXTRACT_AND_CONVERT", action, prefix });
  if (!res.ok) throw new Error(res.error);

  const status = res.status || {};
  const meta = `(${status.method || "unknown"}, text=${status.textLength || 0})`;

  if (action === "copy") {
    // Clipboard write must happen here (popup context)
    await navigator.clipboard.writeText(res.markdown);
    el("previewArea").value = res.markdown;
    setStatus(`Copied. ${meta}`);
  } else {
    setStatus(`Saved: ${res.filename} ${meta}`);
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    const settings = await loadSettings();
    fillPrefixes(settings.prefixes || ["inbox"], settings.defaultPrefix || "inbox");

    el("saveBtn").addEventListener("click", () => extractAndConvert("save").catch(e => {
      setStatus(e.message, true);
    }));

    el("copyBtn").addEventListener("click", () => extractAndConvert("copy").catch(e => {
      setStatus(e.message, true);
    }));

    el("openOptions").addEventListener("click", async (e) => {
      e.preventDefault();
      if (chrome.runtime.openOptionsPage) chrome.runtime.openOptionsPage();
    });

    setStatus(`Ready. Downloads/${settings.downloadSubdir || "process-kb"}/`);
  } catch (e) {
    setStatus(e.message, true);
  }
});
