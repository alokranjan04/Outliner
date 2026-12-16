import { describe, expect, it } from "vitest";
import {
  countFiles,
  decodeText,
  fileKind,
  formatBytes,
  mimeTypeFor,
  planImport,
  sha256Hex,
  type ImportItem,
} from "../src/index.js";

function shape(items: readonly ImportItem<string>[]): unknown[] {
  return items.map((item) =>
    item.kind === "folder" ? { [item.name]: shape(item.children) } : item.name,
  );
}

describe("planImport (FILE-005-01)", () => {
  it("keeps the folder hierarchy and names, folders first in natural order", () => {
    const plan = planImport(
      [
        "Project/readme.md",
        "Project/Docs/spec 10.docx",
        "Project/Docs/spec 2.docx",
        "Project/Assets/logo.png",
        "Project/.DS_Store",
        "Project/__MACOSX/junk",
        "Project/Docs/Thumbs.db",
      ].map((path) => ({ path, file: path })),
    );
    expect(shape(plan)).toEqual([
      {
        Project: [
          { Assets: ["logo.png"] },
          { Docs: ["spec 2.docx", "spec 10.docx"] },
          "readme.md",
        ],
      },
    ]);
    expect(countFiles(plan)).toBe(4);
    const project = plan[0];
    if (project?.kind !== "folder") {
      throw new Error("expected a folder");
    }
    const readme = project.children[2];
    expect(readme).toEqual({ kind: "file", name: "readme.md", file: "Project/readme.md" });
  });

  it("puts loose files at the top level", () => {
    expect(shape(planImport([{ path: "b.txt", file: "b" }, { path: "a.txt", file: "a" }]))).toEqual([
      "a.txt",
      "b.txt",
    ]);
  });
});

describe("file kinds", () => {
  it("prefers the extension and falls back to the MIME type", () => {
    expect(fileKind("Report.PDF", "")).toBe("pdf");
    expect(fileKind("notes.md", "text/plain")).toBe("markdown");
    expect(fileKind("letter.docx", "")).toBe("word");
    expect(fileKind("scan", "application/pdf")).toBe("pdf");
    expect(fileKind("drawing.svg", "image/svg+xml")).toBe("other");
    expect(fileKind("archive.zip", "application/zip")).toBe("other");
    expect(mimeTypeFor("a.md", "")).toBe("text/markdown");
    expect(mimeTypeFor("a.jpg", "")).toBe("image/jpeg");
    expect(mimeTypeFor("a.bin", "")).toBe("application/octet-stream");
  });

  it("formats sizes briefly", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(25 * 1024 * 1024)).toBe("25 MB");
  });
});

describe("content helpers", () => {
  it("hashes identical bytes identically (FILE-005-02)", async () => {
    const a = await sha256Hex(new TextEncoder().encode("abc"));
    expect(a).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe(a);
  });

  it("decodes UTF-8 and drops a byte-order mark", () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x63, 0x61, 0x66, 0xc3, 0xa9]))).toBe("café");
  });
});
