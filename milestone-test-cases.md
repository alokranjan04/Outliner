# Outliner v1 Milestone Test Cases

**Status:** Draft acceptance-test outline based on [`plan.md`](./plan.md).  
**Purpose:** Develop each feature spec with testable acceptance criteria before implementation. This file does not replace the per-feature Spec Kit spec, plan, or task list.

## Milestone development and exit gates

For each numbered feature in plan §4, follow the plan's sequence:

1. **Specify:** translate the feature brief into user-visible behaviors, assumptions, and acceptance criteria. Convert each applicable case below into Given/When/Then criteria in that feature's spec.
2. **Plan:** document data flow, platform behavior, errors, migration needs, and dependencies. Resolve the open questions that affect the feature's tests.
3. **Tasks:** create implementation and test tasks with clear dependencies.
4. **Implement and test:** add focused Vitest unit/integration tests and Playwright acceptance tests. Use two-device Playwright scenarios for sync.
5. **Milestone gate:** run the milestone's targeted tests; run the full relevant regression set; only merge when its Playwright acceptance tests pass, as required by plan §5.

### Test levels

- **Unit/property:** core commands, ordering, cycle detection/repair, encryption wrappers, search normalization.
- **Adapter integration:** migrations, constraints, FTS5, and schema parity on sqlite-wasm/native SQLite.
- **Playwright acceptance:** user-visible workflows, offline states, responsive/platform behavior, and import/export.
- **Two-device E2E:** pairing, encrypted sync, offline merge, and device removal.

## Cases by feature milestone

### 002 — Outline editor core (US-1 to US-6; FR-1, FR-3, FR-4)

| ID | Case | Setup and action | Expected result | Level |
|---|---|---|---|---|
| OUT-002-01 | Create and edit a node offline | Open a local Space with networking disabled; create a node and edit its text. | Node content is visible after navigation/reload and is stored locally without network access. | Playwright + storage integration |
| OUT-002-02 | Indent and move a subtree | Create a parent with children; indent/move a child using supported core commands. | The intended node and descendants remain intact, have the expected parent/order, and unrelated nodes are unchanged. | Unit + Playwright |
| OUT-002-03 | Complete and undo/redo | Toggle completion, undo, then redo. | Completion state follows each action and the node remains in the same position. | Unit + Playwright |
| OUT-002-04 | Large outline rendering | Load a generated Space at the plan's 100,000-node target and navigate/edit visible nodes. | Virtualized UI remains correct and editable; record performance for comparison against thresholds defined in the spec. | Playwright/performance |
| OUT-002-05 | Select several rows | Drag across rows' text, Shift+click, or Shift+↑/↓; then press Tab, Ctrl/⌘+Enter and Backspace. | The selection covers whole rows and their children; nesting, completing and deleting apply to all of them, and the delete undoes in one step. | Unit + Playwright |
| OUT-002-06 | Tab at the end of a row | Type in a row and press Tab with the cursor after the last character; repeat on the last row; press Tab elsewhere in a row's text. | The cursor moves to the next row (a new empty row after the last one); elsewhere Tab still nests the row. | Unit + Playwright |
| OUT-002-07 | Leave a parent and cross rows by keyboard | Press Enter twice after a child row's text; press → at the end of a row and ← at the start of the next. | The new empty row moves out to the parent's level; the arrows move the cursor to the start of the next row and the end of the previous row. | Unit + Playwright |

### 003 — Navigation, Spaces, and sidebar (US-7 to US-10; FR-10)

| ID | Case | Setup and action | Expected result | Level |
|---|---|---|---|---|
| NAV-003-01 | Switch Spaces without data leakage | Create two Spaces with distinct nodes; switch between them and search/navigate. | Each view shows only the selected Space's outline and navigation context. | Playwright + DB integration |
| NAV-003-02 | Space partition isolation | Write/edit a node in one Space and query the other Space's partition. | No node, parent link, or local change crosses Space boundaries. | Adapter integration |
| NAV-003-03 | Restore selected location | Navigate to a nested node, switch sidebar state or return to the Space. | Breadcrumbs and selected location follow the behavior agreed in the feature spec. | Playwright |

### 004 — Search and tags (US-11, US-12)

Decisions and Given/When/Then criteria: [specs/004-search-and-tags.md](./specs/004-search-and-tags.md). Covered by `packages/search/test` (unit + FTS5 integration) and `e2e/search.spec.ts` (Playwright).

| ID | Case | Setup and action | Expected result | Level |
|---|---|---|---|---|
| SRCH-004-01 | Search indexed node content | Add searchable text, query it through the UI, then edit/remove the text. | Results identify the correct node; index updates do not leave stale results. | FTS5 integration + Playwright |
| SRCH-004-02 | Filter by tag | Apply one or more tags to nodes and filter by a tag. | Matching nodes are shown according to the agreed filter semantics; other Spaces are not leaked. | Unit + Playwright |
| SRCH-004-03 | Rebuild search index | Rebuild FTS5 from authoritative node data, then search. | Results match the pre-rebuild state; index contents are recoverable rather than treated as primary data. | Adapter integration |

### 005 — Files and folders (removed)

Files and folders were built and then removed: outlines are text only. FILE-005-01 to FILE-005-04 no longer apply. See [specs/005-files-and-folders.md](./specs/005-files-and-folders.md).

### 006 — QR pairing, sync, and relay (US-17 to US-21; FR-5 to FR-9)

| ID | Case | Setup and action | Expected result | Level |
|---|---|---|---|---|
| SYNC-006-01 | Pair devices with QR | Start pairing on device A; scan on device B and complete key exchange. | Both devices join the intended sync group and can exchange updates; relay receives no plaintext sync payload. | Two-device E2E |
| SYNC-006-02 | Expired pairing token | Create a pairing token and attempt pairing after its five-minute expiry. | Pairing is rejected and the user can start a new pairing flow. | Unit + two-device E2E |
| SYNC-006-03 | Offline concurrent edits | Disconnect two paired devices, edit the same Space on both, reconnect and sync. | Yjs merges updates without losing independent changes; the result is deterministic across both clients. | Property-based + two-device E2E |
| SYNC-006-04 | Concurrent move cycle repair | Generate concurrent moves that would form a parent cycle. | The cycle is resolved by the plan's deterministic lowest-ID rule; every node remains reachable or recoverable and repair is observable. | Property-based |
| SYNC-006-05 | Ciphertext-only relay inspection | Sync a recognizable plaintext marker through the relay and inspect relay-visible payloads/storage. | Relay does not expose the marker as plaintext. Do not log keys or decrypted content. | Security-focused integration |
| ~~SYNC-006-06~~ | ~~Attachment ordering~~ | Dropped: outlines are text only. | — | — |
| SYNC-006-07 | Remove paired device | Remove a device, then attempt to read new updates using its former key. | Sync-group key rotation prevents the removed device from reading new updates; historical data handling follows the approved spec. | Two-device E2E |

### 007 — Desktop and mobile apps

| ID | Case | Setup and action | Expected result | Level |
|---|---|---|---|---|
| APP-007-01 | Shared core behavior | Execute representative create/move/complete flows on web, desktop, and mobile. | Commands have the same domain result and persisted schema semantics on all platforms. | Cross-platform integration |
| APP-007-02 | Platform storage adapters | Create and reopen a Space using each platform's SQLite adapter. | Data survives restart and migrations/query behavior match the common adapter contract. | Platform integration |
| APP-007-03 | Mobile QR camera permission | Deny camera permission during pairing, then retry with permission or an available fallback. | Permission denial is explained; the app remains usable and offers a supported retry/manual path. | Mobile Playwright/device |
| APP-007-04 | iOS foreground sync | Make a local edit, background/close and reopen the app. | Sync resumes on app open; UI does not promise iOS background synchronization. | Mobile E2E |

### 008 — Export, import, and backup (US-22 to US-24)

| ID | Case | Setup and action | Expected result | Level |
|---|---|---|---|---|
| DATA-008-01 | Export and re-import a Space | Export a Space containing nested nodes, completion state, and tags; import into a clean profile. | Supported structure and content round-trip without cross-Space references. | Playwright + integration |
| DATA-008-02 | Restore from backup | Create a backup, modify/delete test data, then restore. | Restored data matches the backup's documented scope and version; conflicts/overwrite behavior is explicit. | Integration + Playwright |
| DATA-008-03 | Invalid or incomplete import | Import malformed or incomplete input and interrupt an import. | Validation errors are surfaced; no partially imported Space is reported as successful. | Unit + Playwright |

## Cross-milestone regression gates

- Run core tests after changes to storage, sync, or platform adapters.
- Run adapter migration/constraint parity tests on sqlite-wasm and native SQLite for schema changes.
- Run offline, search-index, and export/import checks after node schema changes.
- Run two-device merge, pairing expiry, ciphertext-only relay, and device-removal cases for sync protocol changes.
- For any merge, run the feature's Playwright acceptance cases and the relevant regression set; a passing unit suite alone is not a milestone gate.

## Acceptance gaps to close in feature specs

- `plan.md` links to `spec.md` and a constitution, but neither is present in this workspace. The US/FR IDs referenced by the plan have no detailed acceptance text here.
- Define exact keyboard semantics, search scope/ranking, tag normalization, and import/export format.
- Define performance budgets for the 100,000-node target and storage warning thresholds.
- Define local-at-rest encryption, relay-visible metadata, deletion/retention, and Yjs/SQLite crash recovery.
- Replace every “agreed in the feature spec” behavior above with explicit Given/When/Then criteria before implementation begins.
