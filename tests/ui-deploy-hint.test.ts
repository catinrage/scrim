/**
 * The HUD's hint with a deployable up in hand (ui/deploy-hint.ts): nothing
 * where it may go; "Too close to another mine" within a mine's spacing of
 * another; no wall in reach for a tripwire; nothing for anything else in hand.
 * The drone says exactly why it can't launch (the playtest): under a roof, no
 * room ahead — and a station's table why not yet (ui/drone-hints.ts); a press
 * where it cannot go is refused with the same reason (`deployRefused`).
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { DRONES } from "../src/sim/content";
import { MINE } from "../src/sim/deployables/mine";
import { MIN_CHARGE } from "../src/sim/drone/station";
import { deployHint } from "../src/ui/deploy-hint";
import { droneHint } from "../src/ui/drone-hints";
import { droneSim, drones, pilotAt, station, STATION, WALL_X } from "./drone-fixtures";
import { addAt, cmd, of, rangeSim, runTicks } from "./sim-fixtures";

function holding(item: string, x: number, y: number, aim = 0) {
  const sim = rangeSim();
  const s = addAt(sim, x, y, { aim });
  sim.give(s.id, item);
  s.hand = s.items.find((i) => i.def === item)!.uid;
  s.drawTimer = 0;
  return { sim, s };
}

describe("the deploy hint", () => {
  test("none where it may go; too close to another mine within its spacing", () => {
    const { sim, s } = holding("ap-mine", 10, 4.5);
    expect(deployHint(sim, s)).toBe("");
    MINE.deploy!(sim, s, "ap-mine", { x: 11.5, y: 4.5, z: 0, angle: 0 });
    expect(deployHint(sim, s)).toBe("Too close to another mine");
    s.aim = Math.PI;
    expect(deployHint(sim, s)).toBe("");
  });

  test("a tripwire with no wall in reach says so; with one ahead, nothing", () => {
    const { sim, s } = holding("tripwire", 10, 4.5, 0);
    expect(deployHint(sim, s)).toMatch(/No wall in reach/);
    s.y = 7.2;
    s.aim = Math.PI / 2;
    expect(deployHint(sim, s)).toBe("");
  });

  test("nothing with a gun in hand", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10, 4.5, { primary: "carbine" });
    expect(deployHint(sim, s)).toBe("");
  });

  test("the drone says exactly why it can't launch: under a roof, no room ahead; in the open, nothing", () => {
    const sim = droneSim();
    // In the arcade (covered): its spot is under the roof.
    const s = pilotAt(sim, 22.5, 33.5, 0);
    expect(deployHint(sim, s)).toBe("Can't launch under a roof");
    // Nose to the thick wall: no floor ahead for it.
    s.x = WALL_X - 0.5;
    s.y = 20.5;
    expect(deployHint(sim, s)).toBe("Can't launch: no room ahead");
    s.x = 40.5;
    expect(deployHint(sim, s)).toBe("");
  });

  test("a launch pressed under a roof is refused with its reason, and nothing starts", () => {
    const sim = droneSim();
    const s = pilotAt(sim, 22.5, 33.5, 0);
    const log = runTicks(sim, 64, () => new Map([[s.id, cmd({ aimDist: 3, buttons: BUTTON.Fire })]]));
    expect(of(log, "deployRefused")).toEqual([expect.objectContaining({ soldierId: s.id, item: "drone", reason: "roof" })]);
    expect(drones(sim)).toHaveLength(0);
    expect(s.busy).toBeNull();
  });

  test("pressed where it cannot go, refused with the reason: a drone nose to a wall \"no-room\", a tripwire \"no-wall\"", () => {
    const sim = droneSim();
    const s = pilotAt(sim, WALL_X - 0.5, 20.5, 0);
    const t = addAt(sim, 40.5, 10.5, { aim: 0 });
    sim.give(t.id, "tripwire");
    t.hand = t.items.find((i) => i.def === "tripwire")!.uid;
    t.drawTimer = 0;
    const log = runTicks(sim, 2, (i) => new Map([[s.id, cmd({ aimDist: 3, buttons: i === 0 ? BUTTON.Fire : 0 })], [t.id, cmd({ aimDist: 3, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(of(log, "deployRefused").map((e) => [e.soldierId, e.reason])).toEqual([
      [s.id, "no-room"],
      [t.id, "no-wall"],
    ]);
  });

  test("by a station's table: why its drone can't launch yet — out, a new one coming, the battery charging", () => {
    const sim = droneSim();
    const st = station(sim);
    const s = addAt(sim, STATION.x - 1.2, STATION.y, { aim: 0 });
    expect(droneHint(sim, s, st)).toBe("[E] Fly the drone");
    st.battery = MIN_CHARGE - 1;
    expect(droneHint(sim, s, st)).toBe(`Can't launch: battery charging · ${Math.round(((MIN_CHARGE - 1) / DRONES.get(st.def).battery) * 100)} %`);
    st.docked = false;
    st.drone = 99;
    expect(droneHint(sim, s, st)).toBe("Can't launch: its drone is out");
    st.drone = -1;
    st.restock = 12.3;
    expect(droneHint(sim, s, st)).toBe("Can't launch: a new drone in 13 s");
  });
});
