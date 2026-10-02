/**
 * Strike's plain HUD (docs/plan M6: the round, the money, the buy list), five stills of one match of bots with the
 * player among them — and, with each, the checks a still cannot make by eye: what the HUD prints against the sim,
 * and the layout in numbers (nothing outside the window, nothing over anything else, no print under the kit's
 * smallest).
 *
 *   buy:   the first round's freeze, the buy list open on the pistols with one bought (its note, its Refund)
 *   live:  the round live — the bar (the round, the clock, each side's rounds and who of it lives), the purse
 *   won:   the round's end, the player down and watching a team mate: who took it and why, the watch line
 *   swap:  the half — a match of two rounds: the second one's freeze, the sides swapped, the list open on the new
 *          side's gear (what $800 buys, what it does not, what is not to be had)
 *   end:   that match's end: the banner
 *
 * STRIKE_SHOTS=buy,won: only those. Every check logs `[strike] ok: …` and fails the run otherwise.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, js, stepUntil } from "./effects-kit";
import { frameAt, stage } from "./signature-kit";
import { settle } from "./ui-kit";

function check(ok: boolean, label: string): void {
  console.log(`[strike] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

interface Match {
  phase: string;
  round: number;
  half: number;
  winner: number;
  reason: string;
  champion: number;
  endedBy: string;
  scoreLimit: number;
  rounds: number;
}
const match = (page: Page) => get<Match>(page, "__scrim.game.sim.state.mode.state");

interface Roster {
  me: { id: number; team: number; alive: boolean; money: number; x: number; y: number };
  scores: number[];
  names: string[];
  alive: number[];
  all: number[];
}
const roster = (page: Page) =>
  get<Roster>(
    page,
    `(() => { const g = __scrim.game; const st = g.sim.state; const me = g.sim.soldier(g.localId);
      const of = (t) => st.soldiers.filter((s) => s.team === t);
      return { me: { id: me.id, team: me.team, alive: me.alive, money: me.money, x: me.x, y: me.y }, scores: st.teams.map((t) => t.score), names: st.teams.map((t) => t.def),
        alive: st.teams.map((_, t) => of(t).filter((s) => s.alive).length), all: st.teams.map((_, t) => of(t).length) }; })()`,
  );

/** What the HUD prints: the mode's bar, the purse, the watch line, the banner. */
interface Hud {
  caption: string;
  tiles: string[];
  notes: string[];
  clock: string;
  place: string;
  money: string;
  buy: string;
  purse: boolean;
  watch: string;
  banner: string;
  detail: string;
}
const hud = (page: Page) =>
  get<Hud>(
    page,
    `(() => { const q = (s) => document.querySelector(s); const t = (s) => (q(s)?.textContent ?? "").trim(); const all = (s) => [...document.querySelectorAll(s)].map((n) => n.textContent.trim());
      const up = (s) => { const n = q(s); return !!n && !n.hidden; };
      return { caption: t(".mode-caption"), tiles: all(".mode-scores .mode-tile"), notes: all(".mode-tile-note"), clock: t(".mode-clock"), place: t('[data-ui="strike-place"]'), money: t('[data-ui="strike-money"]'),
        buy: t('[data-ui="strike-buy"]'), purse: up('[data-ui="strike-purse"]'), watch: up('[data-ui="dead-view"]') ? t('[data-ui="dead-view"]') : "", banner: up('[data-ui="mode-banner"]') ? t(".mode-title") : "", detail: t(".mode-detail") }; })()`,
  );

interface Box {
  sel: string;
  x: number;
  y: number;
  r: number;
  b: number;
  font: number;
  opacity: number;
}

/** The boxes of every element `selectors` name that is laid out (each selector: every match), with its print's size and its own opacity. */
const boxes = (page: Page, selectors: readonly string[]) =>
  get<Box[]>(
    page,
    `${js(selectors)}.flatMap((sel) => [...document.querySelectorAll(sel)].flatMap((n) => { if (n.offsetParent === null) return []; const b = n.getBoundingClientRect(); const c = getComputedStyle(n);
      return [{ sel, x: Math.round(b.left * 10) / 10, y: Math.round(b.top * 10) / 10, r: Math.round(b.right * 10) / 10, b: Math.round(b.bottom * 10) / 10, font: Math.round(parseFloat(c.fontSize) * 10) / 10, opacity: Number(c.opacity) }]; }))`,
  );

const size = (page: Page) => get<{ w: number; h: number }>(page, "({ w: innerWidth, h: innerHeight })");
const overlap = (a: Box, c: Box): boolean => a.x < c.r - 0.5 && c.x < a.r - 0.5 && a.y < c.b - 0.5 && c.y < a.b - 0.5;
const inside = (b: Box, w: number, h: number): boolean => b.x >= -0.5 && b.y >= -0.5 && b.r <= w + 0.5 && b.b <= h + 0.5;

/** The kit's smallest print at the harness's window (11.5 px at 1280 × 720), less a hair for the browser's rounding. */
const smallest = async (page: Page): Promise<number> => (await get<number>(page, "Math.min(innerWidth * 0.0125, innerHeight * 0.022222) * 0.72")) - 0.1;

/** A still: the CSS settled, the world rendered, then a frame. */
async function still(page: Page, snap: (n: string) => Promise<void>, label: string): Promise<void> {
  await run(page, "__scrim.game.render()");
  await settle(page);
  await frameAt(page, snap, label, null);
}

/** Step the match on until `cond` (page JS), at most `seconds` of it, a slice at a time (a page call stays short). */
async function playUntil(page: Page, cond: string, seconds: number): Promise<number> {
  let t = 0;
  while (t < seconds) {
    t += await stepUntil(page, cond, Math.min(20, seconds - t));
    if (await run(page, `!!(${cond})`)) return t;
  }
  fail(`"${cond}" was not reached in ${seconds} s of the match`);
  return t;
}

const ST = "__scrim.game.sim.state.mode.state";

/** The match as every still starts it: dusk, the bots thinking and firing, the fog of war on, nobody spared. */
async function open(page: Page, query: string): Promise<void> {
  await reopen(page, query);
  await stage(page, { time: "golden", ai: true, keepBots: 9, fog: true, god: false });
  const m = await match(page);
  const r = await roster(page);
  check(m.phase === "freeze" && m.round === 1 && r.all.join() === "5,5", `a match of Strike in its first freeze, five a side (${js(m.phase)}, round ${m.round}, ${js(r.all)})`);
}

/** The buy list's layout, in numbers. */
async function buyLayout(page: Page): Promise<void> {
  const { w, h } = await size(page);
  const least = await smallest(page);
  const menu = (await boxes(page, [".buymenu"]))[0]!;
  const parts = await boxes(page, [".buymenu-head", ".buymenu .k-tabs", ".buymenu-list", ".buymenu-foot", ".buymenu-hints"]);
  console.log(`[strike] the list's column ${js(menu)}; its parts top to bottom: ${parts.map((p) => `${p.sel} ${p.y}–${p.b} (to x ${p.r})`).join("; ")}`);
  check(parts.length === 5 && parts.every((p) => inside(p, w, h)), `the list's five parts are inside the ${w}×${h} window`);
  check(parts.every((p, i) => i === 0 || p.y >= parts[i - 1]!.b - 0.5), "they stand one under the other, none over the next");
  // The tabs: all six and both keys inside their row, none over another.
  const row = (await boxes(page, [".buymenu .k-tabs"]))[0]!;
  const tabs = await boxes(page, [".buymenu .k-tab", ".buymenu .k-tabs-key"]);
  console.log(`[strike] the tabs' row ${row.x}–${row.r}: ${tabs.map((t) => `${t.sel.split(" ").pop()} ${t.x}–${t.r}`).join(", ")}`);
  check(tabs.length === 8 && tabs.every((t) => t.x >= row.x - 0.5 && t.r <= row.r + 0.5), `six tabs and their two keys lie inside the row (${row.x}–${row.r})`);
  check(tabs.every((a, i) => tabs.every((c, k) => k <= i || !overlap(a, c))), "no tab lies over another");
  // The rows: a name and its price each, the price at the row's end and clear of the name.
  const names = await boxes(page, [".buymenu-list .k-entry-label"]);
  const prices = await boxes(page, [".buymenu-list .buymenu-price"]);
  const list = (await boxes(page, [".buymenu-list"]))[0]!;
  check(names.length > 0 && names.length === prices.length, `every row has its price (${names.length} rows)`);
  check(names.every((n, i) => n.r <= prices[i]!.x + 0.5 && prices[i]!.r <= list.r + 0.5), `a row's name ends before its price, and the price inside the list (to x ${list.r})`);
  // The foot and the hints: inside the column the wash is drawn on.
  const hints = await boxes(page, [".buymenu-hints .k-hint", ".buymenu-refund", ".buymenu-note"]);
  check(hints.every((b) => b.r <= menu.r + 0.5), `the note, Refund and the hints end inside the column (${Math.max(...hints.map((b) => b.r))} of ${menu.r})`);
  // No print under the kit's smallest.
  const prints = await boxes(page, [".buymenu .k-tab-label", ".buymenu .k-tab-index", ".buymenu-price", ".buymenu-bought", ".buymenu-note", ".buymenu-time", ".buymenu-hints .k-label", ".buymenu-list .k-entry-index"]);
  const small = prints.filter((p) => p.font < least);
  console.log(`[strike] print sizes: ${[...new Set(prints.map((p) => `${p.sel.split(" ").pop()} ${p.font}`))].join(", ")} (the kit's smallest: ${least.toFixed(1)})`);
  check(small.length === 0, `no print of the list is under the kit's smallest${small.length ? ` (${small.map((p) => `${p.sel} ${p.font}`).join(", ")})` : ""}`);
  // What stood where the list lies has stepped back; the match's bar is drawn over the list's wash.
  const under = await boxes(page, [".radar", ".hud-vitals", ".strike-purse"]);
  check(under.every((b) => b.opacity === 0), `the radar, the vitals and the purse step back under the list (${under.map((b) => `${b.sel} ${b.opacity}`).join(", ")})`);
  const order = await get<{ bar: string; barAt: string; menu: string; same: boolean }>(
    page,
    `(() => { const bar = document.querySelector(".mode-bar"); const menu = document.querySelector(".buymenu"); const b = getComputedStyle(bar); return { bar: b.zIndex, barAt: b.position, menu: getComputedStyle(menu).zIndex, same: bar.parentElement === menu.parentElement }; })()`,
  );
  check(order.same && order.barAt === "absolute" && order.bar === "1" && order.menu === "auto", `the bar is over the list's wash (${js(order)})`);
  // A row says by its print whether it is to be had: its name bright or faint, a price past the money in the alarm's red.
  const print = await get<{ id: string; off: boolean; dear: boolean; focus: boolean; name: number; price: string }[]>(
    page,
    `[...document.querySelectorAll(".buymenu-list .k-entry")].map((b) => ({ id: b.querySelector(".k-entry-label").textContent, off: b.classList.contains("is-off"), dear: b.classList.contains("is-dear"), focus: b.classList.contains("is-focus"),
      name: Number(getComputedStyle(b.querySelector(".k-entry-label")).opacity), price: getComputedStyle(b.querySelector(".buymenu-price")).color }))`,
  );
  console.log(`[strike] the rows' print: ${print.map((r) => `${r.id}${r.focus ? "*" : ""} name ${r.name} price ${r.price}`).join("; ")}`);
  check(print.every((r) => getComputedOpacity(r) === r.name), "a row's name is bright where it is to be had, faint where it is not, whole in focus");
  check(print.every((r) => (r.price === "rgb(255, 91, 71)") === r.dear), "a price is red exactly where the money does not reach it");
}

/** The opacity a row's name is printed at (css/strike.css): faint when it cannot be bought, whole in focus. */
const getComputedOpacity = (r: { off: boolean; focus: boolean }): number => (r.off ? (r.focus ? 0.62 : 0.34) : r.focus ? 1 : 0.8);

/** The HUD's own layout while a round is played: the purse over the vitals, the bar clear of the radar and the feed. */
async function hudLayout(page: Page, what: string, selectors: readonly string[]): Promise<void> {
  const { w, h } = await size(page);
  const found = await boxes(page, selectors);
  console.log(`[strike] ${what}: ${found.map((b) => `${b.sel} ${b.x},${b.y}–${b.r},${b.b}`).join("; ")}`);
  const out = found.filter((b) => !inside(b, w, h)).map((b) => b.sel);
  const over: string[] = [];
  for (let i = 0; i < found.length; i++) for (let k = i + 1; k < found.length; k++) if (overlap(found[i]!, found[k]!)) over.push(`${found[i]!.sel} × ${found[k]!.sel}`);
  check(out.length === 0, `${what}: inside the window${out.length ? ` (out: ${out.join(", ")})` : ""}`);
  check(over.length === 0, `${what}: nothing over anything else${over.length ? ` (${over.join("; ")})` : ""}`);
}

const SHOTS = {
  /** The first round's freeze, the list open. */
  async buy(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page, "mode=strike");
    // Two seconds in: the bots have bought, the player has its $800.
    await hold(page, 2);
    let h = await hud(page);
    check(h.purse && h.money === "$800" && /^B\s*Buy · 0:\d\d$/.test(h.buy), `the purse: $800, and the way to the list with what is left of buy time (${js([h.money, h.buy, h.place])})`);
    check(h.caption.toLowerCase().includes("round 1 · buy") && /^0:1\d$/.test(h.clock), `the bar: the round and the freeze's clock (${js([h.caption, h.clock])})`);
    // A P250 bought through the list's own road, then the list held open on the pistols with it in focus.
    await run(page, `__scrim.ext.strike.buy("p250")`);
    await hold(page, 0.1);
    await run(page, `__scrim.ext.strike.menu(true, 0, 1)`);
    await hold(page, 0.1);
    const r = await roster(page);
    const said = await get<{ open: boolean; money: number; said: string }>(page, "__scrim.ext.strike.state()");
    check(said.open && r.me.money === 500 && said.money === 500, `a P250 bought: the server's $500 is the list's (${js(said)})`);
    const rows = await get<string[]>(page, `[...document.querySelectorAll(".buymenu-list .k-entry")].map((b) => b.textContent.trim() + (b.classList.contains("is-off") ? " (off)" : ""))`);
    const note = await get<{ note: string; refund: boolean; money: string; time: string }>(
      page,
      `(() => { const q = (s) => document.querySelector(s); return { note: q(".buymenu-note").textContent, refund: !q(".buymenu-refund").hidden, money: q(".buymenu-money").textContent, time: q(".buymenu-time").textContent }; })()`,
    );
    console.log(`[strike] the list: ${js(rows)}; ${js(note)}`);
    check(rows.length === 6 && rows[1]!.includes("P250") && rows[1]!.includes("(off)") && rows[1]!.toLowerCase().includes("bought"), "the attackers' six pistols, the P250 marked bought and not to be had twice");
    check(note.money === "$500" && note.refund && note.note === "Bought this round" && /^0:\d\d left$/.test(note.time), `over the list the money and buy time; under it the row's word and Refund (${js(note)})`);
    await run(page, "__scrim.game.render()");
    await settle(page);
    await buyLayout(page);
    await still(page, snap, "1-buy");
    await run(page, `__scrim.ext.strike.menu(false)`);
    await hold(page, 0.1);
    h = await hud(page);
    check(h.purse && h.money === "$500", `the list shut, the purse is back with what is left (${h.money})`);
  },

  /** The round live: the bar and the purse. */
  async live(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page, "mode=strike");
    await playUntil(page, `${ST}.phase === "live"`, 20);
    // On until somebody is down, or half a minute.
    await stepUntil(page, `__scrim.game.sim.state.soldiers.some((s) => !s.alive)`, 30);
    const [m, r, h] = [await match(page), await roster(page), await hud(page)];
    console.log(`[strike] live: ${js(h)}; ${js(r)}`);
    check(m.phase === "live" && h.caption.toLowerCase().includes("round 1 · first to 13"), `the caption: the round and what wins the match (${h.caption})`);
    check(/^[01]:\d\d$/.test(h.clock), `the round's clock reads m:ss (${h.clock})`);
    check(h.notes.length === 2 && h.notes[0] === `Attack · ${r.alive[0]} of ${r.all[0]}` && h.notes[1] === `Defend · ${r.alive[1]} of ${r.all[1]}`, `each tile: its side and who of it lives (${js(h.notes)})`);
    check(h.purse && h.money === `$${r.me.money.toLocaleString("en-US")}`, `the purse is the player's money (${h.money})`);
    await hudLayout(page, "the HUD in a live round", [".mode-bar", ".radar", ".strike-purse", ".hud-vitals", ".hud-arms", ".killfeed"]);
    await still(page, snap, "2-live");
  },

  /**
   * The round's end, the player down: who took it, and the watch line. Staged by hand, so that a team mate lives to be
   * watched whoever the bots' fight would have gone to: the player is brought down alone, away from its side, as the
   * round begins, and the defenders where they stand before the sides have met (blasts that are nobody's).
   */
  async won(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page, "mode=strike");
    await playUntil(page, `${ST}.phase === "live"`, 20);
    await hold(page, 1);
    // Out in the open west of the well, twelve metres and more from the others: nothing of the blast reaches them.
    const dead = await get<boolean>(
      page,
      `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); __scrim.teleport(me.x + 14, me.y + 9);
        for (let i = 0; i < 6 && me.alive; i++) __scrim.ext.areas.blast(me.x, me.y, "rpg-rocket", 0.6); return !me.alive; })()`,
    );
    await hold(page, 1.5);
    let r = await roster(page);
    let h = await hud(page);
    check(dead && !r.me.alive && r.alive[r.me.team] === 4, `the player is down, alone: its four team mates live (${js(r.alive)})`);
    const mates = await get<string[]>(page, `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); return g.sim.state.soldiers.filter((s) => s.team === me.team && s.alive).map((s) => s.name); })()`);
    check(/^Watching /i.test(h.watch) && mates.some((n) => h.watch.includes(n)) && /Next/.test(h.watch) && /Previous/.test(h.watch), `down, it watches a team mate: one line says whom, and the buttons that go on (${js(h.watch)})`);
    const watched = await get<{ watched: number; mates: number[] }>(page, "__scrim.ext.deadView.state()");
    const eye = await get<{ cam: number[]; mate: number[] }>(page, `(() => { const g = __scrim.game; const s = g.sim.soldier(${watched.watched}); return { cam: [g.camera.x, g.camera.y], mate: [s.x, s.y] }; })()`);
    check(watched.mates.length === 4 && Math.hypot(eye.cam[0]! - eye.mate[0]!, eye.cam[1]! - eye.mate[1]!) < 8, `the camera is on the one watched (${js(eye)})`);
    // The defenders, where they stand: the round is the attackers'.
    await run(
      page,
      `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId);
        for (const s of g.sim.state.soldiers.filter((s) => s.team !== me.team)) for (let i = 0; i < 6 && s.alive; i++) __scrim.ext.areas.blast(s.x, s.y, "rpg-rocket", 0.6); })()`,
    );
    await playUntil(page, `${ST}.phase === "over"`, 5);
    await hold(page, 0.6);
    const m = await match(page);
    r = await roster(page);
    h = await hud(page);
    console.log(`[strike] won: ${js({ winner: m.winner, reason: m.reason })}; ${js(h)}`);
    check(m.winner === r.me.team && h.caption.toLowerCase().includes("round 1 · raiders take it · the other side is down"), `the caption says who took the round, and why (${h.caption})`);
    check(h.tiles.length === 2 && r.scores.join() === "1,0" && h.notes.join() === "Attack · 4 of 5,Defend · 0 of 5", `the round is on the winner's tile, and who lives beside each side (${js(h.tiles)})`);
    check(/^Watching /i.test(h.watch) && h.place === "" && h.money === `$${r.me.money.toLocaleString("en-US")}`, `still watching; the purse of one who is down: its money, no place (${js([h.watch, h.money])})`);
    await hudLayout(page, "the HUD at a round's end", [".mode-bar", ".radar", ".strike-purse", ".dead-view", ".killfeed"]);
    await still(page, snap, "3-won");
  },

  /** A match of two rounds: the second one's freeze, the sides swapped. */
  async swap(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page, "mode=strike&limit=2");
    const before = await roster(page);
    await playUntil(page, `${ST}.round === 2 && ${ST}.phase === "freeze"`, 160);
    await hold(page, 2);
    const [m, r, h] = [await match(page), await roster(page), await hud(page)];
    console.log(`[strike] swap: ${js(m)}; ${js(h)}; ${js(r)}`);
    check(m.half === 2 && r.names.join() === [...before.names].reverse().join(), `the half: the two teams have exchanged what they are (${js(before.names)} → ${js(r.names)})`);
    check(h.caption.toLowerCase().includes("round 2 · sides swapped · buy"), `the caption says so (${h.caption})`);
    check(h.notes[0]!.startsWith("Defend") && h.notes[1]!.startsWith("Attack") && r.alive.join() === "5,5", `the tiles: the player's team defends now, everyone alive again (${js(h.notes)})`);
    check(r.me.alive && r.me.money === 800 && h.money === "$800", `money starts again: $800 (${h.money})`);
    check(Math.hypot(r.me.x - before.me.x, r.me.y - before.me.y) > 20, `the player stands at the other side's spawns (${js([r.me.x, r.me.y])})`);
    await hudLayout(page, "the HUD in the half's first freeze", [".mode-bar", ".radar", ".strike-purse", ".hud-vitals", ".hud-arms", ".killfeed"]);
    // The list on the new side's gear, the helmet in focus: kevlar within $800, the helmet past it, the defenders' kit not to be had yet.
    await run(page, `__scrim.ext.strike.menu(true, 5, 1)`);
    await hold(page, 0.1);
    const rows = await get<string[]>(page, `[...document.querySelectorAll(".buymenu-list .k-entry")].map((b) => b.textContent.trim() + (b.classList.contains("is-off") ? " (off)" : "") + (b.classList.contains("is-dear") ? " (dear)" : ""))`);
    const note = await get<string>(page, `document.querySelector(".buymenu-note").textContent`);
    console.log(`[strike] the defenders' gear: ${js(rows)}; "${note}"`);
    check(rows.length === 3 && rows[0] === "1Kevlar$650" && rows[1] === "2Kevlar + helmet$1,000 (off) (dear)" && rows[2] === "3Defuse kit— (off)" && note === "Not enough money", "the defenders' gear: kevlar to be had, the helmet past the money, the kit listed and not sold yet");
    await run(page, "__scrim.game.render()");
    await settle(page);
    await buyLayout(page);
    await still(page, snap, "4-swap");
    await run(page, `__scrim.ext.strike.menu(false)`);
  },

  /** That match's end. */
  async end(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page, "mode=strike&limit=2");
    await playUntil(page, `${ST}.phase === "end"`, 330);
    await hold(page, 0.5);
    const [m, r, h] = [await match(page), await roster(page), await hud(page)];
    console.log(`[strike] end: ${js(m)}; ${js(h)}; ${js(r.scores)}`);
    const title = m.champion < 0 ? "Draw" : `${r.names[m.champion] === "raiders" ? "Raiders" : "Task Force"} win`;
    check(h.banner.toLowerCase() === title.toLowerCase(), `the banner: ${title} (${h.banner})`);
    check(h.detail.includes(r.scores.join(" – ")), `under it the rounds and how it ended (${h.detail})`);
    const at = await get<number[][]>(page, "__scrim.game.sim.state.soldiers.map((s) => [Math.round(s.x * 1000), Math.round(s.y * 1000)])");
    await hold(page, 1);
    check(js(at) === js(await get<number[][]>(page, "__scrim.game.sim.state.soldiers.map((s) => [Math.round(s.x * 1000), Math.round(s.y * 1000)])")), "play is held: nobody moves");
    await still(page, snap, "5-end");
  },
} as const;

export const STRIKE_SCENARIOS: Scenarios = {
  async strike(page, snap) {
    const wanted = process.env.STRIKE_SHOTS?.split(",").map((n) => n.trim());
    for (const [name, shoot] of Object.entries(SHOTS)) if (!wanted || wanted.includes(name)) await shoot(page, snap);
  },
};
