/**
 * Beacon (sim/beacon/, client/renderers/beacon.ts, client/systems/beacon/): stills of a match on Dust Yard at the
 * mode's own dusk, each with the checks a still cannot make by eye (what the HUD says against the sim, the light that
 * is there, nothing drawn round the light).
 *
 *   lit:        the beacon lit at dusk, the player holding it in its pool, a foe at the dark edge
 *   contested:  a foe in the ring with the player: the light near white, the HUD says so
 *   next:       the next spot announced: its lantern's dim glow and the faint pool at its feet, the HUD's countdown
 *   arrow:      the player far from the light: the edge arrow to it and the next spot's marker
 *   moves:      the light going out, the banner "The beacon moves"
 *   menu:       the menu's setup of Beacon (in its own scenario: `beacon-menu`)
 *
 * BEACON_SHOTS=lit,next: only those. Every check logs `[beacon] ok: …` and fails the run otherwise.
 */
import type { Page } from "playwright-core";
import { BASE_VIEW_HEIGHT, CAMERA_HEIGHT } from "../../src/client/camera";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, js, stepUntil } from "./effects-kit";
import { stage } from "./signature-kit";
import { settle } from "./ui-kit";

function check(ok: boolean, label: string): void {
  console.log(`[beacon] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

/** The page's helpers: the match, the lanterns, the spots, the local soldier, the server's sim (where a scene is set). */
const PRELUDE = `
  const g = __scrim.game; const sim = g.sim; const auth = g.authority ?? sim; const st = () => sim.state.mode.state;
  const lanterns = () => sim.state.entities.filter((e) => e.kind === "beacon");
  const lantern = (spot) => lanterns().find((e) => e.spot === spot);
  const me = () => sim.soldier(g.localId);
  const foes = () => auth.state.soldiers.filter((s) => s.team !== me().team);
  const mates = () => auth.state.soldiers.filter((s) => s.team === me().team && s.id !== g.localId);
`;
const page$ = (page: Page, body: string): Promise<unknown> => run(page, `(() => { ${PRELUDE} ${body} })()`);

interface View {
  caption: string;
  clock: string;
  tiles: string[];
  ring: string;
  move: string;
  lit: boolean;
  bars: number[];
  banner: string;
  marks: { kind: string; label: string }[];
}
const view = (page: Page) =>
  get<View>(
    page,
    `(() => { const q = (s) => document.querySelector(s); const t = (s) => (q(s)?.textContent ?? "").trim(); const up = (s) => { const n = q(s); return !!n && !n.hidden; };
      return { caption: t(".mode-caption"), clock: t(".mode-clock"), tiles: [...document.querySelectorAll(".mode-scores .mode-tile")].map((n) => n.textContent.trim()),
        ring: up('[data-ui="beacon-ring"]') ? t('[data-ui="beacon-ring"]') : "", move: up('[data-ui="beacon-move"]') ? t('[data-ui="beacon-move"]') : "", lit: up('[data-ui="beacon-lit"]'),
        bars: [...document.querySelectorAll('[data-ui="beacon-bar"]')].map((n) => Number(n.dataset.fill)),
        banner: up('[data-ui="beacon-banner"]') ? t('[data-ui="beacon-banner-title"]') : "",
        marks: [...document.querySelectorAll(".pingmark")].map((n) => ({ kind: n.dataset.kind, label: n.querySelector(".pingmark-label")?.textContent ?? "" })) }; })()`,
  );

/** A still: the CSS settled, the world rendered, then a frame — the camera as the shot pinned it. */
async function still(page: Page, snap: (n: string) => Promise<void>, label: string): Promise<void> {
  await run(page, "__scrim.game.render()");
  await settle(page);
  await snap(label);
}

/** The camera `tiles` tall (the play camera is 15), pinned over (x, y). */
const pin = (page: Page, at: { x: number; y: number }, tiles: number): Promise<unknown> =>
  run(page, `__scrim.camera({ x: ${at.x}, y: ${at.y}, viewHeight: ${tiles}, height: ${(CAMERA_HEIGHT * tiles) / BASE_VIEW_HEIGHT} })`);

/** A match of Beacon on the yard at its own dusk, two bots kept (a mate, a foe), standing; up to the first light. */
async function open(page: Page): Promise<void> {
  await reopen(page, "mode=beacon&map=dust-yard");
  const hour = process.env.BEACON_HOUR ? Number(process.env.BEACON_HOUR) : await get<number>(page, `__scrim.game.sim.state.env?.hour ?? 0`);
  await stage(page, { time: hour, ai: false, keepBots: 2, fog: true, god: true });
  await stepUntil(page, `__scrim.game.sim.state.mode.state.spot >= 0`, 8);
  const m = await get<{ spot: number; ring: string; hour: number }>(page, `(() => { ${PRELUDE} return { spot: st().spot, ring: st().ring, hour: sim.state.env.hour }; })()`);
  check(m.spot >= 0 && m.hour > 19 && m.hour < 20.5, `a match of Beacon at dusk, the first light lit (${js(m)})`);
}

/** The lit spot's place. */
const litAt = (page: Page) => get<{ x: number; y: number }>(page, `(() => { ${PRELUDE} const e = lantern(st().spot); return { x: e.x, y: e.y }; })()`);

/** Put the local soldier at (x, y), aiming at `toward`. */
const place = (page: Page, at: { x: number; y: number }, toward: { x: number; y: number }): Promise<unknown> => run(page, `(() => { __scrim.teleport(${at.x}, ${at.y}); __scrim.setAim(${toward.x}, ${toward.y}); })()`);

/** Put soldier `which` (a foe or a mate, by roster order) at (x, y) facing (fx, fy). */
const putOther = (page: Page, which: "foe" | "mate", at: { x: number; y: number }, face: { x: number; y: number }): Promise<unknown> =>
  page$(page, `const s = (${which === "foe" ? "foes" : "mates"}())[0]; if (s) { s.aim = Math.atan2(${face.y} - ${at.y}, ${face.x} - ${at.x}); __scrim.teleport(${at.x}, ${at.y}, s.id); }`);

/** What the light's state says now. */
interface Light {
  spot: number;
  next: number;
  ring: string;
  holder: number;
  team: number;
  movesAt: number;
  time: number;
}
const light = (page: Page) => get<Light>(page, `(() => { ${PRELUDE} const s = st(); return { spot: s.spot, next: s.next, ring: s.ring, holder: s.holder, team: me().team, movesAt: s.movesAt, time: sim.state.time }; })()`);

/** The marks the pings system shows: the light's and the next spot's, with whether each is held at the screen's edge. */
const marks = (page: Page) =>
  get<{ kind: string; label: string; off: boolean }[]>(
    page,
    `[...document.querySelectorAll('.pingmark[data-kind^="beacon"]')].filter((n) => n.offsetParent !== null || getComputedStyle(n).display !== "none").map((n) => ({ kind: n.dataset.kind, label: n.querySelector(".pingmark-label")?.textContent ?? "", off: n.classList.contains("is-off") }))`,
  );

/** Nothing is drawn round the light: its markers have no ground ring. */
const ringless = (page: Page): Promise<boolean> =>
  get<boolean>(page, `[...document.querySelectorAll('.pingmark[data-kind^="beacon"] .pingmark-ground')].every((n) => getComputedStyle(n).display === "none")`);

const SHOTS = {
  /** The lantern close up (its model), by day and lit at dusk: not one of the six stills, for the look's work. */
  async close(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    const at = await litAt(page);
    await place(page, { x: at.x + 2.5, y: at.y + 1.5 }, { x: at.x + 8, y: at.y + 3 });
    await hold(page, 1);
    await pin(page, at, 5);
    await still(page, snap, "0-close-dusk");
  },

  /** The beacon lit at dusk, the player in its pool, a foe at its dark edge. */
  async lit(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    const at = await litAt(page);
    await place(page, { x: at.x + 1.2, y: at.y + 0.6 }, { x: at.x + 8, y: at.y + 3 });
    await putOther(page, "mate", { x: at.x - 6, y: at.y - 2 }, at);
    await putOther(page, "foe", { x: at.x + 9, y: at.y - 4 }, at);
    await hold(page, 1.5);
    const m = await light(page);
    check(m.ring === "held" && m.holder === m.team, `the player holds the ring (${js(m)})`);
    const v = await view(page);
    console.log(`[beacon] lit: ${js(v)}`);
    check(/yours/i.test(v.ring) && v.lit, `the chip says the light is the player's side's, and that it stands in it (${js(v.ring)}, ${v.lit})`);
    check(v.bars.length === 2 && v.bars[m.team]! > 0, `two bars, the player's side's filling (${js(v.bars)})`);
    check(/moves in/i.test(v.move), `the move line says when it moves (${js(v.move)})`);
    check(await ringless(page), "nothing is drawn round the light");
    await pin(page, at, 15);
    await still(page, snap, "1-lit");
  },

  /** A foe in the ring with the player: contested — the light near white, the chip and the callout say so. */
  async contested(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    const at = await litAt(page);
    await place(page, { x: at.x - 1.4, y: at.y + 0.8 }, { x: at.x + 2, y: at.y - 1 });
    await hold(page, 0.6);
    await putOther(page, "foe", { x: at.x + 1.6, y: at.y - 1 }, { x: at.x - 1.4, y: at.y + 0.8 });
    await hold(page, 0.8);
    const m = await light(page);
    check(m.ring === "contested", `the ring is contested (${js(m)})`);
    const v = await view(page);
    console.log(`[beacon] contested: ${js(v)}`);
    check(/contested/i.test(v.ring) && /contested/i.test(v.banner), `the chip and the callout say so (${js(v.ring)}, ${js(v.banner)})`);
    await pin(page, at, 15);
    await still(page, snap, "2-contested");
  },

  /** The next spot announced: its lantern's dim glow and the faint pool at its feet; the HUD's line names it. */
  async next(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    await stepUntil(page, `__scrim.game.sim.state.mode.state.next >= 0`, 70);
    await hold(page, 4);
    const m = await light(page);
    check(m.next >= 0 && m.spot >= 0, `the next spot is told while the light still burns (${js(m)})`);
    const at = await get<{ x: number; y: number }>(page, `(() => { ${PRELUDE} const e = lantern(st().next); return { x: e.x, y: e.y }; })()`);
    const state = await get<string>(page, `(() => { ${PRELUDE} return lantern(st().next).state; })()`);
    check(state === "next", `its lantern is warming (${state})`);
    await place(page, { x: at.x - 5, y: at.y + 3 }, at);
    await hold(page, 0.3);
    const v = await view(page);
    console.log(`[beacon] next: ${js(v)}`);
    check(/^to /i.test(v.move), `the move line names where it goes (${js(v.move)})`);
    check((await marks(page)).some((k) => k.kind === "beacon-next"), "the next spot has its marker");
    await pin(page, at, 15);
    await still(page, snap, "3-next");
  },

  /** The player far from the light, the camera on the player: the edge arrow to the light, the next spot's marker. */
  async arrow(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    await stepUntil(page, `__scrim.game.sim.state.mode.state.next >= 0`, 70);
    const at = await litAt(page);
    // Off in the yard's far corner from the light, looking toward it.
    const far = await get<{ x: number; y: number }>(page, `(() => { const p = ${js(at)}; const m = __scrim.game.sim.map; const c = [[8, 6], [56, 6], [8, 40], [56, 42]].map(([x, y]) => ({ x: x + 0.5, y: y + 0.5 })).filter((q) => m.isWalkable(Math.floor(q.x), Math.floor(q.y)));
      c.sort((a, b) => Math.hypot(b.x - p.x, b.y - p.y) - Math.hypot(a.x - p.x, a.y - p.y)); return c[0]; })()`);
    await place(page, far, at);
    await hold(page, 0.6);
    await run(page, `__scrim.camera(null)`);
    await hold(page, 0.3);
    const k = await marks(page);
    console.log(`[beacon] arrow: ${js(k)}`);
    check(k.some((x) => x.kind === "beacon" && x.off), `the light's marker is held at the screen's edge toward it (${js(k)})`);
    await still(page, snap, "4-arrow");
  },

  /** The light about to move: the callout "The beacon moves", the warning's line, the next lantern warming. */
  async moves(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    const at = await litAt(page);
    await place(page, { x: at.x + 1.5, y: at.y + 1 }, { x: at.x + 6, y: at.y + 2 });
    await stepUntil(page, `__scrim.game.sim.state.mode.state.next >= 0`, 70);
    await hold(page, 0.5);
    const v = await view(page);
    console.log(`[beacon] moves: ${js(v)}`);
    check(/the beacon moves/i.test(v.banner), `the callout says the light moves (${js(v.banner)})`);
    await run(page, `__scrim.camera(null)`);
    await still(page, snap, "5-moves");
  },
};

export const BEACON_SCENARIOS: Scenarios = {
  async beacon(page, snap) {
    const wanted = process.env.BEACON_SHOTS?.split(",").map((n) => n.trim()) ?? ["lit", "contested", "next", "arrow", "moves"];
    for (const [name, shot] of Object.entries(SHOTS)) if (wanted.includes(name)) await shot(page, snap);
    await run(page, `__scrim.camera(null)`);
  },

  /** The menu: Play → Beacon → its setup (its forms, its hour). */
  async "beacon-menu"(page, snap) {
    await reopen(page, "menu=1");
    await run(page, "document.fonts.ready.then(() => true)");
    await run(page, "__scrim.debugStep(2)");
    await page.keyboard.press("Enter");
    const games = await get<string[]>(page, `[...document.querySelectorAll('.shell-list--games .k-entry-label')].map((n) => n.textContent)`);
    const at = games.indexOf("Beacon");
    check(at >= 0, `Beacon is among the games (${js(games)})`);
    for (let i = 0; i < at; i++) await page.keyboard.press("ArrowDown");
    await run(page, "__scrim.debugStep(1.2)");
    await page.keyboard.press("Enter");
    await run(page, "__scrim.debugStep(1.5)");
    const s = await get<{ level: string; setup: { mode: string; hour: number } | null }>(page, "__scrim.ext.shell.state()");
    const url = (await run(page, "__scrim.ext.shell.startUrl()")) as string;
    check(s.level === "setup" && s.setup?.mode === "beacon" && Math.abs((s.setup?.hour ?? 0) - 20) < 0.01, `Beacon's setup, at its own dusk (${js(s)})`);
    check(url.includes("mode=beacon"), `Start opens a match of Beacon (${url})`);
    const rows = await get<string[]>(page, `[...document.querySelectorAll('.shell-setup .k-option, .shell-row, [data-field]')].map((n) => n.textContent.trim()).filter(Boolean)`);
    console.log(`[beacon] setup rows: ${js(rows)}`);
    await settle(page);
    await snap("6-menu");
  },
};
