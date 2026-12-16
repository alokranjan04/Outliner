/**
 * Text extraction and previews for attachments (specs/005-files-and-folders.md).
 * This module pulls in pdf.js, mammoth, marked and DOMPurify, so it is only
 * loaded with `import()` when a file is added or opened.
 */
import DOMPurify from "dompurify";
import mammoth from "mammoth/mammoth.browser.js";
import { marked } from "marked";
import * as pdfjs from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { decodeText, type FileKind } from "@outliner/files";
import { MAX_ATTACHMENT_TEXT } from "@outliner/storage";

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/** PDFs longer than this are previewed and indexed only up to here. */
export const MAX_PDF_PAGES = 300;
export const MAX_PREVIEW_PAGES = 50;

// Links in previewed documents open in a new tab, never inside the app.
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A" && node.getAttribute("href")) {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  }
});

function sanitize(html: string): string {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "form", "input", "button", "iframe"],
  });
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  // A fresh copy: pdf.js transfers (detaches) the buffer it is given.
  return bytes.slice().buffer as ArrayBuffer;
}

async function openPdf(bytes: Uint8Array) {
  const task = pdfjs.getDocument({ data: new Uint8Array(toArrayBuffer(bytes)) });
  // Destroying the loading task frees the document and its worker.
  return { pdf: await task.promise, close: () => task.destroy() };
}

/** Plain text of a document for search, or null for kinds with no text. */
export async function extractText(kind: FileKind, bytes: Uint8Array): Promise<string | null> {
  switch (kind) {
    case "markdown":
    case "text":
      return decodeText(bytes);
    case "word":
      return (await mammoth.extractRawText({ arrayBuffer: toArrayBuffer(bytes) })).value;
    case "pdf": {
      const { pdf, close } = await openPdf(bytes);
      try {
        const parts: string[] = [];
        let length = 0;
        const pages = Math.min(pdf.numPages, MAX_PDF_PAGES);
        for (let number = 1; number <= pages && length < MAX_ATTACHMENT_TEXT; number++) {
          const page = await pdf.getPage(number);
          const content = await page.getTextContent();
          const text = content.items
            .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""))
            .join("");
          parts.push(text);
          length += text.length;
          page.cleanup();
        }
        return parts.join("\n\n");
      } finally {
        await close();
      }
    }
    case "image":
    case "other":
      return null;
  }
}

export async function wordToHtml(bytes: Uint8Array): Promise<string> {
  const result = await mammoth.convertToHtml({ arrayBuffer: toArrayBuffer(bytes) });
  return sanitize(result.value);
}

export function markdownToHtml(bytes: Uint8Array): string {
  return sanitize(marked.parse(decodeText(bytes), { async: false, gfm: true }));
}

export interface PdfPreview {
  readonly pageCount: number;
  /** Draws pages into `container`, stopping when `signal` aborts. */
  render(container: HTMLElement, signal: AbortSignal): Promise<void>;
  destroy(): Promise<void>;
}

export async function openPdfPreview(bytes: Uint8Array): Promise<PdfPreview> {
  const { pdf, close } = await openPdf(bytes);
  return {
    pageCount: pdf.numPages,
    async render(container, signal) {
      const pages = Math.min(pdf.numPages, MAX_PREVIEW_PAGES);
      const width = Math.max(320, container.clientWidth - 2);
      const ratio = window.devicePixelRatio || 1;
      for (let number = 1; number <= pages; number++) {
        if (signal.aborted) {
          return;
        }
        const page = await pdf.getPage(number);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: (width / base.width) * ratio });
        const canvas = document.createElement("canvas");
        canvas.className = "pdf-page";
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
        canvas.setAttribute("aria-label", `Page ${number} of ${pdf.numPages}`);
        canvas.setAttribute("role", "img");
        container.append(canvas);
        await page.render({ canvas, viewport }).promise;
        page.cleanup();
      }
    },
    destroy: close,
  };
}
