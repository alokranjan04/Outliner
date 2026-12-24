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
  // v3 — files and folders (removed again in v4). File bytes lived
  // in a content-addressed blob store outside SQLite; this is their metadata.
  // One row per distinct file per Space (deduplicated by SHA-256). Text
  // extracted from the file is kept here so its FTS index can be rebuilt.
  `
  CREATE TABLE attachments (
    id             TEXT PRIMARY KEY,
    space_id       TEXT NOT NULL
                   REFERENCES spaces(id) DEFERRABLE INITIALLY DEFERRED,
    sha256         TEXT NOT NULL CHECK (length(sha256) = 64),
    byte_size      INTEGER NOT NULL CHECK (byte_size >= 0),
    mime_type      TEXT NOT NULL,
    original_name  TEXT NOT NULL,
    storage_key    TEXT NOT NULL,
    text_status    TEXT NOT NULL
                   CHECK (text_status IN ('indexed', 'truncated', 'unsupported', 'failed')),
    extracted_text TEXT,
    created_at     INTEGER NOT NULL,
    sync_status    TEXT NOT NULL DEFAULT 'local',
    UNIQUE (space_id, sha256),
    UNIQUE (space_id, id)
  );

  CREATE TABLE node_attachments (
    space_id       TEXT NOT NULL,
    node_id        TEXT NOT NULL,
    attachment_id  TEXT NOT NULL,
    created_at     INTEGER NOT NULL,
    PRIMARY KEY (space_id, node_id, attachment_id),
    FOREIGN KEY (space_id, node_id) REFERENCES nodes(space_id, id)
      DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (space_id, attachment_id) REFERENCES attachments(space_id, id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE INDEX node_attachments_by_attachment
    ON node_attachments (space_id, attachment_id);

  CREATE VIRTUAL TABLE attachment_search USING fts5(
    extracted_text,
    content = 'attachments',
    content_rowid = 'rowid',
    tokenize = 'unicode61 remove_diacritics 2'
  );

  CREATE TRIGGER attachments_search_insert AFTER INSERT ON attachments
  BEGIN
    INSERT INTO attachment_search (rowid, extracted_text)
      VALUES (new.rowid, new.extracted_text);
  END;

  CREATE TRIGGER attachments_search_update AFTER UPDATE OF extracted_text ON attachments
  BEGIN
    INSERT INTO attachment_search (attachment_search, rowid, extracted_text)
      VALUES ('delete', old.rowid, old.extracted_text);
    INSERT INTO attachment_search (rowid, extracted_text)
      VALUES (new.rowid, new.extracted_text);
  END;

  CREATE TRIGGER attachments_search_delete AFTER DELETE ON attachments
  BEGIN
    INSERT INTO attachment_search (attachment_search, rowid, extracted_text)
      VALUES ('delete', old.rowid, old.extracted_text);
  END;
  `,
  // v4 — files and folders removed; the outline is text only. Drops the v3
  // attachment tables. Rows that had a file keep their text (the file name).
  `
  DROP TRIGGER IF EXISTS attachments_search_insert;
  DROP TRIGGER IF EXISTS attachments_search_update;
  DROP TRIGGER IF EXISTS attachments_search_delete;
  DROP TABLE IF EXISTS attachment_search;
  DROP TABLE IF EXISTS node_attachments;
  DROP TABLE IF EXISTS attachments;
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;
