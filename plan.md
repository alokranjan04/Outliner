# Implementation Plan: Outliner product (v1)

**Spec:** [spec.md](./spec.md)  **Constitution:** [../constitution.md](../constitution.md)
**Status:** Draft for review  **Created:** 2026-12-09

## 1. Technical context
| Area | Choice | Why |
|---|---|---|
| Language | TypeScript everywhere | One language for apps, core and server |
| Repo | pnpm workspaces monorepo | Shared core, separate app shells |
| UI | React + Vite, TanStack Virtual for long lists | Fast, well known, virtualised tree for 100k nodes |
| Web app | Installable PWA (service worker) | Works offline (Constitution I) |
| Desktop app | Tauri 2 wrapping the web build | Small installers for Windows, macOS, Linux |
| Mobile app | Capacitor wrapping the web build | Mature iOS/Android shell, camera for QR scanning |
| Local database | SQLite: sqlite-wasm on OPFS in the browser, native SQLite in Tauri and Capacitor | Same schema and queries on every platform; FTS5 for search |
| Local files | OPFS in the browser, app data folder on desktop and mobile | Web app stores files too (decision 1) |
| Sync model | Yjs CRDT, one Yjs document per Space | Conflict-free offline merges (FR-5) |
| Encryption | libsodium: XChaCha20-Poly1305, keys in OS keychain where available | End-to-end encryption (FR-7) |
| Sync server | Small Node.js WebSocket relay + blob store (disk or S3-compatible), shipped as a Docker image | Self-hostable, sees only ciphertext (FR-7, US-21) |
| File previews and search | pdf.js (PDF), mammoth (Word), marked (Markdown) | Inline previews and content search (US-15, US-16) |
| Tests | Vitest (unit), Playwright (end to end, web + two-device sync) | Acceptance criteria as tests (Constitution V) |

## 2. Architecture
```
apps/
  web/        React UI + PWA (the real app)
  desktop/    Tauri shell: native SQLite + file system adapters
  mobile/     Capacitor shell: native SQLite, files, QR camera
packages/
  core/       data model, commands (indent, move, complete), undo/redo
  storage/    StorageAdapter interface + web / tauri / capacitor adapters
  sync/       Yjs docs, encryption, pairing, relay client
  files/      attachment store, hashing, text extraction, previews
  search/     FTS5 indexing and queries
  ui/         shared React components (outline, breadcrumbs, sidebar)
server/
  relay/      WebSocket relay + blob store, Dockerfile
specs/        Spec Kit specs, plans and task lists
```
The UI only talks to `core`. `core` writes to SQLite through a `StorageAdapter`, and every change is also applied to the Space's Yjs document, which `sync` encrypts and sends to the relay.

## 3. Key design decisions
- **Tree in a CRDT:** each Node is an entry in a Yjs map with `parentId` and a fractional-index `order` string. Moves change only those two fields. If concurrent moves ever create a cycle, the reader breaks it deterministically (the node with the lowest id is re-attached to its last known valid parent), so nothing is lost (FR-5).
- **Spaces:** each Space is its own Yjs document and SQLite partition, so a big Space never slows a small one and Spaces can later be shared on their own.
- **Attachments:** files are stored by SHA-256 hash (deduplicated, FR-2), encrypted in chunks, and synced after outline text (FR-8). Folders become a Node per folder and an attachment per file (US-14).
- **Pairing (QR):** device A creates a one-time pairing token on the relay and shows a QR code with `relay URL + sync-group id + token + ephemeral public key`. Device B scans it, both run a key exchange (X25519) through the relay, and A sends the sync-group key to B encrypted. Token expires in 5 minutes (FR-6). Desktop without a camera types a short code instead.
- **Device removal:** removing a device rotates the sync-group key and re-encrypts new updates, so the removed device can't read anything new (US-20).

## 4. Feature split (each gets its own spec + tasks in Spec Kit)
| # | Feature | Covers | Build step |
|---|---|---|---|
| 002 | Outline editor core | US-1 to US-6, FR-1, FR-3, FR-4 | Step 3 |
| 003 | Navigation, spaces and sidebar | US-7 to US-10, FR-10 | Step 3 |
| 004 | Search and tags | US-11, US-12 | Step 3 |
| 005 | Files and folders | US-13 to US-16, FR-2 | Step 3 |
| 006 | QR pairing and sync + relay server | US-17 to US-21, FR-5 to FR-9 | Step 4 |
| 007 | Desktop and mobile apps | platform shells, QR camera, keychain | Step 4 |
| 008 | Export, import and backup | US-22 to US-24 | Step 4 |

## 5. Working in VS Code with Spec Kit
1. `uvx --from git+https://github.com/github/spec-kit.git specify init outliner` and pick your AI agent (Copilot or Claude Code).
2. Copy `constitution.md` into `.specify/memory/constitution.md` and this folder into `specs/001-product-spec/`.
3. For each feature 002 to 008 in order: `/speckit.specify` (paste the rows above as the brief), `/speckit.plan`, `/speckit.tasks`, then `/speckit.implement`.
4. A feature is merged only when its Playwright acceptance tests pass.

## 6. Risks
- **Browser storage limits:** browsers can evict or cap OPFS storage. Mitigation: request persistent storage, show quota usage, warn near the limit.
- **CRDT tree moves:** the trickiest code in the project. Mitigation: property-based tests that fire random concurrent moves on two simulated devices.
- **iOS background sync** is limited. Mitigation: sync on app open and on change; no promise of background sync on iOS.
