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

- Extraction is heuristic (article/main/scored containers). It should avoid nav/sidebars/footers on most blog posts.
- Some JS-heavy docs sites may still produce imperfect results. If you see very short output, try reloading or scrolling to let the page finish rendering, then run again.
- If a filename already exists, Chrome may auto-rename the download with `(1)`, `(2)`, etc., depending on your browser settings.
