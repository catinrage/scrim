/**
 * The shell's scenario (docs/plan/milestones/shell.md SH.2): the main menu
 * over its live backdrop, opened as a player's page asks for it (`?menu=1`).
 *
 *   SHOT_W=1920 SHOT_H=1080 bun tools/shot.ts shell [outDir]
 *
 * It lets the scene run a while (the guards on their beats, the rain), then
 * checks through the page what a player would do — the keyboard down the main
 * list, into the games, into a game's setup, a row stepped, the address Start
 * would open — and the page's layout: every part inside the screen, nothing
 * over anything else, the display face loaded. A check that fails, fails the
 * run. Stills: `main` (the main menu) and `setup` (a game's setup);
 * SHELL_STILLS=main limits them, SHELL_STILLS=none takes none (the checks
 * alone, at any SHOT_W × SHOT_H).
 *
 * The page is opened as the desktop app's (the primary client: its main list
 * has Quit) by naming Electron in the browser's user agent; SHELL_AS=web
 * leaves the browser as it is.
 *
 * `shell-live` is the same menu on the real-time loop (no stills): the
 * entrance, the scene coming up out of black, a level's panels swapped, the
 * feed's cut once the focus has rested, the setup's hour eased in and out
 * again — each waited for, however slow the frames are.
 */
import type { Page } from "playwright-core";
import { MENU_STAGE } from "../../src/client/looks/backdrops";
import { fail, reopen, reopenLive, run, viewport, warmUp, type Scenarios } from "./common";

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
      `JSON.stringify([".shell-brand", ".shell-logo", ".shell-wordmark", ".shell-section", ".shell-panel:not([hidden])", ".shell-panel:not([hidden]) .k-list", ".shell-panel:not([hidden]) .k-entry.is-focus", ".shell-panel:not([hidden]) .shell-blurb", ".shell-panel:not([hidden]) .shell-facts", ".shell-rows", ".shell-start", ".shell-feed", ".shell-foot", ".shell-version", ".shell-hints"].flatMap((q) => {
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
  const [version, hints] = [by(".shell-version"), by(".shell-hints")];
  if (version && hints) check(version.x + version.w <= hints.x, `${label}: the version line is clear of the key hints`);
}

export const SHELL_SCENARIOS: Scenarios = {
  async shell(page, snap) {
    const stills = (process.env.SHELL_STILLS ?? "main,setup").split(",");
    const { w, h } = viewport();
    const size = `${w}x${h}`;
    const desktop = process.env.SHELL_AS !== "web";
    // The page as a player's address asks for it (the harness's own keeps `?manual`: the clock is the scenario's).
    if (!(await run(page, "!!(window.__scrim && __scrim.ext.shell)"))) {
      if (desktop) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Emulation.setUserAgentOverride", { userAgent: `${(await run(page, "navigator.userAgent")) as string} Electron/44.0.0` });
      }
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
    check(entries.join() === (desktop ? "Play,Settings,Quit" : "Play,Settings"), `the main list: ${entries.join(", ")}`);

    let s = await state(page);
    check(s.level === "main" && s.focus === 0, "the menu opens on its main list, Play in focus");
    await checkLayout(page, `main ${size}`);
    if (stills.includes("main")) await snap(`main-${size}`);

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
    // Settings opens the game's page over the menu, and Escape closes it.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    check((await state(page)).settings && (await run(page, "!!document.querySelector('.shell-legacy [data-ui=settings]:not([hidden])')")) === true, "Settings opens the settings page");
    await page.keyboard.press("Escape");
    check(!(await state(page)).settings, "Escape closes it");
    // The pointer alone: over an entry it takes the focus.
    const play = (await run(page, `(() => { const b = document.querySelector('.shell-list--main .k-entry').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`)) as [number, number];
    await page.mouse.move(play[0] - 3, play[1] - 3);
    await page.mouse.move(play[0], play[1]);
    s = await state(page);
    check(s.focus === 0 && (await run(page, "document.getElementById('shell').dataset.nav")) === "pointer", "the pointer over Play takes the focus");
  },

  async "shell-live"(page) {
    await reopenLive(page, "menu=1");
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
  },
};
