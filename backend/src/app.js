import { addAcademicRoutes } from "./academics.js";
import { addCalendarRoutes } from "./calendar-routes.js";
import { addPlanningRoutes } from "./planning-routes.js";
import express from "express";
import cors from "cors";
import { requireAuth } from "./auth.js";
import { validAssignment, validDate, validId } from "./validation.js";

const fields = "id, title, course, due, hours, difficulty, weight, progress";
const selectFields =
  "id, title, course, to_char(due, 'YYYY-MM-DD') AS due, hours, difficulty, weight, progress";
const params = (a) => [
  a.id,
  a.title.trim(),
  a.course.trim(),
  a.due,
  a.hours,
  a.difficulty,
  a.weight,
  a.progress,
];

export function createApp({
  db,
  verifyUser,
  assistant = null,
  planningProvider = null,
  planningLog,
  calendarEnabled = false,
  classesEnabled = false,
  calendarClock,
  origins = "http://localhost:5173",
}) {
  const app = express();
  const selected = selectFields + (classesEnabled ? ", class_id" : "");
  async function validateClass(req, res) {
    if (!Object.hasOwn(req.body, "class_id")) return true;
    if (!classesEnabled) {
      res.status(409).json({ error: "My Classes is not enabled." });
      return false;
    }
    if (req.body.class_id === null) return true;
    if (!validId(req.body.class_id)) {
      res.status(400).json({ error: "Invalid class ID." });
      return false;
    }
    const found = await db.query(
      "SELECT id FROM academic_classes WHERE id=$1 AND user_id=$2",
      [req.body.class_id, req.userId],
    );
    if (!found.rows.length) {
      res.status(404).json({ error: "Class not found." });
      return false;
    }
    return true;
  }
  app.disable("x-powered-by");
  app.use(cors({ origin: origins.split(",").map((s) => s.trim()) }));
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Content-Type-Options", "nosniff");
    next();
  });
  app.get("/api/health", async (_req, res) => {
    try {
      await db.query("SELECT 1");
      res.json({ status: "ok" });
    } catch {
      res.status(503).json({ error: "Service temporarily unavailable" });
    }
  });
  app.use("/api", requireAuth(verifyUser), express.json({ limit: "16kb" }));
  addPlanningRoutes(app, db, planningProvider, planningLog);
  addAcademicRoutes(app, db, classesEnabled, calendarEnabled);
  addCalendarRoutes(app, db, calendarEnabled, calendarClock, classesEnabled);
  app.get("/api/assignments", async (req, res) => {
    const result = await db.query(
      `SELECT ${selected} FROM assignments WHERE user_id=$1 ORDER BY due, created_at`,
      [req.userId],
    );
    res.json(result.rows);
  });
  app.post("/api/assignments", async (req, res, next) => {
    if (!validAssignment(req.body))
      return res
        .status(400)
        .json({ error: "Check your assignment fields and try again." });
    if (!(await validateClass(req, res))) return;
    try {
      const result = await db.query(
        `INSERT INTO assignments (${fields}, user_id${classesEnabled ? ",class_id" : ""}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9${classesEnabled ? ",$10" : ""}) RETURNING ${selected}`,
        [
          ...params(req.body),
          req.userId,
          ...(classesEnabled ? [req.body.class_id ?? null] : []),
        ],
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      if (err.code === "23505")
        return res.status(409).json({
          error: "This assignment ID is unavailable. Create a new assignment.",
        });
      next(err);
    }
  });
  app.put("/api/assignments/:id", async (req, res) => {
    if (
      !validId(req.params.id) ||
      !validAssignment(req.body) ||
      req.params.id !== req.body.id
    )
      return res
        .status(400)
        .json({ error: "Check your assignment fields and try again." });
    if (!(await validateClass(req, res))) return;
    const result = await db.query(
      `UPDATE assignments SET title=$2,course=$3,due=$4,hours=$5,difficulty=$6,weight=$7,progress=$8${classesEnabled ? ",class_id=CASE WHEN $10 THEN $11::uuid ELSE class_id END" : ""}
       WHERE id=$1 AND user_id=$9 RETURNING ${selected}`,
      [
        ...params(req.body),
        req.userId,
        ...(classesEnabled
          ? [Object.hasOwn(req.body, "class_id"), req.body.class_id ?? null]
          : []),
      ],
    );
    if (!result.rows.length)
      return res.status(404).json({ error: "Assignment not found." });
    res.json(result.rows[0]);
  });
  app.delete("/api/assignments/:id", async (req, res) => {
    if (!validId(req.params.id))
      return res.status(400).json({ error: "Invalid assignment ID." });
    const result = await db.query(
      "DELETE FROM assignments WHERE id=$1 AND user_id=$2 RETURNING id",
      [req.params.id, req.userId],
    );
    if (!result.rows.length)
      return res.status(404).json({ error: "Assignment not found." });
    res.status(204).end();
  });
  app.get("/api/assistant/status", (_req, res) =>
    res.json({ available: Boolean(assistant) }),
  );
  app.post("/api/assistant", async (req, res) => {
    if (!assistant)
      return res.status(503).json({
        error:
          "The AI assistant is not available yet. You can still use your daily study plan.",
      });
    const { question, minutes, today, consent } = req.body || {};
    if (
      consent !== true ||
      typeof question !== "string" ||
      !question.trim() ||
      question.length > 1500 ||
      !Number.isInteger(minutes) ||
      minutes < 15 ||
      minutes > 480 ||
      !validDate(today)
    ) {
      return res.status(400).json({
        error:
          "Add a question, choose 15–480 minutes, and agree to share your assignment details.",
      });
    }
    const { rows } = await db.query(
      `SELECT title, course, to_char(due, 'YYYY-MM-DD') AS due, hours, difficulty, weight, progress
       FROM assignments WHERE user_id=$1 AND progress < 100 ORDER BY due, created_at LIMIT 51`,
      [req.userId],
    );
    if (rows.length > 50)
      return res.status(400).json({
        error:
          "The assistant supports up to 50 active assignments. Complete or remove older tasks first.",
      });
    const usage = await db.query(
      `INSERT INTO assistant_usage (user_id, requests) VALUES ($1, 1)
       ON CONFLICT (user_id, usage_date) DO UPDATE SET requests=assistant_usage.requests+1
       WHERE assistant_usage.requests < 20 RETURNING requests`,
      [req.userId],
    );
    if (!usage.rows.length)
      return res.status(429).json({
        error:
          "You have used today’s 20 AI requests. Your daily study plan is still available.",
      });
    try {
      res.json({
        answer: await assistant({
          question: question.trim(),
          minutes,
          today,
          assignments: rows,
        }),
      });
    } catch {
      res.status(502).json({
        error:
          "The AI assistant could not respond. Try again later or use your daily study plan.",
      });
    }
  });
  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found." }));
  app.use((err, _req, res, _next) => {
    if (err.type === "entity.parse.failed")
      return res.status(400).json({ error: "Invalid JSON." });
    if (err.type === "entity.too.large")
      return res.status(413).json({ error: "Request is too large." });
    // Never log tokens, assignment text, database URLs, or provider response bodies.
    console.error(
      "API request failed:",
      err.code || err.name || "UnknownError",
    );
    res.status(500).json({ error: "Something went wrong. Please try again." });
  });
  return app;
}
