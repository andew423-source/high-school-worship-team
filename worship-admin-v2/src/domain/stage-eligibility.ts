/** Current eligibility, independent of historical candidate snapshots. */
export function eligibleStageStudentIds(input: {
  students: Array<{ id: string; active?: boolean; team: string }>;
  attendance: Array<{ term_student_id: string; status: string }>;
  cancelled: boolean;
  includeStudentsWhenCancelled?: boolean;
  staffOnly?: boolean;
  lateCountsAsPresent: boolean;
}): Set<string> {
  if (input.staffOnly || (input.cancelled && !input.includeStudentsWhenCancelled)) return new Set();
  const attended = new Set(input.attendance.filter(row => row.status === "PRESENT" || (input.lateCountsAsPresent && row.status === "LATE")).map(row => row.term_student_id));
  return new Set(input.students.filter(student => student.active !== false && student.team === "SINGER" && (input.cancelled || attended.has(student.id))).map(student => student.id));
}
