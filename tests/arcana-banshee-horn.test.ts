/**
 * The Banshee Horn (Arcana, batch 5: sim/content/arcana/sound.ts; client/looks/arcana/sound.ts): a heavy whose Fire
 * is a scream (the `scream` behaviour, sim/items/scream.ts) — the backblast's cone facing forward: whoever stands in
 * it is deafened and dazed, and a push holds down it for a moment through the forces framework (sim/forces/: a
 * `push`, left standing by sim/forces/held.ts), carrying soldiers, throwing loose things, batting back what flies in.
 */
import { describe, expect, test } from "bun:test";
import { CUE_INFO, cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { SCREAM, SHRIEK } from "../src/audio/synth-scream";
import { FrameBuilder } from "../src/client/frame-builder";
import { FIRE_STYLES, ICONS, lookOf } from "../src/client/looks";
import { MATERIALS, MODELS } from "../src/client/looks/models";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { FAN, screamFxSystem } from "../src/client/systems/arcana/scream-fx";
import { fieldSystem } from "../src/client/systems/arcana/void-fx";
import type { ParticleBatch } from "../src/render/frame";
import { lastHeard } from "../src/sim/bot-memory";
import { BUTTON } from "../src/sim/command";
import { coneShare } from "../src/sim/cone";
import { CATEGORIES, ITEMS } from "../src/sim/content";
import { ARCANA_TAG } from "../src/sim/content/arcana";
import { deafness, statusOf } from "../src/sim/damage/status";
import { GROUPS, projectEntity } from "../src/sim/field-groups";
import { forceAt, openFields, type Draw, type Field } from "../src/sim/forces/forces";
import { FORCE_KIND, holdForce } from "../src/sim/forces/held";
import type { PullForce, PushForce } from "../src/sim/forces/types";
import { hasBehaviour } from "../src/sim/items/behaviours";
import type { ScreamAction } from "../src/sim/items/types";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { InertContext, predictSoldier } from "../src/sim/predict";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { heard, soundProblems } from "./arcana-audio-kit";
import { harness } from "./effects-fixtures";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { addGrenade, addPickup } from "./world-fixtures";

const HORN = "banshee-horn";
const E = 0;

/** A yard (x 1–30, y 1–9): open sand, a 2.2 m wall standing in it (x 12, y 4–6) and a low block (x 20, y 2). */
const YARD_DEF: MapDef = {
  id: "test-banshee-yard",
  name: "Banshee yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "HA.............................H",
    "H...................n..........H",
    "H..............................H",
    "H...........#..................H",
    "H...........#..................H",
    "H...........#..................H",
    "H..............................H",
    "H..............................H",
    "H.............................BH",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};
const YARD = parseMap(YARD_DEF);

const make = (rules: Partial<SimRules> = {}): Sim => new Sim(YARD, { seed: 5, rules: { botsAi: false, ...rules } });
const ticks = (s: number): number => Math.round(s / TICK_DT);
const action = (): ScreamAction => ITEMS.get(HORN).fire as ScreamAction;
const push = (): PushForce => action().force;

/** A horn-blower at (x, y) facing `aim` with the horn raised. */
function blower(sim: Sim, x: number, y: number, aim = E): Soldier {
  const s = addAt(sim, x, y, { team: 0, aim });
  arm(sim, s, HORN);
  s.drawTimer = 0;
  return s;
}

/** One scream from `s` (a press, then let go) and `after` s on. */
function blow(sim: Sim, s: Soldier, after = 0, aim = s.aim): Logged[] {
  const c = { aimAngle: aim, aimDist: 5 };
  return [...runTicks(sim, 1, () => new Map([[s.id, cmd({ ...c, buttons: BUTTON.Fire })]])), ...runTicks(sim, ticks(after), () => new Map([[s.id, cmd(c)]]))];
}

describe("the Banshee Horn's numbers", () => {
  test("an Arcana heavy whose Fire is a scream: a 60° cone 10 m long, its push held 0.4 s; two breaths, 4 s each", () => {
    const item = ITEMS.get(HORN);
    expect(item).toMatchObject({ name: "Banshee Horn", category: "heavy", droppable: true });
    expect(CATEGORIES.get(item.category).key).toBe("5");
    expect(item.tags).toContain(ARCANA_TAG);
    expect(item.bot).toBeUndefined();
    expect(action()).toEqual({ kind: "scream", trigger: { press: "press", rpm: 40 }, force: { kind: "push", radius: 10, arc: Math.PI / 6, drift: 11, accel: 34, lift: 2.6, bat: 0.9 }, hold: 0.4, deafen: 1, daze: 1, heard: 40 });
    expect(item.ammo).toMatchObject({ magazine: 2, reserve: 0, regen: 0.25 });
    expect(hasBehaviour("scream")).toBe(true);
  });
});

describe("a scream", () => {
  test("whoever stands in its cone is deafened and dazed, more the nearer its mouth — friend or foe, unhurt; none behind, beside or past it", () => {
    const sim = make();
    const s = blower(sim, 5.5, 8.5);
    const near = addAt(sim, 7.5, 8.5, { team: 1 });
    const mid = addAt(sim, 11, 8.5, { team: 1 });
    const friend = addAt(sim, 9, 7.6, { team: 0 });
    const behind = addAt(sim, 3.5, 8.5, { team: 1 });
    // 45° off its axis: outside the 30° either side.
    const beside = addAt(sim, 8.5, 5.5, { team: 1 });
    const far = addAt(sim, 17.5, 8.5, { team: 1 });
    const log = blow(sim, s);
    const e = of(log, "scream");
    expect(e).toHaveLength(1);
    // Its mouth a hand's reach ahead of the blower, at the height of its hands.
    expect(e[0]).toMatchObject({ soldierId: s.id, item: HORN, y: 8.5, angle: 0, arc: Math.PI / 6, length: 10, time: 0.4, soldiers: 3 });
    expect(e[0]!.x).toBeCloseTo(5.5 + 0.55, 6);
    for (const b of [near, mid, friend]) {
      expect(statusOf(b, "deafened")).toMatchObject({ by: s.id, source: HORN });
      expect(statusOf(b, "dazed")).toMatchObject({ by: s.id, source: HORN });
    }
    expect(deafness(near)).toBeGreaterThan(0.8);
    expect(deafness(mid)).toBeGreaterThan(0.4);
    expect(deafness(mid)).toBeLessThan(deafness(near));
    // By the cone's own share, from its mouth, of where each stood as it sounded.
    const mx = e[0]!.x;
    expect(deafness(near)).toBeCloseTo(coneShare(mx, 8.5, 1, 0, Math.PI / 6, 10, 7.5, 8.5, near.radius), 6);
    expect(deafness(friend)).toBeCloseTo(coneShare(mx, 8.5, 1, 0, Math.PI / 6, 10, 9, 7.6, friend.radius), 6);
    // Nobody has been moved yet: the push holds from the next tick, for everyone alike.
    expect([near.x, mid.x, friend.x]).toEqual([7.5, 11, 9]);
    for (const b of [behind, beside, far, s]) expect({ id: b.id, status: b.status.map((i) => i.id) }).toEqual({ id: b.id, status: [] });
    for (const b of sim.state.soldiers) expect(b.hp).toBe(100);
    expect(of(log, "hit")).toEqual([]);
  });

  test("its push is a force left standing: it holds 0.4 s where the scream was made, facing the way it was made, and is gone", () => {
    const sim = make();
    const s = blower(sim, 5.5, 8.5);
    const log = blow(sim, s);
    const f = sim.world.all(FORCE_KIND)[0]!;
    expect(f).toMatchObject({ owner: s.id, team: 0, item: HORN, angle: 0, time: 0.4, y: 8.5 });
    expect(f.force).toEqual(push());
    expect(of(log, "field")).toEqual([expect.objectContaining({ sourceId: f.id, ownerId: s.id, item: HORN, kind: "push", radius: 10, time: 0.4 })]);
    expect(openFields(sim, [])).toEqual([{ id: f.id, owner: s.id, x: f.x, y: 8.5, z: f.z, angle: 0, def: f.force }]);
    expect(f.age).toBe(TICK_DT);
    // What it is, is as plain as what it does: whoever perceives it may know it.
    expect(projectEntity(f, GROUPS.public | GROUPS.presence)).toMatchObject({ kind: "force", force: push(), time: 0.4 });
    const rest = runTicks(sim, ticks(0.4));
    expect(of(rest, "fieldEnd")).toEqual([expect.objectContaining({ sourceId: f.id, ownerId: s.id, item: HORN })]);
    expect(of(rest, "fieldEnd")[0]!.at - log[0]!.at).toBe(ticks(0.4) - 1);
    expect(sim.world.all(FORCE_KIND)).toEqual([]);
    expect(openFields(sim, [])).toEqual([]);
  });

  test("a soldier in it is shoved away: carried on top of his own step, three metres for one close in, less further out; the blower stays", () => {
    const sim = make();
    const s = blower(sim, 5.5, 8.5);
    const near = addAt(sim, 7.5, 8.5, { team: 1 });
    const mid = addAt(sim, 12, 8.5, { team: 1 });
    const off = addAt(sim, 9.5, 7.2, { team: 0 });
    blow(sim, s);
    runTicks(sim, 2);
    // Carried, not thrown: his velocity is his legs' and they stand still.
    expect([near.vx, near.vy]).toEqual([0, 0]);
    expect(near.x).toBeGreaterThan(7.5 + 0.2);
    runTicks(sim, ticks(0.6));
    expect(near.x - 7.5).toBeGreaterThan(2.6);
    expect(near.x - 7.5).toBeLessThan(4);
    expect(mid.x - 12).toBeGreaterThan(0.9);
    expect(mid.x - 12).toBeLessThan(near.x - 7.5);
    // Away from the mouth: one off its axis goes out and up the yard.
    expect(off.x).toBeGreaterThan(9.5 + 0.8);
    expect(off.y).toBeLessThan(7.2 - 0.2);
    // The blower is not carried by its own scream, even walking into it.
    expect(s.x).toBe(5.5);
    const sim2 = make();
    const s2 = blower(sim2, 5.5, 8.5);
    blow(sim2, s2);
    const walked = make();
    const w = addAt(walked, 5.5, 8.5, { team: 0 });
    runTicks(sim2, ticks(0.39), () => new Map([[s2.id, cmd({ moveX: 1 })]]));
    runTicks(walked, 1 + ticks(0.39), (i) => new Map([[w.id, cmd(i === 0 ? {} : { moveX: 1 })]]));
    // (As far as it would have run with no scream there — its own horn in hand or not, the same legs.)
    expect(s2.x - 5.5).toBeGreaterThan(1);
    expect(s2.x).toBeLessThanOrEqual(w.x + 0.2);
  });

  test("walls block it: who stands behind one is not deafened, not dazed, not moved — and a soldier carried against one stops at it", () => {
    const sim = make();
    // The wall stands at x 12, y 4–6: a scream from the west straight at it.
    const s = blower(sim, 8.5, 5.5);
    const shielded = addAt(sim, 14.5, 5.5, { team: 1 });
    const pinned = addAt(sim, 10.6, 5.5, { team: 1 });
    const log = blow(sim, s, 0.6);
    expect(of(log, "scream")[0]).toMatchObject({ soldiers: 1 });
    expect(shielded.status).toEqual([]);
    expect([shielded.x, shielded.y]).toEqual([14.5, 5.5]);
    expect(statusOf(pinned, "deafened")).toBeDefined();
    // Carried east until his body meets the wall's face (x 12), and no further.
    expect(pinned.x).toBeGreaterThan(11.4);
    expect(pinned.x).toBeLessThanOrEqual(12 - pinned.radius + 1e-6);
    // Low cover does not stop it: the block at (20, 2) is knee-high to a scream.
    const low = make();
    const b = blower(low, 17.5, 2.5);
    const over = addAt(low, 22.5, 2.5, { team: 1 });
    blow(low, b, 0.5);
    expect(statusOf(over, "deafened")).toBeDefined();
    expect(over.x).toBeGreaterThan(22.5 + 0.5);
  });

  test("it is heard 40 m off, and a bot in its cone hears nothing for a while: deafened, dazed and shoved as anyone", () => {
    const sim = make({ botsAi: true });
    const s = blower(sim, 5.5, 8.5);
    const caught = addAt(sim, 8.5, 8.5, { team: 1, isBot: true, aim: Math.PI / 2 });
    const far = addAt(sim, 28.5, 8.5, { team: 1, isBot: true });
    // (Facing away, both: neither sees the blower and opens fire.)
    far.aim = 0;
    const log = blow(sim, s, 0.3);
    expect(of(log, "noise")).toEqual([expect.objectContaining({ reach: 40, by: s.id, source: HORN })]);
    expect(lastHeard(far.bot!.memory)?.kind).toBe("noise");
    expect(deafness(caught)).toBeGreaterThan(0.7);
    expect(statusOf(caught, "dazed")).toBeDefined();
    expect(caught.x).toBeGreaterThan(8.5 + 1.2);
  });

  test("two breaths: a third scream at once only clicks; four seconds on it screams again", () => {
    const sim = make();
    const s = blower(sim, 5.5, 8.5);
    expect(of(blow(sim, s, 1.6), "scream")).toHaveLength(1);
    expect(of(blow(sim, s, 1.6), "scream")).toHaveLength(1);
    const dry = blow(sim, s);
    expect(of(dry, "scream")).toEqual([]);
    expect(of(dry, "dryfire")).toHaveLength(1);
    runTicks(sim, ticks(4));
    expect(of(blow(sim, s), "scream")).toHaveLength(1);
  });

  test("a prediction takes the scream and tells it, and leaves the world as it is", () => {
    const sim = make();
    const s = blower(sim, 5.5, 8.5);
    const foe = addAt(sim, 7.5, 8.5, { team: 1 });
    const ctx = new InertContext(sim);
    expect(predictSoldier(ctx, s.id, cmd({ aimAngle: E, aimDist: 5, buttons: BUTTON.Fire }), sim.state.tick + 1, true)).toBe(true);
    expect(ctx.events.find((e) => e.type === "scream")).toMatchObject({ soldierId: s.id, soldiers: 1 });
    expect([foe.status.length, foe.x, sim.world.all(FORCE_KIND).length]).toEqual([0, 7.5, 0]);
    expect(s.fireCooldown).toBeGreaterThan(1);
  });
});

describe("what lies loose and what flies obey it", () => {
  test("a grenade lying in the cone is thrown down it, off the floor; a weapon on the floor too; one behind the wall stays", () => {
    const sim = make();
    const s = blower(sim, 5.5, 8.5);
    const lying = addGrenade(sim, "he", 8.5, 8.5, { fuse: 30, resting: true });
    const gun = addPickup(sim, "carbine", 9.5, 7.9);
    blow(sim, s);
    runTicks(sim, 3);
    expect(lying.resting).toBe(false);
    expect(lying.vx).toBeGreaterThan(1);
    expect(lying.z).toBeGreaterThan(0);
    expect(gun.vx).toBeGreaterThan(0.5);
    runTicks(sim, ticks(1.5));
    expect(lying.x - 8.5).toBeGreaterThan(3);
    expect(gun.x - 9.5).toBeGreaterThan(0.8);
    // Behind the wall (x 12) from a scream at it: untouched.
    const walled = make();
    const b = blower(walled, 8.5, 5.5);
    const safe = addGrenade(walled, "he", 14.5, 5.5, { fuse: 30, resting: true });
    blow(walled, b, 0.6);
    expect([safe.resting, safe.x, safe.vx]).toEqual([true, 14.5, 0]);
  });

  test("a grenade thrown at the blower is batted back where it came from, and is the blower's from then on", () => {
    const sim = make();
    const s = blower(sim, 5.5, 8.5);
    const thrower = addAt(sim, 20.5, 8.5, { team: 1 });
    // In the air, 5 m out, coming in at 14 m/s.
    const nade = addGrenade(sim, "he", 10.5, 8.5, { z: 1.4, vx: -14, vz: 1, fuse: 30, owner: thrower.id, team: 1 });
    const log = blow(sim, s);
    const bat = of(log, "bat");
    expect(bat).toEqual([expect.objectContaining({ by: s.id, targetId: nade.id, def: "he", taken: true })]);
    // Turned round: what it had toward the mouth thrown back out, nine tenths of it kept — and the push behind it.
    expect(nade.vx).toBeGreaterThan(14 * 0.9);
    expect([nade.owner, nade.team]).toEqual([s.id, 0]);
    // Batted once: it flies on, away.
    const rest = runTicks(sim, ticks(0.5));
    expect(of(rest, "bat")).toEqual([]);
    expect(nade.x).toBeGreaterThan(10.5 + 5);
  });

  test("what a batted grenade kills is the batter's kill, by the grenade: its thrower dies of his own, and the feed says who sent it back", () => {
    const sim = make();
    const s = blower(sim, 5.5, 8.5);
    const thrower = addAt(sim, 18.5, 8.5, { team: 1 });
    thrower.hp = 20;
    const nade = addGrenade(sim, "he", 10.5, 8.5, { z: 1.4, vx: -14, vz: 1, fuse: 0.6, owner: thrower.id, team: 1 });
    const log = blow(sim, s, 1);
    expect(of(log, "bat")).toHaveLength(1);
    const boom = of(log, "explode");
    expect(boom).toEqual([expect.objectContaining({ ownerId: s.id })]);
    expect(boom[0]!.x).toBeGreaterThan(15);
    expect(of(log, "death")).toEqual([expect.objectContaining({ victimId: thrower.id, killerId: s.id, source: "he" })]);
    expect(s.hp).toBe(100);
    expect(sim.world.get(nade.id)).toBeUndefined();
  });

  test("a rocket flying into the cone turns round on its own motor and goes back at whoever fired it", () => {
    const sim = make();
    const s = blower(sim, 5.5, 8.5);
    const gunner = addAt(sim, 28.5, 8.5, { team: 1 });
    const rocket = addGrenade(sim, "rpg-rocket", 14.5, 8.5, { z: 1.2, vx: -60, fuse: -1, owner: gunner.id, team: 1, item: "rpg7" });
    rocket.armed = true;
    rocket.travelled = 12;
    const log = blow(sim, s, 0.5);
    expect(of(log, "bat")).toEqual([expect.objectContaining({ by: s.id, targetId: rocket.id, def: "rpg-rocket", taken: true })]);
    // It never reached the blower; it went off east of where it was turned, at the gunner's end of the yard.
    const boom = of(log, "explode");
    expect(boom).toHaveLength(1);
    expect(boom[0]!.x).toBeGreaterThan(20);
    expect(boom[0]!.ownerId).toBe(s.id);
    expect(s.hp).toBe(100);
    expect(gunner.hp).toBeLessThan(100);
    expect(sim.world.all(PROJECTILE)).toEqual([]);
  });

  test("what waits for its thrower's press is turned but stays its thrower's; what flies away from the mouth is only hurried on", () => {
    const sim = make();
    const s = blower(sim, 5.5, 8.5);
    const sapper = addAt(sim, 20.5, 8.5, { team: 1 });
    const satchel = addGrenade(sim, "satchel", 10.5, 8.5, { z: 1.4, vx: -10, vz: 1, fuse: -1, owner: sapper.id, team: 1 });
    const away = addGrenade(sim, "he", 9.5, 8.2, { z: 1.4, vx: 8, vz: 1, fuse: 30, owner: sapper.id, team: 1 });
    const log = blow(sim, s);
    expect(of(log, "bat")).toEqual([expect.objectContaining({ targetId: satchel.id, taken: false })]);
    expect(satchel.vx).toBeGreaterThan(8);
    expect([satchel.owner, satchel.team]).toEqual([sapper.id, 1]);
    expect(away.vx).toBeGreaterThan(8);
    expect(away.owner).toBe(sapper.id);
  });
});

describe("a push keeps the forces' rules, as a pull does", () => {
  const PULL: PullForce = { kind: "pull", radius: 10, drift: 4, accel: 20, core: 0.5, hold: 5, wake: 8, rise: 0 };
  const out: Draw = { dx: 0, dy: 0, dz: 0, share: 0, dist: 0 };
  const field = (def: Field["def"], x: number, y: number, angle = 0): Field => ({ id: 1, owner: -1, x, y, z: 1.2, angle, def });

  test("whole at its mouth on its axis, less with distance and toward its edge, nothing outside its cone — and away from the mouth", () => {
    const sim = make();
    const f = field(push(), 5.5, 8.5);
    expect(forceAt(sim.map, f, 6.5, 8.5, 1, 1, out)).toBe(true);
    expect(out.share).toBeCloseTo(0.9, 6);
    expect([out.dx, out.dy, out.dz]).toEqual([1, 0, 0]);
    forceAt(sim.map, f, 10.5, 8.5, 1, 1, out);
    expect(out.share).toBeCloseTo(0.5, 6);
    // Toward its edge: the same distance, less of it.
    const edge = { x: 5.5 + 5 * Math.cos(0.45), y: 8.5 - 5 * Math.sin(0.45) };
    expect(forceAt(sim.map, f, edge.x, edge.y, 1, 1, out)).toBe(true);
    expect(out.share).toBeLessThan(0.5);
    expect(out.dy).toBeLessThan(0);
    // Outside the cone, behind the mouth, past its length: nothing.
    expect(forceAt(sim.map, f, 5.5 + 5 * Math.cos(0.7), 8.5 - 5 * Math.sin(0.7), 1, 1, out)).toBe(false);
    expect(forceAt(sim.map, f, 3.5, 8.5, 1, 1, out)).toBe(false);
    expect(forceAt(sim.map, f, 16, 8.5, 1, 1, out)).toBe(false);
    // It faces where it was made to face.
    expect(forceAt(sim.map, field(push(), 5.5, 8.5, -Math.PI / 2), 5.5, 4.5, 1, 1, out)).toBe(true);
    expect(out.dy).toBeCloseTo(-1, 6);
  });

  test("the same wall stops both: what a pull cannot draw from behind it, a push cannot drive", () => {
    const sim = make();
    // Either side of the wall at x 12 (y 4–6), 5 m apart; and the same 5 m in the open lane south of it.
    for (const def of [push(), PULL]) {
      expect({ kind: def.kind, through: forceAt(sim.map, field(def, 9.5, 5.5), 14.5, 5.5, 1, 1, out) }).toEqual({ kind: def.kind, through: false });
      expect({ kind: def.kind, open: forceAt(sim.map, field(def, 9.5, 8.5), 14.5, 8.5, 1, 1, out) }).toEqual({ kind: def.kind, open: true });
    }
  });

  test("any definition's push is a force: left standing by hand it carries whoever is in it, as a horn's does", () => {
    const sim = make();
    const foe = addAt(sim, 9.5, 8.5, { team: 1 });
    const mine = addAt(sim, 3.5, 2.5, { team: 0 });
    runTicks(sim, 1);
    holdForce(sim, { x: 6.5, y: 8.5, z: 1.2, angle: 0, owner: mine.id, team: 0, item: "test-gale", force: { kind: "push", radius: 6, arc: 0.4, drift: 8, accel: 10, lift: 0, bat: 0 }, time: 0.25 });
    runTicks(sim, ticks(0.4));
    expect(foe.x).toBeGreaterThan(9.5 + 0.5);
    expect(sim.world.all(FORCE_KIND)).toEqual([]);
  });
});

// ------------------------------------------------------------------ as seen and heard

function drawn(b: ParticleBatch, kind: number): number {
  let n = 0;
  for (let i = 0; i < b.count; i++) if (Math.floor(b.data[i * 12 + 11]! + 0.001) === kind) n++;
  return n;
}

function setup(fog = false) {
  const h = harness({ map: YARD_DEF, glow: 3000, lit: 3000, fog });
  const systems = [screamFxSystem(), fieldSystem()];
  for (const s of systems) s.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const run = (dt: number) => {
    h.ctx.visibility.update(h.ctx.sim, h.ctx.localId);
    for (const s of systems) s.update?.(h.ctx, h.frame(dt));
  };
  const build = () => builder.build(h.ctx, h.frame(0), systems);
  return { h, run, build };
}

const SCREAM_AT = { item: HORN, x: 6, y: 8.5, z: 1.2, angle: 0, arc: Math.PI / 6, length: 10, time: 0.4, soldiers: 0 };

describe("the Banshee Horn's looks", () => {
  test("a look of its own: the horn's model and icon, held as a rifle is, its scream its own", () => {
    const look = lookOf(HORN)!;
    expect(look).toMatchObject({ model: HORN, hold: "rifle", fire: "scream", icon: HORN, reload: "none" });
    expect(FIRE_STYLES.scream).toEqual({ muzzleSparks: 0, pellets: false, strike: "none" });
    expect(look.sonic!.scream).toMatchObject({ sound: "banshee", fronts: 8, ripples: 3 });
    expect(ICONS.has(HORN)).toBe(true);
    expect(MODELS.get(HORN).parts.length).toBeLessThanOrEqual(32);
    for (const p of MODELS.get(HORN).parts) expect(MATERIALS.has(p.mat)).toBe(true);
    // It kicks in the hands as it is blown.
    expect(MODELS.get(HORN).anchors!.kick).toBeGreaterThan(0);
  });

  /** The pieces of light of kind `kind` in batch `b`: where each is. */
  const pieces = (b: ParticleBatch, kind: number): { x: number; y: number; z: number }[] => {
    const out: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i < b.count; i++) if (Math.floor(b.data[i * 12 + 11]! + 0.001) === kind) out.push({ x: b.data[i * 12]!, y: b.data[i * 12 + 1]!, z: b.data[i * 12 + 2]! });
    return out;
  };

  test("the cone is seen: streaks of air leaving down it, the dust lifted as its first front passes, fronts and tears of light in a fan", () => {
    const { h, run, build } = setup();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const L = lookOf(HORN)!.sonic!.scream!;
    h.emit("scream", { ...SCREAM_AT, soldierId: me.id });
    // The air, leaving along the cone.
    const streaks = h.ctx.lit.count;
    expect(streaks).toBeGreaterThanOrEqual(L.streaks * 0.8);
    for (let i = 0; i < streaks; i++) expect(h.ctx.lit.peek(i)!.kind).toBe(LIT_KIND.Puff);
    // The blower's camera kicks back along the scream and shakes.
    expect(h.ctx.camera.kicks).toHaveLength(1);
    expect(h.ctx.camera.kicks[0]!.dx).toBeLessThan(0);
    expect(h.ctx.camera.shakes).toEqual([L.shake]);
    // The dust rises behind the first front: none yet past where it has got to, half of it by half way.
    for (let i = 0; i < 9; i++) run(1 / 60);
    const dust = Array.from({ length: h.ctx.lit.count - streaks }, (_, i) => h.ctx.lit.peek(streaks + i)!);
    expect(dust.length).toBeGreaterThan(L.dust * 0.3);
    expect(dust.length).toBeLessThan(L.dust * 0.6);
    for (const p of dust) {
      expect(p.kind).toBe(LIT_KIND.Dust);
      expect(p.vz).toBeGreaterThan(0);
    }
    for (let i = 0; i < h.ctx.lit.count; i++) {
      const p = h.ctx.lit.peek(i)!;
      expect(p.vx).toBeGreaterThan(0);
      expect(Math.abs(Math.atan2(p.vy, p.vx))).toBeLessThan(Math.PI / 6);
    }
    const f = build();
    // Its fronts and its tears: pieces of light in the fan — a halo and a white-hot line each —, every one within
    // the cone, about the scream's height.
    const halos = pieces(f.glow, GLOW_KIND.Beam);
    const hearts = pieces(f.lit, LIT_KIND.Beam);
    expect(halos.length).toBeGreaterThan(30);
    expect(hearts).toHaveLength(halos.length);
    for (const p of [...halos, ...hearts]) {
      expect(Math.abs(p.z - FAN.z)).toBeLessThanOrEqual(FAN.spread + 1e-6);
      expect(Math.abs(Math.atan2(p.y - 8.5, p.x - 6))).toBeLessThan(Math.PI / 6 + 0.12);
      expect(Math.hypot(p.x - 6, p.y - 8.5)).toBeLessThan(10 + FAN.piece);
    }
    // The fronts are arcs (pieces lying across the cone at the fan's own height): three have left by now.
    const radii = new Set(halos.filter((p) => Math.abs(p.z - FAN.z) < 1e-6).map((p) => Math.round(Math.hypot(p.x - 6, p.y - 8.5) * 2)));
    expect(radii.size).toBeGreaterThanOrEqual(3);
    // Gone a moment after the scream.
    run(1.2);
    const after = build();
    expect([pieces(after.glow, GLOW_KIND.Beam).length, pieces(after.lit, LIT_KIND.Beam).length, after.shocks.length]).toEqual([0, 0, 0]);
  });

  test("the picture ripples down the cone: rings cut to the fan racing down it, a shimmer over it, its light thrown down it", () => {
    const { h, run, build } = setup();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const L = lookOf(HORN)!.sonic!.scream!;
    // Blown west down the middle of the yard from its east end: nothing stands in the cone's first half.
    h.emit("scream", { ...SCREAM_AT, soldierId: me.id, x: 27, y: 5.5, angle: Math.PI });
    h.ctx.camera.snap(24, 5.5);
    run(0.15);
    const f = build();
    // Two of its three rings have left: each the cone's own fan, centred on the mouth, the first further and fainter.
    const rings = f.shocks.filter((s) => s.kind === 0);
    expect(rings).toHaveLength(2);
    for (const s of rings) {
      expect(s).toMatchObject({ x: 27, y: 5.5 });
      expect(s.angle).toBeCloseTo(Math.PI, 6);
      expect(s.arc).toBeCloseTo(Math.PI / 6, 6);
      expect(s.strength).toBeGreaterThan(0);
      expect(s.strength).toBeLessThanOrEqual(L.warp);
    }
    expect(rings.map((s) => s.radius).sort((a, b) => a - b)).toEqual([expect.closeTo(0.5, 1), expect.closeTo(4.5, 1)]);
    // Rings come first in the frame (they win its slots), the shimmer after: two stretches, the further the wider.
    expect(f.shocks.slice(0, 2).every((s) => s.kind === 0)).toBe(true);
    const haze = f.shocks.filter((s) => s.kind === 1);
    expect(haze).toHaveLength(FAN.haze.length);
    expect(haze[1]!.radius).toBeGreaterThan(haze[0]!.radius);
    for (const s of haze) expect(s.strength).toBeGreaterThan(0);
    // Its light: thrown down the cone from the mouth, shadowed by walls.
    const lights = f.lights.filter((l) => l.x === 27 && l.y === 5.5);
    expect(lights).toHaveLength(1);
    // (Down its way, pitched onto the floor half way along it: its axis's x the cosine of that pitch, its y nothing.)
    expect(lights[0]!.coneX).toBeLessThan(-0.85);
    expect(lights[0]!.coneY).toBeCloseTo(0, 6);
    expect(lights[0]!.color[1]).toBeGreaterThan(0);
    // The scream over, its rings run out; the shimmer hangs a little longer, then that goes too.
    run(0.55);
    const late = build();
    expect(late.shocks.filter((s) => s.kind === 0)).toEqual([]);
    expect(late.shocks.filter((s) => s.kind === 1).length).toBe(FAN.haze.length);
    expect(late.lights.filter((l) => l.x === 27 && l.y === 5.5)).toEqual([]);
    run(0.4);
    expect(build().shocks).toEqual([]);
  });

  test("a wall ends it: no front behind the wall, the ripple narrowed to what passes it; whoever stands in the cone is shaken", () => {
    const { h, run, build } = setup();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const foe = h.ctx.sim.state.soldiers.find((o) => o.team === 1)!;
    // The enemy screams at the wall (x 12, y 4–6) from 3 m west of it; the local player stands in the cone before it.
    me.x = 10.5;
    me.y = 5.5;
    run(0);
    h.emit("scream", { ...SCREAM_AT, soldierId: foe.id, x: 9, y: 5.5 });
    expect(h.ctx.camera.kicks).toEqual([]);
    expect(h.ctx.camera.shakes).toHaveLength(1);
    expect(h.ctx.camera.shakes[0]!).toBeGreaterThan(lookOf(HORN)!.sonic!.scream!.struck * 0.7);
    run(0.2);
    const f = build();
    for (const p of [...pieces(f.glow, GLOW_KIND.Beam), ...pieces(f.lit, LIT_KIND.Beam)]) {
      // Nothing behind the wall's face in its shadow (y 4–6 beyond x 13).
      expect({ ...p, behind: p.x > 13.2 && p.y > 4.4 && p.y < 5.6 + 1 }).toMatchObject({ behind: false });
    }
    // The ring that has passed the wall (6 m out: the wall is 3 m off) is cut down to a sliver of the cone that
    // passes beside it; the one still short of it is whole.
    const rings = f.shocks.filter((s) => s.kind === 0).sort((a, b) => a.radius - b.radius);
    expect(rings).toHaveLength(2);
    expect(rings[0]!.radius).toBeLessThan(3);
    expect(rings[0]!.arc).toBeCloseTo(Math.PI / 6, 6);
    expect(rings[1]!.radius).toBeGreaterThan(3);
    expect(rings[1]!.arc!).toBeLessThan(Math.PI / 6 * 0.6);
    expect(Math.abs(rings[1]!.angle!)).toBeGreaterThan(0.15);
    // The shimmer stops with the cone's axis: both stretches before the wall.
    const haze = f.shocks.filter((s) => s.kind === 1);
    expect(haze).toHaveLength(FAN.haze.length);
    for (const s of haze) expect(s.x).toBeLessThan(12);
  });

  test("an enemy's scream out of sight and out of reach: no air, no dust, no light, no ripple", () => {
    const { h, run, build } = setup(true);
    const foe = h.ctx.sim.state.soldiers.find((o) => o.team === 1)!;
    // Behind the wall (x 12, y 4–6) from the local player, screaming away from him.
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    me.x = 10.5;
    me.y = 5.5;
    run(0);
    h.emit("scream", { ...SCREAM_AT, soldierId: foe.id, x: 14.5, y: 5.5 });
    expect(h.ctx.lit.count).toBe(0);
    expect(h.ctx.camera.shakes).toEqual([]);
    for (let i = 0; i < 6; i++) run(1 / 60);
    expect(h.ctx.lit.count).toBe(0);
    const f = build();
    expect(f.shocks).toEqual([]);
    expect(f.lights.filter((l) => l.x === 14.5)).toEqual([]);
  });

  test("what only the client has loose goes with the push: brass in the cone is thrown down it, none behind the mouth", () => {
    const { h, run } = setup();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const at = (x: number, y: number): number => {
      h.ctx.lit.spawn({ x, y, z: 0.02, life: 30, size: 0.02, color: [1, 1, 1], kind: LIT_KIND.Casing, walls: true });
      return h.ctx.lit.count - 1;
    };
    const near = at(8, 8.5);
    const behind = at(4, 8.5);
    holdForce(h.ctx.sim, { x: 6, y: 8.5, z: 1.2, angle: 0, owner: me.id, team: 0, item: HORN, force: push(), time: 0.4 });
    // (It holds from its first tick on.)
    h.ctx.sim.step(new Map());
    for (let i = 0; i < 6; i++) run(1 / 60);
    expect(h.ctx.lit.peek(near)!.vx).toBeGreaterThan(1);
    expect(h.ctx.lit.peek(behind)!.vx).toBe(0);
  });
});

describe("the Banshee Horn's sounds", () => {
  const world: CueWorld = { localId: 1, floorSurface: () => "sand", soldierAt: () => null, dummyAt: () => null, random: () => 0 };
  const cues = (e: Parameters<typeof cuesFor>[0]): Cue[] => {
    const out: Cue[] = [];
    cuesFor(e, world, out);
    return out;
  };

  test("its scream is heard at its mouth, echoing, as far as a blast; what it bats back slaps where it was turned", () => {
    expect(cues({ type: "scream", ...SCREAM_AT, soldierId: 2 })).toEqual([expect.objectContaining({ name: "scream", variant: "banshee", x: 6, y: 8.5, echo: true, local: false })]);
    expect(cues({ type: "scream", ...SCREAM_AT, soldierId: 1 })[0]!.local).toBe(true);
    expect(cues({ type: "scream", ...SCREAM_AT, soldierId: 2, item: "knife" })).toEqual([]);
    expect(cues({ type: "bat", by: 2, targetId: 9, def: "he", x: 9, y: 8, z: 1, vx: 9, vy: 0, vz: 0, taken: true })).toEqual([expect.objectContaining({ name: "scream", variant: "bat", x: 9, y: 8 })]);
    expect(CUE_INFO.scream.kind).toBe("blast");
    expect(CUE_INFO.scream.reach.max).toBeGreaterThan(action().heard * 2);
  });

  test("the scream is a scream, not a beep: a blare with weight under a voice that leaps and falls, breath at a throat's resonances, torn air", () => {
    expect(soundProblems("scream", { variant: "banshee" })).toEqual([]);
    expect(soundProblems("scream", { variant: "bat" })).toEqual([]);
    const s = heard("scream", { variant: "banshee" });
    const tones = s.filter((x) => x.kind === "tone");
    const bursts = s.filter((x) => x.kind === "burst");
    expect(tones.length).toBeGreaterThanOrEqual(24);
    expect(bursts.length).toBeGreaterThanOrEqual(12);
    // Weight: a note under 70 Hz lasting all of it, and a brass blare under 250 Hz held under the voice.
    expect(tones.some((x) => x.freq < 70 && x.decay > 0.8)).toBe(true);
    const blare = tones.filter((x) => x.freq > 80 && x.freq < 250);
    expect(blare.length).toBeGreaterThanOrEqual(6);
    expect(Math.max(...blare.map((x) => x.at + x.decay))).toBeGreaterThan(0.9);
    // The voice: starts low and leaps to its top; then falls from there in overlapping beats, each starting lower
    // than the last, the last still sounding a second in — a wail that holds, not a blip that dies.
    const leap = tones.filter((x) => x.at === 0 && Math.abs(x.freq - SHRIEK.from) < SHRIEK.from * 0.04);
    expect(leap.length).toBeGreaterThanOrEqual(2);
    const sung = tones.filter((x) => x.at > 0 && x.freq > SHRIEK.to * 0.97 && x.freq < SHRIEK.top * 1.04 && x.gain > 0.04);
    const beats = [...new Set(sung.map((x) => x.at))].sort((a, b) => a - b);
    expect(beats).toHaveLength(SCREAM.beats);
    expect(beats[0]!).toBeLessThan(SCREAM.leap);
    const pitch = beats.map((at) => Math.max(...sung.filter((x) => x.at === at).map((x) => x.freq)));
    expect(pitch[0]!).toBeCloseTo(SHRIEK.top, -2);
    for (let i = 1; i < pitch.length; i++) expect(pitch[i]!).toBeLessThan(pitch[i - 1]!);
    // Each beat overlaps the next (no gap in the wail), and the last ends past a second.
    for (let i = 1; i < beats.length; i++) expect(beats[i]!).toBeLessThan(beats[i - 1]! + Math.max(...sung.filter((x) => x.at === beats[i - 1]!).map((x) => x.decay)) * 0.6);
    expect(Math.max(...sung.map((x) => x.at + x.decay))).toBeGreaterThan(1);
    // Rough: reeds a semitone apart, not one pure tone.
    expect(tones.some((x) => Math.abs(x.freq / SHRIEK.from - 1.059) < 0.03)).toBe(true);
    // Breath across the throat's resonances — bands from under 1 kHz to over 3 kHz — and air above 4 kHz.
    const bands = bursts.map((x) => x.freq).sort((a, b) => a - b);
    expect(bands.filter((f) => f > 600 && f < 1300).length).toBeGreaterThanOrEqual(2);
    expect(bands.filter((f) => f > 1400 && f < 2700).length).toBeGreaterThanOrEqual(2);
    expect(bands.filter((f) => f > 2800).length).toBeGreaterThanOrEqual(3);
    // As loud in its breath as in its reeds: more noise than any one tone.
    expect(Math.max(...bursts.map((x) => x.gain))).toBeGreaterThan(Math.max(...tones.filter((x) => x.freq > 400).map((x) => x.gain)));
  });
});
