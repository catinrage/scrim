/**
 * Spectating (client/systems/spectate.ts, ui/spectate-bar.ts): four stills of a match of Strike with the player down
 * at dusk, each with the checks a still cannot make by eye.
 *
 *   follow:    competitive Strike, following a living team mate — the bar: whom, the rule, health and weapon, the keys
 *   free-all:  practice, spectate Everyone with a free camera — the fog lifted, the enemies drawn
 *   free-team: practice, Team only with a free camera — the team's fog: the nearest mate's sight, its side's bodies
 *   none:      practice, spectate None — the screen darkened, "Waiting for the next round"
 *
 * SPECTATE_SHOTS=follow,none: only those. Every check logs `[spectate] ok: …` and fails the run otherwise.
 *
 * `spectate-choose` (ui/team-menu.ts, server/team-change.ts — choosing to spectate, CS's way), each in a match against
 * bots on the page's own machine:
 *
 *   team-menu:        Team Deathmatch, the team menu over the match by its key (M): Auto, the sides, Spectate, "Now"
 *                     on the player's side; Spectate chosen with the keys, and the player watches
 *   follow-bot:       Team Deathmatch, a spectator following a bot — the bar: Spectator, whom, the keys, Team's
 *   spectator-strike: competitive Strike mid-round, a spectator's free camera over the other side: nothing hidden
 *
 * CHOOSE_SHOTS=team-menu: only those.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, js, stepUntil } from "./effects-kit";
import { frameAt, stage } from "./signature-kit";
import { settle } from "./ui-kit";

function check(ok: boolean, label: string): void {
  console.log(`[spectate] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

interface Watched {
  watched: number;
  free: boolean;
  mates: number[];
  rule: number;
}
const watched = (page: Page) => get<Watched>(page, "__scrim.ext.spectate.state()");
/** The bar's print ("" while it is hidden). */
const bar = (page: Page) => get<string>(page, `(() => { const n = document.querySelector('[data-ui="spectate"]'); return n && !n.hidden ? n.textContent.trim() : ""; })()`);

/** A still: the CSS settled, the world rendered, then a frame. */
async function still(page: Page, snap: (n: string) => Promise<void>, label: string): Promise<void> {
  await run(page, "__scrim.game.render()");
  await settle(page);
  await frameAt(page, snap, label, null);
}

/** The match (`query`) at dusk, its round live; the player brought down alone, away from its side, by blasts that are nobody's. */
async function down(page: Page, query: string): Promise<void> {
  await reopen(page, query);
  await stage(page, { time: "golden", ai: true, keepBots: 9, fog: true, god: false });
  let t = 0;
  while (t < 30 && !(await run(page, `__scrim.game.sim.state.mode.state.phase === "live"`))) t += await stepUntil(page, `__scrim.game.sim.state.mode.state.phase === "live"`, 10);
  await hold(page, 4);
  const dead = await get<boolean>(
    page,
    `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); __scrim.teleport(me.x + 14, me.y + 9);
      for (let i = 0; i < 6 && me.alive; i++) __scrim.ext.areas.blast(me.x, me.y, "rpg-rocket", 0.6); return !me.alive; })()`,
  );
  await hold(page, 1.5);
  check(dead, `the player is down (${query})`);
}

const SHOTS = {
  async follow(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await down(page, "mode=strike");
    const w = await watched(page);
    const text = await bar(page);
    console.log(`[spectate] follow: ${js(w)}; ${js(text)}`);
    check(w.watched >= 0 && w.mates.includes(w.watched) && !w.free, `it follows a living team mate (${js(w)})`);
    check(/^Spectating/.test(text) && /Team only/.test(text) && /Next/.test(text) && !/Free camera/.test(text), `the bar: whom, Team only, the keys — no free camera in the competitive game (${js(text)})`);
    await still(page, snap, "1-follow");
  },

  async "free-all"(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await down(page, "mode=strike-practice&rules=spectate:0,free-camera:1");
    await run(page, `__scrim.ext.spectate.watch(-1, true)`);
    await hold(page, 0.5);
    // Over the middle of the map, where the sides meet.
    await run(page, `(() => { const g = __scrim.game; const foes = g.sim.state.soldiers.filter((s) => s.alive && s.team !== g.sim.soldier(g.localId).team); const f = foes[0]; if (f) { g.camera.follow.x = f.x; g.camera.follow.y = f.y; } })()`);
    await hold(page, 1.2);
    const w = await watched(page);
    const text = await bar(page);
    const seen = await get<{ foes: number; drawn: boolean }>(page, `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); return { foes: g.sim.state.soldiers.filter((s) => s.team !== me.team && s.alive).length, drawn: !g.visibility.enabled }; })()`);
    console.log(`[spectate] free-all: ${js(w)}; ${js(text)}; ${js(seen)}`);
    check(w.free && w.rule === 0, `the free camera, under Everyone (${js(w)})`);
    check(seen.drawn && seen.foes > 0, `the fog lifted: every enemy known and drawn (${js(seen)})`);
    check(/^Free camera/.test(text) && /Everyone/.test(text) && /Move/.test(text) && /Follow/.test(text), `the bar: Free camera, Everyone, its keys (${js(text)})`);
    await still(page, snap, "2-free-all");
  },

  async "free-team"(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await down(page, "mode=strike-practice&rules=spectate:1,free-camera:1");
    await run(page, `__scrim.ext.spectate.watch(-1, true)`);
    await hold(page, 1.2);
    const w = await watched(page);
    const text = await bar(page);
    const fog = await get<{ enabled: boolean }>(page, `({ enabled: __scrim.game.visibility.enabled })`);
    console.log(`[spectate] free-team: ${js(w)}; ${js(text)}; ${js(fog)}`);
    check(w.free && w.rule === 1, `the free camera, under Team only (${js(w)})`);
    check(fog.enabled, "its side's fog: what no mate sees stays hidden");
    check(/^Free camera/.test(text) && /Team only/.test(text), `the bar: Free camera, Team only (${js(text)})`);
    await still(page, snap, "3-free-team");
  },

  async none(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await down(page, "mode=strike-practice&rules=spectate:2");
    const w = await watched(page);
    const text = await bar(page);
    const fade = await get<number>(page, "__scrim.game.post.fade");
    console.log(`[spectate] none: ${js(w)}; ${js(text)}; fade ${fade}`);
    check(w.watched < 0 && !w.free && w.mates.length === 0, `nobody to watch (${js(w)})`);
    check(text === "Waiting for the next round", `the one line of the wait (${js(text)})`);
    await still(page, snap, "4-none");
  },
} as const;

/** The match (`query`) at dusk, its bots thinking, the player in it; then a moment of play. */
async function own(page: Page, query: string): Promise<void> {
  await reopen(page, query);
  await stage(page, { time: "golden", ai: true, keepBots: 9, fog: true, god: false });
  await hold(page, 2);
}

/** Where the client says the player is: its soldier, and how it watches. */
const place = (page: Page) => get<{ you: number; watcher: { side: number; waits: boolean } | null; layer: string }>(page, `({ you: __scrim.game.localId, watcher: __scrim.game.watcher, layer: __scrim.ext.ui.layer() })`);

const CHOOSE = {
  async "team-menu"(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await own(page, "mode=tdm");
    await page.keyboard.press("KeyM");
    await hold(page, 0.4);
    const tiles = await get<string[]>(page, `[...document.querySelectorAll('[data-ui="team"] .side-tile')].map((b) => [...b.children].map((c) => c.textContent.trim()).join(" "))`);
    const shown = await place(page);
    console.log(`[spectate] team-menu: ${js(tiles)}; ${js(shown)}`);
    check(shown.layer === "team" && tiles.length === 4, `M opens the team menu over the match (${js(shown)})`);
    check(/^00 Auto/.test(tiles[0] ?? "") && /^Now/.test(tiles[1] ?? "") && /Spectate/.test(tiles[3] ?? ""), `Auto, the sides — the player's marked Now —, Spectate (${js(tiles)})`);
    await still(page, snap, "5-team-menu");
    // Spectate, with the keys: two tiles on, Enter.
    for (const key of ["ArrowRight", "ArrowRight", "Enter"]) {
      await page.keyboard.press(key);
      await hold(page, 0.1);
    }
    await hold(page, 0.5);
    const after = await place(page);
    check(after.layer === "none" && after.you === -1 && after.watcher?.side === -1 && after.watcher.waits === false, `Spectate chosen: the menu goes, and the player watches (${js(after)})`);
  },

  async "follow-bot"(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await own(page, "mode=tdm");
    await run(page, "__scrim.game.team.choose(null, true)");
    await hold(page, 1.5);
    const w = await watched(page);
    const text = await bar(page);
    const bots = await get<boolean>(page, `__scrim.game.sim.soldier(${w.watched})?.isBot === true`);
    console.log(`[spectate] follow-bot: ${js(w)}; ${js(text)}`);
    check(w.watched >= 0 && bots && !w.free, `the spectator follows a bot (${js(w)})`);
    check(/^Spectator/.test(text) && /Spectating/.test(text) && /Next/.test(text) && /Free camera/.test(text) && /Team/.test(text), `the bar: Spectator, whom, the keys — the team menu's too (${js(text)})`);
    await still(page, snap, "6-follow-bot");
  },

  async "spectator-strike"(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await own(page, "mode=strike");
    let t = 0;
    while (t < 30 && !(await run(page, `__scrim.game.sim.state.mode.state.phase === "live"`))) t += await stepUntil(page, `__scrim.game.sim.state.mode.state.phase === "live"`, 10);
    await hold(page, 3);
    const side = await get<number>(page, `__scrim.game.sim.soldier(__scrim.game.localId).team`);
    await run(page, "__scrim.game.team.choose(null, true)");
    await hold(page, 0.5);
    await run(page, `__scrim.ext.spectate.watch(-1, true)`);
    await hold(page, 0.5);
    // Over the other side, whom the player's own side cannot see.
    await run(page, `(() => { const g = __scrim.game; const foes = g.sim.state.soldiers.filter((s) => s.alive && s.team !== ${side}); const f = foes[0]; if (f) { g.camera.follow.x = f.x; g.camera.follow.y = f.y; } })()`);
    await hold(page, 1.2);
    const w = await watched(page);
    const text = await bar(page);
    const seen = await get<{ foes: number; drawn: boolean }>(page, `(() => { const g = __scrim.game; return { foes: g.sim.state.soldiers.filter((s) => s.team !== ${side} && s.alive).length, drawn: !g.visibility.enabled }; })()`);
    console.log(`[spectate] spectator-strike: ${js(w)}; ${js(text)}; ${js(seen)}`);
    check(w.free && (await place(page)).watcher?.side === -1, `a spectator's free camera in competitive Strike (${js(w)})`);
    check(seen.drawn && seen.foes > 0, `nothing hidden: every body of the other side known and drawn (${js(seen)})`);
    check(/^Spectator/.test(text) && /Free camera/.test(text) && /Move/.test(text) && /Team/.test(text), `the bar: Spectator, Free camera, its keys (${js(text)})`);
    await still(page, snap, "7-spectator-strike");
  },
} as const;

export const SPECTATE_SCENARIOS: Scenarios = {
  async spectate(page, snap) {
    const wanted = process.env.SPECTATE_SHOTS?.split(",").map((n) => n.trim());
    for (const [name, shoot] of Object.entries(SHOTS)) if (!wanted || wanted.includes(name)) await shoot(page, snap);
  },
  async "spectate-choose"(page, snap) {
    const wanted = process.env.CHOOSE_SHOTS?.split(",").map((n) => n.trim());
    for (const [name, shoot] of Object.entries(CHOOSE)) if (!wanted || wanted.includes(name)) await shoot(page, snap);
  },
};
