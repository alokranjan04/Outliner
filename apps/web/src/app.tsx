import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import type { OutlineDocument, OutlineNode } from "@outliner/core";
import {
  MAX_FILE_BYTES,
  countFiles,
  formatBytes,
  planImport,
  type ImportEntry,
  type ImportItem,
} from "@outliner/files";
import type { TagCount } from "@outliner/search";
import {
  OutlineView,
  type OutlineFilter,
  type OutlineFocusRequest,
} from "@outliner/ui/outline";
import { Sidebar } from "@outliner/ui/sidebar";
import { FileChip } from "./files/file-chip.js";
import { FilePreview } from "./files/file-preview.js";
import {
  entriesFromDrop,
  entriesFromInput,
  isFileDrag,
} from "./files/pick-files.js";
import {
  FileTooLargeError,
  type SaveState,
  type Workspace,
} from "./workspace.js";
import "./app.css";

const MOD_KEY =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
    ? "⌘"
    : "Ctrl";

const SEARCH_DELAY_MS = 150;
const TAG_REFRESH_DELAY_MS = 400;

interface SearchState {
  /** The query these results answer. */
  readonly query: string;
  readonly matchIds: ReadonlySet<string>;
  readonly truncated: boolean;
}

type ImportStatus =
  | { readonly phase: "working"; readonly done: number; readonly total: number }
  | { readonly phase: "done"; readonly message: string; readonly problems: readonly string[] };

interface PreviewTarget {
  readonly nodeId: string;
  readonly attachmentId: string;
}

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
  const searchRef = useRef<HTMLInputElement>(null);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState<SearchState | null>(null);
  // Rows created or edited during a search stay visible until it changes.
  const [keptIds, setKeptIds] = useState<ReadonlySet<string>>(new Set());
  const [tags, setTags] = useState<readonly TagCount[]>([]);
  const searchRequest = useRef(0);
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  const [importStatus, setImportStatus] = useState<ImportStatus | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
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

  // React has no prop for choosing folders; set it on the element.
  useEffect(() => {
    const input = folderInputRef.current;
    if (input) {
      input.webkitdirectory = true;
    }
  }, []);

  // ---- Search (specs/004-search-and-tags.md) -------------------------------
  const activeSpaceId = activeSpace?.id ?? null;
  const trimmedSearch = searchText.trim();

  useEffect(() => {
    const request = ++searchRequest.current;
    if (trimmedSearch === "") {
      setSearch(null);
      setKeptIds(new Set());
      return;
    }
    const timer = setTimeout(() => {
      workspace.search(trimmedSearch).then(
        (result) => {
          if (request === searchRequest.current) {
            setSearch({
              query: trimmedSearch,
              matchIds: new Set(result.nodeIds),
              truncated: result.truncated,
            });
            setKeptIds(new Set());
          }
        },
        (error: unknown) => console.error("Search failed:", error),
      );
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [workspace, trimmedSearch, activeSpaceId]);

  // Tag counts follow edits, a moment after they're saved.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      workspace.listTags().then(
        (next) => {
          if (!cancelled) {
            setTags(next);
          }
        },
        (error: unknown) => console.error("Listing tags failed:", error),
      );
    }, TAG_REFRESH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [workspace, revision, activeSpaceId]);

  const filter = useMemo<OutlineFilter | null>(() => {
    if (!search) {
      return null;
    }
    return {
      matchIds: search.matchIds,
      includeIds: keptIds.size === 0
        ? search.matchIds
        : new Set([...search.matchIds, ...keptIds]),
    };
  }, [search, keptIds]);

  // Matches inside the item being viewed, in outline order.
  const matchesInView = useMemo(() => {
    if (!search) {
      return [];
    }
    const inView = (id: string) => {
      if (currentNodeId === null) {
        return true;
      }
      let node = outline?.getNode(id);
      while (node?.parentId) {
        if (node.parentId === currentNodeId) {
          return true;
        }
        node = outline?.getNode(node.parentId);
      }
      return false;
    };
    return nodes.filter((node) => search.matchIds.has(node.id) && inView(node.id));
  }, [search, nodes, currentNodeId, outline]);

  const activeTag = /^#(\S+)$/.exec(trimmedSearch)?.[1]?.toLowerCase() ?? null;

  function keepVisible(nodeId: string | undefined) {
    if (search && nodeId !== undefined && !keptIds.has(nodeId)) {
      setKeptIds((current) => new Set([...current, nodeId]));
    }
  }

  function clearSearch() {
    setSearchText("");
  }

  function selectTag(label: string) {
    setSearchText((current) =>
      current.trim().toLowerCase() === `#${label}` ? "" : `#${label}`,
    );
  }

  function focusFirstMatch() {
    const first = matchesInView[0];
    if (first) {
      setFocusRequest({ nodeId: first.id, caret: first.content.length });
    }
  }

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
      if (key === "k" && !event.shiftKey) {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (key === "o" && !event.shiftKey) {
        // Open the file of the row being edited.
        const target = event.target;
        const nodeId =
          target instanceof HTMLInputElement ? target.dataset.nodeId : undefined;
        const node = nodeId === undefined ? undefined : outline?.getNode(nodeId);
        if (node?.attachmentId) {
          event.preventDefault();
          openPreview(node.id, node.attachmentId);
        }
        return;
      }
      const wantsUndo = key === "z" && !event.shiftKey;
      const wantsRedo = (key === "z" && event.shiftKey) || key === "y";
      if (!wantsUndo && !wantsRedo) {
        return;
      }
      const target = event.target;
      if (target === searchRef.current) {
        return;
      }
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
        // A row, or the title while viewing an item, edits an outline node.
        const nodeId =
          target.dataset.nodeId ??
          (target === titleRef.current ? currentNode?.id : undefined);
        if (nodeId !== undefined) {
          const saved = outline?.getNode(nodeId)?.content;
          if (saved !== undefined && target.value !== saved) {
            if (wantsRedo) {
              // Fresh typing has nothing to redo; leave it to the browser.
              return;
            }
            // Record the unsaved typing as a step, then undo it, so the
            // typing is one undo step and Ctrl/⌘+Shift+Z can bring it back.
            event.preventDefault();
            editContent(nodeId, target.value);
            undo();
            // Same text as before, so React keeps this input: reset it.
            target.value = saved;
            return;
          }
        } else if (target === titleRef.current) {
          // Renaming the Space isn't in the outline's history.
          if (target.value !== title) {
            return;
          }
        } else if (target.value !== "") {
          // Other text boxes with text keep the browser's own undo.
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

  function openPreview(nodeId: string, attachmentId: string) {
    setPreview({ nodeId, attachmentId });
  }

  function closePreview() {
    const nodeId = preview?.nodeId;
    setPreview(null);
    const node = nodeId === undefined ? undefined : outline?.getNode(nodeId);
    if (node) {
      setFocusRequest({ nodeId: node.id, caret: node.content.length });
    }
  }

  // ---- Files and folders (specs/005-files-and-folders.md) ------------------
  async function importEntries(entries: readonly ImportEntry<File>[]) {
    const space = activeSpace;
    const target = outline;
    if (!space || !target || entries.length === 0 || importStatus?.phase === "working") {
      return;
    }
    const parentId = currentNodeId;
    const plan = planImport(entries);
    const total = countFiles(plan);
    if (total === 0) {
      return;
    }
    setImportStatus({ phase: "working", done: 0, total });

    // Store every file first, so rows never point at missing files.
    const stored = new Map<File, string>();
    const problems: string[] = [];
    let done = 0;
    const storeAll = async (items: readonly ImportItem<File>[]) => {
      for (const item of items) {
        if (item.kind === "folder") {
          await storeAll(item.children);
          continue;
        }
        try {
          const attachment = await workspace.addFile(space.id, item.file);
          stored.set(item.file, attachment.id);
        } catch (error) {
          problems.push(
            error instanceof FileTooLargeError
              ? `${item.name} was skipped: it's over ${formatBytes(MAX_FILE_BYTES)}.`
              : `${item.name} couldn't be added: ${
                  error instanceof Error ? error.message : String(error)
                }`,
          );
        }
        setImportStatus({ phase: "working", done: ++done, total });
      }
    };
    await storeAll(plan);

    // Then add the rows as one undoable step, at the end of the current view.
    const created: string[] = [];
    let folders = 0;
    const addRows = (items: readonly ImportItem<File>[], parent: string | null) => {
      for (const item of items) {
        const id = crypto.randomUUID();
        if (item.kind === "folder") {
          target.createNode(id, item.name, parent);
          created.push(id);
          folders++;
          addRows(item.children, id);
        } else {
          const attachmentId = stored.get(item.file);
          if (attachmentId !== undefined) {
            target.createNode(id, item.name, parent, undefined, attachmentId);
            created.push(id);
          }
        }
      }
    };
    const stillThere = parentId === null || target.getNode(parentId) !== undefined;
    target.transaction(() => addRows(plan, stillThere ? parentId : null));
    const added = stored.size;
    setImportStatus({
      phase: "done",
      message:
        `Added ${added} ${added === 1 ? "file" : "files"}` +
        (folders > 0 ? ` in ${folders} ${folders === 1 ? "folder" : "folders"}` : "") +
        (problems.length > 0 ? ` · ${problems.length} not added` : ""),
      problems,
    });
    if (search) {
      setKeptIds((current) => new Set([...current, ...created]));
    }
    refresh();
    const first = created[0] === undefined ? undefined : target.getNode(created[0]);
    if (first && catalog.getActiveOutline() === target) {
      setFocusRequest({ nodeId: first.id, caret: first.content.length });
    }
  }

  function renderRowAccessory(node: { readonly id: string; readonly content: string; readonly attachmentId?: string }) {
    const attachmentId = node.attachmentId;
    if (attachmentId === undefined) {
      return null;
    }
    return (
      <FileChip
        label={node.content}
        attachment={workspace.getAttachment(attachmentId)}
        onOpen={() => openPreview(node.id, attachmentId)}
      />
    );
  }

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
    clearSearch();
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
    keepVisible(id);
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
    keepVisible(id);
    refresh();
    return id;
  }

  function indentNode(nodeId: string) {
    outline?.indentNode(nodeId);
    keepVisible(nodeId);
    refresh();
  }

  function outdentNode(nodeId: string) {
    outline?.outdentNode(nodeId);
    keepVisible(nodeId);
    refresh();
  }

  function moveNode(nodeId: string, parentId: string | null, index: number) {
    try {
      outline?.moveNode(nodeId, parentId, index);
      keepVisible(nodeId);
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
    keepVisible(nodeId);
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
        tags={tags}
        activeTag={activeTag}
        onSelectTag={selectTag}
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
          <div className="search" role="search">
            <span className="search-icon" aria-hidden="true">
              ⌕
            </span>
            <input
              ref={searchRef}
              type="search"
              aria-label="Search this Space"
              placeholder={`Search  ${MOD_KEY}+K`}
              value={searchText}
              onChange={(event) => setSearchText(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  clearSearch();
                  event.currentTarget.blur();
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  focusFirstMatch();
                }
              }}
            />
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

        <section
          className="outline-page"
          aria-labelledby="space-heading"
          data-file-drop={dropActive ? "true" : undefined}
          onDragEnter={(event) => {
            if (isFileDrag(event.dataTransfer)) {
              event.preventDefault();
              setDropActive(true);
            }
          }}
          onDragOver={(event) => {
            if (isFileDrag(event.dataTransfer)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
              setDropActive(true);
            }
          }}
          onDragLeave={(event) => {
            const next = event.relatedTarget;
            if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
              setDropActive(false);
            }
          }}
          onDrop={(event) => {
            if (!isFileDrag(event.dataTransfer)) {
              return;
            }
            event.preventDefault();
            setDropActive(false);
            void entriesFromDrop(event.dataTransfer).then(importEntries, (error: unknown) =>
              console.error("Reading dropped files failed:", error),
            );
          }}
        >
          {dropActive && (
            <div className="file-drop-hint" aria-hidden="true">
              Drop files or folders to add them to{" "}
              {currentNode ? `“${currentNode.content || "Untitled"}”` : "this page"}
            </div>
          )}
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
          {search && (
            <p className="search-summary" aria-live="polite">
              {matchesInView.length === 0 ? (
                <>No matches for “{search.query}”</>
              ) : (
                <>
                  {matchesInView.length.toLocaleString()}{" "}
                  {matchesInView.length === 1 ? "match" : "matches"} for “
                  {search.query}”
                  {search.truncated && " (showing the first 10,000)"}
                </>
              )}
              <button type="button" onClick={clearSearch}>
                Clear search
              </button>
            </p>
          )}
          <OutlineView
            nodes={nodes}
            filter={filter}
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
            renderRowAccessory={renderRowAccessory}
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
          <div className="file-actions">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={importStatus?.phase === "working"}
            >
              📎 Add files
            </button>
            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              disabled={importStatus?.phase === "working"}
            >
              🗂 Import folder
            </button>
            <span className="file-actions-hint">or drop files and folders here</span>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              aria-label="Choose files to add"
              onChange={(event) => {
                const entries = entriesFromInput(event.currentTarget.files);
                event.currentTarget.value = "";
                void importEntries(entries);
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              hidden
              aria-label="Choose a folder to import"
              onChange={(event) => {
                const entries = entriesFromInput(event.currentTarget.files);
                event.currentTarget.value = "";
                void importEntries(entries);
              }}
            />
          </div>
          {importStatus && (
            <div
              className="import-status"
              role="status"
              aria-live="polite"
              data-phase={importStatus.phase}
            >
              {importStatus.phase === "working" ? (
                <>
                  Adding files… {importStatus.done} of {importStatus.total}
                  <progress value={importStatus.done} max={importStatus.total} />
                </>
              ) : (
                <>
                  <span>{importStatus.message}</span>
                  {importStatus.problems.length > 0 && (
                    <ul>
                      {importStatus.problems.map((problem) => (
                        <li key={problem}>{problem}</li>
                      ))}
                    </ul>
                  )}
                  <button type="button" onClick={() => setImportStatus(null)}>
                    Dismiss
                  </button>
                </>
              )}
            </div>
          )}
          <p className="keyboard-hint">
            <kbd>{MOD_KEY}</kbd>+<kbd>K</kbd> search (type <kbd>#tag</kbd> to
            filter by tag) · <kbd>{MOD_KEY}</kbd>+<kbd>Z</kbd> undo ·{" "}
            <kbd>{MOD_KEY}</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> redo ·{" "}
            <kbd>Enter</kbd> new row · <kbd>Tab</kbd> nest under row above ·{" "}
            <kbd>Shift</kbd>+<kbd>Tab</kbd> move out · <kbd>{MOD_KEY}</kbd>+
            <kbd>↑</kbd>/<kbd>↓</kbd> collapse/expand · <kbd>Backspace</kbd> at the
            start of a row deletes or merges it into the row above · drag a{" "}
            <kbd>•</kbd> to move a row (drop on a row's middle to nest inside it) ·{" "}
            <kbd>{MOD_KEY}</kbd>+<kbd>O</kbd> preview a file row
          </p>
          <SaveIndicator state={saveState} />
        </section>
      </main>
      {preview && (
        <FilePreview
          workspace={workspace}
          attachmentId={preview.attachmentId}
          label={outline?.getNode(preview.nodeId)?.content ?? ""}
          onClose={closePreview}
        />
      )}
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
