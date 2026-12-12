# Privacy

ClassTree runs entirely in your browser.

- **No servers, no analytics, no accounts.** Nothing is sent to the developer or any third party.
- **Network requests** go only to Google (Classroom, Drive, Docs) using your existing signed-in session, to read the course and download the files you asked for.
- **Stored locally** (`chrome.storage.local` / IndexedDB): your settings, the chosen destination folder handle, and – only if you enable *Save a report* – the last scan so failed files can be retried.
- **Bug reports** are created on your device and shown to you first. They contain counts, tag and attribute names and version numbers. The activity log (which contains item and file names) is included only if you tick it. Nothing is sent until you press Send in your own email app.
- **Permissions**: `tabs` (find the Classroom tab), `scripting` (read the page), `storage` (settings), and host access to Classroom, Drive, Docs and Google's file-download domains.
