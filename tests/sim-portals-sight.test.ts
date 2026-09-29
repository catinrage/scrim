/**
 * Sight through a linked pair (sim/portals/sight.ts): the eye in front of one
 * end, seeing its window, sees what the other end sees inside its window — a
 * point, a soldier eye to eye — and nothing beyond it, behind its face, or
 * with the near window out of sight; the client's fog of war
 * (client/visibility.ts), team sight (the radar) and the bots all follow it.
 *
 * Here blue is on W1's north face (the line y 4, facing −y) and orange on
 * W2's west face (x 24, facing −x): an eye north of W1 cannot see the yard's
 * east side, W1 is in the way.
 */
import { describe, expect, test } from "bun:test";
import { visibleEnemy } from "../src/sim/bot-senses";
import { apparent, inWindow, seenThrough } from "../src/sim/portals/sight";
import { links } from "../src/sim/portals/transit";
import type { PortalEntity } from "../src/sim/portals/types";
import { Sim } from "../src/sim/sim";
import { EYE_HEIGHT } from "../src/sim/types";
import { teamSees } from "../src/sim/team-sight";
import { Visibility } from "../src/client/visibility";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { openPortal, PORTAL_YARD } from "./portal-fixtures";
import { addAt, runTicks } from "./sim-fixtures";

const S = Math.PI / 2;
const W = Math.PI;

const yard = (): Sim => new Sim(PORTAL_YARD, { seed: 3, rules: { botsAi: false } });

/** Blue on W1's north face at x 8, orange on W2's west face at y 11: `owner`'s pair. */
const pair = (sim: Sim, owner: number): [PortalEntity, PortalEntity] => [openPortal(sim, owner, 0, 8, 4, 0, -1, 4, 12), openPortal(sim, owner, 1, 24, 11, -1, 0, 8, 15)];

describe("the window's rule", () => {
  test("a point inside the far end's window is seen from in front of the near end, nothing outside it", () => {
    const sim = yard();
    const [a, b] = pair(sim, 1);
    const pairs = links(sim.world);
    // Orange's window: 3.2 m out (−x from x 24), 1.9 m either side of y 11.
    expect(inWindow(b, 22, 11)).toBe(true);
    expect(inWindow(b, 20.5, 11)).toBe(false);
    expect(inWindow(b, 23, 12.95)).toBe(false);
    expect(inWindow(b, 24.5, 11)).toBe(false);
    const see = (ex: number, ey: number, x: number, y: number, z = 1) => seenThrough(sim.map, sim.world.sightBlockers(), pairs, ex, ey, EYE_HEIGHT, x, y, z, 48)?.from.id ?? -1;
    // North of W1, looking at blue's window: the floor by orange.
    expect(see(8, 2, 22, 11)).toBe(a.id);
    expect(see(8, 2, 22.5, 11, 0)).toBe(a.id);
    // Beside orange's window, or behind its wall: nothing.
    expect(see(8, 2, 22, 13.4)).toBe(-1);
    expect(see(8, 2, 25, 11)).toBe(-1);
    // South of W1 the eye is behind blue: its window is not in front of it.
    expect(see(8, 7, 22, 11)).toBe(-1);
    // And the other way: in front of orange, what blue sees in its window.
    expect(see(20, 11, 8, 2.5)).toBe(b.id);
  });

  test("the near window must be in sight: a wall between the eye and it hides it", () => {
    const sim = yard();
    pair(sim, 1);
    const pairs = links(sim.world);
    // From the far west of row 1 the eye sees blue's spot; from below the border's corner… a lone portal shows nothing.
    expect(seenThrough(sim.map, sim.world.sightBlockers(), pairs, 2, 1.5, EYE_HEIGHT, 22, 11, 1, 48)).not.toBeNull();
    expect(seenThrough(sim.map, sim.world.sightBlockers(), pairs, 2, 1.5, EYE_HEIGHT, 22, 11, 1, 3)).toBeNull();
    const lone = yard();
    openPortal(lone, 1, 0, 8, 4, 0, -1, 4, 12);
    expect(links(lone.world)).toEqual([]);
  });
});

describe("who sees through it", () => {
  test("the player's fog of war: an enemy standing in the far window is seen, one beside it is not", () => {
    const sim = yard();
    const me = addAt(sim, 8, 2, { aim: S, team: 0 });
    const near = addAt(sim, 22.5, 11, { team: 1 });
    const off = addAt(sim, 22.5, 14.5, { team: 1 });
    const vis = new Visibility();
    vis.update(sim, me.id, { ...DEFAULT_SETTINGS, fogOfWar: true });
    // No portals: W1 hides both.
    expect(vis.canSeeSoldier(near.x, near.y)).toBe(false);
    expect(vis.canSeeSoldier(off.x, off.y)).toBe(false);
    pair(sim, me.id);
    vis.update(sim, me.id, { ...DEFAULT_SETTINGS, fogOfWar: true });
    expect(vis.canSeeSoldier(near.x, near.y)).toBe(true);
    expect(vis.canSeeSoldier(off.x, off.y)).toBe(false);
    // Its muzzle flash at chest height, and the floor it stands on, too.
    expect(vis.canSee(near.x, near.y, 1.2)).toBe(true);
    expect(vis.canSee(near.x, near.y, 0)).toBe(true);
  });

  test("team sight (the radar): a teammate looking at blue's window spots the enemy by orange", () => {
    const sim = yard();
    const me = addAt(sim, 8, 2, { aim: S, team: 0 });
    const enemy = addAt(sim, 22.5, 11, { team: 1, aim: W });
    runTicks(sim, 1);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(false);
    pair(sim, me.id);
    runTicks(sim, 1);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(true);
  });

  test("a bot sees an enemy through the pair where he appears: behind the near end, where a round aimed goes through", () => {
    const sim = yard();
    const bot = addAt(sim, 2.5, 2, { aim: 0.3, team: 0, isBot: true });
    const enemy = addAt(sim, 22.5, 11, { team: 1, aim: W });
    expect(visibleEnemy(sim, bot)).toBeNull();
    pair(sim, bot.id);
    const seen = visibleEnemy(sim, bot)!;
    expect(seen.id).toBe(enemy.id);
    const at = apparent(links(sim.world)[0]!, enemy.x, enemy.y, { x: 0, y: 0 });
    expect(seen.x).toBeCloseTo(at.x, 9);
    expect(seen.y).toBeCloseTo(at.y, 9);
    // 1.5 m out from orange is 1.5 m behind blue's face (south of the line y 4).
    expect(at.x).toBeCloseTo(8, 9);
    expect(at.y).toBeCloseTo(5.5, 9);
    // The enemy itself is not moved.
    expect(enemy.x).toBe(22.5);
    // Facing away from the window (it is 5.8 m off: too far to sense behind it), it sees nothing.
    bot.aim = W;
    expect(visibleEnemy(sim, bot)).toBeNull();
  });
});
