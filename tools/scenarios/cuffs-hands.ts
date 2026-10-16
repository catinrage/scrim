/**
 * The owner's asks of 2026-10-16 (tools/shot.ts; stills on Dust Yard by day, each with what the sim says of it):
 *
 *   hands-up-idle   holstered, J: the player stands with both empty hands high (`hands-up-idle`)
 *   hands-up-walk   the same, walking east — a walk at most (`hands-up-walk`)
 *   cuffed-behind   Viper comes up behind the player, the cuffs in hand, and holds E: the player's HUD says "Being
 *                   cuffed" with the dial (`cuffed-behind`, the HUD shown)
 *   uncuff-keys     the player kneels cuffed; Ada, a teammate, kneels at his wrists with her keys (`uncuff-keys`), and
 *                   he stands up free
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, js, recruit, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** Button bits (sim/command.ts BUTTON). */
const USE = 1 << 3;
const HOLSTER = 1 << 14;
const HANDS_UP = 1 << 17;

function check(ok: boolean, label: string): void {
  console.log(`[cuffs-hands] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

/** What soldier `id` holds and suffers, and where it is. */
const facts = (page: Page, id: number) =>
  get<{ x: number; y: number; hand: string | null; up: boolean; statuses: string[]; crouch: number; busy: string | null }>(
    page,
    `(() => { const s = __scrim.game.sim.soldier(${id}); const h = s.items.find((i) => i.uid === s.hand);
      return { x: s.x, y: s.y, hand: h ? h.def : null, up: s.handsUp, statuses: s.status.map((x) => x.id + ":" + Math.round(x.amount * 100) / 100), crouch: s.crouch, busy: s.busy ? s.busy.what : null }; })()`,
  );

/** Soldier `id` to (x, y), driven to face `aim` and press `buttons` from now on. */
const puppet = (page: Page, id: number, x: number, y: number, aim: number, buttons = 0): Promise<unknown> =>
  run(page, `(() => { const g = __scrim.game; __scrim.teleport(${x}, ${y}, ${id}); g.puppets.set(${id}, { aimAngle: ${aim}, buttons: ${buttons} }); })()`);

const give = (page: Page, id: number, item: string): Promise<unknown> => run(page, `__scrim.game.sim.give(${id}, ${js(item)})`);

export const CUFFS_HANDS_SCENARIOS: Scenarios = {
  async "cuffs-hands"(page, snap: Snap) {
    const [me] = (await stage(page, { time: "noon", keepBots: 0, ai: false, god: true })) as [number];
    const ada = await recruit(page, 0, "Ada");
    const viper = await recruit(page, 1, "Viper");
    await puppet(page, ada, 30, 22.5, Math.PI);
    await puppet(page, viper, 30, 16.5, Math.PI);
    await run(page, `(() => { __scrim.teleport(22.5, 19.5); __scrim.setAim(30, 19.5); })()`);
    await hud(page, false);
    await hold(page, 4);
    await run(page, `(() => { const g = __scrim.game; for (const s of g.authority.state.soldiers) s.spawnGuard = 0; })()`);
    await warmUp(page);

    // Holstered (0), then J: both hands high.
    await hold(page, 1 / 64, { buttons: HOLSTER });
    await hold(page, 0.3, { buttons: 0 });
    await hold(page, 1 / 64, { buttons: HANDS_UP });
    await hold(page, 0.8, { buttons: 0 });
    const up = await facts(page, me);
    console.log(`[cuffs-hands] hands up: ${js(up)}`);
    check(up.up && up.hand === null, "holstered, J puts the hands up");
    await frameAt(page, snap, "hands-up-idle", [22.5, 19.5, 2.4]);

    // Walking east with them up.
    await hold(page, 0.7, { moveX: 1 });
    await run(page, `void (__scrim.game.forced = { moveX: 1 })`);
    const walking = await facts(page, me);
    console.log(`[cuffs-hands] walking: ${js(walking)}`);
    check(walking.up, "the hands stay up on the walk");
    await frameAt(page, snap, "hands-up-walk", [walking.x, walking.y, 2.6]);
    await run(page, `void (__scrim.game.forced = null)`);
    await hold(page, 0.5, { buttons: 0 });
    await hold(page, 1 / 64, { buttons: HANDS_UP });
    await hold(page, 0.4, { buttons: 0 });

    // Viper behind the player, the cuffs in hand, E held: the player's HUD sees it coming.
    await run(page, `(() => { __scrim.teleport(22.5, 19.5); __scrim.setAim(30, 19.5); })()`);
    await hold(page, 0.4, { buttons: 0 });
    await give(page, viper, "cuffs");
    await puppet(page, viper, 21.65, 19.62, 0);
    await hold(page, 0.4, { buttons: 0 });
    await run(page, `void __scrim.game.puppets.set(${viper}, { aimAngle: 0, buttons: ${USE} })`);
    await hold(page, 1.0, { buttons: 0 });
    const going = await facts(page, me);
    console.log(`[cuffs-hands] being cuffed: ${js(going)}, Viper ${js(await facts(page, viper))}`);
    check(going.statuses.some((s) => s.startsWith("seized")), "the player bears 'seized' as the cuffs go on");
    await hud(page, true);
    await frameAt(page, snap, "cuffed-behind", [22.1, 19.55, 3.0]);
    await hud(page, false);
    await hold(page, 1.3, { buttons: 0 });
    const caught = await facts(page, me);
    console.log(`[cuffs-hands] caught: ${js(caught)}`);
    check(caught.statuses.some((s) => s.startsWith("cuffed")), "the player is cuffed from behind");
    await puppet(page, viper, 30, 16.5, Math.PI);

    // Ada with her keys, at his wrists: E held a second.
    await give(page, ada, "keys");
    await puppet(page, ada, 21.75, 19.85, Math.atan2(19.5 - 19.85, 22.5 - 21.75));
    await hold(page, 0.6, { buttons: 0 });
    await run(page, `void __scrim.game.puppets.set(${ada}, { aimAngle: ${Math.atan2(19.5 - 19.85, 22.5 - 21.75)}, buttons: ${USE} })`);
    await hold(page, 0.55, { buttons: 0 });
    const freeing = await facts(page, ada);
    console.log(`[cuffs-hands] Ada: ${js(freeing)}`);
    check(freeing.busy === "uncuff", "Ada is taking the cuffs off");
    await frameAt(page, snap, "uncuff-keys", [22.15, 19.65, 2.6]);
    await hold(page, 0.8, { buttons: 0 });
    const free = await facts(page, me);
    console.log(`[cuffs-hands] freed: ${js(free)}`);
    check(!free.statuses.some((s) => s.startsWith("cuffed")), "the player is free");
    await run(page, `void __scrim.game.puppets.delete(${ada})`);
  },
};
