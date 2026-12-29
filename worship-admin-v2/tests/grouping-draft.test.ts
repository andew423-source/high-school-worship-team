import test from "node:test";
import assert from "node:assert/strict";
import { moveDraftStudent, removeInactiveStudentFromDraft } from "../src/domain/grouping-draft.ts";

test("deactivation retains unsaved moves, staff assignments and group settings without rewriting the source", () => {
  const draft = [
    { id: "one", name: "Edited name", sortOrder: 1, studentIds: ["moved-student", "leaving"], staffIds: ["new-staff"], max: 8 },
    { id: "two", name: "Second", sortOrder: 0, studentIds: ["remaining"], staffIds: ["another-staff"], max: 6 },
  ];
  const result = removeInactiveStudentFromDraft(draft, "leaving");
  assert.deepEqual(result[0], { ...draft[0], studentIds: ["moved-student"] });
  assert.equal(result[1], draft[1]);
  assert.deepEqual(draft[0].studentIds, ["moved-student", "leaving"]);
  assert.deepEqual(removeInactiveStudentFromDraft(result, "leaving"), result);
});

test("빈 조에서 시작해 배정, 조 이동, 미배정 복귀를 지원한다", () => {
  const empty = ["a", "b"].map(id => ({ id, studentIds: [] as string[], staffIds: [id], servantId: undefined as string | undefined }));
  const first = moveDraftStudent(empty, "one", "a");
  first[0].servantId = "one";
  const second = moveDraftStudent(first, "one", "b");
  assert.deepEqual(second.map(group => group.studentIds), [[], ["one"]]);
  assert.equal(second[0].servantId, undefined);
  assert.equal(first[0].servantId, "one");
  assert.deepEqual(moveDraftStudent(second, "one", "b"), second);
  assert.deepEqual(moveDraftStudent(second, "one", "unknown"), second);
  assert.deepEqual(moveDraftStudent(second, "one", null), empty);
});
