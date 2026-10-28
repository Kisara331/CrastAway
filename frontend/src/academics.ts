import { request } from "./api";
export const classColors = [
  "sage",
  "teal",
  "blue",
  "plum",
  "amber",
  "rose",
] as const;
export type Semester = {
  id: string;
  name: string;
  start: string;
  end: string;
  archived: boolean;
};
export type CourseClass = {
  id: string;
  semester_id: string;
  name: string;
  code: string;
  instructor: string;
  description: string;
  location: string;
  color: (typeof classColors)[number];
  start: string;
  end: string;
  timezone: string;
  meetings: { days: number[]; start: string; end: string }[];
  archived: boolean;
};
export type Academics = {
  semesters: Semester[];
  classes: CourseClass[];
  activeSemesterId: string | null;
};
export const academicApi = {
  status: () => request<{ enabled: boolean }>("/academic/status"),
  list: () => request<Academics>("/academic"),
  saveSemester: (s: Omit<Semester, "id">, id?: string) =>
    request<Semester>("/academic/semesters" + (id ? "/" + id : ""), {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(s),
    }),
  saveClass: (c: Omit<CourseClass, "id">, id?: string) =>
    request<CourseClass>("/academic/classes" + (id ? "/" + id : ""), {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(c),
    }),
  active: (id: string | null) =>
    request("/academic/active-semester", {
      method: "PUT",
      body: JSON.stringify({ id }),
    }),
  organize: (id: string, assignmentIds: string[]) =>
    request("/academic/classes/" + id + "/assignments", {
      method: "PUT",
      body: JSON.stringify({ assignmentIds, confirm: true }),
    }),
};
