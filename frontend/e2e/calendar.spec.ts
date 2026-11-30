import { test, expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { mockServices, login } from "./fixtures";
import { addDays, weekday } from "../src/calendar-dates";

// Allow subpixel layout rounding, but reject even a one-pixel positioning error.
async function expectTimelinePixels(
  locator: Locator,
  property: "top" | "height",
  expected: number,
) {
  await expect
    .poll(
      async () => {
        const actual = await locator.evaluate(
          (element, name) =>
            Number.parseFloat(getComputedStyle(element).getPropertyValue(name)),
          property,
        );
        return Math.abs(actual - expected);
      },
      { message: property + " should be within 0.25px of " + expected + "px" },
    )
    .toBeLessThanOrEqual(0.25);
}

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
    if (path.endsWith("/recovery"))
      return route.fulfill({
        json: {
          from: today,
          to: addDays(today, 6),
          summary: {
            remainingMinutes: 240,
            availableMinutes: 120,
            newCapacityMinutes: 120,
            missedCount: 1,
            conflictCount: 1,
            overdueCount: 0,
            unscheduledMinutes: 120,
          },
          warnings: ["A missed session needs a new plan."],
        },
      });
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
      if (req.postDataJSON().mode === "recovery") {
        const before = sessions.find((s) => s.status === "planned");
        const after = {
          ...draft,
          starts_at: addDays(today, 1) + "T14:00:00Z",
          ends_at: addDays(today, 1) + "T14:45:00Z",
        };
        Object.assign(proposal.data, {
          mode: "recovery",
          sessions: [after],
          cancelIds: before ? [before.id] : [],
          summary: {
            remainingMinutes: 240,
            availableMinutes: 120,
            newCapacityMinutes: 120,
            missedCount: 1,
            conflictCount: 1,
            overdueCount: 0,
            unscheduledMinutes: 195,
          },
          changes: {
            added: before ? [] : [after],
            removed: [],
            moved: before ? [{ before, after }] : [],
            unchanged: 0,
          },
          priorities: [],
        });
      }
      return route.fulfill({ json: proposal });
    }
    if (path.endsWith("/accept")) {
      accepted++;
      for (const id of proposal?.data.cancelIds || []) {
        const old = sessions.find((s) => s.id === id);
        if (old) old.status = "canceled";
      }
      sessions.push(
        ...proposal.data.sessions.map((s: any, i: number) => ({
          ...s,
          id: `session-${accepted}-${i}`,
          status: "planned",
        })),
      );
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

test("Recovery Mode is reachable from dashboard and requires review before replacing accepted sessions", async ({
  page,
}) => {
  const state = await mockCalendar(page);
  await login(page);
  await page
    .getByRole("link", { name: "I'm Falling Behind", exact: true })
    .click();
  const panel = page.getByRole("region", {
    name: "Recovery Mode",
    exact: true,
  });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("4 hr");
  await expect(panel).toContainText("2 hr");
  await panel.getByRole("button", { name: "Keep Current Schedule" }).click();
  await expect(panel).not.toBeVisible();
  await page.getByRole("button", { name: "Generate My Week" }).click();
  await page.getByRole("button", { name: "Accept Schedule" }).click();
  expect(state.accepted()).toBe(1);
  const original = state.sessions[0];
  await page
    .getByRole("button", { name: "I'm Falling Behind", exact: true })
    .click();
  await panel.getByRole("button", { name: "Preview Recovery Plan" }).click();
  const preview = page.getByRole("region", { name: "Schedule preview" });
  await expect(
    preview.getByText("Rescheduled (1)", { exact: true }),
  ).toBeVisible();
  await expect(preview.getByText(/Before:/)).toBeVisible();
  await expect(preview.getByText(/After:/)).toBeVisible();
  await page.screenshot({
    path: "test-results/recovery-preview.png",
    fullPage: true,
    animations: "disabled",
  });
  expect(original.status).toBe("planned");
  await preview.getByRole("button", { name: "Keep Current Schedule" }).click();
  expect(original.status).toBe("planned");
  await page
    .getByRole("button", { name: "I'm Falling Behind", exact: true })
    .click();
  await panel.getByRole("button", { name: "Preview Recovery Plan" }).click();
  await page.reload();
  await expect(
    preview.getByRole("button", { name: "Apply Recovery Plan" }),
  ).toBeVisible();
  await preview.getByRole("button", { name: "Apply Recovery Plan" }).click();
  await expect(preview).not.toBeVisible();
  expect(original.status).toBe("canceled");
  expect(state.sessions.filter((s) => s.status === "planned")).toHaveLength(1);
  expect(state.accepted()).toBe(2);
});

test("time grid supports keyboard creation, proportional blocks, saved edits, failure recovery and mobile dark mode", async ({
  page,
}) => {
  const state = await mockCalendar(page);
  await login(page);
  await page.goto("/calendar");
  const headings = page.locator(".time-heading strong");
  await expect(headings.first()).toContainText("Sun");
  await expect(headings.last()).toContainText("Sat");
  await page.getByRole("button", { name: "Day", exact: true }).click();
  const slot = page.getByRole("button", {
    name: "Add event " + today + " at 09:00",
    exact: true,
  });
  await slot.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Start time")).toHaveValue("09:15");
  await expect(dialog.getByLabel("Date", { exact: true })).toHaveValue(today);
  await dialog.getByLabel("Event title").fill("Design review");
  await dialog.getByLabel("Category").selectOption("work");
  await dialog.getByRole("button", { name: "Save Event" }).click();
  await expect(dialog).not.toBeVisible();
  const block = page.getByRole("button", {
    name: /Manual · work Design review/,
  });
  await expectTimelinePixels(block, "top", 388.5);
  await expectTimelinePixels(block, "height", 42);
  await expect(block).toHaveClass(/tone-work/);
  await page.reload();
  await page.getByRole("button", { name: "Day", exact: true }).click();
  await block.click();
  await dialog.getByLabel("Start time").fill("11:00");
  await dialog.getByLabel("End time").fill("12:30");
  await page.route("**/api/calendar/events/event-1", (route) =>
    route.fulfill({ status: 500, json: { error: "Could not save event." } }),
  );
  await dialog.getByRole("button", { name: "Save Event" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Could not save");
  expect(state.events[0].data.start).toBe("09:15");
  await page.unroute("**/api/calendar/events/event-1");
  await dialog.getByRole("button", { name: "Save Event" }).click();
  await expect(dialog).not.toBeVisible();
  await expectTimelinePixels(block, "top", 462);
  await expectTimelinePixels(block, "height", 63);
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(block).toHaveCSS("background-color", "rgb(66, 53, 39)");
  await block.scrollIntoViewIfNeeded();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/time-grid-day-dark-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Week", exact: true }).click();
  expect(
    await page
      .locator(".time-grid-scroll")
      .evaluate((e) => e.scrollWidth > e.clientWidth),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await block.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "test-results/time-grid-week-dark.png",
    fullPage: true,
  });
  await block.click();
  page.once("dialog", (d) => d.accept());
  await dialog.getByRole("button", { name: "Delete event" }).click();
  await expect(block).toHaveCount(0);
});

test("density scales both timelines, persists, and keeps scroll stable during edits", async ({
  page,
}) => {
  const referenceTime = new Date(today + "T09:20:00Z");
  const referenceMinutes =
    referenceTime.getUTCHours() * 60 + referenceTime.getUTCMinutes();
  // Install first so runFor can exercise timer callbacks later. Do not pause:
  // initialization needs timers, but indicator assertions need a fixed Date.now.
  await page.clock.install({ time: referenceTime });
  await page.clock.setFixedTime(referenceTime);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const state = await mockCalendar(page);
  state.events.push(
    {
      id: "event-1",
      data: {
        title: "Short review with a long descriptive title",
        category: "work",
        date: today,
        start: "09:15",
        end: "09:30",
        repeatDays: [],
        until: null,
      },
    },
    {
      id: "event-2",
      data: {
        title: "Overlapping work",
        category: "work",
        date: today,
        start: "09:00",
        end: "10:00",
        repeatDays: [],
        until: null,
      },
    },
  );
  await login(page);
  await page.goto("/calendar");
  const density = page.getByRole("combobox", { name: "Calendar density" });
  const block = page.getByRole("button", {
    name: /Manual · work Short review/,
  });
  const scroll = page.locator(".time-grid-scroll");
  await expect(density).toHaveValue("Compact");
  for (const view of ["Day", "Week"]) {
    await page.getByRole("button", { name: view, exact: true }).click();
    for (const [name, pixels] of [
      ["Compact", 42],
      ["Comfortable", 60],
      ["Spacious", 78],
    ] as const) {
      await density.selectOption(name);
      await expectTimelinePixels(block, "top", 9.25 * pixels);
      await expectTimelinePixels(block, "height", pixels / 4);
      await expectTimelinePixels(
        page.getByRole("button", {
          name: "Add event " + today + " at 09:15",
          exact: true,
        }),
        "height",
        pixels / 4,
      );
      await expectTimelinePixels(
        page.locator(".time-now"),
        "top",
        (referenceMinutes / 60) * pixels,
      );
      expect(
        await block.evaluate(
          (e) =>
            e.getBoundingClientRect().width <
            e.parentElement!.getBoundingClientRect().width * 0.6,
        ),
      ).toBe(true);
      expect(
        await page
          .locator(".time-day")
          .first()
          .evaluate((e) => getComputedStyle(e).backgroundImage),
      ).toContain(pixels + "px");
    }
  }
  await page.reload();
  await expect(density).toHaveValue("Spacious");
  await page.getByRole("button", { name: "Day", exact: true }).click();
  await scroll.evaluate((e) => {
    e.scrollTop = 500;
  });
  await block.click();
  const before = await scroll.evaluate((e) => e.scrollTop);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Event title")).toHaveValue(
    "Short review with a long descriptive title",
  );
  await dialog.getByLabel("Event title").fill("Updated review");
  await dialog.getByRole("button", { name: "Save Event" }).click();
  await expect(dialog).not.toBeVisible();
  await expect.poll(() => scroll.evaluate((e) => e.scrollTop)).toBe(before);
  await page.clock.setFixedTime(new Date(referenceTime.getTime() + 60000));
  await page.clock.runFor(60000);
  await expectTimelinePixels(
    page.locator(".time-now"),
    "top",
    ((referenceMinutes + 1) / 60) * 78,
  );
  await expect.poll(() => scroll.evaluate((e) => e.scrollTop)).toBe(before);
  await page.getByRole("button", { name: "Month", exact: true }).click();
  await expect(density).toHaveCount(0);
  await page.getByRole("button", { name: "Day", exact: true }).click();
  await density.selectOption("Compact");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
