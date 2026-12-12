<p align="center">
  <img src="assets/banner.png" alt="ClassTree – Classroom Course Downloader" width="100%">
</p>

<p align="center">
  <img alt="Manifest V3" src="https://img.shields.io/badge/Chrome-Manifest%20V3-1a73e8">
  <img alt="Version" src="https://img.shields.io/badge/version-1.1.1-6334dc">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-green">
  <img alt="No API login" src="https://img.shields.io/badge/OAuth-not%20required-orange">
</p>

**ClassTree** is a Chrome extension that downloads a whole Google Classroom course to your computer and keeps it organised **exactly the way your teacher organised it**.

```
FAST NUCES/
└── 7th Semester/
    └── Information Security/
        ├── Week 1 – Introduction/
        │   ├── Lecture 1/
        │   │   └── Lecture 1.pptx
        │   └── Reading list/
        │       └── Links.txt
        ├── Week 2 – Cryptography/
        │   └── Lecture 2/
        │       ├── Lecture 2.pdf
        │       └── Lab 2.docx
        └── No topic/
            └── Announcement – quiz date/        (empty items still get a folder)
```

<p align="center">
  <img src="assets/screenshot-download.png" alt="ClassTree download screen" width="48%">
  <img src="assets/screenshot-settings.png" alt="ClassTree settings screen with theme picker" width="48%">
</p>

## Why ClassTree?

| | ClassTree | API-based downloaders |
|---|---|---|
| Sign-in | None – uses the Classroom tab you already have open | Google OAuth (often blocked by university admins / 2SV policies) |
| Folder layout | `University / Semester / Course / Topic / Item / files` | Usually flat or one folder per course |
| Empty items | Still get a folder | Skipped |
| Google Docs / Slides / Sheets | Exported to `.docx` / `.pptx` / `.xlsx` | Varies |
| Links (YouTube etc.) | Saved to `Links.txt` in the item's folder | Varies |
| Weak internet | Optional retry / stall detection / offline pause / patient scan | – |

## Features

- **Only four questions** – university, semester, course and a destination folder. Everything else is read from Classroom, nothing is hard-coded.
- **Faithful mirror** of the Classwork tab: topics → items → attachments.
- **Any attachment type** – Drive files are downloaded as they are; Docs, Slides and Sheets are exported.
- **Safe to re-run** – files that already exist are skipped, so you can update a course folder later.
- **Resilient scanning** – layered detection rules with backup rules and a health check that warns you when Classroom looks different from what the extension expects.
- **Optional slow-connection tools** (Settings tab, all off by default): patient attachment reading, retry failed downloads, pause when offline, slow-connection mode, a download report and *Retry failed files*.
- **Privacy-friendly bug reports** – built from counts and tag names only; never course text.
- **Nine built-in themes** – colourful (Classic, Ocean, Sunset, Candy) and clean (Graphite, Daylight, Sage, Navy, Mono) – plus your own colours that you can name, save and delete.
- **Friendly activity panel** – live counters, a per-file list (saved, skipped, failed, retrying, paused) and a "Behind the scenes" timeline. The full technical log is one click away.
- **Local only** – no servers, no analytics, no accounts. See [PRIVACY.md](PRIVACY.md).

## Install (unpacked)

1. Download or clone this repository.
2. Open `chrome://extensions` and switch on **Developer mode**.
3. Click **Load unpacked** and choose this folder.
4. Pin the ClassTree icon to the toolbar.

Works in Chromium-based desktop browsers that support the File System Access API (Chrome, Edge, Brave, Opera). Not supported on mobile, Firefox or Safari.

## Use

1. Open your course in Google Classroom (any tab of that course). No course tab open? Use the **Open Google Classroom** button.
2. Click the ClassTree icon and fill in **University**, **Semester** and **Course name**.
3. Press **Choose destination folder…** – pick a folder such as `E:\University` (Chrome does not allow a bare drive root like `E:\`).
4. Press **Scan & download everything**. The Classwork tab briefly comes to the front while ClassTree reads it; you can then switch away.

## How it works

1. **Scan** – an injected script reads the Classwork tab: topics (headings), items, then opens every item so Classroom loads its attachments, and waits until the attachment count stops changing.
2. **Plan** – builds the `Topic / Item` tree, de-duplicating folder and file names.
3. **Download** – three files at a time (one in slow mode) with `fetch`, written straight to disk through the File System Access API. File names come from `Content-Disposition`.

No Google API is used. Your normal Google session in Chrome is the only credential involved, and it never leaves the browser.

## When Google changes Classroom

ClassTree reads Classroom's pages, so a Classroom redesign can stop it from finding items or files until it is updated.

- The original detection rule runs first; backup rules (other attributes, links, page structure, other heading styles, other "View more" wording) take over only when it finds nothing or clearly only part of the page.
- After every scan a health check shows a warning if something looks wrong.
- **Settings → Report a problem** prepares a report you can review and send by email. Nothing is sent automatically.

## Project layout

```
manifest.json     Extension manifest (MV3)
background.js     Opens / focuses the app page when the toolbar icon is clicked
app.html / .css   The extension page (Download + Settings tabs, themes)
app.js            Scanner, downloader, settings, health check, bug report
icons/            Toolbar and store icons
fonts/            Bundled fonts (Bricolage Grotesque, DM Sans, Plus Jakarta Sans, JetBrains Mono – SIL OFL, see fonts/OFL.txt)
assets/           README artwork
```

## Limitations

- Desktop Chromium browsers only.
- Only tested on a few classrooms so far – reports welcome.
- Not on the Chrome Web Store yet, so install it unpacked.
- Files you have no permission to download (blocked / owner-restricted) are listed as failed.

## Disclaimer

ClassTree is an independent tool and is not affiliated with or endorsed by Google. Use it only for course material you are entitled to access, and respect your institution's and teachers' rules.

## License

[MIT](LICENSE) © 2026 Syed Muhammad Hassan
