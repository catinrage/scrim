/**
 * The walls-and-ground buildings on the client, headless (Buildings, batch 3: client/renderers/building.ts — a tile
 * building's dressing —, client/build/draw-gate.ts, draw-pad.ts, climb.ts, client/systems/build/ground-fx.ts): what
 * lies on a line of sandbags and when; what a hurt tile shows; the gate's leaves and lamps; a pad's light by what it
 * does; a ladder climbed as it is seen; and what each shows round it — by what it says of itself, an enemy's unseen
 * showing nothing, a system let go leaving nothing behind.
 */
import { describe, expect, test } from "bun:test";
import { climbOf } from "../src/client/build/climb";
import { gateDrawer, slideEase } from "../src/client/build/draw-gate";
import { padDrawer } from "../src/client/build/draw-pad";
import type { BuildingView, ModelAnim } from "../src/client/build/view";
import { FrameBuilder } from "../src/client/frame-builder";
import { BUILDING_LOOKS } from "../src/client/looks/buildings";
import { modelAt, modelRow } from "../src/client/looks/models";
import { createPost } from "../src/client/post";
import type { ClientContext, FrameInfo } from "../src/client/system";
import { groundFxSystem } from "../src/client/systems/build/ground-fx";
import type { EntityDraw, FrameView } from "../src/render/frame";
import type { BuildingEntity, GateWork, PadWork, PlatformWork } from "../src/sim/build/types";
import type { GateState } from "../src/sim/build/work-gate";
import type { PadState } from "../src/sim/build/work-pad";
import { CLIMB } from "../src/sim/build/work-platform";
import { BUTTON } from "../src/sim/command";
import { BUILDINGS } from "../src/sim/content";
import { PAD_ENTRANCE, SANDBAGS, TEAM_GATE, WATCHTOWER } from "../src/sim/content/buildings/ground";
import { debugAction } from "../src/sim/debug-ops";
import { TICK_DT } from "../src/sim/types";
import { harness, type Harness } from "./effects-fixtures";
import { addAt, cmd } from "./sim-fixtures";

const NIGHT = 0;
const NOON = 12;
const GATE = TEAM_GATE.works.find((w): w is GateWork => w.kind === "gate")!;
const PAD = PAD_ENTRANCE.works.find((w): w is PadWork => w.kind === "pad")!;
const DECK = WATCHTOWER.works.find((w): w is PlatformWork => w.kind === "platform")!;
const TOPS = ["sandbags-top-a", "sandbags-top-b", "sandbags-top-c"] as const;

/** A building of `def` put up by hand, the local player's (or `owner`'s): whole, or `progress` built. */
function put(h: Harness, def: string, x: number, y: number, turn = 0, progress = 1, owner = h.ctx.localId): BuildingEntity {
  const id = h.ctx.sim.dispatch(debugAction("build.place", def, owner, x, y, turn, progress)) as number;
  return h.ctx.sim.world.get(id) as BuildingEntity;
}

/** The model draws of atlas model `model` (uP[1].x: its row). */
const drawsOf = (view: FrameView, model: string): EntityDraw[] => view.entities.filter((e) => e.shader === "model" && Math.round(e.params[4]!) === modelRow(model));
const partsOf = (model: string): number => modelAt(modelRow(model))!.parts.length;
/** What a draw says of itself: where it stands (x, y), how far off the floor it is drawn (z), its floor, how many of its parts show (0: all). */
const placed = (d: EntityDraw) => ({ x: d.params[0]!, y: d.params[1]!, z: d.params[2]!, floor: d.params[14]!, parts: d.extra![6]! });
/** The dressing drawn at tile (x, y), whichever of the three it is. */
const topAt = (view: FrameView, x: number, y: number): { model: string; d: EntityDraw }[] =>
  TOPS.flatMap((model) => drawsOf(view, model).filter((d) => Math.abs(d.params[0]! - x) < 1e-3 && Math.abs(d.params[1]! - y) < 1e-3).map((d) => ({ model, d })));

describe("what lies on a line of sandbags", () => {
  test("each tile is dressed once, in one of the three dressings by where it stands: a line does not repeat", () => {
    const h = harness({ entities: true });
    for (let tx = 20; tx < 28; tx++) put(h, "sandbags", tx + 0.5, 12.5);
    const view = h.build();
    const used = new Set<string>();
    for (let tx = 20; tx < 28; tx++) {
      const tops = topAt(view, tx + 0.5, 12.5);
      expect({ tx, dressed: tops.length }).toEqual({ tx, dressed: 1 });
      used.add(tops[0]!.model);
      // Whole: all of its parts, on the tile's top where it lies.
      expect(placed(tops[0]!.d)).toMatchObject({ z: 0, parts: 0 });
      expect(tops[0]!.d.params[14]).toBeCloseTo(SANDBAGS.geometry.height, 5);
    }
    expect(used.size).toBeGreaterThanOrEqual(2);
    // The same tile, the same dressing: nothing of it is drawn by chance.
    const again = h.build();
    for (let tx = 20; tx < 28; tx++) expect(topAt(again, tx + 0.5, 12.5)[0]!.model).toBe(topAt(view, tx + 0.5, 12.5)[0]!.model);
  });

  test("nothing lies on a tile until the last of the work: then it rises with the tile, as many of its parts as are laid", () => {
    const h = harness({ entities: true });
    const low = put(h, "sandbags", 22.5, 12.5, 0, 0.5);
    const nearly = put(h, "sandbags", 24.5, 12.5, 0, 0.86);
    const staked = put(h, "sandbags", 26.5, 12.5, 0, 0);
    const view = h.build();
    expect(topAt(view, low.x, low.y)).toHaveLength(0);
    expect(topAt(view, staked.x, staked.y)).toHaveLength(0);
    const [top] = topAt(view, nearly.x, nearly.y);
    expect(top).toBeDefined();
    const p = placed(top!.d);
    // Drawn lower by what the tile still has to rise; its floor the tile's top as it is now.
    expect(nearly.raised).toBeGreaterThan(0);
    expect(nearly.raised).toBeLessThan(SANDBAGS.geometry.height);
    expect(p.z).toBeCloseTo(nearly.raised - SANDBAGS.geometry.height, 5);
    expect(p.floor).toBeCloseTo(nearly.raised, 5);
    expect(p.parts).toBe(Math.max(1, Math.ceil(partsOf(top!.model) * ((0.86 - 0.72) / (1 - 0.72)))));
    // A site's stakes stand round each of them: the plan staked out, and the tile going up.
    expect(drawsOf(view, "sandbags-site").length).toBe(3);
  });

  test("a hurt tile shows as much of its damage as it is hurt; a sound one none", () => {
    const h = harness({ entities: true });
    const e = put(h, "sandbags", 24.5, 12.5);
    expect(drawsOf(h.build(), "sandbags-damage")).toHaveLength(0);
    // A blast takes more of sandbags than it carries: how much more, by a first small one that leaves it sound.
    const took = h.ctx.sim.dispatch(debugAction("build.hurt", e.id, 10)) as number;
    const blast = (leave: number): void => void h.ctx.sim.dispatch(debugAction("build.hurt", e.id, ((e.hp - leave) * 10) / took));
    expect(e.hp).toBeGreaterThan(SANDBAGS.hp * SANDBAGS.damaged);
    expect(drawsOf(h.build(), "sandbags-damage")).toHaveLength(0);
    // Below its definition's damaged share.
    blast(SANDBAGS.hp * SANDBAGS.damaged * 0.7);
    expect(e.hp).toBeLessThan(SANDBAGS.hp * SANDBAGS.damaged);
    const some = drawsOf(h.build(), "sandbags-damage");
    expect(some).toHaveLength(1);
    const few = placed(some[0]!).parts;
    expect(few).toBe(Math.ceil(partsOf("sandbags-damage") * 0.3));
    // Nearly gone: nearly all of it.
    blast(4);
    expect(e.hp).toBeGreaterThan(0);
    expect(placed(drawsOf(h.build(), "sandbags-damage")[0]!).parts).toBeGreaterThan(few * 2);
    // It lies on the dressing: drawn over it.
    const view = h.build();
    expect(drawsOf(view, "sandbags-damage")[0]!.order).toBeGreaterThan(topAt(view, e.x, e.y)[0]!.d.order);
  });

  test("a wall going up stands in its shuttering; whole, its capping lies on it and no stakes stand round it", () => {
    const h = harness({ entities: true });
    put(h, "blast-wall", 22.5, 12.5, 0, 0.5);
    put(h, "blast-wall", 24.5, 12.5);
    const view = h.build();
    expect(drawsOf(view, "blast-wall-site")).toHaveLength(1);
    expect(drawsOf(view, "blast-wall-site")[0]!.params[0]).toBeCloseTo(22.5, 5);
    const tops = drawsOf(view, BUILDING_LOOKS.get("blast-wall").model!);
    expect(tops).toHaveLength(1);
    expect(tops[0]!.params[0]).toBeCloseTo(24.5, 5);
  });
});

describe("the gate's frame", () => {
  function gated() {
    const h = harness({ entities: true });
    const e = put(h, "team-gate", 24.5, 12.5);
    const state = (): GateState => e.work[TEAM_GATE.works.indexOf(GATE)] as GateState;
    return { h, e, state };
  }

  test("stands round its tile, turned a quarter to run along the wall; shut, its leaves are together and its lamps burn", () => {
    const { h, e } = gated();
    const [d] = drawsOf(h.build(), "team-gate");
    expect(d).toBeDefined();
    expect(d!.params[3]).toBeCloseTo(e.angle + Math.PI / 2, 5);
    // action (the slide), light (the lamps).
    expect([d!.params[8], d!.params[9]]).toEqual([0, 1]);
    expect(placed(d!)).toMatchObject({ z: 0, parts: 0 });
  });

  test("its leaves slide apart as the sim's gate opens for a friend, quick off the mark; its lamps flash while they move", () => {
    const { h, e, state } = gated();
    addAt(h.ctx.sim, 24.5, 13.6, { team: 0 });
    const seen: number[] = [];
    const lamps = new Set<number>();
    for (let i = 0; i < Math.round(GATE.slide / TICK_DT) + 4; i++) {
      h.step();
      const d = drawsOf(h.build(), "team-gate")[0]!;
      // A frame no time has passed for shows the leaves where the sim has them.
      expect(d.params[8]).toBeCloseTo(slideEase(state().open), 5);
      seen.push(d.params[8]!);
      if (state().open > 0.05 && state().open < 0.95) lamps.add(d.params[9]!);
    }
    expect(state().open).toBe(1);
    expect(seen.at(-1)).toBe(1);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!).toBeGreaterThanOrEqual(seen[i - 1]!);
    // Half way through its time it is more than half open.
    expect(slideEase(0.5)).toBeGreaterThan(0.7);
    expect([slideEase(0), slideEase(1), slideEase(-1), slideEase(2)]).toEqual([0, 1, 0, 1]);
    // While they moved the lamps flashed: full, or all but out (on the frame's clock), nothing between.
    expect(lamps.size).toBeGreaterThanOrEqual(1);
    expect([...lamps].every((l) => l === 1 || Math.abs(l - 0.15) < 1e-6)).toBe(true);
    expect(e.progress).toBe(1);
  });

  test("between ticks the leaves follow the sim at the gate's own pace; a site's stand shut and dark", () => {
    const { h, e, state } = gated();
    const drawer = gateDrawer();
    const anim: ModelAnim = [0, 0, 0, 0];
    const look = BUILDING_LOOKS.get("team-gate");
    const view: BuildingView = { e, def: TEAM_GATE, look, x: e.x, y: e.y, angle: e.angle, whole: true, hurt: 0 };
    const frame = (dt: number): FrameInfo => ({ ...h.frame(dt), dt });
    drawer.pose!(h.ctx as unknown as ClientContext, frame(0), view, GATE, state(), anim);
    expect(anim[0]).toBe(0);
    // The sim's gate jumps open (a tick's worth is never that much: this is the drawer's own pace).
    state().open = 1;
    drawer.pose!(h.ctx as unknown as ClientContext, frame(GATE.slide / 4), view, GATE, state(), anim);
    expect(anim[0]).toBeCloseTo(slideEase(0.25), 5);
    // (A long frame counts for a tenth of a second at most.)
    for (let i = 0; i < 8; i++) drawer.pose!(h.ctx as unknown as ClientContext, frame(GATE.slide / 4), view, GATE, state(), anim);
    expect(anim[0]).toBe(1);
    // Not whole: shut, its lamps dark.
    drawer.pose!(h.ctx as unknown as ClientContext, frame(0), { ...view, whole: false }, GATE, state(), anim);
    expect([anim[0], anim[1]]).toEqual([0, 0]);
    // Forgotten, it starts from where the sim has the gate.
    drawer.forget!(e.id);
    state().open = 0.5;
    drawer.pose!(h.ctx as unknown as ClientContext, frame(TICK_DT), view, GATE, state(), anim);
    expect(anim[0]).toBeCloseTo(slideEase(0.5), 5);
    drawer.reset!();
  });

  test("by night a lamp on each post throws its side's colour on the floor; by day none", () => {
    const { h, e } = gated();
    const near = (view: FrameView) => view.lights.filter((l) => Math.hypot(l.x - e.x, l.y - e.y) < 1 && l.coneOuter <= -1);
    h.ctx.settings.timeOfDay = NOON;
    expect(near(h.build())).toHaveLength(0);
    h.ctx.settings.timeOfDay = NIGHT;
    const lit = near(h.build());
    expect(lit).toHaveLength(2);
    // Either side of the doorway, along the wall (the gate faces along x: its wall runs along y).
    expect(lit.map((l) => +(l.y - e.y).toFixed(2)).sort()).toEqual([-0.52, 0.52]);
    expect(lit.every((l) => Math.abs(l.x - e.x) < 1e-6 && l.color.some((c) => c > 0))).toBe(true);
  });
});

describe("a pad's light", () => {
  function padded(exit: boolean) {
    const h = harness({ entities: true });
    const entrance = put(h, "pad-entrance", 24.5, 12.5);
    const out = exit ? put(h, "pad-exit", 30.5, 12.5) : null;
    const state = (): PadState => entrance.work[PAD_ENTRANCE.works.indexOf(PAD)] as PadState;
    /** How bright each pad's model is lit this frame (its `light`). */
    const lit = (model: string): number => drawsOf(h.build(), model)[0]!.params[9]!;
    return { h, entrance, out, state, lit };
  }

  test("an entrance with no exit to send to is all but dark; with one, it breathes; counting, it burns brighter with the count", () => {
    const lone = padded(false);
    const dead = lone.lit("pad-entrance");
    expect(dead).toBeLessThan(0.1);
    const { h, state, lit } = padded(true);
    const waiting = lit("pad-entrance");
    expect(waiting).toBeGreaterThan(0.4);
    expect(waiting).toBeLessThanOrEqual(0.8);
    // The exit is lit while it stands.
    expect(lit("pad-exit")).toBeGreaterThan(0.4);
    // Someone stands on the entrance: the count runs.
    addAt(h.ctx.sim, 24.5, 12.5, { team: 1 });
    const levels: number[] = [];
    for (let i = 0; i < Math.round(PAD.dwell / TICK_DT) - 4; i++) {
      h.step();
      if (i % 12 === 11) levels.push(Math.max(...[0, 1, 2, 3].map(() => lit("pad-entrance"))));
    }
    expect(state().rider).toBeGreaterThanOrEqual(0);
    expect(levels.length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...levels)).toBeGreaterThan(waiting + 0.4);
    // After the jump it rests: an ember, far under its waiting light.
    for (let i = 0; i < 8; i++) h.step();
    expect(state().rest).toBeGreaterThan(0);
    expect(lit("pad-entrance")).toBeLessThan(0.8);
  });

  test("by night each throws its own colour on the floor — the entrance cold, the exit warm —, never a site's", () => {
    const { h, entrance, out } = padded(true);
    const site = put(h, "pad-exit", 28.5, 16.5, 0, 0.5, h.ctx.sim.state.soldiers.find((s) => s.team === 1)!.id);
    h.ctx.settings.timeOfDay = NIGHT;
    const view = h.build();
    const at = (e: BuildingEntity) => view.lights.filter((l) => Math.hypot(l.x - e.x, l.y - e.y) < 0.01);
    const [cold] = at(entrance);
    const [warm] = at(out!);
    expect(cold!.color[2]).toBeGreaterThan(cold!.color[0] * 2);
    expect(warm!.color[0]).toBeGreaterThan(warm!.color[2] * 2);
    expect(at(site)).toHaveLength(0);
    // Its lamp is forgotten with it: a drawer keeps nothing of a building that has gone.
    const drawer = padDrawer();
    drawer.forget!(entrance.id);
    drawer.reset!();
  });
});

describe("a ladder climbed, as it is seen", () => {
  test("while the hands climb the body is drawn on its way up the ladder; let go, where the sim has it", () => {
    const h = harness({ entities: true });
    const sim = h.ctx.sim;
    const tower = put(h, "watchtower", 24, 12);
    // At the ladder's foot, behind the tower (it faces east: its back is west).
    const s = addAt(sim, 22.5, 12, { team: 0 });
    expect(climbOf(sim, s)).toBeNull();
    const lifts: number[] = [];
    const along: number[] = [];
    for (let i = 0; i < Math.round(DECK.climb / TICK_DT) - 2; i++) {
      sim.step(new Map([[s.id, cmd({ aimAngle: 0, buttons: BUTTON.Use })]]));
      const c = climbOf(sim, s);
      if (!c) continue;
      lifts.push(c.lift);
      along.push(c.dx);
    }
    expect(s.busy?.what).toBe(CLIMB.up);
    expect(lifts.length).toBeGreaterThan(10);
    // Up, and in toward the deck, never back.
    for (let i = 1; i < lifts.length; i++) {
      expect(lifts[i]!).toBeGreaterThanOrEqual(lifts[i - 1]!);
      expect(along[i]!).toBeGreaterThanOrEqual(along[i - 1]!);
    }
    expect(lifts[0]!).toBeLessThan(0.1);
    expect(lifts.at(-1)!).toBeGreaterThan(DECK.z * 0.85);
    expect(lifts.at(-1)!).toBeLessThanOrEqual(DECK.z);
    expect(along.at(-1)!).toBeGreaterThan(0.5);
    // On the deck: the sim has it there, and the drawing has just arrived — no offset more.
    for (let i = 0; i < 6; i++) sim.step(new Map([[s.id, cmd({ aimAngle: 0, buttons: BUTTON.Use })]]));
    expect(s.perch).toBe(tower.id);
    expect(climbOf(sim, s)).toBeNull();
    // Down it: drawn lower than the deck the sim still has it on, out toward the foot.
    sim.step(new Map([[s.id, cmd({ aimAngle: 0 })]]));
    let down = null as ReturnType<typeof climbOf>;
    for (let i = 0; i < Math.round(DECK.down / TICK_DT) - 2; i++) {
      sim.step(new Map([[s.id, cmd({ aimAngle: 0, buttons: BUTTON.Use })]]));
      down = climbOf(sim, s) ? { ...climbOf(sim, s)! } : down;
    }
    expect(s.busy?.what).toBe(CLIMB.down);
    expect(down!.lift).toBeLessThan(-DECK.z * 0.5);
    expect(down!.dx).toBeLessThan(-0.3);
  });
});

describe("what the walls-and-ground buildings show round them", () => {
  function withFx(fog = false) {
    const h = harness({ entities: true, fog });
    const system = groundFxSystem();
    system.attach?.(h.ctx);
    const builder = new FrameBuilder(createPost());
    const tick = (): void => {
      h.step();
      system.update?.(h.ctx, h.frame(TICK_DT));
    };
    const draw = (): FrameView => builder.build(h.ctx, h.frame(0), [system]);
    const said = (e: BuildingEntity, what: string, by = h.ctx.localId): void => h.emit("building", { entityId: e.id, def: e.def, what, by, x: e.x, y: e.y, angle: e.angle, value: e.progress });
    return { h, system, tick, draw, said };
  }

  test("a gate shakes rust off its posts as it starts and strikes sparks as it slams home; wire draws blood and shivers", () => {
    const { h, system, said } = withFx();
    const gate = put(h, "team-gate", 24.5, 12.5);
    const [lit0, glow0] = [h.ctx.lit.count, h.ctx.glow.count];
    said(gate, "open");
    expect(h.ctx.lit.count).toBeGreaterThan(lit0 + 4);
    expect(h.ctx.glow.count).toBe(glow0);
    said(gate, "shut");
    expect(h.ctx.glow.count).toBeGreaterThan(glow0 + 6);
    const wire = put(h, "barbed-wire", 28.5, 12.5);
    const foe = addAt(h.ctx.sim, 28.5, 12.5, { team: 1 });
    const [lit1, glow1] = [h.ctx.lit.count, h.ctx.glow.count];
    said(wire, "snag", foe.id);
    expect(h.ctx.lit.count).toBeGreaterThan(lit1 + 3);
    expect(h.ctx.glow.count).toBeGreaterThan(glow1 + 2);
    // What says nothing it knows shows nothing.
    const [lit2, glow2] = [h.ctx.lit.count, h.ctx.glow.count];
    said(gate, "closing");
    said(gate, "no-such-thing");
    expect([h.ctx.lit.count, h.ctx.glow.count]).toEqual([lit2, glow2]);
    system.dispose?.();
  });

  test("a tile going up shakes dust off each course; whole, or broken, it does not", () => {
    const { h, system } = withFx();
    const site = put(h, "sandbags", 24.5, 12.5, 0, 0.3);
    const before = h.ctx.lit.count;
    // The tile rises a course: the sim says so (`tile`), and it is a site's.
    h.emit("tile", { tx: 24, ty: 12, solid: 1, height: site.raised + 0.1, hp: 60, wall: 2, flags: 0, broke: false });
    expect(h.ctx.lit.count).toBeGreaterThan(before);
    const whole = put(h, "sandbags", 26.5, 12.5);
    const mid = h.ctx.lit.count;
    h.emit("tile", { tx: 26, ty: 12, solid: 1, height: 0.95, hp: 60, wall: 2, flags: 0, broke: false });
    h.emit("tile", { tx: 24, ty: 12, solid: 0, height: 0, hp: 0, wall: 0, flags: 0, broke: true });
    // A tile nobody owns says nothing here either.
    h.emit("tile", { tx: 30, ty: 12, solid: 1, height: 0.95, hp: 60, wall: 2, flags: 0, broke: false });
    expect(h.ctx.lit.count).toBe(mid);
    expect(whole.progress).toBe(1);
    system.dispose?.();
  });

  test("a pad draws motes in while it counts, and flashes at both ends as it sends: light at each, a ring, a rush of sparks", () => {
    const { h, system, tick, draw } = withFx();
    const entrance = put(h, "pad-entrance", 24.5, 12.5);
    const exit = put(h, "pad-exit", 30.5, 12.5);
    addAt(h.ctx.sim, 24.5, 12.5, { team: 0 });
    tick();
    const idle = h.ctx.glow.count;
    for (let i = 0; i < 24; i++) tick();
    // Counting: motes over the entrance, more each frame.
    expect(h.ctx.glow.count).toBeGreaterThan(idle + 4);
    expect(draw().lights).toHaveLength(0);
    for (let i = 0; i < Math.round(PAD.dwell / TICK_DT) - 20; i++) tick();
    // Sent: a light at the entrance and one at the exit, in each one's colour.
    const lights = draw().lights;
    const at = (e: BuildingEntity) => lights.filter((l) => Math.hypot(l.x - e.x, l.y - e.y) < 0.01);
    expect(at(entrance)).toHaveLength(1);
    expect(at(exit)).toHaveLength(1);
    expect(at(entrance)[0]!.color[2]).toBeGreaterThan(at(entrance)[0]!.color[0]);
    expect(at(exit)[0]!.color[0]).toBeGreaterThan(at(exit)[0]!.color[2]);
    // The flashes die away; the entrance rests and draws nothing in.
    for (let i = 0; i < 40; i++) tick();
    expect(draw().lights).toHaveLength(0);
    system.dispose?.();
  });

  test("an enemy's the eye cannot see shows nothing — but a pad's flash is light, and light is never hidden", () => {
    const { h, system, draw, said } = withFx(true);
    const them = h.ctx.sim.state.soldiers.find((s) => s.team === 1)!;
    // Behind the tall block, from the local player's spawn.
    const gate = put(h, "team-gate", 5.5, 4.5, 0, 1, them.id);
    const pad = put(h, "pad-exit", 6.5, 5.5, 0, 1, them.id);
    h.tick();
    const [lit, glow] = [h.ctx.lit.count, h.ctx.glow.count];
    said(gate, "open", them.id);
    said(gate, "shut", them.id);
    said(pad, "received", them.id);
    expect([h.ctx.lit.count, h.ctx.glow.count]).toEqual([lit, glow]);
    expect(draw().lights.filter((l) => Math.hypot(l.x - pad.x, l.y - pad.y) < 0.01)).toHaveLength(1);
    system.dispose?.();
  });

  test("let go, it hears nothing more and leaves nothing behind", () => {
    const { h, system, draw, said } = withFx();
    const gate = put(h, "team-gate", 24.5, 12.5);
    const pad = put(h, "pad-exit", 30.5, 12.5);
    said(pad, "received");
    expect(draw().lights.length).toBeGreaterThan(0);
    system.dispose?.();
    const [lit, glow] = [h.ctx.lit.count, h.ctx.glow.count];
    said(gate, "shut");
    said(pad, "received");
    expect([h.ctx.lit.count, h.ctx.glow.count]).toEqual([lit, glow]);
    expect(draw().lights).toHaveLength(0);
    // Attached again (a new match): it works as it did.
    system.attach?.(h.ctx);
    said(gate, "shut");
    expect(h.ctx.glow.count).toBeGreaterThan(glow);
    system.dispose?.();
  });
});

describe("the plan of a tile building", () => {
  test("every one of the batch has its look, and each look's models are in the atlas", () => {
    for (const id of ["sandbags", "blast-wall", "team-gate", "barbed-wire", "watchtower", "pad-entrance", "pad-exit"]) {
      const look = BUILDING_LOOKS.get(id);
      const def = BUILDINGS.get(id);
      for (const model of [look.model, look.wreck, look.site, look.damage, look.ghost, ...(look.variants ?? [])]) if (model) expect({ id, model, known: modelRow(model) >= 0 }).toEqual({ id, model, known: true });
      // A tile building is drawn only by what its look dresses it in; an object by its own model.
      expect({ id, dressed: def.geometry.kind === "tile" ? look.dress !== undefined : look.model !== undefined }).toEqual({ id, dressed: true });
    }
  });
});
