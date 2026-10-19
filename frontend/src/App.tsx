import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { buildStudyPlan, daysUntil, dueLabel, isAssignment, rankAssignments, remainingHours, storageKey } from './planner';
import type { Assignment } from './planner';
import { assignmentApi } from './api';

function load() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { assignments: [] as Assignment[], error: '' };
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.every(isAssignment) || new Set(parsed.map(a => a.id)).size !== parsed.length) throw new Error();
    return { assignments: parsed, error: '' };
  } catch { return { assignments: [] as Assignment[], error: 'Saved data could not be read. Your original data has not been overwritten. Reload after checking browser storage, or explicitly reset below.' }; }
}
const hoursLabel = (hours: number) => `${Number(hours.toFixed(1))}h`;
const emptyAssignment = (): Assignment => ({ id: crypto.randomUUID(), title: '', course: '', due: '', hours: 2, difficulty: 3, weight: 10, progress: 0 });

function AssignmentForm({ initial, courses, onSave, onClose }: { initial: Assignment; courses: string[]; onSave: (a: Assignment) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);
  function submit(event: FormEvent) {
    event.preventDefault();
    const cleaned = { ...draft, title: draft.title.trim(), course: draft.course.trim() };
    if (!isAssignment(cleaned)) { setError('Check all fields. Add a title, course, valid date, and numbers within the indicated ranges.'); return; }
    onSave(cleaned);
  }
  return <dialog ref={dialog} onCancel={onClose} className="assignment-dialog">
    <form onSubmit={submit}>
      <div className="flex items-center justify-between gap-4"><div><p className="eyebrow">MAKE ROOM FOR WHAT MATTERS</p><h2>{initial.title ? 'Edit assignment' : 'Add an assignment'}</h2></div><button type="button" className="icon-button" aria-label="Close form" onClick={onClose}>×</button></div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <label className="sm:col-span-2">Assignment title<input autoFocus required maxLength={160} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="e.g. Search algorithms homework" /></label>
        <label>Course<input required maxLength={80} list="courses" value={draft.course} onChange={e => setDraft({ ...draft, course: e.target.value })} placeholder="e.g. CS 4200" /><datalist id="courses">{courses.map(c => <option key={c} value={c} />)}</datalist></label>
        <label>Due date<input required type="date" value={draft.due} onChange={e => setDraft({ ...draft, due: e.target.value })} /></label>
        <label>Total estimated hours<input required type="number" min="0.25" max="1000" step="0.25" value={draft.hours} onChange={e => setDraft({ ...draft, hours: e.target.valueAsNumber })} /></label>
        <label>Grade weight (%)<input required type="number" min="0" max="100" step="0.1" value={draft.weight} onChange={e => setDraft({ ...draft, weight: e.target.valueAsNumber })} /></label>
        <label>Difficulty<select value={draft.difficulty} onChange={e => setDraft({ ...draft, difficulty: Number(e.target.value) })}>{['Very easy', 'Easy', 'Moderate', 'Challenging', 'Very challenging'].map((label, i) => <option value={i + 1} key={label}>{i + 1} — {label}</option>)}</select></label>
        <label>Progress (%)<input required type="number" min="0" max="100" step="1" value={draft.progress} onChange={e => setDraft({ ...draft, progress: e.target.valueAsNumber })} /></label>
      </div>
      {error && <p role="alert" className="mt-4 text-red-700">{error}</p>}
      <div className="mt-7 flex justify-end gap-3"><button type="button" className="secondary" onClick={onClose}>Cancel</button><button className="primary">Save assignment</button></div>
    </form>
  </dialog>;
}

export default function App() {
  const [legacy] = useState(load);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [readError, setReadError] = useState('');
  const [writeError, setWriteError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [legacyImported, setLegacyImported] = useState(false);
  const [editing, setEditing] = useState<Assignment | null>(null);
  const [course, setCourse] = useState('');
  const [filter, setFilter] = useState('active');
  const [search, setSearch] = useState('');
  const [budget, setBudget] = useState(2);
  const [now, setNow] = useState(() => new Date());
  const [notice, setNotice] = useState('');
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(timer); }, []);
  // PostgreSQL is the source of truth. Never overwrite legacy browser data.
  useEffect(() => {
    let cancelled = false;
    assignmentApi.list().then(data => {
      if (!cancelled) {
        if (!Array.isArray(data) || !data.every(isAssignment)) throw new Error('Invalid data returned by server');
        setAssignments(data);
        setReadError('');
      }
    }).catch(err => {
      if (!cancelled) setReadError(`Could not load assignments: ${err.message}. Check that Express and PostgreSQL are running.`);
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);
  async function importLegacy() {
    if (busy || !legacy.assignments.length) return;
    if (!window.confirm(`Import ${legacy.assignments.length} previously saved browser assignments into PostgreSQL? Existing database assignments will be kept.`)) return;
    setBusy(true); setWriteError('');
    try {
      let count = 0;
      for (const a of legacy.assignments) {
        if (assignments.some(item => item.id === a.id)) continue;
        try {
          const saved = await assignmentApi.create(a);
          setAssignments(old => old.some(item => item.id === saved.id) ? old : [...old, saved]);
          count++;
        } catch (err) {
          if (!(err instanceof Error) || !err.message.includes('already exists')) throw err;
        }
      }
      setLegacyImported(true);
      setNotice(`${count} browser assignments imported.`);
    } catch (err) {
      setWriteError(`Import interrupted: ${err instanceof Error ? err.message : 'Unknown error'}. Already imported records remain saved; you can retry.`);
    } finally { setBusy(false); }
  }
  const courses = [...new Set(assignments.map(a => a.course))].sort();
  const active = rankAssignments(assignments.filter(a => a.progress < 100), now);
  const next = active[0];
  const shown = rankAssignments(assignments.filter(a => (!course || a.course === course) && (filter === 'all' || (filter === 'done' ? a.progress === 100 : a.progress < 100)) && `${a.title} ${a.course}`.toLowerCase().includes(search.toLowerCase())), now);
  const plan = buildStudyPlan(assignments, budget, now);
  async function save(a: Assignment) {
    if (busy) return;
    setBusy(true); setWriteError('');
    try {
      const exists = assignments.some(item => item.id === a.id);
      const saved = exists ? await assignmentApi.update(a) : await assignmentApi.create(a);
      setAssignments(old => exists ? old.map(item => item.id === saved.id ? saved : item) : [...old, saved]);
      setEditing(null); setNotice('Assignment saved to database.');
    } catch (err) {
      setWriteError(`Unable to save assignment: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally { setBusy(false); }
  }
  async function remove(a: Assignment) {
    if (busy || !window.confirm(`Delete “${a.title}”?`)) return;
    setBusy(true); setWriteError('');
    try {
      await assignmentApi.remove(a.id);
      setAssignments(old => old.filter(item => item.id !== a.id));
      setNotice('Assignment deleted from database.');
    } catch (err) {
      setWriteError(`Unable to delete assignment: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally { setBusy(false); }
  }
  return <div className="min-h-screen">
    <header className="border-b border-stone-200 bg-white"><div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-5 lg:px-10"><a href="#" className="flex items-center gap-3 font-bold text-green-950"><span className="brand-mark">✓</span><span>Smart Assignment<br className="sm:hidden" /> Planner</span></a><span className="rounded-full bg-stone-100 px-3 py-2 text-xs text-stone-600">Personal workspace</span></div></header>
    <main className="mx-auto max-w-7xl px-5 py-9 lg:px-10 lg:py-12">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-5"><div><p className="eyebrow">YOUR SEMESTER, A LITTLE CLEARER</p><h1>Less overwhelm.<br className="sm:hidden" /> More progress.</h1><p className="mt-3 text-stone-500">A clear place to start, and a plan to keep moving.</p></div><button className="primary" disabled={!!readError || loading || busy} onClick={() => setEditing(emptyAssignment())}>＋ Add assignment</button></div>
      {loading && <p role="status" className="mb-5">Loading assignments from PostgreSQL…</p>}
      {(readError || writeError) && <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">{readError || writeError}</div>}
      {legacy.error && <div role="alert" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950">{legacy.error} The browser's original data has not been changed.</div>}
      {!loading && !readError && legacy.assignments.length > 0 && !legacyImported &&
        <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950">
          <p>{legacy.assignments.length} assignment(s) from your earlier browser-only planner are still saved locally. Import them into PostgreSQL if you want to keep them in this version.</p>
          <button className="secondary mt-3" disabled={busy} onClick={importLegacy}>Import saved browser assignments</button>
        </div>}
      <div className="mb-7 grid grid-cols-2 gap-3 lg:grid-cols-4">{[['Active assignments', active.length], ['Due within 7 days', active.filter(a => daysUntil(a.due, now) >= 0 && daysUntil(a.due, now) <= 7).length], ['Work remaining', hoursLabel(active.reduce((sum, a) => sum + remainingHours(a), 0))], ['Completed', assignments.filter(a => a.progress === 100).length]].map(([label, value]) => <section className="stat" key={label}><p className="text-xs font-medium text-stone-500">{label}</p><p className="mt-3 text-3xl font-semibold tracking-tight">{value}</p></section>)}</div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0">
          <section className="focus-card"><p className="text-xs font-semibold tracking-widest text-emerald-200">YOUR NEXT BEST STEP</p><h2 className="mt-4 text-2xl text-white">{next?.title || (assignments.length ? 'You’re all caught up.' : 'Start with one assignment.')}</h2><p className="mt-3 max-w-xl text-sm leading-6 text-emerald-50/80">{next ? `${next.course} · ${dueLabel(next.due, now)} · ${hoursLabel(remainingHours(next))} remaining. Ranked using deadline urgency, grade weight (${next.weight}%), difficulty (${next.difficulty}/5), and remaining work.` : assignments.length ? 'All your assignments are complete. Take a breather, or add what’s coming next.' : 'Add a deadline and a time estimate. We’ll help you decide what deserves your attention first.'}</p><button className="mt-5 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-green-950 disabled:opacity-50" disabled={!!readError || loading || busy} onClick={() => setEditing(next || emptyAssignment())}>{next ? 'Update progress ↗' : 'Add your first task ↗'}</button></section>
          <section className="panel mt-6"><div className="flex flex-wrap items-center justify-between gap-3"><h2>Your assignments</h2><span className="text-xs text-stone-500">Sorted by priority</span></div><div className="my-5 grid gap-3 sm:grid-cols-[1fr_auto_auto]"><input aria-label="Search assignments" placeholder="Search assignments…" value={search} onChange={e => setSearch(e.target.value)} /><select aria-label="Filter by course" value={course} onChange={e => setCourse(e.target.value)}><option value="">All courses</option>{courses.map(c => <option key={c}>{c}</option>)}</select><select aria-label="Filter by status" value={filter} onChange={e => setFilter(e.target.value)}><option value="active">Active</option><option value="done">Completed</option><option value="all">All statuses</option></select></div>
            {!shown.length && <div className="rounded-xl border border-dashed border-stone-300 px-5 py-12 text-center"><p className="font-semibold">{assignments.length ? 'No assignments match this view.' : 'Your semester starts here.'}</p><p className="mt-2 text-sm text-stone-500">{assignments.length ? 'Try another course, status, or search.' : 'Add your first assignment to build your study plan.'}</p></div>}
            <div className="divide-y divide-stone-100">{shown.map(a => <article key={a.id} className="py-5"><div className="flex items-start justify-between gap-4"><div className="min-w-0"><p className="mb-1 text-xs font-semibold uppercase tracking-wider text-emerald-700">{a.course}</p><h3 className="break-words font-semibold">{a.title}</h3></div><span className={`badge ${a.progress === 100 ? 'complete' : daysUntil(a.due, now) <= 1 ? 'urgent' : ''}`}>{a.progress === 100 ? 'Completed' : dueLabel(a.due, now)}</span></div><div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500"><span>Due {new Date(`${a.due}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span><span>{hoursLabel(remainingHours(a))} left</span><span>Difficulty {a.difficulty}/5</span><span>{a.weight}% of grade</span></div><div className="mt-4 flex items-center gap-3"><progress className="h-1.5 flex-1" value={a.progress} max="100" aria-label={`${a.title} progress`} /><span className="text-xs text-stone-500">{a.progress}%</span></div><div className="mt-3 flex flex-wrap gap-4 text-xs font-semibold"><button className="text-emerald-800" disabled={busy || loading} onClick={() => setEditing(a)}>Edit</button><button className="text-emerald-800" disabled={busy || loading} onClick={() => { void save({ ...a, progress: a.progress === 100 ? 0 : 100 }); }}>{a.progress === 100 ? 'Reopen' : 'Mark complete'}</button><button className="text-stone-500" disabled={busy || loading} onClick={() => { void remove(a); }}>Delete</button></div></article>)}</div>
          </section>
        </div>
        <aside className="panel"><p className="eyebrow">ONE SESSION AT A TIME</p><h2>Today’s study plan</h2><p className="mt-2 text-sm leading-6 text-stone-500">Choose the time you have. Start at the top and work your way down.</p><label className="mt-5">Available study time<select value={budget} onChange={e => setBudget(Number(e.target.value))}>{[0.5, 1, 1.5, 2, 3, 4, 6, 8].map(h => <option value={h} key={h}>{h} {h === 1 ? 'hour' : 'hours'}</option>)}</select></label><ol className="mt-6 space-y-5">{plan.map(({ assignment: a, hours }, i) => <li className="flex gap-3" key={a.id}><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-xs font-bold text-emerald-800">{i + 1}</span><div className="min-w-0"><p className="break-words text-sm font-semibold">{a.title}</p><p className="mt-1 text-xs text-stone-500">{a.course} · {Math.round(hours * 60)} min</p></div></li>)}</ol>{!plan.length && <p className="mt-6 text-sm text-stone-500">Your plan will appear when you have active assignments.</p>}<div className="mt-6 border-t border-stone-200 pt-4 text-xs leading-5 text-stone-500">{plan.length > 0 && <p className="mb-2 font-semibold text-stone-700">{hoursLabel(plan.reduce((sum, item) => sum + item.hours, 0))} planned of {hoursLabel(budget)} available</p>}This is a suggested work order, not a calendar schedule. Progress updates when you edit or complete an assignment.</div></aside>
      </div>
      <footer className="mt-8 flex flex-wrap justify-between gap-3 text-xs text-stone-500"><p>Built for your next small win.</p><p>{readError || writeError ? 'Database connection needs attention' : 'Saved in PostgreSQL'} · Rule-based recommendations</p></footer><p role="status" className="sr-only">{notice}</p>
    </main>{editing && <AssignmentForm key={editing.id} initial={editing} courses={courses} onSave={save} onClose={() => setEditing(null)} />}
  </div>;
}
