// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Sidebar } from "../src/sidebar.js";

afterEach(cleanup);

describe("Sidebar", () => {
  it("marks the active Space and requests navigation when another is selected", async () => {
    const user = userEvent.setup();
    const onSelectSpace = vi.fn();

    render(
      <Sidebar
        spaces={[
          { id: "work", name: "Work" },
          { id: "personal", name: "Personal" },
        ]}
        activeSpaceId="work"
        nodes={[]}
        currentNodeId={null}
        onSelectSpace={onSelectSpace}
        onCreateSpace={vi.fn()}
        onNavigateToNode={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Work" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Personal" }));
    expect(onSelectSpace).toHaveBeenCalledWith("personal");
  });

  it("submits a trimmed name and clears the input", async () => {
    const user = userEvent.setup();
    const onCreateSpace = vi.fn();

    render(
      <Sidebar
        spaces={[]}
        activeSpaceId={null}
        nodes={[]}
        currentNodeId={null}
        onSelectSpace={vi.fn()}
        onCreateSpace={onCreateSpace}
        onNavigateToNode={vi.fn()}
      />,
    );

    const input = screen.getByRole("textbox", { name: "New space" });
    await user.type(input, "  Projects  ");
    await user.click(screen.getByRole("button", { name: "Add space" }));

    expect(onCreateSpace).toHaveBeenCalledWith("Projects");
    expect((input as HTMLInputElement).value).toBe("");
  });

  it("does not allow submitting an empty Space name", () => {
    render(
      <Sidebar
        spaces={[]}
        activeSpaceId={null}
        nodes={[]}
        currentNodeId={null}
        onSelectSpace={vi.fn()}
        onCreateSpace={vi.fn()}
        onNavigateToNode={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Add space" }).hasAttribute("disabled")).toBe(
      true,
    );
    expect(screen.getByText("No spaces yet")).toBeTruthy();
  });

  it("renders a navigable outline tree for the active Space", async () => {
    const user = userEvent.setup();
    const onNavigateToNode = vi.fn();

    render(
      <Sidebar
        spaces={[{ id: "work", name: "Work" }]}
        activeSpaceId="work"
        nodes={[
          { id: "project", parentId: null, content: "Project" },
          { id: "task", parentId: "project", content: "Task" },
        ]}
        currentNodeId="task"
        onSelectSpace={vi.fn()}
        onCreateSpace={vi.fn()}
        onNavigateToNode={onNavigateToNode}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Task" }).getAttribute("aria-current"),
    ).toBe("location");
    await user.click(screen.getByRole("button", { name: "Project" }));
    expect(onNavigateToNode).toHaveBeenCalledWith("project");
  });
});
