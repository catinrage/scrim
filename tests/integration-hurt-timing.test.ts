/**
 * Integration (lead): when an enemy shoots the local player, the player is
 * hurt when the enemy's tracer lands — the damage arc and its vignette, the
 * HUD's health, the low-HP drain, "down", and the hurt sound — not on the
 * sim's instant bullet, which stays authoritative. Also a name tag's health
 * and the ShownVitals rule itself, and slow motion stretching the audio's
 * game-time delays with the tracer.
 */
import { describe, expect, test } from "bun:test";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { realDelay } from "../src/audio/timing";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { GLOW_KIND } from "../src/client/particles";
import { ShownVitals } from "../src/client/shown-vitals";
import { TRACER_SPEED } from "../src/client/tracer";
import { Emitter } from "../src/core/events";
import { BUTTON } from "../src/sim/command";
import type { SimEvent, SimEventMap } from "../src/sim/events";
import { fullItem } from "../src/sim/state";
import { headlessGame } from "./game-fixtures";
import { RANGE_DEF } from "./sim-fixtures";

const DT = 1 / 120;
const GAP = 24;

function stage() {
  const h = headlessGame({ map: RANGE_DEF, settings: { botsAi: false, fogOfWar: false } });
  const { game } = h;
  const me = game.sim.soldier(game.localId)!;
  const viper = game.sim.state.soldiers.find((s) => s.isBot)!;
  game.teleport(5.5, 4.5);
  game.teleport(5.5 + GAP, 4.5, viper.id);
  viper.slots[0] = fullItem("carbine");
  viper.activeSlot = 0;
  viper.drawTimer = 0;
  game.aimOverride = { x: 5.5 + GAP, y: 4.5 };
  game.advance(0.1);
  return { ...h, me, viper };
}

type Shown = { hp: number; armour: number; alive: boolean };
const shown = (): Shown => DEBUG_EXT.ui!.vitals!() as Shown;

/** The viper fires until the sim has hurt the player; returns the sim time of the blow. */
function shootMe(h: ReturnType<typeof stage>): number {
  const { game, me, viper } = h;
  const hp = me.hp;
  game.puppets.set(viper.id, { aimAngle: Math.PI, aimDist: GAP, buttons: BUTTON.Fire });
  for (let t = 0; t < 1 && me.hp === hp; t += DT) game.advance(DT);
  game.puppets.set(viper.id, { aimAngle: Math.PI, aimDist: GAP, buttons: 0 });
  expect(me.hp).toBeLessThan(hp);
  return game.sim.state.time;
}

const post = (h: ReturnType<typeof stage>) => h.renderer.frames.at(-1)!.post;

describe("the local player is hurt when the enemy's tracer lands", () => {
  test("the arc, the vignette and the HUD's health wait for a 24 m round", () => {
    const h = stage();
    const { game, me } = h;
    const hitAt = shootMe(h);
    const flight = GAP / TRACER_SPEED;
    // The sim knows at once; the screen does not yet.
    expect(me.hp).toBeLessThan(100);
    expect(shown().hp).toBe(100);
    expect(post(h).damage).toBe(0);
    expect(post(h).arcs?.length ?? 0).toBe(0);
    while (game.sim.state.time < hitAt + flight * 0.5) game.advance(DT);
    expect(shown().hp).toBe(100);
    expect(post(h).damage).toBe(0);
    while (game.sim.state.time < hitAt + flight + 0.04) game.advance(DT);
    expect(shown().hp).toBe(me.hp);
    expect(post(h).damage).toBeGreaterThan(0.3);
    expect(post(h).arcs!.length).toBe(1);
    // The arc points back toward the shooter (east: angle 0).
    expect(Math.abs(Math.atan2(Math.sin(post(h).damageDir), Math.cos(post(h).damageDir)))).toBeLessThan(0.3);
  });

  test("a killing round: the player shows alive, at its health, until it lands; then down", () => {
    const h = stage();
    const { game, me } = h;
    me.hp = 20;
    game.advance(DT);
    const hitAt = shootMe(h);
    const flight = GAP / TRACER_SPEED;
    expect(me.alive).toBe(false);
    expect(shown()).toMatchObject({ hp: 20, alive: true });
    expect(post(h).lowHp).toBeLessThan(0.9);
    while (game.sim.state.time < hitAt + flight * 0.5) game.advance(DT);
    expect(shown().alive).toBe(true);
    expect(post(h).lowHp).toBeLessThan(0.9);
    while (game.sim.state.time < hitAt + flight + 0.04) game.advance(DT);
    expect(shown()).toMatchObject({ hp: 0, alive: false });
    expect(post(h).lowHp).toBeGreaterThanOrEqual(0.9);
  });

  test("a name tag's health drops when the local player's round lands on the enemy", () => {
    const h = stage();
    const { game, viper } = h;
    game.forced = { buttons: BUTTON.Fire };
    while (viper.hp === 100) game.advance(DT);
    game.forced = null;
    const hitAt = game.sim.state.time;
    const vitals = () => DEBUG_EXT.ui!.vitals!(viper.id as never) as Shown;
    expect(vitals().hp).toBe(100);
    while (game.sim.state.time < hitAt + GAP / TRACER_SPEED + 0.04) game.advance(DT);
    expect(vitals().hp).toBe(viper.hp);
  });
});

/** Frames (1/60 s) after the trigger until: the tracer's head reached the end of its path, and each thing waiting for it showed. */
function firstFrames(h: ReturnType<typeof stage>, fire: () => void, target: { x: number; y: number }, shows: Record<string, () => boolean>): Record<string, number> {
  const { game } = h;
  const end = { x: 0, y: 0 };
  const off = game.sim.events.on("bullet", (e) => {
    end.x = e.x1;
    end.y = e.y1;
  });
  const first: Record<string, number> = {};
  const note = (name: string, frame: number) => {
    if (first[name] === undefined) first[name] = frame;
  };
  fire();
  for (let frame = 1; frame <= 20; frame++) {
    game.advance(1 / 60);
    const glow = h.renderer.frames.at(-1)!.glow;
    for (let i = 0; i < glow.count; i++) {
      const k = i * 12;
      if ((glow.data[k + 11]! | 0) === GLOW_KIND.Tracer && Math.hypot(glow.data[k]! - end.x, glow.data[k + 1]! - end.y) < 0.05) note("head", frame);
    }
    for (const [name, show] of Object.entries(shows)) if (show()) note(name, frame);
  }
  off();
  expect(Math.hypot(end.x - target.x, end.y - target.y)).toBeLessThan(0.5);
  return first;
}

describe("one clock: what waits for a tracer shows in the frame its head gets there", () => {
  test("the local player's round on Viper: the head, the marker, the number, the tag's health", () => {
    const h = stage();
    const { game, viper } = h;
    const ui = DEBUG_EXT.ui!;
    const stats = () => ui.stats!() as { markers: number; numbers: number };
    const first = firstFrames(
      h,
      () => {
        game.forced = { buttons: BUTTON.Fire };
        while (viper.hp === 100) game.advance(1 / 240, false);
        game.forced = null;
      },
      { x: viper.x, y: viper.y },
      {
        marker: () => stats().markers > 0,
        number: () => stats().numbers > 0,
        tag: () => (ui.vitals!(viper.id as never) as Shown).hp < 100,
      },
    );
    expect(first.head).toBeGreaterThanOrEqual(3);
    expect(first).toEqual({ head: first.head!, marker: first.head!, number: first.head!, tag: first.head! });
  });

  test("Viper's round on the local player: the head, the arc, the HUD's health", () => {
    const h = stage();
    const { game, me, viper } = h;
    const first = firstFrames(
      h,
      () => {
        game.puppets.set(viper.id, { aimAngle: Math.PI, aimDist: GAP, buttons: BUTTON.Fire });
        while (me.hp === 100) game.advance(1 / 240, false);
        game.puppets.set(viper.id, { aimAngle: Math.PI, aimDist: GAP, buttons: 0 });
      },
      { x: me.x, y: me.y },
      {
        arc: () => post(h).damage > 0,
        hud: () => shown().hp < 100,
      },
    );
    expect(first.head).toBeGreaterThanOrEqual(3);
    expect(first).toEqual({ head: first.head!, arc: first.head!, hud: first.head! });
  });
});

describe("ShownVitals", () => {
  function rig() {
    const events = new Emitter<SimEventMap>();
    const v = new ShownVitals();
    v.follow(events);
    const soldier = { id: 2, hp: 100, armour: 50, alive: true };
    return { events, v, soldier };
  }

  const hit = (damage: number, armourDamage: number, hpLeft: number, source: SimEventMap["hit"]["source"] = "carbine"): SimEventMap["hit"] => ({ targetId: 2, targetKind: "soldier", attackerId: 1, source, damage, armourDamage, hpLeft, x: 30, y: 0, z: 1.2, angle: 0, headshot: false });
  const shot = (weapon: "carbine" | "longshot"): SimEventMap["shot"] => ({ soldierId: 1, weapon, x: 0, y: 0, z: 1.2, angle: 0, burst: 0, mag: 4 });

  test("damage in flight still shows; it counts when the tracer lands", () => {
    const { events, v, soldier } = rig();
    events.emit("shot", shot("carbine"));
    soldier.hp = 83;
    soldier.armour = 33;
    events.emit("hit", hit(17, 17, 83));
    expect(v.hp(soldier)).toBe(100);
    expect(v.armour(soldier)).toBe(50);
    // The clock moves on frame by frame (game seconds), as the tracer flies.
    v.update(29 / TRACER_SPEED);
    expect(v.hp(soldier)).toBe(100);
    v.update(1 / TRACER_SPEED + 1e-6);
    expect(v.hp(soldier)).toBe(83);
    expect(v.armour(soldier)).toBe(33);
    expect(v.pending(2)).toBe(false);
  });

  test("a knife, a blast or an unknown muzzle counts at once", () => {
    const { events, v, soldier } = rig();
    soldier.hp = 55;
    events.emit("hit", hit(45, 0, 55, "knife"));
    expect(v.hp(soldier)).toBe(55);
    soldier.hp = 30;
    events.emit("hit", hit(25, 0, 30, "carbine"));
    expect(v.hp(soldier)).toBe(30);
  });

  test("a killing blow shows the health the soldier had, not the blow's full damage", () => {
    const { events, v, soldier } = rig();
    soldier.hp = 20;
    v.update(0, [soldier]);
    events.emit("shot", shot("carbine"));
    soldier.hp = 0;
    soldier.alive = false;
    events.emit("hit", hit(31, 0, 0));
    events.emit("death", { victimId: 2, victimKind: "soldier", killerId: 1, source: "carbine", x: 30, y: 0, angle: 0, headshot: false });
    expect(v.hp(soldier)).toBe(20);
    expect(v.alive(soldier)).toBe(true);
    v.update(1);
    expect(v.hp(soldier)).toBe(0);
    expect(v.alive(soldier)).toBe(false);
  });

  test("a death in flight shows alive until it lands; a respawn forgets what was owed", () => {
    const { events, v, soldier } = rig();
    events.emit("shot", shot("longshot"));
    soldier.hp = 0;
    soldier.alive = false;
    events.emit("hit", hit(110, 0, 0, "longshot"));
    events.emit("death", { victimId: 2, victimKind: "soldier", killerId: 1, source: "longshot", x: 30, y: 0, angle: 0, headshot: false });
    expect(v.alive(soldier)).toBe(true);
    expect(v.hp(soldier)).toBe(100);
    v.update(0.01);
    soldier.hp = 100;
    soldier.alive = true;
    events.emit("spawn", { soldierId: 2, team: 1, x: 5, y: 5, angle: 0 });
    expect(v.pending(2)).toBe(false);
    expect(v.hp(soldier)).toBe(100);
  });
});

describe("the hurt sound, and slow motion", () => {
  const world: CueWorld = {
    localId: 2,
    floorSurface: () => "stone",
    soldierAt: () => ({ x: 30, y: 0 }),
    dummyAt: () => null,
    random: () => 0,
    muzzleOf: () => ({ x: 0, y: 0 }),
  };

  test("the local player's hurt sound waits for the enemy's tracer", () => {
    const e: SimEvent = { type: "hit", targetId: 2, targetKind: "soldier", attackerId: 1, source: "carbine", damage: 34, armourDamage: 0, hpLeft: 66, x: 30, y: 0, z: 1.2, angle: 0, headshot: false };
    const out: Cue[] = [];
    cuesFor(e, world, out);
    expect(out.find((c) => c.name === "hurt")!.delay).toBeCloseTo(30 / TRACER_SPEED, 6);
    expect(out.find((c) => c.name === "bodyHit")!.delay).toBeCloseTo(30 / TRACER_SPEED, 6);
  });

  test("a near miss whizzes by as its tracer streaks past, not on the sim's instant bullet", () => {
    const e: SimEvent = { type: "whizz", soldierId: 2, shooterId: 1, x: 30, y: 0.4, distance: 0.4 };
    const out: Cue[] = [];
    cuesFor(e, world, out);
    expect(out[0]!.name).toBe("whizz");
    expect(out[0]!.delay).toBeCloseTo(Math.hypot(30, 0.4) / TRACER_SPEED, 6);
  });

  test("a cue's game-time delay plays that much later in slow motion (the tracer is slowed too)", () => {
    expect(realDelay(0.1, 1)).toBeCloseTo(0.1, 9);
    expect(realDelay(0.1, 0.5)).toBeCloseTo(0.2, 9);
    expect(realDelay(0.1, 0.25)).toBeCloseTo(0.4, 9);
  });
});
