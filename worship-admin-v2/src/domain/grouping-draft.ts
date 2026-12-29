/** Apply a successful deactivation to the in-progress draft, retaining other edits. */
export function removeInactiveStudentFromDraft<T extends { studentIds: string[] }>(groups: T[], studentId: string): T[] {
  return groups.map(group => group.studentIds.includes(studentId)
    ? { ...group, studentIds: group.studentIds.filter(id => id !== studentId) }
    : group);
}

/** A null destination returns the student to the unassigned pool. */
export function moveDraftStudent<T extends { id: string; studentIds: string[]; servantId?: string }>(
  groups: T[], studentId: string, destination: string | null,
): T[] {
  if (destination !== null && !groups.some(group => group.id === destination)) return groups;
  return groups.map(group => {
    if (group.id === destination) {
      return group.studentIds.includes(studentId) ? group : { ...group, studentIds: [...group.studentIds, studentId] };
    }
    if (!group.studentIds.includes(studentId)) return group;
    return {
      ...group,
      servantId: group.servantId === studentId ? undefined : group.servantId,
      studentIds: group.studentIds.filter(id => id !== studentId),
    };
  });
}
