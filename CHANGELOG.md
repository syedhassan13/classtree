# Changelog

## 1.1.2
- Fix: the course name no longer starts with "Classwork for" when the Classwork tab is the open tab.
- Fix: when a scan finds no files, the status now says nothing was downloaded and suggests "Scan patiently", instead of "All 0 files saved. You are set."

## 1.1.1
- Fix: the download progress bar stayed empty while files were downloading. It is now a plain bar that fills with every finished file (and animates while the course is being scanned).
- Improve: the course dropdown is full width with a clean arrow and themed options, and "Refresh tabs" sits underneath.

## 1.1.0
- New interface: bold "Classic" look by default, with the new Download and Settings screens.
- Nine themes (Classic, Ocean, Sunset, Candy, Graphite, Daylight, Sage, Navy, Mono), custom colours with a low-contrast warning, and named custom themes (saved in `chrome.storage.local`).
- "What just happened" panel: stat cards, "Your files" list (saved / skipped / failed / retrying / paused) and "Behind the scenes" timeline. The full text log is kept (collapsed) for bug reports.
- Fonts are bundled with the extension instead of loaded from Google Fonts.
- Scan and download logic is unchanged.

## 1.0.0
- Scan a Classroom course and mirror it as `University / Semester / Course / Topic / Item / files`.
- Download Drive files as-is; export Docs, Slides and Sheets to docx / pptx / xlsx; save links to `Links.txt`.
- Skip files that already exist; de-duplicate names.
- Settings tab with opt-in slow-connection options and download report / retry.
- Layered detection rules, health check and privacy-safe bug report.
- "Open Google Classroom" shortcut when no course tab is open.
- Branding: name, icons and documentation.
