import type { OutlineNode } from "@outliner/core";
import { MIGRATIONS } from "./schema.js";
import type {
  AttachmentInfo,
  AttachmentTextStatus,
  NewAttachment,
  SqlDriver,
  SqlValue,
  StorageOp,
  StoreHooks,
  StoredSpace,
} from "./types.js";

/** Upper bound on extracted file text kept for search, in characters. */
export const MAX_ATTACHMENT_TEXT = 1_000_000;

const ATTACHMENT_COLUMNS = `id, space_id, sha256, byte_size, mime_type,
  original_name, text_status, created_at`;

function toAttachment(row: Record<string, SqlValue>): AttachmentInfo {
  return {
    id: String(row["id"]),
    spaceId: String(row["space_id"]),
    sha256: String(row["sha256"]),
    byteSize: Number(row["byte_size"]),
    mimeType: String(row["mime_type"]),
    name: String(row["original_name"]),
    textStatus: String(row["text_status"]) as AttachmentTextStatus,
    createdAt: Number(row["created_at"]),
  };
}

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
      `SELECT n.id, n.space_id, n.parent_id, n.content, n.order_key,
              n.is_complete,
              (SELECT na.attachment_id FROM node_attachments na
               WHERE na.space_id = n.space_id AND na.node_id = n.id
               ORDER BY na.created_at LIMIT 1) AS attachment_id
       FROM nodes n
       WHERE n.deleted_at IS NULL
       ORDER BY n.space_id, n.parent_id, n.order_key, n.id`,
    );
    const attachmentsBySpace = new Map<string, AttachmentInfo[]>();
    for (const row of this.db.selectObjects(
      `SELECT ${ATTACHMENT_COLUMNS} FROM attachments ORDER BY space_id, created_at, id`,
    )) {
      const attachment = toAttachment(row);
      const list = attachmentsBySpace.get(attachment.spaceId) ?? [];
      list.push(attachment);
      attachmentsBySpace.set(attachment.spaceId, list);
    }

    const nodesBySpace = new Map<string, OutlineNode[]>();
    for (const row of nodeRows) {
      const node: OutlineNode = {
        id: String(row["id"]),
        spaceId: String(row["space_id"]),
        parentId: row["parent_id"] === null ? null : String(row["parent_id"]),
        content: String(row["content"]),
        order: String(row["order_key"]),
        isComplete: Number(row["is_complete"]) === 1,
        ...(row["attachment_id"] === null
          ? {}
          : { attachmentId: String(row["attachment_id"]) }),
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
        attachments: attachmentsBySpace.get(id) ?? [],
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
        this.linkAttachment(node.spaceId, node.id, node.attachmentId ?? null, at);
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

  /**
   * Records a file's metadata and extracted text. If the Space already has a
   * file with the same bytes, that one is returned instead (FILE-005-02).
   */
  putAttachment(input: NewAttachment): {
    readonly attachment: AttachmentInfo;
    readonly created: boolean;
  } {
    return this.db.transaction(() => {
      const existing = this.findAttachment(input.spaceId, input.sha256);
      if (existing) {
        return { attachment: existing, created: false };
      }
      let text = input.text;
      let status = input.textStatus;
      if (text !== null && text.length > MAX_ATTACHMENT_TEXT) {
        text = text.slice(0, MAX_ATTACHMENT_TEXT);
        status = "truncated";
      }
      const at = this.now();
      this.db.exec(
        `INSERT INTO attachments (id, space_id, sha256, byte_size, mime_type,
           original_name, storage_key, text_status, extracted_text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.id,
          input.spaceId,
          input.sha256,
          input.byteSize,
          input.mimeType,
          input.name,
          input.sha256,
          status,
          text,
          at,
        ],
      );
      return {
        attachment: {
          id: input.id,
          spaceId: input.spaceId,
          sha256: input.sha256,
          byteSize: input.byteSize,
          mimeType: input.mimeType,
          name: input.name,
          textStatus: status,
          createdAt: at,
        },
        created: true,
      };
    });
  }

  /** The Space's file with these bytes, if it has one. */
  findAttachment(spaceId: string, sha256: string): AttachmentInfo | undefined {
    const row = this.db.selectObjects(
      `SELECT ${ATTACHMENT_COLUMNS} FROM attachments WHERE space_id = ? AND sha256 = ?`,
      [spaceId, sha256],
    )[0];
    return row ? toAttachment(row) : undefined;
  }

  getAttachment(spaceId: string, id: string): AttachmentInfo | undefined {
    const row = this.db.selectObjects(
      `SELECT ${ATTACHMENT_COLUMNS} FROM attachments WHERE space_id = ? AND id = ?`,
      [spaceId, id],
    )[0];
    return row ? toAttachment(row) : undefined;
  }

  /** Keeps `node_attachments` in step with the node's `attachmentId`. */
  private linkAttachment(
    spaceId: string,
    nodeId: string,
    attachmentId: string | null,
    at: number,
  ): void {
    this.db.exec(
      `DELETE FROM node_attachments
       WHERE space_id = ? AND node_id = ? AND attachment_id IS NOT ?`,
      [spaceId, nodeId, attachmentId],
    );
    if (attachmentId !== null) {
      this.db.exec(
        `INSERT INTO node_attachments (space_id, node_id, attachment_id, created_at)
         VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        [spaceId, nodeId, attachmentId, at],
      );
    }
  }
}
