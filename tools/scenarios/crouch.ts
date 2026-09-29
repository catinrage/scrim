/**
 * The crouch round (docs/tracks/crouch.md), on Dust Yard:
 *
 * - `crouch-poses`: every skin standing beside itself crouched, both teams on
 *   the courtyard's paving, at play zoom (noon, golden hour, night) and close
 *   up: the crouch must read at a glance — lower, compact, knees out.
 * - `crouch-duel`: the low wall at (18–20, 18). The player crouched just
 *   behind it, Viper standing across it: Viper sees the player (eye to eye)
 *   and his rounds come down into the wall; the player peeks (sees him) but
 *   his own crouched rounds rise into the wall; standing up, he hits Viper.
 * - `crouch-walk`: down, a crouch-walk and back up at 0.25×, close up, frame
 *   by frame.
 * - `crouch-fog`: the fog of war behind the low wall, standing then crouched:
 *   crouched, the eye is lower and the floor behind the wall is hidden
 *   further (far × eye / (eye − h)).
 *
 * Bots are puppets or stand still, so the frames are the same every run.
 */
import type { Page } from "playwright-core";
import { BUTTON } from "../../src/sim/command";
import { fail, run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { frameAt, js, put, stage } from "./signature-kit";
import { onDustYard } from "./soldier-kit";

const CROUCH = BUTTON.Crouch;
const FIRE = BUTTON.Fire;

function check(ok: boolean, label: string): void {
  console.log(`[crouch] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

/** Hold soldier `id` crouched (or standing) as a puppet, aiming at `aim`; the local player through the forced command. */
async function stance(page: Page, id: number, crouched: boolean, aim?: number): Promise<void> {
  await run(
    page,
    `(() => { const g = __echo.game; const c = { buttons: ${crouched ? CROUCH : 0}${aim === undefined ? "" : `, aimAngle: ${aim}`} };
      if (${id} === g.localId) g.forced = c; else g.puppets.set(${id}, c); })()`,
  );
}

/** Soldiers of each team, `n` a side (the player and Viper first), bots added as needed. */
async function squads(page: Page, n: number): Promise<{ raiders: number[]; force: number[] }> {
  const ids = (await run(page, `__echo.game.sim.state.soldiers.map((s) => [s.id, s.team])`)) as [number, number][];
  const raiders = ids.filter(([, t]) => t === 0).map(([id]) => id);
  const force = ids.filter(([, t]) => t === 1).map(([id]) => id);
  while (raiders.length < n) raiders.push((await run(page, `__echo.game.sim.addSoldier({ name: "R${raiders.length}", team: 0, isBot: true }).id`)) as number);
  while (force.length < n) force.push((await run(page, `__echo.game.sim.addSoldier({ name: "F${force.length}", team: 1, isBot: true }).id`)) as number);
  return { raiders, force };
}

const wear = (page: Page, id: number, skin: number): Promise<unknown> => run(page, `__echo.game.sim.setSkin(${id}, ${skin})`);

/** Where the line-up stands on the courtyard's paving: x of each soldier, y of each team's row. */
const ROW = { x0: 27.7, dx: 1.2, y: [15.7, 20.3] } as const;

export const CROUCH_SCENARIOS: Scenarios = {
  async "crouch-poses"(page, snap) {
    await onDustYard(page);
    await stage(page, { time: "noon", ai: false, keepBots: 1, god: true, fog: false });
    const { raiders, force } = await squads(page, 8);
    for (const [team, ids] of [raiders, force].entries()) {
      for (let i = 0; i < 8; i++) {
        const id = ids[i]!;
        const skin = i >> 1;
        const crouched = i % 2 === 1;
        const aim = team === 0 ? Math.PI / 2 - 0.35 : -Math.PI / 2 + 0.35;
        await wear(page, id, skin);
        await put(page, id, ROW.x0 + i * ROW.dx, ROW.y[team]!, aim, ["carbine", "carbine", "scattergun", "scattergun", "longshot", "longshot", "sidearm", "sidearm"][i]);
        await stance(page, id, crouched, aim);
      }
    }
    await run(page, `__echo.setAim(${ROW.x0 + 4}, 18)`);
    await hold(page, 0.6);
    await warmUp(page);
    const down = (await run(page, `JSON.stringify(__echo.game.sim.state.soldiers.map((s) => +s.crouch.toFixed(2)))`)) as string;
    console.log(`[crouch] crouch amounts: ${down}`);
    const mid: [number, number] = [ROW.x0 + 3.5 * ROW.dx, 18];
    for (const time of ["noon", "golden", "night"]) {
      await run(page, `__echo.timeOfDay(${js(time)})`);
      await hold(page, 0.05);
      await frameAt(page, snap, `play-zoom-${time}`, [mid[0], mid[1], 15]);
    }
    await run(page, `__echo.timeOfDay("noon")`);
    for (const team of [0, 1]) {
      for (const half of [0, 1]) {
        const x = ROW.x0 + (half * 4 + 1.5) * ROW.dx;
        await frameAt(page, snap, `close-${team === 0 ? "raiders" : "taskforce"}-${half}`, [x, ROW.y[team]!, 5]);
      }
    }
    await run(page, `__echo.camera(null)`);
    const poses = (await run(
      page,
      `JSON.stringify(__echo.game.sim.state.soldiers.slice(0, 4).map((s) => { const p = __echo.ext.soldier.pose(s.id); return { id: s.id, crouch: +s.crouch.toFixed(2), head: +p.head.z.toFixed(2), pelvis: +p.pelvis.z.toFixed(2), knee: +p.kneeL.z.toFixed(2) }; }))`,
    )) as string;
    console.log(`[crouch] poses: ${poses}`);
  },

  async "crouch-walk"(page, snap) {
    await onDustYard(page);
    const [me] = await stage(page, { time: "golden", ai: false, keepBots: 0, god: true, fog: false });
    // Open sand east of the L wall; the player faces east, the camera close over it, time at a quarter.
    await put(page, me!, 40.5, 15.5, 0);
    await run(page, `__echo.setAim(47, 15.5)`);
    await hold(page, 0.3);
    await warmUp(page);
    const shot = async (label: string): Promise<void> => {
      const p = (await run(page, `__echo.soldier()`)) as { x: number; y: number };
      await run(page, `__echo.camera(${js({ x: p.x, y: p.y, viewHeight: 3.4 })}); __echo.game.render()`);
      await snap(label);
    };
    await shot("standing");
    // Down: every 1/64 s of game time through the transition (0.18 s), then settled.
    for (let i = 0; i < 4; i++) {
      await hold(page, 0.05, { buttons: CROUCH });
      await shot(`going-down-${i}`);
    }
    await hold(page, 0.5, { buttons: CROUCH });
    await shot("kneeling");
    // A crouch-walk east, then north-east, frame by frame.
    for (let i = 0; i < 10; i++) {
      await hold(page, 0.07, { buttons: CROUCH, moveX: i < 6 ? 1 : 0.7, moveY: i < 6 ? 0 : -0.7 });
      await shot(`crouch-walk-${String(i).padStart(2, "0")}`);
    }
    const walked = (await run(page, `JSON.stringify((({ vx, vy, crouch }) => ({ speed: +Math.hypot(vx, vy).toFixed(2), crouch }))(__echo.soldier()))`)) as string;
    console.log(`[crouch] crouch-walking: ${walked}`);
    check((JSON.parse(walked) as { speed: number }).speed < 1.8, `crouch-walking is slow (${walked})`);
    // Stop, and back up.
    await hold(page, 0.5, { buttons: CROUCH });
    await shot("kneeling-again");
    for (let i = 0; i < 4; i++) {
      await hold(page, 0.05);
      await shot(`standing-up-${i}`);
    }
    await hold(page, 0.4);
    await shot("standing-again");
    await run(page, `__echo.camera(null)`);
  },
};
