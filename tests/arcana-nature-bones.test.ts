/**
 * The Bonecaller and its skeleton as seen and heard (client/looks/arcana/nature.ts, client/looks/actor-looks.ts,
 * client/systems/arcana/raise-fx.ts, client/systems/soldiers.ts, audio/synth-raise.ts): the wand's look; the
 * skeleton a look on the soldier's rig — a palette row of its own, bare bones —; the mark on the body its holder
 * means, the call's wisps, the rising (the fall played backwards), the body taken; bone chips for blood, the bones
 * scattered when it falls; each heard; and that no scoreboard, feed or roster takes it for a player.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { ICONS, lookOf, strikeOf } from "../src/client/looks";
import { ACTOR_LOOKS, actorLookOf } from "../src/client/looks/actor-looks";
import { SUITS } from "../src/client/looks/armour/suits";
import { itemModelRow } from "../src/client/looks/model-items";
import { MODELS } from "../src/client/looks/models";
import { actorRow, paletteRow, paletteRows } from "../src/client/looks/team-looks";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { BONE_THIN, HEAD, TORSO } from "../src/client/rig/skins";
import { skinGlsl } from "../src/render/glsl/entity-soldier-skins";
import { BUTTON } from "../src/sim/command";
import { BONECALLER, BONECALLER_RAISES, SKELETON } from "../src/sim/content/arcana/nature";
import { applyDamage } from "../src/sim/damage/damage";
import type { SimEventMap } from "../src/sim/events";
import { raiseOf } from "../src/sim/items/raise";
import { armWith } from "../src/sim/loadout";
import { raise } from "../src/sim/summons/summon";
import { uncalledCalloutOf } from "../src/ui/mode-callout";
import { botCount } from "../src/ui/roster";
import { scoreRows } from "../src/ui/scoreboard";
import { controlList } from "../src/ui/take-control";
import { cues, drawn, near, setup, soundsRight } from "./arcana-nature-fixtures";
import { blow } from "./damage-fixtures";
import { gamesToEnd } from "./game-fixtures";
import { RANGE_DEF } from "./sim-fixtures";

const WAND = BONECALLER.id;
const RAISE = raiseOf(BONECALLER)!;
const L = () => lookOf(WAND)!.nature!.raise!;
const DT = 1 / 60;

const games = gamesToEnd();
afterEach(() => games.end());

/**
 * A game on the range, fog off, bots still: the player at (10.5, 4.5) with the Bonecaller up, aiming at where Viper
 * stood 4 m east of it — fallen eastward to a blow, a second ago.
 */
function scene() {
  const { game, renderer } = games.make({ map: RANGE_DEF, bots: [0, 1], settings: { botsAi: false, fogOfWar: false, timeOfDay: 12 } });
  // (The scene is set by hand: in the sim that is stepped, the server's — `game.sim` is the game's replica of it.)
  const sim = game.authority;
  const [me, viper] = sim.state.soldiers;
  game.teleport(10.5, 4.5);
  game.teleport(14.5, 4.5, viper!.id);
  armWith(sim.state, me!, WAND);
  me!.drawTimer = 0;
  game.aimOverride = { x: 14.5, y: 4.5 };
  for (let i = 0; i < 4; i++) game.advance(DT);
  applyDamage(sim, viper!.id, blow({ damage: 500, source: "carbine", angle: 0, x: 14.5, y: 4.5 }));
  const run = (seconds: number, buttons = 0) => {
    game.forced = { buttons };
    for (let i = 0; i < Math.round(seconds / DT); i++) game.advance(DT);
  };
  run(1);
  const frame = () => renderer.frames.at(-1)!;
  /** The soldier bodies in the last frame: each one's palette row, how far fallen and how solid. */
  const bodies = () => frame().entities.filter((e) => e.shader === "soldier").map((e) => ({ row: e.params[2]!, fallen: e.params[7]!, alpha: e.params[5]!, x: e.params[0]!, y: e.params[1]! }));
  return { game, sim, me: me!, viper: viper!, run, frame, bodies };
}

describe("the Bonecaller's look", () => {
  test("a model for the hand, an icon, a raise's look and sound; its skeleton an actor's look: a palette row of bare bones", () => {
    const look = lookOf(WAND)!;
    expect(look).toMatchObject({ model: "bonecaller", hold: "blade", fire: "raise", icon: "bonecaller", channel: { label: "Calling", hands: "raise" }, nature: { raise: { sound: "bones" } } });
    expect(itemModelRow(WAND)).toBeGreaterThan(0);
    expect(MODELS.get("bonecaller").parts.length).toBeLessThanOrEqual(32);
    expect(ICONS.get("bonecaller").path.length).toBeGreaterThan(40);
    expect(strikeOf(WAND)).toBe("none");
    // Its light is green.
    expect(L().color[1]).toBeGreaterThan(L().color[0] * 3);
    expect(L().color[1]).toBeGreaterThan(L().color[2] * 2);
    // The skeleton: the actor the wand raises has a look, whose row comes after every team's (and before the armours' suits).
    const bones = actorLookOf(SKELETON.id)!;
    expect(BONECALLER_RAISES.actor).toBe(SKELETON.id);
    expect(bones.skin).toMatchObject({ head: HEAD.Skull, torso: TORSO.Ribs, bones: true });
    expect(bones.chips).toBeDefined();
    expect(actorRow(SKELETON.id)).toBe(paletteRows().length - SUITS.all.length - ACTOR_LOOKS.all.length + ACTOR_LOOKS.all.indexOf(bones));
    expect(paletteRows()[actorRow(SKELETON.id)]!.skin).toBe(bones.skin);
    // The shader knows the shapes: a skull, ribs, thin limbs for the rows that are bare bones.
    const skinShader = skinGlsl();
    expect(skinShader).toContain(`#define HEAD_SKULL ${HEAD.Skull}`);
    expect(skinShader).toContain(`#define TORSO_RIBS ${TORSO.Ribs}`);
    expect(skinShader).toContain(String(BONE_THIN));
    expect(actorLookOf("soldier")).toBeUndefined();
  });
});

describe("the raising, through the real game", () => {
  test("in hand, its holder sees the body its aim means: a ring of its light round where it lies — none with the aim elsewhere", () => {
    const s = scene();
    const lit = () => drawn(s.frame().lit, LIT_KIND.Core).filter((p) => p.color[1] > p.color[0] * 3 && p.z < 0.2);
    const points = lit();
    expect(points.length).toBeGreaterThanOrEqual(12);
    // Round where the body lies (it fell eastward: a little east of where it stood), about the look's ring across.
    const cx = points.reduce((a, p) => a + p.x, 0) / points.length;
    const cy = points.reduce((a, p) => a + p.y, 0) / points.length;
    expect(cx).toBeGreaterThan(14.5);
    expect(cx).toBeLessThan(16.6);
    expect(Math.abs(cy - 4.5)).toBeLessThan(0.3);
    for (const p of points) expect(Math.hypot(p.x - cx, p.y - cy)).toBeCloseTo(L().ring / 2, 0);
    expect(drawn(s.frame().glow, GLOW_KIND.Ring).some((p) => near(p, cx, cy, 0.2))).toBe(true);
    // Aimed at bare floor: no mark.
    s.game.aimOverride = { x: 10.5, y: 1.5 };
    s.run(2 * DT);
    expect(lit()).toEqual([]);
  });

  test("the call sends wisps from the hand down to the body; then it stands up: a skeleton in its own row, getting up off the floor", () => {
    const s = scene();
    s.run(RAISE.time - 0.15, BUTTON.Fire);
    // Beads of the light strung between the hand and the body, off the floor.
    const beads = drawn(s.frame().lit, LIT_KIND.Core).filter((p) => p.z > 0.2 && p.x > 10.7 && p.x < 16.5);
    expect(beads.length).toBeGreaterThan(2);
    expect(s.game.sim.state.soldiers).toHaveLength(2);
    // Viper's body lies there still, drawn fallen in its team's row.
    const teamRow = paletteRow(s.game.sim.state, 1, s.viper.skin);
    expect(s.bodies().filter((b) => b.row === teamRow && b.fallen > 0.9)).toHaveLength(1);
    s.run(0.2, BUTTON.Fire);
    const up = s.game.sim.state.soldiers.find((o) => o.summon)!;
    expect(up).toBeDefined();
    // The body is gone; in its place the skeleton, still nearly flat on the floor.
    const row = actorRow(SKELETON.id);
    expect(s.bodies().filter((b) => b.row === teamRow)).toEqual([]);
    const rising = s.bodies().find((b) => b.row === row)!;
    expect(rising.fallen).toBeGreaterThan(0.5);
    // A ring of the light on the ground, its light, motes climbing.
    expect(s.frame().lights.some((l) => l.radius === L().reach && near(l, up.x, up.y, 0.3))).toBe(true);
    s.run(BONECALLER_RAISES.rise / 2);
    const half = s.bodies().find((b) => b.row === row)!;
    expect(half.fallen).toBeLessThan(rising.fallen);
    expect(half.fallen).toBeGreaterThan(0);
    expect(drawn(s.frame().glow, GLOW_KIND.Spark).filter((p) => near(p, up.x, up.y, 0.8)).length).toBeGreaterThan(4);
    s.run(BONECALLER_RAISES.rise / 2 + 0.1);
    expect(s.bodies().find((b) => b.row === row)!.fallen).toBe(0);
    // Viper comes back at its spawn: it leaves no corpse where the skeleton rose.
    s.run(4);
    expect(s.viper.alive).toBe(true);
    expect((DEBUG_EXT.soldier!.corpses as () => number)()).toBe(0);
    expect(s.bodies().filter((b) => b.row === teamRow)).toHaveLength(1);
  });

  test("a blow knocks chips of bone off it, not blood; fallen, its bones scatter, no blood pools, and what it leaves fades as it goes", () => {
    const s = scene();
    const up = raise(s.sim, s.me, WAND, BONECALLER_RAISES, 12.5, 6.5, 0)!;
    s.run(BONECALLER_RAISES.rise + 0.2);
    applyDamage(s.sim, up.id, blow({ damage: 20, source: "carbine", angle: 0, x: up.x, y: up.y, z: 1.2 }));
    s.run(3 * DT);
    const lit = s.frame().lit;
    expect(drawn(lit, LIT_KIND.Droplet)).toEqual([]);
    const chips = drawn(lit, LIT_KIND.Slab);
    expect(chips.length).toBeGreaterThan(2);
    const bone = actorLookOf(SKELETON.id)!.chips!;
    for (const c of chips) expect(c.color[1] / c.color[0]).toBeCloseTo(bone[1] / bone[0], 2);
    // Struck down: its pieces fly (more than a blow's chips), and no pool gathers under it.
    applyDamage(s.sim, up.id, blow({ damage: 500, source: "carbine", angle: 0, x: up.x, y: up.y, z: 1.2 }));
    s.run(3 * DT);
    expect(drawn(s.frame().lit, LIT_KIND.Slab).length).toBeGreaterThanOrEqual(L().pieces);
    s.run(2);
    expect(s.frame().decals).toEqual([]);
    // Its bones lie in its own row, then fade over their last moments, then are gone with it.
    const row = actorRow(SKELETON.id);
    expect(s.bodies().find((b) => b.row === row)).toMatchObject({ fallen: 1, alpha: 1 });
    s.run(BONECALLER_RAISES.bones - 2.6);
    const fading = s.bodies().find((b) => b.row === row)!;
    expect(fading.alpha).toBeLessThan(1);
    expect(fading.alpha).toBeGreaterThan(0);
    s.run(1);
    expect(s.game.sim.soldier(up.id)).toBeUndefined();
    expect(s.bodies().find((b) => b.row === row)).toBeUndefined();
  });

  test("no player: no row on the scoreboard, no bot in the roster's count, nobody's to take control of", () => {
    const s = scene();
    const up = raise(s.sim, s.me, WAND, BONECALLER_RAISES, 12.5, 6.5, 0)!;
    const st = s.sim.state;
    expect(up.isBot && up.team === s.me.team).toBe(true);
    expect(scoreRows(st, s.me.id).flatMap((t) => t.rows.map((r) => r.id))).toEqual([s.me.id, s.viper.id]);
    expect(botCount(s.sim, s.me.team, s.me.id)).toBe(0);
    expect(controlList(st, s.me.id, s.me.id).flatMap((t) => t.soldiers.map((o) => o.id))).toEqual([s.me.id, s.viper.id]);
  });
});

describe("an enemy's raising out of sight", () => {
  test("nothing of it is drawn but its light", () => {
    const s = setup(true);
    // Behind the wall (x 20), east of it; the local player close by on its own side.
    s.me.x = 17.5;
    s.me.y = 4.5;
    s.h.ctx.camera.snap(17.5, 4.5);
    s.them.x = 24.5;
    s.them.y = 4.5;
    s.run(0.1);
    const e: SimEventMap["raise"] = { soldierId: s.them.id, item: WAND, summonId: 77, bodyId: s.me.id, life: 1, x: 22.5, y: 4.5, angle: 0, rise: 0.9 };
    s.h.emit("raise", e);
    s.run(0.3);
    const view = s.build();
    expect(view.glow.count).toBe(0);
    expect(view.lit.count).toBe(0);
    expect(view.lights.some((l) => l.radius === L().reach)).toBe(true);
    // An item without the look raises unseen.
    const plain = setup();
    plain.h.emit("raise", { ...e, item: "knife", x: 6.5 });
    plain.run(0.2);
    expect(plain.build().lights).toEqual([]);
  });
});

describe("the Bonecaller's sounds", () => {
  test("the call and the cast at the caller, the rising where the body lay, the bones where it falls; a refusal in the caller's ears alone", () => {
    const call = cues({ type: "busy", soldierId: 2, what: "raise", item: WAND, state: "start", time: 0.7 });
    expect(call.map((c) => [c.name, c.variant])).toEqual([["raise", "bones-call"]]);
    expect(call[0]).toMatchObject({ amount: 0.7, x: 5, y: 5, local: false });
    expect(cues({ type: "busy", soldierId: 2, what: "raise", item: WAND, state: "cancel", time: 0.7 })).toEqual([]);
    expect(cues({ type: "use", soldierId: 1, item: WAND })[0]).toMatchObject({ name: "raise", variant: "bones-cast", local: true });
    const rise = cues({ type: "raise", soldierId: 2, item: WAND, summonId: 9, bodyId: 3, life: 1, x: 14, y: 6, angle: 0, rise: 0.9 });
    expect(rise).toEqual([expect.objectContaining({ name: "raise", variant: "bones-rise", x: 14, y: 6, amount: 0.9 })]);
    // What it raised falls: its bones, not a body's thud.
    const death = { type: "death", victimId: 9, victimKind: "soldier", killerId: -1, source: "world", x: 14, y: 6, angle: 0, headshot: false } as const;
    expect(cues({ ...death, summon: WAND }).map((c) => [c.name, c.variant])).toEqual([["raise", "bones-fall"]]);
    expect(cues(death).map((c) => c.name)).toEqual(["death"]);
    // No body there: the caller's own to hear, and to read.
    const refusal = { type: "callRefused", soldierId: 1, item: WAND, reason: "body", x: 9, y: 5 } as const;
    expect(cues(refusal)[0]).toMatchObject({ name: "raise", variant: "bones-deny", local: true });
    expect(cues({ ...refusal, soldierId: 2 })).toEqual([]);
    expect(uncalledCalloutOf(refusal, 1)).toEqual({ label: "No body there", icon: "bonecaller" });
    expect(uncalledCalloutOf({ ...refusal, reason: "blocked" }, 1)?.label).toBe("Something stands on it");
  });

  test("each is synthesized: finite, audible, over within its cue's time", () => {
    soundsRight("raise", ["bones-call"], RAISE.time);
    soundsRight("raise", ["bones-rise"], BONECALLER_RAISES.rise);
    soundsRight("raise", ["bones-cast", "bones-deny", "bones-fall"]);
    soundsRight("raise", ["bones-call", "bones-rise"], 5);
  });
});
