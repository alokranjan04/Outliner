import { expect, test } from "@playwright/test";
import {
  MOD,
  bullet,
  dragRow,
  expectSaved,
  openApp,
  outlineShape,
  row,
  title,
  typeOutline,
} from "./helpers.js";

test.describe("002 — Outline editor core", () => {
  test("OUT-002-01: create and edit a node offline; it survives a reload", async ({
    page,
    context,
  }) => {
    await openApp(page);
    await context.setOffline(true);

    await title(page).fill("Offline notes");
    await typeOutline(page, ["Written offline", "Second thought"]);
    // A row's label follows its saved text, so hold on to the row first.
    const second = row(page, "Second thought");
    await second.fill("Second thought, edited");
    await second.press("Enter");
    await expectSaved(page);

    await context.setOffline(false);
    await page.reload();
    await expectSaved(page);
    await expect(title(page)).toHaveValue("Offline notes");
    expect(await outlineShape(page)).toEqual([
      "Written offline",
      "Second thought, edited",
      "",
    ]);
  });

  test("OUT-002-02: indent and move a subtree, keeping descendants intact", async ({
    page,
  }) => {
    await openApp(page);
    await typeOutline(page, [
      "Parent",
      "  Child",
      "    Grandchild",
      "Sibling",
      "Unrelated",
    ]);
    expect(await outlineShape(page)).toEqual([
      "Parent",
      "  Child",
      "    Grandchild",
      "Sibling",
      "Unrelated",
    ]);

    // Drag the whole Parent subtree inside Sibling.
    await dragRow(page, "Parent", "Sibling", "inside");
    expect(await outlineShape(page)).toEqual([
      "Sibling",
      "  Parent",
      "    Child",
      "      Grandchild",
      "Unrelated",
    ]);

    // Shift+Tab brings it back out, after Sibling.
    await row(page, "Parent").click();
    await page.keyboard.press("Shift+Tab");
    expect(await outlineShape(page)).toEqual([
      "Sibling",
      "Parent",
      "  Child",
      "    Grandchild",
      "Unrelated",
    ]);

    await expectSaved(page);
    await page.reload();
    await expectSaved(page);
    expect(await outlineShape(page)).toEqual([
      "Sibling",
      "Parent",
      "  Child",
      "    Grandchild",
      "Unrelated",
    ]);
  });

  test("OUT-002-03: complete, undo and redo keep the node in place", async ({
    page,
  }) => {
    await openApp(page);
    await typeOutline(page, ["First", "Second", "Third"]);

    await bullet(page, "Second").click();
    expect(await outlineShape(page)).toEqual(["First", "Second ✓", "Third"]);

    await page.keyboard.press(`${MOD}+z`);
    expect(await outlineShape(page)).toEqual(["First", "Second", "Third"]);

    await page.keyboard.press(`${MOD}+Shift+z`);
    expect(await outlineShape(page)).toEqual(["First", "Second ✓", "Third"]);

    // The toolbar buttons do the same.
    await page.getByRole("button", { name: "Undo" }).click();
    expect(await outlineShape(page)).toEqual(["First", "Second", "Third"]);
    await page.getByRole("button", { name: "Redo" }).click();
    expect(await outlineShape(page)).toEqual(["First", "Second ✓", "Third"]);
  });

  test("OUT-002-03: Enter splitting a row is undone in one step", async ({ page }) => {
    await openApp(page);
    await typeOutline(page, ["Alphabet"]);

    await row(page, "Alphabet").click();
    await row(page, "Alphabet").press("Home");
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press("ArrowRight");
    }
    await page.keyboard.press("Enter");
    expect(await outlineShape(page)).toEqual(["Alpha", "bet"]);

    await page.keyboard.press(`${MOD}+z`);
    expect(await outlineShape(page)).toEqual(["Alphabet"]);
    await expect(row(page, "Alphabet")).toBeFocused();
  });

  test("undo while typing undoes the typing, not the outline", async ({ page }) => {
    await openApp(page);
    await typeOutline(page, ["Keep me", "Draft"]);

    await row(page, "Draft").click();
    await row(page, "Draft").press("End");
    await page.keyboard.type(" text");
    await page.keyboard.press(`${MOD}+z`);

    // The browser undid the typing; both rows are still there.
    await expect(row(page, "Draft")).toHaveValue("Draft");
    expect(await outlineShape(page)).toEqual(["Keep me", "Draft"]);
  });

  test("Backspace on an empty row deletes it and moves to the row above", async ({
    page,
  }) => {
    await openApp(page);
    await typeOutline(page, ["Above", "Will go"]);

    await row(page, "Will go").fill("");
    await page.keyboard.press("Backspace");

    expect(await outlineShape(page)).toEqual(["Above"]);
    await expect(row(page, "Above")).toBeFocused();
  });

  test("OUT-002-04: a 100,000-node outline stays virtualized and editable", async ({
    page,
  }) => {
    test.skip(
      Boolean(process.env.E2E_BASE_URL),
      "The ?generate fixture only exists in development builds.",
    );
    test.setTimeout(180_000);

    const started = Date.now();
    await page.goto("/?generate=100000");
    await expect(title(page)).toHaveValue(/Large outline/, { timeout: 60_000 });
    const firstPaintMs = Date.now() - started;

    const rendered = await page.locator('main [role="listitem"]').count();
    expect(rendered).toBeLessThan(150);
    await expect(row(page, "Item 1.1")).toBeVisible();

    // Jump to the very end and edit the last row.
    const scrollStarted = Date.now();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const last = row(page, "Item 100.999");
    await expect(last).toBeVisible();
    const scrollMs = Date.now() - scrollStarted;

    const editStarted = Date.now();
    await last.click();
    await last.press("End");
    await page.keyboard.type(" (edited)");
    await page.keyboard.press("Enter");
    await expect(row(page, "Item 100.999 (edited)")).toBeVisible();
    const editMs = Date.now() - editStarted;

    await expectSaved(page, 120_000);
    const reloadStarted = Date.now();
    await page.reload();
    await expect(title(page)).toHaveValue(/Large outline/, { timeout: 60_000 });
    const reloadMs = Date.now() - reloadStarted;
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(row(page, "Item 100.999 (edited)")).toBeVisible();

    // Recorded for comparison until the spec sets performance budgets.
    for (const [name, value] of Object.entries({
      firstPaintMs,
      scrollMs,
      editMs,
      reloadMs,
      renderedRows: rendered,
    })) {
      test.info().annotations.push({ type: name, description: String(value) });
    }
    console.log(
      `OUT-002-04 timings: first paint ${firstPaintMs} ms, scroll ${scrollMs} ms, ` +
        `edit ${editMs} ms, reload ${reloadMs} ms, ${rendered} rows rendered`,
    );
  });

  test("OUT-002-05: select several rows, then nest, complete and delete them together", async ({
    page,
  }) => {
    await openApp(page);
    await typeOutline(page, ["One", "Two", "  Child", "Three", "Four"]);

    // Drag from one row's text down into another row's text.
    const from = await row(page, "Two").boundingBox();
    const to = await row(page, "Three").boundingBox();
    if (!from || !to) {
      throw new Error("Rows not found");
    }
    await page.mouse.move(from.x + 10, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + 10, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
    const selected = page.locator("main .outline-row[data-selected='true']");
    await expect(selected).toHaveCount(3);

    await page.keyboard.press("Tab");
    expect(await outlineShape(page)).toEqual([
      "One",
      "  Two",
      "    Child",
      "  Three",
      "Four",
    ]);
    await expect(selected).toHaveCount(3);

    await page.keyboard.press(`${MOD}+Enter`);
    expect(await outlineShape(page)).toEqual([
      "One",
      "  Two ✓",
      "    Child ✓",
      "  Three ✓",
      "Four",
    ]);

    // Shift+click extends the block; Backspace deletes it as one undo step.
    await page.keyboard.press("Escape");
    await row(page, "One").click();
    await row(page, "Three").click({ modifiers: ["Shift"] });
    await expect(selected).toHaveCount(4);
    await page.keyboard.press("Backspace");
    expect(await outlineShape(page)).toEqual(["Four"]);
    await expectSaved(page);
    await page.keyboard.press(`${MOD}+z`);
    expect(await outlineShape(page)).toEqual([
      "One",
      "  Two ✓",
      "    Child ✓",
      "  Three ✓",
      "Four",
    ]);
  });

  test("OUT-002-06: Tab at the end of a row's text moves to the next row", async ({
    page,
  }) => {
    await openApp(page);
    await typeOutline(page, ["First", "Second"]);

    await row(page, "First").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" row");
    await page.keyboard.press("Tab");
    await expect(row(page, "Second")).toBeFocused();
    await page.keyboard.press("Tab");
    // The last row: a new empty row opens below it.
    await expect(row(page, "Untitled")).toBeFocused();
    expect(await outlineShape(page)).toEqual(["First row", "Second", ""]);

    // Elsewhere in the text, Tab still nests the row.
    await row(page, "Second").click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Tab");
    expect(await outlineShape(page)).toEqual(["First row", "  Second", ""]);
  });

  test("OUT-002-07: Enter twice leaves a parent; arrows cross rows", async ({ page }) => {
    await openApp(page);
    await typeOutline(page, ["Install", "  wazuh"]);
    await row(page, "wazuh").click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Next step");
    await title(page).click();
    expect(await outlineShape(page)).toEqual(["Install", "  wazuh", "Next step"]);

    await row(page, "wazuh").click();
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowRight");
    await expect(row(page, "Next step")).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(row(page, "wazuh")).toBeFocused();
  });

  test("a second tab warns that it won't save", async ({ page, context }) => {
    await openApp(page);
    const second = await context.newPage();
    await second.goto("/");
    await expect(second.getByRole("alert")).toContainText(
      "already open in another tab",
    );
  });
});
