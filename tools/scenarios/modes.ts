/**
 * Game modes and assists (foundation P6b; the playtest round's assists) on
 * Dust Yard, real GPU:
 *
 * - `modes-tdm`: Team Deathmatch (`?mode=tdm&bots=2v3&limit=6`), the bots
 *   fighting, the player spared: the match bar (a tile per team in its colour,
 *   the clock between them), Tab (K · A · D, the mode's goal as the foot),
 *   the end banner when a team reaches 6 (play frozen: nobody moves), the
 *   next match after the intermission (0 – 0), then the clock's last seconds
 *   (urgent) and a match ended by time.
 * - `modes-dm`: Deathmatch (`?mode=dm&bots=5&limit=5`): the player's kills
 *   and place beside the leader's and the top three, Tab (one section), the
 *   end banner with the podium, the next match.
 * - `assists`: the sandbox: Hawk wounds Viper (41+) and the player finishes
 *   him — "Player + Hawk [carbine] Viper"; the player's flash whites Cobra out
 *   and Hawk kills him — "Hawk + [flash] Player [carbine] Cobra"; Tab shows
 *   the assists (K · A · D).
 *
 * Every check logs `[modes] ok: …` and fails the run otherwise.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { FIRE, grenadeInHand, hold, stepUntil } from "./effects-kit";
import { frameAt, js, put, recruit, stage } from "./signature-kit";
import { clip, settle } from "./ui-kit";

function check(ok: boolean, label: string): void {
  console.log(`[modes] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

/** The mode's state (the sim's match). */
interface Match {
  phase: string;
  match: number;
  winner: number;
  endedBy: string;
  startedAt: number;
  timeLimit: number;
}
const match = (page: Page) => get<Match>(page, "__scrim.game.sim.state.mode.state");

/** The bar and the banner as the page shows them. */
async function overlay(page: Page): Promise<{ bar: boolean; tiles: string[]; clock: string; board: string[]; banner: boolean; title: string; next: string; podium: string[] }> {
  return get(
    page,
    `(() => { const q = (s) => document.querySelector(s); const all = (s) => [...document.querySelectorAll(s)].map((n) => n.textContent.trim());
      const bar = q('[data-ui="mode-bar"]'); const banner = q('[data-ui="mode-banner"]');
      return { bar: !!bar && !bar.hidden, tiles: all(".mode-scores .mode-tile"), clock: q(".mode-clock")?.textContent ?? "", board: all(".mode-board .mode-place"),
        banner: !!banner && !banner.hidden, title: q(".mode-title")?.textContent ?? "", next: q(".mode-next-count")?.textContent ?? "", podium: all(".mode-podium .mode-place") }; })()`,
  );
}

/** A close-up of an element (padded), next to the frames. */
async function clipOf(page: Page, selector: string, label: string, pad = 18): Promise<void> {
  const r = await get<number[] | null>(page, `(() => { const n = document.querySelector(${js(selector)}); if (!n || n.hidden) return null; const b = n.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
  if (!r) return fail(`nothing to clip at ${selector}`);
  await clip(page, label, Math.floor(r[0]! - pad), Math.floor(r[1]! - pad), Math.ceil(r[2]! + pad * 2), Math.ceil(r[3]! + pad * 2));
}

/** A still: the CSS settled, the world rendered, then a frame. */
async function still(page: Page, snap: (n: string) => Promise<void>, label: string): Promise<void> {
  await run(page, "__scrim.game.render()");
  await settle(page);
  await frameAt(page, snap, label, null);
}

/** Hold Tab over a still: the scoreboard's sections, its foot and the columns, and a frame and a close-up of it. */
async function scoreboard(page: Page, snap: (n: string) => Promise<void>, label: string): Promise<{ sections: string[]; foot: string; head: string[]; rows: string[][] }> {
  await page.keyboard.down("Tab");
  await hold(page, 0.1);
  await settle(page);
  const board = await get<{ sections: string[]; foot: string; head: string[]; rows: string[][] }>(
    page,
    `(() => { const s = document.querySelector('[data-ui="scoreboard"]');
      return { sections: [...s.querySelectorAll(".score-team-name")].map((n) => n.textContent), foot: s.querySelector(".score-foot").textContent,
        head: [...s.querySelectorAll(".score-table thead th")].slice(0, 4).map((n) => n.textContent),
        rows: [...s.querySelectorAll(".score-row")].map((r) => [...r.querySelectorAll("td")].map((d) => d.firstChild ? d.firstChild.textContent : d.textContent)) }; })()`,
  );
  await frameAt(page, snap, label, null);
  await clipOf(page, '[data-ui="scoreboard"]', label, 6);
  await page.keyboard.up("Tab");
  await hold(page, 0.1);
  return board;
}

/** Everyone's position (to see play frozen). */
const positions = (page: Page) => get<number[][]>(page, "__scrim.game.sim.state.soldiers.map((s) => [s.id, Math.round(s.x * 1000), Math.round(s.y * 1000)])");

/** The fight's roster: name, team, kills, assists, deaths. */
const roster = (page: Page) => get<[string, number, number, number, number][]>(page, "__scrim.game.sim.state.soldiers.map((s) => [s.name, s.team, s.kills, s.assists, s.deaths])");

/** The last kill-feed row: killer + assister, victim, and whether a flash did it. */
const lastFeed = (page: Page) => get<{ killer: string; assister: string; flashAssist: boolean; victim: string } | null>(page, "__scrim.ext.ui.feed().at(-1) ?? null");

export const MODES_SCENARIOS: Scenarios = {
  async "modes-tdm"(page, snap) {
    await reopen(page, "mode=tdm&bots=2v3&limit=6&minutes=4");
    await stage(page, { time: "golden", ai: true, keepBots: 5, fog: true, god: true });
    const names = await roster(page);
    check(names.length === 6 && names.filter((r) => r[1] === 0).length === 3, `3 v 3: the player and two raiders against three of the task force (${js(names)})`);
    let o = await overlay(page);
    check(o.bar && !o.banner && o.tiles.length === 2 && o.clock === "4:00", `the bar: two tiles and the clock at 4:00 (${js(o)})`);

    // The fight, until the teams have scored a few between them.
    const took = await stepUntil(page, "__scrim.game.sim.state.teams.reduce((n, t) => n + t.score, 0) >= 3", 90);
    const scores = await get<number[]>(page, "__scrim.game.sim.state.teams.map((t) => t.score)");
    o = await overlay(page);
    console.log(`[modes] after ${took.toFixed(1)} s: ${js(scores)}, ${js(o)}`);
    // A tile's text is its name, then its score (the tile after the clock only reads the other way round).
    check(o.tiles[0] === `Raiders${scores[0]}` && o.tiles[1] === `Task Force${scores[1]}`, `the tiles show the team scores ${js(scores)}: ${js(o.tiles)}`);
    check(/^\d:\d\d$/.test(o.clock), `the clock reads m:ss (${o.clock})`);
    await still(page, snap, "1-playing");
    await clipOf(page, '[data-ui="mode-bar"]', "bar");

    const board = await scoreboard(page, snap, "2-scoreboard");
    check(board.head.join(" ") === "Name K A D", `K · A · D columns (${js(board.head)})`);
    check(board.foot === "Team Deathmatch · First to 6 kills", `the foot is the mode's goal (${board.foot})`);
    check(board.sections.length === 2, `two sections (${js(board.sections)})`);

    // To the end: a team reaches 6.
    await stepUntil(page, `__scrim.game.sim.state.mode.state.phase === "over"`, 150);
    let m = await match(page);
    const final = await get<number[]>(page, "__scrim.game.sim.state.teams.map((t) => t.score)");
    o = await overlay(page);
    const winner = m.winner === 0 ? "Raiders" : "Task Force";
    check(m.endedBy === "score" && Math.max(...final) === 6, `the match ended by the score limit (${js(m)}, ${js(final)})`);
    check(o.banner && o.title.toLowerCase() === `${winner} win`.toLowerCase() && o.podium.length === 3 && o.next !== "", `the banner: ${o.title}, the podium, the countdown (${js(o)})`);
    await still(page, snap, "3-match-over");
    await clipOf(page, '[data-ui="mode-banner"] .mode-banner-body', "banner", 30);
    const before = await positions(page);
    await hold(page, 1);
    check(js(await positions(page)) === js(before), "play is frozen: nobody moves for a second");

    // The intermission, then the next match: every score at 0, everyone back at a spawn point.
    await stepUntil(page, `__scrim.game.sim.state.mode.state.match === 2`, 15);
    await hold(page, 0.3);
    m = await match(page);
    o = await overlay(page);
    const zero = await roster(page);
    check(m.phase === "play" && !o.banner && o.tiles.every((t) => /\D0$/.test(t)) && zero.every((r) => r[2] === 0 && r[3] === 0 && r[4] === 0), `the next match: 0 – 0, no banner, every K A D at 0 (${js(o.tiles)})`);
    await still(page, snap, "4-next-match");

    // The clock's last seconds (the match moved to 20 s left), then time's up.
    await run(page, `(() => { const s = __scrim.game.sim.state; s.mode.state.startedAt = s.time - (s.mode.state.timeLimit - 20); })()`);
    await hold(page, 0.2);
    o = await overlay(page);
    const urgent = await get<boolean>(page, `document.querySelector(".mode-clock").classList.contains("is-urgent")`);
    check(o.clock === "0:20" && urgent, `the clock at 0:20, urgent (${o.clock})`);
    await still(page, snap, "5-last-seconds");
    await clipOf(page, '[data-ui="mode-bar"]', "bar-urgent");
    await stepUntil(page, `__scrim.game.sim.state.mode.state.phase === "over"`, 25);
    m = await match(page);
    o = await overlay(page);
    check(m.endedBy === "time" && o.banner && o.clock === "0:00", `time's up: the banner (${o.title}), the clock at 0:00 (${js(m)})`);
    await still(page, snap, "6-time-up");
  },

  async "modes-dm"(page, snap) {
    await reopen(page, "mode=dm&bots=5&limit=5&minutes=5");
    await stage(page, { time: "noon", ai: true, keepBots: 5, fog: true, god: true });
    const all = await roster(page);
    check(all.length === 6 && all.every((r) => r[1] === 0), `six on the one team, everyone for himself (${js(all.map((r) => r[0]))})`);
    const teams = await get<string[]>(page, "__scrim.game.sim.state.teams.map((t) => t.def)");
    check(js(teams) === js(["everyone"]), `the team is everyone (${js(teams)})`);

    const took = await stepUntil(page, "Math.max(...__scrim.game.sim.state.soldiers.map((s) => s.kills)) >= 2", 90);
    let o = await overlay(page);
    console.log(`[modes] after ${took.toFixed(1)} s: ${js(await roster(page))}; ${js(o)}`);
    check(o.bar && o.tiles.length === 2 && /^You\d+(st|nd|rd|th)\d+$/.test(o.tiles[0]!), `the bar: the player's place and kills beside the leader's (${js(o.tiles)})`);
    check(o.board.length >= 3, `the leaderboard: the top three (and the player below them) (${js(o.board)})`);
    await still(page, snap, "1-playing");
    await clipOf(page, '[data-ui="mode-bar"]', "bar");

    const board = await scoreboard(page, snap, "2-scoreboard");
    check(board.sections.length === 1 && board.sections[0] === "Free-for-all", `one section (${js(board.sections)})`);
    check(board.foot === "Deathmatch · First to 5 kills", `the foot (${board.foot})`);

    await stepUntil(page, `__scrim.game.sim.state.mode.state.phase === "over"`, 150);
    const m = await match(page);
    o = await overlay(page);
    const top = await get<{ name: string; kills: number }>(page, `(() => { const s = __scrim.game.sim.state; const w = s.soldiers.find((x) => x.id === s.mode.state.winner); return { name: w.name, kills: w.kills }; })()`);
    check(m.endedBy === "score" && top.kills === 5 && o.title.toLowerCase() === `${top.name} wins`.toLowerCase(), `the banner names the winner, first to 5 (${o.title}; ${js(top)})`);
    check(o.podium.length === 3 && o.podium[0]!.includes(top.name), `the podium, the winner first (${js(o.podium)})`);
    await still(page, snap, "3-match-over");
    await clipOf(page, '[data-ui="mode-banner"] .mode-banner-body', "banner", 30);

    // The next match, as it begins (a deathmatch's first kill comes within a second).
    await stepUntil(page, `__scrim.game.sim.state.mode.state.match === 2`, 15);
    o = await overlay(page);
    check(!o.banner && o.tiles.every((t) => /\D0$/.test(t)), `the next match: everyone at 0 (${js(o.tiles)})`);
    await still(page, snap, "4-next-match");
  },

  async assists(page, snap) {
    const [me, viper] = await stage(page, { time: "noon", ai: false, keepBots: 1, fog: false, god: true });
    const hawk = await recruit(page, 0, "Hawk");
    const cobra = await recruit(page, 1, "Cobra");
    // Row 19 of Dust Yard is open from wall to wall: Hawk and the player side by side, Viper 8 m east.
    await put(page, me!, 20.5, 19.5, 0);
    await put(page, hawk, 21.5, 18.4, 0);
    await put(page, viper!, 29.5, 19.5, Math.PI);
    await put(page, cobra, 36.5, 22.5, Math.PI);
    await run(page, `__scrim.setAim(29.5, 19.5)`);
    await hold(page, 0.2);

    // Hawk wounds Viper — 41 or more, not a kill — and the player finishes him.
    const aimHawk = Math.atan2(19.5 - 18.4, 29.5 - 21.5);
    await run(page, `__scrim.game.puppets.set(${hawk}, { aimAngle: ${aimHawk}, aimDist: 8, buttons: ${FIRE} })`);
    await stepUntil(page, `__scrim.game.sim.soldier(${viper}).hp <= 55`, 2);
    await run(page, `__scrim.game.puppets.delete(${hawk})`);
    const wounded = await get<{ hp: number; ledger: { by: number; damage: number }[] }>(page, `(() => { const v = __scrim.game.sim.soldier(${viper}); return { hp: v.hp, ledger: v.ledger }; })()`);
    check(wounded.hp > 0 && wounded.ledger[0]?.by === hawk && wounded.ledger[0]!.damage >= 41, `Hawk took 41+ off Viper, who lives (${js(wounded)})`);
    await stepUntil(page, `!__scrim.game.sim.soldier(${viper}).alive`, 2, { buttons: FIRE });
    await hold(page, 0.4);
    const first = await lastFeed(page);
    check(first?.killer === "Player" && first.assister === "Hawk" && !first.flashAssist && first.victim === "Viper", `the feed: Player + Hawk, Viper (${js(first)})`);
    await still(page, snap, "1-damage-assist");
    await clipOf(page, ".killfeed", "feed-damage-assist", 10);

    // The player's flash whites Cobra out (the player facing away); Hawk kills him while he is blind.
    await put(page, hawk, 30.5, 21.5, 0);
    await grenadeInHand(page, "flash");
    await run(page, `__scrim.setAim(33.5, 22.5)`);
    await hold(page, 0.25, { buttons: FIRE });
    await hold(page, 0.05);
    await run(page, `__scrim.setAim(12.5, 19.5)`);
    await stepUntil(page, `(fx().events.flash || 0) > 0`, 3);
    const blind = await get<number>(page, `(() => { const c = __scrim.game.sim.soldier(${cobra}); const b = c.status.find((x) => x.id === "blinded"); return b ? b.amount : 0; })()`);
    check(blind >= 0.5, `Cobra is whited out (${blind.toFixed(2)})`);
    const aim = Math.atan2(22.5 - 21.5, 36.5 - 30.5);
    await run(page, `__scrim.game.puppets.set(${hawk}, { aimAngle: ${aim}, aimDist: 6, buttons: ${FIRE} })`);
    await stepUntil(page, `!__scrim.game.sim.soldier(${cobra}).alive`, 2);
    await run(page, `__scrim.game.puppets.delete(${hawk})`);
    await hold(page, 0.4);
    const second = await lastFeed(page);
    check(second?.killer === "Hawk" && second.assister === "Player" && second.flashAssist && second.victim === "Cobra", `the feed: Hawk + [flash] Player, Cobra (${js(second)})`);
    const flashIcon = await get<boolean>(page, `!!document.querySelector(".killfeed .feed-row:last-child .glyph--flash")`);
    check(flashIcon, "a small flash icon beside the flash assister");
    await run(page, `__scrim.setAim(28.5, 20.5)`);
    await still(page, snap, "2-flash-assist");
    await clipOf(page, ".killfeed", "feed-flash-assist", 10);

    const board = await scoreboard(page, snap, "3-scoreboard");
    const ours = board.rows.map((r) => r.join(" "));
    check(board.head.join(" ") === "Name K A D", `K · A · D (${js(board.head)})`);
    check(ours.some((r) => r.startsWith("Hawk") && r.endsWith("1 1 0")) && ours.some((r) => r.startsWith("Player") && r.endsWith("1 1 0")), `Hawk and the player: a kill and an assist each (${js(ours)})`);
  },
};
