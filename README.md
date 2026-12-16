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

- `packages/search` — search and tags ([spec](./specs/004-search-and-tags.md)): inline `#tags` (case-insensitive), accent-insensitive prefix search over an FTS5 index kept in step by triggers, tag counts per Space, and a rebuild from `nodes`. The outline filters in place (`Ctrl/⌘+K`), within the Space and item being viewed.

- `packages/files` and `apps/web/src/files` — files and folders ([spec](./specs/005-files-and-folders.md)): add files or import a whole folder (buttons or drag and drop from your computer); each folder becomes a row and each file a row with a file chip. Bytes are stored once per hash in OPFS, metadata and extracted text in SQLite. PDF, Word, Markdown, text and images preview in a dialog (`Ctrl/⌘+O` on a file row); search also looks inside PDF, Word, Markdown and text files.

Yjs synchronization and native application shells remain future work.

## Deployment

The web app is deployed to Cloud Run as a static site served by nginx ([`Dockerfile`](./Dockerfile), [`deploy/nginx.conf`](./deploy/nginx.conf)). All outline data stays in each visitor's browser; the service only serves files.

[`.github/workflows/ci-deploy.yml`](./.github/workflows/ci-deploy.yml) runs typecheck, unit tests, the production build and the Playwright suite on every push and pull request. A push to `main` then builds the image, pushes it to Artifact Registry and deploys it, and finally runs the Playwright suite against the live URL.

| Setting | Value |
|---|---|
| Project / region | `incident-to-fix` / `asia-south1` |
| Service | `outliner-web` — https://outliner-web-376408342239.asia-south1.run.app |
| Images | `asia-south1-docker.pkg.dev/incident-to-fix/outliner/web` (keeps the 10 newest; deletes others after 30 days) |
| GitHub → GCP auth | Workload Identity Federation pool `outliner-github`, provider `github`; accepts only this repository (by numeric ID) on `refs/heads/main`. No service-account keys exist. |
| Deployer | `outliner-deployer@…` — `run.developer`, Artifact Registry writer on `outliner` only, may act as the runtime account only |
| Runtime | `outliner-runtime@…` — no roles |

Public access (`allUsers` → `run.invoker`) was granted once at the first deploy; the deployer can't change service IAM. To test any running build with Playwright, set `E2E_BASE_URL`, e.g. `E2E_BASE_URL=https://… corepack pnpm test:e2e`.

