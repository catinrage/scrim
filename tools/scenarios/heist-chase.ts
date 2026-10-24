/**
 * Heist's chase (the alarm, the police, the lockdown and the second way out: sim/heist/police.ts — tools/shot.ts),
 * stills on the Depot by day so the pieces read, each with what the sim says of it:
 *
 *   chase-locked   the alarm up and the police called: the thief at the office's front door, locked down — the strip
 *                  across the top is the police's clock (the HUD shown)
 *   chase-street   the second way out, at the street's west end where the alley comes down: its ring, the HUD's
 *                  marker to it
 *   chase-police   the police came: the banner, in the kit's print
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, js, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** The Depot's doors the alarm locks (src/maps/depot/layout.ts DOORS: `lockdown`), by tile. */
const LOCKDOWN = [[37, 17], [34, 11], [7, 14], [54, 6]] as const;

function check(ok: boolean, label: string): void {
  console.log(`[heist-chase] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

/** The strip across the top, as the page prints it. */
const strip = (page: Page) => get<string>(page, `document.querySelector(".st-alert")?.textContent?.replace(/\\s+/g, " ").trim() ?? ""`);

export const HEIST_CHASE_SCENARIOS: Scenarios = {
  async "heist-chase"(page, snap: Snap) {
    await reopen(page, "mode=heist&map=depot");
    await stage(page, { time: "noon", ai: false, keepBots: 0, fog: false, god: true });
    await run(page, `(() => { __scrim.teleport(37.5, 19.2); __scrim.setAim(37.5, 17.5); })()`);
    await hud(page, false);
    await hold(page, 3);
    await warmUp(page);
    // The alarm, raised on the server's sim as a guard's sight raises it: the police called, the doors to lock down.
    await run(
      page,
      `(() => { const a = __scrim.game.authority; const st = a.state; const h = st.mode.state;
        h.phase = "alarm"; h.alarmUntil = st.time + 60; h.alarms = 1; h.seen = 1; h.policeAt = st.time + 73.4; h.lockdown = [];
        for (const [tx, ty] of ${js(LOCKDOWN)}) { const d = st.entities.find((e) => e.kind === "door" && e.tx === tx && e.ty === ty); if (d) h.lockdown.push(d.id); } })()`,
    );
    await hold(page, 1.2, { buttons: 0 });
    const locked = await get<boolean[]>(page, `${js(LOCKDOWN)}.map(([tx, ty]) => __scrim.game.authority.state.entities.find((e) => e.kind === "door" && e.tx === tx && e.ty === ty)?.locked === true)`);
    check(locked.every(Boolean), `the alarm locks the depot down (${js(locked)})`);
    await hud(page, true);
    await hold(page, 0.2, { buttons: 0 });
    const s = await strip(page);
    check(s.includes("Police") && /1:1\d/.test(s) && s.includes("Get out before they come"), `the strip is the police's clock ("${s}")`);
    await frameAt(page, snap, "chase-locked", [37.5, 18.6, 2.6]);

    await run(page, `(() => { __scrim.teleport(9.5, 43.2); __scrim.setAim(4.5, 43.5); })()`);
    await hold(page, 0.6, { buttons: 0 });
    await frameAt(page, snap, "chase-street", [6.4, 43.3, 6.5]);

    await run(page, `(() => { const a = __scrim.game.authority; a.state.mode.state.policeAt = a.state.time + 0.3; })()`);
    await hold(page, 3, { buttons: 0 });
    const end = await get<{ result: string }>(page, `({ result: __scrim.game.sim.state.mode.state.result })`);
    check(end.result === "police", `the police came: it is over (${end.result})`);
    const banner = await get<string>(page, `document.querySelector(".kit-banner, .mode-banner")?.textContent?.replace(/\\s+/g, " ").trim() ?? ""`);
    console.log(`[heist-chase] banner: ${banner}`);
    // (The banner fades in over the blurred world in the page's own time.)
    await page.waitForTimeout(3000);
    await frameAt(page, snap, "chase-police", null);
  },
};
