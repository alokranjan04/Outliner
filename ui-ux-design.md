# Outliner v1 UI/UX Design

**Status:** Draft derived from [`plan.md`](./plan.md). Interaction details not fixed by the plan are proposals for feature specs, not final product requirements.

## Product experience goals

- Make an outline the primary work surface: fast text entry, predictable hierarchy changes, and low-friction navigation.
- Keep core editing available offline and make sync/storage status understandable without interrupting writing.
- Reuse a consistent interaction model across web, desktop, and mobile while respecting each platform's input and device capabilities.
- Keep large Spaces navigable through virtualized lists and responsive search.

## Information architecture

```text
Application
├── Space switcher / navigation
├── Sidebar
│   ├── Spaces
│   ├── Outline navigation / breadcrumbs
│   └── Search and tag filters
├── Main outline
│   ├── Node editor
│   ├── Completion state
│   └── Children / indentation
└── Space and device settings
    ├── Sync and paired devices
    ├── Storage usage
    └── Import, export, backup
```

The plan explicitly names a shared outline, breadcrumbs, and sidebar UI, and features for Spaces, search/tags, sync/pairing, and import/export/backup. Rows are text only: files and folders (feature 005) were removed. Exact screen names and hierarchy remain open.

## Main outline screen

### Layout

- **Sidebar:** Space navigation, current location/breadcrumbs, search entry point, and tag filters. On narrow screens, expose it as a dismissible navigation panel rather than forcing a narrow permanent column.
- **Workspace header:** Current Space and outline location, with sync state and a clear route to Space/device actions.
- **Outline canvas:** A vertically navigable tree of editable nodes. Indent and completion state must be visually distinguishable; children should remain legible when collapsed or expanded if collapse behavior is included in the feature spec.
- **Node actions:** Keep high-frequency editing actions available at the focused node; avoid requiring pointer-only drag operations for structural changes.

### Editing interactions

- Typing edits the focused node and persists locally without requiring network access.
- Indent and move operations preserve the node and its descendants; show a stable visual insertion position during drag or keyboard move.
- Completion state is visible and reversible.
- Undo/redo is available for core editing commands. Define its scope across local and remote edits in feature 002/006.
- When a structural move is repaired after a concurrent cycle, preserve all content and explain the resulting location rather than silently discarding data.

### Notes and drilldown navigation

- Treat each outline node as an editable note. Show child notes as an indented tree with a clear collapse/expand control.
- Keep text editing separate from navigation: edit note text inline; use an explicit open control or the sidebar tree to drill into a node.
- Show the current node path in breadcrumbs. Back/forward moves through recently opened locations, Home returns to the Space root, and selecting a Space restores its last location.
- Add notes as children of the current location. Keep the new-note entry at the end of the visible outline.
- Select several rows by dragging across their text, Shift+clicking another row, Shift+↑/↓, or Ctrl/⌘+A twice. Selecting a row selects its children. Backspace/Delete, Tab/Shift+Tab, Ctrl/⌘+Enter (complete) and Ctrl/⌘+C/X then act on the whole block, and Escape or a plain click ends it.
- Tab with the cursor after the last character of a row's text moves to the next row (or opens a new row after the last one). Elsewhere in a row, and in an empty row, Tab nests the row under the row above.
- Enter on an empty row that is the last child of its parent (so Enter twice after a child) moves that row out to the parent's level. → at the end of a row's text goes to the start of the next row; ← at the start goes to the end of the previous row.

### Keyboard and assistive technology

- All outline operations must be reachable by keyboard, including creating/editing nodes, moving/indenting, completing, navigating the sidebar, and undo/redo.
- Provide visible focus, meaningful labels for icon-only actions, and screen-reader announcements for hierarchy changes, completion changes, sync failures, and storage warnings.
- Do not overload common text-editing keys without documenting the shortcut and preserving normal text selection/editing behavior.
- Publish a shortcut reference from the actual implemented bindings rather than inventing bindings in this draft.

## Cross-platform behavior

| Platform | UX adaptation |
|---|---|
| Web/PWA | Installable experience; explain offline availability and browser storage permission/quota. Request persistent storage where supported and show usage/warnings. |
| Desktop/Tauri | Reuse the web UI, with keychain integration where available. Pair by QR when possible, with the planned short-code fallback when no camera exists. |
| Mobile/Capacitor | Reuse core interactions with touch-sized controls and responsive navigation. Use camera for QR pairing when permission is granted; keep a manual recovery path for denied/unavailable camera access. Sync on app open and on change; do not promise iOS background sync. |

Platform shells should not change the meaning of core commands. Native dialogs and permissions should be introduced only for platform capabilities such as camera or keychain.

## Search and tags

- Search must be scoped to the current Space or clearly communicate when searching across Spaces; this scope is not specified by the plan and must be decided in feature 004.
- Tag filters should be inspectable and removable without losing the current outline location.

## Sync, pairing, and privacy feedback

- Distinguish local saved state from sync state; indicate offline, syncing, synced, and sync error states without suggesting that local edits were lost.
- Pairing should identify the device being added, explain the QR/short-code step, and clearly state when the five-minute token expires.
- Before removing a device, explain that the sync-group key rotates and the removed device cannot read future updates.
- Show device/pairing errors and a safe retry path; never show keys, tokens, or decrypted payloads in logs or UI.
- Explain the relay's role as a ciphertext transport/store, while avoiding unsupported claims about local-at-rest encryption.

## Empty, loading, and error states

- **First run:** Offer a clear path to create/open a Space and explain local/offline behavior.
- **Empty Space:** Provide a focused first-node action and no dead-end blank canvas.
- **Loading:** Preserve the selected Space/location while loading; do not block navigation longer than necessary.
- **Offline:** Keep local editing available and show queued sync status.
- **Storage pressure:** Show current browser quota usage and a warning before the configured threshold; offer cleanup/export actions only if safe and specified.
- **Sync conflict or repair:** Preserve all nodes, explain what changed, and provide navigation to the affected location.

## UX acceptance checks for feature specs

- Structural commands are discoverable and usable without a mouse.
- Sidebar, breadcrumbs, Space selection, and outline selection stay coherent after navigation and sync.
- Offline changes remain visible and are not represented as fully synced.
- Pairing expiry, camera denial, relay disconnection, and quota pressure have explicit recoverable states.
- Core editing remains usable with a large virtualized outline; quantitative performance thresholds are set before acceptance tests are approved.
- Keyboard focus, labels, contrast, and screen-reader announcements are validated against the project's accessibility target, which remains to be selected.

## Open UX decisions

1. Which keyboard shortcuts and structural editing semantics are required?
2. How do collapse/expand, multi-select, drag-and-drop, and undo/redo interact with remote updates?
3. Is search current-Space-only or cross-Space by default?
4. What are the accessibility conformance target and supported browser/platform matrix?
5. What exact thresholds trigger storage warnings, and what cleanup actions are safe?
6. What conflict-repair explanation and recovery controls are required?
