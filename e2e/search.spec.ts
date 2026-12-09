import { expect, test, type Page } from "@playwright/test";
import {
  MOD,
  expectOutline,
  expectSaved,
  openApp,
  row,
  title,
  typeOutline,
} from "./helpers.js";

function searchBox(page: Page) {
  return page.getByRole("searchbox", { name: "Search this Space" });
}

function summary(page: Page) {
  return page.locator(".search-summary");
}

function tagButton(page: Page, label: string) {
  return page
    .getByRole("navigation", { name: "Tags" })
    .getByRole("button", { name: new RegExp(`^#${label},`) });
}

test.describe("004 — Search and tags", () => {
  test("SRCH-004-01: search filters the outline in place, with no stale results", async ({
    page,
  }) => {
    await openApp(page);
    await typeOutline(page, ["Projects", "  Plan the café launch", "Buy groceries"]);

    await page.keyboard.press(`${MOD}+k`);
    await expect(searchBox(page)).toBeFocused();
    await page.keyboard.type("cafe");
    await expect(summary(page)).toContainText("1 match for “cafe”");
    await expectOutline(page, ["Projects", "  Plan the café launch"]);

    // Enter jumps to the first match; edit it so it no longer matches.
    await page.keyboard.press("Enter");
    const launch = row(page, "Plan the café launch");
    await expect(launch).toBeFocused();
    await launch.fill("Plan the launch");
    await launch.press("Enter");
    // The edited row stays visible while this search is open.
    await expect(row(page, "Plan the launch")).toBeVisible();

    // Searching again reflects the edit.
    await searchBox(page).fill("");
    await searchBox(page).fill("cafe");
    await expect(summary(page)).toContainText("No matches for “cafe”");
    await expectOutline(page, []);

    await searchBox(page).fill("launch");
    await expect(summary(page)).toContainText("1 match");

    await searchBox(page).press("Escape");
    await expect(summary(page)).toHaveCount(0);
    await expectOutline(page, [
      "Projects",
      "  Plan the launch",
      "  ", // the empty row Enter created after the edit
      "Buy groceries",
    ]);
  });

  test("SRCH-004-02: tags are listed per Space and filter the outline", async ({
    page,
  }) => {
    await openApp(page);
    await title(page).fill("Work");
    await typeOutline(page, ["Call the bank #urgent", "Fix login bug #Urgent", "Read a book"]);

    await expect(tagButton(page, "urgent")).toHaveAccessibleName("#urgent, 2 items");
    await tagButton(page, "urgent").click();
    await expect(searchBox(page)).toHaveValue("#urgent");
    await expectOutline(page, [
      "Call the bank #urgent",
      "Fix login bug #Urgent",
    ]);
    await tagButton(page, "urgent").click();
    await expect(searchBox(page)).toHaveValue("");

    // Another Space's tags don't leak into this one.
    const sidebar = page.getByRole("complementary", { name: "Space navigation" });
    await sidebar.getByRole("textbox", { name: "New space" }).fill("Home");
    await sidebar.getByRole("button", { name: "Add space" }).click();
    await typeOutline(page, ["Pay rent #urgent #home"]);
    await expect(tagButton(page, "urgent")).toHaveAccessibleName("#urgent, 1 item");
    await expect(tagButton(page, "home")).toBeVisible();

    await sidebar.getByRole("button", { name: "Work", exact: true }).click();
    await expect(tagButton(page, "urgent")).toHaveAccessibleName("#urgent, 2 items");
    await expect(tagButton(page, "home")).toHaveCount(0);

    // Editing the last uses away removes the tag.
    await row(page, "Call the bank #urgent").fill("Call the bank");
    await row(page, "Call the bank #urgent").press("Enter");
    await row(page, "Fix login bug #Urgent").fill("Fix login bug");
    await row(page, "Fix login bug #Urgent").press("Enter");
    await expect(page.getByRole("navigation", { name: "Tags" })).toHaveCount(0);

    // Tags survive a reload.
    await sidebar.getByRole("button", { name: "Home", exact: true }).click();
    await expectSaved(page);
    await page.reload();
    await expectSaved(page);
    await expect(tagButton(page, "home")).toHaveAccessibleName("#home, 1 item");
  });

  test("search stays within the item you're zoomed into", async ({ page }) => {
    await openApp(page);
    await typeOutline(page, [
      "Work",
      "  Report draft",
      "Personal",
      "  Report card",
    ]);
    await page.getByRole("button", { name: "Open Work" }).click();
    await searchBox(page).fill("report");
    await expect(summary(page)).toContainText("1 match");
    await expectOutline(page, ["Report draft"]);
  });
});
