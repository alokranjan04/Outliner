# 005 — Files and folders

**Covers:** US-13 to US-16, FR-2 · **Test cases:** FILE-005-01 to FILE-005-04 in [milestone-test-cases.md](../milestone-test-cases.md)
**Status:** Implemented on `feature/files-and-folders`

This spec settles the open decisions that [database-design.md](../database-design.md) and [ui-ux-design.md](../ui-ux-design.md) left for feature 005: how files appear in the outline, deduplication scope, size limits, previews, text indexing, and retention.

## Decisions

| Question | Decision | Why |
|---|---|---|
| How does a file appear? | As an ordinary row whose text is the file name, with a chip after the text showing type and size (`PDF · 1.2 MB`). One file per row. Folders are plain rows. | Files move, nest, complete, tag and undo like any row; no second tree to learn (plan §3, US-14). |
| How are files added? | **Add files** (multi-select), **Import folder**, or drag files and folders from the computer onto the page. They go to the end of the item being viewed. | Covers single files and whole trees; drop is the fastest path on desktop. |
| Folder import | Folders become rows, files become file rows under them; names are kept; folders first, then files, in natural order (`2` before `10`). OS clutter (`.DS_Store`, `Thumbs.db`, `desktop.ini`, `__MACOSX`) is skipped. | Matches what the user sees in their file manager (FILE-005-01). |
| Undo | The whole import is one undo step. | One action, one undo. |
| Renaming | Editing the row's text renames the row; the original file name is kept and used for download. | The row is a label; the file is unchanged. |
| Merging rows | Backspace never merges text into or out of a file row. | A file row's text is a label, not prose. |
| Where bytes live | OPFS directory `files/`, one file per SHA-256 hash, written under a temporary name and renamed when complete. Metadata in SQLite (`attachments`, `node_attachments`). | database-design.md: bytes outside SQLite, content-addressed keys, never user paths. |
| Deduplication scope | Bytes: whole device (one blob per hash). Metadata: one `attachments` row per Space per hash (`UNIQUE(space_id, sha256)`). | Saves space without linking Spaces' metadata together, so a Space can later be shared or exported on its own (FILE-005-02). |
| Size limit | 100 MB per file; larger files are skipped with a message. Previews up to 50 MB; larger ones can be downloaded. | Keeps browser memory and OPFS quota use predictable. |
| Previews | Dialog with pdf.js (first 50 pages drawn), mammoth (Word `.docx`), marked (Markdown), plain text (first 200,000 characters) and raster images. HTML from Word and Markdown is sanitized with DOMPurify; links open in a new tab. SVG and HTML files are shown as text, never rendered. Every preview has **Download**; failures show a message and keep Download. | Plan §1 libraries; safe rendering of untrusted documents (FILE-005-03, ui-ux-design.md failure states). |
| Opening a preview | Click the chip, or `Ctrl/⌘+O` in a file row. `Escape` closes and returns the cursor to the row. | Keyboard-first, like the rest of the editor. |
| What text is searched | Text of PDF (first 300 pages), Word, Markdown and text files, extracted in the browser when the file is added, capped at 1,000,000 characters (`truncated` status). Images and other kinds are not indexed. Extraction failures keep the file (`failed` status, dashed chip). | Everything stays on the device; no OCR or server processing (FILE-005-04). |
| How search uses it | Each search word must appear in the row's text **or** its file's text, so `budget 2027` finds `budget.pdf` whose contents mention 2027. Scope is unchanged from 004 (active Space, item being viewed). | Results point at the owning row in its Space. |
| Index recovery | Extracted text is kept in `attachments.extracted_text`; the FTS5 table `attachment_search` is an external-content index over it and is rebuilt with the rest of search. | database-design.md: FTS is not authoritative. |
| Retention | Attachment records and bytes are kept after their rows are deleted (rows are tombstoned, and undo or sync may restore them). Clean-up of unreferenced files is left to 008 (export, import and backup). | Never lose a file that an undo or another device may still need. |
| Second tab / no storage | Files added in a tab that can't save are kept in memory for that tab only, like its outline. | Same rule as 002. |

## Acceptance criteria

**FILE-005-01 — Import nested folder structure**
- Given a folder `Project/{readme.md, Docs/{plan.docx, spec.pdf}}`, when I import it, then the outline shows `Project › Docs › plan.docx, spec.pdf` and `Project › readme.md`, each file row with its chip.
- When I press Ctrl/⌘+Z, the whole import is undone; Ctrl/⌘+Shift+Z brings it back.
- After a reload the rows and chips are still there.

**FILE-005-02 — Deduplicate identical content**
- Given two files with the same bytes and one different file, when I add them, then there are three rows and two stored blobs, and both duplicate rows preview the same content.

**FILE-005-03 — Preview supported formats**
- Markdown shows formatted headings and emphasis; Word shows its paragraphs; PDF shows its pages.
- A file with no preview (e.g. `.zip`) says so and offers Download, which saves the file under its original name.

**FILE-005-04 — Search attachment text**
- Given a PDF containing "flamingo", searching `flamingo` shows only that file row (and its folders).
- Words can match across a row's name and its file's text; files in other Spaces are never matched.

## Schema (v3)

`attachments(id, space_id, sha256, byte_size, mime_type, original_name, storage_key, text_status, extracted_text, created_at, sync_status)`, `node_attachments(space_id, node_id, attachment_id, created_at)` with composite foreign keys to `nodes` and `attachments`, and the FTS5 table `attachment_search`. `storage_key` is the hash. Rows record their file as `OutlineNode.attachmentId`; the store keeps `node_attachments` in step on every save.
