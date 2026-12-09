import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import type { OutlineDocument, OutlineNode } from "@outliner/core";
import { OutlineView, type OutlineFocusRequest } from "@outliner/ui/outline";
import { Sidebar } from "@outliner/ui/sidebar";
import type { SaveState, Workspace } from "./workspace.js";
import "./app.css";

const MOD_KEY =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
    ? "⌘"
    : "Ctrl";

export interface AppProps {
  readonly workspace: Workspace;
}

export function App({ workspace }: AppProps) {
  const { catalog } = workspace;
  const saveState = useSyncExternalStore(
    workspace.subscribeSaveState,
    workspace.getSaveState,
  );
  const [revision, setRevision] = useState(0);
  const [newItem, setNewItem] = useState("");
  const titleRef = useRef<HTMLInputElement>(null);
  const [focusRequest, setFocusRequest] = useState<OutlineFocusRequest | null>(
    null,
  );
  const activeSpace = catalog.getActiveSpace();
  const outline = catalog.getActiveOutline();
  // Rebuilt only when the outline changes, so typing elsewhere or dragging
  // doesn't re-walk a large tree.
  const nodes = useMemo(
    () => flattenOutline(outline),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [outline, revision],
  );
  const currentNodeId = catalog.getSelectedNodeId();
  const currentNode =
    currentNodeId === null ? undefined : outline?.getNode(currentNodeId);
  const breadcrumbs = catalog.getBreadcrumbs();
  const title = currentNode ? currentNode.content : (activeSpace?.name ?? "");

  useEffect(() => {
    workspace.rememberLocation();
  }, [workspace, revision]);

  // If undo removed the item being viewed, fall back to the Space's top level.
  useEffect(() => {
    if (currentNodeId !== null && !currentNode) {
      catalog.goHome();
      refresh();
    }
  });

  // Ctrl/⌘+Z undoes and Ctrl/⌘+Shift+Z or Ctrl+Y redoes outline changes.
  // While a row or the title has unsaved typing, the browser's own text undo
  // runs instead, so undo feels like any text field until the edit is saved.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) {
        return;
      }
      const key = event.key.toLowerCase();
      const wantsUndo = key === "z" && !event.shiftKey;
      const wantsRedo = (key === "z" && event.shiftKey) || key === "y";
      if (!wantsUndo && !wantsRedo) {
        return;
      }
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
        const nodeId = target.dataset.nodeId;
        if (nodeId !== undefined) {
          if (target.value !== outline?.getNode(nodeId)?.content) {
            return;
          }
        } else if (target === titleRef.current) {
          if (target.value !== title) {
            return;
          }
        } else {
          return;
        }
      }
      event.preventDefault();
      if (wantsUndo) {
        undo();
      } else {
        redo();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  });

  function undo() {
    replayHistory(() => outline?.undo() ?? false);
  }

  function redo() {
    replayHistory(() => outline?.redo() ?? false);
  }

  function replayHistory(run: () => readonly string[] | false) {
    let changed: readonly string[] | false;
    try {
      changed = run();
    } catch (error) {
      console.warn("Undo/redo could not be applied:", error);
      return;
    }
    if (!changed) {
      return;
    }
    refresh();
    // Put the cursor on the row that changed so the user sees what happened.
    const target = [...changed]
      .reverse()
      .map((id) => outline?.getNode(id))
      .find((node) => node !== undefined);
    if (target) {
      setFocusRequest({ nodeId: target.id, caret: target.content.length });
    } else {
      (document.activeElement as HTMLElement | null)?.blur();
    }
  }

  function runAsOneStep(work: () => void) {
    if (outline) {
      outline.transaction(work);
    } else {
      work();
    }
  }

  function refresh() {
    setRevision((current) => current + 1);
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
          <div className="history-controls">
            <button
              type="button"
              aria-label="Undo"
              title={`Undo (${MOD_KEY}+Z)`}
              disabled={!outline?.canUndo()}
              onClick={undo}
            >
              ↶
            </button>
            <button
              type="button"
              aria-label="Redo"
              title={`Redo (${MOD_KEY}+Shift+Z)`}
              disabled={!outline?.canRedo()}
              onClick={redo}
            >
              ↷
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
            runAsOneStep={runAsOneStep}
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
            <kbd>{MOD_KEY}</kbd>+<kbd>Z</kbd> undo ·{" "}
            <kbd>{MOD_KEY}</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> redo ·{" "}
            <kbd>Enter</kbd> new row · <kbd>Tab</kbd> nest under row above ·{" "}
            <kbd>Shift</kbd>+<kbd>Tab</kbd> move out · <kbd>{MOD_KEY}</kbd>+
            <kbd>↑</kbd>/<kbd>↓</kbd> collapse/expand · <kbd>Backspace</kbd> at the
            start of a row deletes or merges it into the row above · drag a{" "}
            <kbd>•</kbd> to move a row (drop on a row's middle to nest inside it)
          </p>
          <SaveIndicator state={saveState} />
        </section>
      </main>
    </div>
  );
}

function SaveIndicator({ state }: { readonly state: SaveState }) {
  if (state.mode === "memory") {
    return (
      <p className="storage-note storage-note-warning" role="alert">
        {state.reason ?? "Changes in this tab won't be saved."}
      </p>
    );
  }
  const text =
    state.status === "saving"
      ? "Saving…"
      : state.status === "error"
        ? "Couldn't save the latest changes. Retrying…"
        : "Saved on this device";
  return (
    <p
      className="storage-note"
      data-status={state.status}
      role="status"
      aria-live="polite"
    >
      {text}
    </p>
  );
}

/** Every node, depth-first in outline order. Iterative for deep outlines. */
function flattenOutline(outline: OutlineDocument | undefined): OutlineNode[] {
  if (!outline) {
    return [];
  }
  const result: OutlineNode[] = [];
  const stack = [...outline.getChildren(null)].reverse();
  while (stack.length > 0) {
    const node = stack.pop()!;
    result.push(node);
    if (outline.hasChildren(node.id)) {
      const children = outline.getChildren(node.id);
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push(children[i]!);
      }
    }
  }
  return result;
}
