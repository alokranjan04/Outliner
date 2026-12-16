import { MAX_PREVIEW_BYTES, decodeText, fileKind, formatBytes } from "@outliner/files";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { OpenedFile, Workspace } from "../workspace.js";
import type { PdfPreview } from "./document-libs.js";
import { fileIcon, typeLabel } from "./file-chip.js";

/** Longest text shown in a plain-text preview, in characters. */
const MAX_TEXT_PREVIEW = 200_000;

type Body =
  | { readonly type: "html"; readonly html: string }
  | { readonly type: "text"; readonly text: string; readonly cut: boolean }
  | { readonly type: "image" }
  | { readonly type: "pdf"; readonly pdf: PdfPreview; readonly shownPages: number }
  | { readonly type: "none"; readonly message: string };

type State =
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly message: string; readonly file?: OpenedFile; readonly url?: string }
  | { readonly status: "ready"; readonly file: OpenedFile; readonly url: string; readonly body: Body };

interface FilePreviewProps {
  readonly workspace: Workspace;
  readonly attachmentId: string;
  /** The row's label, shown as the title. */
  readonly label: string;
  readonly onClose: () => void;
}

/**
 * Previews an attachment in a modal dialog (FILE-005-03): PDF pages with
 * pdf.js, Word with mammoth, Markdown with marked, plus text and images.
 * The original file can always be downloaded, even when preview fails.
 */
export function FilePreview({ workspace, attachmentId, label, onClose }: FilePreviewProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let url: string | undefined;
    let pdf: PdfPreview | undefined;
    void (async () => {
      let file: OpenedFile | undefined;
      try {
        file = await workspace.readFile(attachmentId);
        url = URL.createObjectURL(
          new Blob([file.bytes as Uint8Array<ArrayBuffer>], { type: file.attachment.mimeType }),
        );
        const body = await previewBody(file);
        if (body.type === "pdf") {
          pdf = body.pdf;
        }
        if (!cancelled) {
          setState({ status: "ready", file, url, body });
        }
      } catch (error) {
        if (!cancelled) {
          const message = error instanceof Error ? error.message : String(error);
          setState(
            file && url ? { status: "failed", message, file, url } : { status: "failed", message },
          );
        }
      }
    })();
    return () => {
      cancelled = true;
      if (url) {
        URL.revokeObjectURL(url);
      }
      void pdf?.destroy();
    };
  }, [workspace, attachmentId]);

  // Draw PDF pages once the container is on screen.
  const pdfBody = state.status === "ready" && state.body.type === "pdf" ? state.body : undefined;
  useEffect(() => {
    const container = pagesRef.current;
    if (!pdfBody || !container) {
      return;
    }
    const controller = new AbortController();
    container.replaceChildren();
    pdfBody.pdf.render(container, controller.signal).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setState((current) =>
          current.status === "ready"
            ? {
                status: "failed",
                message: error instanceof Error ? error.message : String(error),
                file: current.file,
                url: current.url,
              }
            : current,
        );
      }
    });
    return () => controller.abort();
  }, [pdfBody]);

  const attachment =
    state.status === "ready" || state.status === "failed" ? state.file?.attachment : undefined;
  const fallback = workspace.getAttachment(attachmentId);
  const info = attachment ?? fallback;
  const url = state.status === "loading" ? undefined : state.url;

  return (
    <dialog
      ref={dialogRef}
      className="file-preview"
      aria-labelledby="file-preview-title"
      onClose={onClose}
      onClick={(event) => {
        // A click on the backdrop (the dialog itself, outside the panel) closes it.
        if (event.target === event.currentTarget) {
          dialogRef.current?.close();
        }
      }}
    >
      <div className="file-preview-panel">
        <header className="file-preview-header">
          <span className="file-preview-icon" aria-hidden="true">
            {info ? fileIcon(info) : "📄"}
          </span>
          <div className="file-preview-heading">
            <h2 id="file-preview-title">{label || info?.name || "File"}</h2>
            {info && (
              <p>
                {info.name !== label && <>{info.name} · </>}
                {typeLabel(info)} · {formatBytes(info.byteSize)}
              </p>
            )}
          </div>
          {url && info && (
            <a className="file-preview-action" href={url} download={info.name}>
              Download
            </a>
          )}
          <button
            type="button"
            className="file-preview-action"
            onClick={() => dialogRef.current?.close()}
          >
            Close
          </button>
        </header>
        <div className="file-preview-body" aria-busy={state.status === "loading"}>
          {state.status === "loading" && <p className="file-preview-note">Opening…</p>}
          {state.status === "failed" && (
            <p className="file-preview-note" role="alert">
              Couldn't preview this file: {state.message}
              {state.url && " You can still download the original."}
            </p>
          )}
          {state.status === "ready" && renderBody(state.body, state.url, info?.name ?? "", pagesRef)}
        </div>
      </div>
    </dialog>
  );
}

function renderBody(
  body: Body,
  url: string,
  name: string,
  pagesRef: RefObject<HTMLDivElement | null>,
) {
  switch (body.type) {
    case "html":
      return (
        <div
          className="file-preview-document"
          // Sanitized with DOMPurify in document-libs.ts.
          dangerouslySetInnerHTML={{ __html: body.html }}
        />
      );
    case "text":
      return (
        <>
          <pre className="file-preview-text">{body.text}</pre>
          {body.cut && (
            <p className="file-preview-note">Showing the start of the file. Download it to see all of it.</p>
          )}
        </>
      );
    case "image":
      return <img className="file-preview-image" src={url} alt={name} />;
    case "pdf":
      return (
        <>
          <div ref={pagesRef} className="file-preview-pages" />
          {body.shownPages < body.pdf.pageCount && (
            <p className="file-preview-note">
              Showing the first {body.shownPages} of {body.pdf.pageCount} pages. Download the file
              to see the rest.
            </p>
          )}
        </>
      );
    case "none":
      return <p className="file-preview-note">{body.message}</p>;
  }
}

async function previewBody(file: OpenedFile): Promise<Body> {
  const { attachment, bytes } = file;
  const kind = fileKind(attachment.name, attachment.mimeType);
  if (kind === "other") {
    return { type: "none", message: "There's no preview for this kind of file. Download it to open it." };
  }
  if (bytes.byteLength > MAX_PREVIEW_BYTES) {
    return {
      type: "none",
      message: `This file is over ${formatBytes(MAX_PREVIEW_BYTES)}, too large to preview here. Download it to open it.`,
    };
  }
  switch (kind) {
    case "image":
      return { type: "image" };
    case "text": {
      const text = decodeText(bytes);
      return { type: "text", text: text.slice(0, MAX_TEXT_PREVIEW), cut: text.length > MAX_TEXT_PREVIEW };
    }
    case "markdown": {
      const { markdownToHtml } = await import("./document-libs.js");
      return { type: "html", html: markdownToHtml(bytes) };
    }
    case "word": {
      const { wordToHtml } = await import("./document-libs.js");
      return { type: "html", html: await wordToHtml(bytes) };
    }
    case "pdf": {
      const { openPdfPreview, MAX_PREVIEW_PAGES } = await import("./document-libs.js");
      const pdf = await openPdfPreview(bytes);
      return { type: "pdf", pdf, shownPages: Math.min(pdf.pageCount, MAX_PREVIEW_PAGES) };
    }
  }
}
