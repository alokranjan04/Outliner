import type { ImportEntry } from "@outliner/files";

/** Files chosen with an <input type="file">, keeping folder paths if any. */
export function entriesFromInput(files: FileList | null): ImportEntry<File>[] {
  return [...(files ?? [])].map((file) => ({
    path: file.webkitRelativePath || file.name,
    file,
  }));
}

/** True while something dragged over the page includes files. */
export function isFileDrag(dataTransfer: DataTransfer | null): boolean {
  return dataTransfer?.types.includes("Files") ?? false;
}

function readEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => reader.readEntries(resolve, reject));
}

function readFile(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

/**
 * Files and folders dropped from the operating system, walked recursively.
 * Must be called during the drop event: the entries are read synchronously.
 */
export function entriesFromDrop(dataTransfer: DataTransfer): Promise<ImportEntry<File>[]> {
  const roots = [...dataTransfer.items]
    .filter((item) => item.kind === "file")
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => entry !== null && entry !== undefined);
  const fallback = [...dataTransfer.files];
  return (async () => {
    if (roots.length === 0) {
      return fallback.map((file) => ({ path: file.name, file }));
    }
    const result: ImportEntry<File>[] = [];
    const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
      if (entry.isFile) {
        result.push({
          path: `${prefix}${entry.name}`,
          file: await readFile(entry as FileSystemFileEntry),
        });
      } else if (entry.isDirectory) {
        const reader = (entry as FileSystemDirectoryEntry).createReader();
        // readEntries returns folders in batches until an empty one.
        for (let batch = await readEntries(reader); batch.length > 0; batch = await readEntries(reader)) {
          for (const child of batch) {
            await walk(child, `${prefix}${entry.name}/`);
          }
        }
      }
    };
    for (const root of roots) {
      await walk(root, "");
    }
    return result;
  })();
}
