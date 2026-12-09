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
];

export const SCHEMA_VERSION = MIGRATIONS.length;
