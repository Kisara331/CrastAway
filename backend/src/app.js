import express from 'express';
import cors from 'cors';
import { pool } from './db.js';
import { validAssignment, validId } from './validation.js';

export const app = express();
const origins = (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map(s => s.trim());
app.use(cors({ origin: origins }));
app.use(express.json({ limit: '16kb' }));

const fields = 'id, title, course, due, hours, difficulty, weight, progress';
const selectFields = "id, title, course, to_char(due, 'YYYY-MM-DD') AS due, hours, difficulty, weight, progress";
const params = a => [a.id, a.title.trim(), a.course.trim(), a.due, a.hours, a.difficulty, a.weight, a.progress];

app.get('/api/health', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ status: 'ok', database: 'connected' }); }
  catch { res.status(503).json({ error: 'Database unavailable' }); }
});

app.get('/api/assignments', async (_req, res, next) => {
  try {
    const result = await pool.query(`SELECT ${selectFields} FROM assignments ORDER BY due ASC, created_at ASC`);
    res.json(result.rows);
  } catch (err) { next(err); }
});

app.post('/api/assignments', async (req, res, next) => {
  if (!validAssignment(req.body)) return res.status(400).json({ error: 'Invalid assignment data' });
  try {
    const a = req.body;
    const result = await pool.query(
      `INSERT INTO assignments (${fields}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${selectFields}`,
      params(a)
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Assignment already exists' });
    next(err);
  }
});

app.put('/api/assignments/:id', async (req, res, next) => {
  if (!validId(req.params.id) || !validAssignment(req.body) || req.params.id !== req.body.id)
    return res.status(400).json({ error: 'Invalid assignment data or ID' });
  try {
    const a = req.body;
    const result = await pool.query(
      `UPDATE assignments SET title=$2,course=$3,due=$4,hours=$5,difficulty=$6,weight=$7,progress=$8
       WHERE id=$1 RETURNING ${selectFields}`, params(a)
    );
    if (!result.rowCount) return res.status(404).json({ error: 'Assignment not found' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

app.delete('/api/assignments/:id', async (req, res, next) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Invalid assignment ID' });
  try {
    const result = await pool.query('DELETE FROM assignments WHERE id=$1 RETURNING id', [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Assignment not found' });
    res.status(204).end();
  } catch (err) { next(err); }
});

app.use((err, _req, res, _next) => {
  console.error('API error:', err);
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  res.status(500).json({ error: 'Internal server error' });
});
