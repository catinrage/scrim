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

export const SPECTATE_SCENARIOS: Scenarios = {
  async spectate(page, snap) {
    const wanted = process.env.SPECTATE_SHOTS?.split(",").map((n) => n.trim());
    for (const [name, shoot] of Object.entries(SHOTS)) if (!wanted || wanted.includes(name)) await shoot(page, snap);
  },
};
