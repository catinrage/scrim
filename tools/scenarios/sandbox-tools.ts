/**
 * The sandbox tools' scenarios (F1 panel):
 *
 * - `sandbox-moonlight`: the same night in Dust Yard's courtyard at 100 %,
 *   50 % and 0 % moonlight — the player's flashlight on, the floodlight's
 *   pool, one enemy standing in it (lit: seen at any moonlight) and one in
 *   the dark 8 m off (seen under the moon; with none, past the dark-sight
 *   range, hidden until lit) — and night vision at 0 %, which shows the world.
 *
 * Enemies are puppets (`__echo.game.puppets`): each keeps the command it is
 * given, so the frames are the same every run.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { frameAt, js, put, recruit, stage } from "./signature-kit";

function check(ok: boolean, label: string): void {
  console.log(`[sandbox-tools] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

/** Set the panel's moonlight (0..1) as its slider does. */
const moonlight = (page: Page, m: number): Promise<unknown> =>
  run(page, `(() => { const g = __echo.game; g.settings.moonlight = ${m}; g.applySettings(); })()`);

/** Whether the local fog of war shows soldier `id` now (the dark's rule included). */
const shows = async (page: Page, id: number): Promise<boolean> =>
  (await run(page, `(() => { const g = __echo.game; const s = g.sim.soldier(${id}); return g.visibility.canSeeSoldier(s.x, s.y, undefined, s.id); })()`)) as boolean;

export const SANDBOX_TOOLS_SCENARIOS: Scenarios = {
  async "sandbox-moonlight"(page, snap) {
    const [me, viper] = await stage(page, { time: "night", keepBots: 1, ai: false });
    const cobra = await recruit(page, 1, "Cobra");
    await put(page, me!, 37.5, 20.5, Math.PI);
    await put(page, viper!, 31, 15, 0);
    await put(page, cobra, 40.5, 15.5, Math.PI / 2);
    // The enemies stand still with their lights off (puppets keep them so); the player's light is on.
    await run(
      page,
      `(() => { const g = __echo.game; for (const id of ${js([viper, cobra])}) { g.puppets.set(id, {}); g.sim.soldier(id).flashlight = false; }
        g.sim.soldier(${me}).flashlight = true; })()`,
    );
    await run(page, "__echo.setAim(30, 21)");
    await hold(page, 0.3);
    await warmUp(page);
    const view: [number, number, number] = [36, 17.5, 15];
    for (const m of [1, 0.5, 0]) {
      await moonlight(page, m);
      await hold(page, 0.3);
      const seen = [await shows(page, viper!), await shows(page, cobra)];
      console.log(`[sandbox-tools] moonlight ${m}: gloom ${await run(page, "__echo.game.sim.rules.gloom")}, Viper (dark) ${seen[0]}, Cobra (floodlight) ${seen[1]}`);
      check(seen[1] === true, `moonlight ${m}: the enemy in the floodlight's pool is seen`);
      check(seen[0] === (m > 0), `moonlight ${m}: the enemy in the dark 8 m off is ${m > 0 ? "seen" : "hidden"}`);
      await frameAt(page, snap, `moon-${Math.round(m * 100)}`, view);
    }
    // Night vision down: the tube shows the moonless world, and the one in the dark — as it shows a full moon's.
    await run(page, `__echo.game.sim.give(${me}, "night-vision")`);
    await hold(page, 1 / 64, { equip: 1 });
    await hold(page, 1);
    check(await shows(page, viper!), "moonlight 0, night vision on: the enemy in the dark is seen");
    await frameAt(page, snap, "moon-0-night-vision", view);
    await moonlight(page, 1);
    await hold(page, 0.3);
    await frameAt(page, snap, "moon-100-night-vision", view);
    await run(page, "__echo.camera(null)");
  },
};
