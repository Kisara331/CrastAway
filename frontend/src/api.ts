import type { Assignment } from './planner';

const apiOrigin = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${apiOrigin}/api${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options?.headers }
  });
  if (!response.ok) {
    let message = `API request failed (${response.status})`;
    try { const body = await response.json(); if (body.error) message = body.error; } catch { /* no JSON error */ }
    throw new Error(message);
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export const assignmentApi = {
  list: () => request<Assignment[]>('/assignments'),
  create: (assignment: Assignment) => request<Assignment>('/assignments', {
    method: 'POST', body: JSON.stringify(assignment)
  }),
  update: (assignment: Assignment) => request<Assignment>(`/assignments/${encodeURIComponent(assignment.id)}`, {
    method: 'PUT', body: JSON.stringify(assignment)
  }),
  remove: (id: string) => request<void>(`/assignments/${encodeURIComponent(id)}`, { method: 'DELETE' })
};
