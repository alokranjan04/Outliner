# Outliner

Outliner is an offline-first outline application for web, desktop, and mobile. The v1 implementation is beginning with the TypeScript core and shared data model.

## Project documents

- [Implementation plan](./plan.md)
- [Architecture](./architecture.md)
- [Database design](./database-design.md)
- [UI/UX design](./ui-ux-design.md)
- [Milestone test cases](./milestone-test-cases.md)
- [Interactive architecture diagram](./.archify/architecture-outliner-20261209-192259/outliner-architecture.html)

The design documents are drafts derived from `plan.md`. Open questions and assumptions are called out in each document and should be resolved in the feature specifications before implementation.

## Development

Node.js 22+ and Corepack are required. Install dependencies and run the core package checks from the repository root:

```powershell
corepack pnpm install
corepack pnpm test
corepack pnpm typecheck
corepack pnpm build
corepack pnpm dev
corepack pnpm test:e2e   # Playwright acceptance tests (uses installed Google Chrome)
```

Acceptance tests in [`e2e/`](./e2e) follow the case IDs in [milestone-test-cases.md](./milestone-test-cases.md) and start the dev server if it isn't running. In development, opening `http://127.0.0.1:5173/?generate=100000` creates a saved 100,000-node Space for performance checks (OUT-002-04).

- `packages/core` — per-Space outline model with a parent→children index (fast at 100,000 nodes): fractional sibling ordering, create/edit, complete, move/indent/outdent, delete, undo/redo, change events, and loading saved nodes (unreachable nodes are re-rooted, never dropped).
- `packages/ui` — virtualized outline editor (TanStack Virtual; Enter/Tab/Shift+Tab/Backspace editing, collapse/expand, drag a bullet to move a row) and a sidebar that starts collapsed and reveals the path to the open item.
- Undo/redo — Ctrl/⌘+Z, Ctrl/⌘+Shift+Z or Ctrl+Y, and toolbar buttons. Multi-part actions (Enter splitting a row, merges, deletes that lift children) undo as one step. While a row has unsaved typing, the browser's text undo applies instead.
- `packages/storage` — versioned SQLite schema from [database-design.md](./database-design.md) (space-scoped rows, composite parent foreign key, tombstoned deletes), a platform-neutral `SqlDriver`/`StorageAdapter` boundary, and a batching save queue that retries failed writes.
- `apps/web` — runs SQLite (`@sqlite.org/sqlite-wasm`) in a Web Worker on OPFS via the `opfs-sahpool` VFS, so outlines persist across reloads and browser restarts without COOP/COEP headers. The open Space and item are remembered in `localStorage`. Only one tab can hold the database; other tabs show a warning and don't save.

Yjs synchronization, search, attachments, and native application shells remain future work.
