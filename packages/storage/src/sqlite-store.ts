import type { OutlineNode } from "@outliner/core";
import { MIGRATIONS } from "./schema.js";
import type {
  SqlDriver,
  StorageOp,
  StoreHooks,
  StoredSpace,
} from "./types.js";

export class StorageError extends Error {
  override readonly name = "StorageError";
}

/** SQLite-backed store for Spaces and nodes, shared by every platform. */
export class SqliteStore {
  constructor(
    private readonly db: SqlDriver,
    private readonly now: () => number = Date.now,
    private readonly hooks: StoreHooks = {},
  ) {}

  /** Enables foreign keys and brings the schema to the latest version. */
  migrate(): number {
    this.db.exec("PRAGMA foreign_keys = ON");
    const enforced = this.db.selectObjects("PRAGMA foreign_keys")[0];
    if (Number(enforced?.["foreign_keys"]) !== 1) {
      throw new StorageError("SQLite foreign keys could not be enabled.");
    }

    let version = Number(
      this.db.selectObjects("PRAGMA user_version")[0]?.["user_version"] ?? 0,
    );
    if (version > MIGRATIONS.length) {
      throw new StorageError(
        `Database schema v${version} is newer than this app (v${MIGRATIONS.length}).`,
      );
    }
    const from = version;
    while (version < MIGRATIONS.length) {
      const migration = MIGRATIONS[version]!;
      const next = version + 1;
      this.db.transaction(() => {
        this.db.exec(migration);
        this.db.exec(`PRAGMA user_version = ${next}`);
      });
      version = next;
    }
    if (from !== version) {
      this.db.transaction(() => this.hooks.afterMigrate?.(from, version));
    }
    return version;
  }

  load(): StoredSpace[] {
    const spaces = this.db.selectObjects(
      `SELECT id, name FROM spaces
       WHERE deleted_at IS NULL
       ORDER BY created_at, id`,
    );
    const nodeRows = this.db.selectObjects(
      `SELECT id, space_id, parent_id, content, order_key, is_complete
       FROM nodes
       WHERE deleted_at IS NULL
       ORDER BY space_id, parent_id, order_key, id`,
    );

    const nodesBySpace = new Map<string, OutlineNode[]>();
    for (const row of nodeRows) {
      const node: OutlineNode = {
        id: String(row["id"]),
        spaceId: String(row["space_id"]),
        parentId: row["parent_id"] === null ? null : String(row["parent_id"]),
        content: String(row["content"]),
        order: String(row["order_key"]),
        isComplete: Number(row["is_complete"]) === 1,
      };
      const list = nodesBySpace.get(node.spaceId) ?? [];
      list.push(node);
      nodesBySpace.set(node.spaceId, list);
    }

    return spaces.map((row) => {
      const id = String(row["id"]);
      return {
        space: { id, name: String(row["name"]) },
        nodes: nodesBySpace.get(id) ?? [],
      };
    });
  }

  /** Applies a batch atomically: either every op is saved or none is. */
  apply(ops: readonly StorageOp[]): void {
    if (ops.length === 0) {
      return;
    }
    const at = this.now();
    this.db.transaction(() => {
      for (const op of ops) {
        this.applyOne(op, at);
      }
    });
  }

  private applyOne(op: StorageOp, at: number): void {
    switch (op.type) {
      case "putSpace":
        this.db.exec(
          `INSERT INTO spaces (id, name, created_at, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET
             name = excluded.name,
             updated_at = excluded.updated_at,
             deleted_at = NULL`,
          [op.space.id, op.space.name, at, at],
        );
        return;
      case "putNode": {
        const { node } = op;
        this.db.exec(
          `INSERT INTO nodes (id, space_id, parent_id, content, order_key,
                              is_complete, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET
             parent_id = excluded.parent_id,
             content = excluded.content,
             order_key = excluded.order_key,
             is_complete = excluded.is_complete,
             updated_at = excluded.updated_at,
             deleted_at = NULL
           WHERE nodes.space_id = excluded.space_id`,
          [
            node.id,
            node.spaceId,
            node.parentId,
            node.content,
            node.order,
            node.isComplete ? 1 : 0,
            at,
            at,
          ],
        );
        this.hooks.afterPutNode?.(node);
        return;
      }
      case "deleteNode":
        this.db.exec(
          `UPDATE nodes SET deleted_at = ?, updated_at = ?
           WHERE space_id = ? AND id = ? AND deleted_at IS NULL`,
          [at, at, op.spaceId, op.nodeId],
        );
        this.hooks.afterDeleteNode?.(op.spaceId, op.nodeId);
        return;
    }
  }
}
