import {
  rankAssignments,
  remainingHours,
  dueLabel,
  daysUntil,
} from "./planner";
import type { Assignment } from "./planner";
export interface StudyBlock {
  kind: "study" | "break";
  assignmentId: string | null;
  minutes: number;
  reason: string;
}
export interface StudyPlan {
  summary: string;
  blocks: StudyBlock[];
  warnings: string[];
  tips: string[];
}
export interface Subtask {
  title: string;
  minutes: number;
  done: boolean;
}
export function fallbackPlan(
  assignments: Assignment[],
  minutes: number,
  session: number,
  breaks: number,
): StudyPlan {
  const blocks: StudyBlock[] = [];
  let left = Math.max(0, Math.floor(minutes));
  for (const a of rankAssignments(assignments).filter(
    (a) => a.progress < 100,
  )) {
    let work = Math.floor(remainingHours(a) * 60 + 1e-7);
    while (work > 0 && left > 0) {
      if (blocks.length && breaks > 0) {
        if (left <= breaks) break;
        blocks.push({
          kind: "break",
          assignmentId: null,
          minutes: breaks,
          reason: "Step away, stretch, and reset.",
        });
        left -= breaks;
      }
      const duration = Math.min(work, left, Math.max(1, session));
      blocks.push({
        kind: "study",
        assignmentId: a.id,
        minutes: duration,
        reason:
          dueLabel(a.due) +
          ". Ranked using deadline, grade weight, difficulty, and remaining work.",
      });
      work -= duration;
      left -= duration;
    }
  }
  return {
    summary: "A practical starting point based on your deadlines and workload.",
    blocks,
    warnings: assignments
      .filter((a) => a.progress < 100 && daysUntil(a.due) <= 2)
      .map((a) => a.title + ": " + dueLabel(a.due)),
    tips: [
      "Reassess your estimate after each session. Update assignment progress when you finish.",
      "If the workload will not fit before a deadline, contact your instructor early.",
    ],
  };
}
