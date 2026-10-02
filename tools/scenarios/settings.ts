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
 * a match; a match's results.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, viewport, warmUp, type Scenarios } from "./common";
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

export const SETTINGS_SCENARIOS: Scenarios = {
  async settings(page, snap) {
    const stills = (process.env.SETTINGS_STILLS ?? "video,controls,audio,pause,results").split(",");
    const { w, h } = viewport();
    const size = `${w}x${h}`;
    // The page as the desktop app's: the main menu has Quit, the settings its window's row when the bridge is there.
    if (!(await run(page, "!!(window.__scrim && __scrim.ext.shell)"))) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setUserAgentOverride", { userAgent: `${(await run(page, "navigator.userAgent")) as string} Electron/44.0.0` });
      await reopen(page, "menu=1");
    }
    await run(page, "document.fonts.ready.then(() => true)");
    await step(page, 9);
    await warmUp(page);

    // ---------------------------------------------------------------- from the main menu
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
  },
};
