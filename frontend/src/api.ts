import type { Assignment } from "./planner";
import { supabase } from "./auth/supabase";

const apiOrigin = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

export async function request<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  if (!supabase) throw new Error("Account access is not configured yet.");
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || !session) throw new Error("Please log in to continue.");
  const response = await fetch(`${apiOrigin}/api${path}`, {
    ...options,
    signal: options?.signal ?? AbortSignal.timeout(45000),
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
      Authorization: `Bearer ${session.access_token}`,
    },
  });
  const current = await supabase.auth.getSession();
  if (current.data.session?.user.id !== session.user.id) {
    throw new Error(
      "Your account changed. Please try again in your current workspace.",
    );
  }
  if (response.status === 401) {
    await supabase.auth.signOut({ scope: "local" });
    throw new Error("Your session has expired. Please log in again.");
  }
  if (!response.ok) {
    let message = `API request failed (${response.status})`;
    try {
      const body = await response.json();
      if (body.error) message = body.error;
    } catch {
      /* no JSON error */
    }
    throw new Error(message);
  }
  return response.status === 204
    ? (undefined as T)
    : (response.json() as Promise<T>);
}

export const assignmentApi = {
  list: () => request<Assignment[]>("/assignments"),
  create: (assignment: Assignment) =>
    request<Assignment>("/assignments", {
      method: "POST",
      body: JSON.stringify(assignment),
    }),
  update: (assignment: Assignment) =>
    request<Assignment>(`/assignments/${encodeURIComponent(assignment.id)}`, {
      method: "PUT",
      body: JSON.stringify(assignment),
    }),
  remove: (id: string) =>
    request<void>(`/assignments/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
};
