import { expect, type Locator, type Page } from "@playwright/test";

export const MOD = process.platform === "darwin" ? "Meta" : "Control";

/** Opens the app and waits until local storage is ready and saved. */
export async function openApp(page: Page, path = "/"): Promise<void> {
  await page.goto(path);
  await expectSaved(page);
}

export async function expectSaved(page: Page, timeout = 15_000): Promise<void> {
  await expect(page.locator(".storage-note")).toHaveText("Saved on this device", {
    timeout,
  });
}

export function title(page: Page): Locator {
  return page.getByRole("textbox", { name: "Page title" });
}

export function row(page: Page, text: string): Locator {
  return page.getByRole("textbox", { name: `Edit note ${text}`, exact: true });
}

export function bullet(page: Page, text: string): Locator {
  return page
    .locator("main .outline-row")
    .filter({ has: row(page, text) })
    .locator(".outline-completion");
}

/**
 * The visible outline as indented text, e.g. ["Parent", "  Child"]. Completed
 * rows end with " ✓".
 */
export async function outlineShape(page: Page): Promise<string[]> {
  return page.locator('main [role="listitem"]').evaluateAll((items) =>
    items.map((item) => {
      const level = Number(item.getAttribute("aria-level") ?? "1");
      const input = item.querySelector<HTMLInputElement>(".outline-text");
      const done = input?.dataset.complete === "true" ? " ✓" : "";
      return `${"  ".repeat(level - 1)}${input?.value ?? ""}${done}`;
    }),
  );
}

/**
 * Types rows starting from the page title. Each entry's leading spaces
 * (two per level) say how deep it goes, relative to the previous row.
 */
export async function typeOutline(page: Page, lines: readonly string[]) {
  await title(page).click();
  await title(page).press("End");
  await page.keyboard.press("Enter");
  let depth = 0;
  for (const [i, line] of lines.entries()) {
    const target = (line.length - line.trimStart().length) / 2;
    if (i > 0) {
      await page.keyboard.press("Enter");
    }
    for (; depth < target; depth++) {
      await page.keyboard.press("Tab");
    }
    for (; depth > target; depth--) {
      await page.keyboard.press("Shift+Tab");
    }
    await page.keyboard.type(line.trim());
  }
  // Blur to commit the last row.
  await title(page).click();
}

/** Drags a row's bullet onto part of another row. */
export async function dragRow(
  page: Page,
  from: string,
  to: string,
  zone: "before" | "inside" | "after",
): Promise<void> {
  const source = await bullet(page, from).boundingBox();
  const target = await page
    .locator("main .outline-row")
    .filter({ has: row(page, to) })
    .boundingBox();
  if (!source || !target) {
    throw new Error(`Could not find rows "${from}" and "${to}".`);
  }
  const fraction = { before: 0.1, inside: 0.5, after: 0.9 }[zone];
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(source.x + 20, source.y + 20, { steps: 4 });
  await page.mouse.move(target.x + 120, target.y + target.height * fraction, {
    steps: 10,
  });
  await page.mouse.up();
}

/**
 * Waits until the visible outline matches. Use after anything asynchronous,
 * such as a search, which filters the outline after a short pause.
 */
export async function expectOutline(
  page: Page,
  expected: readonly string[],
): Promise<void> {
  await expect.poll(() => outlineShape(page)).toEqual(expected);
}

