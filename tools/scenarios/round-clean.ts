/**
 * A new round finds the world clean (sim/round-reset.ts, client/round-clean.ts): two stills of one place on Dust
 * Strike, the camera pinned there.
 *
 *   1-messy: the end of a round — the defending side blown up where it stood: bodies, blood, scorches, the shots' marks
 *   2-clean: the next round's freeze, the same place: nothing of it left, everyone on its feet at the spawns
 *
 * Each still is checked in numbers too: the bodies the soldiers system keeps, the marks waiting, the blood spreading.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, js, stepUntil } from "./effects-kit";
import { frameAt, stage } from "./signature-kit";
import { settle } from "./ui-kit";

function check(ok: boolean, label: string): void {
  console.log(`[round-clean] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;
const ST = "__scrim.game.sim.state.mode.state";

/** What the client keeps of the round: the bodies left lying, the marks waiting to be drawn, the blood spreading. */
interface Kept {
  corpses: number;
  pending: number;
  bleeding: number;
  lit: number;
}
const kept = (page: Page) =>
  get<Kept>(
    page,
    `(() => { const fx = __scrim.ext.effects.stats(); return { corpses: __scrim.ext.soldier.corpses(), pending: fx.decals.pending + fx.decals.hidden, bleeding: fx.bleeding.bleeding + fx.bleeding.spreading, lit: fx.lit }; })()`,
  );

/** Step the match on until `cond` (page JS), at most `seconds` of it, a slice at a time. */
async function playUntil(page: Page, cond: string, seconds: number): Promise<void> {
  let t = 0;
  while (t < seconds) {
    t += await stepUntil(page, cond, Math.min(20, seconds - t));
    if (await run(page, `!!(${cond})`)) return;
  }
  fail(`"${cond}" was not reached in ${seconds} s of the match`);
}

export const ROUND_CLEAN_SCENARIOS: Scenarios = {
  async "round-clean"(page, snap) {
    await reopen(page, "mode=strike&map=dust-strike");
    // Golden hour, the bots still (nobody walks out of the frame), no fog: every mark in view is drawn.
    await stage(page, { time: "golden", ai: false, keepBots: 9, fog: false, god: false });
    await playUntil(page, `${ST}.phase === "live"`, 25);
    // The side the player is not on, blown up where it stands at its spawns, a few shots into the ground among them.
    const at = await get<number[]>(
      page,
      `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); const them = g.sim.state.soldiers.filter((s) => s.team !== me.team);
        const x = them.reduce((a, s) => a + s.x, 0) / them.length; const y = them.reduce((a, s) => a + s.y, 0) / them.length;
        for (const s of them) for (let i = 0; i < 6 && s.alive; i++) __scrim.ext.areas.blast(s.x + 0.4, s.y - 0.3, "he", 0.6);
        return [x, y]; })()`,
    );
    await hold(page, 1.2);
    const frame: [number, number, number] = [at[0]!, at[1]!, 16];
    const messy = await kept(page);
    console.log(`[round-clean] messy: ${js(messy)} at ${js(at.map((v) => Math.round(v * 10) / 10))}`);
    check((await get<string>(page, `${ST}.phase`)) === "over", "the round is over: the other side is down");
    check(messy.pending > 0 || messy.bleeding > 0, `the round left marks: blood, scorches (${js(messy)})`);
    await run(page, "__scrim.game.render()");
    await settle(page);
    await frameAt(page, snap, "1-messy", frame);
    // On to the next round's freeze, a moment into it.
    await playUntil(page, `${ST}.phase === "freeze" && ${ST}.round === 2`, 20);
    await hold(page, 0.5);
    const clean = await kept(page);
    console.log(`[round-clean] clean: ${js(clean)}`);
    check(clean.corpses === 0 && clean.pending === 0 && clean.bleeding === 0, `the next freeze keeps nothing of the round before (${js(clean)})`);
    await run(page, "__scrim.game.render()");
    await settle(page);
    await frameAt(page, snap, "2-clean", frame);
  },
};
