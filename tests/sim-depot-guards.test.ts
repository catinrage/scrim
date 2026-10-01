/**
 * The Depot against the guards' brain (src/maps/depot, sim/guards/): what the level promises once its guards walk.
 *
 * - **The patrols**: every guard walks his route's stops in order and round again, in the time the level was planned
 *   for (loops of about 36, 39, 33 and 59 s: different, so they drift against each other), the gate's keeps his post,
 *   nobody is stuck; they shut the doors they open and never touch the three locks; a night nobody disturbs raises no
 *   suspicion.
 * - **It can be won clean**: a thief who watches the patrols — he waits for where the guards are, as a player who has
 *   studied them would, and shuts every door behind him — goes in by the fence's gap and the warehouse, behind the
 *   lobby guard's back, through the two offices to the safe's room, and out by the back door and the back gate with
 *   the loot: three stars, never noticed.
 *
 * Both play the match the mode opens (sim/recipe.ts), its guards thinking.
 */
import { describe, expect, test } from "bun:test";
import { DEPOT, DEPOT_SPOTS, DOORS, POSTS, ROUTES } from "../src/maps/depot";
import { BUTTON, type Command } from "../src/sim/command";
import { DOOR } from "../src/sim/doors/door";
import { heistOf } from "../src/sim/heist/state";
import { HEIST_PHASE, HEIST_RESULT, HEIST_SIDE, type HeistState } from "../src/sim/heist/types";
import { parseMap } from "../src/sim/map-parser";
import { createMatch } from "../src/sim/recipe";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { cmd, of, runTicks, type Logged } from "./sim-fixtures";

const MAP = parseMap(DEPOT);
type Point = { readonly x: number; readonly y: number };

const EAST = 0;
const SOUTH = Math.PI / 2;
const WEST = Math.PI;
const NORTH = -Math.PI / 2;

interface Night {
  sim: Sim;
  thief: Soldier;
  /** The guards, in their posts' order: the gate's, the yard's, the dock's, the office's, the back's. */
  guards: Soldier[];
  st: HeistState;
}

/** The match the mode opens on its level, its guards thinking. */
function night(): Night {
  const { sim, players } = createMatch({ mode: "heist", map: MAP, seed: 11, options: { modeOptions: { guardsAi: 1 }, players: [{ name: "Thief", team: HEIST_SIDE.Thieves }] } });
  return { sim, thief: sim.soldier(players[0]!)!, guards: sim.state.soldiers.filter((s) => s.team === HEIST_SIDE.Guards), st: heistOf(sim.state)! };
}

/** The guards' alerts above calm in a log: who, and why. */
const alerts = (sim: Sim, log: readonly Logged[]): string[] => of(log, "alert").filter((e) => e.level > 0).map((e) => `${sim.soldier(e.soldierId)?.name}: ${e.why} at ${e.at}`);

describe("the Depot's patrols, walked by the guards' brain", () => {
  test("each guard walks his stops in order and round again in his own time; the gate's keeps his post; doors are shut behind, locks left alone; a quiet night stays quiet", () => {
    const { sim, thief, guards, st } = night();
    const SECONDS = 130;
    /** Per guard: the times (s) he reached each stop he was heading for, in order. */
    const reached: { stop: number; at: number }[][] = guards.map(() => []);
    const stand = guards.map(() => 0);
    const longest = guards.map(() => 0);
    const was = guards.map((g) => ({ x: g.x, y: g.y }));
    const log: Logged[] = [];
    for (let tick = 0; tick < SECONDS / TICK_DT; tick++) {
      log.push(...runTicks(sim, 1, () => new Map([[thief.id, cmd()]])));
      guards.forEach((g, i) => {
        const moved = Math.hypot(g.x - was[i]!.x, g.y - was[i]!.y);
        was[i] = { x: g.x, y: g.y };
        stand[i] = moved < 1e-4 ? stand[i]! + TICK_DT : 0;
        longest[i] = Math.max(longest[i]!, stand[i]!);
        const route = POSTS[i]!.route;
        if (!route) return;
        const stops: readonly Point[] = ROUTES[route];
        const next = reached[i]!.length % stops.length;
        if (Math.hypot(g.x - stops[next]!.x, g.y - stops[next]!.y) < 0.8) reached[i]!.push({ stop: next, at: sim.state.time });
      });
    }
    // The gate's guard never left his post.
    expect(Math.hypot(guards[0]!.x - DEPOT_SPOTS.gatePost.x, guards[0]!.y - DEPOT_SPOTS.gatePost.y)).toBeLessThan(0.05);
    // The others: whole loops, at about the planned pace (the level's windows are planned on these).
    const planned: Record<string, { loop: number; waits: number }> = { yard: { loop: 36, waits: 3 }, dock: { loop: 39, waits: 4 }, office: { loop: 33, waits: 8 }, back: { loop: 59, waits: 4 } };
    guards.forEach((g, i) => {
      const route = POSTS[i]!.route;
      if (!route) return;
      const stops = ROUTES[route];
      const firsts = reached[i]!.filter((r) => r.stop === 0).map((r) => r.at);
      const loops = firsts.slice(1).map((t, k) => t - firsts[k]!);
      const plan = planned[route]!;
      expect({ guard: g.name, route, loops: loops.length >= Math.floor(SECONDS / plan.loop) - 1 }).toEqual({ guard: g.name, route, loops: true });
      for (const loop of loops) expect({ route, loop: Math.round(loop), near: Math.abs(loop - plan.loop) < 5 }).toEqual({ route, loop: Math.round(loop), near: true });
      // In order: the stops he reached count up through the route, again and again.
      expect(reached[i]!.map((r) => r.stop)).toEqual(reached[i]!.map((_, k) => k % stops.length));
      // Never stuck: he stands no longer than his longest wait (and the moment a door takes).
      expect({ route, longest: longest[i]! <= plan.waits + 1.5 }).toEqual({ route, longest: true });
    });
    // Loops of different lengths: the patrols drift against each other, so the windows move.
    const times = Object.values(planned).map((p) => p.loop);
    expect(new Set(times).size).toBe(times.length);
    // Doors: only the two on their routes, each shut again after it was opened; the three locks still locked.
    const opened = of(log, "door").filter((e) => e.what === "open");
    const shut = of(log, "door").filter((e) => e.what === "shut");
    const tiles = new Set(opened.map((e) => `${Math.floor(e.x)},${Math.floor(e.y)}`));
    expect([...tiles].sort()).toEqual([DOORS.warehouseEast, DOORS.corridor].map((d) => `${d.tx},${d.ty}`).sort());
    expect(opened.length).toBeGreaterThanOrEqual(8);
    expect(opened.length - shut.length).toBeLessThanOrEqual(1);
    const doors = sim.world.all(DOOR);
    for (const d of [DOORS.safeRoom, DOORS.backGate, DOORS.back]) expect(doors.find((e) => e.tx === d.tx && e.ty === d.ty)).toMatchObject({ locked: true, open: false });
    // Nobody saw or heard anything worth a look: no alert, no suspicion, stealth.
    expect(alerts(sim, log)).toEqual([]);
    expect(st).toMatchObject({ phase: HEIST_PHASE.Stealth, alarms: 0, seen: 0, suspicions: [] });
    expect(guards.map((g) => g.alert)).toEqual(guards.map(() => 0));
  }, 60_000);
});

describe("the Depot can be won clean against the guards' brain", () => {
  test("a thief who watches the patrols: the gap, the warehouse, behind the lobby guard, the two offices, the safe, the back door and the back gate — three stars, never noticed", () => {
    const { sim, thief, guards, st } = night();
    const [, yard, dock, office, back] = guards as [Soldier, Soldier, Soldier, Soldier, Soldier];
    const log: Logged[] = [];
    const over = (): boolean => st.result !== HEIST_RESULT.Playing;
    const step = (c: Command): void => void log.push(...runTicks(sim, 1, () => new Map([[thief.id, c]])));
    const idle = (seconds: number): void => {
      for (let i = 0; i < seconds / TICK_DT && !over(); i++) step(cmd({ aimAngle: thief.aim }));
    };
    /** Stand and watch until `seen` holds (at most `most` s: then the run has failed, and says where). */
    const watch = (what: string, seen: () => boolean, most = 400): void => {
      const from = sim.state.time;
      while (!seen() && !over()) {
        if (sim.state.time - from > most) throw new Error(`waited ${most} s for "${what}" at ${thief.x.toFixed(1)}, ${thief.y.toFixed(1)}`);
        step(cmd({ aimAngle: thief.aim }));
      }
    };
    /** Walk through `points` — quietly: the walk key held — or run. */
    const go = (points: readonly Point[], quiet = true): void => {
      for (const p of points) {
        for (let i = 0; Math.hypot(p.x - thief.x, p.y - thief.y) > 0.1 && !over(); i++) {
          if (i > 30 / TICK_DT) throw new Error(`stuck on the way to ${p.x}, ${p.y} at ${thief.x.toFixed(2)}, ${thief.y.toFixed(2)}`);
          const dx = p.x - thief.x;
          const dy = p.y - thief.y;
          const d = Math.hypot(dx, dy);
          const k = Math.min(1, d / 0.5);
          step(cmd({ moveX: (dx / d) * k, moveY: (dy / d) * k, aimAngle: Math.atan2(dy, dx), buttons: quiet ? BUTTON.Walk : 0 }));
        }
      }
    };
    /** E, facing `aim`: a door opened before him, or shut behind him (its leaf swings home as he walks on). */
    const press = (aim: number): void => {
      step(cmd({ aimAngle: aim, buttons: BUTTON.Use }));
      step(cmd({ aimAngle: aim }));
    };
    const shut = press;
    const hold = (seconds: number, aim: number): void => {
      for (let i = 0; i < seconds / TICK_DT && !over(); i++) step(cmd({ aimAngle: aim, buttons: BUTTON.Use }));
      step(cmd({ aimAngle: aim }));
    };

    // What a watcher reads of the patrols.
    const backClearOfFence = (): boolean => back.x > 22 || (back.y > 24 && back.x > 9);
    const dockOutside = (): boolean => dock.y > 23.6 && dock.x < 27.5;
    const dockInsideWest = (): boolean => dock.x < 20 && dock.x > 7 && dock.y < 23.6;
    const backFarFromPassage = (): boolean => back.x < 14 || (back.y < 9 && back.x > 45);
    const yardNotLookingUpThePassage = (): boolean => yard.x > 38.3 || yard.y > 27;
    const officeWalksWest = (from: number, to: number): boolean => office.y < 12.2 && office.x > from && office.x < to && office.vx < -0.5;
    const officeAtPost = (): boolean => Math.hypot(office.x - DEPOT_SPOTS.lobbyPost.x, office.y - DEPOT_SPOTS.lobbyPost.y) < 0.45 && Math.hypot(office.vx, office.vy) < 0.1 && Math.abs(office.aim - SOUTH) < 0.35;
    const officeAtCorridorEnd = (): boolean => office.x > 55 && office.y < 12.2;
    const backAwayFromOfficeBack = (): boolean => (back.y < 9 && back.x < 40 && back.vx < -0.5) || (back.y < 9.5 && back.x < 14) || (back.x < 8 && back.y < 18);

    // Round to the alley. In by the gap once the back guard is clear of the fence, to the warehouse's west door; in
    // when the dock guard has walked out onto the apron — and back out to the alley if the back guard comes round first.
    go([{ x: 2.5, y: 43.5 }, { x: 2.5, y: 23.5 }], false);
    for (let inside = false; !inside && !over(); ) {
      watch("the back guard is clear of the fence", backClearOfFence);
      go([{ x: 2.5, y: 21.5 }, { x: 5.9, y: 21.5 }, { x: 6.2, y: 14.5 }]);
      while (backClearOfFence() && !dockOutside() && !over()) step(cmd({ aimAngle: thief.aim }));
      inside = backClearOfFence();
      if (!inside) go([{ x: 5.9, y: 21.5 }, { x: 2.5, y: 21.5 }, { x: 2.5, y: 23.5 }]);
    }
    press(EAST);
    go([{ x: 8.7, y: 14.5 }]);
    shut(WEST);
    // Along the cross aisle's dark side to the east aisle. There: wait for the dock guard to come in and go west, the
    // passage to be nobody's, and the lobby guard on his way back to his post — then the east door and the walkway.
    go([{ x: 9.5, y: 16.4 }, { x: 24.6, y: 16.4 }, { x: 25, y: 18.8 }]);
    for (let out = false; !out && !over(); ) {
      watch("the walkway is nobody's and the lobby guard has turned back for the lobby", () => dockInsideWest() && backFarFromPassage() && yardNotLookingUpThePassage() && officeWalksWest(47, 56), 900);
      go([{ x: 25.4, y: 12.2 }, { x: 26.2, y: 11.5 }]);
      out = dockInsideWest() || dockOutside();
      if (!out) go([{ x: 25.4, y: 12.2 }, { x: 25, y: 18.8 }]);
    }
    press(EAST);
    go([{ x: 28.8, y: 11.5 }]);
    shut(WEST);
    go([{ x: 33.2, y: 11.5 }]);
    watch("the lobby guard is at his post, facing the front door", officeAtPost, 30);
    // Behind his back: the west door, the lobby's north wall, the corridor's door, the first office — each door shut
    // again —, then through the door between the offices into the dark one.
    press(EAST);
    go([{ x: 35.8, y: 11.5 }]);
    shut(WEST);
    go([{ x: 39.2, y: 11.5 }]);
    press(EAST);
    go([{ x: 41.8, y: 11.5 }]);
    shut(WEST);
    go([{ x: 43.5, y: 11.3 }]);
    press(SOUTH);
    go([{ x: 43.5, y: 13.7 }]);
    shut(NORTH);
    go([{ x: 46.2, y: 15.5 }]);
    press(EAST);
    go([{ x: 48.7, y: 15.5 }]);
    shut(WEST);
    go([{ x: 50.5, y: 14.3 }]);
    // When he has been to the corridor's end and is on his way back: the corridor, the safe room's lock, the safe.
    watch("the lobby guard came to the corridor's end", officeAtCorridorEnd, 80);
    watch("the lobby guard is leaving the corridor", () => officeWalksWest(41, 44.5), 80);
    go([{ x: 50.5, y: 13.5 }]);
    press(NORTH);
    go([{ x: 50.5, y: 11.3 }]);
    shut(SOUTH);
    go([{ x: 55.5, y: 11.2 }]);
    hold(4.2, SOUTH);
    go([{ x: 55.5, y: 13.7 }]);
    shut(NORTH);
    go([DEPOT_SPOTS.atSafe]);
    hold(8.2, EAST);
    press(EAST);
    expect(st.loot).toBe(1);
    // Out in two rounds of his, the bag slowing every step. The first, when he is leaving the corridor: back to the
    // dark office. The next, when the back guard is also walking away from the office's back: the back door's lock,
    // the back strip, the back gate's lock, the lot.
    watch("the lobby guard came to the corridor's end", officeAtCorridorEnd, 80);
    watch("the lobby guard is leaving the corridor", () => officeWalksWest(41, 44.5), 80);
    go([{ x: 55.5, y: 13.7 }]);
    press(NORTH);
    go([{ x: 55.5, y: 11.2 }]);
    shut(SOUTH);
    go([{ x: 50.5, y: 11.3 }]);
    press(SOUTH);
    go([{ x: 50.5, y: 13.7 }]);
    shut(NORTH);
    for (let clear = false; !clear && !over(); ) {
      watch("the lobby guard came to the corridor's end", officeAtCorridorEnd, 80);
      watch("the lobby guard is leaving the corridor", () => officeWalksWest(41, 44.5), 80);
      clear = backAwayFromOfficeBack();
    }
    press(NORTH);
    go([{ x: 50.5, y: 11.3 }]);
    shut(SOUTH);
    go([{ x: 44.5, y: 10.9 }, { x: 44.5, y: 10.5 }]);
    hold(3.2, NORTH);
    go([{ x: 44.5, y: 8.3 }]);
    shut(SOUTH);
    go([{ x: 46, y: 6.5 }, { x: 53.2, y: 6.5 }]);
    hold(4.2, EAST);
    go([{ x: 55.7, y: 6.5 }]);
    shut(WEST);
    go([DEPOT_SPOTS.wayOut]);

    expect(of(log, "heist").map((e) => e.what)).toEqual(["safe", "loot", "won"]);
    expect(st).toMatchObject({ result: HEIST_RESULT.Won, winner: thief.id, loot: 1, alarms: 0, seen: 0, stars: 3, phase: HEIST_PHASE.Stealth, suspicions: [] });
    // Not once did a guard so much as wonder.
    expect(alerts(sim, log)).toEqual([]);
    // He picked the three locks, and left every door as he found it: shut.
    expect(of(log, "door").filter((e) => e.what === "unlock" && e.soldierId === thief.id).length).toBe(3);
    expect(sim.world.all(DOOR).filter((d) => d.open).map((d) => [d.tx, d.ty])).toEqual([]);
  }, 60_000);
});
