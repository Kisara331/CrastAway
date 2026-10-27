import { adaptivePlan, adaptiveAnalysis } from "../../backend/src/adaptive.js";
import { defaultPreferences } from "../../backend/src/calendar-model.js";
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { mockServices, login } from "./fixtures";
import { addDays } from "../src/calendar-dates";

const today = new Date().toISOString().slice(0, 10);
async function services(page: Page, completed = false) {
  const done = {
    id: "11111111-1111-4111-8111-111111111112",
    title: "Finished project",
    course: "CS4800",
    due: addDays(today, 2),
    hours: 3,
    difficulty: 3,
    weight: 40,
    progress: completed ? 100 : 0,
  };
  const next = {
    ...done,
    id: "11111111-1111-4111-8111-111111111113",
    title: "Next report",
    progress: 0,
  };
  const records = [done, next];
  await mockServices(page, records);
  const state = {
    ready: false,
    accepted: 0,
    proposal: null as any,
    stale: false,
  };
  const future = {
    id: "11111111-1111-4111-8111-111111111114",
    assignment_id: done.id,
    title: done.title,
    starts_at: addDays(today, 1) + "T14:00:00Z",
    ends_at: addDays(today, 1) + "T14:45:00Z",
    status: "planned",
    reason: "Original plan",
  };
  const active = {
    ...future,
    id: "11111111-1111-4111-8111-111111111115",
    starts_at: new Date(Date.now() - 45 * 60000).toISOString(),
    ends_at: new Date(Date.now() + 45 * 60000).toISOString(),
    status: "active",
    actual_start: new Date(Date.now() - 45 * 60000).toISOString(),
    actual_end: null as string | null,
  };
  const sessions: any[] = [future, active];
  const preferences = {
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
  const draft = {
    assignment_id: next.id,
    title: next.title,
    starts_at: new Date(Date.now() + 5 * 60000).toISOString(),
    ends_at: new Date(Date.now() + 35 * 60000).toISOString(),
    reason:
      "Due soon; 120 minutes unreserved. Fits your availability and daily limit.",
  };
  await page.route("**/api/assignments**", async (route) => {
    const req = route.request();
    if (req.method() === "PUT") {
      const incoming = req.postDataJSON();
      Object.assign(
        records.find((a) => a.id === incoming.id)!,
        incoming,
      );
      return route.fulfill({ json: incoming });
    }
    return route.fulfill({ json: records });
  });
  await page.route("**/api/calendar**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    expect(req.headers().authorization).toMatch(/^Bearer /);
    if (path.endsWith("/status"))
      return route.fulfill({ json: { enabled: true } });
    if (path.endsWith("/adaptive")) {
      const target = url.searchParams.has("sessionId")
        ? { sessionId: active.id }
        : { assignmentId: done.id };
      const timing =
        "sessionId" in target
          ? {
              actualStart: active.actual_start,
              actualEnd: active.actual_end,
              elapsedMinutes: 45,
              unusedMinutes: 45,
              remainingMinutes: 35,
              endsAt: active.ends_at,
            }
          : null;
      const obsolete =
        done.progress === 100
          ? sessions.filter((s) => s.id === future.id && s.status === "planned")
          : [];
      return route.fulfill({
        json: {
          target,
          title: done.title,
          futureMinutes: obsolete.length * 45,
          futureSessionCount: obsolete.length,
          timing,
          recommendation: draft,
          canStart: state.ready,
          readyAt: draft.starts_at,
          startReason: state.ready
            ? "A session fits now. Review and confirm before starting."
            : "Take your required break, then refresh this suggestion.",
        },
      });
    }
    if (path.endsWith("/proposals") && req.method() === "POST") {
      const body = req.postDataJSON(),
        obsolete =
          done.progress === 100
            ? sessions.filter(
                (s) => s.id === future.id && s.status === "planned",
              )
            : [];
      const additions = body.action === "free" ? [] : [draft];
      state.proposal = {
        id: "11111111-1111-4111-8111-111111111116",
        expires_at: new Date(Date.now() + 900000).toISOString(),
        data: {
          mode: "adaptive",
          action: body.action,
          target: body.target,
          from: today,
          to: addDays(today, 6),
          timezone: "UTC",
          sessions: additions,
          cancelIds: obsolete.map((s) => s.id),
          changes: {
            added: additions,
            removed: obsolete,
            moved: [],
            unchanged: 0,
          },
          completion: {
            title: done.title,
            futureMinutes: obsolete.length * 45,
            futureSessionCount: obsolete.length,
            timing: null,
          },
          totalMinutes: additions.length * 30,
          coveredAssignments: additions.length,
          warnings: [],
          unscheduled: [],
        },
      };
      return route.fulfill({ json: state.proposal });
    }
    if (path.endsWith("/accept")) {
      if (state.stale)
        return route.fulfill({
          status: 409,
          json: {
            error: "Your available time changed. Refresh and review again.",
          },
        });
      state.accepted++;
      for (const id of state.proposal.data.cancelIds) {
        const old = sessions.find((s) => s.id === id);
        if (old) old.status = "canceled";
      }
      for (const s of state.proposal.data.sessions)
        sessions.push({
          ...s,
          id: "new-session",
          status: state.proposal.data.action === "start" ? "active" : "planned",
        });
      state.proposal = null;
      return route.fulfill({ json: { accepted: true } });
    }
    if (path.includes("/proposals/") && req.method() === "DELETE") {
      state.proposal = null;
      return route.fulfill({ json: { deleted: true } });
    }
    if (path.includes("/sessions/") && req.method() === "PUT") {
      active.status = req.postDataJSON().status;
      if (active.status === "completed")
        active.actual_end = new Date().toISOString();
      return route.fulfill({ json: { status: active.status } });
    }
    if (path.endsWith("/recovery"))
      return route.fulfill({
        json: {
          from: today,
          to: addDays(today, 6),
          summary: {
            remainingMinutes: 120,
            availableMinutes: 90,
            newCapacityMinutes: 90,
            missedCount: 1,
            conflictCount: 0,
            overdueCount: 0,
            unscheduledMinutes: 30,
          },
          warnings: [],
        },
      });
    return route.fulfill({
      json: {
        preferences,
        events: [],
        occurrences: [],
        assignments: records,
        sessions,
        proposal: state.proposal,
      },
    });
  });
  return { state, done, next, future, active, sessions };
}
test("assignment completion offers all three choices, distinguishes future time, and free-time removal requires approval", async ({
  page,
}) => {
  const c = await services(page);
  await login(page);
  await page
    .locator("article")
    .filter({
      has: page.getByRole("heading", { name: "Finished project", exact: true }),
    })
    .getByRole("button", { name: "Mark complete" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Your time, your choice" });
  await expect(dialog).toContainText("45 min");
  await expect(dialog).toContainText("No immediate time savings are claimed");
  await expect(
    dialog.getByRole("button", { name: "Start Suggested Assignment" }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("button", { name: "Reorganize My Schedule" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Keep My Free Time" }).click();
  await expect(
    dialog.getByRole("region", { name: "Before and after schedule" }),
  ).toBeVisible();
  expect(c.future.status).toBe("planned");
  expect(c.state.accepted).toBe(0);
  await dialog.getByRole("button", { name: "Keep Current Schedule" }).click();
  expect(c.future.status).toBe("planned");
  await page.getByRole("link", { name: "Calendar", exact: true }).click();
  await page.getByRole("button", { name: "Month", exact: true }).click();
  await page
    .getByRole("button", { name: /Accepted study · planned Finished project/ })
    .click();
  await page.getByRole("button", { name: "Review Freed Study Time" }).click();
  await dialog.getByRole("button", { name: "Keep My Free Time" }).click();
  await dialog.getByRole("button", { name: "Confirm Free Time" }).click();
  await expect(dialog).not.toBeVisible();
  expect(c.future.status).toBe("canceled");
  expect(c.done.progress).toBe(100);
  expect(c.next.progress).toBe(0);
});
test("verified session finish offers a replacement after the break; stale start does not apply and confirmation starts once", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("crastaway-theme", "dark"),
  );
  await page.emulateMedia({ colorScheme: "dark" });
  const c = await services(page, true);
  await login(page);
  await page.goto("/calendar");
  await page
    .getByRole("button", { name: /Accepted study · active Finished project/ })
    .click();
  await page.getByRole("button", { name: "Finish Session" }).click();
  const dialog = page.getByRole("dialog", { name: "Your time, your choice" });
  await expect(dialog).toContainText("recorded session lasted 45 min");
  await expect(
    dialog.getByRole("button", { name: "Start Suggested Assignment" }),
  ).toBeDisabled();
  c.state.ready = true;
  await dialog.getByRole("button", { name: "Refresh Suggestion" }).click();
  await dialog
    .getByRole("button", { name: "Start Suggested Assignment" })
    .click();
  expect(c.state.accepted).toBe(0);
  c.state.stale = true;
  await dialog.getByRole("button", { name: "Confirm and Start" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "available time changed",
  );
  expect(c.state.accepted).toBe(0);
  c.state.stale = false;
  await dialog.getByRole("button", { name: "Confirm and Start" }).click();
  await expect(dialog).not.toBeVisible();
  expect(c.state.accepted).toBe(1);
  expect(c.sessions.find((s) => s.id === "new-session").status).toBe("active");
  expect(c.active.status).toBe("completed");
  expect(c.next.progress).toBe(0);
});
test("reorganization preview survives refresh, works on mobile, and missed sessions still open Recovery Mode", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const c = await services(page, true);
  await login(page);
  await page.goto("/calendar");
  await page.getByRole("button", { name: "Month", exact: true }).click();
  await page
    .getByRole("button", { name: /Accepted study · planned Finished project/ })
    .click();
  await page.getByRole("button", { name: "Review Freed Study Time" }).click();
  const dialog = page.getByRole("dialog", { name: "Your time, your choice" });
  await expect(dialog).toHaveCSS("background-color", "rgb(32, 36, 43)");
  await dialog.getByRole("button", { name: "Reorganize My Schedule" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/adaptive-mobile.png",
    animations: "disabled",
  });
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.reload();
  const preview = page.getByRole("region", { name: "Schedule preview" });
  await expect(
    preview.getByRole("region", { name: "Before and after schedule" }),
  ).toBeVisible();
  await preview.getByRole("button", { name: "Apply Revised Schedule" }).click();
  expect(c.state.accepted).toBe(1);
  await page
    .getByRole("button", { name: /Accepted study · active Finished project/ })
    .click();
  await page.getByRole("button", { name: "Mark Unfinished" }).click();
  await expect(
    page.getByRole("region", { name: "Recovery Mode", exact: true }),
  ).toBeVisible();
  expect(c.next.progress).toBe(0);
});

test("Get Ahead shows real Thursday/Friday to Tuesday moves for fully allocated work and waits for explicit approval", async ({
  page,
}) => {
  const now = Date.parse("2026-11-02T08:00:00Z");
  await page.clock.install({ time: new Date(now) });
  await page.emulateMedia({ colorScheme: "dark" });
  const done = {
    id: "11111111-1111-4111-8111-111111111120",
    title: "Emergency assignment",
    course: "CS4800",
    due: "2026-11-03",
    hours: 8,
    difficulty: 5,
    weight: 60,
    progress: 0,
  };
  const project = {
    ...done,
    id: "11111111-1111-4111-8111-111111111121",
    title: "Project",
    due: "2026-11-05",
    hours: 2,
  };
  const homework = {
    ...done,
    id: "11111111-1111-4111-8111-111111111122",
    title: "Homework",
    due: "2026-11-06",
    hours: 1,
  };
  const records = [done, project, homework];
  await mockServices(page, records);
  let counter = 0;
  const block = (a: typeof done, date: string, hour: number) => ({
    id: "session-" + counter++,
    assignment_id: a.id,
    title: a.title,
    starts_at: date + "T" + String(hour).padStart(2, "0") + ":00:00Z",
    ends_at: date + "T" + String(hour + 1).padStart(2, "0") + ":00:00Z",
    status: "planned",
    reason: "Accepted study",
  });
  let sessions = [
    ...Array.from({ length: 8 }, (_, i) => block(done, "2026-11-03", 9 + i)),
    block(project, "2026-11-05", 9),
    block(project, "2026-11-05", 11),
    block(homework, "2026-11-06", 9),
  ];
  const preferences = {
    ...defaultPreferences(),
    sessionMinutes: 60,
    maxDailyMinutes: 180,
  };
  let proposal: any = null,
    accepted = 0;
  const context = () => ({
    preferences,
    assignments: records,
    sessions,
    events: [],
  });
  await page.route("**/api/assignments**", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      Object.assign(
        records.find((a) => a.id === body.id)!,
        body,
      );
      return route.fulfill({ json: body });
    }
    return route.fulfill({ json: records });
  });
  await page.route("**/api/calendar**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (path.endsWith("/status"))
      return route.fulfill({ json: { enabled: true } });
    if (path.endsWith("/adaptive"))
      return route.fulfill({
        json: adaptiveAnalysis(context(), { assignmentId: done.id }, now),
      });
    if (path.endsWith("/proposals") && req.method() === "POST") {
      proposal = {
        id: "proposal",
        expires_at: "2026-11-02T08:15:00Z",
        data: adaptivePlan(
          context(),
          { assignmentId: done.id },
          req.postDataJSON().action,
          now,
        ),
      };
      return route.fulfill({ json: proposal });
    }
    if (path.endsWith("/accept")) {
      accepted++;
      sessions = [
        ...sessions.filter((s) => !proposal.data.cancelIds.includes(s.id)),
        ...proposal.data.sessions.map((s: any, i: number) => ({
          ...s,
          id: "new-" + i,
          status: "planned",
        })),
      ];
      proposal = null;
      return route.fulfill({ json: { accepted: true } });
    }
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
    return route.fulfill({ json: { ...context(), occurrences: [], proposal } });
  });
  await login(page);
  await page
    .locator("article.assignment-card")
    .filter({ hasText: "Emergency assignment" })
    .getByRole("button", { name: "Mark complete" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Your time, your choice" });
  await dialog.getByRole("button", { name: "Reorganize My Schedule" }).click();
  const moves = dialog.getByRole("region", { name: "Sessions moving earlier" });
  await expect(moves).toBeVisible();
  await expect(moves).toContainText("Thu, Nov 5");
  await expect(moves).toContainText("Fri, Nov 6");
  await expect(moves).toContainText("Tue, Nov 3");
  await expect(
    moves.getByText("1 hr · same study time", { exact: true }),
  ).toHaveCount(3);
  expect(proposal.data.changes.added).toHaveLength(0);
  expect(accepted).toBe(0);
  expect(
    sessions
      .filter((s) => s.assignment_id !== done.id)
      .every(
        (s) =>
          s.starts_at.startsWith("2026-11-05") ||
          s.starts_at.startsWith("2026-11-06"),
      ),
  ).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/get-ahead-tuesday-mobile.png",
    fullPage: true,
  });
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.goto("/calendar");
  await page.reload();
  const preview = page.getByRole("region", { name: "Schedule preview" });
  await expect(
    preview.getByRole("region", { name: "Sessions moving earlier" }),
  ).toContainText("Tue, Nov 3");
  expect(accepted).toBe(0);
  await preview.getByRole("button", { name: "Apply Revised Schedule" }).click();
  await expect(preview).not.toBeVisible();
  expect(accepted).toBe(1);
  expect(sessions).toHaveLength(3);
  expect(sessions.every((s) => s.starts_at.startsWith("2026-11-03"))).toBe(
    true,
  );
});
