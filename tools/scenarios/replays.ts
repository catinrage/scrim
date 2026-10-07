/**
 * The replays' scenario (docs/plan D23): the main menu's Replays page with
 * nothing kept; matches played by bots to their ends, their tapes kept by
 * themselves, one kept by hand; a match watched again from its results — the
 * viewer's bar over it (src/ui/viewer) driven as a viewer would, by its
 * keys and by the pointer —; the page again with its tapes, one watched from
 * it and one deleted. What each step does is checked through the page; a
 * check that fails, fails the run.
 *
 *   SHOT_W=1920 SHOT_H=1080 bun tools/shot.ts replays [outDir]
 *
 * Stills (REPLAYS_STILLS=playing,follow limits them; `none`: the checks
 * alone): `empty` (the page with nothing kept), `results` (a match's end,
 * with "Watch the replay" beside "Play again"), `playing` (the replay with
 * its bar and timeline), `playing-720` (the same at 1280 × 720), `follow`
 * (the list of whom to follow), `free` (the free camera, the fog lifted), `list` (the page with a few tapes).
 *
 * (The dates of the tapes are the scenario's: the page's clock is set before
 * each match, so the list shows several days.)
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, viewport, warmUp, type Scenarios } from "./common";
import { settle } from "./ui-kit";

const check = (ok: boolean, what: string): void => {
  if (ok) console.log(`[replays] ok: ${what}`);
  else fail(what);
};

/** What a page expression answers (its promise's answer, when it is one), by way of JSON. */
const json = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `(async () => JSON.stringify(await (${expr})))()`)) as string) as T;
const step = (page: Page, seconds: number, fps = 30): Promise<unknown> => run(page, `__scrim.debugStep(${seconds}, ${fps})`);
const stills = (): string[] => (process.env.REPLAYS_STILLS ?? "empty,results,playing,playing-720,follow,free,list").split(",");

interface BarState {
  at: number;
  length: number | null;
  held: boolean;
  speed: number;
  seeking: number | null;
  follow: number;
  eyes: boolean;
  players: number[];
  list: boolean;
  live: boolean;
  differsAt: number;
}

interface ListState {
  open: boolean;
  tapes: string[] | null;
  focus: number;
  act: number;
  asking: boolean;
  busy: boolean;
  said: string;
}

interface Kept {
  name: string;
  steps: number;
  result: string;
  kept: boolean;
  mode: string;
}

const bar = (page: Page): Promise<BarState> => json(page, "__scrim.ext.viewer.state()");
const list = (page: Page): Promise<ListState> => json(page, "__scrim.ext.replayList.state()");
const kept = (page: Page): Promise<Kept[]> => json(page, "__scrim.ext.replays.list()");

/** Wait for the world the session is making, and warm the GPU up on it. */
async function landed(page: Page): Promise<void> {
  await page.waitForFunction("__scrim.ready && __scrim.screen !== 'loading'", null, { timeout: 180_000 });
  await warmUp(page);
}

/** Play a match of bots until its mode ends it — at most `most` seconds of it; the seconds played. */
async function playOut(page: Page, query: string, most: number): Promise<number> {
  await run(page, `__scrim.ext.session.play(${JSON.stringify(query)})`);
  await landed(page);
  let played = 0;
  while (played < most && (await run(page, "__scrim.screen")) !== "results") {
    await step(page, 5);
    played += 5;
  }
  return played;
}

/** A jump's landing: frames go by until the head is where it was sent. */
async function settleSeek(page: Page): Promise<void> {
  for (let i = 0; i < 400 && (await bar(page)).seeking !== null; i++) await run(page, "__scrim.debugStep(0.016, 60)");
}

/** The menu's Replays page, from its main list, by the keyboard. */
async function openList(page: Page): Promise<void> {
  const at = await json<number>(page, "[...document.querySelectorAll('.shell-list--main .k-entry-label')].findIndex((n) => n.textContent === 'Replays')");
  check(at >= 0, "the main menu lists Replays");
  const focus = await json<number>(page, "__scrim.ext.shell.state().focus");
  for (let i = focus; i < at; i++) await page.keyboard.press("ArrowDown");
  for (let i = focus; i > at; i--) await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await page.waitForFunction("__scrim.ext.replayList?.state().tapes !== null", null, { timeout: 30_000 });
  await step(page, 0.2);
}

/** The page's own clock, as the tapes' dates read it. */
const dated = (page: Page, iso: string): Promise<void> => page.clock.setFixedTime(new Date(iso));

export const REPLAY_SCENARIOS: Scenarios = {
  replays: async (page, snap) => {
    const { w, h } = viewport();
    const size = `${w}x${h}`;
    const want = stills();
    const shot = async (name: string): Promise<void> => {
      if (!want.includes(name)) return;
      await settle(page);
      await snap(`${name}-${size}`);
    };

    // ------------------------------------------------------------ the page, nothing kept
    await reopen(page, "menu=1");
    await run(page, "document.fonts.ready.then(() => true)");
    await step(page, 4);
    await warmUp(page);
    await openList(page);
    let page0 = await list(page);
    check(page0.open && page0.tapes?.length === 0, "Replays opens over the menu, with nothing kept");
    check(((await run(page, "document.querySelector('.replays-empty-title')?.offsetParent !== null && document.querySelector('.replays-empty-text').textContent")) as string).includes("Every match you play is recorded"), "and says how replays come to be");
    await shot("empty");
    await page.keyboard.press("Escape");
    await step(page, 0.2);
    check(!(await list(page)).open && (await json<string>(page, "__scrim.ext.shell.state().level")) === "main", "Escape goes back to the main list");

    // ------------------------------------------------------------ matches, kept
    await dated(page, "2026-09-28T19:42:10Z");
    const first = await playOut(page, "mode=dm&map=dust-valley&bots=7&ai=1&limit=4", 300);
    check((await run(page, "__scrim.screen")) === "results" && (await kept(page)).length === 1, `a deathmatch of bots ends, and its tape is kept by itself (${first} s)`);
    await dated(page, "2026-09-30T22:05:40Z");
    await run(page, `__scrim.ext.session.play("mode=sandbox&map=dust-yard&bots=2v3&ai=1")`);
    await landed(page);
    await step(page, 48);
    const byHand = await json<{ name?: string; refused?: string; kept?: boolean }>(page, "__scrim.ext.replays.keep()");
    check(byHand.kept === true && (await kept(page)).length === 2, `record keeps a match's tape by hand, while it runs (${byHand.name ?? byHand.refused})`);
    await dated(page, "2026-10-02T21:10:05Z");
    const played = await playOut(page, "mode=tdm&map=dust-yard&bots=4v5&ai=1&limit=10", 420);
    check((await run(page, "__scrim.screen")) === "results", `a five-a-side of bots ends by its score (${played} s)`);
    await step(page, 0.5);
    const offered = await json<string[]>(page, "[...document.querySelectorAll('.mode-action')].map((b) => b.textContent)");
    check(offered.join() === "Play again,Watch the replay,Main menu", `the results offer the replay beside Play again (${offered.join(", ")})`);
    const tapes = await kept(page);
    check(tapes.length === 3 && tapes[0]!.mode === "tdm" && !tapes[0]!.kept && tapes[0]!.steps > 0, `its tape was kept by itself as it ended (${tapes.map((k) => `${k.name}: ${k.result}`).join("; ")})`);
    await shot("results");

    // ------------------------------------------------------------ watched again, from the results
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await landed(page);
    let st = await bar(page);
    check(st.length !== null && st.length >= tapes[0]!.steps && st.at === 0 && !st.held && st.speed === 1 && st.live, `Watch the replay: the tape plays from its first tick (${st.length} steps)`);
    await step(page, 12);
    st = await bar(page);
    check(st.at > 600 && st.differsAt < 0, `it runs, as it was recorded (step ${st.at})`);
    // Its keys: hold, the paces, a skip, a player by number, the free camera, the fog.
    await page.keyboard.press("Space");
    const held = await bar(page);
    await step(page, 1);
    check(held.held && (await bar(page)).at === held.at, "Space holds it");
    await page.keyboard.press("Space");
    await page.keyboard.press("KeyE");
    check((await bar(page)).speed === 2, "E: twice as fast");
    await page.keyboard.press("KeyQ");
    await page.keyboard.press("ArrowRight");
    await settleSeek(page);
    const skipped = await bar(page);
    check(skipped.at >= held.at + 5 * 64 && skipped.speed === 1, `→ skips five seconds on (${held.at} → ${skipped.at})`);
    await page.keyboard.press("Shift+ArrowLeft");
    await settleSeek(page);
    check((await bar(page)).at === 0, "Shift ← skips thirty back: the start");
    await page.keyboard.press("Digit3");
    check((await bar(page)).follow === skipped.players[2], "3 follows the third player");
    await page.keyboard.press("KeyV");
    check(!(await bar(page)).eyes, "V: the fog is nobody's eyes");
    await page.keyboard.press("KeyV");
    await page.keyboard.press("KeyF");
    await step(page, 0.05);
    check((await bar(page)).follow === -1 && (await run(page, "document.getElementById('ui').classList.contains('is-free')")) === true, "F lets go: the free camera, and nobody's HUD");
    // (The free camera looks through nobody's eyes: the fog is lifted, the whole match seen.)
    await page.keyboard.down("KeyD");
    await step(page, 0.6);
    await page.keyboard.up("KeyD");
    await step(page, 2);
    await shot("free");
    await page.keyboard.press("KeyF");
    check((await bar(page)).follow === skipped.players[2], "F again: back to the player it left");
    check((await run(page, "__scrim.ext.ui.layer()")) === "none", "none of its keys opened a menu");
    // The pointer on the timeline: a press puts the head there.
    const track = await json<{ x: number; y: number; w: number; h: number }>(page, "(() => { const b = document.querySelector('.spectate-rail').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; })()");
    await page.mouse.click(track.x + track.w * 0.5, track.y + track.h / 2);
    await settleSeek(page);
    st = await bar(page);
    check(st.length !== null && Math.abs(st.at - st.length / 2) <= st.length * 0.01, `a click on the middle of the timeline puts the head there (${st.at} of ${st.length})`);
    const ticks = await json<{ kills: number; turns: number }>(page, "({ kills: document.querySelectorAll('.spectate-mark:not(.spectate-mark--turn)').length, turns: document.querySelectorAll('.spectate-mark--turn').length })");
    check(ticks.kills > 5 && ticks.turns >= 1, `the timeline marks the kills and the match's end (${ticks.kills} kill ticks, ${ticks.turns} turns)`);
    await step(page, 6);
    await page.mouse.move(track.x + track.w * 0.31, track.y + track.h / 2);
    await shot("playing");
    if (want.includes("playing-720") && (w !== 1280 || h !== 720)) {
      await page.setViewportSize({ width: 1280, height: 720 });
      await step(page, 0.1);
      await warmUp(page);
      await settle(page);
      await snap("playing-1280x720");
      await page.setViewportSize({ width: w, height: h });
      await step(page, 0.1);
      await warmUp(page);
    }
    await page.mouse.move(w / 2, h / 3);
    await page.click(".spectate-follow");
    await step(page, 0.1);
    check((await bar(page)).list && (await json<number>(page, "document.querySelectorAll('.spectate-rows .spectate-row').length")) === 10, "a click on Following opens the list: ten players, each by its number key");
    await shot("follow");
    await page.click(".spectate-rows .spectate-row:nth-child(6)");
    await step(page, 0.1);
    st = await bar(page);
    check(!st.list && st.follow === st.players[5], "a click on a row follows that player, and the list goes");
    // Its own end: the results of a replay offer it again, a match like it, the menu.
    await page.keyboard.press("End");
    await settleSeek(page);
    await step(page, 0.5);
    const after = await json<string[]>(page, "[...document.querySelectorAll('.mode-action')].map((b) => b.textContent)");
    check((await run(page, "__scrim.screen")) === "results" && after.join() === "Watch again,Play again,Main menu", `at its end a replay offers itself again, a match like it, and the menu (${after.join(", ")})`);

    // ------------------------------------------------------------ the page, with its tapes
    await run(page, "__scrim.ext.session.leave()");
    await landed(page);
    await step(page, 3);
    await openList(page);
    page0 = await list(page);
    check(page0.open && page0.tapes?.length === 3 && page0.focus === 0, `Replays lists the three tapes, the newest first and in focus (${page0.tapes?.join(", ")})`);
    await page.keyboard.press("ArrowDown");
    await step(page, 0.1);
    await shot("list");
    // Watched from the page; the menu that follows opens on the page again.
    await page.keyboard.press("Enter");
    await landed(page);
    st = await bar(page);
    check(st.length !== null && st.length > 0 && st.players.length === 6, `Enter on a tape watches it (${st.length} steps, ${st.players.length} players)`);
    await run(page, "__scrim.ext.session.leave()");
    await landed(page);
    await step(page, 1);
    page0 = await list(page);
    check(page0.open && page0.tapes?.length === 3, "leaving a tape watched from the page comes back to the page");
    // Deleted, once asked.
    await page.keyboard.press("Delete");
    await step(page, 0.1);
    check((await list(page)).asking, "Delete asks first");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
    await page.waitForFunction("__scrim.ext.replayList.state().tapes?.length === 2 && !__scrim.ext.replayList.state().busy", null, { timeout: 30_000 });
    check((await kept(page)).length === 2, "and then the tape is gone from the store");
  },
};
