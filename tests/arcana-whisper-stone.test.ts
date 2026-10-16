/**
 * The Whisper Stone (Arcana, batch 5: sim/content/arcana/sound.ts; client/looks/arcana/sound.ts): a throwable that
 * comes to rest and plays the sounds of someone who is not there (the decoy entity: sim/decoys/decoy.ts) — as `sound`
 * events (sim/sounds.ts), each exactly what an ear gets of the real shot, step or reload it cannot see: bots and
 * guards go to look, enemy players see rings; the thrower's side is told which are false.
 */
import { describe, expect, test } from "bun:test";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { FrameBuilder } from "../src/client/frame-builder";
import { ICONS, lookOf } from "../src/client/looks";
import { MATERIALS, MODELS } from "../src/client/looks/models";
import { GLOW_KIND, Particles } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { decoyFxSystem } from "../src/client/systems/arcana/decoy-fx";
import { falseColor, PING_LOOK, spawnPingRings } from "../src/client/systems/hud-pings";
import { lastHeard } from "../src/sim/bot-memory";
import { BUTTON } from "../src/sim/command";
import { CATEGORIES, ITEMS, PROJECTILES } from "../src/sim/content";
import { ARCANA_TAG } from "../src/sim/content/arcana";
import { DECOY, DECOY_KIND, gunOf, reloadBeats, shotGap, startDecoy, stopDecoy, type DecoyDef, type DecoyEntity } from "../src/sim/decoys/decoy";
import type { SimEvent, SimEventMap } from "../src/sim/events";
import { entityFieldGroup, GROUPS, projectEntity, projectState } from "../src/sim/field-groups";
import { ALERT } from "../src/sim/guards/alert";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { hearsAt, SOUNDS } from "../src/sim/perception/hearing";
import type { DecoyPayload } from "../src/sim/projectiles/types";
import { Sim } from "../src/sim/sim";
import { MOVE } from "../src/sim/soldiers";
import { heardOf, soundKind, soundRow } from "../src/sim/sounds";
import type { SimRules, Soldier } from "../src/sim/state";
import { AIM_HEIGHT, TICK_DT } from "../src/sim/types";
import { PING_LIFE, UiEvents, type Listener, type Ping } from "../src/ui/ui-events";
import { heard, soundProblems } from "./arcana-audio-kit";
import { harness } from "./effects-fixtures";
import { DEPOT_SPOTS, depot, dist, play, put } from "./guard-fixtures";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";

const STONE = "whisper-stone";

/**
 * A yard (x 1–42, y 1–9) cut by a wall two tiles thick at x 20–21 from its north side down to y 8; its south lane
 * (y 9) is open from end to end.
 */
const YARD_DEF: MapDef = {
  id: "test-whisper-yard",
  name: "Whisper yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "HA..................##....................BH",
    ...Array.from({ length: 7 }, () => "H...................##.....................H"),
    "H..........................................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};
const YARD = parseMap(YARD_DEF);

const make = (rules: Partial<SimRules> = {}): Sim => new Sim(YARD, { seed: 5, rules: { botsAi: false, ...rules } });
const ticks = (s: number): number => Math.round(s / TICK_DT);
const voice = (): DecoyPayload => PROJECTILES.get(STONE).payload as DecoyPayload;
const decoys = (sim: Sim): readonly DecoyEntity[] => sim.world.all(DECOY_KIND);
const sounds = (log: readonly Logged[]) => of(log, "sound");

/** A decoy of `owner`'s at (x, y) playing `def` (the stone's own voice by default). */
const decoyAt = (sim: Sim, owner: Soldier, x: number, y: number, def: DecoyDef = voice()): DecoyEntity => startDecoy(sim, { x, y, z: 0, owner: owner.id, team: owner.team, item: STONE, def });

/** A decoy that fires one round at once, and nothing else. */
const ONE_SHOT: DecoyDef = { life: 3, delay: 0, range: 0, script: [{ kind: "shots", count: 1, time: 0.1 }, { kind: "rest", time: 60 }] };

describe("the Whisper Stone's numbers", () => {
  test("an Arcana throwable whose stone leaves a decoy where it rests: 12 s of steps, bursts and a reload", () => {
    const item = ITEMS.get(STONE);
    expect(item).toMatchObject({ name: "Whisper Stone", category: "grenade", stack: 2, aim: "floor" });
    expect(CATEGORIES.get(item.category).key).toBe("4");
    expect(item.tags).toContain(ARCANA_TAG);
    expect(item.bot).toBeUndefined();
    expect(PROJECTILES.get(STONE)).toMatchObject({ motion: "bounce", trigger: "rest-or-fuse", hitsBodies: false });
    const v = voice();
    expect(v).toMatchObject({ kind: "decoy", life: 12, delay: 0.5, range: 3 });
    expect(v.script.map((b) => b.kind)).toEqual(["steps", "shots", "rest", "shots", "reload", "steps", "shots", "rest"]);
  });

  test("thrown, it speaks where it comes to rest: its decoy is its thrower's, and nothing is hurt", () => {
    const sim = make();
    const s = addAt(sim, 5.5, 5.5, { team: 0 });
    const foe = addAt(sim, 12.5, 5.5, { team: 1 });
    arm(sim, s, STONE);
    s.drawTimer = 0;
    const aim = { aimAngle: 0, aimDist: 6 };
    const log = [...runTicks(sim, ticks(0.6), () => new Map([[s.id, cmd({ ...aim, buttons: BUTTON.Fire })]])), ...runTicks(sim, ticks(6), () => new Map([[s.id, cmd(aim)]]))];
    expect(of(log, "throw")).toHaveLength(1);
    const start = of(log, "decoy").find((e) => e.what === "start")!;
    expect(start).toMatchObject({ ownerId: s.id, team: 0, item: STONE, time: 12 });
    const d = decoys(sim)[0]!;
    expect(d).toMatchObject({ owner: s.id, team: 0, item: STONE, gun: "carbine" });
    // About where it was thrown at, lying on the floor.
    expect(Math.hypot(d.x - 11.5, d.y - 5.5)).toBeLessThan(4);
    expect(d.z).toBe(0);
    expect(sounds(log).length).toBeGreaterThan(8);
    expect(of(log, "hit")).toEqual([]);
    expect([s.hp, foe.hp]).toEqual([100, 100]);
  });
});

describe("a decoy plays its script", () => {
  test("footsteps at a runner's stride along open floor, its owner's gun at that gun's rate, that gun's reload — each beat in its turn", () => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    const d = decoyAt(sim, s, 30.5, 5.5);
    const carbine = ITEMS.get("carbine");
    expect(d.gun).toBe("carbine");
    const t0 = sim.state.tick;
    const log = runTicks(sim, ticks(7));
    const all = sounds(log);
    // Half a second of silence, then the run: 1.2 s of steps at the carbine's pace, a stride apart, feet by turns.
    const steps = Math.round((1.2 * carbine.runSpeed) / MOVE.stride);
    const first = all.slice(0, steps);
    expect(first.every((e) => e.of === "step")).toBe(true);
    expect(first[0]!.at - t0).toBe(ticks(0.5));
    expect(first.map((e) => e.foot)).toEqual(first.map((_, i) => (i % 2 === 0 ? 0 : 1)));
    for (const e of first) {
      expect(e).toMatchObject({ by: s.id, z: 0, surface: "sand", speed: carbine.runSpeed });
      // Along its line through the stone, within its range, on open floor.
      expect(Math.hypot(e.x - d.x, e.y - d.y)).toBeLessThanOrEqual(3 + 1e-9);
      expect(sim.map.heightAt(Math.floor(e.x), Math.floor(e.y))).toBe(0);
    }
    const stride = Math.hypot(first[1]!.x - first[0]!.x, first[1]!.y - first[0]!.y);
    expect(stride).toBeCloseTo(MOVE.stride, 6);
    const gaps = first.slice(1).map((e, i) => (e.at - first[i]!.at) * TICK_DT);
    for (const g of gaps) expect(Math.abs(g - MOVE.stride / carbine.runSpeed)).toBeLessThan((MOVE.stride / carbine.runSpeed) * DECOY.uneven + TICK_DT);
    // Then the burst: four rounds of the carbine a cycle apart, from where it stands, at the chest's height.
    const burst = all.slice(steps, steps + 4);
    expect(burst.map((e) => [e.of, e.item, e.z])).toEqual(Array.from({ length: 4 }, () => ["shot", "carbine", AIM_HEIGHT]));
    const gap = shotGap(carbine, -1);
    for (let i = 1; i < 4; i++) expect(Math.abs((burst[i]!.at - burst[i - 1]!.at) * TICK_DT - gap)).toBeLessThanOrEqual(TICK_DT);
    // A breath, three more, and the reload: the carbine's stages at the carbine's own timings.
    const rest = all.slice(steps + 4);
    expect(rest.slice(0, 3).every((e) => e.of === "shot")).toBe(true);
    expect((rest[0]!.at - burst[3]!.at) * TICK_DT).toBeGreaterThan(0.45);
    const reload = rest.slice(3, 7);
    const stages = reloadBeats(carbine);
    expect(reload.map((e) => [e.of, e.item, e.stage])).toEqual(stages.map(([stage]) => ["reload", "carbine", stage]));
    for (let i = 1; i < reload.length; i++) expect(Math.abs((reload[i]!.at - reload[i - 1]!.at) * TICK_DT - stages[i - 1]![1])).toBeLessThanOrEqual(TICK_DT);
    // And on: steps again once the reload is done.
    expect(rest[7]!.of).toBe("step");
    expect((rest[7]!.at - reload[3]!.at) * TICK_DT).toBeGreaterThanOrEqual(stages[3]![1] - TICK_DT);
  });

  test("it goes on for its life, round and round, and is gone: its owner's side told as it starts, at every sound and as it ends", () => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    const d = decoyAt(sim, s, 30.5, 5.5);
    const log = [...sim.log.map((e) => ({ ...e, at: sim.state.tick })), ...runTicks(sim, ticks(12.5))] as Logged[];
    const told = of(log, "decoy");
    expect(told[0]).toMatchObject({ entityId: d.id, ownerId: s.id, team: 0, what: "start", x: 30.5, y: 5.5, time: 12 });
    expect(told[told.length - 1]).toMatchObject({ entityId: d.id, what: "end" });
    expect(of(log, "entityEnd").filter((e) => e.entityId === d.id)).toEqual([expect.objectContaining({ kind: "decoy", reason: "spent" })]);
    expect(decoys(sim)).toEqual([]);
    // Every sound it made was announced to its side just before it, at the same place; the script came round twice.
    const all = sounds(log);
    const marks = told.filter((e) => e.what === "sound");
    expect(marks).toHaveLength(all.length);
    all.forEach((e, i) => expect([marks[i]!.x, marks[i]!.y, marks[i]!.at]).toEqual([e.x, e.y, e.at]));
    expect(all.filter((e) => e.of === "reload" && e.stage === "start").length).toBe(2);
    // Stopped by hand, it ends at once.
    const again = decoyAt(sim, s, 30.5, 5.5);
    stopDecoy(sim, again, "removed");
    expect(runTicks(sim, ticks(2)).filter((e) => e.type === "sound")).toEqual([]);
  });

  test("the gun is its owner's own, as it is carried: through its suppressor if it wears one; with no gun, footsteps alone", () => {
    const quiet = make();
    const s = addAt(quiet, 3.5, 3.5, { team: 0, primary: "m4a1s" });
    // It comes bare (sim/items/modes.ts startMode); its can screwed on, the decoy fires through it.
    expect(gunOf(s)).toEqual({ item: "m4a1s", mode: 1 });
    s.items.find((it) => it.def === "m4a1s")!.mode = 0;
    expect(gunOf(s)).toEqual({ item: "m4a1s", mode: 0 });
    decoyAt(quiet, s, 30.5, 5.5, ONE_SHOT);
    const [shot] = sounds(runTicks(quiet, 4));
    expect(shot).toMatchObject({ of: "shot", item: "m4a1s", mode: 0 });
    expect(soundRow(shot!)).toBe(SOUNDS.silenced);
    // Its can off (as it comes): heard as far as any shot.
    const loud = make();
    const l = addAt(loud, 3.5, 3.5, { team: 0, primary: "m4a1s" });
    decoyAt(loud, l, 30.5, 5.5, ONE_SHOT);
    const [bare] = sounds(runTicks(loud, 4));
    expect(bare).toMatchObject({ item: "m4a1s", mode: 1 });
    expect(soundRow(bare!)).toBe(SOUNDS.shot);
    // Nothing that fires: its shots and its reloads are silence.
    const bare2 = make();
    const k = addAt(bare2, 3.5, 3.5, { team: 0, primary: null });
    k.items = k.items.filter((it) => ITEMS.get(it.def).fire?.kind !== "hitscan");
    expect(gunOf(k)).toBeNull();
    decoyAt(bare2, k, 30.5, 5.5);
    const only = sounds(runTicks(bare2, ticks(11)));
    expect(only.length).toBeGreaterThan(10);
    expect(new Set(only.map((e) => e.of))).toEqual(new Set(["step"]));
  });

  test("its phantom keeps to open floor: against a wall it runs along it, in a nook it treads on the spot", () => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    // Hard against the east face of the wall (x 22), and in the yard's north-east corner.
    for (const [x, y] of [
      [22.3, 5.5],
      [42.6, 1.4],
    ] as const) {
      const d = decoyAt(sim, s, x, y);
      const log = runTicks(sim, ticks(2));
      for (const e of sounds(log)) expect({ x: e.x, y: e.y, open: sim.map.heightAt(Math.floor(e.x), Math.floor(e.y)) === 0 }).toEqual({ x: e.x, y: e.y, open: true });
      expect(d.hi - d.lo).toBeGreaterThan(1);
      stopDecoy(sim, d, "removed");
    }
  });
});

describe("its sounds are heard as real ones are", () => {
  /** What an enemy bot at (bx, by) last heard after a decoy of team 0's fires one round at (x, y). */
  const fake = (x: number, y: number, bx: number, by: number, team = 1): ReturnType<typeof lastHeard> => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    const b = addAt(sim, bx, by, { team, isBot: true });
    decoyAt(sim, s, x, y, ONE_SHOT);
    runTicks(sim, 3);
    return lastHeard(b.bot!.memory);
  };
  /** The same after a soldier of team 0 standing at (x, y) fires one round of its carbine. */
  const real = (x: number, y: number, bx: number, by: number): ReturnType<typeof lastHeard> => {
    const sim = make();
    const s = addAt(sim, x, y, { team: 0, aim: Math.PI / 2 });
    s.drawTimer = 0;
    const b = addAt(sim, bx, by, { team: 1, isBot: true });
    runTicks(sim, 3, (i) => new Map([[s.id, cmd({ aimAngle: Math.PI / 2, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    return lastHeard(b.bot!.memory);
  };

  test("a false shot carries as far as a real one: 24 m in the open, not through two metres of wall — and the two agree everywhere", () => {
    // In the open lane, and across the wall at x 20–21.
    expect(fake(14.5, 9.5, 38.5, 9.5)?.kind).toBe("shot");
    expect(fake(14.5, 5.5, 38.5, 5.5)).toBeNull();
    // Nearer, the wall no longer hides it; past a shot's reach, the open does not carry it.
    expect(fake(14.5, 5.5, 30.5, 5.5)?.kind).toBe("shot");
    expect(fake(8.5, 9.5, 40.5, 9.5)).toBeNull();
    for (const [x, y, bx, by] of [
      [14.5, 9.5, 38.5, 9.5],
      [14.5, 5.5, 38.5, 5.5],
      [14.5, 5.5, 30.5, 5.5],
      [8.5, 9.5, 40.5, 9.5],
    ] as const) {
      const [f, r] = [fake(x, y, bx, by), real(x, y, bx, by)];
      expect({ at: [x, y, bx, by], fake: f?.kind ?? null }).toEqual({ at: [x, y, bx, by], fake: r?.kind ?? null });
      // The hearing rule itself says the same of a shot from there (a fake's muzzle is a hand's reach from where it stands).
      const sim = make();
      expect(f !== null).toBe(hearsAt(sim, bx, by, { x, y, reach: SOUNDS.shot.reach, loud: SOUNDS.shot.loud }) > 0);
    }
    // Its owner's friends' bots do not stir.
    expect(fake(14.5, 9.5, 20.5, 9.5, 0)).toBeNull();
  });

  test("what an ear gets of the real thing and of the false one is one record, field for field", () => {
    // The real ones: a soldier of team 0 runs, fires and reloads its carbine where the decoy will play.
    const sim = make();
    const s = addAt(sim, 30.5, 5.5, { team: 0 });
    s.drawTimer = 0;
    const run = runTicks(sim, ticks(1), () => new Map([[s.id, cmd({ moveX: 1 })]]));
    const fire = runTicks(sim, 4, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    const load = runTicks(sim, ticks(1), (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Reload : 0 })]]));
    const realStep = heardOf(of(run, "step").filter((e) => e.loud).pop()!)!;
    const realShot = heardOf(of(fire, "shot")[0]!)!;
    const realLoad = heardOf(of(load, "reload")[0]!, s)!;
    // The false ones: its decoy's.
    const other = make();
    const t = addAt(other, 3.5, 3.5, { team: 0 });
    decoyAt(other, t, 30.5, 5.5);
    const all = sounds(runTicks(other, ticks(6)));
    const by = (of: string) => all.find((e) => e.of === of)!;
    const strip = ({ at: _at, type: _type, ...e }: Logged & SimEventMap["sound"]): SimEventMap["sound"] => e;
    for (const [fakeOne, realOne] of [
      [strip(by("step")), realStep],
      [strip(by("shot")), realShot],
      [strip(by("reload")), realLoad],
    ] as const) {
      // The same fields, no more and no fewer — nothing that says what made it …
      expect(Object.keys(fakeOne).sort()).toEqual(Object.keys(realOne).sort());
      // … and the same in everything but where and which way: the event, the gun, its mode, the floor, the foot's kind, the height.
      const { x: _x, y: _y, angle: _a, foot: _f, by: _by, ...f } = fakeOne;
      const { x: _x2, y: _y2, angle: _a2, foot: _f2, by: _by2, ...r } = realOne;
      expect(f).toEqual(r);
      expect([soundRow(fakeOne), soundKind(fakeOne)]).toEqual([soundRow(realOne), soundKind(realOne)]);
    }
    // Put down to a soldier, as a real one is: its owner.
    expect(by("shot").by).toBe(t.id);
    expect(realShot.by).toBe(s.id);
    // What has no sound of its own to hear has none: a walking step, a reload's end, anything else.
    expect(heardOf({ type: "step", soldierId: 1, x: 0, y: 0, foot: 0, surface: "sand", speed: 2, loud: false })).toBeNull();
    expect(heardOf({ type: "reload", soldierId: 1, weapon: "carbine", stage: "done" }, s)).toBeNull();
    expect(heardOf({ type: "dryfire", soldierId: 1, weapon: "carbine" })).toBeNull();
  });
});

describe("bots and guards go to look, and fire at nothing", () => {
  test("an enemy bot hears it, walks to where the sounds come from, and never fires", () => {
    const sim = make({ botsAi: true });
    // The thrower out of everyone's sight west of the wall; the stone east of it; the bot further east still.
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    const bot = addAt(sim, 40.5, 3.5, { team: 1, isBot: true });
    const d = decoyAt(sim, s, 27.5, 5.5);
    const before = Math.hypot(bot.x - d.x, bot.y - d.y);
    let nearest = before;
    const log: Logged[] = [];
    for (let i = 0; i < ticks(11); i++) {
      log.push(...runTicks(sim, 1));
      nearest = Math.min(nearest, Math.hypot(bot.x - d.x, bot.y - d.y));
      // A place heard is never a target.
      expect(bot.bot!.targetId).toBe(-1);
    }
    expect(lastHeard(bot.bot!.memory)).not.toBeNull();
    expect(["shot", "step"]).toContain(lastHeard(bot.bot!.memory)!.kind);
    // It came to look: within the phantom's run of the stone.
    expect(nearest).toBeLessThan(4);
    expect(before - nearest).toBeGreaterThan(8);
    expect(of(log, "shot")).toEqual([]);
    expect(bot.shotCount).toBe(0);
    expect(bot.bot!.memory.seen).toEqual([]);
  });

  test("a guard hears a thief's stone — footsteps, for a thief carries no gun —, walks to it, finds nothing and goes back", () => {
    const { sim, thief, st, guard } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    put(thief, { x: 3.5, y: 20.5 });
    play(sim, 1);
    expect(gunOf(thief)).toBeNull();
    const landed = { x: 26.5, y: 6.5 };
    startDecoy(sim, { ...landed, z: 0, owner: thief.id, team: thief.team, item: STONE, def: voice() });
    const heardIt = play(sim, 4, () => g.alert >= ALERT.Suspicious);
    expect(new Set(of(heardIt, "sound").map((e) => e.of))).toEqual(new Set(["step"]));
    expect(of(heardIt, "alert")[0]).toMatchObject({ soldierId: g.id, level: 1, why: "noise", target: -1 });
    let nearest = Number.POSITIVE_INFINITY;
    const rest = play(sim, 45, () => {
      nearest = Math.min(nearest, dist(g, landed));
      return g.alert === ALERT.Calm && sim.world.all(DECOY_KIND).length === 0;
    });
    // To where the steps were (they range 3 m round the stone) …
    expect(nearest).toBeLessThan(4);
    // … and nothing came of it: no current, no cuffs, no alarm, nobody seen.
    const all = [...heardIt, ...rest];
    expect([of(all, "shot").length, of(all, "tase").length, st.alarms, st.seen]).toEqual([0, 0, 0, 0]);
    expect(g.bot!.memory.seen).toEqual([]);
    expect(g.alert).toBe(ALERT.Calm);
  });
});

describe("nothing an enemy receives says a sound is false", () => {
  /** A listener `id` at (x, y) who sees nothing of what it hears. */
  const blind = (id: number, x: number, y: number): Listener => ({ localId: id, soundPings: true, ear: () => ({ x, y }), canSee: () => false, canSeeSoldier: () => false });

  test("an enemy's ring of a false shot is the ring of a real one; the thrower's side's is marked", () => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    const friend = addAt(sim, 5.5, 3.5, { team: 0 });
    const foe = addAt(sim, 36.5, 5.5, { team: 1 });
    const enemy = new UiEvents(sim, blind(foe.id, foe.x, foe.y));
    const mine = new UiEvents(sim, blind(s.id, s.x, s.y));
    const ally = new UiEvents(sim, blind(friend.id, 24.5, 5.5));
    decoyAt(sim, s, 30.5, 5.5, ONE_SHOT);
    const [shot] = sounds(runTicks(sim, 3));
    const fakeRing = { ...enemy.pings[0]! };
    expect(fakeRing).toEqual({ x: shot!.x, y: shot!.y, kind: "shot", age: 0, life: PING_LIFE.shot });
    expect("fake" in fakeRing).toBe(false);
    // The same listener, a real shot from the same muzzle: the same ring, key for key.
    const again = make();
    const shooter = addAt(again, 30.5, 5.5, { team: 0 });
    const foe2 = addAt(again, 36.5, 5.5, { team: 1 });
    const enemy2 = new UiEvents(again, blind(foe2.id, foe2.x, foe2.y));
    again.events.emit("shot", { soldierId: shooter.id, weapon: "carbine", x: shot!.x, y: shot!.y, z: AIM_HEIGHT, angle: 0, burst: 0, mag: 29 });
    expect(enemy2.pings).toEqual([fakeRing]);
    // The thrower's own, and its friend's in earshot: the same ring, marked false — whether or not the spot is in sight.
    const marked: Ping = { ...fakeRing, fake: true };
    expect(mine.pings).toEqual([marked]);
    expect(ally.pings).toEqual([marked]);
    const seeing = new UiEvents(sim, { ...blind(friend.id, 24.5, 5.5), canSee: () => true, canSeeSoldier: () => true });
    const enemySeeing = new UiEvents(sim, { ...blind(foe.id, foe.x, foe.y), canSee: () => true, canSeeSoldier: () => true });
    decoyAt(sim, s, 30.5, 7.5, ONE_SHOT);
    runTicks(sim, 3);
    expect(seeing.pings).toEqual([expect.objectContaining({ fake: true })]);
    // An enemy with the spot in sight gets no ring, as it gets none of a shot whose shooter it sees: it sees nobody there.
    expect(enemySeeing.pings).toEqual([]);
  });

  test("its events name nothing of the decoy but to its owner's side; the state an enemy is sent shows a stone", () => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    const d = decoyAt(sim, s, 30.5, 5.5);
    const log = runTicks(sim, ticks(3));
    // Everything it emits besides its own side's `decoy` events: `sound`s with a sound's fields alone.
    const mine = new Set(["decoy"]);
    const rest = log.filter((e) => !mine.has(e.type) && e.type !== "status" && e.type !== "sighting");
    expect(new Set(rest.map((e) => e.type))).toEqual(new Set(["sound"]));
    const allowed = new Set(["type", "at", "of", "x", "y", "z", "by", "item", "mode", "angle", "stage", "foot", "surface", "speed"]);
    for (const e of rest) {
      for (const k of Object.keys(e)) expect({ k, ok: allowed.has(k) }).toEqual({ k, ok: true });
      expect(Object.values(e as unknown as Record<string, unknown>).includes(d.id)).toBe(false);
    }
    // Its record, as whoever perceives it may know it: where it lies and what it looks like. Its script, its gun, its
    // phantom and its clock are the server's.
    const shown = projectEntity(d, GROUPS.public | GROUPS.presence)!;
    expect(Object.keys(shown).sort()).toEqual(["angle", "id", "item", "kind", "owner", "team", "vx", "vy", "vz", "x", "y", "z"]);
    for (const k of ["age", "life", "script", "beat", "left", "wait", "gun", "mode", "speed", "axis", "lo", "hi", "at", "way", "foot"]) expect({ k, group: entityFieldGroup("decoy", k) }).toEqual({ k, group: "server" });
    // The same through the whole state's projection, its owner's too: only the server has the rest.
    for (const groups of [GROUPS.public | GROUPS.presence, GROUPS.public | GROUPS.presence | GROUPS.owner]) {
      const sent = projectState(sim.state, groups).entities!.find((e) => e.id === d.id)!;
      expect("script" in sent || "gun" in sent || "wait" in sent).toBe(false);
    }
  });

  test("the audio sounds a false shot, step and reload with the cues of the real ones", () => {
    const world: CueWorld = { localId: 99, floorSurface: () => "sand", soldierAt: (id) => (id === 7 ? { x: 30.5, y: 5.5 } : null), dummyAt: () => null, random: () => 0.5 };
    const cues = (e: SimEvent): Cue[] => {
      const out: Cue[] = [];
      cuesFor(e, world, out);
      return out;
    };
    const shot = { type: "shot", soldierId: 7, weapon: "carbine", x: 31, y: 5.5, z: AIM_HEIGHT, angle: 0.4, burst: 2, mag: 20 } as const;
    const step = { type: "step", soldierId: 7, x: 30.5, y: 5.5, foot: 1, surface: "sand", speed: 4.7, loud: true } as const;
    const reload = { type: "reload", soldierId: 7, weapon: "carbine", stage: "magIn" } as const;
    for (const e of [shot, step, reload]) {
      const real = cues(e);
      const fake = cues({ type: "sound", ...heardOf(e, { x: 30.5, y: 5.5 })! });
      expect(real.length).toBeGreaterThan(0);
      expect(fake).toEqual(real);
    }
    // A scattergun's pump after its shot, a revolver's brass at its reload: the gun's own extras come with it.
    const pump = cues({ type: "sound", of: "shot", x: 31, y: 5.5, z: AIM_HEIGHT, by: 7, item: "scattergun", angle: 0 });
    expect(pump.map((c) => c.name)).toEqual(cues({ ...shot, weapon: "scattergun" }).map((c) => c.name));
    expect(pump.map((c) => c.name)).toContain("cycle");
  });
});

// ------------------------------------------------------------------ as seen and heard

function setup() {
  const h = harness({ map: YARD_DEF, glow: 2000, lit: 2000 });
  const systems = [decoyFxSystem()];
  for (const s of systems) s.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const run = (dt: number) => {
    for (const s of systems) s.update?.(h.ctx, h.frame(dt));
  };
  const build = () => builder.build(h.ctx, h.frame(0), systems);
  return { h, run, build };
}

describe("the Whisper Stone's looks", () => {
  test("a look of its own: the stone's model and icon, thrown as a grenade is; it lies where it speaks", () => {
    const look = lookOf(STONE)!;
    expect(look).toMatchObject({ model: STONE, hold: "grenade", fire: "throw", icon: STONE, reload: "none" });
    expect(look.grenade).toBeDefined();
    expect(look.sonic!.decoy).toMatchObject({ sound: "whisper" });
    expect(ICONS.has(STONE)).toBe(true);
    expect(MODELS.get(STONE).parts.length).toBeLessThanOrEqual(32);
    for (const p of MODELS.get(STONE).parts) expect(MATERIALS.has(p.mat)).toBe(true);
    // The decoy is drawn by its kind's renderer, as its item's model.
    const h = harness({ map: YARD_DEF, entities: true });
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const before = h.build().entities.length;
    startDecoy(h.ctx.sim, { x: me.x + 2, y: me.y, z: 0, owner: me.id, team: me.team, item: STONE, def: voice() });
    expect(h.build().entities.length).toBeGreaterThan(before);
  });

  test("its owner's side sees it awake — motes as it wakes, a breath of light and a ring at each sound, dust at its end; nobody else sees any of it", () => {
    const { h, run, build } = setup();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const L = lookOf(STONE)!.sonic!.decoy!;
    const event = { entityId: 700, ownerId: me.id, team: 0, item: STONE, x: 10.5, y: 5.5, z: 0, time: 12 };
    h.emit("decoy", { ...event, what: "start" });
    expect(h.ctx.glow.count).toBe(L.motes);
    run(0.02);
    expect(build().glow.count).toBeGreaterThan(L.motes);
    // A sound two metres off: a ring off the stone and its voice thrown there.
    const n = h.ctx.glow.count;
    h.emit("decoy", { ...event, what: "sound", x: 12.5, y: 5.5, z: 1.2 });
    expect(h.ctx.glow.count).toBe(n + 2);
    expect(h.ctx.glow.peek(n)).toMatchObject({ kind: GLOW_KIND.Front, x: 10.5, y: 5.5 });
    h.emit("decoy", { ...event, what: "end" });
    expect(h.ctx.lit.count).toBe(L.dust);
    run(0.02);
    // The enemy's decoy: nothing of it is the local player's to see.
    const other = setup();
    const foe = other.h.ctx.sim.state.soldiers.find((o) => o.team === 1)!;
    for (const what of ["start", "sound", "end"]) other.h.emit("decoy", { ...event, ownerId: foe.id, team: 1, what });
    other.run(0.02);
    expect([other.h.ctx.glow.count, other.h.ctx.lit.count, other.build().glow.count]).toEqual([0, 0, 0]);
  });

  test("a false ring is the ring of its kind in a cold colour, struck through; a real one is as it ever was", () => {
    const glow = new Particles(64);
    const real: Ping = { x: 4, y: 4, kind: "shot", age: 0, life: PING_LIFE.shot };
    expect(spawnPingRings(glow, [{ ...real }])).toBe(2);
    expect(glow.peek(0)).toMatchObject({ kind: GLOW_KIND.Front });
    const warm = glow.peek(0)!;
    const other = new Particles(64);
    expect(spawnPingRings(other, [{ ...real, fake: true }])).toBe(4);
    const cold = other.peek(0)!;
    // The same front — where it is, its run — in another colour.
    expect([cold.kind, cold.x, cold.y, cold.life]).toEqual([warm.kind, warm.x, warm.y, warm.life]);
    const c = falseColor(PING_LOOK.shot.color);
    expect(c[2]).toBeGreaterThan(c[0] * 2);
    expect(PING_LOOK.shot.color[0]).toBeGreaterThan(PING_LOOK.shot.color[2] * 2);
    // Two strokes crossed where it rang out.
    expect([other.peek(2)!.kind, other.peek(3)!.kind]).toEqual([GLOW_KIND.Streak, GLOW_KIND.Streak]);
  });
});

describe("the Whisper Stone's sounds", () => {
  test("its whisper is its owner's side's: as it wakes and as it falls silent, never at its sounds", () => {
    const world = (side: boolean): CueWorld => ({ localId: 1, floorSurface: () => "sand", soldierAt: () => null, dummyAt: () => null, random: () => 0, onSide: () => side });
    const cues = (what: string, side: boolean): Cue[] => {
      const out: Cue[] = [];
      cuesFor({ type: "decoy", entityId: 9, ownerId: 2, team: 0, item: STONE, what, x: 8, y: 5, z: 0, time: 12 }, world(side), out);
      return out;
    };
    expect(cues("start", true)).toEqual([expect.objectContaining({ name: "whisper", variant: "wake", x: 8, y: 5 })]);
    expect(cues("end", true)).toEqual([expect.objectContaining({ name: "whisper", variant: "fade" })]);
    expect(cues("sound", true)).toEqual([]);
    expect([...cues("start", false), ...cues("end", false)]).toEqual([]);
  });

  test("a whisper is breath, not a tone: bands of hiss shaped into syllables", () => {
    expect(soundProblems("whisper", { variant: "wake" })).toEqual([]);
    expect(soundProblems("whisper", { variant: "fade" })).toEqual([]);
    const wake = heard("whisper", { variant: "wake" });
    const bursts = wake.filter((s) => s.kind === "burst");
    expect(bursts.length).toBeGreaterThanOrEqual(9);
    // Mostly noise: what tone there is, is faint under it.
    const loudest = (kind: string) => Math.max(...wake.filter((s) => s.kind === kind).map((s) => s.gain));
    expect(loudest("burst")).toBeGreaterThan(loudest("tone") * 1.5);
  });
});
