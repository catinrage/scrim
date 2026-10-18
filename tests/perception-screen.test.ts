/**
 * A player's screen is a rule of the match (sim/perception/screen.ts), and the client's cameras follow it: each look
 * that sets a camera's view holds the numbers the rule has, so what a camera at rest shows lies inside what the rule
 * lets its player see — on foot, through a scope, on a lookout, behind a gun, at a wheel, at a drone's sticks.
 */
import { describe, expect, test } from "bun:test";
import { BASE_VIEW_HEIGHT, LOOK_AHEAD, LOOK_AHEAD_MAX, lookAheadTarget } from "../src/client/camera";
import { DRONE_LOOKS } from "../src/client/looks/drone-looks";
import { EMPLACEMENT_LOOKS } from "../src/client/looks/emplacement-looks";
import { VEHICLE_LOOKS } from "../src/client/looks/vehicle-looks";
import { SCOPE_HOLD } from "../src/client/scope-aim";
import { LOOKOUT } from "../src/client/systems/lookout";
import { EYE_SIGHT_MAX } from "../src/client/sight";
import { Rng } from "../src/core/rng";
import { DUST_YARD, RANGE } from "../src/maps/dust-yard";
import { DRONES, EMPLACEMENTS, VEHICLES } from "../src/sim/content";
import { DARK_SIGHT } from "../src/sim/dark-sight";
import { parseMap } from "../src/sim/map-parser";
import { sightReach } from "../src/sim/perception/player";
import { playerScreen, SCREEN } from "../src/sim/perception/screen";
import { VIEW } from "../src/sim/perception/view";
import { Sim } from "../src/sim/sim";
import { DEFAULT_RULES } from "../src/sim/state";
import { CLEAR_VISIBILITY } from "../src/sim/weather";
import { addAt } from "./sim-fixtures";
import { shipped } from "./test-defs";

describe("the rule's numbers are the cameras'", () => {
  test("a soldier's view on foot: the rules' rectangle is the default camera's, its lean the camera's", () => {
    expect(SCREEN.base).toBe(BASE_VIEW_HEIGHT);
    expect(DEFAULT_RULES.botViewHalfHeight * 2).toBe(SCREEN.base);
    expect(DEFAULT_RULES.botViewHalfWidth / DEFAULT_RULES.botViewHalfHeight).toBeCloseTo(16 / 9, 9);
    expect([VIEW.lookAhead, VIEW.lookAheadMax]).toEqual([LOOK_AHEAD, LOOK_AHEAD_MAX]);
    expect(LOOKOUT.lean).toBe(SCREEN.lookout);
  });

  test("nobody sees further than the picture's eye row reaches", () => {
    expect(DARK_SIGHT.far).toBe(EYE_SIGHT_MAX);
    expect(sightReach({ visibility: CLEAR_VISIBILITY })).toBe(EYE_SIGHT_MAX);
    expect(sightReach({ visibility: 12 })).toBe(12);
  });

  test("every emplacement's view: its definition's screen is as tall as its look's; a targeting view is no screen", () => {
    for (const def of shipped(EMPLACEMENTS.all)) {
      const view = EMPLACEMENT_LOOKS.get(def.id).view;
      if (view.targeting) expect(def.screen).toBeUndefined();
      else expect(def.screen?.height).toBe(view.height);
    }
  });

  test("every vehicle's view: as tall, leading as far", () => {
    for (const def of shipped(VEHICLES.all)) {
      const view = VEHICLE_LOOKS.get(def.id).view;
      expect(def.screen).toEqual({ height: view.height, lead: view.lead, leadMax: view.leadMax });
    }
  });

  test("every piloted drone's feed: as tall at its cruise height, widening as fast, leaning as far", () => {
    for (const def of shipped(DRONES.all)) {
      if (!def.seats.some(seat => seat.remote)) continue; // escorts have no pilot or camera feed
      const feed = DRONE_LOOKS.get(def.id).feed;
      // (The feed's view is given at 10 m: client/systems/drone-view.ts.)
      expect(def.screen).toEqual({ height: feed.view, widen: feed.widen, from: 10, lean: feed.leanMax });
    }
  });
});

describe("what a camera at rest shows lies inside the rule's screen", () => {
  const ASPECT = 16 / 9;
  /** Is the camera's view — `tall` m of floor round (cx, cy) — inside `screen`? */
  const inside = (screen: { x: number; y: number; halfWidth: number; halfHeight: number }, cx: number, cy: number, tall: number): boolean =>
    Math.abs(cx - screen.x) + (tall * ASPECT) / 2 <= screen.halfWidth + 1e-9 && Math.abs(cy - screen.y) + tall / 2 <= screen.halfHeight + 1e-9;

  test("on foot and through a scope, wherever it aims", () => {
    const sim = new Sim(parseMap(DUST_YARD), { seed: 3, rules: { botsAi: false } });
    const me = addAt(sim, 24.5, 13.5, { team: 0 });
    const rng = new Rng(5);
    for (let i = 0; i < 400; i++) {
      me.aim = rng.range(-Math.PI, Math.PI);
      me.scope = i % 3;
      me.aimDist = rng.range(me.scope > 0 ? 9 : 0, 60);
      const aim = { x: me.x + Math.cos(me.aim) * me.aimDist, y: me.y + Math.sin(me.aim) * me.aimDist };
      const at = lookAheadTarget(me, aim);
      // The scope's axis holds within SCOPE_HOLD of the aim (client/scope-aim.ts).
      const axis = me.aim + rng.range(-SCOPE_HOLD, SCOPE_HOLD);
      const push = SCREEN.scope[me.scope]!;
      expect(inside(playerScreen(sim, me), at.x + Math.cos(axis) * push, at.y + Math.sin(axis) * push, BASE_VIEW_HEIGHT)).toBe(true);
    }
  });

  test("on a lookout, leaning as the lookout system leans the camera", () => {
    const sim = new Sim(parseMap(DUST_YARD), { seed: 3, rules: { botsAi: false } });
    const me = addAt(sim, RANGE.x, RANGE.y, { team: 0 });
    const reach = DUST_YARD.lookouts![0]!.reach;
    const rng = new Rng(6);
    for (let i = 0; i < 200; i++) {
      me.aim = rng.range(-Math.PI, Math.PI);
      me.aimDist = rng.range(0, 60);
      const aim = { x: me.x + Math.cos(me.aim) * me.aimDist, y: me.y + Math.sin(me.aim) * me.aimDist };
      const at = lookAheadTarget(me, aim, LOOKOUT.lean, reach);
      expect(inside(playerScreen(sim, me), at.x, at.y, BASE_VIEW_HEIGHT)).toBe(true);
    }
  });
});
