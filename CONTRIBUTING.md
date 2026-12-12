# Contributing

1. Load the folder as an unpacked extension (`chrome://extensions` → Developer mode → Load unpacked).
2. After a change, press the reload icon on the extension and reopen its page.
3. Functions passed to `chrome.scripting.executeScript` (`injectedListItems`, `injectedScrapeDetails`, `injectedDiagnostics`) must be fully self-contained: they cannot see top-level constants in `app.js`.
4. If Classroom changes, add a new detection rule to the layered rule lists rather than replacing the existing one, so older layouts keep working.
5. Never put course text (titles, file names) into diagnostics or bug reports.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `chore:`).
