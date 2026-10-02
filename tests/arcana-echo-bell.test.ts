/**
 * The Echo Bell (Arcana, batch 5: sim/content/arcana/sound.ts; client/looks/arcana/sound.ts): a gadget whose Fire
 * rings it — a wave of sound that sweeps out through walls and marks each enemy it passes for the ringer's side (the
 * `pulse` behaviour and the pulse entity: sim/items/pulse.ts, sim/pulse.ts), and a toll every enemy within earshot
 * hears, walls or none (a noise that is wholly `loud`: sim/noise.ts, sim/perception/hearing.ts).
 */
import { describe, expect, test } from "bun:test";
import { CUE_INFO, cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { BELL_RING } from "../src/audio/synth-bell";
import { FrameBuilder } from "../src/client/frame-builder";
import { FIRE_STYLES, ICONS, lookOf } from "../src/client/looks";
import { MATERIALS, MODELS } from "../src/client/looks/models";
import { GLOW_KIND } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { pulseFxSystem, WAVE } from "../src/client/systems/arcana/pulse-fx";
import type { ParticleBatch } from "../src/render/frame";
import { lastHeard } from "../src/sim/bot-memory";
import { BUTTON } from "../src/sim/command";
import { CATEGORIES, ITEMS } from "../src/sim/content";
import { ARCANA_TAG } from "../src/sim/content/arcana";
import { statusOf } from "../src/sim/damage/status";
import { hasBehaviour } from "../src/sim/items/behaviours";
import type { PulseAction } from "../src/sim/items/types";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { makeNoise } from "../src/sim/noise";
import { PULSE, PULSE_KIND, startPulse } from "../src/sim/pulse";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { teamSees } from "../src/sim/team-sight";
import { TICK_DT } from "../src/sim/types";
import { projectEntity, GROUPS } from "../src/sim/field-groups";
import { reachOutline } from "../src/client/noise-reach";
import { UiEvents, type Listener } from "../src/ui/ui-events";
import { heard, soundProblems } from "./arcana-audio-kit";
import { harness } from "./effects-fixtures";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";

const BELL = "echo-bell";

/**
 * A yard (x 1–42, y 1–9) cut by two walls from its north side down to y 8: one a tile thick at x 7, one two thick at
 * x 20–21. Its south lane (y 9) is open from end to end.
 */
const YARD_DEF: MapDef = {
  id: "test-bell-yard",
  name: "Bell yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "HA.....#............##....................BH",
    ...Array.from({ length: 7 }, () => "H......#............##.....................H"),
    "H..........................................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};
const YARD = parseMap(YARD_DEF);

const make = (rules: Partial<SimRules> = {}): Sim => new Sim(YARD, { seed: 5, rules: { botsAi: false, ...rules } });
const ticks = (s: number): number => Math.round(s / TICK_DT);
const action = (): PulseAction => ITEMS.get(BELL).fire as PulseAction;

/** A ringer at (x, y) with the bell drawn. */
function ringer(sim: Sim, x = 3.5, y = 5.5): Soldier {
  const s = addAt(sim, x, y, { team: 0 });
  arm(sim, s, BELL);
  s.drawTimer = 0;
  return s;
}

/** One ring from `s` (a press, then let go) and `after` s on. */
function ring(sim: Sim, s: Soldier, after = 0): Logged[] {
  return [...runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Fire })]])), ...runTicks(sim, ticks(after))];
}

describe("the Echo Bell's numbers", () => {
  test("an Arcana gadget whose Fire is a pulse: 12 m/s to 15 m, a 2 s mark, heard 30 m; one toll, 8 s to gather", () => {
    const item = ITEMS.get(BELL);
    expect(item).toMatchObject({ name: "Echo Bell", category: "deployable", stack: 1 });
    expect(CATEGORIES.get(item.category).key).toBe("6");
    expect(item.tags).toContain(ARCANA_TAG);
    expect(item.bot).toBeUndefined();
    expect(action()).toEqual({ kind: "pulse", trigger: { press: "press", rpm: 60 }, wave: { speed: 12, reach: 15, status: "spotted", hold: 2 }, heard: 30 });
    expect(item.ammo).toMatchObject({ magazine: 1, reserve: 0, regen: 1 / 8 });
    expect(hasBehaviour("pulse")).toBe(true);
  });
});

describe("a ring's wave", () => {
  test("its front runs out at its speed and is gone at its reach", () => {
    const sim = make();
    const s = ringer(sim);
    const log = ring(sim, s);
    expect(of(log, "pulse")).toHaveLength(1);
    const p = of(log, "pulse")[0]!;
    expect(p).toMatchObject({ soldierId: s.id, item: BELL, x: 3.5, y: 5.5, speed: 12, reach: 15 });
    const wave = () => sim.world.all(PULSE_KIND)[0];
    // The tick it is rung it has run a tick's worth; half a second on, six metres more.
    expect(wave()!.radius).toBeCloseTo(12 * TICK_DT, 9);
    runTicks(sim, ticks(0.5));
    expect(wave()!.radius).toBeCloseTo(12 * TICK_DT * 33, 9);
    // 15 m at 12 m/s: 80 ticks from the ring; then it is gone.
    const rest = runTicks(sim, 80 - 33);
    expect(wave()).toBeUndefined();
    const end = of(rest, "entityEnd").find((e) => e.entityId === p.sourceId)!;
    expect(end).toMatchObject({ kind: "pulse", reason: "spent" });
    expect(end.at - log[0]!.at).toBe(79);
  });

  test("it marks every enemy it passes, through walls, as its front reaches him — and nobody else", () => {
    const sim = make();
    const s = ringer(sim);
    // Behind the first wall, 6 m off; in the open lane, 9 m; behind it, 13 m; out of reach, 16 m; a friend, 3 m.
    const near = addAt(sim, 9.5, 5.5, { team: 1 });
    const lane = addAt(sim, 3.5 + 9 * Math.cos(0.45), 5.5 + 9 * Math.sin(0.45), { team: 1 });
    const mid = addAt(sim, 16.5, 5.5, { team: 1 });
    const far = addAt(sim, 19.5, 5.5, { team: 1 });
    const friend = addAt(sim, 3.5, 2.5, { team: 0 });
    runTicks(sim, 2);
    expect(teamSees(sim.state, 0, near.id)).toBe(false);
    const log = ring(sim, s, 1.4);
    const t0 = log[0]!.at;
    const echoes = of(log, "echo");
    expect(echoes.map((e) => e.targetId)).toEqual([near.id, lane.id, mid.id]);
    // Each as the front gets to him: his distance at 12 m/s (a tick is 0.1875 m of it).
    expect(echoes.map((e) => e.at - t0 + 1)).toEqual([6, 9, 13].map((d) => Math.ceil(d / (12 * TICK_DT))));
    expect(echoes[0]).toMatchObject({ soldierId: s.id, team: 0, item: BELL, x: 9.5, y: 5.5, hold: 2 });
    for (const e of [far, friend, s]) expect({ id: e.id, marked: statusOf(e, "spotted") !== undefined }).toEqual({ id: e.id, marked: false });
    // Nobody is hurt by it.
    for (const e of sim.state.soldiers) expect(e.hp).toBe(100);
    expect(of(log, "hit")).toEqual([]);
  });

  test("the mark is `spotted`, the ringer's: his side's sight has the enemy for 2 s, then loses him", () => {
    const sim = make();
    const s = ringer(sim);
    const near = addAt(sim, 9.5, 5.5, { team: 1 });
    const log = ring(sim, s, 0.52);
    const touched = of(log, "echo")[0]!.at;
    expect(statusOf(near, "spotted")).toMatchObject({ by: s.id, source: BELL });
    expect(teamSees(sim.state, 0, near.id)).toBe(true);
    expect(of(log, "sighting").filter((e) => e.seen)).toEqual([expect.objectContaining({ team: 0, soldierId: near.id, by: s.id })]);
    // Still his a moment before the two seconds are up; gone a moment after.
    runTicks(sim, touched + ticks(1.9) - sim.state.tick);
    expect(teamSees(sim.state, 0, near.id)).toBe(true);
    const later = runTicks(sim, ticks(0.2));
    expect(teamSees(sim.state, 0, near.id)).toBe(false);
    expect(statusOf(near, "spotted")).toBeUndefined();
    expect(of(later, "sighting")).toEqual([expect.objectContaining({ team: 0, soldierId: near.id, seen: false })]);
    // What it knew of him was where he stood, never more: no hit point of his changed hands.
    expect(near.hp).toBe(100);
  });

  test("the front marks whom it passes: one who comes in behind it is not marked, one it reaches a moment late is", () => {
    const sim = make();
    const s = ringer(sim);
    const late = addAt(sim, 40.5, 5.5, { team: 1 });
    ring(sim, s, 0.5);
    const wave = sim.world.all(PULSE_KIND)[0]!;
    expect(wave.radius).toBeGreaterThan(6);
    // Into ground the front left long ago: unmarked.
    late.x = 5.5;
    const log = runTicks(sim, ticks(0.3));
    expect(of(log, "echo")).toEqual([]);
    // Just behind its front (within its band): the front has him.
    const sim2 = make();
    const s2 = ringer(sim2);
    const runner = addAt(sim2, 40.5, 5.5, { team: 1 });
    ring(sim2, s2, 0.5);
    const w2 = sim2.world.all(PULSE_KIND)[0]!;
    runner.x = 3.5 + w2.radius - PULSE.band * 0.5;
    expect(of(runTicks(sim2, 1), "echo").map((e) => e.targetId)).toEqual([runner.id]);
  });

  test("a wave is whoever starts one's: any definition's numbers make one (the kind's own factory)", () => {
    const sim = make();
    const foe = addAt(sim, 10.5, 9.5, { team: 1 });
    const mine = addAt(sim, 4.5, 9.5, { team: 0 });
    startPulse(sim, { x: 5.5, y: 9.5, z: 1, owner: mine.id, team: 0, item: "test-sonar", wave: { speed: 40, reach: 8, status: "spotted", hold: 0.5 } });
    const log = runTicks(sim, ticks(0.25));
    expect(of(log, "echo")).toEqual([expect.objectContaining({ targetId: foe.id, item: "test-sonar", hold: 0.5 })]);
    expect(sim.world.all(PULSE_KIND)).toHaveLength(0);
  });
});

describe("the catch: everyone within 30 m hears the bell", () => {
  /** An enemy bot standing at (x, y), and what it last heard. */
  const listener = (sim: Sim, x: number, y: number, team = 1): Soldier => addAt(sim, x, y, { team, isBot: true });

  test("enemy bots within 30 m hear it through any wall, and learn where it was rung; past 30 m, and friends, do not", () => {
    const sim = make();
    const s = ringer(sim);
    // 28 m off behind three metres of wall; 33 m off; a friend's bot beside the ringer.
    const behind = listener(sim, 31.5, 5.5);
    const beyond = listener(sim, 36.5, 5.5);
    const friend = listener(sim, 3.5, 7.5, 0);
    ring(sim, s);
    const h = lastHeard(behind.bot!.memory)!;
    expect(h.kind).toBe("noise");
    // Where it was rung, as near as an ear 28 m off can tell (a tenth of the distance and a little).
    expect(Math.hypot(h.x - s.x, h.y - s.y)).toBeLessThan(28 * 0.12 * 1.5);
    expect(lastHeard(beyond.bot!.memory)).toBeNull();
    expect(lastHeard(friend.bot!.memory)).toBeNull();
    // A noise as far-carrying that defies nothing is cut by those walls to nothing: the bell's is the hearing rule's
    // own `loud`, not a way round it.
    const plain = make();
    const p = addAt(plain, 3.5, 9.5, { team: 0 });
    const deaf = listener(plain, 31.5, 5.5);
    const open = listener(plain, 31.5, 9.5);
    makeNoise(plain, { x: p.x, y: p.y, reach: 30, by: p.id, source: "test-noise" });
    expect(lastHeard(deaf.bot!.memory)).toBeNull();
    expect(lastHeard(open.bot!.memory)?.kind).toBe("noise");
  });

  test("a bot that heard it goes to look where it was rung, and fires at nothing it does not see", () => {
    const sim = make({ botsAi: true });
    const s = ringer(sim);
    const bot = listener(sim, 17.5, 5.5);
    const before = Math.hypot(bot.x - s.x, bot.y - s.y);
    ring(sim, s);
    expect(bot.bot!.mode).toBe("search");
    runTicks(sim, ticks(3));
    // Round the wall's end toward the ringer: nearer than it stood, by its legs alone.
    expect(Math.hypot(bot.x - s.x, bot.y - s.y)).toBeLessThan(before - 2);
  });

  test("a player within its reach sees its ring — where it was rung, out to 30 m — walls or none; one past it does not", () => {
    const sim = make();
    const s = ringer(sim);
    const ears = (x: number, y: number): UiEvents => {
      const me = addAt(sim, x, y, { team: 1 });
      const l: Listener = { localId: me.id, soundPings: true, ear: () => ({ x, y }), canSee: () => false, canSeeSoldier: () => false };
      return new UiEvents(sim, l);
    };
    const near = ears(31.5, 5.5);
    const far = ears(41.5, 9.5);
    const own = new UiEvents(sim, { localId: s.id, soundPings: true, ear: () => ({ x: s.x, y: s.y }), canSee: () => true, canSeeSoldier: () => true });
    ring(sim, s);
    expect(near.pings).toEqual([expect.objectContaining({ kind: "noise", x: 3.5, y: 5.5, reach: 30 })]);
    expect(far.pings).toEqual([]);
    // The ringer's own: how far he has just been heard.
    expect(own.pings).toEqual([expect.objectContaining({ kind: "noise", reach: 30 })]);
  });

  test("where the HUD draws the player's own noise by the hearing rule (Heist's), the toll's ring is one no wall holds back", () => {
    const sim = make();
    const s = ringer(sim);
    const own = new UiEvents(sim, { localId: s.id, soundPings: true, ownNoise: true, ear: () => ({ x: s.x, y: s.y }), canSee: () => true, canSeeSoldier: () => true });
    ring(sim, s);
    // Its own noise goes to the ring the hearing rule shapes (client/systems/own-noise.ts), with the toll's loudness.
    expect(own.pings).toEqual([]);
    expect(own.newOwn).toEqual([expect.objectContaining({ reach: 30, loud: 1 })]);
    // That rule's own answer east of the ringer, through both walls (x 7, x 20–21): as far as in the open — and a
    // noise of the same reach without the loudness falls short there.
    const out = new Float32Array(8);
    reachOutline(sim, own.newOwn[0]!, out);
    expect(out[0]!).toBeGreaterThan(29);
    reachOutline(sim, { ...own.newOwn[0]!, loud: 0 }, out);
    expect(out[0]!).toBeLessThan(29);
  });

  test("one toll: rung again at once it only clacks; eight seconds after its ring is over it rings again", () => {
    const sim = make();
    const s = ringer(sim);
    ring(sim, s, 1.2);
    const again = ring(sim, s);
    expect(of(again, "pulse")).toEqual([]);
    expect(of(again, "dryfire")).toHaveLength(1);
    runTicks(sim, ticks(8));
    expect(of(ring(sim, s), "pulse")).toHaveLength(1);
  });

  test("whom a wave has passed is its maker's side's to know: an enemy's client reads the wave, not its marks", () => {
    const sim = make();
    const s = ringer(sim);
    addAt(sim, 9.5, 5.5, { team: 1 });
    ring(sim, s, 0.6);
    const wave = sim.world.all(PULSE_KIND)[0]!;
    expect(wave.touched).toHaveLength(1);
    const seen = projectEntity(wave, GROUPS.public | GROUPS.presence)!;
    expect(seen).toMatchObject({ kind: "pulse", speed: 12, reach: 15 });
    expect("touched" in seen).toBe(false);
    expect(projectEntity(wave, GROUPS.public | GROUPS.presence | GROUPS.owner)).toMatchObject({ touched: wave.touched });
  });
});

// ------------------------------------------------------------------ as seen and heard

/** How many particles of `kind` a frame's batch holds (the pool's and the frame's own). */
function drawn(b: ParticleBatch, kind: number): number {
  let n = 0;
  for (let i = 0; i < b.count; i++) if (Math.floor(b.data[i * 12 + 11]! + 0.001) === kind) n++;
  return n;
}

function setup(fog = false) {
  const h = harness({ map: YARD_DEF, glow: 4000, lit: 2000, fog });
  const systems = [pulseFxSystem()];
  for (const s of systems) s.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const run = (dt: number) => {
    h.ctx.visibility.update(h.ctx.sim, h.ctx.localId);
    for (const s of systems) s.update?.(h.ctx, h.frame(dt));
  };
  const build = () => builder.build(h.ctx, h.frame(0), systems);
  return { h, run, build };
}

describe("the Echo Bell's looks", () => {
  test("a look of its own: the bell's model and icon, rung as a blade is swung, its wave its own", () => {
    const look = lookOf(BELL)!;
    expect(look).toMatchObject({ model: BELL, hold: "blade", fire: "pulse", swing: "knife", icon: BELL, reload: "none" });
    expect(FIRE_STYLES[look.fire]).toMatchObject({ strike: "none", muzzleSparks: 0 });
    expect(look.sonic!.pulse).toMatchObject({ sound: "bell", wake: 2 });
    expect(ICONS.has(BELL)).toBe(true);
    expect(MODELS.get(BELL).parts.length).toBeLessThanOrEqual(32);
    for (const p of MODELS.get(BELL).parts) expect(MATERIALS.has(p.mat)).toBe(true);
  });

  test("the ringer's side sees the whole wave: a ring and the rings in its wake, each piece at the height of what is under it, the picture bent along it", () => {
    const { h, run, build } = setup();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    h.emit("pulse", { sourceId: 900, soldierId: me.id, item: BELL, x: 3.5, y: 5.5, z: 1.2, speed: 12, reach: 15 });
    const L = lookOf(BELL)!.sonic!.pulse!;
    // Motes off the bell as it is rung.
    expect(h.ctx.glow.count).toBe(L.motes);
    run(0.5);
    const f = build();
    // 6 m out: the ring and its two wakes, in pieces — on the floor in the open, on the wall at x 7 (2.2 m) where
    // they cross it, on the map's tall rim (3 m); nothing where the ring leaves the map.
    const at = { floor: 0, wall: 0, rim: 0 };
    for (let i = 0; i < f.glow.count; i++) {
      if (Math.floor(f.glow.data[i * 12 + 11]! + 0.001) !== GLOW_KIND.Beam) continue;
      const z = f.glow.data[i * 12 + 2]!;
      if (Math.abs(z - WAVE.z) < 1e-5) at.floor++;
      else if (Math.abs(z - (2.2 + WAVE.z)) < 1e-5) {
        at.wall++;
        // (A piece's head may lie just past the wall's column of tiles.)
        expect(Math.abs(f.glow.data[i * 12]! - 7.5)).toBeLessThan(0.5 + WAVE.piece);
      } else {
        expect(z).toBeCloseTo(3 + WAVE.z, 5);
        at.rim++;
      }
    }
    expect(at.floor).toBeGreaterThan(60);
    expect(at.wall).toBeGreaterThanOrEqual(4);
    expect(at.rim).toBeGreaterThan(0);
    expect(at.floor + at.wall + at.rim).toBeLessThanOrEqual(WAVE.pieces * (1 + L.wake * WAVE.wake));
    expect(f.shocks).toHaveLength(1);
    expect(f.shocks[0]).toMatchObject({ x: 3.5, y: 5.5, kind: 0 });
    expect(f.shocks[0]!.radius).toBeCloseTo(6, 5);
    // Gone at its reach.
    run(0.8);
    expect(drawn(build().glow, GLOW_KIND.Beam)).toBe(0);
  });

  test("an enemy's wave shows only where the eye sees it: the pieces in its sight, none through the fog", () => {
    const { h, run, build } = setup(true);
    const foe = h.ctx.sim.state.soldiers.find((o) => o.team === 1)!;
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    // The enemy rings behind the wall at x 7 from the local player (at the map's first spawn, x 1.5).
    expect(me.x).toBeLessThan(7);
    run(0);
    h.emit("pulse", { sourceId: 901, soldierId: foe.id, item: BELL, x: 10.5, y: 5.5, z: 1.2, speed: 12, reach: 15 });
    expect(h.ctx.glow.count).toBe(0);
    run(0.5);
    const f = build();
    expect(f.shocks).toHaveLength(0);
    // 6 m out it has come through the wall into the local player's room: some of its pieces are in sight, not all.
    const seen = drawn(f.glow, GLOW_KIND.Beam);
    expect(seen).toBeGreaterThan(0);
    expect(seen).toBeLessThan(Math.round((2 * Math.PI * 6) / WAVE.piece));
    // None of them behind the wall, where the eye does not reach.
    for (let i = 0; i < f.glow.count; i++) {
      if (Math.floor(f.glow.data[i * 12 + 11]! + 0.001) !== GLOW_KIND.Beam) continue;
      if (f.glow.data[i * 12 + 2]! < 1) expect(f.glow.data[i * 12]!).toBeLessThan(7 + WAVE.piece);
    }
  });

  test("an echo is its maker's side's: a point where the enemy stood and rings from it while his mark holds; none for the other side", () => {
    const { h, run, build } = setup();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const foe = h.ctx.sim.state.soldiers.find((o) => o.team === 1)!;
    const echo = { sourceId: 900, soldierId: me.id, team: 0, item: BELL, targetId: foe.id, x: 9.5, y: 5.5, hold: 2 };
    h.emit("echo", echo);
    run(0.02);
    expect(h.ctx.glow.count).toBe(1);
    expect(h.ctx.glow.peek(0)).toMatchObject({ kind: GLOW_KIND.Front, x: 9.5, y: 5.5 });
    expect(drawn(build().glow, GLOW_KIND.Glow)).toBe(1);
    // A ring every half second while it holds: four in its two seconds; then nothing is left of it.
    for (let i = 0; i < 99; i++) run(0.02);
    expect(h.ctx.glow.count).toBe(4);
    run(0.1);
    expect(drawn(build().glow, GLOW_KIND.Glow)).toBe(0);
    // The enemy's own echo of a friend of the local player: not the local player's to see.
    const other = setup();
    const them = other.h.ctx.sim.state.soldiers.find((o) => o.team === 1)!;
    other.h.emit("echo", { ...echo, soldierId: them.id, team: 1, targetId: other.h.ctx.localId });
    other.run(0.02);
    expect(other.h.ctx.glow.count).toBe(0);
  });
});

describe("the Echo Bell's sounds", () => {
  const world = (side: boolean): CueWorld => ({ localId: 1, floorSurface: () => "sand", soldierAt: () => null, dummyAt: () => null, random: () => 0, onSide: () => side });
  const cues = (e: Parameters<typeof cuesFor>[0], w: CueWorld): Cue[] => {
    const out: Cue[] = [];
    cuesFor(e, w, out);
    return out;
  };

  test("its toll is heard where it was rung, by anyone, through walls; each echo by its side alone", () => {
    const pulse = { type: "pulse", sourceId: 9, soldierId: 2, item: BELL, x: 3.5, y: 5.5, z: 1.2, speed: 12, reach: 15 } as const;
    const echo = { type: "echo", sourceId: 9, soldierId: 2, team: 0, item: BELL, targetId: 7, x: 9.5, y: 5.5, hold: 2 } as const;
    expect(cues(pulse, world(false))).toEqual([expect.objectContaining({ name: "bell", variant: "toll", x: 3.5, y: 5.5, echo: true })]);
    expect(cues(echo, world(false))).toEqual([]);
    expect(cues(echo, world(true))).toEqual([expect.objectContaining({ name: "bell", variant: "echo", x: 9.5, y: 5.5, amount: 2 })]);
    // No wall muffles it, and it is made out well past the 30 m its noise carries.
    expect(CUE_INFO.bell.open).toBe(true);
    expect(CUE_INFO.bell.reach.max).toBeGreaterThan(action().heard * 2);
    // An item without a wave's sound of its own rings nothing.
    expect(cues({ ...pulse, item: "knife" }, world(true))).toEqual([]);
  });

  test("the toll is a bell: a knock, then partials that ring down for seconds, the low ones longest; an echo is a short clear note", () => {
    expect(soundProblems("bell", { variant: "toll" })).toEqual([]);
    expect(soundProblems("bell", { variant: "echo", amount: 3 })).toEqual([]);
    const toll = heard("bell", { variant: "toll" });
    const tones = toll.filter((s) => s.kind === "tone");
    // Eight partials and the three of its beating twin, and the weight under them.
    expect(tones.length).toBeGreaterThanOrEqual(11);
    const longest = tones.reduce((a, b) => (a.decay > b.decay ? a : b));
    expect(longest.decay).toBeCloseTo(BELL_RING, 1);
    expect(longest.freq).toBeLessThan(320);
    // Inharmonic: a bell, not an organ pipe — its minor third is there.
    const ratios = tones.map((s) => s.freq / longest.freq);
    expect(ratios.some((r) => Math.abs(r - 2.38) < 0.03)).toBe(true);
    expect(toll.some((s) => s.kind === "burst" && s.at < 0.005 && s.decay < 0.05)).toBe(true);
    // Echoes off its scale: different notes for different finds, all short.
    const a = heard("bell", { variant: "echo", amount: 0 });
    const b = heard("bell", { variant: "echo", amount: 4 });
    expect(a[0]!.freq).not.toBe(b[0]!.freq);
    for (const s of [...a, ...b]) expect(s.at + s.decay).toBeLessThan(0.7);
  });
});
