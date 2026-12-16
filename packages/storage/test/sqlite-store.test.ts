import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { OutlineDocument, type OutlineNode } from "@outliner/core";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  MAX_ATTACHMENT_TEXT,
  MIGRATIONS,
  MemoryBlobStore,
  SCHEMA_VERSION,
  SqliteStore,
  StorageError,
  createSqliteWasmDriver,
  type SqlDriver,
} from "../src/index.js";

type Sqlite3 = Awaited<ReturnType<typeof sqlite3InitModule>>;
let sqlite3: Sqlite3;

beforeAll(async () => {
  sqlite3 = await sqlite3InitModule();
});

let driver: SqlDriver;
let store: SqliteStore;
let clock: number;

beforeEach(() => {
  driver = createSqliteWasmDriver(new sqlite3.oo1.DB(":memory:"));
  clock = 1000;
  store = new SqliteStore(driver, () => clock);
  store.migrate();
});

function node(overrides: Partial<OutlineNode> & { id: string }): OutlineNode {
  return {
    spaceId: "s1",
    parentId: null,
    content: overrides.id,
    order: "a0",
    isComplete: false,
    ...overrides,
  };
}

describe("SqliteStore", () => {
  it("migrates once and is idempotent", () => {
    expect(store.migrate()).toBe(SCHEMA_VERSION);
    const version = driver.selectObjects("PRAGMA user_version")[0];
    expect(Number(version?.["user_version"])).toBe(SCHEMA_VERSION);
  });

  it("refuses a database from a newer app version", () => {
    driver.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    expect(() => store.migrate()).toThrow(StorageError);
  });

  it("round-trips Spaces and nodes, keeping Spaces apart", () => {
    store.apply([
      { type: "putSpace", space: { id: "s1", name: "Work" } },
      { type: "putSpace", space: { id: "s2", name: "Home" } },
      { type: "putNode", node: node({ id: "p", content: "Parent" }) },
      {
        type: "putNode",
        node: node({ id: "c", parentId: "p", content: "Child", isComplete: true }),
      },
      { type: "putNode", node: node({ id: "h", spaceId: "s2", content: "Home note" }) },
    ]);

    const loaded = store.load();
    expect(loaded.map((entry) => entry.space.name)).toEqual(["Work", "Home"]);
    expect(loaded[0]!.nodes).toEqual([
      node({ id: "p", content: "Parent" }),
      node({ id: "c", parentId: "p", content: "Child", isComplete: true }),
    ]);
    expect(loaded[1]!.nodes.map((n) => n.id)).toEqual(["h"]);
  });

  it("accepts a child written before its parent within one batch", () => {
    store.apply([
      { type: "putNode", node: node({ id: "c", parentId: "p" }) },
      { type: "putNode", node: node({ id: "p" }) },
      { type: "putSpace", space: { id: "s1", name: "Work" } },
    ]);
    expect(store.load()[0]!.nodes).toHaveLength(2);
  });

  it("rejects a parent in another Space and rolls back the whole batch", () => {
    store.apply([
      { type: "putSpace", space: { id: "s1", name: "Work" } },
      { type: "putSpace", space: { id: "s2", name: "Home" } },
      { type: "putNode", node: node({ id: "other", spaceId: "s2" }) },
    ]);

    expect(() =>
      store.apply([
        { type: "putNode", node: node({ id: "ok" }) },
        { type: "putNode", node: node({ id: "bad", parentId: "other" }) },
      ]),
    ).toThrow();
    expect(store.load()[0]!.nodes).toEqual([]);
  });

  it("tombstones deleted nodes and revives them when written again", () => {
    store.apply([
      { type: "putSpace", space: { id: "s1", name: "Work" } },
      { type: "putNode", node: node({ id: "n" }) },
    ]);
    clock = 2000;
    store.apply([{ type: "deleteNode", spaceId: "s1", nodeId: "n" }]);

    expect(store.load()[0]!.nodes).toEqual([]);
    const row = driver.selectObjects("SELECT deleted_at FROM nodes WHERE id = 'n'")[0];
    expect(Number(row?.["deleted_at"])).toBe(2000);

    store.apply([{ type: "putNode", node: node({ id: "n", content: "Back" }) }]);
    expect(store.load()[0]!.nodes[0]?.content).toBe("Back");
  });

  it("restores an outline exactly as it was saved", () => {
    const outline = new OutlineDocument("s1");
    store.apply([{ type: "putSpace", space: { id: "s1", name: "Work" } }]);
    outline.subscribe((change) =>
      store.apply([
        change.node
          ? { type: "putNode", node: change.node }
          : { type: "deleteNode", spaceId: change.spaceId, nodeId: change.nodeId },
      ]),
    );
    outline.createNode("a", "A");
    outline.createNode("b", "B");
    outline.createNode("c", "C", "a");
    outline.indentNode("b");
    outline.setCompleted("c", true);
    outline.createNode("tmp", "Temp");
    outline.deleteNode("tmp");

    const restored = new OutlineDocument("s1");
    restored.load(store.load()[0]!.nodes);
    const shape = (doc: OutlineDocument, parentId: string | null): unknown =>
      doc.getChildren(parentId).map((n) => [n.content, n.isComplete, shape(doc, n.id)]);
    expect(shape(restored, null)).toEqual(shape(outline, null));
    expect(shape(restored, null)).toEqual([
      ["A", false, [["C", true, []], ["B", false, []]]],
    ]);
  });

  describe("attachments (FILE-005-02)", () => {
    const hash = (char: string) => char.repeat(64);
    const file = (overrides: Partial<Parameters<SqliteStore["putAttachment"]>[0]> = {}) => ({
      id: "f1",
      spaceId: "s1",
      sha256: hash("a"),
      byteSize: 3,
      mimeType: "text/plain",
      name: "notes.txt",
      textStatus: "indexed" as const,
      text: "hello world",
      ...overrides,
    });

    beforeEach(() => {
      store.apply([
        { type: "putSpace", space: { id: "s1", name: "Work" } },
        { type: "putSpace", space: { id: "s2", name: "Home" } },
      ]);
    });

    it("stores identical bytes once per Space and keeps every reference", () => {
      const first = store.putAttachment(file());
      const again = store.putAttachment(file({ id: "f2", name: "copy.txt" }));
      expect(first.created).toBe(true);
      expect(again).toEqual({ attachment: first.attachment, created: false });

      // Another Space gets its own record for the same bytes.
      const other = store.putAttachment(file({ id: "f3", spaceId: "s2" }));
      expect(other.created).toBe(true);

      store.apply([
        { type: "putNode", node: node({ id: "a", attachmentId: "f1", order: "a0" }) },
        { type: "putNode", node: node({ id: "b", attachmentId: "f1", order: "a1" }) },
      ]);
      const [work] = store.load();
      expect(work!.attachments.map((a) => a.id)).toEqual(["f1"]);
      expect(work!.nodes.map((n) => [n.id, n.attachmentId])).toEqual([
        ["a", "f1"],
        ["b", "f1"],
      ]);
    });

    it("links and unlinks a row's file as the row changes", () => {
      store.putAttachment(file());
      store.apply([{ type: "putNode", node: node({ id: "a", attachmentId: "f1" }) }]);
      store.apply([{ type: "putNode", node: node({ id: "a" }) }]);
      expect(store.load()[0]!.nodes[0]!.attachmentId).toBeUndefined();
      expect(store.load()[0]!.attachments).toHaveLength(1);
    });

    it("rejects a link to a file that was never stored", () => {
      expect(() =>
        store.apply([{ type: "putNode", node: node({ id: "a", attachmentId: "nope" }) }]),
      ).toThrow();
      expect(store.load()[0]!.nodes).toEqual([]);
    });

    it("caps the text kept for search", () => {
      const { attachment } = store.putAttachment(
        file({ text: "x".repeat(MAX_ATTACHMENT_TEXT + 10) }),
      );
      expect(attachment.textStatus).toBe("truncated");
      const row = driver.selectObjects(
        "SELECT length(extracted_text) AS n FROM attachments",
      )[0];
      expect(Number(row?.["n"])).toBe(MAX_ATTACHMENT_TEXT);
    });

    it("upgrades a v2 database without losing its outline", () => {
      const old = createSqliteWasmDriver(new sqlite3.oo1.DB(":memory:"));
      old.exec("PRAGMA foreign_keys = ON");
      for (const [version, sql] of MIGRATIONS.slice(0, 2).entries()) {
        old.exec(sql);
        old.exec(`PRAGMA user_version = ${version + 1}`);
      }
      old.exec(
        `INSERT INTO spaces VALUES ('s1', 'Work', 1, 1, NULL);
         INSERT INTO nodes VALUES ('a', 's1', NULL, 'Kept', 'a0', 0, 1, 1, NULL);`,
      );
      const upgraded = new SqliteStore(old);
      expect(upgraded.migrate()).toBe(SCHEMA_VERSION);
      expect(upgraded.load()[0]).toMatchObject({
        nodes: [{ id: "a", content: "Kept" }],
        attachments: [],
      });
    });
  });
});

describe("MemoryBlobStore", () => {
  it("returns copies of what was written", async () => {
    const blobs = new MemoryBlobStore();
    const bytes = new Uint8Array([1, 2, 3]);
    await blobs.write("k", bytes);
    bytes[0] = 9;
    expect(await blobs.has("k")).toBe(true);
    expect(Array.from((await blobs.read("k"))!)).toEqual([1, 2, 3]);
    expect(await blobs.read("missing")).toBeUndefined();
  });
});
