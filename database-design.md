# Outliner v1 Database Design

**Status:** Proposed logical schema derived from [`plan.md`](./plan.md); validate against feature specs before implementing migrations.  
**Database:** SQLite on all platforms (`sqlite-wasm` + OPFS in web; native SQLite in Tauri and Capacitor).

## Design principles

- Keep one logical schema and query contract across platform adapters.
- Partition outline data by Space. The plan requires a SQLite partition per Space but does not decide whether that means a separate database file or `space_id`-scoped rows; this design uses `space_id` columns and indexes so either physical layout is possible.
- Keep node identity stable across devices. A node's parent and fractional order key are independently mergeable fields, as described in the plan.
- Treat SQLite rows as the local queryable representation. The source-of-truth and crash-recovery relationship between SQLite and Yjs is an unresolved architecture decision.
- Store attachment bytes in the platform file store, not SQLite. Store content hashes and metadata in SQLite; never store encryption keys there.

## Entity relationship summary

```mermaid
erDiagram
  SPACES ||--o{ NODES : contains
  NODES o|--o{ NODES : parent_of
  SPACES ||--o{ ATTACHMENTS : owns
  NODES ||--o{ NODE_ATTACHMENTS : references
  ATTACHMENTS ||--o{ NODE_ATTACHMENTS : linked_to
  SPACES ||--o{ SPACE_SYNC_STATE : synchronizes
  NODES ||--o{ NODE_TAGS : tagged
  TAGS ||--o{ NODE_TAGS : labels
```

`NODE_TAGS` and the search index support the planned search-and-tags milestone. They are proposed tables; the plan does not give their physical shape.

## Proposed tables

### `spaces`

| Column | Type | Constraints / purpose |
|---|---|---|
| `id` | `TEXT` | Primary key; stable ID shared by sync participants. |
| `name` | `TEXT` | User-visible name. |
| `created_at` | `INTEGER` | UTC Unix milliseconds. |
| `updated_at` | `INTEGER` | UTC Unix milliseconds. |
| `deleted_at` | `INTEGER NULL` | Optional tombstone for sync-safe deletion; confirm lifecycle requirements. |

### `nodes`

| Column | Type | Constraints / purpose |
|---|---|---|
| `id` | `TEXT` | Primary key; stable node ID. |
| `space_id` | `TEXT` | Required FK to `spaces.id`; includes the Space partition. |
| `parent_id` | `TEXT NULL` | Parent node, if any. Composite FK `(space_id, parent_id)` to `nodes(space_id, id)` prevents cross-Space parent links. |
| `content` | `TEXT` | Node text. |
| `order_key` | `TEXT` | Fractional-index ordering among siblings. |
| `is_complete` | `INTEGER` | Boolean check (`0` or `1`). |
| `created_at` | `INTEGER` | UTC Unix milliseconds. |
| `updated_at` | `INTEGER` | UTC Unix milliseconds. |
| `deleted_at` | `INTEGER NULL` | Tombstone retained until sync/retention rules allow compaction. |

**Constraints and indexes**

- `UNIQUE (space_id, id)` supports composite parent foreign keys.
- `FOREIGN KEY (space_id) REFERENCES spaces(id)`.
- `FOREIGN KEY (space_id, parent_id) REFERENCES nodes(space_id, id)`; `NULL` parent denotes a root.
- `CHECK (is_complete IN (0, 1))`.
- Index `(space_id, parent_id, order_key, id)` for sibling traversal and stable tie-breaking.
- Index `(space_id, updated_at)` for change scans.
- Do not require `order_key` uniqueness: concurrent inserts may temporarily produce equal ordering keys; `id` provides deterministic tie-breaking.

### `tags` and `node_tags`

| Table | Columns | Constraints / purpose |
|---|---|---|
| `tags` | `id TEXT PK`, `space_id TEXT`, `label TEXT`, `created_at INTEGER` | Space-scoped tag identity; `UNIQUE(space_id, label)` using the product's finalized normalization/case rules. |
| `node_tags` | `space_id TEXT`, `node_id TEXT`, `tag_id TEXT` | Composite primary key `(space_id, node_id, tag_id)`; composite FKs ensure node and tag belong to the same Space. |

The plan promises tags and search as a feature, but not case folding, duplicate-label behavior, or tag deletion semantics. Define these in feature 004.

### `attachments` and `node_attachments`

| Table | Columns | Constraints / purpose |
|---|---|---|
| `attachments` | `id TEXT PK`, `space_id TEXT`, `sha256 TEXT`, `byte_size INTEGER`, `mime_type TEXT`, `original_name TEXT`, `storage_key TEXT`, `created_at INTEGER`, `sync_status TEXT` | Metadata for a file stored outside SQLite. `sha256` identifies/deduplicates bytes; enforce `UNIQUE(space_id, sha256)` if deduplication is Space-scoped. |
| `node_attachments` | `space_id TEXT`, `node_id TEXT`, `attachment_id TEXT`, `created_at INTEGER` | Links a node to an attachment; composite primary key prevents duplicate links. Composite FKs enforce same-Space ownership. |

`storage_key` should be an opaque relative key derived from the content hash, not an arbitrary user path. Encrypt file bytes in chunks before sync. The plan does not define chunk format, encryption metadata/version fields, deduplication scope, or deletion/retention semantics; settle these in feature 005/006 specs.

Folder hierarchy is represented by ordinary `nodes`; an attachment represents each file, matching the plan. Add a node-kind field only if the feature spec needs a distinction beyond whether a node has an attachment.

### `space_sync_state`

| Column | Type | Constraints / purpose |
|---|---|---|
| `space_id` | `TEXT` | Primary key and FK to `spaces.id`; one local sync-state record per Space. |
| `last_sync_at` | `INTEGER NULL` | Last successful sync time, for UI/status only. |
| `last_server_cursor` | `TEXT NULL` | Opaque relay cursor if the relay protocol requires one. |
| `schema_version` | `INTEGER` | Version of the local sync-state representation. |

This table is a proposed placeholder, not a settled Yjs persistence strategy. If durable Yjs updates or snapshots are stored in SQLite, specify update ordering, compaction, encryption-at-rest, and recovery in the sync spec.

## Search index

Use an FTS5 virtual table for searchable node content, maintained transactionally with node inserts, updates, and deletes. An external-content design keyed by `(space_id, node_id)` is preferred if it can express the required FTS5 row mapping cleanly; otherwise use an internal-content table with explicit triggers.

- Search results must always be filtered to the active Space.
- Index attachment-extracted text only if the product's privacy/storage policy permits; keep extraction status and source identity so stale text can be removed.
- Treat FTS5 as a rebuildable index, not authoritative user data.
- The plan names FTS5 but leaves tokenization, ranking, tag filtering, and attachment-indexing behavior for feature 004/005.

## Transaction and synchronization rules

1. A core operation updates the node projection and relevant indexes atomically in SQLite.
2. The same logical operation is applied to that Space's Yjs document.
3. Define an explicit recovery protocol for a crash between these writes; do not assume a cross-system transaction exists.
4. Concurrent moves update `parent_id` and `order_key`; cycle detection/repair follows the plan's deterministic rule and must not drop nodes.
5. Deletions require tombstones until peers can no longer reintroduce deleted state. Set retention and garbage-collection rules in the sync spec.
6. File rows may not become sync-ready until their local bytes are written and hashed. Sync outline text before encrypted attachment chunks.

## Migration and adapter requirements

- Keep schema migrations versioned and run the same migration tests against sqlite-wasm and native SQLite.
- Verify foreign-key enforcement is enabled on every adapter.
- Use parameterized SQL and bound transactions; never build SQL from user text.
- Rebuild FTS5 indexes after migration or recovery.
- Test export/import/backup against the schema version and ensure migrations do not expose encryption keys.

## Open decisions before implementation

1. Physical Space partitioning: database file per Space, shared database with `space_id`, or an adapter-selected strategy.
2. Yjs update/snapshot persistence and source-of-truth/recovery contract.
3. Node identity generation, ID collision guarantees, and cross-Space move semantics.
4. Tombstone retention and compaction protocol.
5. Tag normalization, search ranking/tokenizer, and attachment text indexing policy.
6. Attachment hash scope, encrypted chunk format, metadata/version storage, and unlink/delete behavior.
7. Local database and file encryption at rest.
