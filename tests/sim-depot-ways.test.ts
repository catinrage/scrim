/**
 * The Depot's other ways in, against the guards' brain (tests/depot-ways.ts; the warehouse's way is the clean win of
 * tests/sim-depot-guards.test.ts): a careful thief takes each from the street to the dark second office, a door
 * from the corridor and the safe, and no guard so much as wonders. The windows are found, not written down
 * (tests/depot-thief.ts `careful`): a guard retuned changes when he goes, never whether he can.
 */
import { describe, expect, test } from "bun:test";
import { BLOCKS, ROOMS } from "../src/maps/depot";
import { DOOR } from "../src/sim/doors/door";
import { HEIST_PHASE, HEIST_RESULT } from "../src/sim/heist/types";
import { alerts, careful, night, noticed, type Night } from "./depot-thief";
import { WAYS } from "./depot-ways";
import { of } from "./sim-fixtures";

/** He stands in the dark office, nobody the wiser, every door of the west yard shut behind him (the east yard's guards come and go through theirs). */
function expectInUnnoticed(n: Night): void {
  const t = n.thief();
  const R = ROOMS.officeB;
  expect({ x: t.x >= R.x0 && t.x < R.x1, y: t.y >= R.y0 && t.y < R.y1 }).toEqual({ x: true, y: true });
  expect(noticed(n)).toBe(false);
  expect(alerts(n)).toEqual([]);
  expect(n.st()).toMatchObject({ result: HEIST_RESULT.Playing, phase: HEIST_PHASE.Stealth, alarms: 0, seen: 0, suspicions: [] });
  expect(n.sim.world.all(DOOR).filter((d) => d.open && d.tx < BLOCKS.divider.x0).map((d) => [d.tx, d.ty])).toEqual([]);
}

describe("the Depot's ways in, against the guards' brain", () => {
  test("the back: the gap, up the fence, behind the skip while the back guard passes, the back door's lock, the corridor — unnoticed", () => {
    const n = night();
    careful(n, WAYS.back);
    expectInUnnoticed(n);
    // One lock picked: the back door's.
    expect(of(n.log, "door").filter((e) => e.what === "unlock").map((e) => e.soldierId)).toEqual([n.thief().id]);
  }, 120_000);

  test("the yard: the gap, the dark along the south wall, the dark lane, the front door while the lobby guard walks his round, the door behind his desk — unnoticed", () => {
    const n = night();
    careful(n, WAYS.yard);
    expectInUnnoticed(n);
    // No lock on this way.
    expect(of(n.log, "door").filter((e) => e.what === "unlock")).toEqual([]);
  }, 120_000);
});
