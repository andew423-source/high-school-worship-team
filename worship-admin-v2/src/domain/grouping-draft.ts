/** Apply a successful deactivation to the in-progress draft, retaining other edits. */
export function removeInactiveStudentFromDraft<T extends { studentIds: string[] }>(groups: T[], studentId: string): T[] {
  return groups.map(group => group.studentIds.includes(studentId)
    ? { ...group, studentIds: group.studentIds.filter(id => id !== studentId) }
    : group);
}
