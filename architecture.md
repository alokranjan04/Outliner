# Outliner v1 Architecture

**Status:** Draft derived from [`plan.md`](./plan.md)  
**Scope:** Logical architecture for web, desktop, mobile, local persistence, sync, and attachments. This is a proposed design, not an implementation description.

## Goals and constraints

- Keep the outline editor usable offline and use the same domain commands across platforms.
- Share the TypeScript core and React UI while using platform-specific SQLite and file-system adapters.
- Keep each Space independently partitionable in local storage and represented by one Yjs document.
- Encrypt sync payloads on clients; the relay handles ciphertext rather than plaintext.
- Support long outlines through virtualized rendering. The plan cites 100,000 nodes as the target scale; exact latency and memory budgets remain to be set.

## Logical overview

The diagram below is a plan-based logical view. It groups modules where the plan does not define their internal API or runtime boundary.

[Interactive architecture diagram](./.archify/architecture-outliner-20261209-192259/outliner-architecture.html)

```mermaid
flowchart LR
  person[User] --> shells[Web PWA / Tauri desktop / Capacitor mobile]
  shells --> ui[Shared React UI]
  ui --> core[TypeScript core commands]
  core --> adapters[Storage adapters]
  adapters --> sqlite[(SQLite per Space<br/>FTS5)]
  core --> sync[Yjs sync + libsodium encryption]
  sync -->|Encrypted WebSocket updates| relay[Self-hostable Node.js relay]
  core --> files[Attachment store and processing]
  files --> localfiles[(OPFS or app data folder)]
  sync -->|Encrypted attachment chunks after outline updates| relay
```

## Components and ownership

| Component | Responsibility and boundary |
|---|---|
| Web app (`apps/web`) | React + Vite application and installable PWA/service worker. Uses browser SQLite (`sqlite-wasm` on OPFS) and browser file storage. |
| Desktop app (`apps/desktop`) | Tauri 2 shell around the web build. Supplies native SQLite, file-system, and keychain adapters. |
| Mobile app (`apps/mobile`) | Capacitor shell around the web build. Supplies native SQLite and file storage, QR camera access, and keychain integration where available. |
| Shared UI (`packages/ui`) | Reusable outline, breadcrumbs, and sidebar components. Renders platform-neutral interactions; it does not own persistence. |
| Core (`packages/core`) | Domain model and commands such as indent, move, complete, and undo/redo. The UI calls core APIs rather than storage or sync directly. |
| Storage (`packages/storage`) | `StorageAdapter` boundary with web, Tauri, and Capacitor implementations. Provides the common SQLite schema/query behavior across platforms. |
| Sync (`packages/sync`) | One Yjs document per Space, client-side encryption, pairing, and relay client. Applies local changes to the corresponding document and exchanges encrypted updates. |
| Files (`packages/files`) | Hashing, local attachment storage, text extraction, and previews. Files are content-addressed by SHA-256; attachment chunks sync after outline text. |
| Search (`packages/search`) | FTS5 indexing and queries. PDF, Word, and Markdown text extraction/previews use pdf.js, mammoth, and marked as planned. |
| Relay (`server/relay`) | Self-hostable Node.js WebSocket relay and blob store (disk or S3-compatible). It transports/stores encrypted payloads and is not an authority for plaintext outline state. |

## Important flows

### Local edit

1. The user edits through shared UI; the UI invokes a core command.
2. Core validates and applies the domain operation, then persists the local projection through the platform's `StorageAdapter`.
3. Core applies the corresponding change to the Yjs document for that Space.
4. The UI renders the updated state. Undo/redo is owned by core.

The plan does not specify transaction boundaries between SQLite and Yjs persistence. The implementation must define recovery behavior so an interrupted write cannot silently leave the local projection and sync document inconsistent.

### Offline and synchronization

1. Local edits remain available in the platform's local storage while disconnected.
2. Sync reconciles Yjs updates when a connection is available, then encrypts outbound updates with libsodium using XChaCha20-Poly1305.
3. The relay transports ciphertext over WebSocket; clients decrypt and merge updates.
4. For attachments, outline updates are sent before encrypted chunks.

Concurrent tree moves require deterministic cycle recovery. The plan proposes reattaching the lowest-ID node in a detected cycle to its last known valid parent. Preserve the affected data and make this repair observable; the exact conflict UX is not specified yet.

### Device pairing and removal

- Pairing uses an ephemeral X25519 key exchange through the relay. The QR payload contains relay URL, sync-group ID, a one-time token, and ephemeral public key.
- The token expires after five minutes. Desktop without a camera may enter a short code.
- The sync-group key is transferred encrypted between devices and stored in the OS keychain where available.
- Removing a device rotates the sync-group key so that the removed device cannot read new updates. Define whether and how old ciphertext is re-encrypted as part of the sync spec.

## Data, trust, and storage boundaries

- **Space isolation:** each Space has its own Yjs document and SQLite partition. Whether a partition is a separate database file or a logical partition is an implementation choice to settle before migration work.
- **Local data:** SQLite and file data are platform-local. The plan specifies encryption for sync but does not state whether local databases/files are encrypted at rest; do not imply that they are.
- **Relay trust:** the relay must not need plaintext outline or attachment content. Pairing metadata and operational metadata still need a separately reviewed privacy policy.
- **Attachments:** local files use the platform file store and content hashes; the relay blob store receives encrypted chunks. Do not store encryption keys in the database.
- **Browser storage:** request persistent storage where available, expose quota usage, and warn near the configured limit. Browser eviction and quota behavior must be handled as user-visible storage risk.

## Reliability and performance requirements

- Virtualize large outline lists; retain the plan's 100,000-node target for scale testing.
- Use identical schema semantics and query behavior across sqlite-wasm and native SQLite adapters.
- Rebuild or validate the SQLite projection from the Yjs document after interrupted or inconsistent local writes.
- Keep sync responsive to app open and local changes. Do not promise background sync on iOS.
- Define measurable performance budgets, maximum attachment sizes, local storage failure behavior, and retry/backoff rules in feature specs before implementation.

## Decisions still needed

1. Is SQLite a materialized projection of Yjs, the primary local command store, or a coordinated peer store? Define the source of truth and crash-recovery protocol.
2. What local-at-rest encryption is required on web, desktop, and mobile?
3. What metadata is visible to the relay, and what are the blob retention/deletion rules?
4. What is the conflict repair UX when a concurrent move creates a cycle?
5. What performance budgets and browser quota warning thresholds define acceptance?

## Traceability

| Architecture statement | Plan source |
|---|---|
| TypeScript monorepo, app shells, packages, and relay layout | §1–2 |
| UI-to-core boundary and SQLite/Yjs change flow | §2 |
| Per-Space Yjs docs and SQLite partition; deterministic move-cycle repair | §3 |
| Attachment hashing, chunking, and sync order | §3 |
| QR pairing, five-minute token, key exchange, key rotation | §3 |
| Platform and feature scope | §1, §4 |
| Storage limits, concurrent move testing, iOS sync limitation | §6 |
