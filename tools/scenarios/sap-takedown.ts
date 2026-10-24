/**
 * Heist's takedowns (content/sap.ts; tools/shot.ts — stills on Dust Yard by day, each with what the sim says of it):
 *
 *   sap-behind    the player, the sap in hand, a step behind Viper, who faces away: the hint says "Hold [E] Take
 *                 down Viper" (the HUD shown)
 *   sap-out       Fire held: Viper slumps out cold, the player over him
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, js, recruit, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** Button bits (sim/command.ts BUTTON). */
const FIRE = 1 << 0;

function check(ok: boolean, label: string): void {
  console.log(`[sap-takedown] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

/** What soldier `id` holds and suffers. */
const facts = (page: Page, id: number) =>
  get<{ hand: string | null; statuses: string[]; busy: string | null }>(
    page,
    `(() => { const s = __scrim.game.sim.soldier(${id}); const h = s.items.find((i) => i.uid === s.hand);
      return { hand: h ? h.def : null, statuses: s.status.map((x) => x.id), busy: s.busy ? s.busy.what : null }; })()`,
  );

export const SAP_TAKEDOWN_SCENARIOS: Scenarios = {
  async "sap-takedown"(page, snap: Snap) {
    const [me] = (await stage(page, { time: "noon", keepBots: 0, ai: false, god: true })) as [number];
    const viper = await recruit(page, 1, "Viper");
    // Viper faces east, away from the player a step behind him.
    await run(page, `(() => { const g = __scrim.game; __scrim.teleport(23.4, 19.5, ${viper}); g.puppets.set(${viper}, { aimAngle: 0, buttons: 0 }); })()`);
    await run(page, `(() => { __scrim.teleport(22.5, 19.5); __scrim.setAim(30, 19.5); })()`);
    await run(page, `__scrim.game.sim.give(${me}, "sap")`);
    await hud(page, false);
    await hold(page, 3);
    await run(page, `(() => { const g = __scrim.game; for (const s of g.authority.state.soldiers) s.spawnGuard = 0; })()`);
    await warmUp(page);
    await hold(page, 0.5, { buttons: 0 });
    const ready = await facts(page, me);
    console.log(`[sap-takedown] ready: ${js(ready)}`);
    check(ready.hand === "sap", "the sap is in hand");
    await hud(page, true);
    await frameAt(page, snap, "sap-behind", [23, 19.5, 2.6]);
    await hud(page, false);

    await hold(page, 1.1, { buttons: FIRE });
    await hold(page, 1.2, { buttons: 0 });
    const down = await facts(page, viper);
    console.log(`[sap-takedown] Viper: ${js(down)}`);
    check(down.statuses.includes("out"), "Viper is out cold");
    await frameAt(page, snap, "sap-out", [23, 19.5, 2.6]);
  },
};
