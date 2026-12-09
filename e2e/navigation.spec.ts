import { expect, test } from "@playwright/test";
import {
  expectSaved,
  openApp,
  outlineShape,
  row,
  title,
  typeOutline,
} from "./helpers.js";

test.describe("003 — Navigation, Spaces and sidebar", () => {
  test("NAV-003-01: switching Spaces shows only that Space's outline", async ({
    page,
  }) => {
    await openApp(page);
    await title(page).fill("Personal");
    await typeOutline(page, ["Groceries", "Birthday ideas"]);

    const sidebar = page.getByRole("complementary", { name: "Space navigation" });
    await sidebar.getByRole("textbox", { name: "New space" }).fill("Work");
    await sidebar.getByRole("button", { name: "Add space" }).click();
    await expect(title(page)).toHaveValue("Work");
    expect(await outlineShape(page)).toEqual([]);

    await typeOutline(page, ["Quarterly plan"]);
    expect(await outlineShape(page)).toEqual(["Quarterly plan"]);
    await expect(
      sidebar.getByRole("navigation", { name: "Outline tree" }),
    ).not.toContainText("Groceries");

    await sidebar.getByRole("button", { name: "Personal", exact: true }).click();
    expect(await outlineShape(page)).toEqual(["Groceries", "Birthday ideas"]);

    // Still separate after a reload.
    await expectSaved(page);
    await page.reload();
    await expectSaved(page);
    expect(await outlineShape(page)).toEqual(["Groceries", "Birthday ideas"]);
    await sidebar.getByRole("button", { name: "Work", exact: true }).click();
    expect(await outlineShape(page)).toEqual(["Quarterly plan"]);
  });

  test("NAV-003-03: the open item and breadcrumbs are restored after a reload", async ({
    page,
  }) => {
    await openApp(page);
    await title(page).fill("Home base");
    await typeOutline(page, ["Projects", "  Website", "    Launch checklist"]);

    await page.getByRole("button", { name: "Open Website" }).click();
    await expect(title(page)).toHaveValue("Website");
    expect(await outlineShape(page)).toEqual(["Launch checklist"]);

    await expectSaved(page);
    await page.reload();
    await expectSaved(page);
    await expect(title(page)).toHaveValue("Website");
    const crumbs = page.getByRole("navigation", { name: "Breadcrumbs" });
    await expect(crumbs).toContainText("Home base");
    await expect(crumbs).toContainText("Projects");
    await expect(crumbs).toContainText("Website");

    await crumbs.getByRole("button", { name: "Projects" }).click();
    await expect(title(page)).toHaveValue("Projects");
    await page.getByRole("button", { name: "Back" }).click();
    await expect(title(page)).toHaveValue("Website");
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await expect(title(page)).toHaveValue("Home base");
    await expect(row(page, "Projects")).toBeVisible();
  });
});
