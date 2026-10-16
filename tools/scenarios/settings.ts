/**
 * The settings page's scenario (docs/plan/milestones/shell.md SH.4, SH.6):
 * the page over the main menu's live scene and over a paused match, driven
 * as a player would — the keyboard through its tabs and rows, the pointer on
 * a slider, a key rebound — with what each change does checked through the
 * page (the renderer's budgets, the audio's levels, the devices' table), and
 * the page's layout checked by its boxes: every part inside the screen,
 * nothing clipped, nothing over anything else. A check that fails, fails the
 * run.
 *
 *   SHOT_W=1920 SHOT_H=1080 bun tools/shot.ts settings [outDir]
 *
 * Stills (SETTINGS_STILLS=video,controls,audio,pause,results limits them;
 * `none`: the checks alone, at any SHOT_W × SHOT_H): the Video tab, the
 * Controls tab while a key is waited for, the Audio tab; the pause menu over
 * a match; a match's results. `game` (asked for by name): the Game tab, the
 * crosshair's row in focus.
 */
import type { Page } from "playwright-core";
import { asDesktop, fail, reopen, run, viewport, warmUp, type Scenarios } from "./common";
import { settle } from "./ui-kit";

const check = (ok: boolean, what: string): void => {
  if (ok) console.log(`[settings] ok: ${what}`);
  else fail(what);
};

const json = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;
const step = (page: Page, seconds: number): Promise<unknown> => run(page, `__scrim.debugStep(${seconds})`);

interface PageState {
  open: boolean;
  tab: string;
  focus: number;
  slot: number;
  capturing: boolean;
  asking: string | null;
}

const state = (page: Page): Promise<PageState> => json(page, "__scrim.ext.settings.state()");
const value = (page: Page, id: string): Promise<unknown> => json(page, `__scrim.ext.settings.get(${JSON.stringify(id)})`);

interface Box {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Its text is cut (it scrolls inside its box). */
  cut: boolean;
  /** The smallest print in it (px). */
  font: number;
}

/** The boxes of the page's parts that are shown (px), and whether any text in them is cut. */
async function boxes(page: Page, selectors: readonly string[]): Promise<Box[]> {
  return json(
    page,
    `(${JSON.stringify(selectors)}).flatMap((q) => [...document.querySelectorAll(q)].flatMap((n, i, all) => {
      if (n.offsetParent === null && getComputedStyle(n).position !== "fixed") return [];
      const b = n.getBoundingClientRect();
      if (b.width === 0 && b.height === 0) return [];
      const cut = n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflow !== "visible" && n.clientWidth > 0;
      return [{ name: all.length > 1 ? q + "#" + i : q, x: b.left, y: b.top, w: b.width, h: b.height, cut, font: parseFloat(getComputedStyle(n).fontSize) }];
    }))`,
  );
}

/**
 * The settings page's layout: its parts inside the screen and in order down the page, the rows inside their
 * viewport's width, no value cut, no print under 11 px, the bar under the open tab.
 */
async function checkPage(page: Page, label: string): Promise<void> {
  const { w, h } = viewport();
  const unit = (await run(page, "parseFloat(getComputedStyle(document.querySelector('.settings')).fontSize)")) as number;
  const parts = await boxes(page, [".settings-head", ".settings-tabs", ".settings-body", ".settings-help", ".settings-foot", ".settings-facts:not(.is-off)", ".settings-hints", ".k-modal-card"]);
  const u = (v: number): string => (v / unit).toFixed(1);
  console.log(`[settings] ${label}: unit ${unit.toFixed(2)} px; ${parts.map((b) => `${b.name.replace(".settings-", "")} ${u(b.x)},${u(b.y)} ${u(b.w)}×${u(b.h)}`).join(" | ")}`);
  for (const b of parts) check(b.x >= -0.5 && b.y >= -0.5 && b.x + b.w <= w + 0.5 && b.y + b.h <= h + 0.5, `${label}: ${b.name} is inside the screen`);
  const by = (name: string): Box | undefined => parts.find((b) => b.name === name);
  const below = (a: string, b: string): void => {
    const [top, bottom] = [by(a), by(b)];
    if (top && bottom) check(top.y + top.h <= bottom.y + 0.5, `${label}: ${b} is below ${a}`);
  };
  below(".settings-head", ".settings-tabs");
  below(".settings-tabs", ".settings-body");
  below(".settings-body", ".settings-help");
  below(".settings-help", ".settings-foot");
  const [facts, hints] = [by(".settings-facts:not(.is-off)"), by(".settings-hints")];
  if (facts && hints) check(facts.x + facts.w <= hints.x, `${label}: the foot's print is clear of the keys`);
  // Every row that shows: inside the viewport's width, its value not cut, its print large enough to read.
  const body = by(".settings-body");
  const rows = await boxes(page, [".settings-rows > .k-field", ".settings-rows .k-field-value", ".settings-rows .k-field-label", ".settings-rows .k-slot", ".settings-group", ".k-tab", ".k-tab-index", ".settings-help", ".settings-facts > span", ".settings-hints .k-label"]);
  const visible = rows.filter((b) => !body || !b.name.startsWith(".settings-rows") || (b.y + b.h > body.y && b.y < body.y + body.h));
  // (The GPU's name at the foot gives way by design where the foot is short: it ends in an ellipsis, never mid-letter.)
  const cut = visible.filter((b) => b.cut && b.name !== ".settings-facts > span#0").map((b) => b.name);
  check(cut.length === 0, `${label}: no print is cut${cut.length ? ` (${cut.join(", ")})` : ""}`);
  const small = visible.filter((b) => b.font < 11 * (h / 720) - 0.6).map((b) => `${b.name} ${b.font.toFixed(1)}px`);
  check(small.length === 0, `${label}: no print is under 11 px at 720p${small.length ? ` (${small.slice(0, 6).join(", ")})` : ""}`);
  if (body) {
    const wide = visible.filter((b) => b.name.startsWith(".settings-rows") && (b.x < body.x - 0.5 || b.x + b.w > body.x + body.w + 0.5)).map((b) => b.name);
    check(wide.length === 0, `${label}: the rows lie inside their column${wide.length ? ` (${wide.join(", ")})` : ""}`);
  }
  // Turned by the keyboard, the page stops with a whole row at its top: none is cut through its print.
  if (body) {
    const lines = await boxes(page, [".settings-rows > .k-field", ".settings-rows > .settings-group"]);
    const cutAtTop = lines.filter((b) => b.y < body.y - 1 && b.y + b.h > body.y + 1).map((b) => b.name);
    check(cutAtTop.length === 0, `${label}: no row is cut by the page's top edge${cutAtTop.length ? ` (${cutAtTop.join(", ")})` : ""}`);
  }
  // The row in focus is in view, whole.
  const focus = await boxes(page, [".settings-rows .is-focus"]);
  if (body && focus[0]) check(focus[0].y >= body.y - 0.5 && focus[0].y + focus[0].h <= body.y + body.h + 0.5, `${label}: the row in focus is in view`);
  // The tabs' bar lies under the open tab.
  const mark = await json<{ tab: number[]; bar: number[] } | null>(
    page,
    `(() => { const t = document.querySelector('.settings .k-tab.is-on'); const m = document.querySelector('.settings .k-tabs-mark'); if (!t || !m) return null; const a = t.getBoundingClientRect(); const b = m.getBoundingClientRect(); return { tab: [a.left, a.width], bar: [b.left, b.width] }; })()`,
  );
  if (mark) check(Math.abs(mark.tab[0]! - mark.bar[0]!) < 1.5 && Math.abs(mark.tab[1]! - mark.bar[1]!) < 1.5, `${label}: the bar lies under the open tab (${mark.bar.map((v) => v.toFixed(0)).join("+")} / ${mark.tab.map((v) => v.toFixed(0)).join("+")})`);
}

/** The boxes named `names` among `parts`, each inside the screen. */
function inside(parts: readonly Box[], label: string): void {
  const { w, h } = viewport();
  for (const b of parts) check(b.x >= -0.5 && b.y >= -0.5 && b.x + b.w <= w + 0.5 && b.y + b.h <= h + 0.5, `${label}: ${b.name} is inside the screen`);
}

/** No two of `parts` lie over one another. */
function apart(parts: readonly Box[], label: string): void {
  const over: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const [a, c] = [parts[i]!, parts[j]!];
      if (a.x < c.x + c.w - 0.5 && c.x < a.x + a.w - 0.5 && a.y < c.y + c.h - 0.5 && c.y < a.y + a.h - 0.5) over.push(`${a.name} × ${c.name}`);
    }
  }
  check(over.length === 0, `${label}: nothing lies over anything else${over.length ? ` (${over.join("; ")})` : ""}`);
}

/** The pause menu's layout: its parts inside the screen and apart, its entries one under another, no print cut or too small. */
async function checkPause(page: Page, label: string): Promise<void> {
  const { h } = viewport();
  const parts = await boxes(page, [".pause-section", ".pause-where", ".pause-list", ".pause-blurb", ".pause-hints"]);
  const unit = (await run(page, "parseFloat(getComputedStyle(document.querySelector('.pause')).fontSize)")) as number;
  console.log(`[settings] ${label}: unit ${unit.toFixed(2)} px; ${parts.map((b) => `${b.name.replace(".pause-", "")} ${(b.x / unit).toFixed(1)},${(b.y / unit).toFixed(1)} ${(b.w / unit).toFixed(1)}×${(b.h / unit).toFixed(1)}`).join(" | ")}`);
  check(parts.length === 5, `${label}: the section, the place, the list, its line and the keys are all up (${parts.length})`);
  inside(parts, label);
  apart(parts, label);
  const entries = await boxes(page, [".pause-list .k-entry"]);
  check(entries.every((e, i) => i === 0 || e.y >= entries[i - 1]!.y + entries[i - 1]!.h - 0.5), `${label}: the entries stand one under another`);
  const print = await boxes(page, [".pause-place", ".pause-game", ".pause-blurb", ".pause-list .k-entry-label", ".pause-list .k-entry-index", ".pause-hints .k-label"]);
  const cut = print.filter((b) => b.cut).map((b) => b.name);
  check(cut.length === 0, `${label}: no print is cut${cut.length ? ` (${cut.join(", ")})` : ""}`);
  const small = print.filter((b) => b.font < 11 * (h / 720) - 0.6).map((b) => `${b.name} ${b.font.toFixed(1)}px`);
  check(small.length === 0, `${label}: no print is under 11 px at 720p${small.length ? ` (${small.join(", ")})` : ""}`);
}

/** The results' layout: the banner inside the screen, its plates in a row under its body, apart. */
async function checkResults(page: Page, label: string): Promise<void> {
  const parts = await boxes(page, [".mode-banner", ".mode-banner-body", ".mode-actions", ".mode-actions .k-plate"]);
  const unit = (await run(page, "parseFloat(getComputedStyle(document.querySelector('.mode-banner')).fontSize)")) as number;
  console.log(`[settings] ${label}: unit ${unit.toFixed(2)} px; ${parts.map((b) => `${b.name.replace(".mode-", "")} ${(b.x / unit).toFixed(1)},${(b.y / unit).toFixed(1)} ${(b.w / unit).toFixed(1)}×${(b.h / unit).toFixed(1)}`).join(" | ")}`);
  inside(parts, label);
  const body = parts.find((b) => b.name === ".mode-banner-body");
  const plates = parts.filter((b) => b.name.startsWith(".mode-actions .k-plate"));
  check(plates.length === 2 && !!body && plates.every((p) => p.y >= body.y + body.h - 0.5), `${label}: the plates stand under the result`);
  apart(plates, label);
  check(plates.length === 2 && Math.abs(plates[0]!.y - plates[1]!.y) < 1 && Math.abs(plates[0]!.w - plates[1]!.w) < 1, `${label}: the two plates stand in a row, alike`);
  const cut = (await boxes(page, [".mode-title", ".mode-detail", ".mode-actions .k-plate", ".mode-place-name"])).filter((b) => b.cut).map((b) => b.name);
  check(cut.length === 0, `${label}: no print is cut${cut.length ? ` (${cut.join(", ")})` : ""}`);
}

export const SETTINGS_SCENARIOS: Scenarios = {
  async settings(page, snap) {
    const stills = (process.env.SETTINGS_STILLS ?? "video,controls,audio,pause,results").split(",");
    const { w, h } = viewport();
    const size = `${w}x${h}`;
    // The page as the desktop app's (a stand-in for its bridge): the menus have Quit, the settings the window's row.
    if (!(await run(page, "!!(window.__scrim && __scrim.ext.shell)"))) {
      await asDesktop(page);
      await reopen(page, "menu=1");
    }
    await run(page, "document.fonts.ready.then(() => true)");
    await step(page, 9);
    await warmUp(page);

    // ---------------------------------------------------------------- from the main menu
    // (Play, Join a server, Settings: two down.)
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    let s = await state(page);
    check(s.open && s.tab === "video" && s.focus === 0, `Settings opens the page on Video (${JSON.stringify(s)})`);
    check((await run(page, "document.querySelector('.settings').parentElement.id")) === "shell", "it lies over the menu, in the menu's own frame");
    const tabs = (await run(page, "[...document.querySelectorAll('.settings .k-tab-label')].map((n) => n.textContent)")) as string[];
    check(tabs.join() === "Video,Audio,Controls,Game,Accessibility", `its tabs: ${tabs.join(", ")}`);
    await settle(page);
    await checkPage(page, `video ${size}`);

    // The keyboard alone: down the rows, a preset stepped — and the scene behind takes it at once.
    const budgets = (): Promise<{ q: string; scale: number; lights: number; lit: number; bloom: number }> =>
      json(page, "(() => { const g = __scrim.game; return { q: g.settings.graphicsQuality, scale: g.perf.maxScale, lights: g.builder.lightBudget, lit: g.lit.budget, bloom: g.renderer.bloomLevels }; })()");
    await page.keyboard.press("ArrowLeft");
    let b = await budgets();
    check((await value(page, "video.quality")) === "medium" && b.q === "medium" && b.scale === 0.85 && b.lights === 12 && b.bloom === 5, `Left on Quality: Medium, and the scene behind draws it (${JSON.stringify(b)})`);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    b = await budgets();
    check(Math.abs((b.scale as number) - 0.75) < 1e-6 && b.q === "custom" && (await value(page, "video.quality")) === "custom", `Resolution stepped by itself: ${b.scale}, the quality reads Custom`);
    // R: the row back to its default; then the preset back to High from its own row.
    await page.keyboard.press("KeyR");
    check((await value(page, "video.scale")) === 1, "R puts the row in focus back to its default");
    await page.keyboard.press("ArrowUp");
    check((await value(page, "video.quality")) === "custom", "one part at its default is not the preset: still Custom");
    await page.keyboard.press("ArrowLeft");
    b = await budgets();
    check(b.q === "high" && b.lights >= 16 && b.scale === 1 && b.bloom === 6, `Left from Custom: High, the last preset (${JSON.stringify(b)})`);
    // The window's row (the desktop app's bridge is there): stepped, the app is asked; the app's own change (F11) shows.
    const windowRow = await json<number>(page, "[...document.querySelectorAll('.settings-rows > [data-setting], .settings-rows > .settings-reset')].findIndex((n) => n.dataset.setting === 'video.window')");
    check(windowRow > 0, "inside the desktop app the Video tab has the window's row");
    await run(page, `__scrim.ext.settings.go("video", ${windowRow})`);
    await page.keyboard.press("ArrowRight");
    await run(page, "new Promise((r) => setTimeout(r, 0))");
    check((await json<string[]>(page, "__desktop.calls")).join() === "mode:borderless" && (await value(page, "video.window")) === "borderless", "→ on Window: the app is asked for borderless, and the row says so");
    await run(page, "__desktop.change('windowed')");
    check((await value(page, "video.window")) === "windowed" && (await run(page, "document.querySelector('[data-setting=\"video.window\"] .k-field-value').textContent")) === "Windowed", "the app's own change of mode (F11) shows on the row at once");
    await run(page, `__scrim.ext.settings.go("video", 0)`);
    const facts = (await run(page, "[...document.querySelectorAll('.settings-facts > span')].map((n) => n.textContent)")) as string[];
    check(facts.length === 2 && /\d+ × \d+/.test(facts[1] ?? ""), `what draws the picture, in small print at the foot: ${facts.join(" · ")}`);
    await settle(page);
    if (stills.includes("video")) await snap(`video-${size}`);

    // E: the next tab. Audio: a slider under the pointer, dragged.
    await page.keyboard.press("KeyE");
    s = await state(page);
    check(s.tab === "audio" && s.focus === 0, "E turns to Audio");
    await settle(page);
    await checkPage(page, `audio ${size}`);
    const track = await json<{ x: number; y: number; w: number }>(page, "(() => { const t = document.querySelector('[data-setting=\"audio.effects\"] .k-slider-track').getBoundingClientRect(); return { x: t.left, y: t.top + t.height / 2, w: t.width }; })()");
    await page.mouse.move(track.x + track.w * 0.9, track.y);
    await page.mouse.down();
    await page.mouse.move(track.x + track.w * 0.4, track.y, { steps: 4 });
    await page.mouse.up();
    const sfx = (await value(page, "audio.effects")) as number;
    check(Math.abs(sfx - 0.4) < 0.011 && Math.abs(((await run(page, "__scrim.game.settings.volumeSfx")) as number) - sfx) < 1e-9, `the Effects slider dragged to 40 %: ${sfx}, and the game has it`);
    s = await state(page);
    check(s.focus === 1 && (await run(page, "document.querySelector('.settings').dataset.nav")) === "pointer", "the pointer's row took the focus");
    await page.keyboard.press("KeyR");
    check((await value(page, "audio.effects")) === 1, "R: back to its default");
    await page.keyboard.press("ArrowUp");
    await settle(page);
    // The keyboard has the focus on Master; the pointer was left on Effects: only the row in focus is gold.
    const fills = await json<string[]>(page, `["audio.master", "audio.effects"].map((id) => getComputedStyle(document.querySelector('[data-setting="' + id + '"] .k-slider-fill')).backgroundColor)`);
    check((await run(page, "document.querySelector('.settings').dataset.nav")) === "keys" && fills[0] === "rgb(252, 193, 55)" && fills[1] !== fills[0], `with the keyboard in hand a pointer left resting on another row lights nothing (${fills.join(" / ")})`);
    if (stills.includes("audio")) await snap(`audio-${size}`);

    // Controls: a long tab that scrolls with the focus; a key rebound by pressing it; a clash asked about.
    await page.keyboard.press("KeyE");
    s = await state(page);
    check(s.tab === "controls", "E again: Controls");
    await settle(page);
    await checkPage(page, `controls ${size}`);
    const rowOf = (id: string): Promise<number> => json(page, `[...document.querySelectorAll('.settings-rows > [data-setting], .settings-rows > .settings-reset')].findIndex((n) => n.dataset.setting === ${JSON.stringify(id)})`);
    const reload = await rowOf("bind.reload");
    await run(page, `__scrim.ext.settings.go("controls", ${reload})`);
    await settle(page);
    await checkPage(page, `controls, Reload in focus ${size}`);
    await page.keyboard.press("Enter");
    s = await state(page);
    check(s.capturing && s.slot === 0, "Enter on an action's first slot waits for a key");
    await settle(page);
    if (stills.includes("controls")) await snap(`controls-${size}`);
    await page.keyboard.press("KeyL");
    s = await state(page);
    check(!s.capturing && (await value(page, "bind.reload")) === "KeyL Pad2", `the key pressed is the action's: ${await value(page, "bind.reload")}`);
    check((await json<string[]>(page, "[...__scrim.game.input.bindings.keys.get('KeyL') ?? []]")).join() === "reload" && (await run(page, "__scrim.game.input.bindings.keys.has('KeyR')")) === false, "and the devices read it: L reloads, R no longer does");
    // A key another action holds: asked about, and given on Replace.
    await page.keyboard.press("Enter");
    await page.keyboard.press("KeyE");
    s = await state(page);
    check(s.asking === "clash" && !s.capturing, "a key in use is asked about");
    await settle(page);
    await checkPage(page, `the question ${size}`);
    await page.keyboard.press("Enter");
    check((await value(page, "bind.reload")) === "KeyE Pad2" && (await value(page, "bind.use")) === "Pad1", "Replace: Reload has E, Use lost it");
    // Escape while a key is waited for gives the wait up, and nothing else.
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    s = await state(page);
    check(!s.capturing && s.open, "Escape gives the wait up; the page stays");
    // The tab's reset, through its question: every action back to its keys.
    const resetRow = (await json<number>(page, "document.querySelectorAll('.settings-rows > [data-setting]').length"));
    await run(page, `__scrim.ext.settings.go("controls", ${resetRow})`);
    await page.keyboard.press("Enter");
    check((await state(page)).asking === "reset", "the tab's reset asks first");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
    check((await value(page, "bind.reload")) === "KeyR Pad2" && (await value(page, "bind.use")) === "KeyE Pad1", "Reset: every action has its keys again");

    // Game and Accessibility: laid out, each row a setting.
    for (const tab of ["game", "access"]) {
      await page.keyboard.press("KeyE");
      await settle(page);
      await checkPage(page, `${tab} ${size}`);
      if (tab !== "game") continue;
      // The crosshair's row draws it as it will be: its shape, in the colour and at the size the rows under it set.
      const shape = await rowOf("game.crosshair");
      await run(page, `__scrim.ext.settings.go("game", ${shape})`);
      const figure = (): Promise<{ rects: number; circles: number; fill: string; h: number; row: number }> =>
        json(page, `(() => { const f = document.querySelector('[data-setting="game.crosshair"] .k-field-figure'); const svg = f.querySelector("svg"); const first = svg.querySelector("rect, circle"); return { rects: svg.querySelectorAll("rect").length, circles: svg.querySelectorAll("circle").length, fill: first.getAttribute("fill"), h: f.getBoundingClientRect().height, row: f.closest(".k-field").getBoundingClientRect().height }; })()`);
      let fig = await figure();
      check(fig.rects === 5 && fig.circles === 0 && fig.h > 20 * (h / 720) && fig.row > fig.h, `the crosshair's row shows it: four ticks round a dot, ${fig.h.toFixed(0)} px in a row of ${fig.row.toFixed(0)}`);
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowRight");
      fig = await figure();
      check(fig.rects === 4 && fig.fill === "#fcc137" && (await value(page, "game.crosshair")) === "open" && (await value(page, "game.crosshair_colour")) === "gold", `→ on Shape, → on Colour: the ticks alone, in gold (${JSON.stringify(fig)})`);
      check((await run(page, "document.querySelectorAll('.settings-rows .k-field.has-figure .k-field-figure svg').length")) === 3, "each kit's row shows the kit as worn");
      await page.keyboard.press("ArrowUp");
      await settle(page);
      await checkPage(page, `game, the crosshair in focus ${size}`);
      if (stills.includes("game")) await snap(`game-${size}`);
      await page.keyboard.press("KeyR");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("KeyR");
      check((await value(page, "game.crosshair")) === "cross" && (await value(page, "game.crosshair_colour")) === "bone", "R on each: the crosshair as it was");
    }
    await run(page, "__scrim.ext.settings.go('access', 0)");
    await page.keyboard.press("ArrowRight");
    const scale = (await run(page, "getComputedStyle(document.documentElement).getPropertyValue('--ui-scale').trim()")) as string;
    check(scale === "1.05", `Interface scale stepped: the page's unit follows (--ui-scale ${scale})`);
    for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowRight");
    await settle(page);
    await checkPage(page, `access at the largest interface scale ${size}`);
    await run(page, "__scrim.ext.settings.go('video', 0)");
    await settle(page);
    await checkPage(page, `video at the largest interface scale ${size}`);
    await run(page, "__scrim.ext.settings.go('access', 0)");
    await page.keyboard.press("KeyR");
    // Escape: back to the menu, where it was.
    await page.keyboard.press("Escape");
    check((await run(page, "__scrim.ext.shell.state().settings")) === false && (await run(page, "document.getElementById('shell').dataset.layer")) === "menu", "Escape closes the page: the menu again");

    // ---------------------------------------------------------------- the first loading screen (put back for a look at its boxes)
    await run(page, "(() => { const l = document.getElementById('loading'); l.hidden = false; l.querySelector('.loading-first').hidden = false; l.querySelector('.loading-note').textContent = 'Compiling shaders 12/56…'; l.querySelector('.loading-detail').textContent = 'composite'; l.querySelector('.loading-bar').style.setProperty('--progress', '0.4'); })()");
    await settle(page);
    const brand = await json<Record<string, number[]>>(
      page,
      `Object.fromEntries([".loading-brand", ".shell-brand", ".loading-logo", ".shell-logo", ".loading-wordmark", ".shell-wordmark"].map((q) => { const b = document.querySelector(q).getBoundingClientRect(); return [q, [b.left, b.top, b.width, b.height]]; }))`,
    );
    const same = (a: string, b: string): boolean => brand[a]!.every((v, i) => Math.abs(v - brand[b]![i]!) < 1);
    check(same(".loading-logo", ".shell-logo") && same(".loading-wordmark", ".shell-wordmark"), `the loading screen's S and name stand where the menu's do (${brand[".loading-logo"]!.map((v) => v.toFixed(0)).join(",")} / ${brand[".shell-logo"]!.map((v) => v.toFixed(0)).join(",")})`);
    const loadParts = await boxes(page, [".loading-brand", ".loading-card", ".loading-title", ".loading-bar", ".loading-note", ".loading-detail", ".loading-first"]);
    inside(loadParts, `loading ${size}`);
    apart(loadParts.filter((b) => b.name === ".loading-brand" || b.name === ".loading-card"), `loading ${size}`);
    const card = loadParts.find((b) => b.name === ".loading-card")!;
    const curtainCard = await json<number[]>(page, "(() => { const b = document.querySelector('.curtain-card').getBoundingClientRect(); return [b.left, b.top, b.width]; })()");
    check(Math.abs(card.x - curtainCard[0]!) < 1 && Math.abs(card.y - curtainCard[1]!) < 1 && Math.abs(card.w - curtainCard[2]!) < 1, "its card stands where the curtain's does");
    const loadPrint = await boxes(page, [".loading-title", ".loading-note", ".loading-detail", ".loading-first", ".loading-first b", ".loading-eyebrow"]);
    check(loadPrint.length === 6 && loadPrint.every((b) => !b.cut && b.font >= 11 * (h / 720) - 0.6), `its print is whole and no smaller than 11 px at 720p (${loadPrint.map((b) => b.font.toFixed(1)).join(", ")})`);
    check((await run(page, 'getComputedStyle(document.querySelector(".loading-title")).fontFamily')) !== "" && (await run(page, 'document.fonts.check(\'800 40px "Tektur"\')')) === true, "its title is in the display face");
    await run(page, "(() => { const l = document.getElementById('loading'); l.hidden = true; l.querySelector('.loading-first').hidden = true; })()");

    // ---------------------------------------------------------------- over a match: the pause menu
    const layer = (): Promise<string> => run(page, "__scrim.ext.ui.layer()") as Promise<string>;
    const held = (): Promise<number> => run(page, "__scrim.game.builder.lists.post.hold ?? 0") as Promise<number>;
    /** How much of a part of the match's interface shows ("0": it has stepped back; "none": it is not there). */
    const opacity = (part: string): Promise<string> => run(page, `(() => { const e = document.querySelector(${JSON.stringify(`#ui ${part}`)}); return e ? getComputedStyle(e).opacity : "none"; })()`) as Promise<string>;
    await run(page, '__scrim.ext.session.play("mode=tdm&map=dust-yard&bots=2v3")');
    check((await run(page, "__scrim.screen")) === "playing", "a match, in the page");
    await step(page, 2.5);
    await warmUp(page);
    check((await held()) === 0, "in play the frame is not held");
    await page.keyboard.press("Escape");
    await step(page, 0.1);
    const entries = await json<string[]>(page, "[...document.querySelectorAll('[data-ui=pause] .k-entry')].map((n) => n.dataset.action)");
    check((await layer()) === "pause" && entries.join() === "resume,settings,restart,leave,quit", `Esc: the pause menu (${entries.join(", ")})`);
    check((await held()) === 1, "the frame it paused on is held by the game's own post chain: out of focus, dimmed");
    check((await run(page, "document.activeElement?.dataset.action")) === "resume" && (await run(page, "document.querySelector('[data-ui=pause]').dataset.nav")) === "keys", "opened by a key: Resume has the keyboard's focus");
    // (Read once its transition is over: a page short of frames is still on its way there.)
    await settle(page);
    check((await opacity(".hud")) === "0", `the HUD has stepped back: the frame is the world's alone (${await opacity(".hud")})`);
    await checkPause(page, `pause ${size}`);
    if (stills.includes("pause")) await snap(`pause-${size}`);
    // Down to Settings, Enter: the same page, over the match; the frame comes back into focus, so a change is seen.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await step(page, 0.1);
    s = await state(page);
    check((await layer()) === "settings" && s.open && (await run(page, "document.querySelector('.settings').parentElement.id")) === "ui", "Settings: the page, over the match");
    check((await held()) === 0 && (await run(page, "__scrim.game.paused")) === true, "the match stays paused; its frame is in focus again, for a change to be seen");
    check((await run(page, "document.querySelector('.settings-back .k-label, .settings-back')?.textContent ?? ''") as string).includes("Paused"), "its way back names the pause menu");
    await settle(page);
    await checkPage(page, `over a match, video ${size}`);
    await page.keyboard.press("ArrowLeft");
    b = await budgets();
    check(b.q === "medium" && b.bloom === 5, `a preset stepped over the paused match: the match draws it (${JSON.stringify(b)})`);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    await step(page, 0.1);
    check((await layer()) === "pause" && (await run(page, "document.querySelector('[data-ui=pause] .k-entry.is-focus').dataset.action")) === "settings", "Escape: the pause menu again, where it was left");
    check((await held()) === 1, "and the frame is held again");
    // Quit asks the app.
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    check((await run(page, "document.querySelector('[data-ui=pause] .k-entry.is-focus').dataset.action")) === "quit", "the list goes round: up from Resume is Quit");
    // Quit asks first ("Quit Scrim?", Cancel in focus): Escape keeps the player; Quit chosen asks the app to close.
    await page.keyboard.press("Enter");
    check((await run(page, "document.querySelector('[data-ui=pause] .k-modal:not([hidden]) .k-plate.is-focus')?.dataset.answer")) === "cancel" && !(await json<string[]>(page, "__desktop.calls")).includes("quit"), "Quit asks first, Cancel in focus");
    await page.keyboard.press("Escape");
    check((await layer()) === "pause" && (await run(page, "!!document.querySelector('[data-ui=pause] .k-modal[hidden]')")) === true && !(await json<string[]>(page, "__desktop.calls")).includes("quit"), "Escape: the question goes, the pause menu stays");
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
    check((await json<string[]>(page, "__desktop.calls")).includes("quit"), "Quit, chosen, asks the app to close");
    // The pointer: over an entry it takes the focus; a click on Resume goes back to the match.
    const resume = await json<{ x: number; y: number }>(page, "(() => { const b = document.querySelector('[data-ui=pause] [data-action=resume]').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()");
    await page.mouse.move(resume.x, resume.y - 3);
    await page.mouse.move(resume.x, resume.y);
    check((await run(page, "document.querySelector('[data-ui=pause] .k-entry.is-focus').dataset.action")) === "resume" && (await run(page, "document.querySelector('[data-ui=pause]').dataset.nav")) === "pointer", "the pointer over Resume takes the focus");
    await page.mouse.click(resume.x, resume.y);
    await step(page, 0.2);
    check((await layer()) === "none" && (await run(page, "__scrim.game.paused")) === false && (await held()) === 0, "a click on Resume: back in the match, the frame its own again");
    await settle(page);
    check((await opacity(".hud")) === "1", `and the HUD is back (${await opacity(".hud")})`);

    // ---------------------------------------------------------------- a match's end
    await run(page, '__scrim.ext.session.play("mode=tdm&limit=1&bots=0v1&map=dust-yard")');
    await step(page, 3.5);
    await run(page, "(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); const e = g.sim.state.soldiers.find((s) => s.team !== me.team); const x = me.x + Math.cos(me.aim) * 4; const y = me.y + Math.sin(me.aim) * 4; __scrim.teleport(x, y, e.id); __scrim.setAim(x, y); })()");
    for (let i = 0; i < 12 && (await run(page, "__scrim.screen")) !== "results"; i++) await run(page, "__scrim.debugStep(0.5, 60, { buttons: __scrim.BUTTON.Fire })");
    check((await run(page, "__scrim.screen")) === "results", "the match is over: the session shows its results");
    await run(page, "__scrim.setAim(null)");
    await step(page, 0.3);
    const offered = await json<{ label: string; plate: boolean; focus: boolean }[]>(page, "[...document.querySelectorAll('[data-ui=mode-actions]:not([hidden]) button')].map((n) => ({ label: n.textContent, plate: n.classList.contains('k-plate'), focus: n.classList.contains('is-focus') }))");
    check((await layer()) === "results" && offered.map((o) => o.label).join() === "Play again,Main menu" && offered.every((o) => o.plate), `the results offer the way on, on the kit's plates (${offered.map((o) => o.label).join(", ")})`);
    check(offered[0]?.focus === true && offered[1]?.focus === false, "Play again has the focus");
    check((await held()) === 1, `behind the result the frame is held, as in a pause (${await held()})`);
    await settle(page);
    check((await opacity(".hud")) === "0" && (await opacity(".mode-bar")) === "1", `the HUD has stepped back; the mode's bar — the final score — stays (the HUD ${await opacity(".hud")}, the bar ${await opacity(".mode-bar")})`);
    await checkResults(page, `results ${size}`);
    if (stills.includes("results")) await snap(`results-${size}`);
    await page.keyboard.press("ArrowRight");
    check((await run(page, "document.querySelector('[data-ui=mode-actions] .is-focus').dataset.action")) === "leave", "→: Main menu has the focus");
    await page.keyboard.press("Escape");
    await step(page, 0.1);
    check((await layer()) === "pause", "Escape over the results is the game's own: the pause menu");
    await page.keyboard.press("Escape");
    await step(page, 0.1);
    check((await layer()) === "results", "and back to them");
    await page.keyboard.press("Enter");
    check((await run(page, "__scrim.screen")) === "menu" && (await run(page, "__scrim.game.backdrop")) === true, "Enter on Main menu: the menu, over its backdrop");
  },
};
