/**
 * Buildings on the client, headless (client/renderers/building.ts, ruin.ts; client/build/; ui/build-*): what the
 * renderers draw of a site, a whole building, a hurt one and a ruin; the lamp's cone as the dark rule reads it; the
 * canvas over the tent and when it is seen through; the fog of war on an enemy's; the plan's control, its command,
 * its ghost; the menu's rows and the hint line's words.
 */
import { describe, expect, test } from "bun:test";
import { aimAtBuilding } from "../src/client/build/aim";
import { PlanControl, type PlanFrame, type PlanInput } from "../src/client/build/plan";
import { CommandSampler } from "../src/client/controls";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { FrameBuilder } from "../src/client/frame-builder";
import { BUILDING_LOOKS } from "../src/client/looks/buildings";
import { modelAt, modelRow } from "../src/client/looks/models";
import { OVERHEAD_ORDER } from "../src/client/overhead";
import { createPost } from "../src/client/post";
import { hurtOf } from "../src/client/renderers/building";
import { WORK_BLOW } from "../src/client/rig/kit-hands";
import { buildFxSystem } from "../src/client/systems/build/fx";
import { buildPlanSystem } from "../src/client/systems/build/plan-system";
import type { Action } from "../src/core/input";
import type { EntityDraw, FrameView } from "../src/render/frame";
import { planSpot } from "../src/sim/build/place";
import { RUIN } from "../src/sim/build/ruin";
import type { BuildingEntity } from "../src/sim/build/types";
import { LIT } from "../src/sim/build/work-light";
import { BUTTON, type BuildOrder } from "../src/sim/command";
import { BUILDINGS } from "../src/sim/content";
import { debugAction } from "../src/sim/debug-ops";
import { TICK_DT } from "../src/sim/types";
import { buildingHint, kitHint, planHint } from "../src/ui/build-hints";
import { atCap, buildRows, countText } from "../src/ui/build-menu-model";
import { harness, type Harness } from "./effects-fixtures";
import { arm, cmd, setRules } from "./sim-fixtures";

const NIGHT = 0;

/** A building of `def` put up by hand, the local player's (or `owner`'s): whole, or `progress` built. */
function put(h: Harness, def: string, x: number, y: number, turn = 0, progress = 1, owner = h.ctx.localId): BuildingEntity {
  const id = h.ctx.sim.dispatch(debugAction("build.place", def, owner, x, y, turn, progress)) as number;
  return h.ctx.sim.world.get(id) as BuildingEntity;
}

const steps = (h: Harness, seconds: number): void => {
  for (let t = 0; t < seconds; t += TICK_DT) h.step();
};
/** The model draws of atlas row `row` (uP[1].x). */
const drawsOf = (view: FrameView, model: string): EntityDraw[] => view.entities.filter((e) => e.shader === "model" && Math.round(e.params[4]!) === modelRow(model));
const partsOf = (model: string): number => modelAt(modelRow(model))!.parts.length;
/** The frame's cone lights (an omni light's outer cosine is -1 or less). */
const cones = (view: FrameView) => view.lights.filter((l) => l.coneOuter > -1);

describe("the building renderer", () => {
  test("a whole building is drawn with all its parts, in its side's colour; no site round it", () => {
    const h = harness({ entities: true });
    put(h, "supply-depot", 24.5, 12.5);
    const view = h.build();
    const [d] = drawsOf(view, "supply-depot");
    expect(d).toBeDefined();
    // parts: all (0); no plan's ghost; not charred.
    expect([d!.extra![6], d!.extra![7], d!.extra![11]]).toEqual([0, 0, 0]);
    expect(d!.depth).toBe(true);
    expect([...d!.extra!.subarray(8, 11)].some((c) => c > 0)).toBe(true);
    expect(drawsOf(view, "supply-depot-site")).toHaveLength(0);
  });

  test("a site shows the first of its parts, as many as are built, with its stakes round it", () => {
    const h = harness({ entities: true });
    put(h, "floodlight", 24.5, 12.5, 0, 0.5);
    const view = h.build();
    const [d] = drawsOf(view, "floodlight");
    expect(d!.extra![6]).toBe(Math.ceil(partsOf("floodlight") * 0.5));
    expect(drawsOf(view, "floodlight-site")).toHaveLength(1);
    // Half built, its lamp gives no light.
    expect(cones(view)).toHaveLength(0);
  });

  test("a hurt building chars, from its definition's share of its hit points down", () => {
    const def = BUILDINGS.get("supply-depot");
    const whole = { hp: def.hp, progress: 1 } as BuildingEntity;
    expect(hurtOf(whole, def.damaged, def.hp)).toBe(0);
    expect(hurtOf({ ...whole, hp: def.hp * def.damaged }, def.damaged, def.hp)).toBe(0);
    expect(hurtOf({ ...whole, hp: (def.hp * def.damaged) / 2 }, def.damaged, def.hp)).toBeCloseTo(0.5, 6);
    // A site is as sound as what is built of it.
    expect(hurtOf({ hp: def.hp * 0.3, progress: 0.3 } as BuildingEntity, def.damaged, def.hp)).toBe(0);
    const h = harness({ entities: true });
    const e = put(h, "supply-depot", 24.5, 12.5);
    h.ctx.sim.dispatch(debugAction("build.hurt", e.id, 150, 0.5));
    expect(e.hp).toBeLessThan(def.hp * def.damaged);
    expect(drawsOf(h.build(), "supply-depot")[0]!.extra![11]).toBeGreaterThan(0.1);
  });

  test("an enemy's building the eye cannot see is not drawn; its own side's always is", () => {
    const h = harness({ entities: true, fog: true });
    const them = h.ctx.sim.state.soldiers.find((s) => s.team === 1)!;
    // Behind the tall block, from the local player's spawn.
    put(h, "floodlight", 5.5, 4.5, 0, 1, them.id);
    h.tick();
    expect(drawsOf(h.build(), "floodlight")).toHaveLength(0);
    put(h, "floodlight", 5.5, 2.5);
    h.tick();
    expect(drawsOf(h.build(), "floodlight")).toHaveLength(1);
  });

  test("a ruin is its wreck's model, charred, embers in it while it smoulders; a site's is a smaller heap", () => {
    const h = harness({ entities: true });
    const e = put(h, "supply-depot", 24.5, 12.5);
    h.ctx.sim.dispatch(debugAction("build.hurt", e.id, 100000, 0.5));
    h.step();
    expect(h.ctx.sim.world.all(RUIN)).toHaveLength(1);
    const view = h.build();
    expect(drawsOf(view, "supply-depot")).toHaveLength(0);
    const [d] = drawsOf(view, "supply-depot-wreck");
    expect(d!.extra![11]).toBeCloseTo(BUILDING_LOOKS.get("supply-depot").char, 5);
    expect(d!.extra![5]).toBeGreaterThan(0.3);
    expect(d!.extra![6]).toBe(0);
    const site = put(h, "floodlight", 28.5, 12.5, 0, 0.4);
    h.ctx.sim.dispatch(debugAction("build.hurt", site.id, 100000, 0.2));
    h.step();
    const heap = drawsOf(h.build(), "floodlight-wreck")[0]!;
    expect(heap.extra![6]).toBe(Math.max(2, Math.ceil(partsOf("floodlight-wreck") * 0.4)));
  });
});

describe("the lamp's light", () => {
  test("warmed up by night: a shadowed cone from where the sim's lamp hangs, along its facing, as wide as the dark rule's", () => {
    const h = harness({ entities: true });
    h.ctx.settings.timeOfDay = NIGHT;
    const e = put(h, "floodlight", 24.5, 12.5, 4);
    const work = BUILDINGS.get("floodlight").works[0]!;
    if (work.kind !== "light") throw new Error("the floodlight's first work is its lamp");
    // Just switched on: cold, no light yet.
    expect(cones(h.build())).toHaveLength(0);
    steps(h, work.warm + 0.2);
    const lit = cones(h.build());
    expect(lit).toHaveLength(1);
    const l = lit[0]!;
    expect(e.angle).toBeCloseTo(Math.PI / 2, 6);
    expect(l.x).toBeCloseTo(e.x + Math.cos(e.angle) * LIT.out, 5);
    expect(l.y).toBeCloseTo(e.y + Math.sin(e.angle) * LIT.out, 5);
    expect(l.z).toBe(work.z);
    // Along its facing, pitched down as the sim's lamp is (its axis across the floor: the cosine of that pitch).
    const level = Math.cos(work.pitch ?? 0);
    expect(l.coneX).toBeCloseTo(Math.cos(e.angle) * level, 5);
    expect(l.coneY).toBeCloseTo(Math.sin(e.angle) * level, 5);
    expect(l.coneOuter).toBeCloseTo(Math.cos(work.outer), 5);
    expect(l.radius).toBe(work.radius);
    // It throws shadows.
    expect(l.shadowRow).toBeGreaterThanOrEqual(0);
    // Its lenses burn (the model's light).
    expect(drawsOf(h.build(), "floodlight")[0]!.params[9]).toBe(1);
  });

  test("shot out, the mast stands dark: no cone, no lit lens", () => {
    const h = harness({ entities: true });
    h.ctx.settings.timeOfDay = NIGHT;
    const e = put(h, "floodlight", 24.5, 12.5);
    steps(h, 3);
    expect(cones(h.build())).toHaveLength(1);
    // A blow at the head's height.
    h.ctx.sim.dispatch(debugAction("build.hurt", e.id, 60, 3.3));
    steps(h, 1);
    const view = h.build();
    expect(cones(view)).toHaveLength(0);
    expect(drawsOf(view, "floodlight")).toHaveLength(1);
    expect(drawsOf(view, "floodlight")[0]!.params[9]).toBe(0);
  });
});

describe("the tent's canvas", () => {
  const canvas = (view: FrameView): EntityDraw[] => view.entities.filter((e) => e.shader === "tent");

  test("over the frame once it stands, in the overhead layer; unrolling while it goes up", () => {
    const h = harness({ entities: true });
    put(h, "med-tent", 26, 12.5);
    const view = h.build();
    const [c] = canvas(view);
    expect(c).toBeDefined();
    expect(c!.overhead).toBe(true);
    expect(c!.order).toBe(OVERHEAD_ORDER.awning);
    // there: whole; unrolled: all the way; torn: no; a plan: no.
    expect([c!.params[3], c!.params[9], c!.params[10], c!.params[11]]).toEqual([1, 1, 0, 0]);
    expect(drawsOf(view, "med-tent")).toHaveLength(1);
    const look = BUILDING_LOOKS.get("med-tent").canvas!;
    const g = harness({ entities: true });
    put(g, "med-tent", 26, 12.5, 0, look.from - 0.1);
    expect(canvas(g.build())).toHaveLength(0);
    const k = harness({ entities: true });
    put(k, "med-tent", 26, 12.5, 0, (1 + look.from) / 2);
    expect(canvas(k.build())[0]!.params[9]).toBeCloseTo(0.5, 5);
  });

  test("seen through while the player stands under it, whole again when it has left", () => {
    const h = harness({ entities: true });
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    put(h, "med-tent", me.x, me.y);
    h.build();
    for (let i = 0; i < 60; i++) h.tick();
    expect(canvas(h.build())[0]!.params[3]).toBeLessThan(0.3);
    me.x += 8;
    for (let i = 0; i < 90; i++) h.tick();
    expect(canvas(h.build())[0]!.params[3]).toBeGreaterThan(0.95);
  });
});

describe("the plan's control", () => {
  const pressing = (...actions: Action[]): PlanInput => ({ pressed: (a) => actions.includes(a) });
  const rows = [
    { def: 0, turns: 16 },
    { def: 1, turns: 4 },
    { def: 2, turns: 4 },
  ];
  const frame = (o: Partial<PlanFrame> = {}): PlanFrame => ({ kit: true, live: true, taken: false, nav: [], pick: -1, work: false, rows, ...o });

  test("alt opens the menu and shuts it; down and accept pick a plan", () => {
    const c = new PlanControl();
    expect(c.order()).toBeNull();
    expect(c.update(pressing("alt"), frame())).toBe("open");
    expect(c.update(pressing(), frame({ nav: ["down"] }))).toBe("move");
    expect(c.focus).toBe(1);
    expect(c.update(pressing(), frame({ nav: ["accept"] }))).toBe("pick");
    expect([c.open, c.order()]).toEqual([false, { def: 1, turn: 0 }]);
    expect(c.update(pressing("alt"), frame())).toBe("open");
    // It opens on the plan held up.
    expect(c.focus).toBe(1);
    expect(c.update(pressing("alt"), frame())).toBe("close");
    expect(c.order()).toEqual({ def: 1, turn: 0 });
  });

  test("the focus wraps; back shuts it; a row picked outright is the plan; the pointer moves the focus", () => {
    const c = new PlanControl();
    c.update(pressing("alt"), frame());
    c.update(pressing(), frame({ nav: ["up"] }));
    expect(c.focus).toBe(2);
    expect(c.point(0, rows.length)).toBe(true);
    expect(c.point(0, rows.length)).toBe(false);
    expect(c.focus).toBe(0);
    // The wheel walks the list.
    expect(c.update(pressing("next"), frame())).toBe("move");
    expect(c.update(pressing("prev"), frame())).toBe("move");
    expect(c.focus).toBe(0);
    expect(c.update(pressing(), frame({ nav: ["back"] }))).toBe("close");
    expect(c.order()).toBeNull();
    c.update(pressing("alt"), frame());
    expect(c.update(pressing(), frame({ pick: 2 }))).toBe("pick");
    expect(c.order()).toEqual({ def: 2, turn: 0 });
  });

  test("fire opens it only with no plan held up and nothing under the aim to work on", () => {
    const c = new PlanControl();
    expect(c.update(pressing("fire"), frame({ work: true }))).toBeNull();
    expect(c.update(pressing("fire"), frame())).toBe("open");
    c.update(pressing(), frame({ pick: 0 }));
    expect(c.update(pressing("fire"), frame())).toBeNull();
    expect(c.open).toBe(false);
  });

  test("the wheel turns the plan a step each way, round its definition's turns", () => {
    const c = new PlanControl();
    c.update(pressing("alt"), frame());
    c.update(pressing(), frame({ pick: 1 }));
    expect(c.update(pressing("next"), frame())).toBe("turn");
    expect(c.turn).toBe(1);
    c.update(pressing("prev"), frame());
    c.update(pressing("prev"), frame());
    expect(c.turn).toBe(3);
    // Another building: its plan starts unturned.
    c.update(pressing("alt"), frame());
    c.update(pressing(), frame({ pick: 0 }));
    expect(c.order()).toEqual({ def: 0, turn: 0 });
    c.update(pressing("prev"), frame());
    expect(c.turn).toBe(15);
  });

  test("it does not open without the kit or the controls; another menu shuts it and keeps the controls", () => {
    const c = new PlanControl();
    expect(c.update(pressing("alt"), frame({ kit: false }))).toBeNull();
    expect(c.update(pressing("alt"), frame({ live: false }))).toBeNull();
    expect(c.update(pressing("alt"), frame({ taken: true }))).toBeNull();
    c.update(pressing("alt"), frame());
    expect(c.update(pressing("pause"), frame())).toBe("yield");
    c.update(pressing("alt"), frame());
    expect(c.update(pressing(), frame({ taken: true }))).toBe("yield");
    // The kit gone (the soldier fell): shut, and the controls are the player's.
    c.update(pressing("alt"), frame());
    expect(c.update(pressing(), frame({ kit: false }))).toBe("close");
  });
});

describe("the plan in the commands", () => {
  const input = (pressed: Action[] = [], down: Action[] = []) => ({
    isDown: (a: Action) => down.includes(a),
    pressed: (a: Action) => pressed.includes(a),
    released: () => false,
    moveVector: () => ({ x: 0, y: 0 }),
    aimStick: () => null,
    mouseX: 0,
    mouseY: 0,
    mouseInside: false,
    viewWidth: 1280,
    viewHeight: 720,
  });
  const aim = { angle: 0, dist: 3 };

  test("every command carries the plan while one is held up", () => {
    const s = new CommandSampler();
    expect(s.next(input(), aim).build).toBeUndefined();
    const plan: BuildOrder = { def: 1, turn: 2 };
    s.plan = plan;
    expect(s.next(input(), aim).build).toEqual(plan);
    expect(s.next(input(), aim).build).toEqual(plan);
    s.plan = null;
    expect(s.next(input(), aim).build).toBeUndefined();
  });

  test("while the plan turns, the wheel does not change the weapon in hand", () => {
    const s = new CommandSampler();
    s.planTurns = true;
    s.latch(input(["next", "prev", "fire"]));
    const c = s.next(input(), aim);
    expect(c.buttons & (BUTTON.Next | BUTTON.Prev)).toBe(0);
    expect(c.buttons & BUTTON.Fire).toBe(BUTTON.Fire);
    s.planTurns = false;
    s.latch(input(["next"]));
    expect(s.next(input(), aim).buttons & BUTTON.Next).toBe(BUTTON.Next);
  });
});

describe("the plan system: the kit's plan and its ghost", () => {
  function withPlan(def: string | null, turn = 0) {
    const h = harness({ entities: true });
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    arm(h.ctx.sim, me, "builder-kit");
    const held: (BuildOrder | null)[] = [];
    const turning: boolean[] = [];
    const ctx = { ...h.ctx, holdPlan: (p: BuildOrder | null, t: boolean) => void (held.push(p), turning.push(t)) };
    const system = buildPlanSystem();
    system.attach?.(ctx);
    (DEBUG_EXT.build!.plan as (def: string | null, turn?: number) => void)(def, turn);
    // A frame of the plan system's own draws.
    const builder = new FrameBuilder(createPost());
    const draw = (): FrameView => builder.build(ctx, h.frame(0), [system]);
    return { h, me, ctx, system, held, turning, draw };
  }
  /** The plan's ghost among the model draws: uExtra[1].w says so (1.x: it may stand, 2.x: it may not). */
  const ghosts = (view: FrameView, model: string): EntityDraw[] => drawsOf(view, model).filter((d) => d.extra![7]! > 0);

  test("the kit up with a plan: the commands carry it, the wheel turns it", () => {
    const { h, me, ctx, system, held, turning } = withPlan("floodlight", 3);
    system.update?.(ctx, h.frame());
    expect(held.at(-1)).toEqual({ def: BUILDINGS.index("floodlight"), turn: 3 });
    expect(turning.at(-1)).toBe(true);
    // Another weapon in hand: no plan goes out, and the wheel is the weapons' again.
    arm(h.ctx.sim, me, "ak47");
    system.update?.(ctx, h.frame());
    expect([held.at(-1), turning.at(-1)]).toEqual([null, false]);
    system.dispose?.();
  });

  test("the ghost stands where the sim would put the site: green where it may, red where it may not", () => {
    const { h, me, system, draw } = withPlan("supply-depot");
    // Aimed into the open east of the spawn.
    h.step(new Map([[me.id, cmd({ aimAngle: 0, aimDist: 3 })]]));
    const spot = planSpot(me, BUILDINGS.get("supply-depot"), 0, 1);
    const open = draw();
    const [g] = ghosts(open, "supply-depot");
    expect(g).toBeDefined();
    expect(Math.floor(g!.extra![7]!)).toBe(1);
    expect([g!.params[0], g!.params[1]]).toEqual([Math.fround(spot.x), Math.fround(spot.y)]);
    // It is light: no depth of its own, and its footprint's lines are drawn with it.
    expect(g!.depth).toBe(false);
    expect(open.glow.count).toBeGreaterThanOrEqual(5);
    // Its cap reached (a depot of its own stands already): red.
    put(h, "supply-depot", me.x, me.y + 6);
    expect(Math.floor(ghosts(draw(), "supply-depot")[0]!.extra![7]!)).toBe(2);
    // Another weapon in hand: no ghost.
    arm(h.ctx.sim, me, "ak47");
    expect(ghosts(draw(), "supply-depot")).toHaveLength(0);
    system.dispose?.();
  });

  test("a tent's plan shows its canvas too, in the plan's colour", () => {
    const { h, me, system, draw } = withPlan("med-tent");
    h.step(new Map([[me.id, cmd({ aimAngle: 0, aimDist: 4 })]]));
    const view = draw();
    expect(ghosts(view, "med-tent")).toHaveLength(1);
    const cloth = view.entities.filter((e) => e.shader === "tent");
    expect(cloth).toHaveLength(1);
    expect(cloth[0]!.params[11]).toBeGreaterThan(0);
    system.dispose?.();
  });
});

describe("the aim at a building", () => {
  /** The screen point (u, v) of a world point at height z, as the harness's camera shows it. */
  const onScreen = (h: Harness, x: number, y: number, z: number): [number, number] => {
    const p = h.ctx.camera.worldToScreen(x, y, h.ctx.aspect(), z);
    return [p.x, p.y];
  };

  test("the cursor on an enemy lamp's head raises the aim to it; on its foot, or on a friend's, the aim is level", () => {
    const h = harness({ entities: true });
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    const them = sim.state.soldiers.find((s) => s.team === 1)!;
    const e = put(h, "floodlight", me.x + 5, me.y, 0, 1, them.id);
    const def = BUILDINGS.get("floodlight");
    const look = BUILDING_LOOKS.get("floodlight").lamp!;
    const head = onScreen(h, e.x + look.at.x, e.y + look.at.y, look.at.z);
    const aim = aimAtBuilding(h.ctx, h.ctx.camera, me, head[0], head[1], h.ctx.aspect());
    expect(aim).not.toBeNull();
    expect(aim!.angle).toBeCloseTo(0, 6);
    expect(aim!.dist).toBeCloseTo(5, 6);
    // Just under its top: the round enters its box over the head's lower edge.
    const top = def.geometry.kind === "object" ? def.geometry.height : 0;
    expect(aim!.z).toBeGreaterThan(top - 0.3);
    const work = def.works[0]!;
    if (work.kind !== "light") throw new Error("the floodlight's first work is its lamp");
    const reach = aim!.dist - (def.geometry.length / 2 + 0.01);
    expect(1.2 + ((aim!.z - 1.2) * reach) / aim!.dist).toBeGreaterThan(work.head.z0);
    // The cursor at its foot: nothing to raise the aim to.
    const foot = onScreen(h, e.x, e.y, 0);
    expect(aimAtBuilding(h.ctx, h.ctx.camera, me, foot[0], foot[1], h.ctx.aspect())).toBeNull();
    // A friend's lamp is left alone — unless friends can hurt each other.
    const mine = put(h, "floodlight", me.x, me.y + 5);
    const own = onScreen(h, mine.x + look.at.x, mine.y + look.at.y, look.at.z);
    expect(aimAtBuilding(h.ctx, h.ctx.camera, me, own[0], own[1], h.ctx.aspect())).toBeNull();
    setRules(sim, { friendlyFire: true });
    expect(aimAtBuilding(h.ctx, h.ctx.camera, me, own[0], own[1], h.ctx.aspect())).not.toBeNull();
  });

  test("fired along that aim, a round strikes the lamp's head — and level, only the mast", () => {
    const h = harness({ entities: true });
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    const them = sim.state.soldiers.find((s) => s.team === 1)!;
    const e = put(h, "floodlight", me.x + 6, me.y, 0, 1, them.id);
    const look = BUILDING_LOOKS.get("floodlight").lamp!;
    const heads: boolean[] = [];
    sim.events.on("buildingHit", (ev) => void heads.push(ev.head));
    const fire = (aimZ?: number): void => {
      h.step(new Map([[me.id, cmd({ aimAngle: 0, aimDist: 6, buttons: BUTTON.Fire, ...(aimZ !== undefined ? { aimZ } : {}) })]]));
      for (let i = 0; i < 12; i++) h.step(new Map([[me.id, cmd({ aimAngle: 0, aimDist: 6 })]]));
    };
    fire();
    expect(heads).toEqual([false]);
    const p = h.ctx.camera.worldToScreen(e.x + look.at.x, e.y + look.at.y, h.ctx.aspect(), look.at.z);
    const aim = aimAtBuilding(h.ctx, h.ctx.camera, me, p.x, p.y, h.ctx.aspect())!;
    fire(aim.z);
    expect(heads).toEqual([false, true]);
  });

  test("a site lower than a chest brings the aim down onto it; a lamp already shot out has no head to aim at; no gun, no aim", () => {
    const h = harness({ entities: true });
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    const them = sim.state.soldiers.find((s) => s.team === 1)!;
    const site = put(h, "supply-depot", me.x + 4, me.y, 0, 0.3, them.id);
    const at = onScreen(h, site.x, site.y, 0.2);
    const aim = aimAtBuilding(h.ctx, h.ctx.camera, me, at[0], at[1], h.ctx.aspect());
    expect(aim).not.toBeNull();
    expect(aim!.z).toBeGreaterThan(0);
    expect(aim!.z).toBeLessThan(0.6);
    const lamp = put(h, "floodlight", me.x, me.y - 5, 0, 1, them.id);
    const look = BUILDING_LOOKS.get("floodlight").lamp!;
    const head = onScreen(h, lamp.x + look.at.x, lamp.y + look.at.y, look.at.z);
    expect(aimAtBuilding(h.ctx, h.ctx.camera, me, head[0], head[1], h.ctx.aspect())).not.toBeNull();
    sim.dispatch(debugAction("build.hurt", lamp.id, 60, 3.3));
    expect(aimAtBuilding(h.ctx, h.ctx.camera, me, head[0], head[1], h.ctx.aspect())).toBeNull();
    arm(sim, me, "builder-kit");
    expect(aimAtBuilding(h.ctx, h.ctx.camera, me, at[0], at[1], h.ctx.aspect())).toBeNull();
  });
});

describe("what buildings show round them", () => {
  function withFx() {
    const h = harness({ entities: true });
    const system = buildFxSystem();
    system.attach?.(h.ctx);
    const builder = new FrameBuilder(createPost());
    const tick = (dt = TICK_DT): void => {
      h.step();
      system.update?.(h.ctx, h.frame(dt));
    };
    const draw = (): FrameView => builder.build(h.ctx, h.frame(0), [system]);
    return { h, system, tick, draw };
  }

  test("a round knocks sparks off steel and chips off timber; a blast's blow is the blast's to show", () => {
    const { h, system } = withFx();
    const e = put(h, "floodlight", 24.5, 12.5);
    const hit = (def: string, damageType: string): void => h.emit("buildingHit", { entityId: e.id, def, attackerId: -1, source: "ak47", damage: 8, hpLeft: 100, x: e.x - 0.35, y: e.y, z: 1.1, angle: 0, damageType, head: false });
    // (Putting it up kicked dust up round it: the site laid, the building finished.)
    const dust = h.ctx.lit.count;
    expect(dust).toBeGreaterThan(10);
    hit("floodlight", "bullet");
    expect(h.ctx.glow.count).toBeGreaterThan(3);
    expect(h.ctx.lit.count).toBe(dust);
    hit("supply-depot", "bullet");
    expect(h.ctx.lit.count).toBeGreaterThan(dust + 1);
    const [glow, lit] = [h.ctx.glow.count, h.ctx.lit.count];
    hit("supply-depot", "explosive");
    expect([h.ctx.glow.count, h.ctx.lit.count]).toEqual([glow, lit]);
    system.dispose?.();
  });

  test("a break-up throws out what it was made of, shakes the camera and scorches the floor; its ruin burns, then only smokes", () => {
    const { h, system, tick, draw } = withFx();
    const e = put(h, "supply-depot", 24.5, 12.5);
    const before = h.ctx.lit.count;
    h.ctx.sim.dispatch(debugAction("build.hurt", e.id, 100000, 0.5));
    expect(h.ctx.lit.count).toBeGreaterThan(before + 15);
    expect(h.ctx.camera.shakes.length).toBeGreaterThan(0);
    tick();
    const view = draw();
    expect(view.decals.length).toBeGreaterThan(0);
    // Flames over the ruin (a fire volume), and their light.
    expect(view.entities.some((d) => d.shader === "fire")).toBe(true);
    expect(view.lights.some((l) => l.color[0] > l.color[2] * 3)).toBe(true);
    // Its fire spent, the ruin lies cold.
    const burn = BUILDINGS.get("supply-depot").wreck.burn;
    for (let t = 0; t < burn + 0.5; t += TICK_DT) h.ctx.sim.step(new Map());
    system.update?.(h.ctx, h.frame(TICK_DT));
    expect(draw().entities.some((d) => d.shader === "fire")).toBe(false);
    system.dispose?.();
  });

  test("a builder's blows show where the wrench lands, on the rig's beat, while the hands work", () => {
    const { h, system } = withFx();
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    arm(sim, me, "builder-kit");
    const build = (): void => {
      h.step(new Map([[me.id, cmd({ aimAngle: 0, aimDist: 2, buttons: BUTTON.Fire, build: { def: BUILDINGS.index("floodlight"), turn: 0 } })]]));
      system.update?.(h.ctx, h.frame(TICK_DT));
    };
    // Down on the knee, the wrench raised: nothing yet.
    for (let t = 0; t < WORK_BLOW.settle; t += TICK_DT) build();
    expect(h.ctx.glow.count).toBe(0);
    for (let t = 0; t < WORK_BLOW.every; t += TICK_DT) build();
    // The first blow has landed on the mast's steel: sparks.
    expect(h.ctx.glow.count).toBeGreaterThan(2);
    system.dispose?.();
  });
});

describe("the build menu's rows and the hint line", () => {
  test("a row counts what the player has standing against its cap; the rules may lift the caps", () => {
    const h = harness({ entities: true });
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const rows = buildRows(h.ctx.sim, me.id);
    expect(rows.map((r) => r.id)).toEqual(BUILDINGS.all.filter((d) => !d.orders).map((d) => d.id));
    const depot = () => buildRows(h.ctx.sim, me.id).find((r) => r.id === "supply-depot")!;
    expect([depot().standing, depot().cap, atCap(depot()), countText(depot())]).toEqual([0, 1, false, "0 / 1"]);
    put(h, "supply-depot", 24.5, 12.5, 0, 0.3);
    expect([depot().standing, atCap(depot()), countText(depot())]).toEqual([1, true, "1 / 1"]);
    setRules(h.ctx.sim, { buildCaps: false });
    expect([depot().cap, atCap(depot()), countText(depot())]).toEqual([0, false, "1"]);
    for (const r of rows) expect(BUILDING_LOOKS.get(r.id).icon).toBe(r.icon);
  });

  test("the hint says why a plan cannot stand, and what the kit and E do by a building", () => {
    const h = harness({ entities: true });
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    arm(sim, me, "builder-kit");
    const plan = (def: string, aimAngle = 0, aimDist = 3): void => h.step(new Map([[me.id, cmd({ aimAngle, aimDist, build: { def: BUILDINGS.index(def), turn: 0 } })]]));
    h.step(new Map([[me.id, cmd()]]));
    expect(kitHint(sim, me)).toBe("[RMB] Build menu");
    expect(planHint(sim, me)).toBe("");
    plan("supply-depot");
    expect(planHint(sim, me)).toContain("Build");
    expect(kitHint(sim, me)).toBe("");
    // Its cap reached.
    const site = put(h, "supply-depot", me.x, me.y + 6, 0, 0.3);
    plan("supply-depot");
    expect(planHint(sim, me)).toBe("Cap reached: 1 of 1 standing");
    // Too close to another building.
    const lamp = put(h, "floodlight", me.x + 3, me.y);
    plan("floodlight", 0, 3.6);
    expect(planHint(sim, me)).toBe("Too close to another building");
    // No building in this mode.
    setRules(sim, { building: false });
    expect(planHint(sim, me)).toBe("No building in this mode");
    setRules(sim, { building: true });
    // By its own site with the kit in hand: E takes it down; without the kit: E helps build it.
    expect(buildingHint(sim, me, site)).toBe("Hold [E] Cancel the site");
    arm(sim, me, "ak47");
    expect(buildingHint(sim, me, site)).toBe("Hold [E] Help build");
    // A lamp of its side: E throws its switch. An enemy's: nothing to say.
    expect(buildingHint(sim, me, lamp)).toBe("[E] Switch off");
    const them = sim.state.soldiers.find((s) => s.team === 1)!;
    expect(buildingHint(sim, them, lamp)).toBe("");
  });
});
