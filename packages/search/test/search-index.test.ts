import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import type { OutlineNode } from "@outliner/core";
import {
  MIGRATIONS,
  SqliteStore,
  createSqliteWasmDriver,
  type SqlDriver,
  type StorageOp,
} from "@outliner/storage";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SearchIndex } from "../src/index.js";

type Sqlite3 = Awaited<ReturnType<typeof sqlite3InitModule>>;
let sqlite3: Sqlite3;
let db: SqlDriver;
let store: SqliteStore;
let index: SearchIndex;

beforeAll(async () => {
  sqlite3 = await sqlite3InitModule();
});

function open(driver = createSqliteWasmDriver(new sqlite3.oo1.DB(":memory:"))) {
  db = driver;
  index = new SearchIndex(db, () => 1);
  store = new SqliteStore(db, () => 1, index.hooks);
  store.migrate();
}

beforeEach(() => open());

const node = (
  id: string,
  content: string,
  extra: Partial<OutlineNode> = {},
): OutlineNode => ({
  id,
  spaceId: "s1",
  parentId: null,
  content,
  order: "a0",
  isComplete: false,
  ...extra,
});

const put = (...nodes: OutlineNode[]): StorageOp[] =>
  nodes.map((n) => ({ type: "putNode", node: n }));

function seed() {
  store.apply([
    { type: "putSpace", space: { id: "s1", name: "Work" } },
    { type: "putSpace", space: { id: "s2", name: "Home" } },
    ...put(
      node("cafe", "Plan the café launch #Urgent"),
      node("groceries", "Buy groceries #errands"),
      node("bank", "Call the bank #urgent #finance"),
      node("other", "Café in another space #urgent", { spaceId: "s2" }),
    ),
  ]);
}

const ids = (spaceId: string, query: string) =>
  [...index.search(spaceId, query).nodeIds].sort();

describe("SearchIndex", () => {
  it("SRCH-004-01: finds text by accent-insensitive prefix within one Space", () => {
    seed();
    expect(ids("s1", "cafe")).toEqual(["cafe"]);
    expect(ids("s1", "LAUN pla")).toEqual(["cafe"]);
    expect(ids("s1", "plan groceries")).toEqual([]);
    expect(ids("s2", "café")).toEqual(["other"]);
  });

  it("SRCH-004-01: edits and deletes never leave stale results", () => {
    seed();
    store.apply(put(node("cafe", "Plan the launch")));
    expect(ids("s1", "cafe")).toEqual([]);
    expect(ids("s1", "launch")).toEqual(["cafe"]);

    store.apply([{ type: "deleteNode", spaceId: "s1", nodeId: "cafe" }]);
    expect(ids("s1", "launch")).toEqual([]);

    store.apply(put(node("cafe", "Revived launch")));
    expect(ids("s1", "launch")).toEqual(["cafe"]);
  });

  it("SRCH-004-02: filters by tag and counts tags per Space", () => {
    seed();
    expect(ids("s1", "#urgent")).toEqual(["bank", "cafe"]);
    expect(ids("s1", "#urgent #finance")).toEqual(["bank"]);
    expect(ids("s1", "#urgent bank")).toEqual(["bank"]);
    expect(index.listTags("s1")).toEqual([
      { label: "urgent", count: 2 },
      { label: "errands", count: 1 },
      { label: "finance", count: 1 },
    ]);
    expect(index.listTags("s2")).toEqual([{ label: "urgent", count: 1 }]);
  });

  it("SRCH-004-02: drops a tag when its last use is edited away or deleted", () => {
    seed();
    store.apply(put(node("bank", "Call the bank")));
    expect(index.listTags("s1").map((t) => t.label)).toEqual([
      "errands",
      "urgent",
    ]);
    store.apply([{ type: "deleteNode", spaceId: "s1", nodeId: "groceries" }]);
    expect(index.listTags("s1").map((t) => t.label)).toEqual(["urgent"]);
    const orphans = db.selectObjects(
      "SELECT COUNT(*) AS n FROM tags WHERE id NOT IN (SELECT tag_id FROM node_tags)",
    );
    expect(Number(orphans[0]?.["n"])).toBe(0);
  });

  it("SRCH-004-03: a rebuild reproduces the same results and tag counts", () => {
    seed();
    const before = {
      cafe: ids("s1", "cafe"),
      urgent: ids("s1", "#urgent"),
      tags: index.listTags("s1"),
    };
    db.exec("DELETE FROM node_search");
    db.exec("DELETE FROM node_tags");
    db.exec("DELETE FROM tags");
    expect(ids("s1", "cafe")).toEqual([]);

    index.rebuild();
    expect({
      cafe: ids("s1", "cafe"),
      urgent: ids("s1", "#urgent"),
      tags: index.listTags("s1"),
    }).toEqual(before);
  });

  it("indexes data saved before search existed when upgrading from v1", () => {
    const raw = createSqliteWasmDriver(new sqlite3.oo1.DB(":memory:"));
    raw.exec("PRAGMA foreign_keys = ON");
    raw.exec(MIGRATIONS[0]!);
    raw.exec("PRAGMA user_version = 1");
    raw.exec("INSERT INTO spaces VALUES ('s1', 'Work', 1, 1, NULL)");
    raw.exec(
      `INSERT INTO nodes (id, space_id, parent_id, content, order_key, is_complete, created_at, updated_at)
       VALUES ('old', 's1', NULL, 'Legacy note #keep', 'a0', 0, 1, 1)`,
    );

    open(raw);
    expect(ids("s1", "legacy")).toEqual(["old"]);
    expect(index.listTags("s1")).toEqual([{ label: "keep", count: 1 }]);
  });

  it("reports truncation and ignores empty or punctuation-only queries", () => {
    store.apply([
      { type: "putSpace", space: { id: "s1", name: "Work" } },
      ...put(...Array.from({ length: 5 }, (_, i) => node(`n${i}`, `Item ${i}`))),
    ]);
    expect(index.search("s1", "item", 3)).toEqual({
      nodeIds: expect.any(Array),
      truncated: true,
    });
    expect(index.search("s1", "item", 3).nodeIds).toHaveLength(3);
    expect(index.search("s1", "item", 5).truncated).toBe(false);
    expect(index.search("s1", "  -- ").nodeIds).toEqual([]);
    expect(index.search("s1", '"OR NEAR(').nodeIds).toEqual([]);
  });

  describe("file text (FILE-005-04)", () => {
    function attach(id: string, spaceId: string, text: string | null, sha: string) {
      store.putAttachment({
        id,
        spaceId,
        sha256: sha.repeat(64),
        byteSize: 10,
        mimeType: "application/pdf",
        name: `${id}.pdf`,
        textStatus: text === null ? "unsupported" : "indexed",
        text,
      });
    }

    beforeEach(() => {
      seed();
      attach("f-budget", "s1", "Forecast for the fiscal year 2027: héllo", "a");
      attach("f-other", "s2", "Forecast in another space", "b");
      attach("f-image", "s1", null, "c");
      store.apply(
        put(
          node("budget", "budget.pdf", { attachmentId: "f-budget", order: "b0" }),
          node("image", "photo.png", { attachmentId: "f-image", order: "b1" }),
          node("x", "Forecast elsewhere", { spaceId: "s2", attachmentId: "f-other" }),
        ),
      );
    });

    it("finds a row by a phrase inside its file, in its own Space only", () => {
      expect(ids("s1", "fiscal")).toEqual(["budget"]);
      expect(ids("s1", "hello")).toEqual(["budget"]);
      expect(ids("s2", "fiscal")).toEqual([]);
      expect(ids("s1", "forecast")).toEqual(["budget"]);
    });

    it("lets words match across the row's name and its file's text", () => {
      expect(ids("s1", "budget 2027")).toEqual(["budget"]);
      expect(ids("s1", "budget groceries")).toEqual([]);
    });

    it("stops matching once the row is deleted or its file detached", () => {
      store.apply([{ type: "deleteNode", spaceId: "s1", nodeId: "budget" }]);
      expect(ids("s1", "fiscal")).toEqual([]);
      store.apply(put(node("budget", "budget.pdf", { order: "b0" })));
      expect(ids("s1", "fiscal")).toEqual([]);
    });

    it("rebuilds the file text index from stored text", () => {
      db.exec("INSERT INTO attachment_search (attachment_search) VALUES ('delete-all')");
      expect(ids("s1", "fiscal")).toEqual([]);
      index.rebuild();
      expect(ids("s1", "fiscal")).toEqual(["budget"]);
    });
  });
});
