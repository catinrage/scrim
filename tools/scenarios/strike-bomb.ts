/**
 * Strike's bomb (docs/plan M6.4), seven stills of one match on Dust Strike, each with the checks a still cannot make by
 * eye (what the HUD says against the sim, the light and the marks that are there). Nothing is ever drawn round the
 * bomb: no ring, no wave — its beeps are heard.
 *
 *   carried:  an attacker with the bomb (an item, not in hand) strapped across its back, and the HUD's line for it
 *   hand:     the bomb up in hand (key 8) in Site A, and the hint: hold Fire to plant
 *   dropped:  where its carrier fell: the bomb on the floor, its side's marker, the line and its distance
 *   plant:    Fire held in Site A, the bomb in hand: the dial and its label
 *   planted:  the bomb down, its light lit with a beep; the fuse on the bar's clock, the marker still
 *   defuse:   a defender at the bomb with E held — the dial, the line saying so, the marker
 *   blast:    the fuse run out: the shock, the fireball and the column of smoke, the round the attackers'
 *
 * The world is staged by hand where it must be (who carries the bomb, where the dead lie). BOMB_SHOTS=hand,plant,planted:
 * only those. Every check logs `[strike-bomb] ok: …` and fails the run otherwise.
 */
import type { Page } from "playwright-core";
import { BASE_VIEW_HEIGHT, CAMERA_HEIGHT } from "../../src/client/camera";
import { STRIKE_SPOTS } from "../../src/maps/dust-strike";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, js, stepUntil } from "./effects-kit";
import { stage } from "./signature-kit";
import { settle } from "./ui-kit";

function check(ok: boolean, label: string): void {
  console.log(`[strike-bomb] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

/** The page's helpers: the bomb's entity (lying), who carries its item, moving the item to another, the local soldier, a clear spot near a point. */
const PRELUDE = `
  const g = __scrim.game; const sim = g.sim; const st = () => sim.state.mode.state;
  const bomb = () => sim.state.entities.find((e) => e.kind === "bomb");
  const carrier = () => sim.state.soldiers.find((s) => s.items.some((i) => i.def === "c4"));
  const hand = (s) => s.items.find((i) => i.uid === s.hand)?.def ?? "";
  const handTo = (to) => { const c = carrier(); if (!c || c.id === to.id) return; const k = c.items.findIndex((i) => i.def === "c4"); const [it] = c.items.splice(k, 1); if (c.hand === it.uid) c.hand = -1; to.items.push(it); };
  const me = () => sim.soldier(g.localId);
  const clear = (x, y) => { const m = sim.map; for (let r = 0; r <= 8; r += 0.5) for (let a = 0; a < (r === 0 ? 1 : 12); a++) { const px = x + Math.cos(a / 12 * Math.PI * 2) * r; const py = y + Math.sin(a / 12 * Math.PI * 2) * r;
    if (m.isWalkable(Math.floor(px), Math.floor(py)) && !m.obstacles.some((o) => Math.hypot(px - o.x, py - o.y) < o.r + 0.6)) return { x: px, y: py }; } return { x, y }; };
`;
const page$ = (page: Page, body: string): Promise<unknown> => run(page, `(() => { ${PRELUDE} ${body} })()`);

interface View {
  line: string;
  tone: string;
  hint: string;
  channel: string;
  caption: string;
  clock: string;
  marks: { kind: string; label: string }[];
}
const view = (page: Page) =>
  get<View>(
    page,
    `(() => { const q = (s) => document.querySelector(s); const t = (s) => (q(s)?.textContent ?? "").trim(); const up = (s) => { const n = q(s); return !!n && !n.hidden; };
      return { line: up('[data-ui="strike-bomb"]') ? t('[data-ui="strike-bomb"]') : "", tone: q('[data-ui="strike-bomb"]')?.dataset.tone ?? "", hint: t('[data-ui="hint"]'), channel: up('[data-ui="channel"]') ? t('[data-ui="channel-label"]') : "",
        caption: t(".mode-caption"), clock: t(".mode-clock"), marks: [...document.querySelectorAll(".pingmark")].map((n) => ({ kind: n.dataset.kind, label: n.querySelector(".pingmark-label")?.textContent ?? "" })) }; })()`,
  );

/** A still: the CSS settled, the world rendered, then a frame — the camera as the shot pinned it. */
async function still(page: Page, snap: (n: string) => Promise<void>, label: string): Promise<void> {
  await run(page, "__scrim.game.render()");
  await settle(page);
  await snap(label);
}

/**
 * The camera `tiles` tall (the play camera is 15), pinned over (x, y) — or over the player, where it stands now (the
 * camera that follows leads toward the aim: the player would stand off its middle).
 */
const pin = (page: Page, at: { x: number; y: number } | null, tiles: number): Promise<unknown> =>
  run(
    page,
    `(() => { ${PRELUDE} const at = ${at ? js(at) : "{ x: me().x, y: me().y }"}; __scrim.camera({ x: at.x, y: at.y, viewHeight: ${tiles}, height: ${(CAMERA_HEIGHT * tiles) / BASE_VIEW_HEIGHT} }); })()`,
  );

/** Brought up to the live round, the bomb in the local attacker's inventory (not in hand), the world still (bots stand where they are put). */
async function open(page: Page): Promise<void> {
  await reopen(page, "mode=strike&map=dust-strike");
  await stage(page, { time: "golden", ai: false, keepBots: 9, fog: true, god: true });
  await stepUntil(page, `__scrim.game.sim.state.mode.state.phase === "live"`, 20);
  await page$(page, `handTo(me());`);
  await hold(page, 0.2);
  const side = await get<{ team: number; phase: string; carrier: number; me: number; hand: string }>(page, `(() => { ${PRELUDE} return { team: me().team, phase: st().phase, carrier: carrier()?.id ?? -1, me: me().id, hand: hand(me()) }; })()`);
  check(side.phase === "live" && side.carrier === side.me && side.team === 0 && side.hand !== "c4", `a live round on Dust Strike, the bomb in the local attacker's inventory (${js(side)})`);
}

/** Key 8: the bomb up in the local player's hands, its draw waited out. */
async function takeUp(page: Page): Promise<void> {
  await hold(page, 1 / 64, { slot: 8 });
  await hold(page, 0.8);
  const held = await get<string>(page, `(() => { ${PRELUDE} return hand(me()); })()`);
  check(held === "c4", `key 8 raises the bomb (${js(held)})`);
}

/** In Site A with the bomb in hand, Fire held until it is planted. */
async function plantIt(page: Page): Promise<void> {
  await place(page, STRIKE_SPOTS.siteA, { x: STRIKE_SPOTS.siteA.x - 4, y: STRIKE_SPOTS.siteA.y });
  await takeUp(page);
  await stepUntil(page, `__scrim.game.sim.state.entities.find((e) => e.kind === "bomb")?.state === "planted"`, 5, { buttons: FIRE });
}

/** The bomb's marks on the screen, nothing of them on the ground round it (no ring, no dot over its light). */
const ringless = (page: Page): Promise<boolean> =>
  get<boolean>(page, `[...document.querySelectorAll('.pingmark[data-kind^="bomb"] .pingmark-ground')].every((n) => getComputedStyle(n).display === "none")`);

/** Put the local soldier at `at` (cleared to open floor), aiming at `toward`, at rest; every other soldier far off, out of the way. */
async function place(page: Page, at: { x: number; y: number }, toward: { x: number; y: number }): Promise<{ x: number; y: number }> {
  return get<{ x: number; y: number }>(
    page,
    `(() => { ${PRELUDE} const p = clear(${at.x}, ${at.y}); __scrim.teleport(p.x, p.y); __scrim.setAim(${toward.x}, ${toward.y}); return p; })()`,
  );
}

/** Fire's button bit (sim/command.ts BUTTON.Fire). */
const FIRE = 1;

const SHOTS = {
  /** The bomb on a back. */
  async carried(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    // Out in the attackers' yard, turned away from the camera's north so the pack on the back shows.
    await place(page, STRIKE_SPOTS.attackers, { x: STRIKE_SPOTS.attackers.x - 3, y: STRIKE_SPOTS.attackers.y });
    await pin(page, null, 4);
    await hold(page, 0.4);
    const v = await view(page);
    console.log(`[strike-bomb] carried: ${js(v)}`);
    check(v.line === "You carry the bomb" && v.tone === "carry", `the HUD says so (${js(v.line)})`);
    const drawn = await get<number>(page, `__scrim.game.stats.entities`);
    check(drawn > 0, `entities are drawn (${drawn})`);
    await still(page, snap, "1-carried");
  },

  /** The bomb in hand, in the site. */
  async hand(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    await place(page, STRIKE_SPOTS.siteA, { x: STRIKE_SPOTS.siteA.x - 4, y: STRIKE_SPOTS.siteA.y + 1.5 });
    await takeUp(page);
    await pin(page, null, 3.5);
    await hold(page, 0.2);
    const v = await view(page);
    console.log(`[strike-bomb] hand: ${js(v)}`);
    check(/Plant the bomb · 3\.2 s$/.test(v.hint) && /LMB/.test(v.hint), `in the site, the hint says hold Fire to plant (${js(v.hint)})`);
    await still(page, snap, "2-hand");
  },

  /** Where its carrier fell. */
  async dropped(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    // A team mate carries it, alone on the open floor in the yard; the player stands a few metres off.
    const info = await get<{ x: number; y: number; id: number }>(
      page,
      `(() => { ${PRELUDE} const mate = sim.state.soldiers.find((s) => s.team === me().team && s.id !== me().id && s.alive); handTo(mate);
        const p = clear(${STRIKE_SPOTS.attackers.x + 1.5}, ${STRIKE_SPOTS.attackers.y + 2}); mate.x = p.x; mate.y = p.y; mate.vx = 0; mate.vy = 0;
        const q = clear(p.x - 4, p.y - 1.5); __scrim.teleport(q.x, q.y); __scrim.setAim(q.x - 3, q.y);
        for (const s of sim.state.soldiers) if (s.id !== me().id && s.id !== mate.id) { s.x = ${STRIKE_SPOTS.defenders.x}; s.y = ${STRIKE_SPOTS.defenders.y}; }
        return { x: p.x, y: p.y, id: mate.id }; })()`,
    );
    await hold(page, 0.2);
    await run(page, `(() => { ${PRELUDE} const m = sim.soldier(${info.id}); for (let i = 0; i < 6 && m.alive; i++) __scrim.ext.areas.blast(m.x, m.y, "rpg-rocket", 0.6); })()`);
    // (Long enough for the rocket's smoke to thin out: it would hide what lies there.)
    await hold(page, 9);
    const e = await get<{ state: string; carrier: number; x: number; y: number }>(page, `(() => { ${PRELUDE} const b = bomb(); return { state: b.state, carrier: carrier()?.id ?? -1, x: b.x, y: b.y }; })()`);
    check(e.state === "dropped" && e.carrier === -1 && Math.hypot(e.x - info.x, e.y - info.y) < 1, `where its carrier died it lies (${js(e)})`);
    await pin(page, { x: e.x, y: e.y }, 5);
    await hold(page, 0.3);
    const v = await view(page);
    console.log(`[strike-bomb] dropped: ${js(v)}`);
    check(/^Bomb dropped · \d+ m$/.test(v.line) && v.tone === "drop", `the HUD: dropped, and how far (${js(v.line)})`);
    check(v.marks.some((m) => m.kind === "bomb-dropped" && m.label === "Bomb dropped"), `its side's marker on it (${js(v.marks)})`);
    check(await ringless(page), "no ring pulses round it");
    await still(page, snap, "3-dropped");
  },

  /** Fire held in the site, the bomb in hand. */
  async plant(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    await place(page, STRIKE_SPOTS.siteA, { x: STRIKE_SPOTS.siteA.x - 4, y: STRIKE_SPOTS.siteA.y + 1.5 });
    await takeUp(page);
    await pin(page, null, 3.5);
    await hold(page, 1.8, { buttons: FIRE });
    const v = await view(page);
    const busy = await get<{ what: string; item: string; left: number }>(page, `(() => { ${PRELUDE} return me().busy; })()`);
    console.log(`[strike-bomb] plant: ${js(v)} ${js(busy)}`);
    check(busy?.what === "deploy" && busy.item === "c4" && busy.left > 1 && busy.left < 1.6, `the channel is under way (${js(busy)})`);
    check(v.channel === "Planting the bomb", `the dial says so (${js(v.channel)})`);
    await still(page, snap, "4-plant");
  },

  /** Planted, its light on. */
  async planted(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    await plantIt(page);
    // Out of the way (the planter walks off), the camera over the bomb; a moment on, a beep's light is lit.
    await page$(page, `const b = bomb(); const q = clear(b.x - 4, b.y + 3); __scrim.teleport(q.x, q.y); __scrim.setAim(b.x - 3, b.y + 2.5);`);
    const at = await get<{ x: number; y: number; until: number; plantedAt: number }>(page, `(() => { ${PRELUDE} const b = bomb(); return { x: b.x, y: b.y, until: b.until, plantedAt: b.plantedAt }; })()`);
    await pin(page, at, 4);
    // The second beep: a second after the first.
    await stepUntil(page, `__scrim.game.sim.state.time >= ${at.plantedAt + 1.02}`, 3);
    await hold(page, 0.02);
    const [v, m, lights] = [await view(page), await get<{ phase: string; objective: { what: string; until: number } }>(page, `__scrim.game.sim.state.mode.state`), await get<number>(page, `__scrim.game.stats.lights`)];
    console.log(`[strike-bomb] planted: ${js(v)} ${js(m.objective)} lights ${lights}`);
    check(m.phase === "live" && m.objective.what === "planted" && Math.abs(m.objective.until - (at.plantedAt + 40)) < 1e-6, `the objective is live for the fuse's 40 s (${js(m.objective)})`);
    check(/^Bomb planted · A · \d\d\.\d s$/.test(v.line) && v.tone === "planted", `the HUD line: the site and the seconds (${js(v.line)})`);
    check(/· Bomb planted/.test(v.caption) && /^0:\d\d$/.test(v.clock), `the bar: planted, and the fuse on the clock (${js([v.caption, v.clock])})`);
    check(v.marks.some((m) => m.kind === "bomb" && /^Bomb A · \d+$/.test(m.label)), `the marker over it for everyone (${js(v.marks)})`);
    check(await ringless(page), "no ring pulses round it");
    await still(page, snap, "5-planted");
  },

  /** A defender at the bomb. */
  async defuse(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    await plantIt(page);
    await hold(page, 0.1);
    // The player is a defender from here on (staged by hand: team 1), at the bomb, E held.
    await page$(page, `const b = bomb(); const m = me(); m.team = 1; const q = clear(b.x - 0.9, b.y); __scrim.teleport(q.x, q.y); __scrim.setAim(b.x, b.y);
      for (const s of sim.state.soldiers) if (s.id !== m.id) { s.x = ${STRIKE_SPOTS.defenders.x}; s.y = ${STRIKE_SPOTS.defenders.y}; }`);
    const at = await get<{ x: number; y: number }>(page, `(() => { ${PRELUDE} const b = bomb(); return { x: b.x, y: b.y }; })()`);
    await pin(page, null, 4);
    await hold(page, 0.3);
    let v = await view(page);
    check(/^Hold\s*E\s*Defuse the bomb · 10 s$/.test(v.hint), `a defender at it: the hint says what E does (${js(v.hint)})`);
    await hold(page, 3.4, { buttons: 8 });
    v = await view(page);
    const busy = await get<{ what: string; left: number }>(page, `(() => { ${PRELUDE} return me().busy; })()`);
    console.log(`[strike-bomb] defuse: ${js(v)} ${js(busy)}`);
    check(busy?.what === "defuse-bomb" && busy.left > 6 && busy.left < 7, `the channel is under way (${js(busy)})`);
    check(v.channel === "Defusing the bomb" && /being defused$/.test(v.line), `the dial and the line say so (${js([v.channel, v.line])})`);
    await still(page, snap, "6-defuse");
  },

  /** The fuse run out. */
  async blast(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    await plantIt(page);
    // The planter well off (nobody is hurt: god mode), the camera over the bomb; the last seconds of the fuse, by hand.
    await page$(page, `const b = bomb(); b.until = sim.state.time + 0.4; const q = clear(b.x - 14, b.y + 6); __scrim.teleport(q.x, q.y);
      for (const s of sim.state.soldiers) if (s.id !== me().id) { s.x = ${STRIKE_SPOTS.defenders.x}; s.y = ${STRIKE_SPOTS.defenders.y}; }`);
    const at = await get<{ x: number; y: number }>(page, `(() => { ${PRELUDE} const b = bomb(); return { x: b.x, y: b.y }; })()`);
    await pin(page, at, 17);
    await stepUntil(page, `__scrim.game.sim.state.mode.state.phase === "over"`, 3);
    await hold(page, 0.28);
    const m = await get<{ phase: string; winner: number; reason: string }>(page, `__scrim.game.sim.state.mode.state`);
    const gone = await get<number>(page, `__scrim.game.sim.state.entities.filter((e) => e.kind === "bomb").length`);
    check(m.phase === "over" && m.winner === 0 && m.reason === "exploded" && gone === 0, `the round is the attackers', by the bomb, and the bomb is gone (${js(m)})`);
    const v = await view(page);
    check(/raiders take it · the bomb went off/i.test(v.caption), `the bar says who and why (${js(v.caption)})`);
    await still(page, snap, "7-blast");
  },
};

export const STRIKE_BOMB_SCENARIOS: Scenarios = {
  async "strike-bomb"(page, snap) {
    const wanted = process.env.BOMB_SHOTS?.split(",").map((n) => n.trim());
    for (const [name, shot] of Object.entries(SHOTS)) if (!wanted || wanted.includes(name)) await shot(page, snap);
    await run(page, `__scrim.camera(null)`);
  },
};
