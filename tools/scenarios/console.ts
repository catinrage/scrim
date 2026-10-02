/**
 * The console's scenario (docs/plan/milestones/shell.md SH.5): the backquote
 * brings it down over a match, over its pause menu and over the main menu,
 * driven as a player would — real keys into its line — with what each line
 * does checked through the page (the item in hand, the setting, the match
 * that runs), that the page under it gets none of the keys, and the panel's
 * layout checked by its boxes. A check that fails, fails the run.
 *
 *   SHOT_W=1920 SHOT_H=1080 bun tools/shot.ts console [outDir]
 *
 * Stills (CONSOLE_STILLS=list,errors,menu limits them; `none`: the checks
 * alone): over a match with the completion list up; with a warning and an
 * error; over the main menu.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, viewport, warmUp, type Scenarios } from "./common";
import { settle } from "./ui-kit";

const check = (ok: boolean, what: string): void => {
  if (ok) console.log(`[console] ok: ${what}`);
  else fail(what);
};

const json = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;
const step = (page: Page, seconds: number): Promise<unknown> => run(page, `__scrim.debugStep(${seconds})`);

interface ConsoleState {
  open: boolean;
  text: string;
  candidates: string[];
  at: number;
  ghost: string;
  list: boolean;
}

const state = (page: Page): Promise<ConsoleState> => json(page, "__scrim.ext.console.state()");
const lines = (page: Page): Promise<string[]> => json(page, "__scrim.ext.console.lines()");
/** Type a line into the console and enter it; returns what it printed after its echo. */
async function enter(page: Page, line: string): Promise<string[]> {
  const before = (await lines(page)).length;
  await page.keyboard.type(line);
  await page.keyboard.press("Enter");
  return (await lines(page)).slice(before + 1);
}

interface Box {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  font: number;
  over: boolean;
}

async function boxes(page: Page, selectors: readonly string[]): Promise<Box[]> {
  return json(
    page,
    `${JSON.stringify(selectors)}.flatMap((q) => [...document.querySelectorAll(q)].slice(0, 12).map((n, i, all) => {
      const b = n.getBoundingClientRect();
      return { name: all.length > 1 ? q + "#" + i : q, x: b.left, y: b.top, w: b.width, h: b.height, font: parseFloat(getComputedStyle(n).fontSize), over: n.scrollWidth > n.clientWidth + 1 };
    })).filter((b) => b.w > 0 || b.h > 0)`,
  );
}

/** The panel's layout: its parts inside the screen and inside it, one under another; no print under 11 px at 720p; no line wider than its column. */
async function checkPanel(page: Page, label: string): Promise<void> {
  const { w, h } = viewport();
  const parts = await boxes(page, [".console-panel", ".console-head", ".console-body", ".console-entry", ".console-foot", ".console-hints", ".console-list:not([hidden])"]);
  const by = (name: string): Box | undefined => parts.find((b) => b.name === name);
  const unit = (await run(page, "parseFloat(getComputedStyle(document.querySelector('.console')).fontSize)")) as number;
  console.log(`[console] ${label}: unit ${unit.toFixed(2)} px; ${parts.map((b) => `${b.name.replace(".console-", "")} ${(b.x / unit).toFixed(1)},${(b.y / unit).toFixed(1)} ${(b.w / unit).toFixed(1)}×${(b.h / unit).toFixed(1)}`).join(" | ")}`);
  for (const b of parts) check(b.x >= -0.5 && b.y >= -0.5 && b.x + b.w <= w + 0.5 && b.y + b.h <= h + 0.5, `${label}: ${b.name} is inside the screen`);
  const panel = by(".console-panel");
  const order = [".console-head", ".console-body", ".console-entry", ".console-foot"].map(by);
  check(
    !!panel && order.every((b, i) => !!b && b.y + b.h <= panel.y + panel.h + 0.5 && (i === 0 || b.y >= order[i - 1]!.y + order[i - 1]!.h - 0.5)),
    `${label}: the head, the lines, the line being typed and the foot stand one under another, inside the panel`,
  );
  const [body, list] = [by(".console-body"), by(".console-list:not([hidden])")];
  if (body && list) check(list.y >= body.y - 0.5 && list.y + list.h <= body.y + body.h + 0.5, `${label}: the list lies under the lines, inside their column`);
  // The newest line is in view, whole: over the list when it is up, never under it.
  const edge = await json<{ last: number; view: number } | null>(page, "(() => { const s = document.querySelector('.console-scroll'); const l = s.querySelector('.console-line:last-child'); return l ? { last: l.getBoundingClientRect().bottom, view: s.getBoundingClientRect().bottom } : null; })()");
  if (edge) check(edge.last <= edge.view + 0.5 && (!list || edge.view <= list.y + 0.5), `${label}: the newest line is in view, clear of the list`);
  const print = await boxes(page, [".console-lines", ".console-tag", ".console-input", ".console-option-name", ".console-option-help", ".console-hints .k-label", ".console-head .k-label", ".console-usage", ".console-help"]);
  const small = print.filter((b) => b.font < 11 * (h / 720) - 0.6).map((b) => `${b.name} ${b.font.toFixed(1)}px`);
  check(small.length === 0, `${label}: no print is under 11 px at 720p${small.length ? ` (${[...new Set(small)].slice(0, 6).join(", ")})` : ""}`);
  check(!print.some((b) => b.name === ".console-lines" && b.over), `${label}: no line is wider than its column`);
  const hints = by(".console-hints");
  const foot = by(".console-foot");
  check(!!hints && !!foot && hints.x + hints.w <= foot.x + foot.w + 0.5, `${label}: the keys are inside the foot`);
}

interface MenuState {
  level: string;
  focus: number;
  backdrop: string;
  stage: string;
}

const menu = (page: Page): Promise<MenuState> => json(page, "__scrim.ext.shell.state()");
/** The match behind the menu: its ground, its game, who is in it, and that nobody plays it. */
const behind = (page: Page): Promise<{ map: string; mode: string; guards: number; local: number; backdrop: boolean; hour: number }> =>
  json(page, "(() => { const g = __scrim.game; return { map: g.sim.map.data.def.id, mode: g.sim.state.mode.id, guards: g.sim.state.soldiers.filter((s) => s.isBot).length, local: g.localId, backdrop: g.backdrop, hour: g.settings.timeOfDay }; })()");

export const CONSOLE_SCENARIOS: Scenarios = {
  /**
   * The final score over a match's result: the mode's bar in the kit's print, as the result under it is — and, while
   * the match is played, in the HUD's own.
   *
   *   SHOT_W=1920 SHOT_H=1080 bun tools/shot.ts results-bar [outDir]     (two stills: a team deathmatch in play, and its end)
   */
  async "results-bar"(page, snap) {
    const { w, h } = viewport();
    await reopen(page, "menu=1");
    await run(page, "document.fonts.ready.then(() => true)");
    await run(page, '__scrim.ext.session.play("mode=tdm&limit=25&bots=2v3&map=dust-yard")');
    await page.waitForFunction("__scrim.ready && __scrim.ext.session.screen() === 'playing'", null, { timeout: 120_000 });
    await step(page, 3.5);
    const look = (): Promise<string | null> => run(page, "document.querySelector('.mode-bar').getAttribute('data-look')") as Promise<string | null>;
    const face = (q: string): Promise<string> => run(page, `getComputedStyle(document.querySelector(${JSON.stringify(q)})).fontFamily`) as Promise<string>;
    // (As the page styles it: the tile's own border and the light figure — none of the final score's print, whose rules
    // ask for the look's attribute.)
    const played = await json<{ border: string; weight: string; shade: string }>(page, "(() => { const tile = getComputedStyle(document.querySelector('.mode-bar .mode-tile')); return { border: tile.borderTopWidth, weight: getComputedStyle(document.querySelector('.mode-tile-score')).fontWeight, shade: getComputedStyle(document.querySelector('.mode-bar'), '::before').content }; })()");
    check((await look()) === null && !(await face(".mode-tile-score")).includes("Tektur") && played.border === "2px" && played.weight === "300" && played.shade === "none", `while the match is played its bar wears the HUD's own face (${JSON.stringify(played)})`);
    await warmUp(page);
    await snap(`play-${w}x${h}`);
    // A point from the end, both sides with something to show; then the last kill.
    await run(page, "(() => { const g = __scrim.game; g.sim.state.teams[0].score = 24; g.sim.state.teams[1].score = 19; const me = g.sim.soldier(g.localId); const e = g.sim.state.soldiers.find((s) => s.team !== me.team); const x = me.x + Math.cos(me.aim) * 4; const y = me.y + Math.sin(me.aim) * 4; __scrim.teleport(x, y, e.id); __scrim.setAim(x, y); })()");
    for (let i = 0; i < 12 && (await run(page, "__scrim.screen")) !== "results"; i++) await run(page, "__scrim.debugStep(0.5, 60, { buttons: __scrim.BUTTON.Fire })");
    check((await run(page, "__scrim.screen")) === "results", "the match is over: its results are up");
    await run(page, "__scrim.setAim(null)");
    await step(page, 0.4);
    await settle(page);
    const scores = await json<string[]>(page, "[...document.querySelectorAll('.mode-bar .mode-tile-score')].map((n) => n.textContent)");
    check((await look()) === "kit" && scores.join("–") === "25–19", `over the result the bar is the final score (${scores.join("–")}), in the kit's print`);
    check((await face(".mode-tile-score")).includes("Tektur") && (await face(".mode-tile-name")).includes("Jost") && (await face(".mode-clock")).includes("Tektur"), `its figures are in the display face, its names in the kit's small print (${await face(".mode-tile-score")})`);
    const parts = await boxes(page, [".mode-bar", ".mode-banner-body", ".mode-bar .mode-tile", ".mode-bar .mode-clock", ".mode-bar .mode-caption"]);
    const bar = parts.find((b) => b.name === ".mode-bar");
    const body = parts.find((b) => b.name === ".mode-banner-body");
    check(!!bar && !!body && bar.x >= 0 && bar.x + bar.w <= w && bar.y >= 0 && bar.y + bar.h <= body.y + 0.5, "the bar stands at the top, clear of the result under it");
    // (Its print is the HUD's own scale, which grows less than the screen does: 11 px is its floor at every size.)
    const small = parts.filter((b) => b.font < 11 - 0.6).map((b) => `${b.name} ${b.font.toFixed(1)}px`);
    check(parts.filter((b) => b.name.includes("mode-tile")).length === 2 && small.length === 0, `both sides are on it, and no print of it is under 11 px${small.length ? ` (${small.join(", ")})` : ""}`);
    await warmUp(page);
    await snap(`bar-${w}x${h}`);
  },

  /**
   * A game's own scene behind its menu entry: Heist's is the Depot at night — another match than the one behind the
   * main menu, made in its place once the focus has rested on Heist, and unmade when the player goes back.
   *
   *   SHOT_W=1920 SHOT_H=1080 bun tools/shot.ts menu-stage [outDir]     (one still: the menu on Heist's entry)
   */
  async "menu-stage"(page, snap) {
    const { w, h } = viewport();
    await reopen(page, "menu=1");
    await run(page, "document.fonts.ready.then(() => true)");
    await step(page, 6);
    await warmUp(page);
    let m = await menu(page);
    check(m.level === "main" && m.stage === "dust-yard" && m.backdrop === "yard-court", `the main menu stands on its own stage (${m.stage}, ${m.backdrop})`);
    const shellRoot = await run(page, "(window.__menuRoot = document.getElementById('shell'), true)");
    check(shellRoot === true, "the menu is up");
    await page.keyboard.press("Enter");
    const games = (await json<string[]>(page, "[...document.querySelectorAll('.shell-list--games .k-entry-label')].map((n) => n.textContent)")).map((t) => t.toLowerCase());
    const heist = games.indexOf("heist");
    check(heist >= 0, `the games: ${games.join(", ")}`);
    // Down the list to Heist without a pause: nothing is made while the player is still moving.
    for (let i = 0; i < games.length && (await menu(page)).focus !== heist; i++) await page.keyboard.press("ArrowDown");
    await step(page, 0.3);
    m = await menu(page);
    check(m.focus === heist && m.stage === "dust-yard" && (await behind(page)).map === "dust-yard", "running down the list to Heist changes nothing behind the menu");
    // The focus rests on it: the Depot, at the heist's own hour, its guards on their rounds — and nobody playing.
    await step(page, 0.6);
    m = await menu(page);
    let b = await behind(page);
    check(m.stage === "depot" && m.backdrop === "depot-yard" && b.map === "depot" && b.mode === "heist" && b.guards === 5 && b.local === -1 && b.backdrop, `once it rests there, a heist at the Depot runs behind the menu (${JSON.stringify(b)})`);
    check((await run(page, "document.getElementById('shell') === window.__menuRoot")) === true && (await run(page, "__scrim.ext.session.screen()")) === "menu", "the menu itself never left: the same page of it, over another match");
    const place = (await run(page, "document.querySelector('.shell-place').textContent")) as string;
    check(place === "Depot — Depot yard", `the feed says where it looks (${place})`);
    const before = await json<string[]>(page, "__scrim.game.sim.state.soldiers.map((s) => s.x.toFixed(1) + ',' + s.y.toFixed(1))");
    await step(page, 9);
    const after = await json<string[]>(page, "__scrim.game.sim.state.soldiers.map((s) => s.x.toFixed(1) + ',' + s.y.toFixed(1))");
    check(after.filter((p, i) => p !== before[i]).length >= 2, `its guards walk their rounds (${after.filter((p, i) => p !== before[i]).length} of ${after.length} moved in 9 s)`);
    await warmUp(page);
    await settle(page);
    await snap(`heist-${w}x${h}`);
    // Its setup is on the same stage; back up the list, the yard comes back.
    await page.keyboard.press("Enter");
    await step(page, 1);
    m = await menu(page);
    check(m.level === "setup" && m.stage === "depot", "Heist's setup keeps its own scene behind it");
    await page.keyboard.press("Escape");
    await page.keyboard.press("ArrowUp");
    await step(page, 1);
    m = await menu(page);
    b = await behind(page);
    check(m.stage === "dust-yard" && b.map === "dust-yard" && b.mode === "sandbox" && m.backdrop.startsWith("yard-"), `another game in focus: the yard is behind the menu again (${m.backdrop})`);
  },


  async console(page, snap) {
    const stills = (process.env.CONSOLE_STILLS ?? "list,errors,menu").split(",");
    const { w, h } = viewport();
    const size = `${w}x${h}`;
    // A match with something going on behind the panel: a team fight in the yard, the bots thinking.
    await reopen(page, "mode=tdm&bots=2v3&ai=1&menu=0");
    await run(page, "document.fonts.ready.then(() => true)");
    await step(page, 5);
    await warmUp(page);
    const soldier = (): Promise<{ x: number; y: number }> => json(page, "__scrim.soldier()");

    // ---------------------------------------------------------------- over a match
    check(!(await state(page)).open, "the console is away as the match opens");
    await page.keyboard.press("Backquote");
    let s = await state(page);
    check(s.open && s.text === "", "the backquote brings it down, its line empty");
    check((await run(page, "document.activeElement?.className")) === "console-input", "its line has the keyboard");
    check((await run(page, "document.querySelector('.console').parentElement === document.body")) === true, "it is the page's, over everything");
    // The keys are the console's alone: W, held through a second of play, moves nobody; Escape does not pause.
    const before = await soldier();
    await page.keyboard.down("KeyW");
    await step(page, 1);
    await page.keyboard.up("KeyW");
    const after = await soldier();
    check(Math.hypot(after.x - before.x, after.y - before.y) < 0.01 && (await state(page)).text === "w", `a key held in the console moves nobody (it is typed: "${(await state(page)).text}")`);
    await page.keyboard.press("Backspace");
    // The game's log is in the scrollback: the match that began.
    check((await lines(page)).some((l) => l.startsWith("note [Match] Team Deathmatch on ")), "the scrollback holds the game's log: the match that began");

    // Completion: the ghost, Tab, an argument from its registry, the walk through the list.
    await page.keyboard.type("gi");
    s = await state(page);
    check(s.ghost === "ve" && s.candidates.join() === "give", `"gi": the ghost of the one command that begins so (${s.ghost}; ${s.candidates.join()})`);
    await page.keyboard.press("Tab");
    s = await state(page);
    check(s.text === "give " && s.candidates.length > 60 && s.list, `Tab completes it, and its argument's list comes up (${s.candidates.length} items)`);
    await page.keyboard.type("a");
    s = await state(page);
    check(s.candidates.slice(0, 3).join() === "ak47,aug,awp" && s.ghost === "k47" && s.list, `"give a": the items that begin with a (${s.candidates.slice(0, 3).join()})`);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    s = await state(page);
    check(s.text === "give aug" && s.at === 1, `Tab walks them, each written into the line in turn ("${s.text}", ${s.at + 1} of ${s.candidates.length})`);
    await page.keyboard.press("Shift+Tab");
    check((await state(page)).text === "give ak47", "Shift+Tab walks back");
    await page.keyboard.press("Tab");
    await settle(page);
    await checkPanel(page, `list ${size}`);
    if (stills.includes("list")) await snap(`list-${size}`);

    // Enter runs the line: the action is dispatched, the answer printed.
    const printed = (await lines(page)).length;
    await page.keyboard.press("Enter");
    await step(page, 0.1);
    s = await state(page);
    const answer = (await lines(page)).slice(printed).filter((l) => !l.startsWith("note "));
    check(s.text === "" && answer.join(" | ") === "typed give aug | say AUG given.", `Enter runs it: ${answer.join(" | ")}`);
    check((await run(page, "__scrim.held()?.item")) === "aug", "the AUG is in the player's hands");
    // A variable: printed alone, set with a value — through the page's settings.
    check((await enter(page, "audio.master")).join("|").startsWith("row [audio.master] 80 %"), "a variable alone prints what it is");
    check((await enter(page, "audio.master 35%")).join() === "row [audio.master] 35 %" && (await run(page, "__scrim.game.settings.volumeMaster")) === 0.35, "with a value it is set, and the game has it");
    await enter(page, "audio.master default");
    // A rule of the match, and the hour: actions.
    await enter(page, "time 20:30");
    check((await run(page, "__scrim.game.sim.state.env.hour")) === 20.5, "time 20:30 sets the match's hour");
    await enter(page, "time default");
    // ↑ brings the last line back; a line edited and run is the newest.
    await page.keyboard.press("ArrowUp");
    check((await state(page)).text === "time default", "↑ brings the last line back");
    await page.keyboard.press("ArrowUp");
    check((await state(page)).text === "time 20:30", "and the one before it");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    check((await state(page)).text === "", "↓ comes back to the line being typed");

    // A warning and an error, each its own print.
    await enter(page, "clear");
    await enter(page, "give deagle");
    const warned = await enter(page, "game.view 99");
    check(warned[0]?.startsWith("warn ") === true && warned[1] === "row [game.view] 26.0 tiles", `a value out of range is brought in, with a warning (${warned[0]})`);
    await enter(page, "game.view default");
    const refused = await enter(page, "weather hail");
    check(refused.join() === 'error "hail" is no weather: clear, windy, mist, rain, storm, snow, blizzard.', `a value that is none is refused (${refused.join()})`);
    check((await enter(page, "spwn pickup"))[0]?.startsWith('error "spwn" is no command and no variable.') === true, "a name that is none is said so");
    await page.keyboard.type("weather r");
    await settle(page);
    const tags = await boxes(page, [".console-line.is-error .console-tag", ".console-line.is-warn .console-tag", ".console-line.is-error .console-text"]);
    const colour = async (q: string): Promise<string> => (await run(page, `getComputedStyle(document.querySelector(${JSON.stringify(q)})).color`)) as string;
    check(tags.length >= 3 && (await colour(".console-line.is-error .console-text")) !== (await colour(".console-line.is-warn .console-text")) && (await colour(".console-line.is-warn .console-text")) !== (await colour(".console-line.is-say .console-text")), "an answer, a warning and an error are three prints");
    await checkPanel(page, `errors ${size}`);
    if (stills.includes("errors")) await snap(`errors-${size}`);
    for (let i = 0; i < 9; i++) await page.keyboard.press("Backspace");

    // Escape takes it away, and the keys are the game's again; over the pause menu it comes down too.
    await page.keyboard.press("Escape");
    await step(page, 0.1);
    check(!(await state(page)).open && (await run(page, "__scrim.ext.ui.layer()")) === "none", "Escape takes the console away — and does not pause the match under it");
    check((await run(page, "document.querySelectorAll('.console-line').length")) === 0, "away, none of its lines is in the page");
    await page.keyboard.press("Escape");
    await step(page, 0.1);
    check((await run(page, "__scrim.ext.ui.layer()")) === "pause", "Escape now pauses");
    await page.keyboard.press("Backquote");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.type("s");
    await step(page, 0.1);
    check((await state(page)).open && (await run(page, "document.querySelector('.pause .k-entry.is-focus')?.dataset.action")) === "resume", "over the pause menu its keys are its own: the menu's focus stays where it was");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backquote");
    check(!(await state(page)).open && (await run(page, "__scrim.ext.ui.layer()")) === "pause", "the backquote takes it away again: the pause menu is still up");
    await page.keyboard.press("Escape");
    await step(page, 0.1);

    // The session's commands: another map in the match's place, without a page load.
    const loads = (await run(page, "performance.getEntriesByType('navigation').length")) as number;
    await page.keyboard.press("Backquote");
    await page.keyboard.type("map dust-v");
    await page.keyboard.press("Tab");
    check((await state(page)).text === "map dust-valley ", "a map completes from the registry");
    await page.keyboard.press("Enter");
    await page.waitForFunction("__scrim.ready && __scrim.game.sim.map.data.def.id === 'dust-valley'", null, { timeout: 120_000 });
    await warmUp(page);
    check(!(await state(page)).open && (await run(page, "performance.getEntriesByType('navigation').length")) === loads, "map dust-valley: the match is on it, the console stepped aside, the page never reloaded");
    // record and replay, through the session.
    await run(page, "__scrim.ext.console.run('record')");
    await page.waitForFunction("__scrim.ready && __scrim.game.replay() !== null", null, { timeout: 120_000 });
    await step(page, 2);
    await run(page, "__scrim.ext.console.run('replay')");
    await page.waitForFunction("__scrim.ready && __scrim.ext.session.screen() !== 'loading' && __scrim.game.replay() === null", null, { timeout: 120_000 });
    await step(page, 1);
    check((await lines(page)).some((l) => l.startsWith("say Playing last: Team Deathmatch on Dust Valley")), "record, then replay: the tape plays in the page");

    // ---------------------------------------------------------------- over the main menu
    await reopen(page, "menu=1");
    await run(page, "document.fonts.ready.then(() => true)");
    await step(page, 6);
    await warmUp(page);
    const focus = (): Promise<number> => json(page, "__scrim.ext.shell.state().focus");
    const at = await focus();
    await page.keyboard.press("Backquote");
    await page.keyboard.type("s");
    await page.keyboard.press("ArrowDown");
    await step(page, 0.2);
    check((await state(page)).open && (await focus()) === at, "over the main menu its keys are its own: the menu's focus stays where it was");
    await page.keyboard.press("Backspace");
    await enter(page, "help");
    check((await lines(page)).filter((l) => l.startsWith("head ")).length >= 6, "help prints the commands under their headings");
    const where = (await run(page, "document.querySelector('.console-where').textContent")) as string;
    check(where === "Main menu", `the head says where the player is (${where})`);
    await page.keyboard.type("mode ");
    await settle(page);
    await checkPanel(page, `menu ${size}`);
    if (stills.includes("menu")) await snap(`menu-${size}`);
    await page.keyboard.type("dm");
    await page.keyboard.press("Enter");
    await page.waitForFunction("__scrim.ready && __scrim.ext.session.screen() === 'playing'", null, { timeout: 120_000 });
    check((await run(page, "__scrim.game.sim.state.mode.id")) === "dm" && !(await state(page)).open, "mode dm, from the menu: a deathmatch starts, and the console steps aside");
  },
};
