<div align="center">

<img src="docs/assets/banner.svg" alt="UniArchive: the university's digital archive of letters, orders and records with their scans" width="100%">

<br>

**A university records office that fits on one computer and needs no internet.**

Register incoming and outgoing letters, internal memos, university orders, circulars and certificates, attach their scans straight from the scanner, and find any of them in seconds, even by a word written inside the scanned page. Arabic first, English throughout.

[![Download for Windows](https://img.shields.io/badge/⬇_Download-Windows_installer-2e7d57?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/iraqi-man1/UniArchive/releases/latest)

[![Release](https://img.shields.io/github/v/release/iraqi-man1/UniArchive?label=version&color=2e7d57)](https://github.com/iraqi-man1/UniArchive/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/iraqi-man1/UniArchive/total?color=c8963a)](https://github.com/iraqi-man1/UniArchive/releases)
[![Build](https://github.com/iraqi-man1/UniArchive/actions/workflows/release.yml/badge.svg)](https://github.com/iraqi-man1/UniArchive/actions/workflows/release.yml)
![Tauri](https://img.shields.io/badge/Tauri_2-Rust_desktop-FFC131?logo=tauri&logoColor=black)
![React](https://img.shields.io/badge/React_19-TypeScript-3178C6?logo=react&logoColor=white)
![OCR](https://img.shields.io/badge/OCR-Arabic_·_English-0f4a31)
![Offline](https://img.shields.io/badge/100%25-offline-0f4a31)
![Languages](https://img.shields.io/badge/UI-العربية_·_English-blueviolet)

[العربية](README.ar.md) · **English**

<img src="docs/assets/gifs/scan-ocr-search.gif" alt="Scanning three pages from the feeder, saving them as one PDF, the text being read in the background, and a search finding the document by a word inside the scan" width="100%">

</div>

---

## Contents

- [UniArchive in motion](#-uniarchive-in-motion)
- [What you can do](#-what-you-can-do)
- [How it works](#-how-it-works)
- [Why this technology](#-why-this-technology)
- [Get started](#-get-started)
- [Build it yourself](#️-build-it-yourself)
- [Project structure](#️-project-structure)
- [Documentation](#-documentation)

UniArchive = **Uni**versity + **Archive**. It is part of the Uni family of apps ([UniOMR](https://github.com/iraqi-man1/UniOMR), [UniExam](https://github.com/iraqi-man1/UniExam)) and shares their interface.

---

## ✨ UniArchive in motion

Every clip is the real app with its built-in example data.

<table>
<tr>
<td width="50%"><img src="docs/assets/gifs/new-document.gif" alt="Registering a new incoming letter: the reference number is filled in automatically, then subject and party are typed and the document is saved"><br><b>Register a letter in seconds.</b> The reference number comes from the university's numbering, the party and keywords are suggested as you type, and Ctrl+S saves.</td>
<td width="50%"><img src="docs/assets/gifs/search.gif" alt="Ctrl+K opens quick search, typing finds documents and Enter opens one"><br><b>Find anything.</b> Ctrl+K searches pages, documents and commands. It ignores hamza, taa marbuta and diacritics and accepts Arabic digits.</td>
</tr>
<tr>
<td><img src="docs/assets/gifs/print.gif" alt="The app's own print dialog with live preview, copies and orientation"><br><b>Print without the browser dialog.</b> Our own print window: printer and its status, copies, pages, orientation, paper, colour, both sides and margins, with a live preview.</td>
<td><img src="docs/assets/gifs/navigation.gif" alt="Moving the navigation bar to the side and to a macOS-style dock, then back to the top"><br><b>Your layout, your way.</b> Put the bar on top, on either side or as a dock that magnifies under the pointer. Reorder or hide pages with a long press.</td>
</tr>
<tr>
<td colspan="2" align="center"><img src="docs/assets/gifs/dark-mode.gif" alt="Switching to the dark theme and back" width="60%"><br><b>Easy on the eyes.</b> Light, dark or follow Windows, four accent colours, text size and density, switched instantly with a smooth cross-fade.</td>
</tr>
</table>

---

## 📝 What you can do

| Area | What you get |
|---|---|
| **Documents** | Incoming, outgoing, internal memos, university orders, circulars and certificates: reference number, date, subject, party, department, category, keywords, secrecy, priority, status, follow-up date and paper location. Linked documents and a history of every change. |
| **Scanning** | Scan from inside the app with our own scan window (no Windows dialog): scanner, glass / feeder / both sides, colour / grey / black & white, resolution, paper, brightness and contrast. Review the pages (rotate, reorder, remove, scan more) and save one PDF. Works with any WIA scanner. |
| **Text recognition (OCR)** | Scans and images are read in Arabic and English, offline, in the background. Typed PDFs use their own text. The text is searchable, with the matching sentence shown in the results, and can be viewed and copied page by page. |
| **Attachments** | PDF, images and any other file, stored inside the app and previewed in it. Drop files anywhere: on a list each file becomes a new document, on a document they are attached. |
| **Search** | Search by number, subject, party, keywords, file names and the text inside scans. Arabic-aware: أ / ا, ة / ه, ى / ي, diacritics and Arabic digits all match. |
| **Follow-up** | Documents that need an answer, by due date, with an overdue badge on the bar. Enter jumps to the next one. |
| **Reports** | By month, type, department and status, and the busiest parties. Excel export (UTF-8 CSV) and printing, in Arabic or English independently of the interface. |
| **Printing** | Our own print window with printer selection and full settings, sent straight to the printer through WebView2. |
| **Your interface** | The bar on any edge or as a dock, page order and visibility, focus mode (F11), right-click menus, shortcuts (`?`), touchpad swipe back and forward. No default browser controls anywhere. |
| **Your data, safe** | Everything stays on the computer. One-file backup and restore, a recycle bin, undo / redo, and in-app updates from GitHub with SHA-256 verification. No cloud, no accounts. |

---

## 🔧 How it works

```mermaid
flowchart LR
    subgraph UI["Desktop app (React + TypeScript)"]
        F[Document form] --> DB[(IndexedDB<br/>documents · files)]
        S[Scan window] --> PDF[PDF builder]
        PDF --> DB
        DB --> O[OCR queue<br/>Tesseract · pdf.js]
        O --> DB
        DB --> Q[Search · follow-up<br/>reports]
    end
    subgraph SHELL["Tauri shell (Rust)"]
        W[WIA scanning<br/>PowerShell] --> S
        P[WebView2 printing]
        U[Updater<br/>GitHub · SHA-256]
    end
    SC[Scanner] --> W
    Q --> P
```

1. **Every document is a record plus its files.** The record and the original files are stored locally in the app's database; nothing is uploaded anywhere.
2. **Scans come in through Windows.** The Rust shell drives Windows Image Acquisition with our settings, pages stream back as they are scanned, and the app joins them into one PDF.
3. **The text is read in the background.** Typed PDFs give their text directly; scanned pages are rendered at about 300 dpi and read by Tesseract (Arabic + English, bundled). The text is stored with the attachment and used by search.

---

## 💡 Why this technology

| Choice | Why |
|---|---|
| **Tauri 2 (Rust)** | A small Windows installer instead of a heavy browser bundle, a frameless window, native printing and scanning. |
| **React 19 + TypeScript + Tailwind 4** | A large interface kept reliable by types. Every string exists in Arabic and English and is checked at build time. |
| **IndexedDB** | Documents and files live on the computer, fast to search, with one-file backups. |
| **tesseract.js + pdf.js** | OCR that runs entirely offline in the app, with the language data bundled, and exact text from PDFs that already have it. |
| **WIA through PowerShell** | Works with the scanners Windows already knows, without the Windows scan dialog and without extra drivers. |
| **Offline first** | No accounts, no cloud, no network calls except the optional update check. |

---

## 🚀 Get started

1. **Download** the installer from the [Releases page](https://github.com/iraqi-man1/UniArchive/releases/latest) and run it (Windows 10/11, 64-bit). It isn't code-signed yet, so SmartScreen may ask: choose *More info* then *Run anyway*.
2. **Try an example.** Press **Try an example** on the dashboard: it creates a university, its departments and categories, and 60 documents.
3. **Make it yours.** Fill in the university profile (name, logo, numbering prefixes), then register your first letter and attach its scan with **Scan** or by dropping the file.
4. **Search.** Press Ctrl+K, or type in the search box of any list. Words inside scanned pages are found too.

A step-by-step guide with screenshots (Arabic): **[docs/GUIDE.ar.md](docs/GUIDE.ar.md)**.

<details>
<summary><b>Keyboard shortcuts</b></summary>

| Action | Keys |
|---|---|
| Quick search | Ctrl+K |
| All shortcuts | `?` |
| Focus mode | F11 · Esc to leave |
| New document / save | Ctrl+N · Ctrl+S |
| Undo / redo | Ctrl+Z · Ctrl+Y |
| Star the document | S |
| Print the open attachment | Ctrl+P |
| Text size | Ctrl+= · Ctrl+− · Ctrl+0 |
| Back / forward | Alt+← · Alt+→ · two-finger swipe |
| Rows / open / next follow-up | ↑ ↓ · Enter |

</details>

What changed in each version: **[CHANGELOG.md](CHANGELOG.md)** and the [release notes](https://github.com/iraqi-man1/UniArchive/releases).

---

## 🛠️ Build it yourself

Requires **Node 22** and, for the desktop app, **Rust** stable and WebView2 (Windows).

```bash
npm install
```

Run the interface in a browser at http://localhost:1430 (a demo scanner is available in this mode):

```bash
npm run dev
```

Run the desktop app:

```bash
npx tauri dev
```

Tests:

```bash
npm test
```

```bash
cd src-tauri && cargo test
```

### Build the Windows installer

```powershell
npm install; npx tauri build
```

The output is an NSIS installer (Arabic and English) and an MSI. The OCR engine and its Arabic and English data are copied from `node_modules` into the app on every build (`scripts/copy-ocr.mjs`).

### Release

1. `npm run bump 1.2.1` writes the version to `package.json`, `tauri.conf.json`, `Cargo.toml` and `Cargo.lock`.
2. Add a `## v1.2.1` section to `CHANGELOG.md` (in Arabic).
3. Merge to `main`. GitHub Actions tests, builds the installers, runs a real update check and publishes **UniArchive v1.2.1** with `SHA256SUMS.txt` and download instructions.

The repository must stay **public** for the in-app updater to work.

---

## 🗂️ Project structure

```
├── src/
│   ├── lib/            data (IndexedDB), settings, translations, OCR, scanning,
│   │                   printing, updates, import and export
│   ├── components/     ui/ our own controls · shell/ bar, dock, palette, overlays
│   │                   print-dialog · scan-dialog
│   └── pages/          dashboard, documents, document, reports, settings…
├── src-tauri/src/      Rust shell: window, exports, printing (WebView2),
│                       scanning (WIA), updater
├── scripts/            version bump, release notes, icons, OCR assets
└── docs/               user guide, images
```

---

## 📚 Documentation

- [User guide (Arabic)](docs/GUIDE.ar.md)
- [Changelog](CHANGELOG.md)
- Found a problem or have an idea? [Open an issue](https://github.com/iraqi-man1/UniArchive/issues/new/choose).

---

<details>
<summary><b>نبذة بالعربي</b></summary>

<div dir="rtl">

**UniArchive** برنامج لويندوز يشتغل بدون إنترنت لأرشفة كتب الجامعة: الوارد والصادر والمذكرات والأوامر الجامعية والتعاميم والشهادات، ويّا نسخها الممسوحة. تمسح الكتاب من داخل البرنامج، والبرنامج يقرأ نصّه بالعربي والإنكليزي، فتلگاه بالبحث حتى بكلمة مكتوبة داخل الورقة. ومتابعة للكتب المفتوحة، وتقارير، وطباعة، ونسخ احتياطية. كل البيانات تبقى على الحاسبة. التفاصيل الكاملة بالعربي: **[README.ar.md](README.ar.md)**.

</div>
</details>
