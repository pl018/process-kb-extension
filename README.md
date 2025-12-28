# Process KB (Chrome Extension)

Extracts the main text-heavy content from the current tab and saves it as Markdown to:

`Downloads/process-kb/` (configurable)

Filenames look like:

`prefix__YYYY-MM-DD__domain__slug.md`

## Install (Developer Mode)

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select this folder

## Use

- Click the extension icon
- Choose a prefix (blog/docs/inbox/etc.)
- Click **Save .md** (downloads into the configured subfolder)
- Or **Copy** to copy Markdown to clipboard (also shows preview)

## Options

- Right-click the extension icon → **Options** (or click Options in popup)
- Edit:
  - Download subfolder (default: `process-kb`)
  - Prefix list + default prefix
  - Formatting toggles (frontmatter, strip images)

## Notes / Limitations

- Extraction is intentionally simple and tag-driven:
  - Picks a root container in priority order: `article` → `main` → `body`
  - Removes obvious chrome: `nav`, `header`, `footer`, `aside`
  - Emits only: headings (`h1`/`h2`/`h3`), paragraphs (`p`), and lists (`ul`/`ol`)
- Some pages include inline “cards” (e.g. a stats block inside the flow of content). Those may still come through because this approach avoids aggressive “junk” heuristics by design.
- Some JS-heavy sites may produce imperfect results if content hasn’t rendered yet. If you see very short output, try reloading or scrolling to let the page finish rendering, then run again.
- If a filename already exists, Chrome may auto-rename the download with `(1)`, `(2)`, etc., depending on your browser settings.
