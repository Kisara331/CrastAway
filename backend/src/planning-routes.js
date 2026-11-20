import {
  inputSchema,
  tasksSchema,
  validateOutput,
  remainingMinutes,
} from "./planning.js";
import { planningDiagnostic } from "./planning-diagnostics.js";
import { validId } from "./validation.js";

export function addPlanningRoutes(
  app,
  db,
  provider,
  log = (entry) => console.warn(JSON.stringify(entry)),
) {
  app.get("/api/planner/status", (_req, res) =>
    res.json({ available: Boolean(provider) }),
  );
  app.get("/api/assignments/:id/subtasks", async (req, res) => {
    if (!validId(req.params.id))
      return res.status(400).json({ error: "Invalid assignment ID." });
    const { rows } = await db.query(
      "SELECT subtasks FROM assignments WHERE id=$1 AND user_id=$2",
      [req.params.id, req.userId],
    );
    if (!rows.length)
      return res.status(404).json({ error: "Assignment not found." });
    res.json(rows[0].subtasks);
  });
  app.put("/api/assignments/:id/subtasks", async (req, res) => {
    const parsed = tasksSchema.safeParse(req.body);
    if (!validId(req.params.id) || !parsed.success)
      return res.status(400).json({
        error:
          "Use up to 20 tasks, each with a title and a positive whole-minute estimate.",
      });
    const { rows } = await db.query(
      "UPDATE assignments SET subtasks=$3::jsonb WHERE id=$1 AND user_id=$2 RETURNING subtasks",
      [req.params.id, req.userId, JSON.stringify(parsed.data)],
    );
    if (!rows.length)
      return res.status(404).json({ error: "Assignment not found." });
    res.json(rows[0].subtasks);
  });
  app.post("/api/planner", async (req, res) => {
    const parsed = inputSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({
        error:
          "Check your time preferences, select an assignment for a breakdown, and allow sharing with the AI provider.",
      });
    if (!provider)
      return res
        .status(503)
        .json({ error: "AI is unavailable. Use the rule-based plan below." });
    const input = parsed.data;
    const { rows } = await db.query(
      "SELECT id,title,course,to_char(due,'YYYY-MM-DD') AS due,hours,difficulty,weight,progress FROM assignments WHERE user_id=$1 AND progress<100 ORDER BY due,created_at LIMIT 51",
      [req.userId],
    );
    if (rows.length > 50)
      return res.status(400).json({
        error:
          "AI supports up to 50 active assignments. Complete older work first.",
      });
    let assignments =
      input.operation === "breakdown"
        ? rows.filter((a) => a.id === input.assignmentId)
        : rows;
    if (!assignments.length)
      return res
        .status(input.operation === "breakdown" ? 404 : 400)
        .json({ error: "Add or select an active assignment first." });
    assignments = assignments.filter((a) => remainingMinutes(a) >= 1);
    if (!assignments.length)
      return res.status(400).json({
        error:
          "Less than one whole minute of estimated work remains. Update the estimate or progress before requesting AI guidance.",
      });
    // Atomic, persistent across restarts and replicas; failures also count toward cost limits.
    const usage = await db.query(
      "INSERT INTO assistant_usage(user_id,requests,last_request_at) VALUES ($1,1,NOW()) ON CONFLICT(user_id,usage_date) DO UPDATE SET requests=assistant_usage.requests+1,last_request_at=NOW() WHERE assistant_usage.requests<20 AND (assistant_usage.last_request_at IS NULL OR assistant_usage.last_request_at < NOW()-INTERVAL '10 seconds') RETURNING requests",
      [req.userId],
    );
    if (!usage.rows.length)
      return res.status(429).json({
        error:
          "Wait 10 seconds between AI requests. The daily limit is 20 requests; the rule-based planner remains available.",
      });
    const started = performance.now();
    try {
      const output = validateOutput(
        await provider(input, assignments),
        input,
        assignments,
      );
      res.json({ source: "ai", operation: input.operation, result: output });
    } catch (error) {
      log(
        planningDiagnostic(error, input.operation, performance.now() - started),
      );
      res.status(502).json({
        error:
          "AI could not produce a valid result. Try later or use the rule-based plan. No tasks were saved.",
      });
    }
  });
}
