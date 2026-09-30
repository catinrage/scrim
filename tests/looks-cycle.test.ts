/**
 * Bolt and pump timings per gun (the Arsenal polish: client/looks/cycle.ts): the action a gun works after each shot
 * — the rig's hands on the bolt or the pump, its look's cycle sound, the casing it throws and when that lands — is
 * written for its style's reference cycle and stretched by the gun's own (60 / its rpm, the time between its shots).
 * The AWP's heavy bolt takes longer than the SSG 08's quick one; every action is over before the next round can go.
 */
import { describe, expect, test } from "bun:test";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { casingDelay, casingLandDelay, cycleScale, cycleSoundDelay, CYCLE_REFERENCE, ITEM_LOOKS, lookOf } from "../src/client/looks";
import { actionLayer, createActions } from "../src/client/rig/actions";
import { BOLT_AT, CYCLE_TIME, PUMP_AT } from "../src/client/rig/reloads";
import { ITEMS } from "../src/sim/content";
import type { HitscanAction } from "../src/sim/items/types";

/** Seconds between two shots of `id`. */
const cycleOf = (id: string): number => 60 / (ITEMS.get(id).fire as HitscanAction).trigger.rpm;
/** Every look that works an action after a shot. */
const CYCLING = ITEM_LOOKS.all.filter((l) => l.cycle !== undefined && ITEMS.find(l.id) !== undefined).map((l) => l.id);

/** The bolt's travel (0 home .. 1 back), and whether the cycle has the firing hand (else it is on the grip), `t` s after a shot of `id`. */
function actionAt(id: string, t: number): { action: number; hand: boolean } {
  const st = createActions();
  st.shot = { at: 0, weapon: id };
  const pose = actionLayer(st, t, id, 0);
  return { action: pose.action, hand: pose.right !== null };
}

describe("bolt and pump timings per gun", () => {
  test("the bolt-actions and the pumps are the ones that cycle", () => {
    expect(CYCLING.filter((id) => lookOf(id)!.cycle === "bolt").sort()).toEqual(["awp", "longshot", "ssg08"]);
    expect(CYCLING.filter((id) => lookOf(id)!.cycle === "pump").sort()).toEqual(["mag7", "nova", "sawedoff", "scattergun"]);
  });

  test("each gun's timing is its cycle over its style's reference: the AWP's bolt the slowest, the SSG 08's quicker", () => {
    for (const id of CYCLING) {
      const look = lookOf(id)!;
      expect({ id, k: cycleScale(look) }).toEqual({ id, k: expect.closeTo(cycleOf(id) / CYCLE_REFERENCE[look.cycle!], 9) });
    }
    const k = (id: string) => cycleScale(lookOf(id));
    expect(k("awp")).toBeCloseTo(1.463 / 1.1, 2);
    expect(k("ssg08")).toBeCloseTo(1.25 / 1.1, 2);
    expect(k("nova")).toBeCloseTo(0.882 / 0.7, 2);
    expect(k("awp")).toBeGreaterThan(k("ssg08") * 1.15);
    // A gun that cycles itself, or an item without a look, is not stretched.
    expect([cycleScale(lookOf("ak47")), cycleScale(lookOf("xm1014")), cycleScale(undefined)]).toEqual([1, 1, 1]);
  });

  test("every action is over before the gun can fire again, and fills most of the wait", () => {
    for (const id of CYCLING) {
      const look = lookOf(id)!;
      const busy = CYCLE_TIME[look.cycle!] * cycleScale(look);
      expect({ id, over: busy < cycleOf(id), fills: busy > 0.6 * cycleOf(id) }).toEqual({ id, over: true, fills: true });
    }
  });

  test("the rig: the AWP's bolt comes back later than the SSG 08's, each at its own share of its cycle", () => {
    const back = (id: string) => (BOLT_AT + 0.27) * cycleScale(lookOf(id));
    for (const id of ["awp", "ssg08"]) {
      expect({ id, back: actionAt(id, back(id)).action }).toEqual({ id, back: expect.closeTo(1, 6) });
      // Before the hand reaches the bolt, nothing moves; by the next round, the hands are back on the grip.
      expect({ id, early: actionAt(id, 0.1).action, busy: actionAt(id, 0.1).hand }).toEqual({ id, early: 0, busy: true });
      expect({ id, after: actionAt(id, cycleOf(id)).hand }).toEqual({ id, after: false });
    }
    expect(back("awp")).toBeGreaterThan(back("ssg08") + 0.1);
    // At the moment the SSG 08's bolt is fully back, the AWP's is still on its way.
    expect(actionAt("awp", back("ssg08")).action).toBeLessThan(0.8);
  });

  test("the Nova's pump is racked in its own time: back at a share of its cycle, home before the next round", () => {
    const k = cycleScale(lookOf("nova"));
    expect(actionAt("nova", (PUMP_AT + 0.11) * k).action).toBeCloseTo(1, 6);
    expect(actionAt("nova", (PUMP_AT + 0.26) * k).action).toBe(0);
    expect(actionAt("nova", PUMP_AT * k * 0.9).action).toBe(0);
  });

  test("the sound and the casing keep time with the hands: the cycle heard and the casing thrown as the action opens", () => {
    for (const id of CYCLING) {
      const look = lookOf(id)!;
      const k = cycleScale(look);
      expect({ id, heard: cycleSoundDelay(look) }).toEqual({ id, heard: expect.closeTo(look.sound.cycleDelay! * k, 9) });
      expect({ id, thrown: casingDelay(look) }).toEqual({ id, thrown: expect.closeTo(look.gun!.casing!.delay * k, 9) });
      // It lands as long after it flew as it always did.
      expect({ id, fall: casingLandDelay(look)! - casingDelay(look) }).toEqual({ id, fall: expect.closeTo(look.sound.casingDelay! - look.gun!.casing!.delay, 9) });
    }
    // A gun that ejects as it fires keeps its look's numbers.
    expect([casingDelay(lookOf("ak47")), casingLandDelay(lookOf("ak47"))]).toEqual([lookOf("ak47")!.gun!.casing!.delay, lookOf("ak47")!.sound.casingDelay]);
  });

  test("the audio's cues after a shot follow the gun: the AWP's bolt heard later than the SSG 08's", () => {
    const world: CueWorld = { localId: 1, floorSurface: () => "sand", soldierAt: () => ({ x: 5, y: 5 }), dummyAt: () => null, random: () => 0 };
    const cuesOfShot = (weapon: string): Cue[] => {
      const out: Cue[] = [];
      cuesFor({ type: "shot", soldierId: 2, weapon, x: 5, y: 5, z: 1.2, angle: 0, burst: 0, mag: 4 }, world, out);
      return out;
    };
    const delay = (weapon: string, name: string) => cuesOfShot(weapon).find((c) => c.name === name)!.delay;
    expect(delay("awp", "cycle")).toBeCloseTo(cycleSoundDelay(lookOf("awp"))!, 9);
    expect(delay("awp", "cycle")).toBeGreaterThan(delay("ssg08", "cycle")! + 0.05);
    expect(delay("nova", "casing")).toBeCloseTo(casingLandDelay(lookOf("nova"))!, 9);
  });
});
