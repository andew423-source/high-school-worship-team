// The term roster stores numeric grades 1–3. Keep school level term-specific.
export function rosterGrade(row: { grade: number; note: string | null }) {
  return row.grade === 3 && /^\[중3\](?:\s|$)/.test(row.note ?? "") ? 0 : row.grade;
}

export function gradeLabel(grade: number) {
  return grade === 0 ? "중3" : grade + "학년";
}
