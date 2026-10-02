/**
 * The freeze grenade on Dust Yard (fog of war off, bots still, golden hour), two stills:
 *
 *   freeze-burst: a freeze grenade gone off by the south wall a moment ago — its flash fading, ice shards flung out,
 *                 crystals glinting, the ring of vapour rolling out low over feathery frost spreading from it and up
 *                 the wall's foot — a soldier frozen in a shell of ice beside it, another chilled further out
 *   freeze-thaw:  seconds later: a second grenade's soldier thawing, his shell falling away in shards, its frost
 *                 thick and sparkling under its vapour, the first frost melted back to wet ground
 *
 * FREEZE_DRY=1: the run and its log, no stills (the shaders built, the systems run: any console error fails it).
 */
import type { Page } from "playwright-core";
import { run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, put, recruit, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** A freeze grenade at rest at (x, y), thrown by soldier `by`, going off in `fuse` s. */
const drop = (page: Page, by: number, x: number, y: number, fuse: number): Promise<unknown> =>
  run(
    page,
    `(() => { const s = __scrim.game.sim.soldier(${by}); __scrim.ext.projectiles.launch({ soldierId: ${by}, def: "freeze-grenade", item: "freeze-grenade", owner: ${by}, team: s.team, x: ${x}, y: ${y}, z: 0.06, vx: 0.4, vy: -0.2, vz: 0, fuse: ${fuse}, spinRate: 3 }); })()`,
  );

/** What the areas and the statuses are doing (the run's log). */
async function logState(page: Page, label: string): Promise<void> {
  const s = await run(
    page,
    `JSON.stringify({ areas: __scrim.ext.areas.stats(), frost: __scrim.ext.areas.list().filter((a) => a.def === "frost").map((a) => ({ age: +a.age.toFixed(2), strength: +a.strength.toFixed(2) })),
      soldiers: __scrim.game.sim.state.soldiers.map((s) => ({ id: s.id, hp: s.hp, status: s.status.map((i) => i.id + ":" + i.hold.toFixed(2)).join(",") })) })`,
  );
  console.log(`[freeze] ${label}: ${s}`);
}

export const FREEZE_SCENARIOS: Scenarios = {
  async freeze(page, shoot) {
    const snap: Snap = process.env.FREEZE_DRY ? async () => {} : shoot;
    const [me] = await stage(page, { time: "golden", ai: false, fog: false, god: true });
    await hud(page, false);
    await warmUp(page);
    await put(page, me!, 31.5, 21.4, 0.5);
    const frozen = await recruit(page, 1, "Viper");
    const chilled = await recruit(page, 1, "Kestrel");
    const later = await recruit(page, 1, "Talon");
    await put(page, frozen, 36.2, 25.0, Math.PI * 1.1);
    await put(page, chilled, 32.6, 25.6, -0.3);
    await put(page, later, 40.7, 24.0, Math.PI * 0.85);
    // Past their spawn protection (it keeps a freeze off).
    await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
    await hold(page, 0.3);
    // The first: by the south wall, south of the sandbags — the frozen soldier a metre off it, the chilled one in its frost.
    await drop(page, me!, 35.0, 25.4, 0.25);
    await hold(page, 0.85);
    await logState(page, "burst");
    await frameAt(page, snap, "freeze-burst", [37.2, 24.6, 8.5]);
    // The second, by the wall east of the barrels, as the first has melted to wet ground; the still as its soldier thaws.
    await hold(page, 6.15);
    await drop(page, me!, 40.0, 24.8, 0.25);
    await hold(page, 2.35);
    await logState(page, "thaw");
    await frameAt(page, snap, "freeze-thaw", [37.6, 24.6, 8.5]);
  },
};
