import type { OutlineNode } from "@outliner/core";
import type { SqlDriver, StoreHooks } from "@outliner/storage";
import { isEmptyQuery, parseQuery, toFtsMatch } from "./query.js";
import { extractTags, tagId } from "./tags.js";

export const DEFAULT_RESULT_LIMIT = 10_000;

export interface SearchResult {
  /**
   * Ids of matching live nodes in the Space, at most `limit`. A row matches
   * when every word is in its text or its attached file's text.
   */
  readonly nodeIds: readonly string[];
  /** True when more nodes matched than were returned. */
  readonly truncated: boolean;
}

export interface TagCount {
  readonly label: string;
  readonly count: number;
}

/**
 * Full-text search and tags over the SQLite store.
 *
 * Node text is indexed in the `node_search` FTS5 table by triggers on
 * `nodes`, so it can never drift from saved data. Tags are parsed from node
 * text here and written through {@link hooks}, inside the store's own
 * transaction. Both are rebuildable from `nodes` with {@link rebuild}.
 */
export class SearchIndex {
  readonly hooks: StoreHooks = {
    afterPutNode: (node) => this.indexTags(node),
    afterDeleteNode: (spaceId, nodeId) => this.removeTags(spaceId, nodeId),
    afterMigrate: (from) => {
      // Schema v2 introduced search; index anything saved before it.
      if (from < 2) {
        this.rebuildTags();
      }
    },
  };

  constructor(
    private readonly db: SqlDriver,
    private readonly now: () => number = Date.now,
  ) {}

  search(
    spaceId: string,
    input: string,
    limit: number = DEFAULT_RESULT_LIMIT,
  ): SearchResult {
    const query = parseQuery(input);
    if (isEmptyQuery(query)) {
      return { nodeIds: [], truncated: false };
    }
    const clauses = ["n.space_id = ?", "n.deleted_at IS NULL"];
    const params: Array<string | number> = [spaceId];
    // Each word must appear in the row's text or in its file's text
    // (specs/005-files-and-folders.md), so "budget 2027" finds a row named
    // "budget.pdf" whose file mentions 2027.
    for (const term of query.terms) {
      const match = toFtsMatch([term]);
      clauses.push(
        `(n.rowid IN (SELECT rowid FROM node_search WHERE node_search MATCH ?)
          OR EXISTS (
            SELECT 1 FROM node_attachments na
            JOIN attachments a ON a.space_id = na.space_id AND a.id = na.attachment_id
            WHERE na.space_id = n.space_id AND na.node_id = n.id
              AND a.rowid IN (
                SELECT rowid FROM attachment_search WHERE attachment_search MATCH ?)))`,
      );
      params.push(match, match);
    }
    for (const tag of query.tags) {
      clauses.push(
        `EXISTS (SELECT 1 FROM node_tags t
                 WHERE t.space_id = n.space_id AND t.node_id = n.id AND t.tag_id = ?)`,
      );
      params.push(tagId(spaceId, tag));
    }
    params.push(limit + 1);
    const rows = this.db.selectObjects(
      `SELECT n.id FROM nodes n WHERE ${clauses.join(" AND ")} LIMIT ?`,
      params,
    );
    const nodeIds = rows.slice(0, limit).map((row) => String(row["id"]));
    return { nodeIds, truncated: rows.length > limit };
  }

  /** Tags used by live nodes in the Space, most used first. */
  listTags(spaceId: string): TagCount[] {
    return this.db
      .selectObjects(
        `SELECT t.label AS label, COUNT(*) AS count
         FROM node_tags nt
         JOIN tags t ON t.space_id = nt.space_id AND t.id = nt.tag_id
         JOIN nodes n ON n.space_id = nt.space_id AND n.id = nt.node_id
         WHERE nt.space_id = ? AND n.deleted_at IS NULL
         GROUP BY t.label
         ORDER BY count DESC, t.label`,
        [spaceId],
      )
      .map((row) => ({ label: String(row["label"]), count: Number(row["count"]) }));
  }

  /** Recreates the text index and tags from `nodes` (SRCH-004-03). */
  rebuild(): void {
    this.db.transaction(() => {
      this.db.exec("DELETE FROM node_search");
      this.db.exec(
        `INSERT INTO node_search (rowid, content)
         SELECT rowid, content FROM nodes WHERE deleted_at IS NULL`,
      );
      this.rebuildTags();
      // File text is kept in `attachments`; re-derive its index from there.
      this.db.exec(
        "INSERT INTO attachment_search (attachment_search) VALUES ('rebuild')",
      );
    });
  }

  private rebuildTags(): void {
    this.db.exec("DELETE FROM node_tags");
    this.db.exec("DELETE FROM tags");
    const rows = this.db.selectObjects(
      "SELECT id, space_id, content FROM nodes WHERE deleted_at IS NULL",
    );
    for (const row of rows) {
      this.writeTags(
        String(row["space_id"]),
        String(row["id"]),
        extractTags(String(row["content"])),
      );
    }
  }

  private indexTags(node: OutlineNode): void {
    const wanted = extractTags(node.content);
    const current = this.db
      .selectObjects(
        "SELECT tag_id FROM node_tags WHERE space_id = ? AND node_id = ?",
        [node.spaceId, node.id],
      )
      .map((row) => String(row["tag_id"]));
    const wantedIds = new Set(wanted.map((label) => tagId(node.spaceId, label)));
    if (
      current.length === wantedIds.size &&
      current.every((id) => wantedIds.has(id))
    ) {
      return;
    }
    this.removeTags(node.spaceId, node.id);
    this.writeTags(node.spaceId, node.id, wanted);
  }

  private writeTags(spaceId: string, nodeId: string, labels: readonly string[]) {
    const at = this.now();
    for (const label of labels) {
      const id = tagId(spaceId, label);
      this.db.exec(
        `INSERT INTO tags (id, space_id, label, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (id) DO NOTHING`,
        [id, spaceId, label, at],
      );
      this.db.exec(
        `INSERT INTO node_tags (space_id, node_id, tag_id) VALUES (?, ?, ?)
         ON CONFLICT DO NOTHING`,
        [spaceId, nodeId, id],
      );
    }
  }

  private removeTags(spaceId: string, nodeId: string): void {
    const ids = this.db
      .selectObjects(
        "SELECT tag_id FROM node_tags WHERE space_id = ? AND node_id = ?",
        [spaceId, nodeId],
      )
      .map((row) => String(row["tag_id"]));
    if (ids.length === 0) {
      return;
    }
    this.db.exec("DELETE FROM node_tags WHERE space_id = ? AND node_id = ?", [
      spaceId,
      nodeId,
    ]);
    for (const id of ids) {
      // Drop the tag once no node uses it any more.
      this.db.exec(
        `DELETE FROM tags WHERE space_id = ? AND id = ?
         AND NOT EXISTS (SELECT 1 FROM node_tags WHERE space_id = ? AND tag_id = ?)`,
        [spaceId, id, spaceId, id],
      );
    }
  }
}
