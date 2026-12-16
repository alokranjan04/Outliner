import { extensionOf, fileKind, formatBytes, type FileKind } from "@outliner/files";
import type { AttachmentInfo } from "@outliner/storage";

const ICONS: Record<FileKind, string> = {
  pdf: "📕",
  word: "📘",
  markdown: "📝",
  text: "📄",
  image: "🖼",
  other: "📦",
};

/** Short type label: "PDF", "DOCX", "PNG". */
export function typeLabel(attachment: Pick<AttachmentInfo, "name" | "mimeType">): string {
  const kind = fileKind(attachment.name, attachment.mimeType);
  if (kind === "pdf") {
    return "PDF";
  }
  if (kind === "word") {
    return "DOCX";
  }
  return extensionOf(attachment.name).toUpperCase() || "FILE";
}

export function fileIcon(attachment: Pick<AttachmentInfo, "name" | "mimeType">): string {
  return ICONS[fileKind(attachment.name, attachment.mimeType)];
}

interface FileChipProps {
  /** The row's label, for the accessible name. */
  readonly label: string;
  readonly attachment: AttachmentInfo | undefined;
  readonly onOpen: () => void;
}

/** Shown after a file row's text; opens the preview. */
export function FileChip({ label, attachment, onOpen }: FileChipProps) {
  if (!attachment) {
    return (
      <span className="file-chip" data-missing="true" title="This file isn't on this device">
        File missing
      </span>
    );
  }
  const notSearchable =
    attachment.textStatus === "failed"
      ? "Its text couldn't be read, so search won't look inside it."
      : attachment.textStatus === "truncated"
        ? "Only the start of its text is searchable."
        : "";
  return (
    <button
      type="button"
      className="file-chip"
      data-text-status={attachment.textStatus}
      aria-label={`Preview ${label || attachment.name}`}
      title={`${attachment.name} · ${formatBytes(attachment.byteSize)}${
        notSearchable ? `\n${notSearchable}` : ""
      }\nClick to preview (or press Ctrl/⌘+O in the row)`}
      onClick={onOpen}
    >
      <span aria-hidden="true">{fileIcon(attachment)}</span>
      {typeLabel(attachment)} · {formatBytes(attachment.byteSize)}
    </button>
  );
}
