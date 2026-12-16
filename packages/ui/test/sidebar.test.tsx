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

  it("starts collapsed, reveals the current item's path, and pages long lists", async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 250 }, (_, i) => ({
      id: `c${i}`,
      parentId: "big",
      content: `Child ${i}`,
    }));
    const { rerender } = render(
      <Sidebar
        spaces={[{ id: "work", name: "Work" }]}
        activeSpaceId="work"
        nodes={[
          { id: "big", parentId: null, content: "Big" },
          { id: "other", parentId: null, content: "Other" },
          { id: "deep", parentId: "other", content: "Deep" },
          ...many,
        ]}
        currentNodeId={null}
        onSelectSpace={vi.fn()}
        onCreateSpace={vi.fn()}
        onNavigateToNode={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Child 0" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Deep" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Expand Big" }));
    expect(screen.getByRole("button", { name: "Child 99" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Child 100" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show 150 more…" }));
    expect(screen.getByRole("button", { name: "Child 249" })).toBeTruthy();

    rerender(
      <Sidebar
        spaces={[{ id: "work", name: "Work" }]}
        activeSpaceId="work"
        nodes={[
          { id: "big", parentId: null, content: "Big" },
          { id: "other", parentId: null, content: "Other" },
          { id: "deep", parentId: "other", content: "Deep" },
          ...many,
        ]}
        currentNodeId="deep"
        onSelectSpace={vi.fn()}
        onCreateSpace={vi.fn()}
        onNavigateToNode={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Deep" }).getAttribute("aria-current"),
    ).toBe("location");
  });

  it("lists tags with counts and reports the chosen tag", async () => {
    const user = userEvent.setup();
    const onSelectTag = vi.fn();
    render(
      <Sidebar
        spaces={[{ id: "work", name: "Work" }]}
        activeSpaceId="work"
        nodes={[]}
        currentNodeId={null}
        onSelectSpace={vi.fn()}
        onCreateSpace={vi.fn()}
        onNavigateToNode={vi.fn()}
        tags={[
          { label: "urgent", count: 2 },
          { label: "finance", count: 1 },
        ]}
        activeTag="finance"
        onSelectTag={onSelectTag}
      />,
    );

    const tags = screen.getByRole("navigation", { name: "Tags" });
    expect(tags.textContent).toContain("#urgent");
    expect(
      screen.getByRole("button", { name: "#finance, 1 item" }).getAttribute("aria-pressed"),
    ).toBe("true");
    await user.click(screen.getByRole("button", { name: "#urgent, 2 items" }));
    expect(onSelectTag).toHaveBeenCalledWith("urgent");
  });
});
