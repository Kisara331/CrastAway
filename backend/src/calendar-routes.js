import { adaptiveAnalysis, adaptivePlan } from "./adaptive.js";
import { recoveryPlan } from "./recovery.js";
import { randomUUID, createHash } from "node:crypto";
import {
  defaultPreferences,
  preferencesSchema,
  eventSchema,
  dateSchema,
  occurs,
  plusDays,
  localDate,
  expandEvents,
} from "./calendar-model.js";
import { generateWeek } from "./calendar-engine.js";
import { validId } from "./validation.js";

class CalendarError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new CalendarError(status, message);
};
const parse = (schema, value) => {
  const result = schema.safeParse(value);
  if (!result.success)
    fail(400, "Check your calendar fields, dates, times, and time zone.");
  return result.data;
};
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

// A row lock serializes calendar changes per user, including acceptance from two tabs.
async function transaction(db, userId, fn) {
  async function run(client) {
    await client.query(
      "INSERT INTO calendar_accounts(user_id,preferences) VALUES ($1,$2) ON CONFLICT DO NOTHING",
      [userId, JSON.stringify(defaultPreferences())],
    );
    await client.query(
      "SELECT user_id FROM calendar_accounts WHERE user_id=$1 FOR UPDATE",
      [userId],
    );
    return fn(client);
  }
  if (db.transaction) return db.transaction(run); // Disposable PGlite test adapter.
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
async function context(db, userId) {
  const preferences = (
    await db.query(
      "SELECT preferences FROM calendar_accounts WHERE user_id=$1",
      [userId],
    )
  ).rows[0].preferences;
  const events = (
    await db.query(
      "SELECT id,data FROM calendar_events WHERE user_id=$1 ORDER BY id",
      [userId],
    )
  ).rows;
  const sessions = (
    await db.query(
      "SELECT * FROM calendar_sessions WHERE user_id=$1 ORDER BY id",
      [userId],
    )
  ).rows;
  const assignments = (
    await db.query(
      "SELECT id,title,to_char(due,'YYYY-MM-DD') AS due,hours,difficulty,weight,progress FROM assignments WHERE user_id=$1 ORDER BY id FOR UPDATE",
      [userId],
    )
  ).rows;
  return { preferences, events, sessions, assignments };
}
function adaptiveTarget(c, value) {
  const { assignmentId, sessionId } = value || {};
  if (
    Boolean(assignmentId) === Boolean(sessionId) ||
    (assignmentId && !validId(assignmentId)) ||
    (sessionId && !validId(sessionId))
  )
    fail(400, "Choose one valid completed assignment or session.");
  if (assignmentId) {
    const assignment = c.assignments.find((a) => a.id === assignmentId);
    if (!assignment) fail(404, "Assignment not found.");
    if (assignment.progress !== 100)
      fail(
        409,
        "This assignment is no longer complete. Refresh your calendar.",
      );
  } else {
    const session = c.sessions.find((s) => s.id === sessionId);
    if (!session) fail(404, "Session not found.");
    if (session.status !== "completed")
      fail(409, "Finish the session before reviewing unused time.");
  }
  return assignmentId ? { assignmentId } : { sessionId };
}
export function addCalendarRoutes(
  app,
  db,
  enabled = false,
  clock = () => Date.now(),
) {
  app.get("/api/calendar/status", (_req, res) => res.json({ enabled }));
  if (!enabled) return;
  const route = (method, path, handler) =>
    app[method]("/api/calendar" + path, async (req, res, next) => {
      try {
        const data = await transaction(db, req.userId, (client) =>
          handler(req, client),
        );
        res.json(data);
      } catch (error) {
        if (error instanceof CalendarError)
          res.status(error.status).json({ error: error.message });
        else next(error);
      }
    });
  const id = (req) => {
    if (!validId(req.params.id)) fail(400, "Invalid calendar ID.");
    return req.params.id;
  };
  route("get", "", async (req, client) => {
    const c = await context(client, req.userId);
    const from = parse(dateSchema, req.query.from),
      to = parse(dateSchema, req.query.to);
    if (to < from || to > plusDays(from, 42))
      fail(400, "Choose a range of at most 43 days.");
    const proposals = (
      await client.query(
        "SELECT id,data,expires_at FROM calendar_proposals WHERE user_id=$1 AND accepted=FALSE AND expires_at>$2 ORDER BY expires_at DESC LIMIT 1",
        [req.userId, new Date(clock())],
      )
    ).rows;
    return {
      ...c,
      occurrences: expandEvents(c.events, from, to, c.preferences.timezone),
      sessions: c.sessions.filter(
        (s) =>
          localDate(new Date(s.ends_at).getTime(), c.preferences.timezone) >=
            from &&
          localDate(new Date(s.starts_at).getTime(), c.preferences.timezone) <=
            to,
      ),
      proposal: proposals[0] || null,
    };
  });
  route("put", "/preferences", async (req, client) => {
    const p = parse(preferencesSchema, req.body);
    await client.query(
      "UPDATE calendar_accounts SET preferences=$2 WHERE user_id=$1",
      [req.userId, JSON.stringify(p)],
    );
    return p;
  });
  route("post", "/events", async (req, client) => {
    const data = parse(eventSchema, req.body);
    const count = (
      await client.query(
        "SELECT count(*)::int AS count FROM calendar_events WHERE user_id=$1",
        [req.userId],
      )
    ).rows[0].count;
    if (count >= 250)
      fail(
        400,
        "Your calendar supports up to 250 event series. Remove an older series first.",
      );
    const eventId = randomUUID();
    await client.query(
      "INSERT INTO calendar_events(id,user_id,data) VALUES ($1,$2,$3)",
      [eventId, req.userId, JSON.stringify(data)],
    );
    return { id: eventId, data };
  });
  for (const method of ["put", "delete"])
    route(method, "/events/:id", async (req, client) => {
      const eventId = id(req);
      const row = (
        await client.query(
          "SELECT data FROM calendar_events WHERE id=$1 AND user_id=$2",
          [eventId, req.userId],
        )
      ).rows[0];
      if (!row) fail(404, "Event not found.");
      let data = row.data;
      if (req.query.occurrence !== undefined) {
        const date = parse(dateSchema, req.query.occurrence);
        if (!occurs(data, date))
          fail(400, "That occurrence does not belong to this event.");
        const replacement =
          method === "delete" ? null : parse(eventSchema, req.body);
        if (replacement && replacement.date !== date)
          fail(
            400,
            "An occurrence must keep its original date. Edit the series to change recurrence.",
          );
        if (
          Object.keys(data.exceptions || {}).length >= 500 &&
          !(date in (data.exceptions || {}))
        )
          fail(
            400,
            "This series has too many exceptions. Create a new series.",
          );
        data = {
          ...data,
          exceptions: { ...data.exceptions, [date]: replacement },
        };
      } else if (method === "delete") {
        await client.query(
          "DELETE FROM calendar_events WHERE id=$1 AND user_id=$2",
          [eventId, req.userId],
        );
        return { deleted: true };
      } else
        data = {
          ...parse(eventSchema, req.body),
          exceptions: data.exceptions || {},
        };
      await client.query(
        "UPDATE calendar_events SET data=$3 WHERE id=$1 AND user_id=$2",
        [eventId, req.userId, JSON.stringify(data)],
      );
      return { id: eventId, data };
    });
  route("get", "/adaptive", async (req, client) => {
    const c = await context(client, req.userId);
    if (c.assignments.length > 500)
      fail(400, "Adaptive scheduling supports up to 500 assignments.");
    const target = adaptiveTarget(c, req.query);
    const { obsolete, reorganized, revised, ...analysis } = adaptiveAnalysis(
      c,
      target,
      clock(),
    );
    return analysis;
  });
  route("get", "/recovery", async (req, client) => {
    const c = await context(client, req.userId);
    if (c.assignments.length > 500)
      fail(400, "Recovery supports up to 500 assignments.");
    const from = localDate(clock(), c.preferences.timezone);
    const plan = recoveryPlan(c, from, clock());
    return {
      from,
      to: plan.to,
      summary: plan.summary,
      warnings: plan.warnings,
    };
  });
  route("post", "/proposals", async (req, client) => {
    const c = await context(client, req.userId);
    const from =
      req.body?.mode === "adaptive"
        ? localDate(clock(), c.preferences.timezone)
        : parse(dateSchema, req.body?.from);
    const today = localDate(clock(), c.preferences.timezone);
    if (from < today || from > plusDays(today, 90))
      fail(400, "Start your seven-day plan today or within the next 90 days.");
    if (c.assignments.length > 500)
      fail(400, "Weekly scheduling supports up to 500 assignments.");
    const mode = req.body?.mode || "week";
    if (!["week", "recovery", "adaptive"].includes(mode))
      fail(400, "Unknown schedule mode.");
    const target =
      mode === "adaptive" ? adaptiveTarget(c, req.body.target) : null;
    if (
      mode === "adaptive" &&
      !["start", "reorganize", "free"].includes(req.body.action)
    )
      fail(400, "Choose an adaptive scheduling action.");
    if (
      mode === "adaptive" &&
      req.body.action === "start" &&
      !adaptiveAnalysis(c, target, clock()).canStart
    )
      fail(
        409,
        "No suitable session can start now. Refresh the suggestion after your break or review your availability.",
      );
    const data =
        mode === "adaptive"
          ? adaptivePlan(c, target, req.body.action, clock())
          : mode === "recovery"
            ? recoveryPlan(c, from, clock())
            : generateWeek(c, from, clock()),
      proposalId = randomUUID();
    const expires = new Date(clock() + 15 * 60000);
    // One pending proposal per account. Accepted proposals are retained for history.
    await client.query(
      "DELETE FROM calendar_proposals WHERE user_id=$1 AND accepted=FALSE",
      [req.userId],
    );
    await client.query(
      "INSERT INTO calendar_proposals(id,user_id,snapshot,data,expires_at) VALUES ($1,$2,$3,$4,$5)",
      [proposalId, req.userId, hash(c), JSON.stringify(data), expires],
    );
    return { id: proposalId, data, expires_at: expires };
  });
  route("delete", "/proposals/:id", async (req, client) => {
    const result = await client.query(
      "DELETE FROM calendar_proposals WHERE id=$1 AND user_id=$2 AND accepted=FALSE RETURNING id",
      [id(req), req.userId],
    );
    if (!result.rows.length) fail(404, "Pending proposal not found.");
    return { deleted: true };
  });
  route("post", "/proposals/:id/accept", async (req, client) => {
    const proposal = (
      await client.query(
        "SELECT * FROM calendar_proposals WHERE id=$1 AND user_id=$2",
        [id(req), req.userId],
      )
    ).rows[0];
    if (!proposal) fail(404, "Proposal not found.");
    if (proposal.accepted)
      fail(409, "This schedule has already been accepted.");
    const c = await context(client, req.userId);
    const acceptanceNow = clock();
    if (
      new Date(proposal.expires_at).getTime() <= acceptanceNow ||
      proposal.snapshot !== hash(c) ||
      (proposal.data.action !== "start" &&
        proposal.data.sessions.some(
          (s) => new Date(s.starts_at).getTime() < acceptanceNow,
        ))
    )
      fail(
        409,
        "Your calendar, assignments, or available time changed. Generate a fresh preview before accepting.",
      );
    let acceptedSessions = proposal.data.sessions;
    if (proposal.data.mode === "adaptive") {
      adaptiveTarget(c, proposal.data.target);
      if (proposal.data.action === "start") {
        const fresh = adaptiveAnalysis(c, proposal.data.target, acceptanceNow);
        const original = proposal.data.sessions[0];
        const next = fresh.recommendation;
        if (
          !fresh.canStart ||
          !original ||
          !next ||
          next.assignment_id !== original.assignment_id
        )
          fail(
            409,
            "Your available time or suggested task changed. Refresh and review again.",
          );
        const end = Math.min(
          Date.parse(original.ends_at),
          Date.parse(next.ends_at),
        );
        const minutes = Math.floor((end - acceptanceNow) / 60000);
        if (
          minutes <
          Math.min(
            15,
            (Date.parse(original.ends_at) - Date.parse(original.starts_at)) /
              60000,
          )
        )
          fail(
            409,
            "Too little of the reviewed session remains. Refresh the suggestion.",
          );
        acceptedSessions = [
          {
            ...next,
            starts_at: new Date(acceptanceNow).toISOString(),
            ends_at: new Date(acceptanceNow + minutes * 60000).toISOString(),
          },
        ];
      }
    }
    for (const sessionId of proposal.data.cancelIds || []) {
      const changed = await client.query(
        "UPDATE calendar_sessions SET status='canceled' WHERE id=$1 AND user_id=$2 AND status='planned' AND starts_at>$3 RETURNING id",
        [sessionId, req.userId, new Date(acceptanceNow)],
      );
      if (!changed.rows.length)
        fail(
          409,
          "A session has started or changed. Generate a fresh recovery preview.",
        );
    }
    const createdSessionIds = [];
    for (const s of acceptedSessions) {
      const sessionId = randomUUID();
      createdSessionIds.push(sessionId);
      await client.query(
        "INSERT INTO calendar_sessions(id,user_id,assignment_id,title,starts_at,ends_at,reason) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [
          sessionId,
          req.userId,
          s.assignment_id,
          s.title,
          s.starts_at,
          s.ends_at,
          s.reason,
        ],
      );
      if (proposal.data.mode === "adaptive" && proposal.data.action === "start")
        await client.query(
          "UPDATE calendar_sessions SET status='active',actual_start=$3 WHERE id=$1 AND user_id=$2",
          [sessionId, req.userId, new Date(acceptanceNow)],
        );
    }
    await client.query(
      "UPDATE calendar_proposals SET accepted=TRUE WHERE id=$1 AND user_id=$2",
      [proposal.id, req.userId],
    );
    return { accepted: true, sessionIds: createdSessionIds };
  });
  route("put", "/sessions/:id", async (req, client) => {
    const s = (
      await client.query(
        "SELECT * FROM calendar_sessions WHERE id=$1 AND user_id=$2",
        [id(req), req.userId],
      )
    ).rows[0];
    if (!s) fail(404, "Study session not found.");
    const status = req.body?.status,
      now = clock(),
      start = new Date(s.starts_at).getTime(),
      end = new Date(s.ends_at).getTime();
    const allowed =
      (status === "active" &&
        s.status === "planned" &&
        now >= start &&
        now < end) ||
      (status === "completed" && s.status === "active") ||
      (status === "missed" &&
        ["planned", "active"].includes(s.status) &&
        now >= start) ||
      (status === "canceled" && ["planned", "active"].includes(s.status));
    if (!allowed) fail(400, "That session action is not available now.");
    if (status === "active") {
      const active = await client.query(
        "SELECT id FROM calendar_sessions WHERE user_id=$1 AND status='active'",
        [req.userId],
      );
      if (active.rows.length)
        fail(409, "Finish your active session before starting another.");
    }
    await client.query(
      "UPDATE calendar_sessions SET status=$3,actual_start=CASE WHEN $3='active' THEN $4 ELSE actual_start END,actual_end=CASE WHEN status='active' AND $3<>'active' THEN $4 ELSE actual_end END WHERE id=$1 AND user_id=$2",
      [s.id, req.userId, status, new Date(now)],
    );
    return { status };
  });
}
