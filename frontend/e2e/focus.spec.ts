import { test, expect } from "@playwright/test";
import { mockServices, login } from "./fixtures";
test("neutral dashboard opens a recorded focus session, survives reload and finishes through the existing API", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-11-02T12:00:00Z") });
  const a = {
    id: "11111111-1111-4111-8111-111111111112",
    title: "Project outline",
    course: "CS4800",
    due: "2026-11-04",
    hours: 2,
    difficulty: 3,
    weight: 30,
    progress: 0,
  };
  await mockServices(page, [a]);
  const session = {
    id: "11111111-1111-4111-8111-111111111114",
    assignment_id: a.id,
    title: a.title,
    starts_at: "2026-11-02T11:45:00Z",
    ends_at: "2026-11-02T12:30:00Z",
    actual_start: "2026-11-02T11:55:00Z",
    status: "active",
    reason: "Original accepted plan",
  };
  let finishes = 0;
  await page.route("**/api/calendar**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/status"))
      return route.fulfill({ json: { enabled: true } });
    if (path.includes("/sessions/")) {
      expect(route.request().postDataJSON()).toEqual({ status: "completed" });
      finishes++;
      session.status = "completed";
      return route.fulfill({ json: { status: "completed" } });
    }
    if (path.endsWith("/adaptive"))
      return route.fulfill({
        json: {
          target: { sessionId: session.id },
          title: a.title,
          futureMinutes: 0,
          futureSessionCount: 0,
          timing: null,
          recommendation: null,
          canStart: false,
          startReason: "No new block fits.",
        },
      });
    if (path.endsWith("/recovery"))
      return route.fulfill({
        json: {
          summary: {
            remainingMinutes: 120,
            availableMinutes: 0,
            missedCount: 0,
            conflictCount: 0,
            overdueCount: 0,
            unscheduledMinutes: 0,
          },
          warnings: [],
        },
      });
    return route.fulfill({
      json: {
        preferences: { timezone: "UTC", maxDailyMinutes: 180 },
        events: [],
        occurrences: [],
        sessions: [session],
        assignments: [a],
        proposal: null,
      },
    });
  });
  await login(page);
  await page.getByRole("button", { name: "Dark mode", exact: true }).click();
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(17, 19, 24)",
  );
  await expect(page.locator(".workspace-sidebar")).toHaveCSS(
    "background-color",
    "rgb(24, 27, 32)",
  );
  await expect(page.locator(".focus-card")).toHaveCSS(
    "background-color",
    "rgb(32, 36, 43)",
  );
  await expect(page.getByText("UP NEXT", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Upcoming deadlines" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Today's scheduled study" }),
  ).toContainText("In progress");
  await expect(page.locator(".dashboard-summary")).not.toHaveAttribute(
    "open",
    "",
  );
  await page.screenshot({
    path: "test-results/neutral-dashboard-dark.png",
    fullPage: true,
  });
  await page.getByRole("link", { name: "Start working →" }).click();
  await expect(page.getByRole("timer")).toContainText("05:");
  expect(finishes).toBe(0);
  await page.clock.runFor(60000);
  await expect(page.getByRole("timer")).toContainText("06:");
  await page.reload();
  await expect(page.getByRole("timer")).toContainText("06:");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/focus-dark-mobile.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Finish Session", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Your time, your choice" }),
  ).toBeVisible();
  expect(finishes).toBe(1);
  expect(a.progress).toBe(0);
});
