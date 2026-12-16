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

  it("shows a file row's accessory and never merges file rows", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    const onEditContent = vi.fn();
    render(
      <OutlineView
        parentId={null}
        nodes={[
          { id: "note", parentId: null, content: "Note", order: "a0", isComplete: false },
          {
            id: "file",
            parentId: null,
            content: "report.pdf",
            order: "a1",
            isComplete: false,
            attachmentId: "att",
          },
          { id: "after", parentId: null, content: "After", order: "a2", isComplete: false },
        ]}
        renderRowAccessory={(node) =>
          node.attachmentId ? <button type="button">Preview {node.content}</button> : null
        }
        onDrillDown={vi.fn()}
        onEditContent={onEditContent}
        onToggleComplete={vi.fn()}
        onDelete={onDelete}
      />,
    );

    expect(screen.getByRole("button", { name: "Preview report.pdf" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Preview/ })).toHaveLength(1);

    // Backspace at the start of the file row, and of the row below it.
    for (const name of ["report.pdf", "After"]) {
      const input = screen.getByRole("textbox", { name: `Edit note ${name}` });
      await user.click(input);
      (input as HTMLInputElement).setSelectionRange(0, 0);
      await user.keyboard("{Backspace}");
    }
    expect(onDelete).not.toHaveBeenCalled();
    expect(onEditContent).not.toHaveBeenCalledWith("note", expect.anything());
    expect(onEditContent).not.toHaveBeenCalledWith("file", "report.pdfAfter");
  });
});
