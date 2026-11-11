import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

export const user = {
  id: "11111111-1111-4111-8111-111111111111",
  aud: "authenticated",
  role: "authenticated",
  email: "student@example.test",
  email_confirmed_at: "2026-10-19",
  app_metadata: {},
  user_metadata: { full_name: "Alex Student" },
  created_at: "2026-10-19",
};
export const token = (sessionId = user.id) =>
  [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
      "base64url",
    ),
    Buffer.from(
      JSON.stringify({
        sub: user.id,
        aud: "authenticated",
        role: "authenticated",
        exp: Math.floor(Date.now() / 1000) + 3600,
        iat: Math.floor(Date.now() / 1000),
        session_id: sessionId,
      }),
    ).toString("base64url"),
    "test-signature",
  ].join(".");

export async function mockServices(page: Page, initialRecords: any[] = []) {
  const calls: { path: string; body: any }[] = [];
  let records: any[] = initialRecords.map((record) => ({ ...record }));
  const subtasks: Record<string, any[]> = {};
  await page.route("https://auth.example.test/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = route.request().postDataJSON();
    calls.push({ path, body });
    if (path.endsWith("/token"))
      return route.fulfill({
        json: {
          access_token: token(),
          refresh_token: "test-refresh",
          token_type: "bearer",
          expires_in: 3600,
          user,
        },
      });
    if (path.endsWith("/user")) return route.fulfill({ json: user });
    if (path.endsWith("/signup"))
      return route.fulfill({ json: { ...user, email_confirmed_at: null } });
    return route.fulfill({ json: {} });
  });
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    expect(req.headers().authorization).toMatch(/^Bearer /);
    const path = new URL(req.url()).pathname;
    if (path === "/api/calendar/status")
      return route.fulfill({ json: { enabled: false } });
    if (path.endsWith("/subtasks")) {
      if (req.method() === "PUT") subtasks[path] = req.postDataJSON();
      return route.fulfill({ json: subtasks[path] || [] });
    }
    if (path === "/api/planner/status")
      return route.fulfill({ json: { available: true } });
    if (path === "/api/planner") {
      const body = req.postDataJSON();
      return route.fulfill({
        json: {
          source: "ai",
          operation: body.operation,
          result:
            body.operation === "breakdown"
              ? {
                  tasks: [
                    { title: "Create an outline", minutes: 15, done: false },
                  ],
                  advice: "Review your outline",
                }
              : {
                  summary: "Start with your essay",
                  blocks: [
                    {
                      kind: "study",
                      assignmentId: records[0].id,
                      minutes: 25,
                      reason: "Spend 25 minutes outlining your assignment.",
                    },
                  ],
                  warnings: [],
                  tips: ["Take a short break afterward."],
                },
        },
      });
    }
    if (path === "/api/assistant/status")
      return route.fulfill({ json: { available: true } });
    if (path === "/api/assistant")
      return route.fulfill({
        json: {
          answer:
            "Spend 25 minutes outlining your assignment, then take a short break.",
        },
      });
    if (req.method() === "POST") {
      const record = req.postDataJSON();
      records.push(record);
      return route.fulfill({ status: 201, json: record });
    }
    if (req.method() === "PUT") {
      const record = req.postDataJSON();
      records = records.map((a) => (a.id === record.id ? record : a));
      return route.fulfill({ json: record });
    }
    if (req.method() === "DELETE") {
      records = records.filter((a) => !path.endsWith(a.id));
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: records });
  });
  return calls;
}

export async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(user.email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("A-long-test-password");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}
