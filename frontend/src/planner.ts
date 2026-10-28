export interface Assignment {
  class_id?: string | null;
  id: string; title: string; course: string; due: string;
  hours: number; difficulty: number; weight: number; progress: number;
}
export const storageKey = 'smart-assignment-planner.v1';
export function daysUntil(due: string, now = new Date()): number {
  const date = new Date(`${due}T00:00:00`);
  return Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}
export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00`);
  return !Number.isNaN(date.getTime()) && date.getFullYear() === Number(value.slice(0, 4)) && date.getMonth() + 1 === Number(value.slice(5, 7)) && date.getDate() === Number(value.slice(8, 10));
}
export function isAssignment(value: unknown): value is Assignment {
  if (!value || typeof value !== 'object') return false;
  const a = value as Assignment;
  return typeof a.id === 'string' && typeof a.title === 'string' && !!a.title.trim() && typeof a.course === 'string' && !!a.course.trim() && typeof a.due === 'string' && validDate(a.due) && Number.isFinite(a.hours) && a.hours > 0 && a.hours <= 1000 && Number.isInteger(a.difficulty) && a.difficulty >= 1 && a.difficulty <= 5 && Number.isFinite(a.weight) && a.weight >= 0 && a.weight <= 100 && Number.isFinite(a.progress) && a.progress >= 0 && a.progress <= 100;
}
export const remainingHours = (a: Assignment) => a.hours * (1 - a.progress / 100);
export function priority(a: Assignment, now = new Date()): number {
  if (a.progress === 100) return -1;
  const days = daysUntil(a.due, now);
  const urgency = days < 0 ? 100 + Math.min(-days, 30) : 70 / (days + 1);
  return urgency + a.weight * 0.3 + a.difficulty * 3 + Math.min(remainingHours(a), 20);
}
export function rankAssignments(assignments: Assignment[], now = new Date()): Assignment[] {
  return [...assignments].sort((a, b) => priority(b, now) - priority(a, now) || a.due.localeCompare(b.due) || a.title.localeCompare(b.title));
}
export function dueLabel(due: string, now = new Date()): string {
  const days = daysUntil(due, now);
  return days < 0 ? `${-days}d overdue` : days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : `Due in ${days} days`;
}
export function buildStudyPlan(assignments: Assignment[], budget: number, now = new Date()) {
  let remaining = Math.max(0, budget);
  return rankAssignments(assignments, now).filter(a => a.progress < 100).flatMap(assignment => {
    const hours = Math.min(remainingHours(assignment), remaining);
    remaining -= hours;
    return hours > 0.001 ? [{ assignment, hours }] : [];
  });
}
