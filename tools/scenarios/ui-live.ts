/**
 * ui track scenarios on the live loop (the real clock and real input events,
 * not ?manual's stepped frames): the menus' Esc / Tab / F1 interplay, menus
 * never firing the gun, pause freezing the sim over real time, leaving the
 * window, and the settings surviving a real page reload.
 */
import type { Page } from "playwright-core";
import { SETTINGS } from "../../src/client/config";
import { fail, LOAD_TIMEOUT, run, type Scenarios } from "./common";
import { check, get, js, layer, shown } from "./ui-kit";

/** Wait for `n` frames of the live loop (the game's frame callback runs first: it was registered earlier). */
const frames = (page: Page, n = 2): Promise<void> =>
  page.evaluate(
    (k) =>
      new Promise<void>((done) => {
        let left = k;
        const f = () => (--left <= 0 ? done() : requestAnimationFrame(f));
        requestAnimationFrame(f);
      }),
    n,
  );

/**
 * A page that has just drawn its first frame can stay busy for a while (shaders still building, a GPU shared with
 * other runs), so leaving it may take far longer than Playwright's 30 s default: wait for the commit, then for ready.
 */
const NAVIGATE = { waitUntil: "commit", timeout: 180_000 } as const;

async function waitReady(page: Page): Promise<void> {
  // (As long as a page may take to build its shaders: common.ts LOAD_TIMEOUT, which SHOT_LOAD_TIMEOUT raises on a busy machine.)
  await page.waitForFunction("(window.__scrim && window.__scrim.ready) || document.getElementById('fatal')?.hidden === false", null, {
    timeout: LOAD_TIMEOUT,
    polling: 100,
  });
  const fatal = await get<string>(page, "document.getElementById('fatal')?.hidden === false ? document.getElementById('fatal').textContent : ''");
  if (fatal) fail(`the page failed to start: ${fatal}`);
  await frames(page, 4);
}

/** Reopen the page on the live loop (no ?manual) with extra URL options. */
async function openLive(page: Page, query = ""): Promise<void> {
  const url = new URL(page.url());
  url.searchParams.delete("manual");
  url.searchParams.set("live", "");
  for (const [k, v] of new URLSearchParams(query)) url.searchParams.set(k, v);
  await page.goto(url.toString(), NAVIGATE);
  await waitReady(page);
}

/** Press a key and let the loop see it. */
async function key(page: Page, code: string): Promise<void> {
  await page.keyboard.press(code);
  await frames(page, 2);
}

/** Evaluate `expr` with `g` bound to the game. */
const game = <T>(page: Page, expr: string): Promise<T> => get<T>(page, `(() => { const g = __scrim.game; return ${expr}; })()`);
const ME = "g.sim.soldier(g.localId)";
const shots = (page: Page) => game<number>(page, `${ME}.shotCount`);
const tick = (page: Page) => game<number>(page, "g.sim.state.tick");
const where = (page: Page) => game<[number, number]>(page, `[${ME}.x, ${ME}.y]`);
const paused = (page: Page) => game<boolean>(page, "g.paused");

/** Hold a key for `ms` of real time. */
async function hold(page: Page, code: string, ms: number): Promise<void> {
  await page.keyboard.down(code);
  await page.waitForTimeout(ms);
  await page.keyboard.up(code);
  await frames(page, 2);
}

/** A spot on the game left of the drawer and away from the HUD. */
const GAME_SPOT = { x: 420, y: 330 };

async function menus(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { godMode: true, botsAi: false }); g.applySettings(); })()`);
  await page.mouse.move(GAME_SPOT.x, GAME_SPOT.y);
  await frames(page, 3);

  // Sanity: in play a click on the game fires, so the checks below can see a shot.
  let n = await shots(page);
  await page.mouse.click(GAME_SPOT.x, GAME_SPOT.y);
  await frames(page, 4);
  check((await shots(page)) > n, "in play a click on the game fires (live input reaches the gun)");

  // Esc pauses: no ticks over real time, the crosshair hides, the OS cursor is back; Tab shows nothing.
  await key(page, "Escape");
  check((await layer(page)) === "pause" && (await paused(page)), "Esc pauses");
  const t0 = await tick(page);
  await page.waitForTimeout(600);
  check((await tick(page)) === t0, "paused: the sim runs no tick in 0.6 s of real time");
  check(await shown(page, ".crosshair.is-hidden"), "the crosshair hides over the menu");
  check(await get<boolean>(page, "document.body.classList.contains('ui-cursor')"), "the OS cursor is back");
  await page.keyboard.down("Tab");
  await frames(page, 2);
  check(!(await shown(page, '[data-ui="scoreboard"]')), "Tab shows no scoreboard over the pause menu");
  await page.keyboard.up("Tab");
  await page.waitForTimeout(400);
  await snap("pause");

  // A click on Resume closes the menu without a shot; the sim runs again.
  n = await shots(page);
  await page.click('[data-ui="pause"] [data-action="resume"]');
  await frames(page, 4);
  check((await layer(page)) === "none" && !(await paused(page)), "a click on Resume resumes");
  check((await shots(page)) === n, "the click on Resume does not fire");
  const t1 = await tick(page);
  await page.waitForTimeout(300);
  check((await tick(page)) > t1, "the sim ticks again");

  // The trigger held into the menu is not stuck when play resumes.
  await page.mouse.move(GAME_SPOT.x, GAME_SPOT.y);
  await page.mouse.down();
  await frames(page, 3);
  await key(page, "Escape");
  await page.mouse.up();
  await frames(page, 2);
  await key(page, "Escape");
  n = await shots(page);
  await page.waitForTimeout(400);
  check((await layer(page)) === "none" && (await shots(page)) === n, "a trigger released over the menu is not stuck on resume");

  // Space on the focused Resume button resumes and does not fire.
  await key(page, "Escape");
  check((await get<string>(page, "document.activeElement?.dataset?.action ?? ''")) === "resume", "the pause menu opens on Resume");
  n = await shots(page);
  await key(page, "Space");
  await frames(page, 3);
  check((await layer(page)) === "none" && (await shots(page)) === n, "Space on Resume resumes without a shot");

  // Down, Space on Resume resumes but does not respawn: the key that closed a menu never reaches the game.
  await run(page, `(() => { const g = __scrim.game; const m = ${ME}; m.alive = false; m.hp = 0; m.respawnTimer = g.sim.rules.respawnDelay; })()`);
  await page.waitForTimeout(800);
  await key(page, "Escape");
  await key(page, "Space");
  await frames(page, 3);
  check((await layer(page)) === "none" && !(await game<boolean>(page, `${ME}.alive`)), "down: Space on Resume resumes without respawning");
  await key(page, "Space");
  await frames(page, 2);
  check(await game<boolean>(page, `${ME}.alive`), "and Space in play respawns");
  await page.mouse.move(GAME_SPOT.x, GAME_SPOT.y);

  // Settings: Esc goes back to the menu, Esc again resumes.
  await key(page, "Escape");
  await page.click('[data-ui="pause"] [data-action="settings"]');
  await frames(page, 2);
  check((await layer(page)) === "settings" && (await paused(page)), "Settings opens, still paused");
  await key(page, "Escape");
  check((await layer(page)) === "pause", "Esc: back to the menu");
  await key(page, "Escape");
  check((await layer(page)) === "none" && !(await paused(page)), "Esc again: back in play");

  // F1 from the pause menu opens the drawer: the world runs, the player's keys are held, clicks never fire.
  await key(page, "Escape");
  await key(page, "F1");
  check((await layer(page)) === "panel" && !(await paused(page)), "F1 from the pause menu opens the sandbox drawer and unpauses");
  const t2 = await tick(page);
  await page.waitForTimeout(300);
  check((await tick(page)) > t2, "the world runs behind the drawer");
  const p0 = await where(page);
  await hold(page, "KeyD", 400);
  const p1 = await where(page);
  check(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 0.01, "D does not move the player while the drawer is open");
  n = await shots(page);
  await page.mouse.click(GAME_SPOT.x, GAME_SPOT.y);
  await frames(page, 4);
  check((await shots(page)) === n, "a click on the game beside the drawer does not fire");
  await page.keyboard.down("Tab");
  await frames(page, 2);
  check(await shown(page, '[data-ui="scoreboard"]'), "Tab shows the scoreboard beside the drawer");
  await page.keyboard.up("Tab");
  await frames(page, 2);
  check(!(await shown(page, '[data-ui="scoreboard"]')), "and releasing Tab hides it");
  await page.waitForTimeout(400);
  await snap("panel");
  // A drag that starts on the drawer and ends over the game does not fire either.
  const knob = await get<{ x: number; y: number }>(
    page,
    `(() => { const b = document.querySelector('[data-ui="sandbox"] .k-slider[data-control="hour"]').getBoundingClientRect(); return { x: b.left + 8, y: b.top + b.height / 2 }; })()`,
  );
  n = await shots(page);
  await page.mouse.move(knob.x, knob.y);
  await page.mouse.down();
  await page.mouse.move(GAME_SPOT.x, GAME_SPOT.y, { steps: 6 });
  await frames(page, 3);
  await page.mouse.up();
  await frames(page, 3);
  check((await shots(page)) === n, "a drag from the drawer onto the game does not fire");
  await key(page, "Escape");
  check((await layer(page)) === "none" && (await game<boolean>(page, "g.controls.enabled")), "Esc closes the drawer and hands the controls back");
  await hold(page, "KeyD", 400);
  const p2 = await where(page);
  check(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) > 0.3, "and D moves the player again");

  // Leaving the window pauses, from play and from the drawer (which alone does not stop the world).
  await run(page, `window.dispatchEvent(new Event("blur"))`);
  await frames(page, 2);
  check((await layer(page)) === "pause" && (await paused(page)), "leaving the window pauses");
  await key(page, "Escape");
  await key(page, "F1");
  await run(page, `window.dispatchEvent(new Event("blur"))`);
  await frames(page, 2);
  check((await layer(page)) === "pause" && (await paused(page)), "leaving the window with the drawer open pauses too");
  await key(page, "Escape");
}

/** The settings page's state and a setting's value (the page is built when Settings is first opened). */
const settings = (page: Page): Promise<{ open: boolean; tab: string; focus: number }> => get<string>(page, "JSON.stringify(__scrim.ext.settings.state())").then((s) => JSON.parse(s));
/** On the settings page: tab `tab`, the focus on the row of setting `id`. */
async function row(page: Page, tab: string, id: string): Promise<void> {
  const at = await get<number>(page, `(() => { __scrim.ext.settings.go(${js(tab)}, 0); return [...document.querySelectorAll('.settings-rows > [data-setting], .settings-rows > .settings-reset')].findIndex((n) => n.dataset.setting === ${js(id)}); })()`);
  await run(page, `__scrim.ext.settings.go(${js(tab)}, ${at})`);
  await frames(page, 2);
}

/** Settings changed through the menus as a player would, then a real reload: the settings are back and applied, the sandbox rules are not. */
async function persistence(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await key(page, "Escape");
  await page.click('[data-ui="pause"] [data-action="settings"]');
  await frames(page, 2);
  // The keyboard: E to Audio, the focus on Master; → twice: 0.80 → 0.90.
  await key(page, "KeyE");
  check((await settings(page)).tab === "audio", "E turns the settings to Audio");
  await key(page, "ArrowRight");
  await key(page, "ArrowRight");
  // The pointer: a click on a switch flips it; a click on a choice's arrow steps it.
  await row(page, "game", "game.damage_numbers");
  await page.click('[data-setting="game.damage_numbers"]');
  await page.click('[data-setting="game.shake"]');
  await row(page, "video", "video.quality");
  await page.click('[data-setting="video.quality"] .k-chev[data-dir="-1"]');
  await frames(page, 2);
  check((await get<string>(page, "__scrim.ext.settings.get('video.quality')")) === "medium", "a click on the preset's arrow steps it to Medium");
  // The view, by its slider: dragged to 18 tiles of its 12–26.
  await row(page, "game", "game.view");
  const track = await get<{ x: number; y: number; w: number }>(page, `(() => { const t = document.querySelector('[data-setting="game.view"] .k-slider-track').getBoundingClientRect(); return { x: t.left, y: t.top + t.height / 2, w: t.width }; })()`);
  const view = SETTINGS.get("game.view");
  const range = { min: view.min ?? 0, max: view.max ?? 1 };
  await page.mouse.move(track.x + 2, track.y);
  await page.mouse.down();
  await page.mouse.move(track.x + (track.w * (18 - range.min)) / (range.max - range.min), track.y, { steps: 5 });
  await page.mouse.up();
  await frames(page, 2);
  check(Math.abs((await get<number>(page, "__scrim.ext.settings.get('game.view')")) - 18) < 0.26, `the View slider dragged to 18 tiles (${await get<number>(page, "__scrim.ext.settings.get('game.view')")})`);
  await run(page, "__scrim.ext.settings.set('game.view', 18)");
  await page.mouse.move(GAME_SPOT.x, GAME_SPOT.y);
  await key(page, "Escape");
  await key(page, "Escape");
  await key(page, "F1");
  await page.click('[data-ui="sandbox"] [data-control="sound-pings"]');
  await page.click('[data-ui="sandbox"] [data-control="god-mode"]');
  await page.click('[data-ui="sandbox"] [data-control="time-of-day-noon"]');
  await frames(page, 2);
  await key(page, "Escape");
  const before = await game<Record<string, unknown>>(page, "({ ...g.settings })");

  await page.reload(NAVIGATE);
  await waitReady(page);
  const s = await game<{ master: number; dn: boolean; view: number; camView: number; shake: number; pings: boolean; god: boolean; ruleGod: boolean; hour: number; quality: string; bloom: number }>(
    page,
    "({ master: g.settings.volumeMaster, dn: g.settings.damageNumbers, view: g.settings.viewHeight, camView: g.camera.baseViewHeight, shake: g.camera.shakeScale, pings: g.settings.soundPings, god: g.settings.godMode, ruleGod: g.sim.rules.godMode, hour: g.settings.timeOfDay, quality: g.settings.graphicsQuality, bloom: g.renderer.bloomLevels })",
  );
  check(Math.abs(s.master - 0.9) < 1e-6, `after a reload the master volume is back (${s.master}; set ${before.volumeMaster})`);
  check(!s.dn, "damage numbers stay off");
  check(s.view === 18 && s.camView === 18, `the camera view is back and applied (${s.view} tiles, the camera shows ${s.camView})`);
  check(s.shake === 0, "screen shake stays off (the camera's shake scale is 0)");
  check(!s.pings, "sound pings stay off (set in the sandbox drawer)");
  check(s.quality === "medium" && s.bloom === 5, `the graphics quality stays Medium and is applied (${s.bloom} bloom levels)`);
  check(!s.god && !s.ruleGod && s.hour === 18, "sandbox rules start fresh: no god mode, golden hour");

  // The menus show what was loaded.
  await key(page, "Escape");
  await page.click('[data-ui="pause"] [data-action="settings"]');
  await frames(page, 2);
  await row(page, "game", "game.view");
  const shownValues = await get<{ view: string; dn: string; shake: string; changed: boolean }>(
    page,
    `(() => { const q = (id) => document.querySelector('[data-setting="' + id + '"]'); const value = (id) => q(id).querySelector(".k-field-value")?.textContent ?? "";
      return { view: value("game.view"), dn: q("game.damage_numbers").querySelector(".k-toggle").getAttribute("aria-checked"), shake: q("game.shake").querySelector(".k-toggle").getAttribute("aria-checked"), changed: q("game.view").classList.contains("is-changed") }; })()`,
  );
  check(shownValues.view.includes("18") && shownValues.dn === "false" && shownValues.shake === "false", `the settings page shows the loaded values (${js(shownValues)})`);
  await page.waitForTimeout(400);
  await snap("settings-reloaded");
  await key(page, "Escape");
  await key(page, "Escape");

  // Garbage in storage: the page still starts, known values are clamped, bad ones dropped.
  await run(page, `localStorage.setItem("scrim:settings:v2", JSON.stringify({ "audio.master": "loud", "game.view": 400, "game.hit_flash": 1, "rules.sound_pings": true }))`);
  await page.reload(NAVIGATE);
  await waitReady(page);
  const junk = await game<{ master: number; view: number; flash: boolean; pings: boolean }>(page, "({ master: g.settings.volumeMaster, view: g.camera.baseViewHeight, flash: g.settings.hitFlash, pings: g.settings.soundPings })");
  check(junk.master === 0.8 && junk.view === 26 && junk.flash && junk.pings, `stored garbage: defaults kept, the view clamped to 26 (${js(junk)})`);
  await run(page, `localStorage.setItem("scrim:settings:v2", "{not json")`);
  await page.reload(NAVIGATE);
  await waitReady(page);
  check((await game<number>(page, "g.camera.baseViewHeight")) === 15, "unreadable storage: the page starts on the defaults");
  // What an older page kept (by the settings' field names) is moved over once.
  await run(page, `(() => { localStorage.removeItem("scrim:settings:v2"); localStorage.setItem("scrim:settings:v1", JSON.stringify({ volumeMaster: 0.5, viewHeight: 20, graphicsQuality: "low" })); })()`);
  await page.reload(NAVIGATE);
  await waitReady(page);
  const old = await game<{ master: number; view: number; quality: string; v1: string | null; v2: string | null }>(page, "({ master: g.settings.volumeMaster, view: g.camera.baseViewHeight, quality: g.settings.graphicsQuality, v1: localStorage.getItem('scrim:settings:v1'), v2: localStorage.getItem('scrim:settings:v2') })");
  check(old.master === 0.5 && old.view === 20 && old.quality === "low" && old.v1 === null && (old.v2 ?? "").includes('"audio.master":0.5'), `what an older page kept is moved over (${js(old)})`);
  await run(page, `localStorage.removeItem("scrim:settings:v2")`);
}

export const UI_LIVE_SCENARIOS: Scenarios = {
  /** The menus on the live loop, then the settings across real reloads. */
  async "ui-live"(page, snap) {
    await openLive(page, "ai=0");
    await menus(page, snap);
    await persistence(page, snap);
  },
};
