import { test, expect } from "@playwright/test";
import { mockServices, login } from "./fixtures";
test("theme settings persist, navigation toggles by keyboard, and pages share dark surfaces", async ({
  page,
}) => {
  await mockServices(page);
  await login(page);
  await page.getByRole("link", { name: "Account Settings" }).click();
  await page
    .getByRole("combobox", { name: "Theme", exact: true })
    .selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".panel").first()).toHaveCSS(
    "background-color",
    "rgb(32, 36, 43)",
  );
  await page.reload();
  await expect(
    page.getByRole("combobox", { name: "Theme", exact: true }),
  ).toHaveValue("dark");
  await page.getByRole("link", { name: "Assignments", exact: true }).click();
  await page.getByRole("button", { name: "＋ Add assignment" }).click();
  await expect(page.getByRole("dialog")).toHaveCSS(
    "background-color",
    "rgb(32, 36, 43)",
  );
  await expect(page.getByLabel("Assignment title")).toHaveCSS(
    "background-color",
    "rgb(32, 36, 43)",
  );
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "AI Study Planner" }).click();
  await expect(page.locator(".planner-intro")).toBeVisible();
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(page.locator(".ring-number")).toHaveCSS(
    "fill",
    "rgb(121, 198, 175)",
  );
  await page.screenshot({
    path: "test-results/theme-dashboard-dark.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const toggle = page.getByRole("button", { name: "Dark mode", exact: true });
  await toggle.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});
test("System follows live OS changes; explicit preference overrides OS and cross-tab updates synchronize", async ({
  page,
  context,
}) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await mockServices(page);
  await login(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("link", { name: "Account Settings" }).click();
  await page
    .getByRole("combobox", { name: "Theme", exact: true })
    .selectOption("dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const other = await context.newPage();
  await mockServices(other);
  await other.goto("/login");
  await other.evaluate(() => localStorage.setItem("crastaway-theme", "light"));
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page
    .getByRole("combobox", { name: "Theme", exact: true })
    .selectOption("system");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".workspace-main")).toHaveCSS(
    "animation-name",
    "none",
  );
});
test("saved dark theme is applied before React loads, including auth; blocked storage is tolerated", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("crastaway-theme", "dark"),
  );
  await page.route("**/src/main.tsx", (route) => route.abort());
  await page.goto("/login");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.unroute("**/src/main.tsx");
  await mockServices(page);
  await page.reload();
  await expect(page.locator(".auth-form-wrap")).toHaveCSS(
    "background-color",
    "rgb(32, 36, 43)",
  );
  await page.screenshot({
    path: "test-results/theme-auth-dark.png",
    fullPage: true,
  });
  await page.evaluate(() => {
    Object.defineProperty(Storage.prototype, "setItem", {
      value: () => {
        throw new Error("blocked");
      },
    });
  });
  await page.getByRole("button", { name: "Dark mode", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});
