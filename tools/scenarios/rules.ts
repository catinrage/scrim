/**
 * The match rules (sim/match-rules/), as a player sees them:
 *
 *   SHOT_W=1920 SHOT_H=1080 bun tools/shot.ts rules [outDir]
 *
 * - `rules`: the menu's setup of Team Deathmatch with its Rules open in the margin (two of them stepped: "changed"),
 *   then Host a game's for Strike, its forms' Match row too (the page is the desktop app's, which can host: its bridge
 *   never answers, nothing is hosted);
 *   Start and Host each keep their air over the version line. Stills `rules-setup`, `rules-host` (RULES_STILLS limits
 *   them).
 * - `rules-regen`: a match played with health regenerating (`?rules=regen:1`): the player hurt, a moment on — the
 *   health bar climbing back, its quiet light; still `rules-regen`.
 */
import { asDesktop, fail, reopen, run, warmUp, type Scenarios } from "./common";
import { settle } from "./ui-kit";

const check = (ok: boolean, what: string): void => {
  if (ok) console.log(`[rules] ok: ${what}`);
  else fail(what);
};
const step = (page: Parameters<Scenarios[string]>[0], seconds: number): Promise<unknown> => run(page, `__scrim.debugStep(${seconds})`);
/** The air between the action (Start, Host) and the version line under it, in the menu's units. */
const air = async (page: Parameters<Scenarios[string]>[0], action: string): Promise<number> =>
  (await run(
    page,
    `(() => { const u = parseFloat(getComputedStyle(document.getElementById('shell')).fontSize); const a = document.querySelector('.shell-panel:not([hidden]) ${action}').getBoundingClientRect(); const v = document.querySelector('.shell-version').getBoundingClientRect(); return (v.top - a.bottom) / u; })()`,
  )) as number;
const act = (page: Parameters<Scenarios[string]>[0], ...actions: string[]): Promise<unknown> => run(page, `(${JSON.stringify(actions)}).forEach((a) => __scrim.ext.shell.act(a))`);

export const RULES_SCENARIOS: Scenarios = {
  async rules(page, snap) {
    const wanted = (process.env.RULES_STILLS ?? "rules-setup,rules-host").split(",");
    await asDesktop(page);
    // (The app's bridge can host, as the desktop app's does: Host a game is in the main list. It never answers.)
    await page.addInitScript(`(() => { window.scrimDesktop.host = () => new Promise(() => {}); window.scrimDesktop.stopHost = () => {}; })()`);
    await reopen(page, "menu=1");
    await run(page, "document.fonts.ready.then(() => true)");
    await step(page, 6);
    await warmUp(page);
    // Play → Team Deathmatch → its setup (Start in focus) → up to the Rules, open; friendly fire on, health regenerating.
    const games = (await run(page, `[...document.querySelectorAll('.shell-list--games .k-entry-label')].map((n) => n.textContent)`)) as string[];
    await act(page, "accept", ...Array.from({ length: Math.max(0, games.indexOf("Team Deathmatch")) }, () => "down"), "accept");
    await act(page, "up", "accept", "down", "right", "down", "down", "down", "down", "down", "down", "down", "down", "right");
    const state = JSON.parse((await run(page, "JSON.stringify(__scrim.ext.shell.state())")) as string) as { setup: { mode: string; rules?: Record<string, unknown>; rulesOpen?: boolean } };
    check(state.setup.mode === "tdm" && state.setup.rulesOpen === true, "Team Deathmatch's Rules are open");
    console.log(`[rules] stepped: ${JSON.stringify(state.setup.rules)}`);
    const shown = (await run(page, `[...document.querySelectorAll('.shell-panel[data-level=setup] .shell-rule-row')].length`)) as number;
    check(shown > 15, `the rules' rows stand in the margin (${shown})`);
    const url = (await run(page, "__scrim.ext.shell.startUrl()")) as string;
    check(url.includes("rules="), `Start's address carries them (${url})`);
    await step(page, 2);
    await settle(page);
    const setupAir = await air(page, ".shell-start");
    check(setupAir >= 1.8, `Start keeps its air over the version line (${setupAir.toFixed(2)} em)`);
    if (wanted.includes("rules-setup")) await snap("rules-setup");

    // Back to the main list, Host a game → Team Deathmatch → its Rules open, regen on.
    await act(page, "back", "back");
    const entries = (await run(page, `[...document.querySelectorAll('.shell-list--main .k-entry-label')].map((n) => n.textContent)`)) as string[];
    const host = entries.indexOf("Host a game");
    check(host > 0, `Host a game is in the main list (${entries.join(", ")})`);
    await act(page, ...Array.from({ length: host }, () => "down"), "accept");
    const hosts = (await run(page, `[...document.querySelectorAll('.shell-panel[data-level=hosts] .k-entry-label')].map((n) => n.textContent)`)) as string[];
    // Strike, the game with the most rows (its forms: the Match row) — Team Deathmatch where it cannot be hosted.
    const strike = hosts.indexOf("Strike");
    await act(page, ...Array.from({ length: Math.max(0, strike >= 0 ? strike : hosts.indexOf("Team Deathmatch")) }, () => "down"), "accept");
    // From Host: up past the port's line to the Rules, open; off-screen damage off, health regenerating (Strike offers
    // no infinite ammo nor spawn armour: four rows on, not six).
    const on = strike >= 0 ? 4 : 6;
    await act(page, "up", "up", "accept", "down", "down", "down", "left", ...Array.from({ length: on }, () => "down"), "right");
    await step(page, 2);
    await settle(page);
    check(((await run(page, `document.querySelectorAll('.shell-panel[data-level=host] .shell-rule-row').length`)) as number) > 15, "Host a game's rules stand in the margin");
    const hostAir = await air(page, ".shell-host-start");
    check(hostAir >= 1.8, `Host keeps its air over the version line (${hostAir.toFixed(2)} em)`);
    if (wanted.includes("rules-host")) await snap("rules-host");
  },

  async "rules-regen"(page, snap) {
    await reopen(page, "map=dust-yard&mode=tdm&bots=0v1&ai=0&time=12&rules=regen:1,regen-delay:1,regen-rate:15");
    await step(page, 1);
    await warmUp(page);
    check((await run(page, "__scrim.game.sim.rules.regen")) === true, "the match plays with health regenerating");
    // Hurt (the match's own sim: a scenario's hand), then a moment on — the bar climbing back.
    await run(page, "(() => { const g = __scrim.game; const s = g.authority.state.soldiers.find((o) => o.id === g.localId); s.hp = 35; })()");
    await step(page, 1.6);
    const hp = (await run(page, "__scrim.game.sim.state.soldiers.find((o) => o.id === __scrim.game.localId).hp")) as number;
    const mending = (await run(page, "!!document.querySelector('[data-ui=hp-bar].is-mending')")) as boolean;
    check(hp > 35 && hp < 100, `its health climbs (${hp})`);
    check(mending, "the health bar shows it");
    await settle(page);
    await snap("rules-regen");
  },
};
