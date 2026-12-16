import { generateNKeysBetween } from "fractional-indexing";
import { describe, expect, it } from "vitest";
import { OutlineDocument, OutlineOperationError } from "../src/index.js";

describe("OutlineDocument", () => {
  it("inserts siblings at a requested position using ordered keys", () => {
    const outline = new OutlineDocument("space-1");
    outline.createNode("first", "First");
    outline.createNode("last", "Last");
    const inserted = outline.createNode("middle", "Middle", null, 1);

    expect(outline.getChildren(null).map((node) => node.id)).toEqual([
      "first",
      "middle",
      "last",
    ]);
    expect(inserted.spaceId).toBe("space-1");
    expect(inserted.order < outline.getNode("last")!.order).toBe(true);
  });

  it("indents beneath the preceding sibling without moving descendants", () => {
    const outline = new OutlineDocument("space-1");
    outline.createNode("one", "One");
    outline.createNode("two", "Two");
    outline.createNode("child", "Child", "two");

    const moved = outline.indentNode("two");

    expect(moved.parentId).toBe("one");
    expect(outline.getNode("child")?.parentId).toBe("two");
    expect(outline.getChildren("one").map((node) => node.id)).toEqual(["two"]);
  });

  it("outdents a node to just after its former parent", () => {
    const outline = new OutlineDocument("space-1");
    outline.createNode("one", "One");
    outline.createNode("child", "Child", "one");
    outline.createNode("two", "Two");

    const moved = outline.outdentNode("child");

    expect(moved.parentId).toBeNull();
    expect(outline.getChildren(null).map((node) => node.id)).toEqual([
      "one",
      "child",
      "two",
    ]);
    expect(() => outline.outdentNode("one")).toThrow(OutlineOperationError);
  });

  it("deletes leaf nodes, refuses parents, and can undo a delete", () => {
    const outline = new OutlineDocument("space-1");
    outline.createNode("parent", "Parent");
    outline.createNode("leaf", "Leaf", "parent");

    expect(() => outline.deleteNode("parent")).toThrow(OutlineOperationError);
    outline.deleteNode("leaf");
    expect(outline.getNode("leaf")).toBeUndefined();

    expect(outline.undo()).toBeTruthy();
    expect(outline.getNode("leaf")?.parentId).toBe("parent");
  });

  it("removes a node and lifts its children into its place", () => {
    const outline = new OutlineDocument("space-1");
    outline.createNode("one", "One");
    outline.createNode("gone", "");
    outline.createNode("a", "A", "gone");
    outline.createNode("b", "B", "gone");
    outline.createNode("two", "Two");

    outline.removeNode("gone");

    expect(outline.getNode("gone")).toBeUndefined();
    expect(outline.getChildren(null).map((node) => node.id)).toEqual([
      "one",
      "a",
      "b",
      "two",
    ]);
  });

  it("rejects moves that would create a parent cycle without changing the tree", () => {
    const outline = new OutlineDocument("space-1");
    outline.createNode("parent", "Parent");
    outline.createNode("child", "Child", "parent");

    expect(() => outline.moveNode("parent", "child")).toThrow(
      OutlineOperationError,
    );
    expect(outline.getNode("parent")?.parentId).toBeNull();
    expect(outline.getNode("child")?.parentId).toBe("parent");
  });

  it("undoes and redoes a completion change", () => {
    const outline = new OutlineDocument("space-1");
    outline.createNode("task", "Task");
    outline.setCompleted("task", true);

    expect(outline.undo()).toBeTruthy();
    expect(outline.getNode("task")?.isComplete).toBe(false);
    expect(outline.redo()).toBeTruthy();
    expect(outline.getNode("task")?.isComplete).toBe(true);
  });

  it("undoes and redoes a move without changing the node's children", () => {
    const outline = new OutlineDocument("space-1");
    outline.createNode("parent", "Parent");
    outline.createNode("task", "Task");
    outline.createNode("child", "Child", "task");

    outline.moveNode("task", "parent");
    expect(outline.getNode("task")?.parentId).toBe("parent");
    expect(outline.getNode("child")?.parentId).toBe("task");

    expect(outline.undo()).toBeTruthy();
    expect(outline.getNode("task")?.parentId).toBeNull();
    expect(outline.redo()).toBeTruthy();
    expect(outline.getNode("task")?.parentId).toBe("parent");
    expect(outline.getNode("child")?.parentId).toBe("task");
  });

  it("rejects indenting the first sibling", () => {
    const outline = new OutlineDocument("space-1");
    outline.createNode("first", "First");

    expect(() => outline.indentNode("first")).toThrow(OutlineOperationError);
  });

  it("notifies listeners of every write, including undo and redo", () => {
    const outline = new OutlineDocument("space-1");
    const changes: Array<[string, string | undefined]> = [];
    outline.subscribe((change) =>
      changes.push([change.nodeId, change.node?.content]),
    );

    outline.createNode("a", "A");
    outline.editContent("a", "A2");
    outline.undo();
    outline.redo();
    outline.deleteNode("a");

    expect(changes).toEqual([
      ["a", "A"],
      ["a", "A2"],
      ["a", "A"],
      ["a", "A2"],
      ["a", undefined],
    ]);
  });

  it("loads saved nodes without history and re-roots unreachable ones", () => {
    const outline = new OutlineDocument("space-1");
    const repaired: string[] = [];
    outline.subscribe((change) => repaired.push(change.nodeId));
    const base = { spaceId: "space-1", isComplete: false };

    outline.load([
      { ...base, id: "root", parentId: null, content: "Root", order: "a0" },
      { ...base, id: "child", parentId: "root", content: "Child", order: "a0" },
      { ...base, id: "orphan", parentId: "missing", content: "Orphan", order: "a0" },
      { ...base, id: "x", parentId: "y", content: "X", order: "a0" },
      { ...base, id: "y", parentId: "x", content: "Y", order: "a0" },
    ]);

    expect(outline.undo()).toBe(false);
    expect(outline.getNode("child")?.parentId).toBe("root");
    expect(outline.getNode("orphan")?.parentId).toBeNull();
    // Cycle broken at the lowest id; the other node stays beneath it.
    expect(outline.getNode("x")?.parentId).toBeNull();
    expect(outline.getNode("y")?.parentId).toBe("x");
    expect(repaired).toEqual(["orphan", "x"]);
  });

  it("undoes and redoes a transaction as a single step", () => {
    const outline = new OutlineDocument("space-1");
    outline.createNode("a", "Alpha beta");
    expect(outline.canRedo()).toBe(false);

    outline.transaction(() => {
      outline.editContent("a", "Alpha");
      outline.createNode("b", " beta", null, 1);
    });

    expect(outline.undo()).toEqual(["b", "a"]);
    expect(outline.getNode("b")).toBeUndefined();
    expect(outline.getNode("a")?.content).toBe("Alpha beta");
    expect(outline.canRedo()).toBe(true);

    expect(outline.redo()).toEqual(["a", "b"]);
    expect(outline.getChildren(null).map((node) => node.content)).toEqual([
      "Alpha",
      " beta",
    ]);
  });

  it("undoes removeNode, including lifted children, in one step", () => {
    const outline = new OutlineDocument("space-1");
    outline.createNode("gone", "Gone");
    outline.createNode("kid", "Kid", "gone");

    outline.removeNode("gone");
    expect(outline.getNode("kid")?.parentId).toBeNull();

    outline.undo();
    expect(outline.getNode("gone")).toBeDefined();
    expect(outline.getNode("kid")?.parentId).toBe("gone");
    expect(outline.hasChildren("gone")).toBe(true);
  });

  it("keeps 100,000 nodes fast to build, query and edit", () => {
    const outline = new OutlineDocument("space-1");
    const keys = generateNKeysBetween(null, null, 1000);
    const nodes = [];
    for (let i = 0; i < 100_000; i++) {
      // 100 top-level nodes, each with ~1,000 children.
      const parentId = i < 100 ? null : `n${i % 100}`;
      const siblingIndex = i < 100 ? i : Math.floor(i / 100);
      nodes.push({
        id: `n${i}`,
        spaceId: "space-1",
        parentId,
        content: `Node ${i}`,
        order: keys[siblingIndex]!,
        isComplete: false,
      });
    }

    const started = performance.now();
    outline.load(nodes);
    for (let i = 0; i < 100; i++) {
      outline.getChildren(`n${i}`);
    }
    outline.createNode("new", "New", "n5", 0);
    outline.indentNode("n1");
    outline.undo();
    const elapsed = performance.now() - started;

    expect(outline.size).toBe(100_001);
    expect(outline.getChildren("n5")[0]?.id).toBe("new");
    // Generous bound: scanning every node per call would take many seconds.
    expect(elapsed).toBeLessThan(3000);
  });

  it("keeps at least the last 10 steps and drops the oldest past its limit", () => {
    const outline = new OutlineDocument("space-1");
    outline.createNode("n", "v0");
    for (let i = 1; i <= 120; i++) {
      outline.editContent("n", `v${i}`);
    }
    for (let i = 119; i >= 20; i--) {
      expect(outline.undo()).toBeTruthy();
      expect(outline.getNode("n")?.content).toBe(`v${i}`);
    }
    // 100 steps kept by default; the oldest edits (and the create) are gone.
    expect(outline.canUndo()).toBe(false);
    expect(outline.getNode("n")?.content).toBe("v20");

    const small = new OutlineDocument("space-1", { historyLimit: 10 });
    small.createNode("n", "v0");
    for (let i = 1; i <= 15; i++) {
      small.editContent("n", `v${i}`);
    }
    let undone = 0;
    while (small.undo()) {
      undone++;
    }
    expect(undone).toBe(10);
    expect(small.getNode("n")?.content).toBe("v5");
  });

  it("keeps a row's attachment through edits, removal and undo", () => {
    const doc = new OutlineDocument("space");
    doc.createNode("folder", "Reports");
    const file = doc.createNode("file", "q3.pdf", "folder", 0, "att-1");
    expect(file.attachmentId).toBe("att-1");
    expect(doc.createNode("plain", "Note").attachmentId).toBeUndefined();

    doc.editContent("file", "Q3 report");
    expect(doc.getNode("file")?.attachmentId).toBe("att-1");

    doc.removeNode("file");
    expect(doc.getNode("file")).toBeUndefined();
    doc.undo();
    expect(doc.getNode("file")).toMatchObject({
      content: "Q3 report",
      attachmentId: "att-1",
      parentId: "folder",
    });
  });
});
