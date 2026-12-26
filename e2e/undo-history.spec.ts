import { expect, test, type Page } from "@playwright/test";
import {
  MOD,
  bullet,
  expectOutline,
  openApp,
  outlineShape,
  row,
  title,
  typeOutline,
} from "./helpers.js";

/** Adds a top-level row through the "Add a note" box: one undo step. */
async function addRow(page: Page, text: string) {
  await page.getByRole("textbox", { name: "Add a note" }).fill(text);
  await page.getByRole("button", { name: "Add item" }).click();
}

test.describe("Undo history", () => {
  test("undoes and redoes the last 10 changes, one step at a time", async ({
    page,
  }) => {
    await openApp(page);
    await typeOutline(page, ["One"]);

    const states: string[][] = [await outlineShape(page)];
    const step = async (action: () => Promise<void>) => {
      await action();
      await title(page).click(); // commit any typing, leave the rows
      states.push(await outlineShape(page));
    };

    await step(() => addRow(page, "Two"));
    await step(() => addRow(page, "Three"));
    await step(() => addRow(page, "Four"));
    await step(() => addRow(page, "Five"));
    await step(async () => {
      await row(page, "Two").click();
      // Tab at the end of a row's text moves on, so nest from the start.
      await page.keyboard.press("Home");
      await page.keyboard.press("Tab");
    });
    await step(async () => {
      await row(page, "Four").click();
      // Tab at the end of a row's text moves on, so nest from the start.
      await page.keyboard.press("Home");
      await page.keyboard.press("Tab");
    });
    await step(() => row(page, "One").fill("One edited"));
    await step(() => row(page, "Five").fill("Five edited"));
    await step(() => bullet(page, "Three").click());
    await step(() => bullet(page, "Two").click());
    expect(states).toHaveLength(11);
    expect(new Set(states.map((s) => s.join("|"))).size).toBe(11);

    // Ten undos, each going back exactly one change.
    for (let i = 9; i >= 0; i--) {
      await page.keyboard.press(`${MOD}+z`);
      await expectOutline(page, states[i]!);
    }

    // Ten redos with Ctrl/Cmd+Shift+Z.
    for (let i = 1; i <= 10; i++) {
      await page.keyboard.press(`${MOD}+Shift+z`);
      await expectOutline(page, states[i]!);
    }
    await expect(page.getByRole("button", { name: "Redo" })).toBeDisabled();

    // Toolbar buttons and Ctrl+Y work the same way.
    await page.getByRole("button", { name: "Undo" }).click();
    await page.getByRole("button", { name: "Undo" }).click();
    await expectOutline(page, states[8]!);
    await page.keyboard.press("Control+y");
    await expectOutline(page, states[9]!);
    await page.getByRole("button", { name: "Redo" }).click();
    await expectOutline(page, states[10]!);
  });

  test("with the cursor still in a row: each Ctrl+Z goes back one step, and redo restores everything", async ({
    page,
  }) => {
    await openApp(page);
    await title(page).click();
    await title(page).press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Alpha");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Beta");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.type("Gamma");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Delta"); // not saved yet: cursor still here

    const history = [
      ["Alpha", "Beta", "  Gamma", "  Delta"],
      ["Alpha", "Beta", "  Gamma", "  "], // the unsaved typing
      ["Alpha", "Beta", "  Gamma"], // the row Enter added
      ["Alpha", "Beta", "  "], // typing "Gamma"
      ["Alpha", "Beta", ""], // Tab
      ["Alpha", "Beta"], // new row
      ["Alpha", ""], // typing "Beta"
      ["Alpha"], // new row
      [""], // typing "Alpha"
      [], // the first row
    ];
    await expectOutline(page, history[0]!);
    for (let i = 1; i < history.length; i++) {
      await page.keyboard.press(`${MOD}+z`);
      await expectOutline(page, history[i]!);
    }
    for (let i = history.length - 2; i >= 0; i--) {
      await page.keyboard.press(`${MOD}+Shift+z`);
      await expectOutline(page, history[i]!);
    }
  });
});

