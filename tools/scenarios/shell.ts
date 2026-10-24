/**
 * The shell's scenario (docs/plan/milestones/shell.md SH.2, SH.3): the main
 * menu over its live backdrop, opened as a player's page asks for it
 * (`?menu=1`), and the matches it starts and comes back from inside the page.
 *
 *   SHOT_W=1920 SHOT_H=1080 bun tools/shot.ts shell [outDir]
 *
 * It lets the scene run a while (the guards on their beats, the rain), then
 * checks through the page what a player would do — the keyboard down the main
 * list, into the games, into a game's setup, a row stepped, the address Start
 * would open — and the page's layout: every part inside the screen, nothing
 * over anything else, the display face loaded. Then the session: Start makes
 * the match in the page (no reload: a mark left on the window is still
 * there), the pause menu offers the way back, the menu opens again where it
 * was left, and a match that ends offers it from its results. A check that
 * fails, fails the run. Stills: `main` (the main menu), `setup` (a game's
 * setup), `loading` (the curtain between the menu and the match, held down
 * for the look), `match` (the match that follows), `pause` (its pause menu),
 * `back` (the menu after leaving) and `results` (a match's end, with its way
 * on); SHELL_STILLS=main,loading limits them, SHELL_STILLS=none takes none
 * (the checks alone, at any SHOT_W × SHOT_H).
 *
 * The page is opened as the desktop app's (the primary client: its main list
 * has Quit) with a stand-in for the app's bridge (common.ts `asDesktop`);
 * SHELL_AS=web leaves the browser as it is.
 *
 * `shell-live` is the same loop on the real-time clock (no stills): the
 * entrance, the scene coming up out of black, a level's panels swapped, the
 * feed's cut once the focus has rested, the setup's hour eased in and out
 * again — each waited for, however slow the frames are — and then the
 * transitions themselves, frame by frame: Start, the curtain down before the
 * worlds are swapped, the match's clock held until it lifts, its fade in
 * from black; the pause menu's way back; three rounds of it with the page's
 * nodes and listeners counted.
 */
import type { Page } from "playwright-core";
import { MENU_STAGE } from "../../src/client/looks/backdrops";
import { DISCORD_URL } from "../../src/ui/shell/discord";
import { asDesktop, fail, reopen, reopenLive, run, viewport, warmUp, type Scenarios } from "./common";
import { settle } from "./ui-kit";

interface ShellState {
  level: string;
  focus: number;
  setup: { mode: string; map: string; bots: number[]; difficulty: string; hour: number; weather: string } | null;
  backdrop: string;
  settings: boolean;
}

const state = async (page: Page): Promise<ShellState> => JSON.parse((await run(page, "JSON.stringify(__scrim.ext.shell.state())")) as string) as ShellState;
const step = (page: Page, seconds: number): Promise<unknown> => run(page, `__scrim.debugStep(${seconds})`);
const check = (ok: boolean, what: string): void => {
  if (ok) console.log(`[shell] ok: ${what}`);
  else fail(what);
};

interface Box {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The boxes of the menu's parts that are shown, in px. */
async function boxes(page: Page): Promise<Box[]> {
  return JSON.parse(
    (await run(
      page,
      `JSON.stringify([".shell-brand", ".shell-logo", ".shell-wordmark", ".shell-section", ".shell-panel:not([hidden])", ".shell-panel:not([hidden]) .k-list", ".shell-panel:not([hidden]) .k-entry.is-focus", ".shell-panel:not([hidden]) .shell-blurb", ".shell-panel:not([hidden]) .shell-facts", ".shell-rows", ".shell-start", ".shell-feed", ".shell-discord", ".shell-foot", ".shell-version", ".shell-hints"].flatMap((q) => {
        const n = document.querySelector(q);
        if (!n || n.offsetParent === null) return [];
        const b = n.getBoundingClientRect();
        return [{ name: q, x: b.left, y: b.top, w: b.width, h: b.height }];
      }))`,
    )) as string,
  ) as Box[];
}

/** Every part inside the screen; the column's parts in order down the page, clear of the feed and the foot. */
async function checkLayout(page: Page, label: string): Promise<void> {
  const { w, h } = viewport();
  const all = await boxes(page);
  const unit = (await run(page, "parseFloat(getComputedStyle(document.getElementById('shell')).fontSize)")) as number;
  console.log(`[shell] ${label}: unit ${unit.toFixed(2)} px; ${all.map((b) => `${b.name.replace(".shell-panel:not([hidden]) ", "")} ${(b.x / unit).toFixed(1)},${(b.y / unit).toFixed(1)} ${(b.w / unit).toFixed(1)}×${(b.h / unit).toFixed(1)}`).join(" | ")}`);
  for (const b of all) check(b.x >= 0 && b.y >= 0 && b.x + b.w <= w + 0.5 && b.y + b.h <= h + 0.5, `${label}: ${b.name} is inside the screen`);
  const by = (name: string): Box | undefined => all.find((b) => b.name === name);
  const below = (a: string, b: string): void => {
    const [top, bottom] = [by(a), by(b)];
    if (top && bottom) check(top.y + top.h <= bottom.y + 0.5, `${label}: ${b} is below ${a}`);
  };
  below(".shell-brand", ".shell-section");
  below(".shell-section", ".shell-panel:not([hidden])");
  below(".shell-panel:not([hidden]) .k-list", ".shell-panel:not([hidden]) .shell-blurb");
  below(".shell-panel:not([hidden]) .shell-blurb", ".shell-panel:not([hidden]) .shell-facts");
  below(".shell-rows", ".shell-start");
  below(".shell-start", ".shell-panel:not([hidden]) .shell-facts");
  for (const part of [".shell-panel:not([hidden]) .shell-blurb", ".shell-panel:not([hidden]) .shell-facts", ".shell-start", ".shell-panel:not([hidden]) .k-list"]) below(part, ".shell-foot");
  const feed = by(".shell-feed");
  const panel = by(".shell-panel:not([hidden])");
  if (feed && panel) check(panel.x + panel.w <= feed.x, `${label}: the feed is clear of the menu's column`);
  // (The developer's Discord: under the feed, clear of the column.)
  below(".shell-feed", ".shell-discord");
  const discord = by(".shell-discord");
  if (discord && panel) check(panel.x + panel.w <= discord.x, `${label}: the Discord plate is clear of the menu's column`);
  const [version, hints] = [by(".shell-version"), by(".shell-hints")];
  if (version && hints) check(version.x + version.w <= hints.x, `${label}: the version line is clear of the key hints`);
}

export const SHELL_SCENARIOS: Scenarios = {
  async shell(page, snap) {
    const stills = (process.env.SHELL_STILLS ?? "main,setup,loading,match,pause,back,results").split(",");
    const { w, h } = viewport();
    const size = `${w}x${h}`;
    const desktop = process.env.SHELL_AS !== "web";
    // The page as a player's address asks for it (the harness's own keeps `?manual`: the clock is the scenario's).
    if (!(await run(page, "!!(window.__scrim && __scrim.ext.shell)"))) {
      if (desktop) await asDesktop(page);
      await reopen(page, "menu=1");
    }
    check((await run(page, "__scrim.game.backdrop && __scrim.game.localId")) === -1, "the game behind the menu has no local player");
    check((await run(page, "document.getElementById('shell')?.dataset.state")) === "in", "the menu came in as the loading screen went");
    check((await run(page, "!document.querySelector('#ui .crosshair, #ui .hud, #ui .radar, #ui [data-ui=pause]') && __scrim.game.controlsLive === false")) === true, "the match behind has no HUD and no controls");
    await run(page, "document.fonts.ready.then(() => true)");
    check((await run(page, 'document.fonts.check(\'700 40px "Tektur"\')')) === true, "the display face is loaded");

    // The scene, a while in: the guards out on their beats, the rain down.
    await step(page, 9);
    await warmUp(page);
    const scene = JSON.parse((await run(page, "JSON.stringify({ hour: __scrim.game.settings.timeOfDay, weather: __scrim.game.settings.weather, wet: __scrim.game.weather.ground.wet, lit: __scrim.game.sim.state.soldiers.filter((s) => s.flashlight).length, guards: __scrim.game.sim.state.soldiers.length, cam: __scrim.game.camera.view() })")) as string) as { hour: number; weather: string; wet: number; lit: number; guards: number; cam: { x: number; y: number; viewHeight: number } };
    console.log(`[shell] scene: ${JSON.stringify(scene)}`);
    check(scene.guards === MENU_STAGE.guards.length && scene.lit === scene.guards, `the ${scene.guards} guards are on watch, their lights on`);
    check(scene.weather === MENU_STAGE.weather && Math.abs(scene.hour - MENU_STAGE.hour) < 0.01, `the scene is the stage's: ${scene.weather} at ${scene.hour}`);
    const entries = (await run(page, `[...document.querySelectorAll('.shell-list--main .k-entry-label')].map((n) => n.textContent)`)) as string[];
    check(entries.join() === (desktop ? "Play,Join a server,Settings,Quit" : "Play,Join a server,Settings"), `the main list: ${entries.join(", ")}`);

    let s = await state(page);
    check(s.level === "main" && s.focus === 0, "the menu opens on its main list, Play in focus");
    // (What the page holds with the menu as it opens: its settings page, built when first asked for, not among it.)
    const opened = JSON.parse((await run(page, "JSON.stringify({ nodes: document.querySelectorAll('*').length, ext: Object.keys(__scrim.ext).length })")) as string) as { nodes: number; ext: number };
    await checkLayout(page, `main ${size}`);
    if (stills.includes("main")) await snap(`main-${size}`);

    // The developer's Discord: the plate lights under the pointer, and a click opens the profile outside the game.
    const discord = JSON.parse((await run(page, "JSON.stringify({ href: document.querySelector('.shell-discord')?.href, target: document.querySelector('.shell-discord')?.target })")) as string) as { href?: string; target?: string };
    check(discord.href === DISCORD_URL && discord.target === "_blank", `the Discord plate links the profile: ${discord.href}`);
    await page.hover(".shell-discord");
    if (stills.includes("discord")) await snap(`discord-${size}`);
    // (Off the network here: the profile's page is answered in place, so the page that opens is seen to load it.)
    await page.context().route("https://discord.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>Discord</title>" }));
    const popup = page.waitForEvent("popup", { timeout: 5000 }).catch(() => null);
    await page.click(".shell-discord");
    const profile = await popup;
    await profile?.waitForLoadState().catch(() => undefined);
    check(profile !== null && profile.url().startsWith("https://discord.com/users/"), `the click opens the profile in a page of its own (${profile?.url() ?? "none"})`);
    await profile?.close();
    check((await run(page, "document.activeElement?.classList.contains('shell-discord') === true")) === false, "the plate keeps no focus after the click");
    await page.mouse.move(1, 1);

    // The keyboard alone: down and up the list, into the games, to Team Deathmatch, into its setup.
    await page.keyboard.press("ArrowDown");
    check((await state(page)).focus === 1, "down moves the focus");
    await page.keyboard.press("KeyW");
    check((await state(page)).focus === 0, "W moves it back up");
    await page.keyboard.press("Enter");
    s = await state(page);
    check(s.level === "games", "Enter on Play opens the games");
    const games = (await run(page, `[...document.querySelectorAll('.shell-list--games .k-entry-label')].map((n) => n.textContent)`)) as string[];
    check(games.length >= 3 && games.includes("Team Deathmatch"), `the games are listed (${games.join(", ")})`);
    await page.keyboard.press("ArrowDown");
    await step(page, 1.2);
    await checkLayout(page, `games ${size}`);
    await page.keyboard.press("Enter");
    s = await state(page);
    check(s.level === "setup" && s.setup?.mode === "tdm", "Enter on a game opens its setup");
    check(((await run(page, "__scrim.ext.shell.startUrl()")) as string).includes("mode=tdm"), "Start would open the match by its address");
    // Up from Start to the weather, and two steps on: mist.
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    s = await state(page);
    check(s.setup?.weather === "mist", `the weather row steps (${s.setup?.weather})`);
    const url = (await run(page, "__scrim.ext.shell.startUrl()")) as string;
    check(url.includes("mode=tdm") && url.includes("weather=mist") && !url.includes("menu="), `the address carries the setup and not the menu (${url})`);
    // Back to clear for the still, the focus on Start; the scene eases to the setup's hour.
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowDown");
    await step(page, 5);
    await warmUp(page);
    s = await state(page);
    const hour = (await run(page, "__scrim.game.settings.timeOfDay")) as number;
    check(s.backdrop === "yard-east" && Math.abs(hour - (s.setup?.hour ?? -1)) < 0.01, `the scene behind shows the game's camera at the setup's hour (${s.backdrop}, ${hour})`);
    await checkLayout(page, `setup ${size}`);
    if (stills.includes("setup")) await snap(`setup-${size}`);

    // Escape, twice: the games, then the main list, each where it was left.
    await page.keyboard.press("Escape");
    check((await state(page)).level === "games", "Escape goes back to the games");
    await page.keyboard.press("Escape");
    s = await state(page);
    check(s.level === "main" && s.focus === 0, "and again to the main list");
    // Settings (past Join a server: the `join` scenario is its own) opens the settings page over the menu (ui/settings:
    // the `settings` scenario is its own), and Escape closes it.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    check((await state(page)).settings && (await run(page, "!!document.querySelector('#shell > [data-ui=settings]:not([hidden])')")) === true, "Settings opens the settings page");
    await page.keyboard.press("Escape");
    check(!(await state(page)).settings, "Escape closes it");
    // The pointer alone: over an entry it takes the focus.
    const play = (await run(page, `(() => { const b = document.querySelector('.shell-list--main .k-entry').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`)) as [number, number];
    await page.mouse.move(play[0] - 3, play[1] - 3);
    await page.mouse.move(play[0], play[1]);
    s = await state(page);
    check(s.focus === 0 && (await run(page, "document.getElementById('shell').dataset.nav")) === "pointer", "the pointer over Play takes the focus");

    // ------------------------------------------------------------ the session (SH.3): matches inside the page
    const screen = (): Promise<unknown> => run(page, "__scrim.screen");
    const world = async (): Promise<{ screen: string; backdrop: boolean; mode: string; map: string; local: number; tick: number; ready: boolean }> =>
      JSON.parse((await run(page, "JSON.stringify({ screen: __scrim.screen, backdrop: __scrim.game.backdrop, mode: __scrim.game.sim.state.mode.id, map: __scrim.game.sim.map.data.def.id, local: __scrim.game.localId, tick: __scrim.game.sim.state.tick, ready: __scrim.ready })")) as string);
    const curtain = async (): Promise<{ state: string; note: string; title: string; step: string }> =>
      JSON.parse((await run(page, "(() => { const c = document.getElementById('curtain'); const t = (q) => c.querySelector(q).textContent; return JSON.stringify({ state: c.dataset.state, note: t('.curtain-note'), title: t('.curtain-title'), step: t('.curtain-step') }); })()")) as string);
    /** What the page holds: its elements, and the helpers registered for the match that runs. */
    const held = async (): Promise<{ nodes: number; ext: number }> => JSON.parse((await run(page, "JSON.stringify({ nodes: document.querySelectorAll('*').length, ext: Object.keys(__scrim.ext).length })")) as string);
    await run(page, "window.__shellMark = 'never reloaded'");
    check((await screen()) === "menu", "the session is on the menu");
    // Play → Team Deathmatch (where the games' focus was left) → its setup as it was left, Start in focus.
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    s = await state(page);
    check(s.level === "setup" && s.setup?.mode === "tdm" && s.setup.weather === "clear", "back in Team Deathmatch's setup, as it was left");
    const plan = JSON.parse((await run(page, "JSON.stringify(__scrim.ext.shell.startPlan())")) as string) as { mode: string; map: string | null; bots: number[] | null };
    check(plan.mode === "tdm" && plan.map === null && plan.bots === null, `Start would hand the session the game's own plan (${JSON.stringify(plan)})`);
    // Start, the curtain held down for a look at the loading state: the menu has left, nothing is swapped yet.
    await run(page, "__scrim.ext.session.hold(true)");
    await page.keyboard.press("Enter");
    let now = await world();
    let c = await curtain();
    check(now.screen === "loading" && now.backdrop && !now.ready, "Start: loading, the backdrop still behind the curtain, the page not ready");
    check(c.state === "closed" && c.title === "Dust Yard" && c.note === "Team Deathmatch" && c.step === "Loading", `the curtain is down and says where to (${JSON.stringify(c)})`);
    check((await run(page, "document.getElementById('shell').dataset.state")) === "out", "the menu has left");
    await run(page, "document.fonts.ready.then(() => true)");
    if (stills.includes("loading")) await snap(`loading-${size}`);
    await run(page, "__scrim.ext.session.hold(false)");
    now = await world();
    c = await curtain();
    check(now.screen === "playing" && !now.backdrop && now.mode === "tdm" && now.map === "dust-yard" && now.local >= 0 && now.ready, `the match is made in the page (${JSON.stringify(now)})`);
    check(c.state === "open" && (await run(page, "window.__shellMark")) === "never reloaded" && !(await run(page, "!!document.getElementById('shell')")), "the curtain is up, the page was never reloaded, the menu is gone");
    check((await run(page, "!!document.querySelector('#ui .hud') && __scrim.game.controlsLive && !document.body.classList.contains('shell-on')")) === true, "the match has its HUD and the player's controls");
    check((await run(page, "__scrim.game.sim.state.soldiers.filter((s) => s.isBot).length")) === 5, "its roster is the game's own: two with the player, three against");
    await step(page, 1.5);
    await warmUp(page);
    if (stills.includes("match")) await snap(`match-${size}`);

    // Esc: the pause menu, with the way back.
    await page.keyboard.press("Escape");
    await step(page, 0.1);
    const items = (await run(page, "[...document.querySelectorAll('[data-ui=pause] .k-entry')].map((n) => n.dataset.action)")) as string[];
    check((await screen()) === "paused" && items.join() === `resume,settings,restart,leave${desktop ? ",quit" : ""}`, `the pause menu offers the way back (${items.join(", ")})`);
    // (A page on the manual clock draws no frames of its own: the menu's entrance is finished by hand.)
    await settle(page);
    if (stills.includes("pause")) await snap(`pause-${size}`);
    // Restart from it: the match again, a new one.
    const before = (await world()).tick;
    await page.click('[data-ui="pause"] [data-action="restart"]');
    now = await world();
    check(now.screen === "playing" && now.mode === "tdm" && now.tick === 0 && before > 0, "Restart: the match again, from its first tick");
    await step(page, 0.5);
    // Main menu: the match ends, the backdrop is back and the menu opens where it was left.
    await page.keyboard.press("Escape");
    await step(page, 0.1);
    await page.click('[data-ui="pause"] [data-action="leave"]');
    now = await world();
    s = await state(page);
    check(now.screen === "menu" && now.backdrop && now.local === -1 && now.map === MENU_STAGE.map, `Main menu: the backdrop again (${JSON.stringify(now)})`);
    check(s.level === "main" && s.setup?.mode === "tdm" && (await run(page, "document.getElementById('shell').dataset.state")) === "in", "the menu is back on its main list, the setup kept");
    check((await run(page, "!document.querySelector('#ui .hud, #ui [data-ui=pause]') && document.body.classList.contains('shell-on') && !document.body.classList.contains('ui-cursor')")) === true, "nothing of the match is left on the page");
    const again = await held();
    check(again.nodes === opened.nodes && again.ext === opened.ext, `the page holds what it held when the menu first opened (${JSON.stringify(again)} / ${JSON.stringify(opened)})`);
    await step(page, 9);
    await warmUp(page);
    await checkLayout(page, `back ${size}`);
    if (stills.includes("back")) await snap(`back-${size}`);

    // A match that ends offers the way back from its results: one enemy, the first point wins it.
    await run(page, '__scrim.ext.session.play("mode=tdm&limit=1&bots=0v1&map=dust-yard")');
    now = await world();
    check(now.screen === "playing" && now.mode === "tdm" && (await run(page, "__scrim.game.settings.botsAi")) === false, "a match by its options, in the page (on this page's clock: its bots stand still)");
    // (Past the spawn's protection, then the enemy stood in front of the muzzle.)
    await step(page, 3.5);
    await run(page, "(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); const e = g.sim.state.soldiers.find((s) => s.team !== me.team); const x = me.x + Math.cos(me.aim) * 4; const y = me.y + Math.sin(me.aim) * 4; __scrim.teleport(x, y, e.id); __scrim.setAim(x, y); })()");
    for (let i = 0; i < 12 && (await screen()) !== "results"; i++) await run(page, "__scrim.debugStep(0.5, 60, { buttons: __scrim.BUTTON.Fire })");
    check((await screen()) === "results", "the match is over: the session shows its results");
    await run(page, "__scrim.setAim(null)");
    await step(page, 0.2);
    const actions = (await run(page, "[...document.querySelectorAll('[data-ui=mode-actions]:not([hidden]) button')].map((n) => n.textContent)")) as string[];
    check(actions.join() === "Play again,Main menu" && (await run(page, "__scrim.ext.ui.layer()")) === "results", `the results offer the way on (${actions.join(", ")})`);
    check((await run(page, "document.activeElement?.dataset.action")) === "again", "Play again has the focus: Enter plays again");
    await settle(page);
    if (stills.includes("results")) await snap(`results-${size}`);
    await page.click('[data-ui="mode-actions"] [data-action="leave"]');
    now = await world();
    check(now.screen === "menu" && now.backdrop && (await held()).nodes === opened.nodes, "from the results, back at the menu");
    check((await run(page, "window.__shellMark")) === "never reloaded", "and the page was never reloaded");
  },

  /** "Quit Scrim?" over the main menu (ui/quit-ask.ts): the page as the desktop app's, Quit chosen, Cancel in focus. Still: `quit`. */
  async "shell-quit"(page, snap) {
    await asDesktop(page);
    await reopen(page, "menu=1");
    await run(page, "document.fonts.ready.then(() => true)");
    await step(page, 9);
    await warmUp(page);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    const asked = (await run(page, "JSON.stringify(__scrim.ext.shell.state().quitting)")) as string;
    check(asked === JSON.stringify({ focus: 1, match: false }), `Quit asks first, Cancel in focus (${asked})`);
    check((await run(page, "__desktop.calls.includes('quit')")) === false, "and nothing is closed yet");
    await settle(page);
    await snap("quit");
  },

  async "shell-live"(page) {
    // (At the stage's own hour, named in the address: a live menu's is the computer's clock — client/backdrop/clock.ts.)
    await reopenLive(page, `menu=1&time=${MENU_STAGE.hour}`);
    /** Wait until `condition` (page JS) holds; false after `ms`. */
    const until = (condition: string, ms = 60_000): Promise<boolean> =>
      page.waitForFunction(condition, null, { timeout: ms, polling: 100 }).then(
        () => true,
        () => false,
      );
    const act = (action: string): Promise<unknown> => run(page, `__scrim.ext.shell.act(${JSON.stringify(action)})`);
    const panels = `[...document.querySelectorAll('.shell-panel')].filter((p) => !p.hidden).map((p) => p.dataset.level).join()`;
    check((await run(page, "document.getElementById('shell').dataset.state")) === "in", "the menu came in on the live loop");
    check(await until("!__scrim.game.fade.active && getComputedStyle(document.querySelector('.shell-foot')).opacity === '1'"), "the scene came up out of black and the entrance finished");
    check(await until("__scrim.game.sim.state.time > 1"), "the match behind runs");
    // The kit's sounds, through the game's own audio engine (the harness's browser needs no gesture to start it).
    await run(page, "__scrim.ext.audio.unlock()");
    if (await until("__scrim.ext.audio.stats().state === 'running'", 10_000)) {
      const before = (await run(page, "__scrim.ext.audio.stats().sources")) as number;
      await act("down");
      await page.waitForTimeout(120);
      await act("up");
      const after = (await run(page, "__scrim.ext.audio.stats().sources")) as number;
      check(after >= before + 4, `moving the focus plays its tick through the engine (${after - before} sources)`);
    } else console.log("[shell] the audio did not start in this browser: the sounds are not checked");
    await act("accept");
    check(await until(`${panels} === 'games'`), "Play: the games' panel alone is shown once the swap is done");
    check(await until("__scrim.ext.shell.state().backdrop === 'yard-square' && !__scrim.game.fade.active"), "the feed cut to the first game's camera");
    await act("down");
    check(await until("__scrim.ext.shell.state().backdrop === 'yard-east'"), "the focus rested on the next game: the feed cut to its camera");
    await act("accept");
    check(await until(`${panels} === 'setup' && Math.abs(__scrim.game.settings.timeOfDay - 18) < 0.01`), "its setup: the scene eased to the setup's hour");
    await act("up");
    await act("right");
    check(await until("__scrim.game.settings.weather === 'windy'"), "a row stepped: the scene takes the weather");
    await act("back");
    await act("back");
    check(await until(`${panels} === 'main' && __scrim.ext.shell.state().backdrop === '${MENU_STAGE.backdrop}' && Math.abs(__scrim.game.settings.timeOfDay - ${MENU_STAGE.hour}) < 0.01 && __scrim.game.settings.weather === '${MENU_STAGE.weather}'`), "back on the main list: the stage's own camera, hour and weather");
    check((await run(page, "__scrim.game.halted")) === false, "the game behind never stopped");
    console.log(`[shell] live: ${await run(page, "JSON.stringify({ frameMs: +(__scrim.game.stats.frameTime * 1000).toFixed(1), simTime: +__scrim.game.sim.state.time.toFixed(1), audio: __scrim.ext.audio.stats().state })")}`);

    // ------------------------------------------------------------ the transitions, frame by frame (SH.3)
    interface Sample {
      t: number;
      screen: string;
      /** Which game runs (numbered as they are first seen). */
      game: number;
      curtain: string;
      /** How much of the curtain's ink is over the page (0..1). */
      ink: number;
      /** The match's own fade to black (0: clear). */
      fade: number;
      tick: number;
      shell: string;
      input: boolean;
      /** The longest any frame callback worked since the sample before (ms): the game's own frame. */
      work: number;
    }
    /** Sample the page once a frame from now on; `take` hands the samples back and starts afresh. */
    await run(
      page,
      `(() => {
        const ids = new WeakMap(); let id = 0; window.__shellLog = [];
        // (Every frame callback is timed: what the page's main thread spent on a frame, apart from what the GPU did.)
        const raf = window.requestAnimationFrame.bind(window); let work = 0;
        window.requestAnimationFrame = (cb) => raf((now) => { const t = performance.now(); try { cb(now); } finally { work = Math.max(work, performance.now() - t); } });
        const step = () => {
          const g = __scrim.game;
          if (!ids.has(g)) ids.set(g, ++id);
          const c = document.getElementById("curtain");
          window.__shellLog.push({ t: performance.now(), screen: __scrim.screen, game: ids.get(g), curtain: c.dataset.state, ink: c.dataset.state === "open" ? 0 : Number(getComputedStyle(c).opacity),
            fade: g.post.fade, tick: g.sim.state.tick, shell: document.getElementById("shell")?.dataset.state ?? "", input: g.input.enabled, work });
          work = 0;
          raf(step);
        };
        raf(step);
      })()`,
    );
    const take = async (): Promise<Sample[]> => JSON.parse((await run(page, "(() => { const log = window.__shellLog; window.__shellLog = []; return JSON.stringify(log); })()")) as string) as Sample[];
    // (Settled, and seen settled: the sampler's last frame is of the clear picture too.)
    const settled = "__scrim.screen !== 'loading' && document.getElementById('curtain').dataset.state === 'open' && !__scrim.game.fade.active && (() => { const l = window.__shellLog.at(-1); return !!l && l.screen === __scrim.screen && l.curtain === 'open' && l.fade <= 0.001; })()";
    /**
     * What a transition looked like, frame by frame; fails the run where a frame showed what it must not. `smooth`:
     * its pace is judged too — the lift seen, the scene coming up out of black. (Not on the first round: this
     * harness's driver finishes a program at its first draw, seconds each, so the first match's first frames stall
     * however they are made; the curtain waits for the first of them — "made in" says how long — and from the second
     * round on every program has been drawn.)
     */
    const judge = (log: Sample[], label: string, to: "playing" | "menu", smooth: boolean): void => {
      const swap = log.findIndex((f, i) => i > 0 && f.game !== log[i - 1]!.game);
      // (The lift: the first frame the ink is no longer down — "opening", or "open" already where a frame took longer than the lift.)
      const lift = log.findIndex((f, i) => i > swap && f.curtain !== "closing" && f.curtain !== "closed");
      const clear = log.findIndex((f, i) => i >= lift && f.curtain === "open" && f.fade <= 0.001);
      const ms = (a: number, b: number): number => Math.round(log[b]!.t - log[a]!.t);
      // (The story in short, a line per change: what was on screen, which game ran, where the curtain was, and when.)
      const story = log.flatMap((f, i) => (i === 0 || f.screen !== log[i - 1]!.screen || f.game !== log[i - 1]!.game || f.curtain !== log[i - 1]!.curtain ? [`${i}@${ms(0, i)}ms:${f.screen}/game ${f.game}/${f.curtain}`] : []));
      check(swap > 0 && lift > swap && clear > lift, `${label}: the curtain came down, the worlds were swapped under it, it lifted (${log.length} frames)`);
      console.log(`[shell] ${label}, frame@ms: ${story.join(", ")}`);
      if (!(swap > 0 && lift > swap && clear > lift)) return;
      // The lift was seen: frames of the ink thinning over a picture that moved, not one long frame it was over in.
      const lifting = log.filter((f) => f.curtain === "opening").length;
      const slowest = log.slice(lift, clear + 1).reduce((worst, _f, i) => (ms(lift + i - 1, lift + i) > ms(worst - 1, worst) ? lift + i : worst), lift);
      const pace = `${lifting} frames of the lift; the longest frame from the lift on ${ms(slowest - 1, slowest)} ms (${Math.round(log[slowest]!.work)} ms of it the page's own work), ${slowest - lift} frames in`;
      if (smooth) check(lifting >= 4, `${label}: the lift was seen (${pace})`);
      else console.log(`[shell] ${label}: ${pace}`);
      const start = log.findIndex((f) => f.screen === "loading");
      // Not a frame of the new world before it was ready (the old one ended as the new one was made, and drew its
      // last frame before that): the ink was whole from the swap until the lift began.
      const covered = log.slice(swap, lift).every((f) => f.ink >= 0.99);
      check(covered, `${label}: the ink was whole from the swap until the lift (${log.slice(swap - 1, lift).map((f) => f.ink.toFixed(2)).join(" ").slice(0, 80)})`);
      check(log.slice(start, lift).every((f) => !f.input && f.screen === "loading"), `${label}: nobody had the input while the world was made`);
      // The new world's clock was held until the curtain lifted; then it ran.
      const held = log.slice(swap, lift).every((f) => f.tick === 0);
      check(held && log.at(-1)!.tick > 0, `${label}: its clock waited for the curtain (tick ${log[lift - 1]!.tick} at the lift, ${log.at(-1)!.tick} after)`);
      // It came up out of black as the ink thinned: the fade whole at the lift (less the lift's own frame: at most a
      // quarter second of it, the longest a frame counts for), never rising, clear at the end.
      const fades = log.slice(lift, clear + 1).map((f) => f.fade);
      const faded = fades[0]! >= (smooth ? 0.9 : 0.8) && fades.every((v, i) => i === 0 || v <= fades[i - 1]! + 1e-6);
      check(faded, `${label}: the ${to === "menu" ? "scene" : "match"} faded in from black (${fades.filter((_, i) => i % 6 === 0).map((v) => v.toFixed(2)).join(" ")})`);
      check(log[lift]!.screen === to && log[lift]!.input, `${label}: the screen is "${to}" and has the input as the curtain lifts`);
      console.log(`[shell] ${label}: down in ${ms(start, swap)} ms, made in ${ms(swap, lift)} ms (held down at least its moment), clear ${ms(lift, clear)} ms after the lift; ${ms(start, clear)} ms in all`);
    };
    /** The page's weight: its elements, the listeners on its window and document, its GPU memory. */
    const cdp = await page.context().newCDPSession(page);
    const listenersOn = async (expression: string): Promise<number> => {
      const { result } = (await cdp.send("Runtime.evaluate", { expression })) as { result: { objectId?: string } };
      if (!result.objectId) return -1;
      const { listeners } = (await cdp.send("DOMDebugger.getEventListeners", { objectId: result.objectId })) as { listeners: unknown[] };
      return listeners.length;
    };
    const weight = async (): Promise<{ nodes: number; listeners: number; ext: number; gpuMB: number; drawn: string }> => ({
      nodes: (await run(page, "document.querySelectorAll('*').length")) as number,
      listeners: (await listenersOn("window")) + (await listenersOn("document")),
      ext: (await run(page, "Object.keys(__scrim.ext).length")) as number,
      gpuMB: (await run(page, "__scrim.boot.gpu ? __scrim.boot.gpu.totalMB : -1")) as number,
      // (The render targets are as large as the drawing buffer, which the adaptive resolution resizes.)
      drawn: (await run(page, "(() => { const i = __scrim.ext.perf.info(); return i.width + 'x' + i.height; })()")) as string,
    });

    const weights: Awaited<ReturnType<typeof weight>>[] = [];
    for (let round = 1; round <= 3; round++) {
      // Start: Play → the game in focus → its setup, the focus brought to Start → Start.
      await take();
      await act("accept");
      await act("accept");
      check(await until(`${panels} === 'setup'`), `round ${round}: the setup is shown`);
      const startRow = (await run(page, "document.querySelectorAll('.shell-rows .k-option').length")) as number;
      for (let i = 0; i <= startRow && (await run(page, "__scrim.ext.shell.state().focus")) !== startRow; i++) await act("down");
      await act("accept");
      check(await until(settled), `round ${round}: the match is on screen`);
      if (round <= 2) judge(await take(), `round ${round}, menu → match`, "playing", round > 1);
      check((await run(page, "__scrim.screen === 'playing' && !__scrim.game.backdrop && __scrim.game.controlsLive && !document.getElementById('shell')")) === true, `round ${round}: it is played, and the menu is gone`);
      check(await until("__scrim.game.sim.state.time > 0.8"), `round ${round}: it runs`);
      // Esc, then Main menu.
      await run(page, "__scrim.ext.ui.key('pause')");
      check(await until("__scrim.screen === 'paused'"), `round ${round}: paused`);
      await take();
      await page.click('[data-ui="pause"] [data-action="leave"]');
      check(await until(`${settled} && __scrim.screen === 'menu' && document.getElementById('shell')?.dataset.state === 'in'`), `round ${round}: back at the menu`);
      if (round <= 2) judge(await take(), `round ${round}, match → menu`, "menu", round > 1);
      check(await until("getComputedStyle(document.querySelector('.shell-foot')).opacity === '1'"), `round ${round}: the menu's entrance finished`);
      weights.push(await weight());
    }
    console.log(`[shell] the page after each round: ${weights.map((x) => JSON.stringify(x)).join(" ")}`);
    const [, second, third] = weights;
    check(second!.nodes === third!.nodes && second!.listeners === third!.listeners && second!.ext === third!.ext, "the page's elements, listeners and helpers do not grow from the second round on");
    // Its GPU memory: compared only at the same drawing size (the targets follow it); a particle buffer may still
    // have grown to a fuller fight's size.
    if (second!.drawn === third!.drawn) check(third!.gpuMB - second!.gpuMB < 1, `nor its GPU memory (${second!.gpuMB} MB, ${third!.gpuMB} MB at ${third!.drawn})`);
    else console.log(`[shell] the drawing buffer changed between the rounds (${second!.drawn}, ${third!.drawn}): GPU memory not compared (${second!.gpuMB} MB, ${third!.gpuMB} MB)`);
    check((await run(page, "__scrim.game.halted")) === false, "nothing stopped on the way");
  },
};
