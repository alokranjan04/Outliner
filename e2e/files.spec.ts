import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { buildDocx, buildPdf, buildZip } from "./fixtures.js";
import { MOD, expectOutline, expectSaved, openApp, row } from "./helpers.js";

const MARKDOWN = "# Launch notes\n\nShip the **zebra** plan before Friday.\n";
const DOCX_TEXT = "Budget review with the octopus team";
const PDF_TEXT = "Quarterly flamingo forecast";

function chip(page: Page, name: string) {
  return page.getByRole("button", { name: `Preview ${name}`, exact: true });
}

function preview(page: Page) {
  return page.getByRole("dialog");
}

/** Writes Project/{readme.md, Docs/{plan.docx, spec.pdf}} and returns its path. */
function writeProject(root: string): string {
  const project = join(root, "Project");
  mkdirSync(join(project, "Docs"), { recursive: true });
  writeFileSync(join(project, "readme.md"), MARKDOWN);
  writeFileSync(join(project, "Docs", "plan.docx"), buildDocx([DOCX_TEXT]));
  writeFileSync(join(project, "Docs", "spec.pdf"), buildPdf(PDF_TEXT));
  return project;
}

async function importFolder(page: Page, folder: string) {
  await page.getByLabel("Choose a folder to import").setInputFiles(folder);
  await expect(page.locator(".import-status")).toContainText("Added 3 files in 2 folders");
}

/** Number of distinct files stored on this device. */
function storedBlobCount(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = (await root.getDirectoryHandle("files")) as unknown as {
      keys(): AsyncIterable<string>;
    };
    let count = 0;
    for await (const name of dir.keys()) {
      if (!name.endsWith(".part")) {
        count++;
      }
    }
    return count;
  });
}

test.describe("005 — Files and folders", () => {
  test("FILE-005-01: importing a folder keeps its hierarchy and names, and survives reload", async ({
    page,
  }, testInfo) => {
    await openApp(page);
    await importFolder(page, writeProject(testInfo.outputPath()));

    const shape = ["Project", "  Docs", "    plan.docx", "    spec.pdf", "  readme.md"];
    await expectOutline(page, shape);
    await expect(chip(page, "spec.pdf")).toContainText("PDF");
    await expect(chip(page, "plan.docx")).toContainText("DOCX");
    await expect(chip(page, "readme.md")).toContainText("MD");

    // The whole import is one undo step.
    await page.keyboard.press(`${MOD}+z`);
    await expectOutline(page, []);
    await page.keyboard.press(`${MOD}+Shift+z`);
    await expectOutline(page, shape);

    await expectSaved(page);
    await page.reload();
    await expectSaved(page);
    await expectOutline(page, shape);
    await expect(chip(page, "spec.pdf")).toBeVisible();
  });

  test("FILE-005-02: identical bytes are stored once and every row still opens", async ({
    page,
  }) => {
    await openApp(page);
    const same = Buffer.from("same bytes in two files\n");
    await page.getByLabel("Choose files to add").setInputFiles([
      { name: "first.txt", mimeType: "text/plain", buffer: same },
      { name: "second.txt", mimeType: "text/plain", buffer: same },
      { name: "other.txt", mimeType: "text/plain", buffer: Buffer.from("different\n") },
    ]);
    await expect(page.locator(".import-status")).toContainText("Added 3 files");
    await expectOutline(page, ["first.txt", "other.txt", "second.txt"]);
    expect(await storedBlobCount(page)).toBe(2);

    for (const name of ["first.txt", "second.txt"]) {
      await chip(page, name).click();
      await expect(preview(page).locator(".file-preview-text")).toHaveText(
        "same bytes in two files\n",
      );
      await preview(page).getByRole("button", { name: "Close" }).click();
      await expect(preview(page)).toBeHidden();
    }
  });

  test("FILE-005-03: previews Markdown, Word and PDF; other files can be downloaded", async ({
    page,
  }, testInfo) => {
    await openApp(page);
    await importFolder(page, writeProject(testInfo.outputPath()));

    await chip(page, "readme.md").click();
    await expect(preview(page).getByRole("heading", { name: "Launch notes" })).toBeVisible();
    await expect(preview(page).locator("strong")).toHaveText("zebra");
    await page.keyboard.press("Escape");
    await expect(preview(page)).toBeHidden();
    // Closing returns the cursor to the row.
    await expect(row(page, "readme.md")).toBeFocused();

    // Ctrl/⌘+O opens the focused row's file.
    await row(page, "plan.docx").click();
    await page.keyboard.press(`${MOD}+o`);
    await expect(preview(page).locator(".file-preview-document")).toContainText(DOCX_TEXT);
    await page.keyboard.press("Escape");

    await chip(page, "spec.pdf").click();
    await expect(preview(page).locator('canvas[aria-label="Page 1 of 1"]')).toBeVisible();
    await page.keyboard.press("Escape");

    await page.getByLabel("Choose files to add").setInputFiles({
      name: "archive.zip",
      mimeType: "application/zip",
      buffer: buildZip({ "a.txt": "a" }),
    });
    await chip(page, "archive.zip").click();
    await expect(preview(page)).toContainText("There's no preview for this kind of file");
    const download = page.waitForEvent("download");
    await preview(page).getByRole("link", { name: "Download" }).click();
    expect((await download).suggestedFilename()).toBe("archive.zip");
  });

  test("FILE-005-04: search finds text inside attached files", async ({ page }, testInfo) => {
    await openApp(page);
    await importFolder(page, writeProject(testInfo.outputPath()));
    const search = page.getByRole("searchbox", { name: "Search this Space" });

    await search.fill("flamingo");
    await expect(page.locator(".search-summary")).toContainText("1 match");
    await expectOutline(page, ["Project", "  Docs", "    spec.pdf"]);

    await search.fill("octopus");
    await expectOutline(page, ["Project", "  Docs", "    plan.docx"]);

    // Words can match across a row's name and its file's text.
    await search.fill("readme zebra");
    await expectOutline(page, ["Project", "  readme.md"]);

    await search.fill("flamingo octopus");
    await expect(page.locator(".search-summary")).toContainText("No matches");
  });
});
