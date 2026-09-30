/**
 * The mortar as the player meets it (docs/tracks/emplacements.md): its thoomp on launch and a shell's falling whistle
 * where it will land, 0.9 s out (the audio's cues); the arc table the view reads agrees with the sim's solve; the
 * targeting view's model — the rings, where the tube is laid with its circle and flight time, what the team knows of
 * its enemies — while the local player mans a pit, nothing while it does not.
 */
import { describe, expect, test } from "bun:test";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { RECIPES } from "../src/audio/recipes";
import { Camera } from "../src/client/camera";
import { mountArc } from "../src/client/mounts";
import { BUTTON } from "../src/sim/command";
import { ITEMS, PROJECTILES } from "../src/sim/content";
import { MORTAR_PIT } from "../src/sim/content/emplacements";
import type { SimEvent } from "../src/sim/events";
import type { ProjectileAction } from "../src/sim/items/types";
import { arcAt, arcRange, arcTable, flightTime } from "../src/sim/projectiles/arc";
import { solvePitch } from "../src/sim/projectiles/launch";
import { targetingModel } from "../src/ui/targeting-model";
import { emplacement, LONG_PIT, mortarSim, pressUse } from "./emplacement-fixtures";
import { addAt, cmd, of, runTicks } from "./sim-fixtures";

const FIRE = ITEMS.get("m252").fire as ProjectileAction;
const HE = PROJECTILES.get("mortar-he");
const Z = MORTAR_PIT.mounts[0]!.at.z;

const world = (localId: number): CueWorld => ({ localId, floorSurface: () => "sand", soldierAt: () => ({ x: 0, y: 0 }), dummyAt: () => null, random: () => 0 });

function cuesOfLog(log: readonly SimEvent[], localId: number): Cue[] {
  const out: Cue[] = [];
  for (const e of log) cuesFor(e, world(localId), out);
  return out;
}

describe("the mortar's sounds", () => {
  test("a launch is the tube's clank and thoomp, heard far; a shell's warning its whistle where it lands, over its eta", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } });
    const s = addAt(sim, LONG_PIT.x - 1.2, LONG_PIT.y);
    pressUse(sim, s);
    const aim = cmd({ aimAngle: 0, aimDist: 60 });
    runTicks(sim, 96, () => new Map([[s.id, aim]]));
    const log = runTicks(sim, 64 * 10, (i) => new Map([[s.id, { ...aim, buttons: i === 0 ? BUTTON.Fire : 0 }]]));
    const cues = cuesOfLog(log, s.id);
    const thoomp = cues.find((c) => c.name === "mortar");
    expect(thoomp).toMatchObject({ variant: "fire", weapon: "m252", local: true, echo: true });
    const warn = of(log, "incoming")[0]!;
    const whistle = cues.find((c) => c.name === "whistle");
    expect(whistle).toMatchObject({ x: warn.x, y: warn.y, amount: warn.eta });
    expect(typeof RECIPES.mortar).toBe("function");
    expect(typeof RECIPES.whistle).toBe("function");
    // Not a shot's voice: a launcher's Fire sounds through its launch (its `shot` cue has no voice to play).
    expect(cues.filter((c) => c.name === "shot").every((c) => c.weapon === "m252")).toBe(true);
    expect(ITEMS.get("m252").fire?.kind).toBe("projectile");
  });
});

describe("the arc the view reads", () => {
  test("its table agrees with the sim's solve: the pitch and the flight time for a range", () => {
    const table = arcTable(HE, FIRE.speed, Z);
    const r = arcRange(HE, FIRE.speed, Z);
    expect(table.min).toBeCloseTo(r.min, 1);
    expect(table.max).toBeCloseTo(r.max, 0);
    for (const range of [20, 60, 110, 160]) {
      const row = arcAt(table, range);
      expect(row.pitch).toBeCloseTo(solvePitch(HE, FIRE.speed, Z, range, 0, "high"), 2);
      expect(row.time).toBeCloseTo(flightTime(HE, FIRE.speed, Z, range), 1);
    }
  });
});

describe("the targeting view's model", () => {
  test("manning the pit: its rings, where it is laid with the circle its shell lands in and the flight time; nothing off it", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } });
    const me = addAt(sim, LONG_PIT.x - 1.2, LONG_PIT.y);
    const camera = new Camera();
    camera.snap(me.x + 40, me.y);
    camera.baseViewHeight = camera.viewHeight = 64;
    camera.height = 87;
    const none = targetingModel(sim, me, camera, 16 / 9, 1280, 720, { x: 640, y: 360 }, []);
    expect(none).toBeNull();
    pressUse(sim, me);
    runTicks(sim, 128, () => new Map([[me.id, cmd({ aimAngle: 0, aimDist: 70 })]]));
    const m = targetingModel(sim, me, camera, 16 / 9, 1280, 720, { x: 640, y: 360 }, [])!;
    expect(m).not.toBeNull();
    const arc = mountArc(emplacement(sim, "mortar-pit"), 0)!;
    expect([m.min, m.max]).toEqual([arc.min, arc.max]);
    expect(m.laid.reach).toBe("ok");
    expect(m.laid.range).toBeCloseTo(emplacement(sim, "mortar-pit").mounts[0]!.aimDist, 6);
    expect(m.laid.flight).toBeGreaterThan(2.5);
    expect(m.laid.flight).toBeLessThan(4.5);
    expect(m.laid.radius).toBeCloseTo(FIRE.dispersion!.base + FIRE.dispersion!.perMetre * m.laid.range, 6);
    // Screen px per metre on the floor: the view's height over the camera's.
    expect(m.scale).toBeCloseTo(720 / 64, 6);
    expect(m.rounds.map((r) => [r.key, r.name, r.active])).toEqual([
      ["1", "HE", true],
      ["2", "Smoke", false],
    ]);
  });

  test("it shows only what the team knows: the enemies its members see, and where it last saw the others", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } });
    const me = addAt(sim, LONG_PIT.x - 1.2, LONG_PIT.y);
    pressUse(sim, me);
    // An enemy far out on the range, nobody on the team near it: unknown.
    const far = addAt(sim, 90.5, 12.5, { team: 1 });
    runTicks(sim, 10);
    const camera = new Camera();
    camera.snap(60, 12);
    const unknown = targetingModel(sim, me, camera, 16 / 9, 1280, 720, { x: 640, y: 360 }, [])!;
    expect(unknown.contacts).toHaveLength(0);
    // A teammate walks up and sees it: now it is known.
    addAt(sim, 84.5, 12.5, { team: 0, aim: 0 });
    runTicks(sim, 10);
    const known = targetingModel(sim, me, camera, 16 / 9, 1280, 720, { x: 640, y: 360 }, [])!;
    expect(known.contacts).toEqual([expect.objectContaining({ seen: true, age: 0 })]);
    // It slips away: a mark where it was last seen, ageing.
    far.x = 150;
    runTicks(sim, 64 * 2);
    const lost = targetingModel(sim, me, camera, 16 / 9, 1280, 720, { x: 640, y: 360 }, [])!;
    expect(lost.contacts).toHaveLength(1);
    expect(lost.contacts[0]!.seen).toBe(false);
    expect(lost.contacts[0]!.age).toBeGreaterThan(1.5);
  });
});
