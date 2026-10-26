import { describe, expect, test } from "bun:test";
import { CROWD, CrowdThin, UnitRounds } from "../src/audio/crowd";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { emptyPlacement, place } from "../src/audio/spatial";
import { EAR, earOver } from "../src/client/commander/zoom";
import type { SimEvent, SimEventMap, SimEventType } from "../src/sim/events";

/** The local player, at its base; a unit of its (7) far up the lane; a rocket that unit fired (9). */
const ME = 1;
const UNIT = 7;
const ROCKET = 9;

function world(): CueWorld {
  return {
    localId: ME,
    floorSurface: () => "sand",
    soldierAt: (id) => (id === ME ? { x: 5, y: 5 } : null),
    dummyAt: () => null,
    random: () => 0,
    byUnit: (id) => id === UNIT || id === ROCKET,
    unitAt: (id) => (id === UNIT ? { x: 120, y: 40 } : null),
  };
}

function cues<K extends SimEventType>(type: K, e: SimEventMap[K], w = world()): Cue[] {
  const out: Cue[] = [];
  cuesFor({ type, ...e } as SimEvent, w, out);
  return out;
}

const HIT: SimEventMap["hit"] = { targetId: 20, targetKind: "unit", attackerId: ME, source: "ak47", damage: 30, armourDamage: 0, hpLeft: 0, x: 140, y: 40, z: 1.2, angle: 0, headshot: false, damageType: "bullet" };

describe("base war's units heard as the fight (audio/cues.ts shooterOf)", () => {
  test("a unit's hit or kill credited to the player is no tick in its head; its own hands' still is", () => {
    expect(cues("hit", { ...HIT, byId: UNIT }).map((c) => c.name)).toEqual(["bodyHit"]);
    expect(cues("hit", { ...HIT, byId: ROCKET, source: "rpg7", damageType: "explosive" })).toEqual([]);
    expect(cues("hit", HIT).map((c) => c.name)).toEqual(["bodyHit", "hitMarker"]);
  });

  test("a unit's shot rings out where it is fired, never as the player's own", () => {
    const shot = cues("shot", { soldierId: ME, weapon: "ak47", x: 120, y: 40, z: 1.2, angle: 0, burst: 0, mag: 29, mountId: UNIT });
    expect(shot[0]).toMatchObject({ name: "shot", x: 120, y: 40, local: false, source: UNIT });
    expect(cues("shot", { soldierId: ME, weapon: "ak47", x: 5, y: 5, z: 1.2, angle: 0, burst: 0, mag: 29 })[0]).toMatchObject({ local: true, source: ME });
  });

  test("a unit's reload and empty click are at the unit, not at the player's soldier", () => {
    const reload = cues("reload", { soldierId: ME, weapon: "ak47", stage: "magOut", mountId: UNIT });
    expect(reload.length).toBeGreaterThan(0);
    for (const c of reload) expect(c).toMatchObject({ local: false });
    expect(reload[0]).toMatchObject({ x: 120, y: 40 });
    expect(cues("dryfire", { soldierId: ME, weapon: "ak47", mountId: UNIT })[0]).toMatchObject({ x: 120, y: 40, local: false });
  });
});

describe("the commander's ear (client/commander/zoom.ts earOver, audio/spatial.ts Spread)", () => {
  const reach = { half: 9, max: 110 };
  test("up close it is a soldier's ear; zoomed out the view's fight is heard, a little far off", () => {
    const ear = { x: 0, y: 0, spread: 0, lift: 0 };
    expect(earOver({ x: 3, y: 4 }, 15, 15, ear)).toEqual({ x: 3, y: 4, spread: 1, lift: 0 });
    earOver({ x: 0, y: 0 }, 160, 15, ear);
    expect(ear.lift).toBe(EAR.liftMax);
    const p = emptyPlacement();
    // 100 m off: gone to a soldier's ear, heard from over the whole map.
    expect(place(p, 100, 0, 0, 0, 280, { half: 4, max: 30 }, false)).toBe(false);
    expect(place(p, 100, 0, 0, 0, 280, reach, false, 0, undefined, ear)).toBe(true);
    const far = p.gain;
    place(p, 0, 0, 0, 0, 280, reach, false, 0, undefined, ear);
    // Under the view and at its edge alike: the one fight, the centre a little louder.
    expect(p.gain).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(p.gain * 0.6);
    expect(p.dirX).toBe(0);
  });
});

describe("a crowd thinned to what the mix carries (audio/crowd.ts)", () => {
  test("so many shots a second get through; a blast always does", () => {
    const thin = new CrowdThin();
    let shots = 0;
    for (let i = 0; i < 400; i++) if (thin.pass("shot", i * 0.01)) shots++;
    // 4 s of 100 shots a second: the rate's worth, and the first burst.
    expect(shots).toBeLessThanOrEqual(CROWD.shot!.rate * 4 + CROWD.shot!.burst);
    expect(shots).toBeGreaterThanOrEqual(CROWD.shot!.rate * 4 - 1);
    for (let i = 0; i < 50; i++) expect(thin.pass("blast", 5)).toBe(true);
  });

  test("the rounds units fired are remembered, the oldest let go", () => {
    const r = new UnitRounds();
    for (let i = 0; i < 300; i++) r.add(i);
    expect(r.has(299)).toBe(true);
    expect(r.has(0)).toBe(false);
  });
});
