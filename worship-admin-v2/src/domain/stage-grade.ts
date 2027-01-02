type RosterMember = { id: string; grade: number; active: boolean; department: "FIRST" | "SECOND" };
type Exception = { termStudentId: string; kind: "FORCE_STAGE" | "MOVE_DEPARTMENT" | "EXCLUDE_STAGE" };

export function gradeExclusion<T extends Exception>(
  students: RosterMember[], overrides: T[], grade: number, exclude: boolean,
) {
  const members = students.filter(student => student.active && student.grade === grade);
  const ids = new Set(members.map(student => student.id));
  const retained = overrides.filter(item => !ids.has(item.termStudentId) ||
    item.kind === "MOVE_DEPARTMENT" || (!exclude && item.kind === "FORCE_STAGE"));
  const additions = exclude ? members.map(student => ({
    termStudentId: student.id, department: student.department, kind: "EXCLUDE_STAGE" as const,
  })) : [];
  return { ids, next: [...retained, ...additions] };
}
