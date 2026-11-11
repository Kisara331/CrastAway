import { test, expect } from "@playwright/test";
import { mockServices, login, user, token } from "./fixtures";
test("protected routes, signup validation and email verification instructions", async ({
  page,
}) => {
  const calls = await mockServices(page);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Full name").fill("Alex Student");
  await page.getByLabel("Email address").fill(user.email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("A-long-test-password");
  await page.getByLabel("Confirm password").fill("different-password");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("don’t match");
  await page.getByLabel("Confirm password").fill("A-long-test-password");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Check your inbox");
  expect(
    calls.find((c) => c.path.endsWith("/signup"))?.body.data.full_name,
  ).toBe("Alex Student");
  await page.screenshot({
    path: "test-results/signup-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "test-results/signup-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("session persists, assignments remain functional, AI is opt-in, logout clears dashboard", async ({
  page,
}) => {
  await mockServices(page);
  await login(page);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Log out", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "＋ Add assignment" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Assignment title").fill("Algorithms homework");
  await dialog.getByLabel("Course", { exact: true }).fill("CS 4800");
  await dialog.getByLabel("Due date").fill("2026-11-01");
  await dialog.getByRole("button", { name: "Save assignment" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page
      .getByRole("heading", { name: "Algorithms homework", exact: true })
      .last(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Mark complete" }).click();
  await page.getByLabel("Filter by status").selectOption("done");
  await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
  await page.getByRole("button", { name: "Reopen" }).click();
  await page.getByLabel("Filter by status").selectOption("active");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByText("More options", { exact: true }).click();
  await dialog.getByLabel("Progress (%)").fill("25");
  await dialog.getByRole("button", { name: "Save assignment" }).click();
  await expect(page.getByText("25%", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "AI Study Planner" }).click();
  await page.getByLabel("Study goals (optional)").fill("Help me get started.");
  await expect(
    page.getByRole("button", { name: "Generate AI plan" }),
  ).toBeDisabled();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Generate AI plan" }).click();
  await expect(page.getByText("AI-generated", { exact: true })).toBeVisible();
  await page
    .getByLabel("Assignment to break down")
    .selectOption({ label: "Algorithms homework · CS 4800" });
  await page
    .getByRole("button", { name: "Break this assignment into smaller tasks" })
    .click();
  await page
    .getByLabel("Task 1", { exact: true })
    .fill("Read the rubric and outline");
  await page.getByRole("button", { name: "Save tasks", exact: true }).click();
  await expect(page.getByText("Tasks saved.", { exact: false })).toBeVisible();
  await page.reload();
  await page
    .getByLabel("Assignment to break down")
    .selectOption({ label: "Algorithms homework · CS 4800" });
  await expect(page.getByLabel("Task 1", { exact: true })).toHaveValue(
    "Read the rubric and outline",
  );
  await page.screenshot({
    path: "test-results/planner-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "test-results/planner-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await page.screenshot({
    path: "test-results/dashboard-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "test-results/dashboard-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Algorithms homework", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole("heading", { name: "Your assignments" }),
  ).toHaveCount(0);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
});

const recoveryUrl = () =>
  `/reset-password#access_token=${token("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")}&refresh_token=test-refresh&token_type=bearer&expires_in=3600&type=recovery`;

test("recovery survives refresh and login/protected navigation until cancellation signs out", async ({
  page,
}) => {
  const calls = await mockServices(page);
  await login(page);
  await page.goto(recoveryUrl());
  const save = page.getByRole("button", { name: "Save new password" });
  await expect(save).toBeEnabled();
  await expect(
    page.getByRole("link", { name: "Log in", exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await expect(save).toBeEnabled();
  for (const path of ["/login", "/dashboard"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/reset-password$/);
    await expect(save).toBeEnabled();
  }
  await page
    .getByRole("button", { name: "Cancel and return to login" })
    .click();
  await expect(
    page.getByRole("button", { name: "Log in", exact: true }),
  ).toBeVisible();
  expect(calls.some((c) => c.path.endsWith("/logout"))).toBe(true);
  expect(calls.some((c) => c.path.endsWith("/user") && c.body?.password)).toBe(
    false,
  );
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/reset-password");
  await expect(save).toBeDisabled();
});

test("an ordinary session cannot authorize a direct reset or a rejected or used callback", async ({
  page,
}) => {
  await mockServices(page);
  await login(page);
  for (const path of [
    "/reset-password",
    "/reset-password?error_code=otp_expired",
    "/reset-password#error=access_denied&error_code=otp_expired",
    "/reset-password#type=recovery",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("alert")).toContainText(
      "invalid or has expired",
    );
    await expect(
      page.getByRole("button", { name: "Save new password" }),
    ).toBeDisabled();
  }
  await page.goto("/dashboard");
  await expect(
    page.getByRole("button", { name: "Log out", exact: true }),
  ).toBeVisible();
});

test("password reset request and recovery callback update the password", async ({
  page,
}) => {
  const calls = await mockServices(page);
  await page.goto("/forgot-password");
  await page.getByLabel("Email address").fill(user.email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("If an account exists");
  await page.goto(recoveryUrl());
  await page
    .getByLabel("New password", { exact: true })
    .fill("New-long-test-password");
  await page.getByLabel("Confirm password").fill("New-long-test-password");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Your password has been updated",
  );
  expect(
    calls.find((c) => c.path.endsWith("/user") && c.body?.password)?.body
      .password,
  ).toBe("New-long-test-password");
  await page
    .getByRole("link", { name: "Sign in with your new password" })
    .click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
  const updated = calls.find(
    (c) => c.path.endsWith("/user") && c.body?.password,
  )!.body.password;
  await page.route("**/auth/v1/token**", (route) => {
    if (route.request().postDataJSON().password !== updated)
      return route.fulfill({
        status: 400,
        json: { code: "invalid_credentials", message: "Invalid credentials" },
      });
    return route.fallback();
  });
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(updated);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("expired recovery links cannot submit a new password", async ({
  page,
}) => {
  await mockServices(page);
  await page.goto("/reset-password#error=access_denied&error_code=otp_expired");
  await expect(page.getByRole("alert")).toContainText("invalid or has expired");
  await expect(
    page.getByRole("button", { name: "Save new password" }),
  ).toBeDisabled();
});

test("invalid login is friendly and expired API credentials clear the workspace", async ({
  page,
}) => {
  await mockServices(page);
  await page.route("**/auth/v1/token**", (route) =>
    route.fulfill({
      status: 400,
      json: {
        error_code: "invalid_credentials",
        msg: "Invalid login credentials",
      },
    }),
  );
  await page.goto("/login");
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill("Wrong-password");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("don’t match");
  await page.unroute("**/auth/v1/token**");
  await login(page);
  await page.route("**/api/assignments", (route) =>
    route.fulfill({ status: 401, json: { error: "Session expired" } }),
  );
  await page.reload();
  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole("heading", { name: "Your assignments" }),
  ).toHaveCount(0);
});

test("database load failures offer retry and AI unavailability is explicit", async ({
  page,
}) => {
  await mockServices(page);
  await page.route("**/api/assignments", (route) =>
    route.fulfill({ status: 503, json: { error: "Please try again later." } }),
  );
  await page.route("**/api/planner/status", (route) =>
    route.fulfill({ json: { available: false } }),
  );
  await login(page);
  await expect(page.getByRole("alert")).toContainText(
    "Could not load assignments",
  );
  await expect(
    page.getByRole("button", { name: "＋ Add assignment" }),
  ).toBeDisabled();
  await page.unroute("**/api/assignments");
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "＋ Add assignment" }),
  ).toBeEnabled();
  await page.getByRole("link", { name: "AI Study Planner" }).click();
  await expect(
    page.getByText("The AI assistant is currently unavailable.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Generate AI plan" }),
  ).toBeDisabled();
});

test("onboarding, dedicated assignment filters and account settings work on tablet", async ({
  page,
}) => {
  const calls = await mockServices(page);
  await page.setViewportSize({ width: 820, height: 1180 });
  await login(page);
  await page.getByLabel("Your first course").fill("CS 4800");
  await page
    .getByRole("button", { name: "Add your first assignment", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Course", { exact: true })).toHaveValue(
    "CS 4800",
  );
  await expect(
    dialog.getByLabel("Difficulty", { exact: true }),
  ).not.toBeVisible();
  await dialog.getByLabel("Assignment title").fill("Research project");
  const today = new Date();
  const localDate = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");
  await dialog.getByLabel("Due date").fill(localDate);
  await dialog.getByRole("button", { name: "Save assignment" }).click();
  await page.getByRole("link", { name: "Assignments", exact: true }).click();
  await page.getByLabel("Filter by priority").selectOption("low");
  await expect(page.getByText("No assignments match this view.")).toBeVisible();
  await page.getByLabel("Filter by priority").selectOption("high");
  await page.getByLabel("Filter by urgency").selectOption("0");
  await expect(
    page.getByRole("heading", { name: "Research project", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Search assignments").fill("unknown");
  await expect(page.getByText("No assignments match this view.")).toBeVisible();
  await page.getByLabel("Search assignments").fill("");
  await page.screenshot({
    path: "test-results/assignments-tablet.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("link", { name: "Account Settings" }).click();
  await page.getByLabel("Full name").fill("Alex Updated");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Your name has been updated.")).toBeVisible();
  expect(
    calls.find((c) => c.path.endsWith("/user") && c.body?.data)?.body.data
      .full_name,
  ).toBe("Alex Updated");
  await page.getByRole("link", { name: "AI Study Planner" }).click();
  await page.route("**/api/planner", (route) =>
    route.fulfill({
      status: 502,
      json: { error: "AI could not produce a valid result." },
    }),
  );
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Generate AI plan" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "AI could not produce a valid result",
  );
  await expect(
    page.getByText("Rule-based fallback", { exact: true }),
  ).toBeVisible();
});

test("CrastAway branding and real momentum work across responsive routes", async ({
  page,
}) => {
  const due = (days: number) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
  };
  const base = {
    course: "CS 4800",
    due: due(1),
    hours: 3,
    difficulty: 3,
    weight: 20,
    progress: 0,
  };
  await mockServices(page, [
    {
      ...base,
      id: "11111111-1111-4111-8111-111111111112",
      title: "Software engineering project",
      progress: 40,
    },
    {
      ...base,
      id: "11111111-1111-4111-8111-111111111113",
      title: "Research reflection",
      course: "ENGL 2200",
      due: due(5),
      hours: 2,
    },
    {
      ...base,
      id: "11111111-1111-4111-8111-111111111114",
      title: "Practice problem set",
      course: "MATH 2150",
      due: due(7),
      hours: 1.5,
      progress: 20,
    },
    {
      ...base,
      id: "11111111-1111-4111-8111-111111111115",
      title: "Design proposal",
      progress: 100,
    },
  ]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/login");
  await expect(page).toHaveTitle("Welcome back | CrastAway");
  await expect(
    page.getByRole("link", { name: "CrastAway home" }),
  ).toBeVisible();
  const favicon = await page.request.get("/favicon.svg");
  expect(favicon.ok()).toBe(true);
  expect(await favicon.text()).toContain("<svg");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({
    path: "test-results/crastaway-login-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "test-results/crastaway-login-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await login(page);
  await expect(page).toHaveTitle("Dashboard | CrastAway");
  await expect(
    page.getByRole("img", { name: "1 of 4 assignments completed" }),
  ).toBeVisible();
  for (const [name, width, height] of [
    ["desktop", 1440, 1000],
    ["tablet", 820, 1180],
    ["mobile", 390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: "test-results/crastaway-dashboard-" + name + ".png",
      fullPage: true,
    });
  }
  await page.getByRole("button", { name: "Mark complete" }).first().click();
  await expect(
    page.getByRole("img", { name: "2 of 4 assignments completed" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toContainText("One more done");
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  for (const [label, title] of [
    ["Assignments", "Assignments"],
    ["Account Settings", "Account Settings"],
    ["AI Study Planner", "AI Study Planner"],
  ]) {
    await page.getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveTitle(title + " | CrastAway");
    await expect(
      page.getByRole("link", { name: label, exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await expect(
      page.getByText("Smart Assignment Planner", { exact: false }),
    ).toHaveCount(0);
  }
  await expect(
    page.getByText("Rule-based fallback", { exact: true }),
  ).toBeVisible();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Generate AI plan" }).click();
  await expect(page.getByText("AI-generated", { exact: true })).toBeVisible();
  for (const [name, width, height] of [
    ["desktop", 1440, 1000],
    ["mobile", 390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: "test-results/crastaway-ai-" + name + ".png",
      fullPage: true,
    });
  }
});
