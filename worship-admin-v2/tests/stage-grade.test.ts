import test from "node:test";
import assert from "node:assert/strict";
import { gradeExclusion } from "../src/domain/stage-grade.ts";
import { rosterGrade } from "../src/domain/grade.ts";

const students = [
  { id: "a", grade: rosterGrade({ grade: 3, note: "[중3]" }), active: true, department: "FIRST" },
  { id: "b", grade: 0, active: true, department: "SECOND" },
  { id: "c", grade: rosterGrade({ grade: 3, note: null }), active: true, department: "FIRST" },
  { id: "d", grade: 0, active: false, department: "FIRST" },
] as const;
const overrides = [
  { termStudentId: "a", kind: "FORCE_STAGE" },
  { termStudentId: "a", kind: "MOVE_DEPARTMENT" },
  { termStudentId: "b", kind: "EXCLUDE_STAGE" },
  { termStudentId: "c", kind: "EXCLUDE_STAGE" },
] as const;

test("두 예배 중3만 제외하고 부서 이동과 고3 개인 설정을 유지한다", () => {
  const result = gradeExclusion([...students], [...overrides], 0, true);
  assert.deepEqual([...result.ids], ["a", "b"]);
  assert.deepEqual(result.next, [overrides[1], overrides[3],
    { termStudentId: "a", department: "FIRST", kind: "EXCLUDE_STAGE" },
    { termStudentId: "b", department: "SECOND", kind: "EXCLUDE_STAGE" }]);
  assert.deepEqual(gradeExclusion([...students], result.next, 0, true).next, result.next);
  assert.deepEqual(gradeExclusion([...students], result.next, 0, false).next, [overrides[1], overrides[3]]);
});
