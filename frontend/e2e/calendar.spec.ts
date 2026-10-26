import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { mockServices, login } from "./fixtures";
import { addDays, weekday } from "../src/calendar-dates";

const today = new Date().toISOString().slice(0, 10);
const assignment = {
  id: "11111111-1111-4111-8111-111111111112",
  title: "Software engineering project",
  course: "CS4800",
  due: addDays(today, 3),
  hours: 4,
  difficulty: 3,
  weight: 25,
  progress: 0,
};
async function mockCalendar(page: Page) {
  await mockServices(page, [assignment]);
  let preferences = {
    timezone: "UTC",
    bedtime: "23:00",
    wakeTime: "07:00",
    windows: [{ days: [1, 2, 3, 4, 5, 6, 7], start: "09:00", end: "21:00" }],
    protectedTime: [],
    maxDailyMinutes: 180,
    sessionMinutes: 45,
    breakMinutes: 10,
    breakEvery: 1,
    bufferMinutes: 5,
  };
  const events: any[] = [],
    sessions: any[] = [];
  let proposal: any = null,
    accepted = 0;
  const draft = {
    assignment_id: assignment.id,
    title: assignment.title,
    starts_at: addDays(today, 1) + "T12:00:00Z",
    ends_at: addDays(today, 1) + "T12:45:00Z",
    reason: "Due soon; fits your study window.",
  };
  await page.route("**/api/calendar**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname,
      method = req.method();
    expect(req.headers().authorization).toMatch(/^Bearer /);
    if (path.endsWith("/status"))
      return route.fulfill({ json: { enabled: true } });
    if (path.endsWith("/preferences")) {
      preferences = req.postDataJSON();
      return route.fulfill({ json: preferences });
    }
    if (path.endsWith("/proposals") && method === "POST") {
      proposal = {
        id: "preview-1",
        expires_at: new Date(Date.now() + 900000).toISOString(),
        data: {
          from: today,
          to: addDays(today, 6),
          timezone: "UTC",
          sessions: [draft],
          totalMinutes: 45,
          coveredAssignments: 1,
          warnings: ["Some work cannot fit."],
          unscheduled: [
            {
              assignmentId: assignment.id,
              title: assignment.title,
              minutes: 195,
              reason: "Not enough available time.",
            },
          ],
        },
      };
      return route.fulfill({ json: proposal });
    }
    if (path.endsWith("/accept")) {
      accepted++;
      sessions.push({ ...draft, id: "session-1", status: "planned" });
      proposal = null;
      return route.fulfill({ json: { accepted: true } });
    }
    if (path.includes("/proposals/") && method === "DELETE") {
      proposal = null;
      return route.fulfill({ json: { deleted: true } });
    }
    if (path.includes("/sessions/")) {
      sessions[0].status = req.postDataJSON().status;
      return route.fulfill({ json: { status: sessions[0].status } });
    }
    if (path.endsWith("/events") && method === "POST") {
      const e = { id: "event-1", data: req.postDataJSON() };
      events.push(e);
      return route.fulfill({ json: e });
    }
    if (path.includes("/events/")) {
      const occurrence = url.searchParams.get("occurrence");
      if (occurrence)
        events[0].data.exceptions = {
          ...events[0].data.exceptions,
          [occurrence]: method === "DELETE" ? null : req.postDataJSON(),
        };
      else if (method === "DELETE") events.splice(0);
      else
        events[0].data = {
          ...req.postDataJSON(),
          exceptions: events[0].data.exceptions,
        };
      return route.fulfill({ json: { saved: true } });
    }
    const occurrences: any[] = [];
    for (
      let date = addDays(url.searchParams.get("from")!, -1);
      date <= url.searchParams.get("to")!;
      date = addDays(date, 1)
    )
      for (const e of events) {
        if (
          date < e.data.date ||
          (e.data.repeatDays.length
            ? !e.data.repeatDays.includes(weekday(date) + 1)
            : date !== e.data.date)
        )
          continue;
        const item = e.data.exceptions?.[date];
        if (item === null) continue;
        const v = item || e.data;
        occurrences.push({
          id: e.id,
          occurrence: date,
          title: v.title,
          category: v.category,
          start: Date.parse(date + "T" + v.start + "Z"),
          end: Date.parse(date + "T" + v.end + "Z"),
        });
      }
    return route.fulfill({
      json: {
        preferences,
        events,
        occurrences,
        sessions,
        proposal,
        assignments: [assignment],
      },
    });
  });
  return { accepted: () => accepted, events, sessions };
}
test("calendar commitments, occurrence edits, availability and explicit schedule approval persist across reload", async ({
  page,
}) => {
  const state = await mockCalendar(page);
  await login(page);
  await page.getByRole("link", { name: "Calendar", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your calendar" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add Event", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Event title").fill("Campus lecture");
  await dialog.getByLabel("Date", { exact: true }).fill(today);
  for (const name of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])
    await dialog.getByLabel(name, { exact: true }).check();
  await dialog.getByRole("button", { name: "Save Event" }).click();
  await expect(dialog).not.toBeVisible();
  await page
    .getByRole("button", { name: /Manual · classes Campus lecture/ })
    .first()
    .click();
  await expect(dialog.getByLabel("Edit scope")).toHaveValue("occurrence");
  await dialog.getByLabel("Event title").fill("Lecture room changed");
  await dialog.getByRole("button", { name: "Save Event" }).click();
  await expect(
    page.getByRole("button", { name: /Lecture room changed/ }),
  ).toBeVisible();
  expect(state.events[0].data.title).toBe("Campus lecture");
  await page
    .getByRole("button", { name: "My Availability", exact: true })
    .click();
  await dialog.getByLabel("Time zone", { exact: true }).fill("UTC");
  await dialog.getByLabel("Daily study limit (minutes)").fill("120");
  await dialog.getByRole("button", { name: "Save Availability" }).click();
  await expect(page.getByText(/2 hr daily limit/)).toBeVisible();
  await page.getByRole("button", { name: "Generate My Week" }).click();
  const preview = page.getByRole("region", { name: "Schedule preview" });
  await expect(preview).toBeVisible();
  await expect(
    preview.getByText("Unscheduled work", { exact: true }),
  ).toBeVisible();
  expect(state.accepted()).toBe(0);
  await page.reload();
  await expect(preview).toBeVisible();
  await page.getByRole("button", { name: "Cancel Preview" }).click();
  await expect(preview).not.toBeVisible();
  expect(state.sessions).toHaveLength(0);
  await page.getByRole("button", { name: "Generate My Week" }).click();
  await page.getByRole("button", { name: "Accept Schedule" }).click();
  await expect(preview).not.toBeVisible();
  expect(state.accepted()).toBe(1);
  await page.getByRole("button", { name: "Month", exact: true }).click();
  await expect(
    page.getByRole("button", {
      name: /Accepted study · planned Software engineering/,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: /Accepted study · planned Software engineering/,
    })
    .click();
  page.once("dialog", (d) => d.accept());
  await dialog.getByRole("button", { name: "Cancel Session" }).click();
  await expect(dialog).not.toBeVisible();
  expect(state.sessions[0].status).toBe("canceled");
});
test("calendar supports mobile agenda, keyboard dialogs, retry, and stale preview errors", async ({
  page,
}) => {
  await mockCalendar(page);
  await login(page);
  await page.goto("/calendar");
  await page.getByRole("button", { name: "Generate My Week" }).click();
  await page.route("**/api/calendar/proposals/*/accept", (route) =>
    route.fulfill({
      status: 409,
      json: { error: "Your calendar changed. Generate a fresh preview." },
    }),
  );
  await page.getByRole("button", { name: "Accept Schedule" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Generate a fresh preview",
  );
  await expect(
    page.getByRole("region", { name: "Schedule preview" }),
  ).toBeVisible();
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.getByRole("button", { name: "Month", exact: true }).click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/calendar-${viewport.width}.png`,
      fullPage: true,
    });
  }
  await page.getByRole("button", { name: "Day", exact: true }).click();
  await page.getByRole("button", { name: "Next dates" }).click();
  await page.getByRole("button", { name: "Previous dates" }).click();
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await page.getByRole("button", { name: "Add Event", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
});
