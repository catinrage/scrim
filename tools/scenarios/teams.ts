/**
 * Teams as data (foundation P6a: sim/teams/, client/looks/team-looks.ts), on
 * Dust Yard, the default two-team sandbox left as it is:
 *
 * - `teams-three`: the page reopened with a third team — the N-team proofs'
 *   militia, a test-only definition the page registers when asked
 *   (`?testdefs=1&teams=raiders,taskforce,test-militia&bots=1v2v2`). Two of each
 *   team lined up on the courtyard, each in its own colour (crimson, cobalt,
 *   emerald: heads, shoulders, rings, name tags), at play zoom and close up;
 *   then the three sides fight (bots think and fire, the player spared):
 *   kills between all three in the kill feed, each name in its team's colour;
 *   Tab shows three sections in the three colours; the radar shows the
 *   player's teammate always and the others only as seen, in their colours.
 * - `teams-ffa`: one team hostile to itself (`?teams=raiders&ffa&bots=3`): the
 *   player and three raiders, every one for himself — no friends on the radar
 *   and no tags but for who the player sees, the bots fight each other and
 *   score, the scoreboard one section.
 *
 * Every check logs `[teams] ok: …` and fails the run otherwise.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, stepUntil } from "./effects-kit";
import { frameAt, js, put, stage } from "./signature-kit";
import { clip, settle } from "./ui-kit";

function check(ok: boolean, label: string): void {
  console.log(`[teams] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

/** Every soldier: id, name, team, alive, kills. */
const roster = (page: Page) => get<{ id: number; name: string; team: number; alive: boolean; kills: number }[]>(page, "__scrim.game.sim.state.soldiers.map((s) => ({ id: s.id, name: s.name, team: s.team, alive: s.alive, kills: s.kills }))");

/** Each team's HUD colour (its look's), by index. */
const teamColors = async (page: Page): Promise<string[]> => {
  const n = await get<number>(page, "__scrim.game.sim.state.teams.length");
  const out: string[] = [];
  for (let t = 0; t < n; t++) out.push(await get<string>(page, `getComputedStyle(document.querySelector('[data-ui="scoreboard"] .score-team:nth-child(${t + 1})')).getPropertyValue("--team").trim()`));
  return out;
};

/** A close-up of the radar. */
async function radarClip(page: Page, label: string): Promise<void> {
  const r = await get<number[]>(page, `(() => { const b = document.querySelector(".radar").getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
  const pad = 26;
  await clip(page, label, Math.floor(r[0]! - pad), Math.floor(r[1]! - pad), Math.ceil(r[2]! + pad * 2), Math.ceil(r[3]! + pad * 2));
}

/** Hold Tab over a still: the scoreboard, its sections' names, and a frame of it. */
async function scoreboard(page: Page, snap: (n: string) => Promise<void>, label: string): Promise<{ name: string; total: string; color: string }[]> {
  await page.keyboard.down("Tab");
  await hold(page, 0.1);
  await settle(page);
  const sections = await get<{ name: string; total: string; color: string }[]>(
    page,
    `[...document.querySelectorAll('[data-ui="scoreboard"] .score-team')].map((b) => ({ name: b.querySelector(".score-team-name").textContent, total: b.querySelector(".score-team-total").textContent, color: b.style.getPropertyValue("--team") }))`,
  );
  await snap(label);
  await page.keyboard.up("Tab");
  await hold(page, 0.1);
  return sections;
}

export const TEAMS_SCENARIOS: Scenarios = {
  async "teams-three"(page, snap) {
    await reopen(page, "testdefs=1&teams=raiders,taskforce,test-militia&bots=1v2v2");
    const ids = await stage(page, { time: "noon", ai: false, keepBots: 5, fog: false, god: true });
    const all = await roster(page);
    check(
      js(all.map((s) => [s.name, s.team])) === js([["Player", 0], ["Viper", 1], ["Boar", 2], ["Hawk", 0], ["Cobra", 1], ["Lynx", 2]]),
      `three teams' rosters, the other teams' first each round (${js(all.map((s) => [s.name, s.team]))})`,
    );
    const byTeam = [0, 1, 2].map((t) => all.filter((s) => s.team === t).map((s) => s.id));

    // The line-up: a row per team on the courtyard's paving (east of the well), facing south-east, every skin different.
    for (const [team, squad] of byTeam.entries()) {
      for (const [i, id] of squad.entries()) {
        await put(page, id, 33.2 + i * 1.6, 16.2 + team * 1.7, 0.6, ["carbine", "scattergun"][i]);
        await run(page, `__scrim.game.sim.setSkin(${id}, ${i + team})`);
      }
    }
    await run(page, `__scrim.setAim(40, 20)`);
    await hold(page, 0.4);
    const tags = await get<{ id: string; color: string }[]>(page, `[...document.querySelectorAll(".nametag")].map((n) => ({ id: n.dataset.id, color: n.style.getPropertyValue("--team") }))`);
    const tagColors = new Set(tags.map((t) => t.color));
    check(tags.length === 5 && tagColors.size === 3, `a name tag each (not the player's), in three colours (${js(tags)})`);
    await frameAt(page, snap, "lineup-play", [34.0, 17.9, 15]);
    await frameAt(page, snap, "lineup-near", [34.0, 17.9, 6.5]);
    await run(page, `__scrim.timeOfDay("golden")`);
    await frameAt(page, snap, "lineup-golden", [34.0, 17.9, 6.5]);
    await run(page, `__scrim.timeOfDay("night")`);
    await frameAt(page, snap, "lineup-night", [34.0, 17.9, 6.5]);
    await run(page, `__scrim.timeOfDay("noon")`);

    // The fight: a triangle round the courtyard, the bots thinking and firing, the fog of war on, the player spared.
    const spots = [
      [23.5, 16.5, 0],
      [41.5, 17.5, Math.PI],
      [31.5, 23.5, -Math.PI / 2],
    ] as const;
    for (const [team, squad] of byTeam.entries()) {
      const [x, y, aim] = spots[team]!;
      for (const [i, id] of squad.entries()) await put(page, id, x + (team === 2 ? i * 2.5 : 0), y + (team === 2 ? 0 : i * 2.5), aim);
    }
    await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { botsAi: true, fogOfWar: true }); g.applySettings(); })()`);
    const killed = `(() => { const s = __scrim.game.sim.state.soldiers; return [0, 1, 2].every((t) => s.some((x) => x.team === t && x.deaths > 0)); })()`;
    const took = await stepUntil(page, killed, 40);
    // The feed shows a kill when its round lands (client/tracer.ts): let the last ones land.
    await hold(page, 0.5);
    const after = await roster(page);
    const feed = await get<{ killer: string; victim: string; killerTeam: number; victimTeam: number }[]>(page, "__scrim.ext.ui.feed()");
    console.log(`[teams] after ${took.toFixed(1)} s: ${js(after.map((s) => [s.name, s.team, s.kills]))}; feed ${js(feed)}`);
    check([0, 1, 2].every((t) => after.some((s) => s.team === t) && feed.some((f) => f.victimTeam === t)), "every team has lost a soldier: the kill feed shows all three");
    check(feed.every((f) => f.killerTeam !== f.victimTeam || f.killer === ""), "nobody killed a teammate");
    const feedColors = await get<string[]>(page, `[...document.querySelectorAll(".killfeed .feed-name")].map((n) => n.style.getPropertyValue("--team"))`);
    check(new Set(feedColors).size >= 2, `the feed's names in their teams' colours (${js([...new Set(feedColors)])})`);
    await frameAt(page, snap, "fight", null);
    const feedBox = await get<number[]>(page, `(() => { const b = document.querySelector(".killfeed").getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
    await clip(page, "killfeed", Math.floor(feedBox[0]! - 12), Math.floor(feedBox[1]! - 8), Math.ceil(feedBox[2]! + 24), Math.ceil(feedBox[3]! + 16));

    const board = await scoreboard(page, snap, "scoreboard");
    const colors = await teamColors(page);
    check(js(board.map((b) => b.name)) === js(["Raiders", "Task Force", "Militia"]), `three sections: ${js(board.map((b) => b.name))}`);
    check(new Set(colors).size === 3 && board.every((b, i) => b.color === colors[i]), `each in its team's colour (${js(colors)})`);
    const totals = [0, 1, 2].map((t) => after.filter((s) => s.team === t).reduce((n, s) => n + s.kills, 0));
    check(js(board.map((b) => Number(b.total))) === js(totals), `each section's total is its members' kills (${js(totals)})`);

    // The radar: Hawk always (a friend), the others only as seen — each in its team's colour.
    const me = ids[0]!;
    await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { if (s.id !== ${me} && !s.alive) { s.alive = true; s.hp = 100; } })`);
    await run(page, `(() => { const g = __scrim.game; g.settings.botsAi = false; g.applySettings(); })()`);
    const [hawk] = byTeam[0]!.filter((id) => id !== me);
    const [viper] = byTeam[1]!;
    const [boar, lynx] = byTeam[2]!;
    await put(page, me, 23.5, 16.5, 0);
    await put(page, hawk!, 16.5, 22.5, 0);
    await put(page, viper!, 29.5, 16.5, Math.PI);
    await put(page, boar!, 27.5, 14.5, Math.PI / 2);
    await put(page, lynx!, 45.5, 25.5, Math.PI);
    await run(page, `__scrim.setAim(28, 16.5)`);
    await hold(page, 0.3);
    const c = await get<{ enemies: { x: number; team: number }[]; friends: number; friendTeams: number[] }>(page, "__scrim.ext.ui.radarContacts()");
    check(c.friends === 1 && c.friendTeams[0] === 0, `the teammate on the radar (${js(c)})`);
    const seen = new Set(c.enemies.map((e) => e.team));
    check(seen.has(1) && seen.has(2) && !c.enemies.some((e) => e.x === 45.5), `enemies of both other teams in sight on it, the one out of sight not (${js(c.enemies)})`);
    await frameAt(page, snap, "radar", null);
    await radarClip(page, "radar");
  },

  async "teams-ffa"(page, snap) {
    await reopen(page, "teams=raiders&ffa&bots=3");
    const ids = await stage(page, { time: "golden", ai: false, keepBots: 3, fog: true, god: true });
    const all = await roster(page);
    check(all.length === 4 && all.every((s) => s.team === 0), `four raiders (${js(all.map((s) => s.name))})`);
    const [me, a, b, c] = ids;
    await put(page, me!, 23.5, 16.5, 0);
    await put(page, a!, 27.5, 16.5, Math.PI);
    await put(page, b!, 30.5, 19.5, Math.PI);
    // Out of sight: south of the courtyard's southern wall row.
    await put(page, c!, 25.5, 29.5, 0);
    await run(page, `__scrim.setAim(28, 17)`);
    await hold(page, 0.3);
    const radar = await get<{ enemies: { x: number }[]; friends: number }>(page, "__scrim.ext.ui.radarContacts()");
    const tags = await get<string[]>(page, `[...document.querySelectorAll(".nametag")].map((n) => n.dataset.id)`);
    check(radar.friends === 0, `no friends on the radar in a free-for-all (${js(radar)})`);
    check(!tags.includes(String(c)) && tags.length >= 1, `tags only for those in sight — not the raider behind the wall (${js(tags)})`);
    await frameAt(page, snap, "sight", null);
    await radarClip(page, "radar");

    // They fight it out.
    await run(page, `(() => { const g = __scrim.game; g.settings.botsAi = true; g.applySettings(); })()`);
    const took = await stepUntil(page, `__scrim.game.sim.state.soldiers.filter((s) => s.isBot).reduce((n, s) => n + s.kills, 0) >= 2`, 40);
    await hold(page, 0.5);
    const after = await roster(page);
    console.log(`[teams] after ${took.toFixed(1)} s: ${js(after.map((s) => [s.name, s.kills, s.alive]))}`);
    check(after.filter((s) => s.kills > 0).length >= 1 && after.reduce((n, s) => n + s.kills, 0) >= 2, "raiders kill raiders, and it scores");
    await frameAt(page, snap, "fight", null);
    const board = await scoreboard(page, snap, "scoreboard");
    check(board.length === 1 && board[0]!.name === "Raiders", `one section (${js(board)})`);
  },
};
