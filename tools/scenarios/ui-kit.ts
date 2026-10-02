/**
 * Helpers for the ui track's shot scenarios (tools/scenarios/ui.ts): stepping
 * the manual clock, pressing keys, reading the overlay, settling CSS
 * animations before a frame, close-up clips and checks that fail the run.
 */
import type { Page } from "playwright-core";
import { fail, PAGE_TIMEOUT, reopen, run, type Scenarios } from "./common";

export const js = (v: unknown): string => JSON.stringify(v);

/**
 * The scenarios with the longer PAGE_TIMEOUT (common.ts) for every wait: the GPU is shared with other runs, so
 * Playwright's 30 s can be short (tools/shot.ts now gives every page this default too).
 */
export function patient(list: Scenarios): Scenarios {
  const out: Record<string, Scenarios[string]> = {};
  for (const [name, scenario] of Object.entries(list)) {
    out[name] = async (page, snap) => {
      page.setDefaultTimeout(PAGE_TIMEOUT);
      await scenario(page, snap);
    };
  }
  return out;
}

/** Evaluate and return a value. */
export const get = <T>(page: Page, expr: string): Promise<T> => run(page, expr) as Promise<T>;

/** Advance the game (manual mode) by `seconds` at 30 fps. */
export const step = (page: Page, seconds: number, command?: object): Promise<unknown> =>
  run(page, `__scrim.debugStep(${seconds}, 30${command ? `, ${js(command)}` : ""})`);

/**
 * Finish CSS entry animations and transitions before a snap. In ?manual the
 * page draws no frames of its own between debugSteps, so an animation that
 * starts then waits for a start time that never comes (live play is fine).
 */
export const settle = (page: Page, keep: readonly string[] = []): Promise<unknown> =>
  run(
    page,
    `document.getAnimations().forEach((a) => { try { if (!${js(keep)}.includes(a.animationName) && a.effect?.getTiming().iterations !== Infinity) a.finish(); } catch {} })`,
  );

/** Settle (keeping the named animations where they are: a hit marker's flash), then save a frame. */
export async function shot(page: Page, snap: (name: string) => Promise<void>, name: string, keep: readonly string[] = []): Promise<void> {
  await settle(page, keep);
  await snap(name);
}

let clips = 0;
/** A close-up (1:1 pixels) of part of the page, next to the harness's frames. */
export async function clip(page: Page, name: string, x: number, y: number, w: number, h: number): Promise<void> {
  const dir = process.argv[3] ?? "/tmp/scrim-shots";
  const file = `${dir}/${process.argv[2] ?? "ui"}-zoom-${String(clips++).padStart(2, "0")}-${name}.png`;
  await page.screenshot({ path: file, clip: { x: Math.max(0, x), y: Math.max(0, y), width: w, height: h } });
  console.log(`saved ${file}`);
}

/** Press a key and let one frame see it. */
export async function press(page: Page, key: string): Promise<void> {
  await page.keyboard.press(key);
  await step(page, 1 / 30);
}

/** A still world: bots idle (AI off), fog of war on, golden hour unless asked. */
export async function stage(page: Page, opts: { time?: string; fog?: boolean } = {}): Promise<void> {
  await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { botsAi: false, fogOfWar: ${opts.fog ?? true} }); g.applySettings(); __scrim.timeOfDay(${js(opts.time ?? "golden")}); })()`);
}

/** Ids of the local player and the first enemy. */
export async function ids(page: Page): Promise<{ me: number; enemy: number }> {
  return get(page, `(() => { const g = __scrim.game; const me = g.localId; const e = g.sim.state.soldiers.find((s) => s.team !== g.sim.soldier(me).team); return { me, enemy: e ? e.id : -1 }; })()`);
}

export const layer = (page: Page): Promise<string> => get(page, "__scrim.ext.ui.layer()");
/** The focused control's data-control name (or its tag). */
export const focused = (page: Page): Promise<string> => get(page, `(() => { const a = document.activeElement; return a?.dataset?.control ?? a?.tagName ?? ""; })()`);
export const text = (page: Page, sel: string): Promise<string> => get(page, `document.querySelector(${js(sel)})?.textContent ?? ""`);
export const shown = (page: Page, sel: string): Promise<boolean> => get(page, `(() => { const n = document.querySelector(${js(sel)}); return !!n && !n.hidden && n.offsetParent !== null; })()`);

export function check(ok: boolean, what: string): void {
  if (ok) console.log(`[ui] ok: ${what}`);
  else fail(what);
}

/** Viper stands in plain sight east of the spawn; the player aims near (or, with `onTarget`, at) him. */
export async function faceViper(page: Page, onTarget = false): Promise<{ me: number; enemy: number }> {
  const who = await ids(page);
  await run(page, `__scrim.teleport(9.5, 16.5, ${who.enemy})`);
  await run(page, onTarget ? `__scrim.setAim(9.5, 16.5)` : `__scrim.setAim(8.2, 17.2)`);
  return who;
}

/** The settings page's state (ui/settings/screen.ts: its tab, the row in focus, a key waited for, a question asked). */
export const settingsState = (page: Page): Promise<{ open: boolean; tab: string; focus: number; slot: number; capturing: boolean; asking: string | null }> =>
  get<string>(page, "JSON.stringify(__scrim.ext.settings.state())").then((s) => JSON.parse(s));

/** From the pause menu (opened first, in play): its Settings, by a click. */
export async function openSettings(page: Page): Promise<void> {
  if ((await layer(page)) === "none") await press(page, "Escape");
  await page.click('[data-ui="pause"] [data-action="settings"]');
  await step(page, 1 / 30);
}

/** A setting's value on the settings page (it must have been opened once: the page is built then). */
export const settingOf = <T>(page: Page, id: string): Promise<T> => get<T>(page, `__scrim.ext.settings.get(${js(id)})`);

/** Set a setting as a row of the settings page would — applied at once, kept —, then let a frame see it. */
export async function setting(page: Page, id: string, value: string | number | boolean): Promise<void> {
  await run(page, `__scrim.ext.settings.set(${js(id)}, ${js(value)})`);
  await step(page, 1 / 30);
}

/** On the settings page: tab `tab` with the focus on the row of setting `id`. */
export async function settingsRow(page: Page, tab: string, id: string): Promise<void> {
  // (A tab's rows are on the page once the tab is open.)
  const at = await get<number>(page, `(() => { __scrim.ext.settings.go(${js(tab)}, 0); return [...document.querySelectorAll('.settings-rows > [data-setting], .settings-rows > .settings-reset')].findIndex((n) => n.dataset.setting === ${js(id)}); })()`);
  await run(page, `__scrim.ext.settings.go(${js(tab)}, ${at})`);
  await step(page, 1 / 30);
}

/** Click a sandbox or settings control by its data-control name, then let a frame see it. */
export async function control(page: Page, root: string, name: string): Promise<void> {
  await page.click(`[data-ui="${root}"] [data-control="${name}"]`);
  await step(page, 1 / 30);
}

/** Set a panel's slider (the kit's, by its data-control name) to `value`: a press on its track where that value lies, as a player's. */
export async function slide(page: Page, root: string, name: string, value: number): Promise<void> {
  const track = await get<{ x: number; y: number; w: number; min: number; max: number }>(
    page,
    `(() => { const s = document.querySelector('[data-ui="${root}"] .k-slider[data-control="${name}"]'); s.scrollIntoView({ block: "center" }); const t = s.querySelector(".k-slider-track").getBoundingClientRect(); return { x: t.left, y: t.top + t.height / 2, w: t.width, min: Number(s.dataset.min), max: Number(s.dataset.max) }; })()`,
  );
  await page.mouse.move(track.x + (track.w * (value - track.min)) / (track.max - track.min), track.y);
  await page.mouse.down();
  await page.mouse.up();
  await step(page, 1 / 30);
}

/**
 * The DOM mutations in #ui while the game runs `seconds` (manual clock), as "attribute@class" / "childList@class"
 * strings: the HUD updates every frame but should touch the DOM only when something changed.
 */
export async function domWrites(page: Page, seconds: number): Promise<string[]> {
  await run(
    page,
    `(() => { const log = (window.__uiWrites = []); const note = (rs) => { for (const r of rs) { const t = r.target.nodeType === 1 ? r.target : r.target.parentElement; log.push(r.type + (r.attributeName ? ":" + r.attributeName : "") + "@" + (t?.getAttribute("class") || t?.nodeName)); } }; const o = new MutationObserver(note); o.observe(document.getElementById("ui"), { subtree: true, attributes: true, childList: true, characterData: true }); window.__uiObserver = { o, note }; })()`,
  );
  await step(page, seconds);
  return get<string[]>(page, `(() => { const { o, note } = window.__uiObserver; note(o.takeRecords()); o.disconnect(); return window.__uiWrites; })()`);
}

/**
 * Every listed element (the visible ones) lies inside the window and no two overlap. Names the offenders.
 */
export async function checkLayout(page: Page, what: string, selectors: readonly string[]): Promise<void> {
  await settle(page);
  const boxes = await get<{ sel: string; x: number; y: number; r: number; b: number }[]>(
    page,
    `${js(selectors)}.flatMap((sel) => { const n = document.querySelector(sel); if (!n || n.offsetParent === null) return []; const b = n.getBoundingClientRect(); return [{ sel, x: b.left, y: b.top, r: b.right, b: b.bottom }]; })`,
  );
  const size = await get<{ w: number; h: number }>(page, "({ w: innerWidth, h: innerHeight })");
  const out = boxes.filter((b) => b.x < -0.5 || b.y < -0.5 || b.r > size.w + 0.5 || b.b > size.h + 0.5).map((b) => b.sel);
  const overlaps: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const c = boxes[j]!;
      if (a.x < c.r - 0.5 && c.x < a.r - 0.5 && a.y < c.b - 0.5 && c.y < a.b - 0.5) overlaps.push(`${a.sel} × ${c.sel}`);
    }
  }
  check(out.length === 0, `${what} at ${size.w}×${size.h}: inside the window${out.length ? ` (out: ${out.join(", ")})` : ""}`);
  check(overlaps.length === 0, `${what} at ${size.w}×${size.h}: nothing overlaps${overlaps.length ? ` (${overlaps.join("; ")})` : ""}`);
}

/**
 * A busy moment for layout shots: counted ammo on a low magazine (a hint), a teammate and Viper in sight,
 * a burst into Viper (hit marker, damage number) and four rows in the kill feed (dummies falling far away).
 */
export async function fillScene(page: Page): Promise<void> {
  const { me, enemy } = await faceViper(page, true);
  await run(
    page,
    `(() => { const g = __scrim.game; const mate = g.sim.state.soldiers.find((s) => s.team === g.sim.soldier(${me}).team && s.id !== ${me}); if (mate) g.teleport(6.5, 19.5, mate.id); g.settings.infiniteAmmo = false; g.applySettings(); __scrim.carried(0, ${me}).mag = 6; })()`,
  );
  await step(page, 0.3);
  await step(page, 0.1, { buttons: 1 });
  await run(
    page,
    `(() => { const g = __scrim.game; const s = g.sim.state.soldiers; const d = g.sim.state.entities.filter((e) => e.kind === "dummy"); const kill = (k, v, source) => g.sim.events.emit("death", { victimId: d[v].id, victimKind: "dummy", killerId: k, source, x: -50, y: -50, angle: 0, headshot: false });
      kill(s[s.length - 1].id, 0, "longshot"); kill(s[1].id, 1, "scattergun"); kill(${me}, 2, "knife"); kill(${enemy}, 3, "he"); })()`,
  );
  await step(page, 1 / 30);
}

/** Two bots a side (the scoreboard wants a crowd): the page reloads, builds and warms up again (common.ts reopen). */
export async function reopenWithBots(page: Page): Promise<void> {
  await reopen(page, "bots=2v3");
}
