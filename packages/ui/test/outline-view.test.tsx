// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OutlineView } from "../src/outline-view.js";

afterEach(cleanup);

describe("OutlineView", () => {
  it("shows nested nodes and emits drilldown and completion actions", async () => {
    const user = userEvent.setup();
    const onDrillDown = vi.fn();
    const onEditContent = vi.fn();
    const onToggleComplete = vi.fn();

    render(
      <OutlineView
        parentId={null}
        nodes={[
          {
            id: "project",
            parentId: null,
            content: "Project",
            order: "a0",
            isComplete: false,
          },
          {
            id: "task",
            parentId: "project",
            content: "Task",
            order: "a0",
            isComplete: false,
          },
        ]}
        onDrillDown={onDrillDown}
        onEditContent={onEditContent}
        onToggleComplete={onToggleComplete}
      />,
    );

    expect(screen.getByRole("textbox", { name: "Edit note Task" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open Project" }));
    await user.click(screen.getByRole("button", { name: "Mark Project complete" }));

    expect(onDrillDown).toHaveBeenCalledWith("project");
    expect(onToggleComplete).toHaveBeenCalledWith("project", true);
  });

  it("collapses a node's inline children", async () => {
    const user = userEvent.setup();
    render(
      <OutlineView
        parentId={null}
        nodes={[
          {
            id: "project",
            parentId: null,
            content: "Project",
            order: "a0",
            isComplete: false,
          },
          {
            id: "task",
            parentId: "project",
            content: "Task",
            order: "a0",
            isComplete: false,
          },
        ]}
        onDrillDown={vi.fn()}
        onEditContent={vi.fn()}
        onToggleComplete={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Collapse Project" }));
    expect(screen.queryByRole("textbox", { name: "Edit note Task" })).toBeNull();
  });

  it("commits an edited note on Enter", async () => {
    const user = userEvent.setup();
    const onEditContent = vi.fn();

    render(
      <OutlineView
        parentId={null}
        nodes={[
          {
            id: "project",
            parentId: null,
            content: "Project",
            order: "a0",
            isComplete: false,
          },
        ]}
        onDrillDown={vi.fn()}
        onEditContent={onEditContent}
        onToggleComplete={vi.fn()}
      />,
    );

    const note = screen.getByRole("textbox", { name: "Edit note Project" });
    await user.clear(note);
    await user.type(note, "Product Diagram");
    await user.keyboard("{Enter}");

    expect(onEditContent).toHaveBeenCalledWith("project", "Product Diagram");
  });

  it("creates a sibling row on Enter and nests it on Tab", async () => {
    const user = userEvent.setup();
    const onCreateNode = vi.fn(() => "new-row");
    const onIndent = vi.fn();

    const { rerender } = render(
      <OutlineView
        parentId={null}
        nodes={[
          { id: "a", parentId: null, content: "Alpha", order: "a0", isComplete: false },
        ]}
        onDrillDown={vi.fn()}
        onEditContent={vi.fn()}
        onToggleComplete={vi.fn()}
        onCreateNode={onCreateNode}
        onIndent={onIndent}
      />,
    );

    await user.click(screen.getByRole("textbox", { name: "Edit note Alpha" }));
    await user.keyboard("{End}{Enter}");
    expect(onCreateNode).toHaveBeenCalledWith(null, 1, "");

    rerender(
      <OutlineView
        parentId={null}
        nodes={[
          { id: "a", parentId: null, content: "Alpha", order: "a0", isComplete: false },
          { id: "new-row", parentId: null, content: "", order: "a1", isComplete: false },
        ]}
        onDrillDown={vi.fn()}
        onEditContent={vi.fn()}
        onToggleComplete={vi.fn()}
        onCreateNode={onCreateNode}
        onIndent={onIndent}
      />,
    );

    const newRow = screen.getByRole("textbox", { name: "Edit note Untitled" });
    expect(document.activeElement).toBe(newRow);
    await user.keyboard("{Tab}");
    expect(onIndent).toHaveBeenCalledWith("new-row");
  });

  it("outdents with Shift+Tab but not past the current view", async () => {
    const user = userEvent.setup();
    const onOutdent = vi.fn();
    render(
      <OutlineView
        parentId={null}
        nodes={[
          { id: "a", parentId: null, content: "Alpha", order: "a0", isComplete: false },
          { id: "b", parentId: "a", content: "Beta", order: "a0", isComplete: false },
        ]}
        onDrillDown={vi.fn()}
        onEditContent={vi.fn()}
        onToggleComplete={vi.fn()}
        onOutdent={onOutdent}
      />,
    );

    await user.click(screen.getByRole("textbox", { name: "Edit note Alpha" }));
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(onOutdent).not.toHaveBeenCalled();

    await user.click(screen.getByRole("textbox", { name: "Edit note Beta" }));
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(onOutdent).toHaveBeenCalledWith("b");
  });

  it("deletes an empty leaf row on Backspace", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(
      <OutlineView
        parentId={null}
        nodes={[
          { id: "a", parentId: null, content: "Alpha", order: "a0", isComplete: false },
          { id: "b", parentId: null, content: "", order: "a1", isComplete: false },
        ]}
        onDrillDown={vi.fn()}
        onEditContent={vi.fn()}
        onToggleComplete={vi.fn()}
        onDelete={onDelete}
      />,
    );

    await user.click(screen.getByRole("textbox", { name: "Edit note Untitled" }));
    await user.keyboard("{Backspace}");
    expect(onDelete).toHaveBeenCalledWith("b");
  });

  it("deletes an empty row that has children and focuses the row above", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(
      <OutlineView
        parentId={null}
        nodes={[
          { id: "a", parentId: null, content: "Alpha", order: "a0", isComplete: false },
          { id: "b", parentId: null, content: "", order: "a1", isComplete: false },
          { id: "c", parentId: "b", content: "Child", order: "a0", isComplete: false },
        ]}
        onDrillDown={vi.fn()}
        onEditContent={vi.fn()}
        onToggleComplete={vi.fn()}
        onDelete={onDelete}
      />,
    );

    await user.click(screen.getByRole("textbox", { name: "Edit note Untitled" }));
    await user.keyboard("{Backspace}");
    expect(onDelete).toHaveBeenCalledWith("b");
    const above = screen.getByRole("textbox", { name: "Edit note Alpha" });
    expect(document.activeElement).toBe(above);
    expect((above as HTMLInputElement).selectionStart).toBe(5);
  });

  it("merges a row into the one above on Backspace at the start", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    const onEditContent = vi.fn();
    render(
      <OutlineView
        parentId={null}
        nodes={[
          { id: "a", parentId: null, content: "Alpha", order: "a0", isComplete: false },
          { id: "b", parentId: null, content: "Beta", order: "a1", isComplete: false },
        ]}
        onDrillDown={vi.fn()}
        onEditContent={onEditContent}
        onToggleComplete={vi.fn()}
        onDelete={onDelete}
      />,
    );

    await user.click(screen.getByRole("textbox", { name: "Edit note Beta" }));
    await user.keyboard("{Home}{Backspace}");
    expect(onEditContent).toHaveBeenCalledWith("a", "AlphaBeta");
    expect(onDelete).toHaveBeenCalledWith("b");
  });

  it("renders only a window of rows for very large outlines", () => {
    const nodes = Array.from({ length: 5000 }, (_, i) => ({
      id: `n${i}`,
      parentId: null,
      content: `Row ${i}`,
      order: `a${String(i).padStart(5, "0")}`,
      isComplete: false,
    }));
    render(
      <OutlineView
        parentId={null}
        nodes={nodes}
        onDrillDown={vi.fn()}
        onEditContent={vi.fn()}
        onToggleComplete={vi.fn()}
      />,
    );

    const rendered = screen.getAllByRole("listitem").length;
    expect(rendered).toBeGreaterThan(10);
    expect(rendered).toBeLessThan(100);
    expect(screen.getByRole("textbox", { name: "Edit note Row 0" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Edit note Row 4999" })).toBeNull();
  });

  it("runs the text edit and new row from Enter as one step", async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    render(
      <OutlineView
        parentId={null}
        nodes={[
          { id: "a", parentId: null, content: "Alphabet", order: "a0", isComplete: false },
        ]}
        onDrillDown={vi.fn()}
        onEditContent={(id, content) => calls.push(`edit ${id} ${content}`)}
        onToggleComplete={vi.fn()}
        onCreateNode={(parentId, index, content) => {
          calls.push(`create ${parentId} ${index} ${content}`);
          return "b";
        }}
        runAsOneStep={(work) => {
          calls.push("begin");
          work();
          calls.push("end");
        }}
      />,
    );

    const input = screen.getByRole("textbox", { name: "Edit note Alphabet" });
    await user.click(input);
    (input as HTMLInputElement).setSelectionRange(5, 5);
    await user.keyboard("{Enter}");

    expect(calls).toEqual([
      "begin",
      "edit a Alpha",
      "create null 1 bet",
      "end",
    ]);
  });

  it("saves typing as its own undo step before Enter adds a row", async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    render(
      <OutlineView
        parentId={null}
        nodes={[{ id: "a", parentId: null, content: "", order: "a0", isComplete: false }]}
        onDrillDown={vi.fn()}
        onEditContent={(id, content) => calls.push(`edit ${id} ${content}`)}
        onToggleComplete={vi.fn()}
        onCreateNode={(parentId, index, content) => {
          calls.push(`create ${parentId} ${index} ${content}`);
          return "b";
        }}
        runAsOneStep={(work) => {
          calls.push("begin");
          work();
          calls.push("end");
        }}
      />,
    );

    await user.click(screen.getByRole("textbox", { name: "Edit note Untitled" }));
    await user.keyboard("Gamma{Enter}");

    // The edit is outside the step, so undo removes the row first, then the word.
    expect(calls).toEqual(["edit a Gamma", "begin", "create null 1 ", "end"]);
  });

  it("filters to matches plus their ancestors, expanded and marked", () => {
    const node = (id: string, parentId: string | null, order: string) => ({
      id,
      parentId,
      content: id,
      order,
      isComplete: false,
    });
    render(
      <OutlineView
        parentId={null}
        nodes={[
          node("Projects", null, "a0"),
          node("Website", "Projects", "a0"),
          node("Launch", "Website", "a0"),
          node("Other", "Website", "a1"),
          node("Errands", null, "a1"),
        ]}
        filter={{ includeIds: new Set(["Launch"]), matchIds: new Set(["Launch"]) }}
        onDrillDown={vi.fn()}
        onEditContent={vi.fn()}
        onToggleComplete={vi.fn()}
      />,
    );

    const items = screen.getAllByRole("listitem");
    expect(items.map((item) => item.querySelector("input")?.value)).toEqual([
      "Projects",
      "Website",
      "Launch",
    ]);
    const row = (name: string) =>
      screen.getByRole("textbox", { name: `Edit note ${name}` }).closest(".outline-row")!;
    expect(row("Launch").getAttribute("data-match")).toBe("true");
    expect(row("Website").getAttribute("data-context")).toBe("true");
    expect(screen.queryByRole("button", { name: /Collapse/ })).toBeNull();
  });

  describe("Tab at the end of a row", () => {
    const rows = [
      { id: "a", parentId: null, content: "Alpha", order: "a0", isComplete: false },
      { id: "b", parentId: null, content: "Beta", order: "a1", isComplete: false },
    ];

    it("moves to the next row instead of nesting", async () => {
      const user = userEvent.setup();
      const onIndent = vi.fn();
      const onEditContent = vi.fn();
      render(
        <OutlineView
          parentId={null}
          nodes={rows}
          onDrillDown={vi.fn()}
          onEditContent={onEditContent}
          onToggleComplete={vi.fn()}
          onIndent={onIndent}
        />,
      );

      await user.click(screen.getByRole("textbox", { name: "Edit note Alpha" }));
      await user.keyboard("{End}!{Tab}");
      expect(onEditContent).toHaveBeenCalledWith("a", "Alpha!");
      const next = screen.getByRole("textbox", { name: "Edit note Beta" }) as HTMLInputElement;
      expect(document.activeElement).toBe(next);
      expect(next.selectionStart).toBe(4);

      // Not at the end: Tab still nests the row.
      await user.keyboard("{Home}{Tab}");
      expect(onIndent).toHaveBeenCalledWith("b");
    });

    it("adds a row after the last one", async () => {
      const user = userEvent.setup();
      const onCreateNode = vi.fn(() => "new-row");
      render(
        <OutlineView
          parentId={null}
          nodes={rows}
          onDrillDown={vi.fn()}
          onEditContent={vi.fn()}
          onToggleComplete={vi.fn()}
          onCreateNode={onCreateNode}
          onIndent={vi.fn()}
        />,
      );

      await user.click(screen.getByRole("textbox", { name: "Edit note Beta" }));
      await user.keyboard("{End}{Tab}");
      expect(onCreateNode).toHaveBeenCalledWith(null, 2, "");
    });
  });

  describe("selecting several rows", () => {
    const node = (
      id: string,
      parentId: string | null,
      order: string,
      isComplete = false,
    ) => ({ id, parentId, content: id, order, isComplete });
    const nodes = [
      node("One", null, "a0"),
      node("Two", null, "a1"),
      node("Child", "Two", "a0"),
      node("Three", null, "a2"),
      node("Four", null, "a3"),
    ];
    const selected = () =>
      Array.from(document.querySelectorAll<HTMLElement>("[data-selected='true']")).map(
        (row) => row.dataset.rowId,
      );
    const setup = () => {
      const handlers = {
        onDelete: vi.fn(),
        onIndent: vi.fn(),
        onOutdent: vi.fn(),
        onToggleComplete: vi.fn(),
        runAsOneStep: vi.fn((work: () => void) => work()),
      };
      render(
        <OutlineView
          parentId={null}
          nodes={nodes}
          onDrillDown={vi.fn()}
          onEditContent={vi.fn()}
          {...handlers}
        />,
      );
      return { user: userEvent.setup(), ...handlers };
    };

    it("selects rows with Shift+Down, children included, and clears on Escape", async () => {
      const { user } = setup();
      await user.click(screen.getByRole("textbox", { name: "Edit note One" }));
      await user.keyboard("{Shift>}{ArrowDown}{/Shift}");
      expect(selected()).toEqual(["One", "Two", "Child"]);
      expect(document.activeElement?.classList.contains("outline-root")).toBe(true);

      await user.keyboard("{Shift>}{ArrowDown}{ArrowDown}{/Shift}");
      expect(selected()).toEqual(["One", "Two", "Child", "Three"]);
      await user.keyboard("{Shift>}{ArrowUp}{/Shift}");
      expect(selected()).toEqual(["One", "Two", "Child"]);

      await user.keyboard("{Escape}");
      expect(selected()).toEqual([]);
      expect(document.activeElement).toBe(
        screen.getByRole("textbox", { name: "Edit note Child" }),
      );
    });

    it("selects a range with Shift+click", async () => {
      const { user } = setup();
      await user.click(screen.getByRole("textbox", { name: "Edit note Three" }));
      await user.keyboard("{Shift>}");
      await user.click(screen.getByRole("textbox", { name: "Edit note One" }));
      await user.keyboard("{/Shift}");
      expect(selected()).toEqual(["One", "Two", "Child", "Three"]);

      // A plain click ends the selection.
      await user.click(screen.getByRole("textbox", { name: "Edit note Four" }));
      expect(selected()).toEqual([]);
    });

    it("deletes the selected rows and their children as one step", async () => {
      const { user, onDelete, runAsOneStep } = setup();
      await user.click(screen.getByRole("textbox", { name: "Edit note Two" }));
      await user.keyboard("{Shift>}{ArrowDown}{ArrowDown}{/Shift}{Backspace}");
      expect(onDelete.mock.calls.map(([id]) => id)).toEqual(["Child", "Two", "Three"]);
      expect(runAsOneStep).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(
        screen.getByRole("textbox", { name: "Edit note One" }),
      );
    });

    it("nests and un-nests the selected rows together", async () => {
      const { user, onIndent, onOutdent } = setup();
      await user.click(screen.getByRole("textbox", { name: "Edit note Three" }));
      await user.keyboard("{Shift>}{ArrowDown}{/Shift}{Tab}");
      expect(onIndent.mock.calls.map(([id]) => id)).toEqual(["Three", "Four"]);
      await user.keyboard("{Shift>}{Tab}{/Shift}");
      // Top-level rows can't move further out.
      expect(onOutdent).not.toHaveBeenCalled();
    });

    it("does not nest a block whose first row has nothing above it", async () => {
      const { user, onIndent } = setup();
      await user.click(screen.getByRole("textbox", { name: "Edit note One" }));
      await user.keyboard("{Shift>}{ArrowDown}{/Shift}{Tab}");
      expect(onIndent).not.toHaveBeenCalled();
    });

    it("completes all selected rows with Ctrl+Enter", async () => {
      const { user, onToggleComplete } = setup();
      await user.click(screen.getByRole("textbox", { name: "Edit note Three" }));
      await user.keyboard("{Shift>}{ArrowDown}{/Shift}{Control>}{Enter}{/Control}");
      expect(onToggleComplete.mock.calls).toEqual([
        ["Three", true],
        ["Four", true],
      ]);
    });

    it("selects every row with Ctrl+A twice", async () => {
      const { user } = setup();
      await user.click(screen.getByRole("textbox", { name: "Edit note Two" }));
      await user.keyboard("{Control>}a{/Control}");
      expect(selected()).toEqual([]);
      await user.keyboard("{Control>}a{/Control}");
      expect(selected()).toEqual(["One", "Two", "Child", "Three", "Four"]);
    });
  });

  describe("leaving rows by keyboard", () => {
    const nodes = [
      { id: "p", parentId: null, content: "Parent", order: "a0", isComplete: false },
      { id: "c1", parentId: "p", content: "", order: "a0", isComplete: false },
      { id: "c2", parentId: "p", content: "", order: "a1", isComplete: false },
    ];

    it("moves an empty last child out of its parent on Enter", async () => {
      const user = userEvent.setup();
      const onOutdent = vi.fn();
      const onCreateNode = vi.fn(() => "new");
      render(
        <OutlineView
          parentId={null}
          nodes={nodes}
          onDrillDown={vi.fn()}
          onEditContent={vi.fn()}
          onToggleComplete={vi.fn()}
          onCreateNode={onCreateNode}
          onOutdent={onOutdent}
        />,
      );
      const [first, last] = screen.getAllByRole("textbox", { name: "Edit note Untitled" });

      // Not the last child: Enter adds a row as usual.
      await user.click(first!);
      await user.keyboard("{Enter}");
      expect(onOutdent).not.toHaveBeenCalled();
      expect(onCreateNode).toHaveBeenCalledWith("p", 1, "");

      await user.click(last!);
      await user.keyboard("{Enter}");
      expect(onOutdent).toHaveBeenCalledWith("c2");
      expect(onCreateNode).toHaveBeenCalledTimes(1);
    });

    it("moves between rows with Right at the end and Left at the start", async () => {
      const user = userEvent.setup();
      render(
        <OutlineView
          parentId={null}
          nodes={[
            { id: "a", parentId: null, content: "Alpha", order: "a0", isComplete: false },
            { id: "b", parentId: null, content: "Beta", order: "a1", isComplete: false },
          ]}
          onDrillDown={vi.fn()}
          onEditContent={vi.fn()}
          onToggleComplete={vi.fn()}
        />,
      );
      const alpha = screen.getByRole("textbox", { name: "Edit note Alpha" }) as HTMLInputElement;
      const beta = screen.getByRole("textbox", { name: "Edit note Beta" }) as HTMLInputElement;

      await user.click(alpha);
      await user.keyboard("{Home}{ArrowRight}");
      expect(document.activeElement).toBe(alpha);
      expect(alpha.selectionStart).toBe(1);

      await user.keyboard("{End}{ArrowRight}");
      expect(document.activeElement).toBe(beta);
      expect(beta.selectionStart).toBe(0);

      await user.keyboard("{ArrowLeft}");
      expect(document.activeElement).toBe(alpha);
      expect(alpha.selectionStart).toBe(5);
    });
  });
});
