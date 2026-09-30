/**
 * Fire and gas heard (Phases 4–5; audio/cues.ts, audio/synth-fire.ts, audio/fire-loops.ts): a Molotov's pin lights
 * its rag (a lighter, not a pin), its bottle bursts into flame where it lands, a gas canister vents with a long hiss
 * as long as its jet runs, a flamethrower's burst catches with a whump on its first pulse and its pulses are heard
 * through its loops (no shot voice); every new cue has a recipe; the fire loops name only looks that exist.
 */
import { describe, expect, test } from "bun:test";
import { CUE_INFO, cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { MAX_AREAS, MAX_STREAMS } from "../src/audio/fire-loops";
import { RECIPES } from "../src/audio/recipes";
import { lookOf } from "../src/client/looks";
import type { SimEvent } from "../src/sim/events";

const ME = 1;
const world: CueWorld = {
  localId: ME,
  floorSurface: () => "sand",
  soldierAt: (id) => (id === ME ? { x: 5, y: 5 } : { x: 15, y: 5 }),
  dummyAt: () => null,
  random: () => 0,
};

function cues(e: SimEvent): Cue[] {
  const out: Cue[] = [];
  cuesFor(e, world, out);
  return out;
}

const area = (item: string, def: string): SimEvent => ({ type: "area", areaId: 9, def, item, sourceId: 8, owner: ME, x: 12, y: 4, radius: 2.5, duration: 7 });

describe("fire and gas heard", () => {
  test("a Molotov's pin is a lighter lighting its rag; a grenade's is still a pin", () => {
    expect(cues({ type: "pin", soldierId: ME, kind: "molotov" }).map((c) => [c.name, c.variant])).toEqual([["ignite", "lighter"]]);
    expect(cues({ type: "pin", soldierId: ME, kind: "gas-grenade" }).map((c) => c.name)).toEqual(["pin"]);
  });

  test("a Molotov's bottle bursts into flame where it lands; a gas canister hisses as long as it vents; a smoke cloud as before", () => {
    const burst = cues(area("molotov", "fire"));
    expect(burst.map((c) => c.name)).toEqual(["shatter"]);
    expect(burst[0]).toMatchObject({ x: 12, y: 4, echo: true, local: true });
    const hiss = cues(area("gas-grenade", "gas"));
    expect(hiss.map((c) => c.name)).toEqual(["vent"]);
    expect(hiss[0]!.amount).toBe(lookOf("gas-grenade")!.grenade!.vent!.time);
    expect(cues(area("smoke", "smoke"))).toEqual([]);
  });

  test("a flamethrower's burst catches with a whump on its first pulse; its pulses are its loops, never a shot voice", () => {
    const pulse = (burst: number): SimEvent => ({ type: "shot", soldierId: ME, weapon: "flamethrower", x: 5.5, y: 5, z: 1.2, angle: 0, burst, mag: 100 });
    expect(cues(pulse(0)).map((c) => [c.name, c.variant])).toEqual([["ignite", "start"]]);
    expect(cues(pulse(5))).toEqual([]);
    expect(lookOf("flamethrower")!.sound.stream).toBeDefined();
  });

  test("every new cue has a recipe and a voice budget; the loops are bounded", () => {
    for (const name of ["ignite", "shatter", "vent"] as const) {
      expect(typeof RECIPES[name]).toBe("function");
      expect(CUE_INFO[name].dur).toBeGreaterThan(0);
    }
    expect(MAX_AREAS).toBeGreaterThan(0);
    expect(MAX_STREAMS).toBeGreaterThan(0);
  });
});
