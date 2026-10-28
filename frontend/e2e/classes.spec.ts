import { test, expect } from "@playwright/test";
import { mockServices, login } from "./fixtures";
import type { Academics } from "../src/academics";
test("semesters, classes, explicit legacy linking, assignment moves and mobile dark calendar integration", async ({
  page,
}) => {
  const record = {
    id: "11111111-1111-4111-8111-111111111112",
    title: "Legacy homework",
    course: "Original course text",
    due: "2026-12-01",
    hours: 3,
    difficulty: 3,
    weight: 30,
    progress: 0,
    class_id: null as string | null,
  };
  await mockServices(page, [record]);
  await page.route("**/api/assignments**", async (route) => {
    if (route.request().method() === "PUT")
      Object.assign(record, route.request().postDataJSON());
    return route.fulfill({
      json: route.request().method() === "GET" ? [record] : record,
    });
  });
  const data: Academics = {
    semesters: [],
    classes: [],
    activeSemesterId: null,
  };
  let links = 0;
  await page.route("**/api/academic**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (path.endsWith("/status"))
      return route.fulfill({ json: { enabled: true } });
    if (req.method() === "GET") return route.fulfill({ json: data });
    const body = req.postDataJSON();
    if (path.endsWith("/active-semester")) {
      data.activeSemesterId = body.id;
      return route.fulfill({ json: { activeSemesterId: body.id } });
    }
    if (path.endsWith("/assignments")) {
      links++;
      record.class_id = path.split("/").at(-2)!;
      return route.fulfill({ json: { updated: 1 } });
    }
    const isSemester = path.includes("/semesters"),
      rows = isSemester ? data.semesters : data.classes;
    if (req.method() === "POST") {
      const saved = {
        ...body,
        id: isSemester
          ? "11111111-1111-4111-8111-111111111120"
          : "11111111-1111-4111-8111-111111111130",
      };
      rows.push(saved);
      return route.fulfill({ json: saved });
    }
    const id = path.split("/").at(-1),
      index = rows.findIndex((r) => r.id === id);
    rows[index] = { ...body, id };
    if (isSemester && body.archived) data.activeSemesterId = null;
    return route.fulfill({ json: rows[index] });
  });
  await page.route("**/api/calendar**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/status"))
      return route.fulfill({ json: { enabled: true } });
    if (path.endsWith("/recovery"))
      return route.fulfill({
        json: {
          summary: {
            missedCount: 0,
            conflictCount: 0,
            overdueCount: 0,
            remainingMinutes: 180,
            availableMinutes: 180,
            unscheduledMinutes: 0,
          },
          warnings: [],
        },
      });
    const c = data.classes[0],
      today = new Date().toISOString().slice(0, 10);
    return route.fulfill({
      json: {
        preferences: { timezone: "UTC" },
        events: [],
        sessions: [],
        assignments: [],
        proposal: null,
        occurrences: c
          ? [
              {
                id: c.id + ":0",
                classId: c.id,
                source: "class",
                category: "classes",
                color: c.color,
                title: c.code + " — " + c.name,
                occurrence: today,
                start: Date.parse(today + "T09:00Z"),
                end: Date.parse(today + "T10:15Z"),
              },
            ]
          : [],
      },
    });
  });
  await login(page);
  await page.getByRole("link", { name: "My Classes", exact: true }).click();
  await page.getByRole("button", { name: "Add semester", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Semester name").fill("Fall 2026");
  await dialog.getByLabel("Semester start").fill("2026-10-01");
  await dialog.getByLabel("Semester end").fill("2026-12-20");
  await dialog.getByRole("button", { name: "Save semester" }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole("button", { name: "Make active" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Active semester updated." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add class", exact: true }).click();
  dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Course name", { exact: true })
    .fill("Software Engineering");
  await dialog.getByLabel("Course code").fill("CS4800");
  await dialog.getByLabel("Meeting time zone").fill("UTC");
  await dialog.getByRole("button", { name: "Add weekly meeting" }).click();
  await dialog.getByLabel("Wed", { exact: true }).check();
  await dialog.getByLabel("Meeting 1 end").fill("10:15");
  await dialog.getByRole("button", { name: "Save class" }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole("button", { name: "View CS4800" }).click();
  await expect(
    page.getByRole("heading", { name: "Software Engineering", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Organize existing assignments" })
    .click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Review assignment links" }).click();
  expect(links).toBe(0);
  await dialog
    .getByRole("button", { name: "Confirm assignment links" })
    .click();
  await expect(dialog).not.toBeVisible();
  expect(links).toBe(1);
  expect(record.course).toBe("Original course text");
  await page
    .getByRole("button", { name: "Edit assignment", exact: true })
    .click();
  dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: /Class/ })).toHaveValue(
    data.classes[0].id,
  );
  await expect(dialog.getByLabel("Course", { exact: true })).toHaveValue(
    "Original course text",
  );
  await dialog.getByRole("combobox", { name: /Class/ }).selectOption("");
  await dialog.getByRole("button", { name: "Save assignment" }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole("button", { name: "Dark mode", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".class-card")).toHaveCSS(
    "background-color",
    "rgb(32, 36, 43)",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/classes-dark-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Edit class", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCSS(
    "background-color",
    "rgb(32, 36, 43)",
  );
  await page.screenshot({
    path: "test-results/class-form-dark-mobile.png",
    fullPage: true,
  });
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Calendar", exact: true }).click();
  await page
    .getByRole("button", { name: /My Classes · view class/ })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Software Engineering", exact: true }),
  ).toBeVisible();
  page.on("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: "Archive class", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Restore class", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Restore class", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Archive class", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Archive semester", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Restore semester", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Assignments", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Legacy homework" }),
  ).toBeVisible();
});
test("classes remain hidden when the feature is disabled", async ({ page }) => {
  await mockServices(page);
  await page.route("**/api/academic/status", (r) =>
    r.fulfill({ json: { enabled: false } }),
  );
  await login(page);
  await expect(page.getByRole("link", { name: "My Classes" })).toHaveCount(0);
  await page.goto("/classes");
  await expect(
    page.getByText("My Classes is not enabled on this service."),
  ).toBeVisible();
});
