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
```

The initial `packages/core` slice provides per-Space in-memory outline nodes, fractional sibling ordering, create/edit, complete, move/indent, and local undo/redo. `apps/web` wires Space creation/switching, editable hierarchical notes, drilldown breadcrumbs, and back/forward navigation together. App data is currently in memory and clears on refresh; SQLite persistence, Yjs synchronization, and native application shells remain future work.
