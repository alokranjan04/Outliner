import { describe, expect, it } from "vitest";
import {
  OutlineOperationError,
  SpaceCatalog,
  SpaceNavigationError,
} from "../src/index.js";

describe("SpaceCatalog", () => {
  it("keeps outline data isolated when switching Spaces", () => {
    const catalog = new SpaceCatalog();
    catalog.createSpace("work", "Work");
    catalog.getActiveOutline()?.createNode("same-id", "Work note");
    catalog.createSpace("personal", "Personal");
    catalog.getActiveOutline()?.createNode("same-id", "Personal note");

    catalog.selectSpace("work");
    expect(catalog.getActiveOutline()?.getNode("same-id")?.content).toBe(
      "Work note",
    );
    catalog.selectSpace("personal");
    expect(catalog.getActiveOutline()?.getNode("same-id")?.content).toBe(
      "Personal note",
    );
  });

  it("restores the selected node and its breadcrumbs for each Space", () => {
    const catalog = new SpaceCatalog();
    catalog.createSpace("work", "Work");
    const work = catalog.getActiveOutline()!;
    work.createNode("project", "Project");
    work.createNode("task", "Task", "project");
    catalog.selectNode("task");

    catalog.createSpace("personal", "Personal");
    catalog.getActiveOutline()?.createNode("note", "Note");
    catalog.selectNode("note");
    catalog.selectSpace("work");

    expect(catalog.getSelectedNodeId()).toBe("task");
    expect(catalog.getBreadcrumbs().map((node) => node.id)).toEqual([
      "project",
      "task",
    ]);
  });

  it("supports back, forward, and home navigation through a Space", () => {
    const catalog = new SpaceCatalog();
    catalog.createSpace("work", "Work");
    const outline = catalog.getActiveOutline()!;
    outline.createNode("project", "Project");
    outline.createNode("task", "Task", "project");

    catalog.selectNode("project");
    catalog.selectNode("task");
    expect(catalog.canGoBack()).toBe(true);

    expect(catalog.goBack()).toBe(true);
    expect(catalog.getSelectedNodeId()).toBe("project");
    expect(catalog.goForward()).toBe(true);
    expect(catalog.getSelectedNodeId()).toBe("task");
    catalog.goHome();
    expect(catalog.getSelectedNodeId()).toBeNull();
    expect(catalog.canGoForward()).toBe(false);
  });

  it("rejects selecting a node that is not in the active Space", () => {
    const catalog = new SpaceCatalog();
    catalog.createSpace("one", "One");
    catalog.createSpace("two", "Two");
    catalog.getActiveOutline()?.createNode("only-in-two", "Private");
    catalog.selectSpace("one");

    expect(() => catalog.selectNode("only-in-two")).toThrow(
      OutlineOperationError,
    );
    expect(catalog.getSelectedNodeId()).toBeNull();
  });

  it("trims names and rejects duplicate IDs or blank names", () => {
    const catalog = new SpaceCatalog();
    expect(catalog.createSpace("work", "  Work  ").name).toBe("Work");
    expect(() => catalog.createSpace("work", "Another")).toThrow(
      SpaceNavigationError,
    );
    expect(() => catalog.renameSpace("work", "  ")).toThrow(
      SpaceNavigationError,
    );
  });
});
