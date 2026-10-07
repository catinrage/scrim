/**
 * A player's view (sim/perception/player.ts; docs/plan principle 6, M7): what the fog of war shows the player who is
 * a soldier, as the one rule the client's fog and a server's interest filter both ask — its eyes and its screen, the
 * weather, the dark, smoke and heat, a drone's camera, portal windows, a device's eye, and what lifts the fog.
 */
import { describe, expect, test } from "bun:test";
import { debugAction } from "../src/sim/debug-ops";
import { DUST_YARD, RANGE as DUST_RANGE } from "../src/maps/dust-yard";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { moveEye, playerView, viewSeesBody, viewSeesPoint, viewSeesSoldier } from "../src/sim/perception/player";
import { playerScreen, SCREEN } from "../src/sim/perception/screen";
import { VIEW } from "../src/sim/perception/view";
import { SPECTATE } from "../src/sim/perception/watch";
import type { Viewer } from "../src/sim/perception/viewer";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { modeById } from "../src/sim/teams/modes";
import { EYE_HEIGHT } from "../src/sim/types";
import { veilReach } from "../src/sim/veil";
import type { Entity } from "../src/sim/world/entity";
import { ARCADE, droneSim, launchKit, pilotAt, WALL_X } from "./drone-fixtures";
import { openPortal, PORTAL_YARD } from "./portal-fixtures";
import { addAt, runTicks, setRules } from "./sim-fixtures";
import { withTestKind, withTestMode } from "./test-kinds";
import { addCloud } from "./world-fixtures";

/**
 * 64 × 34, walled: a tall wall down x 24 (y 12–20), a low wall down x 30 (y 4–9), a roofed arcade (x 40–46,
 * y 22–28), a lantern at (44, 6).
 */
function yard(): MapDef {
  const rows: string[] = [];
  for (let y = 0; y < 34; y++) {
    let row = "";
    for (let x = 0; x < 64; x++) {
      const edge = x === 0 || y === 0 || x === 63 || y === 33;
      const tall = x === 24 && y >= 12 && y <= 20;
      const low = x === 30 && y >= 4 && y <= 9;
      const roof = x >= 40 && x <= 46 && y >= 22 && y <= 28;
      const lamp = x === 44 && y === 6;
      row += edge || tall ? "H" : low ? "n" : roof ? "c" : lamp ? "L" : x === 2 && y === 2 ? "A" : x === 61 && y === 31 ? "B" : ".";
    }
    rows.push(row);
  }
  return { id: "test-view", name: "View yard", map: rows, legend: { c: { tile: { covered: true, floor: "paving" } } } };
}
const YARD = parseMap(yard());

const sim = (mode?: string): Sim => new Sim(YARD, { seed: 3, rules: { botsAi: false }, ...(mode ? { mode } : {}) });
/** A soldier of team `team` at (x, y). */
const at = (s: Sim, x: number, y: number, team = 1, aim = 0): Soldier => addAt(s, x, y, { team, aim });
/** Does the player who is `me` know of `other`'s body? */
const sees = (s: Sim, me: Soldier, other: Soldier): boolean => viewSeesSoldier(s, playerView(s, me.id), other);

const HALF_W = () => 40 / 3 + VIEW.lookAheadMax + SCREEN.margin;
const HALF_H = 7.5 + VIEW.lookAheadMax + SCREEN.margin;

describe("its soldier's eyes", () => {
  test("see what stands in the open, not what a wall hides; a friend and itself always", () => {
    const s = sim();
    const me = at(s, 18.5, 16.5, 0);
    const open = at(s, 22.5, 16.5);
    const walled = at(s, 28.5, 16.5);
    const friend = at(s, 28.5, 17.5, 0);
    expect(sees(s, me, open)).toBe(true);
    expect(sees(s, me, walled)).toBe(false);
    expect(sees(s, me, friend)).toBe(true);
    expect(sees(s, me, me)).toBe(true);
    // Seeing is the line's, both ways.
    expect(sees(s, walled, me)).toBe(false);
    expect(sees(s, open, me)).toBe(true);
  });

  test("see a body over a low wall eye to eye, not the floor in the wall's shadow", () => {
    const s = sim();
    const me = at(s, 26.5, 6.5, 0);
    const beyond = at(s, 33.5, 6.5);
    const v = playerView(s, me.id);
    expect(viewSeesSoldier(s, v, beyond)).toBe(true);
    expect(viewSeesPoint(s, v, 31.5, 6.5, 0)).toBe(false);
    expect(viewSeesPoint(s, v, 31.5, 6.5, 1.2)).toBe(true);
    // Past the shadow's end the floor shows again.
    expect(viewSeesPoint(s, v, 39.5, 6.5, 0)).toBe(true);
    // Crouched, the eye is lower and the shadow longer.
    me.crouch = 1;
    expect(viewSeesPoint(s, playerView(s, me.id), 39.5, 6.5, 0)).toBe(false);
  });

  test("one riding inside a hull is nobody's to see", () => {
    const s = sim();
    const me = at(s, 18.5, 16.5, 0);
    const rider = at(s, 21.5, 16.5);
    rider.hidden = true;
    expect(sees(s, me, rider)).toBe(false);
    const mate = at(s, 21.5, 17.5, 0);
    mate.hidden = true;
    expect(sees(s, me, mate)).toBe(true);
  });
});

describe("its screen, a rule of the match", () => {
  test("round the soldier, wider by the lean's cap and a margin: nothing off it is seen, whatever way it aims", () => {
    const s = sim();
    const me = at(s, 10.5, 3.5, 0);
    const screen = playerScreen(s, me);
    expect([screen.x, screen.y]).toEqual([10.5, 3.5]);
    expect(screen.halfWidth).toBeCloseTo(HALF_W(), 9);
    expect(screen.halfHeight).toBeCloseTo(HALF_H, 9);
    const on = at(s, 10.5 + HALF_W() - 0.5, 3.5);
    const off = at(s, 10.5 + HALF_W() + 0.5, 3.5);
    for (const aim of [0, Math.PI / 2, Math.PI, -1]) {
      me.aim = aim;
      me.aimDist = 30;
      expect(sees(s, me, on)).toBe(true);
      expect(sees(s, me, off)).toBe(false);
    }
    const south = at(s, 10.5, 3.5 + HALF_H - 0.5);
    const further = at(s, 10.5, 3.5 + HALF_H + 0.5);
    expect(sees(s, me, south)).toBe(true);
    expect(sees(s, me, further)).toBe(false);
  });

  test("it is the rules', not a camera's: a match with a wider one shows more", () => {
    const s = sim();
    const me = at(s, 10.5, 3.5, 0);
    const far = at(s, 10.5 + HALF_W() + 4, 3.5);
    expect(sees(s, me, far)).toBe(false);
    setRules(s, { botViewHalfWidth: 40 / 3 + 6 });
    expect(sees(s, me, far)).toBe(true);
  });

  test("a scope pushes it along the aim: further ahead, less behind", () => {
    const s = sim();
    const me = at(s, 10.5, 3.5, 0, 0);
    const ahead = at(s, 40.5, 3.5);
    const behind = at(s, 2.5, 3.5);
    expect([sees(s, me, ahead), sees(s, me, behind)]).toEqual([false, true]);
    me.scope = 2;
    expect(playerScreen(s, me).x).toBeCloseTo(10.5 + SCREEN.scope[2], 9);
    expect([sees(s, me, ahead), sees(s, me, behind)]).toEqual([true, false]);
    // Dead, it looks through no scope.
    me.alive = false;
    expect(playerScreen(s, me).x).toBeCloseTo(10.5, 9);
  });

  test("on a lookout it leans far toward the aim point, up to the lookout's reach", () => {
    const dust = new Sim(parseMap(DUST_YARD), { seed: 3, rules: { botsAi: false } });
    const me = addAt(dust, DUST_RANGE.x, DUST_RANGE.y, { team: 0, aim: 0 });
    me.aimDist = 100;
    const reach = DUST_YARD.lookouts![0]!.reach;
    expect(playerScreen(dust, me).x).toBeCloseTo(DUST_RANGE.x + reach, 6);
    me.aimDist = 10;
    expect(playerScreen(dust, me).x).toBeCloseTo(DUST_RANGE.x + SCREEN.lookout * 10, 6);
    // Off it: the plain screen.
    const off = addAt(dust, 24.5, 13.5, { team: 0, aim: 0 });
    off.aimDist = 100;
    expect(playerScreen(dust, off).x).toBeCloseTo(24.5, 9);
  });
});

describe("the weather, smoke and heat", () => {
  test("mist shortens how far it sees", () => {
    const s = sim();
    const me = at(s, 10.5, 28.5, 0);
    const near = at(s, 16.5, 28.5);
    const far = at(s, 20.5, 28.5);
    expect([sees(s, me, near), sees(s, me, far)]).toEqual([true, true]);
    setRules(s, { visibility: 8 });
    expect(playerView(s, me.id).sight).toBe(8);
    expect([sees(s, me, near), sees(s, me, far)]).toEqual([true, false]);
  });

  test("dense smoke hides what is behind it — not from eyes that see heat", () => {
    const s = sim();
    const me = at(s, 10.5, 28.5, 0);
    const enemy = at(s, 22.5, 28.5);
    expect(sees(s, me, enemy)).toBe(true);
    addCloud(s, { x: 16.5, y: 28.5, age: 6, duration: 16.25, radius: 3.5, carves: [] });
    expect(sees(s, me, enemy)).toBe(false);
    expect(viewSeesPoint(s, playerView(s, me.id), 22.5, 28.5, 1.2)).toBe(false);
    const uid = s.dispatch(debugAction("kit.stow", me.id, "thermal")) as number;
    me.items.find((it) => it.uid === uid)!.on = true;
    const v = playerView(s, me.id);
    expect(v.eyes[0]!.heat).toBe(true);
    expect(viewSeesSoldier(s, v, enemy)).toBe(true);
    expect(viewSeesPoint(s, v, 22.5, 28.5, 1.2)).toBe(true);
  });
});

describe("the dark", () => {
  /** A dark night: an unlit body is made out to 5 m. */
  function night(): { s: Sim; me: Soldier } {
    const s = sim();
    setRules(s, { gloom: 1 });
    return { s, me: at(s, 45.5, 16.5, 0) };
  }

  test("past the dark-sight range a living body shows only while it is lit: by its own light, or in a lamp's pool", () => {
    const { s, me } = night();
    const close = at(s, 49.5, 16.5);
    const dark = at(s, 36.5, 16.5);
    // (Its beam points west, at nobody.)
    const torch = at(s, 36.5, 18.5, 1, Math.PI);
    const pooled = at(s, 45.5, 7.5);
    torch.flashlight = true;
    runTicks(s, 1);
    expect([close.lit, dark.lit, torch.lit, pooled.lit]).toEqual([false, false, true, true]);
    expect(sees(s, me, close)).toBe(true);
    expect(sees(s, me, dark)).toBe(false);
    expect(sees(s, me, torch)).toBe(true);
    expect(sees(s, me, pooled)).toBe(true);
    // The lamp switched off: its pool lights nobody.
    s.state.lamps[0] = 1;
    runTicks(s, 1);
    expect(pooled.lit).toBe(false);
    expect(sees(s, me, pooled)).toBe(false);
    // The dark hides a body, not the floor it stands on.
    expect(viewSeesPoint(s, playerView(s, me.id), dark.x, dark.y, 0)).toBe(true);
  });

  test("night vision sees in it; a body lying dead is not the dark's to hide", () => {
    const { s, me } = night();
    const dark = at(s, 36.5, 16.5);
    runTicks(s, 1);
    expect(sees(s, me, dark)).toBe(false);
    dark.alive = false;
    expect(sees(s, me, dark)).toBe(true);
    dark.alive = true;
    const uid = s.dispatch(debugAction("kit.stow", me.id, "night-vision")) as number;
    me.items.find((it) => it.uid === uid)!.on = true;
    expect(playerView(s, me.id).eyes[0]!.dark).toBe(Number.POSITIVE_INFINITY);
    expect(sees(s, me, dark)).toBe(true);
  });
});

describe("a veil", () => {
  test("a veiled body is made out only within its veil's reach of the eye: by a soldier's eyes, and by a drone's camera", () => {
    const s = sim();
    const me = at(s, 18.5, 6.5, 0);
    const wearer = at(s, 22.5, 6.5);
    s.give(wearer.id, "nightveil");
    expect(sees(s, me, wearer)).toBe(true);
    // Its veil whole: two metres is as far as it is made out (the Nightveil's `within`).
    wearer.veil = 1;
    expect(veilReach(wearer)).toBe(2);
    expect(sees(s, me, wearer)).toBe(false);
    me.x = wearer.x - 1.9;
    expect(sees(s, me, wearer)).toBe(true);
    // Half gathered, it reaches twice as far.
    me.x = wearer.x - 3.9;
    wearer.veil = 0.5;
    expect(sees(s, me, wearer)).toBe(true);
    wearer.veil = 1;
    expect(sees(s, me, wearer)).toBe(false);
    // Its own eyes see as before; its friends know it; and lying dead, no veil hides it.
    expect(sees(s, wearer, me)).toBe(true);
    expect(sees(s, at(s, 40.5, 30.5), wearer)).toBe(true);
    wearer.alive = false;
    expect(sees(s, me, wearer)).toBe(true);
  });

  test("the client's question with the body's reach in hand is the same rule", () => {
    const s = sim();
    const me = at(s, 18.5, 6.5, 0);
    const v = playerView(s, me.id);
    expect(viewSeesBody(s, v, 22.5, 6.5, EYE_HEIGHT, true, 2)).toBe(false);
    expect(viewSeesBody(s, v, 20.4, 6.5, EYE_HEIGHT, true, 2)).toBe(true);
    expect(viewSeesBody(s, v, 22.5, 6.5, EYE_HEIGHT, true)).toBe(true);
  });
});

describe("a drone it flies", () => {
  test("a veil hides from its camera as from any eye: past the veil's reach of the drone, over the ground", () => {
    const s = droneSim({ rules: { botsAi: false } });
    const pilot = pilotAt(s, WALL_X - 4.5, 20.5);
    const e = launchKit(s, pilot);
    Object.assign(e, { x: 110.5, y: 20.5, z: 10, mode: "fly" });
    const under = addAt(s, 113.5, 20.5, { team: 1 });
    s.give(under.id, "nightveil");
    expect(viewSeesSoldier(s, playerView(s, pilot.id), under)).toBe(true);
    under.veil = 1;
    expect(viewSeesSoldier(s, playerView(s, pilot.id), under)).toBe(false);
    e.x = under.x - 1.5;
    expect(viewSeesSoldier(s, playerView(s, pilot.id), under)).toBe(true);
  });


  test("its eye is the drone's camera: what the sky shows round the drone, nothing under a roof, and not what stands by its own body", () => {
    const s = droneSim({ rules: { botsAi: false } });
    const pilot = pilotAt(s, WALL_X - 4.5, 20.5);
    const e = launchKit(s, pilot);
    // Up and over the wall, far from its pilot.
    Object.assign(e, { x: 110.5, y: 20.5, z: 10, mode: "fly" });
    const beside = addAt(s, WALL_X - 7.5, 20.5, { team: 1 });
    const under = addAt(s, 108.5, 22.5, { team: 1 });
    const beyond = addAt(s, WALL_X + 6.5, 20.5, { team: 1 });
    const v = playerView(s, pilot.id);
    expect(v.count).toBe(1);
    expect(v.eyes[0]).toMatchObject({ sky: true, x: 110.5, y: 20.5, z: 10 });
    expect(viewSeesSoldier(s, v, under)).toBe(true);
    // 50 m off: past its sight, though on its screen's height.
    expect(viewSeesSoldier(s, v, beside)).toBe(false);
    expect(viewSeesSoldier(s, v, beyond)).toBe(false);
    // Over the arcade: the roof hides who stands under it, not who stands beside it.
    Object.assign(e, { x: ARCADE.x1 + 3.5, y: ARCADE.y0 + 3 });
    const roofed = addAt(s, ARCADE.x0 + 3.5, ARCADE.y0 + 3, { team: 1 });
    const open = addAt(s, ARCADE.x1 + 3.5, ARCADE.y0 - 3, { team: 1 });
    const w = playerView(s, pilot.id);
    expect(viewSeesSoldier(s, w, roofed)).toBe(false);
    expect(viewSeesSoldier(s, w, open)).toBe(true);
    // Its feed's screen: taller than a soldier's, and wider the higher it flies.
    const screen = { ...playerScreen(s, pilot) };
    expect(screen.halfHeight).toBeCloseTo((7.5 * 30) / SCREEN.base + 6 + SCREEN.margin, 6);
    e.z = 14;
    expect(playerScreen(s, pilot).halfHeight).toBeCloseTo((7.5 * (30 + 4 * 1.4)) / SCREEN.base + 6 + SCREEN.margin, 6);
    // Its camera in thermal sees through smoke; the dark does not limit it.
    e.thermal = true;
    expect(playerView(s, pilot.id).eyes[0]).toMatchObject({ heat: true, dark: Number.POSITIVE_INFINITY });
  });
});

describe("portal windows", () => {
  test("it sees what stands in the far end's window, when the near window is on its screen and in its line", () => {
    const s = new Sim(PORTAL_YARD, { seed: 3, rules: { botsAi: false } });
    const me = addAt(s, 8, 2, { aim: Math.PI / 2, team: 0 });
    const near = addAt(s, 22.5, 11, { team: 1 });
    const off = addAt(s, 22.5, 14.5, { team: 1 });
    expect([sees(s, me, near), sees(s, me, off)]).toEqual([false, false]);
    openPortal(s, me.id, 0, 8, 4, 0, -1, 4, 12);
    openPortal(s, me.id, 1, 24, 11, -1, 0, 8, 15);
    expect([sees(s, me, near), sees(s, me, off)]).toEqual([true, false]);
    expect(viewSeesPoint(s, playerView(s, me.id), near.x, near.y, 0)).toBe(true);
    // In mist that does not reach the near window, nothing through it.
    setRules(s, { visibility: 1.5 });
    expect(sees(s, me, near)).toBe(false);
  });
});

describe("a device it sits at", () => {
  interface Tower extends Entity {
    seats: number[];
  }
  /** A tower's glass: an eye 6 m up over the tower, all round, 30 m out. */
  const TOWER = withTestKind<Tower>({
    id: "test-tower",
    layers: 0,
    extent: () => 1,
    interpolate: false,
    roundScoped: false,
    view: (_ctx, e, s): Viewer => ({ x: e.x, y: e.y, z: 6, facing: 0, arc: Math.PI, range: 30, owner: s.id, team: s.team }),
  });

  test("its kind's eye looks beside the soldier's own: over a wall the soldier's cannot see past", () => {
    const s = sim();
    const me = at(s, 18.5, 16.5, 0);
    const walled = at(s, 28.5, 16.5);
    expect(sees(s, me, walled)).toBe(false);
    const tower = s.world.spawn(TOWER, { x: 18.5, y: 16.5, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: 0, seats: [me.id] });
    me.seat = tower.id;
    me.seatIndex = 0;
    const v = playerView(s, me.id);
    expect(v.count).toBe(2);
    expect(v.eyes[1]).toMatchObject({ z: 6, sky: false });
    expect(viewSeesSoldier(s, v, walled)).toBe(true);
    // Past its range, no.
    const far = at(s, 18.5 + 31, 16.5);
    expect(viewSeesSoldier(s, v, far)).toBe(false);
  });
});

describe("what lifts the fog", () => {
  // (What the dead watch is the rule's: sim/perception/watch.ts; tests/spectate-view.test.ts has the rest.)
  const TEAM = withTestMode({ ...modeById("sandbox"), id: "test-dead-team", name: "The dead watch their team", rules: { spectate: SPECTATE.Team, freeCamera: true } });
  const ALL = withTestMode({ ...modeById("sandbox"), id: "test-dead-all", name: "The dead watch all", rules: { spectate: SPECTATE.Everyone, freeCamera: true } });

  test("the match's rule off, or no soldier of its own (a spectator): everything", () => {
    const s = sim();
    const me = at(s, 18.5, 16.5, 0);
    const walled = at(s, 28.5, 16.5);
    expect(sees(s, me, walled)).toBe(false);
    const spectator = playerView(s, -1);
    expect(spectator.all).toBe(true);
    expect(viewSeesSoldier(s, spectator, walled)).toBe(true);
    expect(viewSeesPoint(s, spectator, 60.5, 30.5)).toBe(true);
    expect(playerView(s, 9999).all).toBe(true);
    setRules(s, { fogOfWar: false });
    expect(playerView(s, me.id).all).toBe(true);
    expect(sees(s, me, walled)).toBe(true);
  });

  test("dead, it still looks from where it fell — as it stood, through no scope", () => {
    const s = sim();
    const me = at(s, 18.5, 16.5, 0);
    const open = at(s, 22.5, 16.5);
    const walled = at(s, 28.5, 16.5);
    me.crouch = 1;
    me.alive = false;
    const v = playerView(s, me.id);
    expect(v.all).toBe(false);
    expect(v.eyes[0]!.z).toBe(EYE_HEIGHT);
    expect([viewSeesSoldier(s, v, open), viewSeesSoldier(s, v, walled)]).toEqual([true, false]);
  });

  test("where the dead watch their team and take a free camera: through their living friends' eyes too", () => {
    const s = sim(TEAM.id);
    const me = at(s, 18.5, 16.5, 0);
    const mate = at(s, 30.5, 16.5, 0);
    const walled = at(s, 28.5, 16.5);
    expect(sees(s, me, walled)).toBe(false);
    me.alive = false;
    const v = playerView(s, me.id, undefined, { follow: -1, free: true });
    expect(v.count).toBe(2);
    expect(viewSeesSoldier(s, v, walled)).toBe(true);
    // A dead friend lends no eyes.
    mate.alive = false;
    expect(viewSeesSoldier(s, playerView(s, me.id, undefined, { follow: -1, free: true }), walled)).toBe(false);
  });

  test("where the dead watch everyone and take a free camera: all of it, until they come back", () => {
    const s = sim(ALL.id);
    const me = at(s, 18.5, 16.5, 0);
    const walled = at(s, 28.5, 16.5);
    expect(sees(s, me, walled)).toBe(false);
    me.alive = false;
    expect(playerView(s, me.id, undefined, { follow: -1, free: true }).all).toBe(true);
    expect(viewSeesSoldier(s, playerView(s, me.id, undefined, { follow: -1, free: true }), walled)).toBe(true);
  });
});

describe("the eye between two ticks", () => {
  test("a client moves its eye to where the picture has it; the screen stays the tick's", () => {
    const s = sim();
    const me = at(s, 18.5, 16.5, 0);
    const walled = at(s, 28.5, 22.5);
    const v = playerView(s, me.id);
    expect(viewSeesBody(s, v, walled.x, walled.y)).toBe(false);
    // A step south, past the wall's end at y 21.
    moveEye(v, 0, 18.5, 23.5, EYE_HEIGHT);
    expect(viewSeesBody(s, v, walled.x, walled.y)).toBe(true);
    expect(v.eyes[0]!.screen.y).toBe(16.5);
  });
});
