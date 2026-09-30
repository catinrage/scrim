/**
 * What statuses and worn kit sound like (audio/status-sounds.ts, the cues in
 * audio/cues.ts): fire crackling on a burning body nearby and a gassed one
 * coughing, not out of earshot; the local player's heart while a wound bleeds
 * it low; its breath through the gas mask, in and out; and the equipment's
 * cues from the sim's events — a bandage torn open and wound, the medkit's
 * zip, a crate set down and rounds taken from it, the mask pulled on, night
 * vision's whine.
 */
import { describe, expect, test } from "bun:test";
import { cuesOf, type Cue, type CueWorld } from "../src/audio/cues";
import { StatusSounds } from "../src/audio/status-sounds";
import type { SimEventMap, SimEventType } from "../src/sim/events";
import { applyStatus } from "../src/sim/damage/status";
import { addAt, rangeSim } from "./sim-fixtures";

const from = { source: "world", by: -1 };

/** Run `seconds` of frames at 60 fps, collecting the cues played. */
function listen(sounds: StatusSounds, sim: ReturnType<typeof rangeSim>, meId: number, seconds: number): Cue[] {
  const played: Cue[] = [];
  const me = sim.soldier(meId) ?? null;
  for (let t = 0; t < seconds; t += 1 / 60) sounds.follow(sim.state.soldiers, me, me?.x ?? 0, me?.y ?? 0, 1 / 60, (c) => played.push(c));
  return played;
}

describe("a status's sounds on the bodies", () => {
  test("a burning body nearby crackles several times a second; one out of earshot does not; a gassed one coughs", () => {
    const sim = rangeSim();
    const me = addAt(sim, 3.5, 4.5);
    const near = addAt(sim, 8.5, 4.5, { team: 1 });
    const far = addAt(sim, 45.5, 4.5, { team: 1 });
    applyStatus(sim, near, "burning", 1, from);
    applyStatus(sim, far, "burning", 1, from);
    const gassed = addAt(sim, 6.5, 6.5, { team: 1 });
    applyStatus(sim, gassed, "gassed", 1, { ...from, hold: 10 });
    const cues = listen(new StatusSounds(), sim, me.id, 3);
    const crackles = cues.filter((c) => c.name === "crackle");
    expect(crackles.length).toBeGreaterThan(8);
    expect(crackles.every((c) => c.source === near.id && c.positional)).toBe(true);
    const coughs = cues.filter((c) => c.name === "cough");
    expect(coughs.length).toBeGreaterThanOrEqual(1);
    expect(coughs.every((c) => c.source === gassed.id)).toBe(true);
  });

  test("the local player's heart thuds while a wound bleeds it low, faster the lower it is; not while healthy", () => {
    const sim = rangeSim();
    const me = addAt(sim, 3.5, 4.5);
    applyStatus(sim, me, "bleeding", 1, from);
    expect(listen(new StatusSounds(), sim, me.id, 3).filter((c) => c.name === "heartbeat")).toHaveLength(0);
    me.hp = 60;
    const slow = listen(new StatusSounds(), sim, me.id, 4).filter((c) => c.name === "heartbeat").length;
    me.hp = 15;
    const fast = listen(new StatusSounds(), sim, me.id, 4).filter((c) => c.name === "heartbeat").length;
    expect(slow).toBeGreaterThan(3);
    expect(fast).toBeGreaterThan(slow);
  });

  test("the gas mask on, the local player breathes through it, in and out, slow and even; off, it does not", () => {
    const sim = rangeSim();
    const me = addAt(sim, 3.5, 4.5);
    sim.give(me.id, "gas-mask");
    const sounds = new StatusSounds();
    expect(listen(sounds, sim, me.id, 4).filter((c) => c.name === "breath")).toHaveLength(0);
    me.items.find((it) => it.def === "gas-mask")!.on = true;
    const breaths = listen(sounds, sim, me.id, 12).filter((c) => c.name === "breath");
    expect(breaths.map((c) => c.variant).slice(0, 4)).toEqual(["out", "in", "out", "in"]);
    expect(breaths.length).toBeGreaterThanOrEqual(6);
    expect(breaths.every((c) => !c.positional && c.local)).toBe(true);
  });
});

describe("the equipment's cues", () => {
  const world: CueWorld = {
    localId: 1,
    floorSurface: () => "sand",
    soldierAt: () => ({ x: 5, y: 5 }),
    dummyAt: () => null,
    random: () => 0.5,
  };
  const cues = <K extends SimEventType>(type: K, e: SimEventMap[K]): string[] => {
    const out: Cue[] = [];
    cuesOf(type, e, world, out);
    return out.map((c) => `${c.name}:${c.variant}`);
  };

  test("each item in use sounds as its look says", () => {
    expect(cues("busy", { soldierId: 1, what: "consume", item: "bandage", state: "start", time: 2 })).toEqual(["equip:bandage"]);
    expect(cues("use", { soldierId: 1, item: "bandage" })).toEqual(["equip:bandage-done"]);
    expect(cues("busy", { soldierId: 1, what: "consume", item: "medkit", state: "start", time: 4 })).toEqual(["equip:medkit"]);
    expect(cues("use", { soldierId: 1, item: "medkit" })).toEqual(["equip:medkit-done"]);
    expect(cues("busy", { soldierId: 1, what: "deploy", item: "ammo-box", state: "start", time: 1.2 })).toEqual(["equip:crate"]);
    expect(cues("deploy", { soldierId: 1, item: "ammo-box", entityId: 9, kind: "supply", x: 6, y: 5, z: 0, angle: 0 })).toEqual(["equip:crate-down"]);
    expect(cues("supply", { entityId: 9, to: 1, def: "ammo-box", stock: "rounds", left: 3, x: 6, y: 5 })).toEqual(["equip:crate-take"]);
    expect(cues("toggle", { soldierId: 1, item: "gas-mask", what: "worn", mode: 0, on: true })).toEqual(["equip:mask-on"]);
    expect(cues("toggle", { soldierId: 1, item: "night-vision", what: "worn", mode: 0, on: false })).toEqual(["equip:goggles-off"]);
    // A cancelled or finished channel is silent: what it did sounds (use, deploy, toggle).
    expect(cues("busy", { soldierId: 1, what: "consume", item: "bandage", state: "cancel", time: 2, reason: "moved" })).toEqual([]);
  });
});
