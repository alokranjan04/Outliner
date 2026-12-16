/** A file picked or dropped, with its path inside the chosen folder. */
export interface ImportEntry<T> {
  /** "Reports/2026/q3.pdf" for files in folders, just "q3.pdf" otherwise. */
  readonly path: string;
  readonly file: T;
}

export type ImportItem<T> =
  | {
      readonly kind: "folder";
      readonly name: string;
      readonly children: readonly ImportItem<T>[];
    }
  | { readonly kind: "file"; readonly name: string; readonly file: T };

/** Operating-system clutter that is never imported. */
const IGNORED = new Set([".ds_store", "thumbs.db", "desktop.ini", "__macosx"]);

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

interface FolderDraft<T> {
  readonly folders: Map<string, FolderDraft<T>>;
  readonly files: Array<{ name: string; file: T }>;
}

/**
 * Turns flat paths into the outline to create: one row per folder, one row
 * per file (FILE-005-01). Folders come before files, each in natural order
 * ("2" before "10"), as file managers show them.
 */
export function planImport<T>(entries: readonly ImportEntry<T>[]): ImportItem<T>[] {
  const root: FolderDraft<T> = { folders: new Map(), files: [] };
  for (const entry of entries) {
    const parts = entry.path.split(/[\\/]+/).filter((part) => part !== "");
    if (parts.length === 0 || parts.some((part) => IGNORED.has(part.toLowerCase()))) {
      continue;
    }
    let folder = root;
    for (const part of parts.slice(0, -1)) {
      let next = folder.folders.get(part);
      if (!next) {
        next = { folders: new Map(), files: [] };
        folder.folders.set(part, next);
      }
      folder = next;
    }
    folder.files.push({ name: parts[parts.length - 1]!, file: entry.file });
  }
  return toItems(root);
}

function toItems<T>(folder: FolderDraft<T>): ImportItem<T>[] {
  const folders = [...folder.folders.entries()]
    .sort(([a], [b]) => collator.compare(a, b))
    .map(([name, child]): ImportItem<T> => ({
      kind: "folder",
      name,
      children: toItems(child),
    }));
  const files = [...folder.files]
    .sort((a, b) => collator.compare(a.name, b.name))
    .map(({ name, file }): ImportItem<T> => ({ kind: "file", name, file }));
  return [...folders, ...files];
}

/** Number of files in a plan. */
export function countFiles<T>(items: readonly ImportItem<T>[]): number {
  let count = 0;
  for (const item of items) {
    count += item.kind === "file" ? 1 : countFiles(item.children);
  }
  return count;
}
