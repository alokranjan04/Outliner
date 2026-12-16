/** How the app can show and index a file. */
export type FileKind = "pdf" | "word" | "markdown" | "text" | "image" | "other";

/** Largest file that can be added (specs/005-files-and-folders.md). */
export const MAX_FILE_BYTES = 100 * 1024 * 1024;
/** Larger files are not previewed inline; they can still be downloaded. */
export const MAX_PREVIEW_BYTES = 50 * 1024 * 1024;

const EXTENSIONS: Record<string, FileKind> = {
  pdf: "pdf",
  docx: "word",
  md: "markdown",
  markdown: "markdown",
  txt: "text",
  text: "text",
  log: "text",
  csv: "text",
  tsv: "text",
  json: "text",
  xml: "text",
  yaml: "text",
  yml: "text",
  html: "text",
  htm: "text",
  css: "text",
  js: "text",
  ts: "text",
  py: "text",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  avif: "image",
  bmp: "image",
};

/** Raster images the browser shows safely in an <img>. SVG is excluded. */
const IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
]);

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/**
 * Picks the kind from the extension first (browsers often report an empty
 * or generic type), then the MIME type.
 */
export function fileKind(name: string, mimeType: string): FileKind {
  const byExtension = EXTENSIONS[extensionOf(name)];
  if (byExtension) {
    return byExtension;
  }
  const type = mimeType.toLowerCase();
  if (type === "application/pdf") {
    return "pdf";
  }
  if (
    type ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return "word";
  }
  if (type === "text/markdown") {
    return "markdown";
  }
  if (IMAGE_TYPES.has(type)) {
    return "image";
  }
  if (type.startsWith("text/")) {
    return "text";
  }
  return "other";
}

const MIME_BY_KIND: Partial<Record<FileKind, string>> = {
  pdf: "application/pdf",
  word: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  markdown: "text/markdown",
};

const IMAGE_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
};

/** A usable MIME type when the browser reports none. */
export function mimeTypeFor(name: string, reported: string): string {
  if (reported !== "") {
    return reported;
  }
  const kind = fileKind(name, "");
  return (
    MIME_BY_KIND[kind] ??
    IMAGE_MIME[extensionOf(name)] ??
    (kind === "text" ? "text/plain" : "application/octet-stream")
  );
}

/** Kinds whose text is extracted for search (FILE-005-04). */
export function isSearchable(kind: FileKind): boolean {
  return kind === "pdf" || kind === "word" || kind === "markdown" || kind === "text";
}

const UNITS = ["KB", "MB", "GB"];

/** "512 B", "1.4 MB": short sizes for row labels. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = value < 10 ? 1 : 0;
  return `${value.toFixed(digits)} ${UNITS[unit]}`;
}
