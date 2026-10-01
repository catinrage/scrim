/**
 * Holds the branch back from the merge gate until the buildings' stills have been shot and looked at
 * (tools/scenarios/buildings.ts): what is drawn has not been seen yet. Removed with the commit that says they have.
 */
import { expect, test } from "bun:test";

test("the buildings' stills have been looked at", () => {
  expect("looked at").toBe("not yet");
});
