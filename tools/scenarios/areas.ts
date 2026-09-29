/**
 * The areas' scenarios (foundation P5; the playtest round's walls, ROADMAP
 * Phase 0b):
 *
 *  - `areas-walls`: smoke and blasts stay out of walls, on Dust Valley's walled
 *    lanes (a lane y 39–40 between the 2.2 m wall of row 38 and the walls of
 *    rows 41–42, the open strip y 35–37 north of it): a cloud right against
 *    the wall — its disc reaches over it into the strip, its smoke must not —
 *    at golden hour and at night (flashlights through it), the fog of war's
 *    eye row against the sim's line of sight from the lane and from the
 *    strip, the GPU's smoke rows against the CPU's; then an HE going off
 *    against the same wall: no fire, smoke or dust past it.
 */
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, js, warmUp } from "./effects-kit";
import { gpuSightCheck } from "./feedback-kit";
import { frameAt, put, stage } from "./signature-kit";
import { compareSmokeRows } from "./smoke-lights";

/** The lane's wall (row 38: its south face at y 39) and the cloud against it. */
const WALL_FACE = 39;
const CLOUD = { x: 37.5, y: 39.35 } as const;
/** Where the stills look from: the lane, the wall and the strip north of it. */
const VIEW: [number, number, number] = [37.5, 38.2, 13];

/**
 * A blast's particles (lit: puff, slab, smoke, brick, fire; glow: glow, spark, ring, flame) in the strip north of the
 * wall (y < 38), x 33–42, below the wall's top: what a blast against the wall left past it (the world's dust motes
 * and moths are other kinds).
 */
const PAST_WALL = `(() => { const g = __echo.game; let n = 0;
  const kinds = [new Set([0, 5, 7, 8, 11]), new Set([0, 1, 2, 6])];
  [g.lit, g.glow].forEach((pool, k) => { for (let i = 0; i < pool.count; i++) { const p = pool.peek(i);
    if (p && kinds[k].has(Math.floor(p.kind)) && p.y < 38 && p.x > 33 && p.x < 42 && p.z < 2.2) n++; } });
  return n; })()`;

/** The sim's smoke over a point, and the flood's say there. */
const smokeAt = (x: number, y: number): string =>
  `(() => { const c = __echo.game.sim.world.sightBlockers()[0]; if (!c) return null; const f = c.flood;
    const i = Math.floor(${x}) - f.x0, j = Math.floor(${y}) - f.y0;
    return i >= 0 && j >= 0 && i < f.w && j < f.h ? ((f.rows[j] >> i) & 1) === 1 : false; })()`;

export const AREAS_SCENARIOS: Scenarios = {
  async "areas-walls"(page, snap) {
    await reopen(page, "map=dust-valley");
    const [me] = await stage(page, { time: "golden", ai: false, fog: false, god: true });
    await put(page, me!, 31.4, 39.6, 0);
    await run(page, `(() => { const a = __echo.ext.areas; a.clear(); a.add(${js({ ...CLOUD, age: 5, duration: 600 })}); })()`);
    await hold(page, 0.2);
    await warmUp(page);
    const past = await run(page, smokeAt(CLOUD.x, 37.5));
    const lane = await run(page, smokeAt(CLOUD.x, WALL_FACE + 0.5));
    console.log(`[walls] the cloud floods the lane: ${lane}, the strip past the wall: ${past}`);
    if (past !== false || lane !== true) fail("the cloud's flood crosses the wall, or leaves its own lane");
    await frameAt(page, snap, "smoke-wall-golden", VIEW);
    await frameAt(page, snap, "smoke-wall-golden-wide", [VIEW[0], VIEW[1], 22]);
    // Sight: from the lane (the cloud hides the lane beyond it) and from the strip past the wall (nothing hidden there).
    await run(page, `(() => { Object.assign(__echo.game.settings, { fogOfWar: true }); __echo.game.applySettings(); })()`);
    // A tick for the fog of war to take the eye (Visibility follows the local soldier as the game advances).
    await hold(page, 0.05);
    await gpuSightCheck(page, "from the lane", [32, 35, 43, 41]);
    await put(page, me!, 33.2, 36.5, 0);
    await hold(page, 0.1);
    const clear = await run(page, `__echo.game.visibility.canSee(41.5, 36.5)`);
    console.log(`[walls] from the strip past the wall, across the cloud's disc: sees (41.5, 36.5): ${clear}`);
    if (clear !== true) fail("the cloud past the wall hides the strip");
    await gpuSightCheck(page, "from the strip past the wall", [32, 35, 43, 41]);
    await frameAt(page, snap, "smoke-wall-golden-fog", VIEW);
    // Night: the lane lit by flashlights, one shining through the cloud, one along the strip past the wall.
    await run(page, `(() => { Object.assign(__echo.game.settings, { fogOfWar: false }); __echo.game.applySettings(); __echo.timeOfDay("night"); })()`);
    await put(page, me!, 31.4, 39.6, 0);
    const other = (await run(page, `__echo.game.sim.addSoldier({ name: "Hawk", team: 0, isBot: true }).id`)) as number;
    await put(page, other, 32.6, 36.4, 0);
    await run(page, `(() => { for (const s of __echo.game.sim.state.soldiers) s.flashlight = true; })()`);
    await hold(page, 0.2);
    await warmUp(page);
    await frameAt(page, snap, "smoke-wall-night", VIEW);
    await compareSmokeRows(page, "night by the wall");
    // An HE against the same wall: nothing past it.
    await run(page, `(() => { __echo.ext.areas.clear(); for (const s of __echo.game.sim.state.soldiers) s.flashlight = false; __echo.timeOfDay("golden"); })()`);
    await hold(page, 0.3);
    await warmUp(page);
    for (const time of ["golden", "night"] as const) {
      await run(page, `__echo.timeOfDay(${js(time)})`);
      await hold(page, 2.5);
      const before = (await run(page, PAST_WALL)) as number;
      await run(page, `__echo.ext.areas.blast(${CLOUD.x}, ${WALL_FACE + 0.25})`);
      const shots: [string, number][] = [["0", 2 / 64], ["1", 0.2], ["2", 0.8], ["3", 2]];
      let worst = 0;
      for (const [label, dt] of shots) {
        await hold(page, dt);
        worst = Math.max(worst, ((await run(page, PAST_WALL)) as number) - before);
        await frameAt(page, snap, `he-wall-${time}-${label}`, VIEW);
      }
      console.log(`[walls] an HE against the wall at ${time}: at most ${worst} of its particles past it (${before} of those kinds there before)`);
      if (worst > 0) fail(`the HE at ${time} left ${worst} particles past the wall`);
    }
  },
};
