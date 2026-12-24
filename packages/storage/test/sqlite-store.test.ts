import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { OutlineDocument, type OutlineNode } from "@outliner/core";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  MIGRATIONS,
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

  it("upgrades a v3 database with files to text-only rows", () => {
    const old = createSqliteWasmDriver(new sqlite3.oo1.DB(":memory:"));
    old.exec("PRAGMA foreign_keys = ON");
    for (const [version, sql] of MIGRATIONS.slice(0, 3).entries()) {
      old.exec(sql);
      old.exec(`PRAGMA user_version = ${version + 1}`);
    }
    old.exec(
      `INSERT INTO spaces VALUES ('s1', 'Work', 1, 1, NULL);
       INSERT INTO nodes VALUES ('a', 's1', NULL, 'report.pdf', 'a0', 0, 1, 1, NULL);
       INSERT INTO attachments (id, space_id, sha256, byte_size, mime_type,
         original_name, storage_key, text_status, extracted_text, created_at)
       VALUES ('f1', 's1', '${"a".repeat(64)}', 3, 'application/pdf',
         'report.pdf', 'k', 'indexed', 'hello', 1);
       INSERT INTO node_attachments VALUES ('s1', 'a', 'f1', 1);`,
    );
    const upgraded = new SqliteStore(old);
    expect(upgraded.migrate()).toBe(SCHEMA_VERSION);
    expect(upgraded.load()[0]!.nodes).toMatchObject([{ id: "a", content: "report.pdf" }]);
    const tables = old
      .selectObjects("SELECT name FROM sqlite_master WHERE name LIKE '%attachment%'")
      .map((row) => row["name"]);
    expect(tables).toEqual([]);
  });
});
