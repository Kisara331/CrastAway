import { z } from "zod";
import { randomUUID } from "node:crypto";
import {
  dateSchema,
  preferencesSchema,
  defaultPreferences,
} from "./calendar-model.js";
import { transaction as calendarTransaction } from "./calendar-transaction.js";
const text = (n) => z.string().trim().max(n);
export const semesterSchema = z
  .object({
    name: text(80).min(1),
    start: dateSchema,
    end: dateSchema,
    archived: z.boolean(),
  })
  .strict()
  .refine((s) => s.end >= s.start);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const classSchema = z
  .object({
    semester_id: z.string().uuid(),
    name: text(120).min(1),
    code: text(40).min(1),
    instructor: text(120),
    description: text(1000),
    location: text(160),
    color: z.enum(["sage", "teal", "blue", "plum", "amber", "rose"]),
    start: dateSchema,
    end: dateSchema,
    timezone: z
      .string()
      .refine(
        (t) =>
          preferencesSchema.safeParse({ ...defaultPreferences(), timezone: t })
            .success,
      ),
    meetings: z
      .array(
        z
          .object({
            days: z
              .array(z.number().int().min(1).max(7))
              .min(1)
              .max(7)
              .refine((d) => new Set(d).size === d.length),
            start: time,
            end: time,
          })
          .strict()
          .refine((m) => m.start !== m.end),
      )
      .max(14),
    archived: z.boolean(),
  })
  .strict()
  .refine((s) => s.end >= s.start);
function fail(status, message) {
  throw Object.assign(new Error(message), { academicStatus: status });
}
function parse(schema, value) {
  const r = schema.safeParse(value);
  if (!r.success) fail(400, "Check names, dates, meeting times and time zone.");
  return r.data;
}
const uuid = z.string().uuid();
export async function classEvents(db, userId) {
  const { rows } = await db.query(
    "SELECT c.id,c.data,s.data AS semester FROM academic_classes c JOIN academic_semesters s ON s.id=c.semester_id AND s.user_id=c.user_id WHERE c.user_id=$1 ORDER BY c.id",
    [userId],
  );
  return rows.flatMap(({ id, data: c, semester: s }) => {
    if (c.archived || s.archived) return [];
    const date = c.start > s.start ? c.start : s.start,
      until = c.end < s.end ? c.end : s.end;
    if (date > until) return [];
    return c.meetings.map((m, i) => ({
      id: id + ":" + i,
      data: {
        title: c.code + " — " + c.name,
        category: "classes",
        date,
        until,
        start: m.start,
        end: m.end,
        repeatDays: m.days,
        timezone: c.timezone,
        source: "class",
        classId: id,
        color: c.color,
        location: c.location,
        clipUntil: until,
      },
    }));
  });
}
export function addAcademicRoutes(app, db, enabled, calendarEnabled) {
  app.get("/api/academic/status", (_req, res) => res.json({ enabled }));
  if (!enabled) return;
  async function transaction(userId, fn) {
    const run = async (client) => {
      await client.query(
        "INSERT INTO academic_accounts(user_id) VALUES($1) ON CONFLICT DO NOTHING",
        [userId],
      );
      await client.query(
        "SELECT user_id FROM academic_accounts WHERE user_id=$1 FOR UPDATE",
        [userId],
      );
      return fn(client);
    };
    if (calendarEnabled) return calendarTransaction(db, userId, run);
    if (db.transaction) return db.transaction(run);
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const result = await run(client);
      await client.query("COMMIT");
      return result;
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }
  const route = (method, path, fn) =>
    app[method]("/api/academic" + path, async (req, res, next) => {
      try {
        res.json(await transaction(req.userId, (c) => fn(req, c)));
      } catch (e) {
        if (e.academicStatus)
          res.status(e.academicStatus).json({ error: e.message });
        else next(e);
      }
    });
  async function own(client, table, id, userId) {
    parse(uuid, id);
    const row = (
      await client.query(
        "SELECT * FROM " + table + " WHERE id=$1 AND user_id=$2",
        [id, userId],
      )
    ).rows[0];
    if (!row) fail(404, "Record not found.");
    return row;
  }
  route("get", "", async (req, c) => ({
    semesters: (
      await c.query(
        "SELECT id,data FROM academic_semesters WHERE user_id=$1 ORDER BY id",
        [req.userId],
      )
    ).rows.map((r) => ({ id: r.id, ...r.data })),
    classes: (
      await c.query(
        "SELECT id,semester_id,data FROM academic_classes WHERE user_id=$1 ORDER BY id",
        [req.userId],
      )
    ).rows.map((r) => ({ id: r.id, semester_id: r.semester_id, ...r.data })),
    activeSemesterId: (
      await c.query(
        "SELECT active_semester_id FROM academic_accounts WHERE user_id=$1",
        [req.userId],
      )
    ).rows[0].active_semester_id,
  }));
  route("put", "/active-semester", async (req, c) => {
    const id = req.body.id;
    if (id !== null) {
      const s = await own(c, "academic_semesters", id, req.userId);
      if (s.data.archived)
        fail(409, "Restore the semester before making it active.");
    }
    await c.query(
      "UPDATE academic_accounts SET active_semester_id=$2 WHERE user_id=$1",
      [req.userId, id],
    );
    return { activeSemesterId: id };
  });
  for (const type of ["semesters", "classes"])
    for (const method of ["post", "put"])
      route(
        method,
        "/" + type + (method === "put" ? "/:id" : ""),
        async (req, c) => {
          const data = parse(
              type === "semesters" ? semesterSchema : classSchema,
              req.body,
            ),
            table = "academic_" + type;
          if (type === "classes") {
            const keys = data.meetings.flatMap((m) =>
              m.days.map((d) => d + ":" + m.start + ":" + m.end),
            );
            if (new Set(keys).size !== keys.length)
              fail(400, "Remove duplicate weekly meetings.");
          }
          const id =
            method === "put"
              ? (await own(c, table, req.params.id, req.userId)).id
              : randomUUID();
          if (
            method === "post" &&
            (
              await c.query(
                "SELECT count(*)::int AS n FROM " + table + " WHERE user_id=$1",
                [req.userId],
              )
            ).rows[0].n >= 250
          )
            fail(
              400,
              "Archive and reuse existing records; the limit is 250 records of each type.",
            );
          if (type === "classes") {
            const semester = await own(
              c,
              "academic_semesters",
              data.semester_id,
              req.userId,
            );
            if (
              data.start < semester.data.start ||
              data.end > semester.data.end
            )
              fail(400, "Class dates must fit within the semester.");
            if (method === "post")
              await c.query(
                "INSERT INTO academic_classes(id,user_id,semester_id,data) VALUES($1,$2,$3,$4)",
                [id, req.userId, data.semester_id, JSON.stringify(data)],
              );
            else
              await c.query(
                "UPDATE academic_classes SET semester_id=$3,data=$4 WHERE id=$1 AND user_id=$2",
                [id, req.userId, data.semester_id, JSON.stringify(data)],
              );
          } else {
            if (method === "post")
              await c.query(
                "INSERT INTO academic_semesters(id,user_id,data) VALUES($1,$2,$3)",
                [id, req.userId, JSON.stringify(data)],
              );
            else
              await c.query(
                "UPDATE academic_semesters SET data=$3 WHERE id=$1 AND user_id=$2",
                [id, req.userId, JSON.stringify(data)],
              );
            if (data.archived)
              await c.query(
                "UPDATE academic_accounts SET active_semester_id=NULL WHERE user_id=$1 AND active_semester_id=$2",
                [req.userId, id],
              );
          }
          return { id, ...data };
        },
      );
  route("put", "/classes/:id/assignments", async (req, c) => {
    const target = await own(c, "academic_classes", req.params.id, req.userId);
    const body = parse(
      z
        .object({
          assignmentIds: z
            .array(uuid)
            .min(1)
            .max(100)
            .refine((ids) => new Set(ids).size === ids.length),
          confirm: z.literal(true),
        })
        .strict(),
      req.body,
    );
    const { rows } = await c.query(
      "SELECT id,class_id FROM assignments WHERE user_id=$1 AND id=ANY($2::uuid[]) FOR UPDATE",
      [req.userId, body.assignmentIds],
    );
    if (rows.length !== body.assignmentIds.length)
      fail(404, "One or more assignments were not found.");
    if (rows.some((r) => r.class_id))
      fail(
        409,
        "An assignment is already linked. Refresh and review again, or move it using Edit assignment.",
      );
    await c.query(
      "UPDATE assignments SET class_id=$3 WHERE user_id=$1 AND id=ANY($2::uuid[])",
      [req.userId, body.assignmentIds, target.id],
    );
    return { updated: rows.length };
  });
}
