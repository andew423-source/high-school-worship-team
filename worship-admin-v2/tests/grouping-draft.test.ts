import test from "node:test";
import assert from "node:assert/strict";
import { removeInactiveStudentFromDraft } from "../src/domain/grouping-draft.ts";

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
