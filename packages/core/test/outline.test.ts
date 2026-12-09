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

    expect(outline.undo()).toBe(true);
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

    expect(outline.undo()).toBe(true);
    expect(outline.getNode("task")?.isComplete).toBe(false);
    expect(outline.redo()).toBe(true);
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

    expect(outline.undo()).toBe(true);
    expect(outline.getNode("task")?.parentId).toBeNull();
    expect(outline.redo()).toBe(true);
    expect(outline.getNode("task")?.parentId).toBe("parent");
    expect(outline.getNode("child")?.parentId).toBe("task");
  });

  it("rejects indenting the first sibling", () => {
    const outline = new OutlineDocument("space-1");
    outline.createNode("first", "First");

    expect(() => outline.indentNode("first")).toThrow(OutlineOperationError);
  });
});
