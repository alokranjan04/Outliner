import { useRef, useState, type FormEvent } from "react";
import {
  SpaceCatalog,
  type OutlineDocument,
  type OutlineNode,
} from "@outliner/core";
import { OutlineView, type OutlineFocusRequest } from "@outliner/ui/outline";
import { Sidebar } from "@outliner/ui/sidebar";
import "./app.css";

function createCatalog(): SpaceCatalog {
  const catalog = new SpaceCatalog();
  catalog.createSpace(crypto.randomUUID(), "Personal");
  return catalog;
}

export function App() {
  const [catalog] = useState(createCatalog);
  const [, setRevision] = useState(0);
  const [newItem, setNewItem] = useState("");
  const titleRef = useRef<HTMLInputElement>(null);
  const [focusRequest, setFocusRequest] = useState<OutlineFocusRequest | null>(
    null,
  );
  const activeSpace = catalog.getActiveSpace();
  const outline = catalog.getActiveOutline();
  const nodes = flattenOutline(outline);
  const currentNodeId = catalog.getSelectedNodeId();
  const currentNode =
    currentNodeId === null ? undefined : outline?.getNode(currentNodeId);
  const breadcrumbs = catalog.getBreadcrumbs();
  const title = currentNode ? currentNode.content : (activeSpace?.name ?? "");

  function refresh() {
    setRevision((revision) => revision + 1);
  }

  function addSpace(name: string) {
    catalog.createSpace(crypto.randomUUID(), name);
    refresh();
  }

  function selectSpace(spaceId: string) {
    catalog.selectSpace(spaceId);
    refresh();
  }

  function addOutlineItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = newItem.trim();
    if (!outline || content === "") {
      return;
    }
    const id = crypto.randomUUID();
    outline.createNode(id, content, catalog.getSelectedNodeId());
    setNewItem("");
    setFocusRequest({ nodeId: id, caret: content.length });
    refresh();
  }

  function createNodeAt(
    parentId: string | null,
    index: number,
    content: string,
  ): string | undefined {
    if (!outline) {
      return undefined;
    }
    const id = crypto.randomUUID();
    outline.createNode(id, content, parentId, index);
    refresh();
    return id;
  }

  function indentNode(nodeId: string) {
    outline?.indentNode(nodeId);
    refresh();
  }

  function outdentNode(nodeId: string) {
    outline?.outdentNode(nodeId);
    refresh();
  }

  function moveNode(nodeId: string, parentId: string | null, index: number) {
    try {
      outline?.moveNode(nodeId, parentId, index);
    } catch (error) {
      console.warn("Move rejected:", error);
    }
    refresh();
  }

  function deleteNode(nodeId: string) {
    outline?.removeNode(nodeId);
    refresh();
  }

  function focusTitleEnd() {
    const titleInput = titleRef.current;
    if (titleInput) {
      titleInput.focus();
      const end = titleInput.value.length;
      titleInput.setSelectionRange(end, end);
    }
  }

  function commitTitle(value: string) {
    if (currentNode) {
      if (value !== currentNode.content) {
        editContent(currentNode.id, value);
      }
    } else if (activeSpace && value.trim() !== "" && value !== activeSpace.name) {
      catalog.renameSpace(activeSpace.id, value);
      refresh();
    }
  }

  function addFirstChild() {
    const id = createNodeAt(currentNodeId, 0, "");
    if (id !== undefined) {
      setFocusRequest({ nodeId: id, caret: 0 });
    }
  }

  function toggleCompletion(nodeId: string, isComplete: boolean) {
    outline?.setCompleted(nodeId, isComplete);
    refresh();
  }

  function editContent(nodeId: string, content: string) {
    // A row being removed can still fire a late blur; ignore it.
    if (!outline?.getNode(nodeId)) {
      return;
    }
    outline.editContent(nodeId, content);
    refresh();
  }

  function selectNode(nodeId: string) {
    catalog.selectNode(nodeId);
    refresh();
  }

  function navigateBack() {
    catalog.goBack();
    refresh();
  }

  function navigateForward() {
    catalog.goForward();
    refresh();
  }

  function navigateHome() {
    catalog.goHome();
    refresh();
  }

  return (
    <div className="app-shell">
      <Sidebar
        spaces={catalog.getSpaces()}
        activeSpaceId={activeSpace?.id ?? null}
        nodes={nodes}
        currentNodeId={currentNodeId}
        onSelectSpace={selectSpace}
        onCreateSpace={addSpace}
        onNavigateToNode={selectNode}
      />
      <main className="workspace">
        <header className="topbar">
          <div className="navigation-controls">
            <button
              type="button"
              aria-label="Back"
              disabled={!catalog.canGoBack()}
              onClick={navigateBack}
            >
              ‹
            </button>
            <button
              type="button"
              aria-label="Forward"
              disabled={!catalog.canGoForward()}
              onClick={navigateForward}
            >
              ›
            </button>
            <button type="button" aria-label="Home" onClick={navigateHome}>
              ⌂
            </button>
          </div>
          <nav aria-label="Breadcrumbs" className="breadcrumbs">
            <button type="button" onClick={navigateHome}>
              {activeSpace?.name ?? "Home"}
            </button>
            {breadcrumbs.map((node) => (
              <span key={node.id}>
                <span aria-hidden="true" className="breadcrumb-separator">
                  ›
                </span>
                <button type="button" onClick={() => selectNode(node.id)}>
                  {node.content || "Untitled"}
                </button>
              </span>
            ))}
          </nav>
        </header>

        <section className="outline-page" aria-labelledby="space-heading">
          <h1 id="space-heading">
            <input
              key={`${currentNodeId ?? "root"}:${title}`}
              ref={titleRef}
              className="page-title"
              aria-label="Page title"
              placeholder="Untitled"
              defaultValue={title}
              onBlur={(event) => {
                if (event.currentTarget.value.trim() === "" && !currentNode) {
                  event.currentTarget.value = title;
                  return;
                }
                commitTitle(event.currentTarget.value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitTitle(event.currentTarget.value);
                  addFirstChild();
                } else if (event.key === "Escape") {
                  event.currentTarget.value = title;
                  event.currentTarget.blur();
                }
              }}
            />
          </h1>
          <OutlineView
            nodes={nodes}
            parentId={currentNodeId}
            onDrillDown={selectNode}
            onEditContent={editContent}
            onToggleComplete={toggleCompletion}
            onCreateNode={createNodeAt}
            onIndent={indentNode}
            onOutdent={outdentNode}
            onDelete={deleteNode}
            onExitTop={focusTitleEnd}
            onMoveNode={moveNode}
            focusRequest={focusRequest}
          />
          <form className="new-item-form" onSubmit={addOutlineItem}>
            <input
              id="new-outline-item"
              aria-label="Add a note"
              placeholder="Add a note"
              value={newItem}
              onChange={(event) => setNewItem(event.currentTarget.value)}
            />
            <button
              type="submit"
              aria-label="Add item"
              disabled={newItem.trim() === ""}
            >
              +
            </button>
          </form>
          <p className="keyboard-hint">
            <kbd>Enter</kbd> new row · <kbd>Tab</kbd> nest under row above ·{" "}
            <kbd>Shift</kbd>+<kbd>Tab</kbd> move out · <kbd>Ctrl</kbd>+
            <kbd>↑</kbd>/<kbd>↓</kbd> collapse/expand · <kbd>Backspace</kbd> at the
            start of a row deletes or merges it into the row above · drag a{" "}
            <kbd>•</kbd> to move a row (drop on a row's middle to nest inside it)
          </p>
          <p className="storage-note">
            Development data is in memory and will clear when you refresh.
          </p>
        </section>
      </main>
    </div>
  );
}

function flattenOutline(outline: OutlineDocument | undefined): OutlineNode[] {
  if (!outline) {
    return [];
  }
  const document = outline;
  const result: OutlineNode[] = [];
  function visit(parentId: string | null) {
    for (const node of document.getChildren(parentId)) {
      result.push(node);
      visit(node.id);
    }
  }
  visit(null);
  return result;
}
