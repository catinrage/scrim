/**
 * The commander's view (base war: client/commander/): its zoom — log-space easing, the point under the cursor held,
 * held over the map —, its bands of detail, its squads and fights, the lanes' arithmetic, the bars' model, and the
 * stand-in battle it can play by itself.
 */
import { describe, expect, test } from "bun:test";
import { BUILDINGS } from "../src/sim/content";
import { demoPort } from "../src/client/commander/demo";
import { hudModel } from "../src/client/commander/hud-model";
import { buildMenu, roleOf, spawnerWork, type CmdUnit } from "../src/client/commander/port";
import { alongPath, nearestShare, Pulses, squadsOf } from "../src/client/commander/squads";
import { CommanderZoom, heightFor, lodOf, widestFor } from "../src/client/commander/zoom";
import { BASE_VIEW_HEIGHT, CAMERA_HEIGHT } from "../src/client/camera";

const settle = (z: CommanderZoom, s = 3): void => {
  for (let i = 0; i < s * 60; i++) z.update(1 / 60);
};

describe("the commander's zoom", () => {
  test("from Scrim's own view up to the whole map, and no further either way", () => {
    const z = new CommanderZoom();
    z.bound(208, 120, 15);
    expect(z.most).toBeCloseTo(widestFor(208, 120), 6);
    z.place(104, 60, 15);
    z.zoomBy(40, 104, 60);
    settle(z);
    expect(z.view).toBeCloseTo(z.most, 6);
    z.zoomBy(-80, 104, 60);
    settle(z);
    expect(z.view).toBeCloseTo(15, 6);
  });

  test("each notch eases in log space: halfway in time is halfway in ratio, never an overshoot", () => {
    const z = new CommanderZoom();
    z.bound(400, 400, 15);
    z.place(200, 200, 20);
    z.zoomBy(4, 200, 200);
    const views: number[] = [];
    for (let i = 0; i < 90; i++) {
      z.update(1 / 60);
      views.push(z.view);
    }
    for (let i = 1; i < views.length; i++) expect(views[i]!).toBeGreaterThanOrEqual(views[i - 1]!);
    expect(Math.max(...views)).toBeLessThanOrEqual(z.target + 1e-9);
  });

  test("the world point under the cursor stays under it as the view closes in", () => {
    const z = new CommanderZoom();
    z.bound(400, 400, 15);
    z.place(200, 200, 100);
    // The cursor a quarter of the view right of the middle: (225, 200).
    const ax = 225;
    const before = (ax - z.goal.x) / z.target;
    z.zoomBy(-2, ax, 200);
    expect((ax - z.goal.x) / z.target).toBeCloseTo(before, 9);
  });

  test("its goal is held over the map, and on its middle when the view is wider than it", () => {
    const z = new CommanderZoom();
    z.bound(208, 120, 15);
    z.place(-500, 900, 30);
    expect(z.spot.x).toBeGreaterThanOrEqual(0);
    expect(z.spot.y).toBeLessThanOrEqual(120);
    z.overview();
    expect(z.goal).toEqual({ x: 104, y: 60 });
  });

  test("the camera rises with the view at Scrim's own lens", () => {
    expect(heightFor(BASE_VIEW_HEIGHT)).toBeCloseTo(CAMERA_HEIGHT, 9);
    expect(heightFor(BASE_VIEW_HEIGHT * 8)).toBeCloseTo(CAMERA_HEIGHT * 8, 9);
  });

  test("the bands: bodies whole up close, icons and the map high up, the outlines between", () => {
    const close = lodOf(15);
    const high = lodOf(140);
    expect(close).toEqual({ bodies: 1, outline: 0, icons: 0, map: 0 });
    expect(high.bodies).toBe(0);
    expect(high.icons).toBe(1);
    expect(high.map).toBe(1);
    expect(lodOf(40).outline).toBeGreaterThan(0.9);
    // (No rings while the soldiers are the picture.)
    expect(lodOf(24).outline).toBe(0);
    // Every band moves one way as the view widens (the outline's rise, then its fall).
    let last = lodOf(15);
    for (let h = 16; h <= 160; h++) {
      const l = lodOf(h);
      expect(l.bodies).toBeLessThanOrEqual(last.bodies);
      expect(l.icons).toBeGreaterThanOrEqual(last.icons);
      expect(l.map).toBeGreaterThanOrEqual(last.map);
      last = l;
    }
  });
});

const unit = (id: number, squad: number, x: number, y: number, over: Partial<CmdUnit> = {}): CmdUnit => ({ id, def: "test-rifleman", team: 0, x, y, angle: 0, aim: 0, z: 0, health: 1, squad, lane: 1, role: "infantry", item: null, ...over });

describe("squads and fights from high up", () => {
  test("a squad is one mark: its middle, its count, its health, what most of it is", () => {
    const marks = squadsOf([unit(1, 1, 0, 0, { health: 0.5 }), unit(2, 1, 2, 0), unit(3, 1, 4, 0, { role: "support" }), unit(4, 9, 50, 50, { team: 1, role: "vehicle" })]);
    expect(marks).toHaveLength(2);
    const a = marks.find((m) => m.squad === 1)!;
    expect([a.x, a.y, a.count, a.role]).toEqual([2, 0, 3, "infantry"]);
    expect(a.health).toBeCloseTo(2.5 / 3, 9);
    expect(a.spread).toBeCloseTo(2, 9);
    expect(marks.find((m) => m.squad === 9)!.role).toBe("vehicle");
  });

  test("a squad strayed apart is two marks", () => {
    expect(squadsOf([unit(1, 1, 0, 0), unit(2, 1, 1, 0), unit(3, 1, 60, 0)]).map((m) => m.count)).toEqual([2, 1]);
  });

  test("squads of a side crowding a rally are one mark, all of them counted; an enemy's beside them stays its own", () => {
    const crowd = [unit(1, 1, 0, 0), unit(2, 1, 1, 0), unit(3, 3, 2, 1), unit(4, 3, 3, 1), unit(5, 5, 1, 2, { role: "vehicle" }), unit(6, 7, 2, 0, { team: 1 })];
    const marks = squadsOf(crowd);
    expect(marks).toHaveLength(2);
    const ours = marks.find((m) => m.team === 0)!;
    expect([ours.count, ours.role, ours.squad]).toEqual([5, "infantry", 1]);
    for (const u of crowd.filter((u) => u.team === 0)) expect(Math.hypot(u.x - ours.x, u.y - ours.y)).toBeLessThanOrEqual(ours.spread + 1e-9);
  });

  test("shots warm the pulse they land in; pulses cool and go", () => {
    const p = new Pulses();
    p.add(10, 10, 0);
    p.add(12, 10, 0.1);
    p.add(80, 80, 0.2);
    expect(p.list).toHaveLength(2);
    expect(p.list[0]!.heat).toBeGreaterThan(p.list[1]!.heat);
    for (let i = 0; i < 20; i++) p.update(1);
    expect(p.list).toHaveLength(0);
  });

  test("a share along a path by length, and back", () => {
    const path = [0, 0, 10, 0, 10, 30];
    const at = alongPath(path, 0.25, { x: 0, y: 0, angle: 0 });
    expect([at.x, at.y]).toEqual([10, 0]);
    expect(alongPath(path, 1, at).y).toBe(30);
    const n = nearestShare(path, 12, 20);
    expect(n.share).toBeCloseTo(30 / 40, 9);
    expect(n.dist).toBeCloseTo(2, 9);
  });
});

describe("the bars' model and the port's reading", () => {
  test("a unit's role by its tags", () => {
    expect([roleOf(undefined), roleOf(["infantry", "aa"]), roleOf(["vehicle", "anti-vehicle"]), roleOf(["air"]), roleOf(["support"])]).toEqual(["infantry", "infantry", "vehicle", "air", "support"]);
  });

  test("the build bar: tier 1 spawners first, then the turrets, each cheapest first", () => {
    const demo = demoPort(208, 120);
    const menu = demo.read().menu;
    const kinds = menu.map((d) => (spawnerWork(d) ? "spawner" : "turret"));
    expect(kinds.indexOf("turret")).toBeGreaterThan(0);
    expect(kinds.slice(kinds.indexOf("turret")).every((k) => k === "turret")).toBe(true);
    expect(menu.filter((d) => spawnerWork(d)).every((d) => spawnerWork(d)!.tier === 1)).toBe(true);
    // (The real buildings: base war's spawners, then the sentries; no tier-2 branch in the bar.)
    const real = buildMenu(BUILDINGS.all);
    const first = real.findIndex((d) => !spawnerWork(d));
    expect(real.slice(0, first).every((d) => spawnerWork(d)!.tier === 1)).toBe(true);
    expect(real.slice(first).every((d) => d.works.some((w) => w.kind === "sentry"))).toBe(true);
  });

  test("a card says what can be paid, and which branch waits on an age", () => {
    const demo = demoPort(208, 120);
    const st = demo.read();
    const barracks = st.buildings.find((b) => b.team === 0 && spawnerWork(b.def)?.unit === "demo-barracks")!;
    const m = hudModel(st, barracks.id, (id) => demo.def(id));
    expect(m.cards.find((c) => c.def.id === "demo-barracks")!.afford).toBe(true);
    expect(m.cards.filter((c) => !c.afford).every((c) => c.price > st.wallet)).toBe(true);
    expect(m.picked!.own).toBe(true);
    expect(m.picked!.tier).toBe(1);
    expect(m.picked!.branches.map((b) => b.needsAge)).toEqual([2, 2]);
    expect(m.lanes.map((l) => l.name)).toEqual(["Top", "Mid", "Bottom"]);
  });
});

describe("the stand-in battle", () => {
  test("squads come, march their lanes, meet and fight", () => {
    const demo = demoPort(208, 120);
    let fights = 0;
    for (let i = 0; i < 60 * 40; i++) {
      demo.step(1 / 60);
      fights += demo.fights().length;
    }
    const st = demo.read();
    expect(st.units.some((u) => u.team === 0)).toBe(true);
    expect(st.units.some((u) => u.team === 1)).toBe(true);
    expect(fights).toBeGreaterThan(0);
    for (const u of st.units) expect(Number.isFinite(u.x) && Number.isFinite(u.y)).toBe(true);
  });

  test("its orders: stance, rally, build, upgrade and age, each answered", () => {
    const demo = demoPort(208, 120);
    const answers: string[] = [];
    const say = (w: string): number => answers.push(w);
    demo.order({ order: "stance", args: [0, "hold"] }, say);
    expect(demo.read().lanes.find((l) => l.team === 0 && l.index === 0)!.stance).toBe("hold");
    const lane = demo.read().lanes.find((l) => l.team === 0 && l.index === 2)!;
    const mid = alongPath(lane.path, 0.7, { x: 0, y: 0, angle: 0 });
    demo.order({ order: "rally", args: [2, mid.x, mid.y] }, say);
    expect(demo.read().lanes.find((l) => l.team === 0 && l.index === 2)!.rally).toBeCloseTo(0.7, 3);
    const before = demo.read().buildings.length;
    demo.order({ order: "build", args: ["demo-barracks", 20, 60, 0, 1] }, say);
    expect(demo.read().buildings.length).toBe(before + 1);
    const b = demo.read().buildings.at(-1)!;
    demo.order({ order: "upgrade", args: [b.id, 0] }, say);
    expect(answers.at(-1)).toBe("age");
    demo.order({ order: "age", args: [] }, say);
    expect(demo.read().sides[0]!.age).toBe(2);
    expect(answers.slice(0, 3)).toEqual(["", "", ""]);
  });
});
