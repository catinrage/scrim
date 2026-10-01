/**
 * The sandbox tools' scenarios (F1 panel):
 *
 * - `sandbox-moonlight`: the same night in Dust Yard's courtyard at 100 %,
 *   50 % and 0 % moonlight — the player's flashlight on, the floodlight's
 *   pool, one enemy standing in it (lit: seen at any moonlight) and one in
 *   the dark 8 m off (seen under the moon; with none, past the dark-sight
 *   range, hidden until lit) — and night vision at 0 %, which shows the world.
 * - `sandbox-control`: F1 › Bots › Take control — the picker over the world
 *   (a teammate ringed under the pointer, the list of every soldier), then
 *   playing as Viper, an enemy: the camera, the HUD (his Scattergun), the
 *   radar and the fog of war from his side (the player's own body, now his
 *   enemy and a bot, hidden behind the wall), and "Back to Player".
 *
 * Enemies are puppets (`__scrim.game.puppets`): each keeps the command it is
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
  run(page, `(() => { const g = __scrim.game; g.settings.moonlight = ${m}; g.applySettings(); })()`);

/** Where soldier `id` is on the page (CSS px), as the camera shows it now. */
async function onScreen(page: Page, id: number): Promise<{ x: number; y: number }> {
  return (await run(
    page,
    `(() => { const g = __scrim.game; const s = g.sim.soldier(${id}); const p = g.camera.worldToScreen(s.x, s.y, g.aspect(), 1.2);
      return { x: p.x * innerWidth, y: p.y * innerHeight }; })()`,
  )) as { x: number; y: number };
}

/** Whether the local fog of war shows soldier `id` now (the dark's rule included). */
const shows = async (page: Page, id: number): Promise<boolean> =>
  (await run(page, `(() => { const g = __scrim.game; const s = g.sim.soldier(${id}); return g.visibility.canSeeSoldier(s.x, s.y, undefined, s.id); })()`)) as boolean;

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
      `(() => { const g = __scrim.game; for (const id of ${js([viper, cobra])}) { g.puppets.set(id, {}); g.sim.soldier(id).flashlight = false; }
        g.sim.soldier(${me}).flashlight = true; })()`,
    );
    await run(page, "__scrim.setAim(30, 21)");
    await hold(page, 0.3);
    await warmUp(page);
    const view: [number, number, number] = [36, 17.5, 15];
    for (const m of [1, 0.5, 0]) {
      await moonlight(page, m);
      await hold(page, 0.3);
      const seen = [await shows(page, viper!), await shows(page, cobra)];
      console.log(`[sandbox-tools] moonlight ${m}: gloom ${await run(page, "__scrim.game.sim.rules.gloom")}, Viper (dark) ${seen[0]}, Cobra (floodlight) ${seen[1]}`);
      check(seen[1] === true, `moonlight ${m}: the enemy in the floodlight's pool is seen`);
      check(seen[0] === (m > 0), `moonlight ${m}: the enemy in the dark 8 m off is ${m > 0 ? "seen" : "hidden"}`);
      await frameAt(page, snap, `moon-${Math.round(m * 100)}`, view);
    }
    // Night vision down: the tube shows the moonless world, and the one in the dark — as it shows a full moon's.
    await run(page, `__scrim.game.sim.give(${me}, "night-vision")`);
    await hold(page, 1 / 64, { equip: 1 });
    await hold(page, 1);
    check(await shows(page, viper!), "moonlight 0, night vision on: the enemy in the dark is seen");
    await frameAt(page, snap, "moon-0-night-vision", view);
    await moonlight(page, 1);
    await hold(page, 0.3);
    await frameAt(page, snap, "moon-100-night-vision", view);
    await run(page, "__scrim.camera(null)");
  },

  async "sandbox-control"(page, snap) {
    const [me, viper] = await stage(page, { time: "golden", keepBots: 1, ai: false });
    const hawk = await recruit(page, 0, "Hawk");
    const cobra = await recruit(page, 1, "Cobra");
    // The player behind the wall block in the courtyard's north, Viper east of it (neither sees the other), Hawk and
    // Cobra in the open south — all standing still (puppets).
    await put(page, me!, 36.5, 13.5, 0);
    await put(page, hawk, 41.5, 20.5, -Math.PI / 2);
    await put(page, viper!, 44.5, 14.5, Math.PI, "scattergun");
    await put(page, cobra, 48.5, 19.5, Math.PI);
    await run(page, `(() => { const g = __scrim.game; for (const id of ${js([hawk, viper, cobra])}) g.puppets.set(id, {}); })()`);
    await run(page, "__scrim.setAim(40, 13.5)");
    await hold(page, 0.3);
    await warmUp(page);
    check(!(await shows(page, viper!)), "before: the player does not see Viper behind the wall");
    await frameAt(page, snap, "before-as-player", null);
    // F1 › Bots › Take control: the panel closes, the picker lies over the world.
    await run(page, `__scrim.ext.ui.key("panel")`);
    await page.$eval('[data-control="take-control"]', (b) => b.scrollIntoView({ block: "center" }));
    await hold(page, 0.1);
    // The drawer slides in on real time.
    await page.waitForTimeout(700);
    await snap("panel-bots");
    await page.click('[data-control="take-control"]');
    await hold(page, 0.05);
    check((await run(page, "__scrim.ext.ui.layer()")) === "pick", "Take control opens the picker");
    const at = await onScreen(page, hawk);
    await page.mouse.move(at.x, at.y);
    await hold(page, 0.1);
    await snap("picker-over-hawk");
    // Viper is out of the player's sight: taken from the list.
    await page.click(`[data-soldier="${viper}"]`);
    await hold(page, 0.6);
    const now = (await run(page, `(() => { const g = __scrim.game; return { local: g.localId, home: g.homeId, bot: g.sim.soldier(${me}).isBot, weapon: __scrim.held()?.item }; })()`)) as { local: number; home: number; bot: boolean; weapon: string };
    console.log(`[sandbox-tools] after the pick: ${js(now)}`);
    check(now.local === viper && now.home === me && now.bot, "the player is Viper; its own body is a bot");
    check(now.weapon === "scattergun", "the HUD reads Viper's hands");
    check(!(await shows(page, me!)), "from Viper's side the player's own body, behind the wall, is hidden");
    check(await shows(page, hawk), "and Hawk, an enemy to Viper in the open, is seen");
    await frameAt(page, snap, "as-viper", null);
    // Back to Player, from the panel.
    await run(page, `__scrim.ext.ui.key("panel")`);
    await page.$eval('[data-control="back-home"]', (b) => b.scrollIntoView({ block: "center" }));
    await hold(page, 0.1);
    await page.waitForTimeout(700);
    await snap("panel-back-home");
    await page.click('.sandbox [data-control="back-home"]');
    await hold(page, 0.6);
    check((await run(page, "__scrim.game.localId")) === me, "Back to Player returns");
    await frameAt(page, snap, "back-as-player", null);
  },
};
