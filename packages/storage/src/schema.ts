/**
 * Versioned schema migrations. Index `i` upgrades the database from
 * `user_version` i to i + 1. Never edit a released migration; add a new one.
 *
 * Shape follows database-design.md: `space_id`-scoped rows, composite parent
 * foreign key so a parent can never sit in another Space, and tombstones
 * (`deleted_at`) instead of hard deletes so sync can later propagate removals.
 */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE spaces (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    deleted_at  INTEGER
  );

  CREATE TABLE nodes (
    id          TEXT PRIMARY KEY,
    space_id    TEXT NOT NULL
                REFERENCES spaces(id) DEFERRABLE INITIALLY DEFERRED,
    parent_id   TEXT,
    content     TEXT NOT NULL,
    order_key   TEXT NOT NULL,
    is_complete INTEGER NOT NULL CHECK (is_complete IN (0, 1)),
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    deleted_at  INTEGER,
    UNIQUE (space_id, id),
    FOREIGN KEY (space_id, parent_id) REFERENCES nodes(space_id, id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE INDEX nodes_siblings ON nodes (space_id, parent_id, order_key, id);
  CREATE INDEX nodes_changes ON nodes (space_id, updated_at);
  `,
  // v2 — search and tags (specs/004-search-and-tags.md). The FTS index is
  // keyed by nodes.rowid and kept in step by triggers, inside the same
  // transaction as every node write. It is rebuildable and never
  // authoritative. Tags are derived from node text by @outliner/search.
  `
  CREATE VIRTUAL TABLE node_search USING fts5(
    content,
    tokenize = 'unicode61 remove_diacritics 2'
  );

  CREATE TRIGGER nodes_search_insert AFTER INSERT ON nodes
  WHEN new.deleted_at IS NULL
  BEGIN
    INSERT INTO node_search (rowid, content) VALUES (new.rowid, new.content);
  END;

  CREATE TRIGGER nodes_search_update AFTER UPDATE OF content, deleted_at ON nodes
  BEGIN
    DELETE FROM node_search WHERE rowid = old.rowid;
    INSERT INTO node_search (rowid, content)
      SELECT new.rowid, new.content WHERE new.deleted_at IS NULL;
  END;

  CREATE TRIGGER nodes_search_delete AFTER DELETE ON nodes
  BEGIN
    DELETE FROM node_search WHERE rowid = old.rowid;
  END;

  INSERT INTO node_search (rowid, content)
    SELECT rowid, content FROM nodes WHERE deleted_at IS NULL;

  CREATE TABLE tags (
    id          TEXT PRIMARY KEY,
    space_id    TEXT NOT NULL
                REFERENCES spaces(id) DEFERRABLE INITIALLY DEFERRED,
    label       TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    UNIQUE (space_id, label),
    UNIQUE (space_id, id)
  );

  CREATE TABLE node_tags (
    space_id  TEXT NOT NULL,
    node_id   TEXT NOT NULL,
    tag_id    TEXT NOT NULL,
    PRIMARY KEY (space_id, node_id, tag_id),
    FOREIGN KEY (space_id, node_id) REFERENCES nodes(space_id, id)
      DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (space_id, tag_id) REFERENCES tags(space_id, id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE INDEX node_tags_by_tag ON node_tags (space_id, tag_id);
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;
