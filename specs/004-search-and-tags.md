# 004 — Search and tags

**Covers:** US-11 (search), US-12 (tags) · **Test cases:** SRCH-004-01 to SRCH-004-03 in [milestone-test-cases.md](../milestone-test-cases.md)
**Status:** Implemented on `feature/search-and-tags`

This spec settles the open decisions that [database-design.md](../database-design.md) left for feature 004: tag syntax and normalization, search scope, ranking, and how results are shown.

## Decisions

| Question | Decision | Why |
|---|---|---|
| How are tags added? | Typed inline in a row's text as `#word`, e.g. `Call the bank #finance #urgent`. No separate tag editor. | Fastest to type; matches how outliners are used; text stays the single source of truth, so export/sync need nothing extra. |
| What counts as a tag? | `#` followed by letters, digits, `_` or `-` (any language), not preceded by a letter/digit (so `a#b` and URLs' `#anchor` after a word aren't tags). Trailing `-` is dropped. Max 64 characters. | Predictable, Unicode-friendly, avoids false positives. |
| Normalization | Case-insensitive and Unicode NFC: `#Urgent`, `#URGENT` and `#urgent` are the same tag, listed as `#urgent`. | Users don't expect case to split a tag. |
| Tag lifecycle | A tag exists while at least one live row uses it; it disappears automatically when the last use is edited away or deleted. | No orphan tags to manage. |
| Search scope | The active Space only, within the item you're zoomed into (the whole Space from Home). | Never leaks other Spaces (NAV-003-01); zooming in is how users narrow a search in an outliner. |
| Matching | Every word must match (AND), as a word prefix, ignoring case and accents (`cafe` finds `Café`). `#tag` words match tags exactly. | Search-as-you-type needs prefixes; accents are hard to type. |
| How results show | The outline filters **in place**: matching rows plus their ancestors (dimmed, for context), all expanded. Rows stay editable. | Keeps the user in their outline rather than a separate result list; context shows where each hit lives. |
| Ordering / ranking | Outline order. | Results are shown inside the outline, so relevance ranking would not be visible. |
| Large result sets | First 10,000 matches are shown, with a "showing first 10,000" note. | Keeps very common words responsive on 100k-node outlines. |
| Rows changed while filtering | Rows you create or edit while a search is active stay visible until the search changes, even if they no longer match. | Rows never vanish under the cursor. |
| Where search runs | SQLite FTS5 in the storage worker, kept in sync by triggers in the same transaction as each node write. Pending edits are saved before each search. | Plan §1; one index for outline text now and attachment text in feature 005. |
| Index recovery | The FTS index and tag tables are rebuildable from `nodes` and are rebuilt automatically when the schema is upgraded. | database-design.md: FTS5 is not authoritative data. |

## Acceptance criteria

**SRCH-004-01 — Search indexed node content**
- Given rows "Plan the café launch" and "Buy groceries", when I search `cafe`, then only "Plan the café launch" (and its ancestors) is shown and the count says 1 match.
- Given that result, when I edit the row to "Plan the launch" and search `cafe` again, then there are no matches (no stale results).
- Given a search, when I press Escape, then the full outline returns.

**SRCH-004-02 — Filter by tag**
- Given rows tagged `#urgent` and `#Urgent` and one untagged row, then the sidebar lists `#urgent (2)`.
- When I click `#urgent`, then only the two tagged rows (and ancestors) are shown.
- Given another Space with a row tagged `#urgent`, then neither its row nor its count appears while the first Space is active.
- When the last `#urgent` is edited away, then `#urgent` disappears from the list.

**SRCH-004-03 — Rebuild search index**
- Given saved rows, when the FTS and tag tables are cleared and rebuilt from `nodes`, then searches and tag counts match the state before the rebuild.

## Keyboard

- `Ctrl/⌘+K` focuses search; typing filters after a short pause.
- `Enter` in search moves to the first match; `Escape` clears the search.
