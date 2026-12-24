# 005 — Files and folders (removed)

**Covers:** US-13 to US-16, FR-2 — no longer in scope
**Status:** Removed. Outlines are text only.

Files and folders were built (adding files, importing folders, previews, and search inside files) and then taken out so that the outline holds only text. This page records what changed for anyone with older data or code.

## What was removed

- Adding files, importing folders, and dragging files and folders from the computer onto the page.
- File chips, the preview dialog, and `Ctrl/⌘+O`.
- Search inside file contents. Search covers row text and tags only ([004](./004-search-and-tags.md)).
- The `@outliner/files` package, the OPFS file store, and the pdf.js, mammoth, marked, and DOMPurify dependencies.
- `OutlineNode.attachmentId`.
- Test cases FILE-005-01 to FILE-005-04, and SYNC-006-06 (attachment sync).

## Existing data

- Schema v3 added `attachments`, `node_attachments`, and the `attachment_search` FTS5 table. Migration v4 drops them. v3 stays as written because older databases still pass through it.
- A row that had a file keeps its text (normally the file name) as an ordinary row. Folders were always plain rows and are unchanged.
- When it opens, the storage worker deletes the old OPFS `files/` folder, where file contents were kept. It does this once, if it can.
