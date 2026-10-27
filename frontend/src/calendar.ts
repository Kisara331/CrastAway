import { request } from "./api";
export type Window = { days: number[]; start: string; end: string };
export type Preferences = {
  timezone: string;
  bedtime: string;
  wakeTime: string;
  windows: Window[];
  protectedTime: Window[];
  maxDailyMinutes: number;
  sessionMinutes: number;
  breakMinutes: number;
  breakEvery: number;
  bufferMinutes: number;
};
export type EventData = {
  title: string;
  category: string;
  date: string;
  start: string;
  end: string;
  repeatDays: number[];
  until: string | null;
};
export type CalendarEvent = {
  id: string;
  data: EventData & { exceptions?: Record<string, EventData | null> };
};
export type Occurrence = {
  source?: string;
  classId?: string;
  color?: string;
  location?: string;
  timezone?: string;
  id: string;
  occurrence: string;
  title: string;
  category: string;
  start: number;
  end: number;
};
export type Session = {
  id: string;
  assignment_id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  status: "planned" | "active" | "completed" | "missed" | "canceled";
  reason: string;
  actual_start?: string;
  actual_end?: string;
};
export type RecoverySummary = {
  remainingMinutes: number;
  availableMinutes: number;
  newCapacityMinutes: number;
  missedCount: number;
  conflictCount: number;
  overdueCount: number;
  unscheduledMinutes: number;
};
export type AdaptiveTarget =
  | { assignmentId: string; sessionId?: never }
  | { sessionId: string; assignmentId?: never };
export type AdaptiveAnalysis = {
  target: AdaptiveTarget;
  title: string;
  futureMinutes: number;
  futureSessionCount: number;
  canStart: boolean;
  readyAt: string | null;
  recommendation: Session | null;
  startReason: string;
  timing: {
    actualStart: string;
    actualEnd: string;
    elapsedMinutes: number;
    unusedMinutes: number;
    remainingMinutes: number;
    endsAt: string;
  } | null;
};
export type Proposal = {
  id: string;
  expires_at: string;
  data: {
    mode?: "recovery" | "adaptive";
    explanation?: string;
    action?: "start" | "reorganize" | "free";
    target?: AdaptiveTarget;
    completion?: {
      title: string;
      futureMinutes: number;
      futureSessionCount: number;
      timing: AdaptiveAnalysis["timing"];
    };
    cancelIds?: string[];
    summary?: RecoverySummary;
    changes?: {
      added: Session[];
      removed: Session[];
      moved: { before: Session; after: Session }[];
      unchanged: number;
    };
    priorities?: {
      assignmentId: string;
      title: string;
      due: string;
      remainingMinutes: number;
      scheduledMinutes: number;
      unscheduledMinutes: number;
    }[];
    from: string;
    to: string;
    timezone: string;
    sessions: Session[];
    totalMinutes: number;
    coveredAssignments: number;
    warnings: string[];
    unscheduled: {
      assignmentId: string;
      title: string;
      minutes: number;
      reason: string;
    }[];
  };
};
export type CalendarData = {
  preferences: Preferences;
  events: CalendarEvent[];
  occurrences: Occurrence[];
  sessions: Session[];
  proposal: Proposal | null;
  assignments: { id: string; title: string; due: string; progress: number }[];
};
export const calendarApi = {
  status: () => request<{ enabled: boolean }>("/calendar/status"),
  load: (from: string, to: string) =>
    request<CalendarData>(`/calendar?from=${from}&to=${to}`),
  preferences: (data: Preferences) =>
    request("/calendar/preferences", {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  event: (data: EventData, id?: string, occurrence?: string) =>
    request(
      "/calendar/events" +
        (id ? `/${id}` : "") +
        (occurrence ? `?occurrence=${occurrence}` : ""),
      { method: id ? "PUT" : "POST", body: JSON.stringify(data) },
    ),
  deleteEvent: (id: string, occurrence?: string) =>
    request(
      `/calendar/events/${id}` +
        (occurrence ? `?occurrence=${occurrence}` : ""),
      { method: "DELETE" },
    ),
  adaptive: (target: AdaptiveTarget) =>
    request<AdaptiveAnalysis>(
      "/calendar/adaptive?" +
        new URLSearchParams(target as Record<string, string>).toString(),
    ),
  adaptivePreview: (
    target: AdaptiveTarget,
    action: "start" | "reorganize" | "free",
  ) =>
    request<Proposal>("/calendar/proposals", {
      method: "POST",
      body: JSON.stringify({
        mode: "adaptive",
        target,
        action,
      }),
    }),
  recovery: () =>
    request<{
      from: string;
      to: string;
      summary: RecoverySummary;
      warnings: string[];
    }>("/calendar/recovery"),
  preview: (from: string, mode: "week" | "recovery" = "week") =>
    request<Proposal>("/calendar/proposals", {
      method: "POST",
      body: JSON.stringify({ from, mode }),
    }),
  accept: (id: string) =>
    request(`/calendar/proposals/${id}/accept`, { method: "POST" }),
  cancel: (id: string) =>
    request(`/calendar/proposals/${id}`, { method: "DELETE" }),
  session: (id: string, status: string) =>
    request(`/calendar/sessions/${id}`, {
      method: "PUT",
      body: JSON.stringify({ status }),
    }),
};
export * from "./calendar-dates";
