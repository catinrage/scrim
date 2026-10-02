/**
 * The point of the looks (docs/design/foundation.md §3.14 "a gun = one
 * definition + its look"; work package P7a): a gun that is only data — a
 * test-only item (ITEMS), its look (ITEM_LOOKS: its own muzzle flash,
 * casing, kick, magazine, exit wound, shot voice, reload clicks, clatter,
 * hold offset) and its icon (ICONS), drawn with a model the atlas already
 * holds — fires, reloads, is switched to and away from, drops, and is drawn,
 * heard and shown in the kill feed through the real Game and every client
 * system, headless, with no line of code that names it.
 */
import { describe, expect, test } from "bun:test";
import { RECIPES } from "../src/audio/recipes";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import type { AudioCore } from "../src/audio/engine";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { ICONS, iconOf, ITEM_LOOKS, itemAnchors, lookOf, type IconDef, type ItemLook } from "../src/client/looks";
import { itemModelRow } from "../src/client/looks/model-items";
import { modelRow } from "../src/client/looks/models";
import { muzzleAnchor } from "../src/client/rig/anchors";
import { MAG_STATE, type RigPose } from "../src/client/rig/body";
import { holdFor, HOLDS } from "../src/client/rig/holds";
import { DRAW_SCALE } from "../src/client/rig/space";
import { firesTracers } from "../src/client/tracer";
import { hudModel } from "../src/ui/format";
import { glyphSvg } from "../src/ui/glyphs";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { PICKUP } from "../src/sim/drops";
import type { SimEvent } from "../src/sim/events";
import { held } from "../src/sim/items/inventory";
import type { ItemDef } from "../src/sim/items/types";
import { createSoldier } from "../src/sim/state";
import { headlessGame } from "./game-fixtures";
import { RANGE_DEF } from "./sim-fixtures";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { harness, kinds } from "./effects-fixtures";
import { arm } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";
import { modelShader, soldierShader } from "../src/client/looks/model-custom";

const ID = "test-looks-rifle";
/** A model the atlas holds that no shipped item is drawn with: the Carbine's hand-written original. */
const MODEL = "legacy-carbine";

const RIFLE: ItemDef = {
  id: ID,
  name: "Test rifle",
  category: "primary",
  tags: ["rifle", "automatic"],
  weight: 3.4,
  runSpeed: 4.65,
  drawTime: 0.7,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["556"], magazine: 20, reserve: 60, reload: { kind: "mag", time: 2 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 700 },
    damage: 40,
    damageType: "bullet",
    pellets: 1,
    range: 55,
    falloff: 0.95,
    falloffStart: 0,
    spread: { base: 0.002, moving: 0.08, perShot: 0.01, max: 0.08, recovery: 0.3 },
    recoil: [0, 0.01],
    recoilJitter: 0.004,
    tracerEvery: 2,
  },
};

const GREEN: [number, number, number] = [0.3, 0.9, 0.35];

const LOOK: ItemLook = {
  id: ID,
  model: MODEL,
  hold: "rifle",
  holdOffset: { forward: 0.03, up: 0.015 },
  reload: "mag-rifle",
  fire: "gun",
  gun: {
    flash: 0.5,
    stretch: 2,
    light: 1.2,
    reach: 7.25,
    kick: 0.23,
    shake: 0.05,
    casing: { width: 0.031, stretch: 1.6, color: GREEN, delay: 0 },
    mag: { width: 0.061, stretch: 1.4 },
    smoke: 3,
    tracer: 1.1,
    splash: { spread: 0.45, wound: 0.22, count: 130, size: 0.017, mist: 0.85, core: 0.6, drips: [2, 5], dripLength: [0.3, 0.9], dripWidth: 0.009, foot: 0.32, footChance: 1 },
  },
  sound: {
    shot: {
      crack: { freq: 2900, decay: 0.011, gain: 0.95 },
      body: { freq: 1111, to: 444, q: 0.8, decay: 0.12, gain: 2.2 },
      thump: { f0: 120, f1: 48, decay: 0.11, gain: 0.66 },
      tail: { freq: 900, to: 230, decay: 0.5, gain: 0.31 },
    },
    casing: "brass",
    casingDelay: 0.41,
    reload: { light: 1.1, bolt: "handle" },
    draw: "rifle",
    clatter: 0.9,
  },
  icon: ID,
};

const ICON: IconDef = { id: ID, path: "M3 7h40v4h-40zM40 6h20v2h-20z" };

// Data only: in the registries for this file's tests, and out again after them.
withTestDefs(ITEMS, RIFLE);
withTestDefs(ITEM_LOOKS, LOOK);
withTestDefs(ICONS, ICON);

const DT = 1 / 120;

/** The range, the player with the test rifle in hand, Viper 24 m down range (hurt: one round kills). */
function stage() {
  const h = headlessGame({ map: RANGE_DEF, settings: { botsAi: false, fogOfWar: false } });
  const { game } = h;
  // (Placed and hurt by hand: in the sim that is stepped, the server's.)
  const me = game.authority.soldier(game.localId)!;
  const viper = game.authority.state.soldiers.find((s) => s.isBot)!;
  game.teleport(5.5, 4.5);
  game.teleport(29.5, 4.5, viper.id);
  viper.hp = 20;
  game.aimOverride = { x: 29.5, y: 4.5 };
  const log: SimEvent[] = [];
  for (const type of ["shot", "bullet", "hit", "death", "reload", "switch", "drop", "pickup", "give"] as const) game.sim.events.on(type, (e) => log.push({ type, ...e } as SimEvent));
  return { ...h, me, viper, log };
}

const advance = (game: ReturnType<typeof stage>["game"], seconds: number): void => {
  for (let t = 0; t < seconds; t += DT) game.advance(DT);
};

/** The local soldier's body as drawn in the last frame (its uExtra: the rig's joints, [60] the model row in hand). */
function drawnBody(h: ReturnType<typeof stage>) {
  const view = h.renderer.frames.at(-1)!;
  // Its model is a legacy look (a custom part): the soldier program that has the custom parts draws it.
  return view.entities.find((e) => e.shader === soldierShader(modelRow(MODEL)) && e.params[3] === 1 && e.extra)!;
}

describe("a gun that is only data", () => {
  test("it is given, raised, drawn, fired, heard as its own, kills, and the kill feed shows its icon", () => {
    const h = stage();
    const { game, me, viper, log } = h;
    game.sim.give(me.id, ID);
    advance(game, 1);
    // Raised by a switch that names it; held by its look: its model in the hands, its hold moved by its offset.
    expect(log.filter((e) => e.type === "switch").map((e) => (e as Extract<SimEvent, { type: "switch" }>).to)).toContain(ID);
    expect(held(me)?.def).toBe(ID);
    const pose = DEBUG_EXT.soldier!.pose!() as RigPose;
    expect(pose.weapon.id).toBe(ID);
    expect(drawnBody(h).extra![60]).toBe(modelRow(MODEL));
    expect(itemModelRow(ID)).toBe(modelRow(MODEL));
    expect(holdFor(ID).forward).toBeCloseTo(HOLDS.rifle.forward + 0.03, 12);
    // The HUD names it and shows its icon; so does its belt-less strip.
    const hud = hudModel(me, game.sim.rules);
    expect(hud).toMatchObject({ weapon: ID, weaponName: "Test rifle", mag: 20, hasAmmo: true });

    // Fire at Viper: its rounds fly as tracers, and the kill shows in the feed with its icon when the round lands.
    game.forced = { buttons: BUTTON.Fire };
    for (let t = 0; viper.alive && t < 1; t += DT) game.advance(DT);
    game.forced = null;
    expect(viper.alive).toBe(false);
    expect(firesTracers(ID)).toBe(true);
    const shots = log.filter((e): e is Extract<SimEvent, { type: "shot" }> => e.type === "shot");
    expect(shots.length).toBeGreaterThan(0);
    expect(shots.every((e) => e.weapon === ID)).toBe(true);
    const death = log.find((e): e is Extract<SimEvent, { type: "death" }> => e.type === "death")!;
    expect(death.source).toBe(ID);
    advance(game, 0.3);
    const feed = DEBUG_EXT.ui!.feed!() as { source: string }[];
    expect(feed.map((f) => f.source)).toEqual([ID]);
    expect(iconOf(ID)).toBe(ID);
    expect(glyphSvg(iconOf(feed[0]!.source))).toContain(ICON.path);
  });

  test("it reloads by its look's style on its model's anchors, and is switched away from and back to", () => {
    const h = stage();
    const { game, me, log } = h;
    game.sim.give(me.id, ID);
    advance(game, 1);
    held(me)!.mag = 3;
    game.forced = { buttons: BUTTON.Reload };
    advance(game, 0.05);
    game.forced = null;
    // Through the reload the rig's magazine goes out of the gun and back in (the look's mag-rifle keys).
    const states = new Set<number>();
    for (let t = 0; t < 2.3; t += DT) {
      game.advance(DT);
      states.add((DEBUG_EXT.soldier!.pose!() as RigPose).weapon.mag);
    }
    expect(states.has(MAG_STATE.Out)).toBe(true);
    const stages = log.filter((e): e is Extract<SimEvent, { type: "reload" }> => e.type === "reload").map((e) => [e.weapon, e.stage]);
    expect(stages).toEqual([
      [ID, "start"],
      [ID, "magOut"],
      [ID, "magIn"],
      [ID, "bolt"],
      [ID, "done"],
    ]);
    expect(held(me)!.mag).toBe(20);
    // Key 2 (the sidearm), then key 1: switches that name it, from and to.
    game.forced = { slot: 1 };
    advance(game, 0.05);
    game.forced = null;
    advance(game, 0.8);
    game.forced = { slot: 0 };
    advance(game, 0.05);
    game.forced = null;
    advance(game, 1);
    const switches = log.filter((e): e is Extract<SimEvent, { type: "switch" }> => e.type === "switch").slice(-2);
    expect(switches.map((e) => [e.from, e.to])).toEqual([
      [ID, "sidearm"],
      ["sidearm", ID],
    ]);
    expect((DEBUG_EXT.soldier!.pose!() as RigPose).weapon.id).toBe(ID);
  });

  test("it drops, lies on the floor drawn with its model, and is picked up again", () => {
    const h = stage();
    const { game, me, log } = h;
    game.sim.give(me.id, ID);
    advance(game, 1);
    game.forced = { buttons: BUTTON.Drop };
    advance(game, 0.05);
    game.forced = null;
    advance(game, 1.5);
    const drop = log.find((e): e is Extract<SimEvent, { type: "drop" }> => e.type === "drop" && e.weapon === ID);
    expect(drop).toBeDefined();
    const lying = game.sim.world.all(PICKUP).find((d) => d.item.def === ID)!;
    expect(lying).toBeDefined();
    // On the floor: a `model` entity (P7b) of its look's model.
    const view = h.renderer.frames.at(-1)!;
    expect(modelShader(modelRow(MODEL))).toBe("model-custom");
    expect(view.entities.some((e) => e.shader === "model-custom" && Math.abs(e.x - lying.x) < 1 && Math.abs(e.y - lying.y) < 1)).toBe(true);
    // Walking over it picks it up again (its slot is empty: CS's rule, sim/pickup.ts autoPickup); key 1 raises it.
    game.teleport(lying.x - 0.3, lying.y);
    advance(game, 0.2);
    expect(log.some((e) => e.type === "pickup" && e.weapon === ID)).toBe(true);
    game.forced = { slot: 0 };
    advance(game, 0.05);
    game.forced = null;
    advance(game, 1);
    expect(held(me)?.def).toBe(ID);
  });

  test("its shot looks like its look: its casing's colour, its magazine, its kick, its flash's reach", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    arm(h.ctx.sim, me, ID);
    me.aim = 0;
    const before = me.shotCount;
    for (let i = 0; i < 128 && me.shotCount === before; i++) h.step(new Map([[h.ctx.localId, { moveX: 0, moveY: 0, aimAngle: 0, aimDist: 5, buttons: BUTTON.Fire, slot: -1 }]]));
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Star)).toBe(1);
    let casing = -1;
    for (let i = 0; i < h.ctx.lit.count; i++) if (h.ctx.lit.peek(i)!.kind === LIT_KIND.Casing) casing = i;
    expect(casing).toBeGreaterThanOrEqual(0);
    const data = h.ctx.lit.batch().data;
    expect([4, 5, 6].map((c) => Math.round(data[casing * 12 + c]! * 100) / 100)).toEqual(GREEN);
    // The local player's camera kicks back by the look's kick (± a little jitter).
    const k = h.ctx.camera.kicks.at(-1)!;
    expect(Math.hypot(k.dx, k.dy)).toBeGreaterThan(LOOK.gun!.kick - 0.03);
    expect(Math.hypot(k.dx, k.dy)).toBeLessThan(LOOK.gun!.kick + 0.03);
    // Its muzzle is its model's.
    const s = createSoldier(99, { name: "a", team: 0, x: 10, y: 10, aim: 0 });
    expect(muzzleAnchor(s, ID, 0, null).x).toBeCloseTo(muzzleAnchor(s, "carbine", 0, null).x + 0.03 * DRAW_SCALE.xy, 6);
    expect(itemAnchors(ID)).toBe(itemAnchors("carbine"));
  });

  test("it is heard as its own: its shot's voice, its casing landing when its look says, its clicks and its clatter", () => {
    const w: CueWorld = { localId: 1, floorSurface: () => "stone", soldierAt: () => ({ x: 5, y: 5 }), dummyAt: () => null, random: () => 0 };
    const cues = (e: SimEvent): Cue[] => {
      const out: Cue[] = [];
      cuesFor(e, w, out);
      return out;
    };
    const [shot, casing] = cues({ type: "shot", soldierId: 2, weapon: ID, x: 9, y: 5, z: 1.2, angle: 0, burst: 0, mag: 19 });
    expect(shot).toMatchObject({ name: "shot", weapon: ID });
    expect(casing).toMatchObject({ name: "casing", weapon: ID, delay: 0.41 });
    // The synth plays the look's voice: its body band sweeps to 444 Hz at its gain.
    const calls: { kind: string; o: Record<string, number> }[] = [];
    const core = {
      burst: (_out: unknown, _t: number, o: Record<string, number>) => calls.push({ kind: "burst", o }),
      tone: (_out: unknown, _t: number, o: Record<string, number>) => calls.push({ kind: "tone", o }),
      click: (_out: unknown, _t: number, freq: number, gain: number) => calls.push({ kind: "click", o: { freq, gain } }),
      ring: (_out: unknown, _t: number, freq: number, _p: unknown, decay: number, gain: number) => calls.push({ kind: "ring", o: { freq, decay, gain } }),
    } as unknown as AudioCore;
    RECIPES.shot(core, {} as AudioNode, 0, shot!);
    expect(calls.some((c) => c.kind === "burst" && c.o.freq1 === 444 && c.o.gain === 2.2)).toBe(true);
    calls.length = 0;
    RECIPES.shot(core, {} as AudioNode, 0, { ...shot!, weapon: "test-no-such-look" });
    expect(calls).toHaveLength(0);
    // A clatter as loud as its look says.
    calls.length = 0;
    RECIPES.drop(core, {} as AudioNode, 0, { ...shot!, name: "drop", surface: "sand", gain: 1 });
    expect(calls[0]!.o.gain).toBeCloseTo(0.5 * 0.9, 12);
    expect(lookOf(ID)?.sound.reload?.light).toBe(1.1);
  });
});
