import test from "node:test";
import assert from "node:assert/strict";
import { eligibleStageStudentIds } from "../src/domain/stage-eligibility.ts";

const students = [
  { id: "a", team: "SINGER", active: true },
  { id: "b", team: "SINGER", active: false },
  { id: "c", team: "SESSION", active: true },
  { id: "d", team: "SINGER", active: true },
];
test("ordinary weeks require current active singer membership and recognized attendance", () => {
  const input = { students, attendance: [{ term_student_id: "a", status: "PRESENT" }, { term_student_id: "b", status: "PRESENT" }, { term_student_id: "c", status: "PRESENT" }, { term_student_id: "d", status: "LATE" }], cancelled: false, lateCountsAsPresent: false };
  assert.deepEqual([...eligibleStageStudentIds(input)], ["a"]);
  assert.deepEqual([...eligibleStageStudentIds({ ...input, lateCountsAsPresent: true })], ["a", "d"]);
  assert.deepEqual([...eligibleStageStudentIds({ ...input, includeStudentsWhenCancelled: true })], ["a"]);
});
test("cancelled weeks default to no students; opt-in uses active singers without attendance", () => {
  const input = { students, attendance: [], cancelled: true, lateCountsAsPresent: false };
  assert.equal(eligibleStageStudentIds(input).size, 0);
  assert.deepEqual([...eligibleStageStudentIds({ ...input, includeStudentsWhenCancelled: true })], ["a", "d"]);
  assert.equal(eligibleStageStudentIds({ ...input, includeStudentsWhenCancelled: true, staffOnly: true }).size, 0);
});
test("reactivation changes eligibility without mutating roster or historical attendance", () => {
  const attendance = [{ term_student_id: "b", status: "PRESENT" }];
  const input = { students, attendance, cancelled: false, lateCountsAsPresent: false };
  assert.equal(eligibleStageStudentIds(input).size, 0);
  assert.deepEqual([...eligibleStageStudentIds({ ...input, students: students.map(student => ({ ...student, active: true })) })], ["b"]);
  assert.equal(students[1].active, false);
  assert.deepEqual(attendance, [{ term_student_id: "b", status: "PRESENT" }]);
});
