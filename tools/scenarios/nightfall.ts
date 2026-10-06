/**
 * Nightfall (sim/nightfall/; its looks: client/looks/nightfall/, ui/nightfall-hud.ts, client/systems/nightfall/), six
 * stills of one night on the Depot — seven survivor bots and the player among them, the bots thinking, the fog of war
 * on — and with each what the sim says it shows (`[nightfall] ok: …`; a check that fails fails the run):
 *
 *   dusk:     the night's first seconds: the player among the survivors, the sky strip at half past seven, the goal
 *   turning:  the Hollow wake: one of the survivors turned where it stood, staggering up in its dust, the call
 *   midnight: the hour pushed on to midnight: the yard dark, the survivors' beams, the Hollow out in it
 *   hollow:   one of the Hollow close up in the player's beam: pale and gaunt, stooped, clawed — lit by the beam, giving
 *             off no light of its own (the frame's brightness round it is logged, in the beam and out of it)
 *   fallen:   the player down by a Hollow's claws: the HUD — the counts, the clock, the sky, "You rise Hollow in …"
 *   dawn:     the night pushed on to its last seconds and played out: first light, the banner
 *
 * The hour is pushed on by moving the night's start back (its state's `startedAt`, on the server's sim): the night
 * itself does the rest. NIGHTFALL_SHOTS=dusk,dawn: only those stills (the run is the same).
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, stepUntil } from "./effects-kit";
import { brightness, frameAt, js } from "./signature-kit";
import { settle } from "./ui-kit";

type Snap = (n: string) => Promise<void>;

function check(ok: boolean, label: string): void {
  console.log(`[nightfall] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

const ST = "__scrim.game.sim.state.mode.state";
const ME = "__scrim.game.sim.soldier(__scrim.game.localId)";

interface Night {
  phase: string;
  result: string;
  survivors: number;
  hollow: number;
  turns: { id: number; how: string; by: number }[];
  hour: number;
  me: { id: number; team: number; actor: string; alive: boolean; x: number; y: number; flashlight: boolean };
  beams: number;
}
const night = (page: Page) =>
  get<Night>(
    page,
    `(() => { const g = __scrim.game; const st = g.sim.state; const n = st.mode.state; const me = g.sim.soldier(g.localId);
      return { phase: n.phase, result: n.result, survivors: n.survivors, hollow: n.hollow, turns: n.turns, hour: Math.round(st.env.hour * 100) / 100,
        me: { id: me.id, team: me.team, actor: me.actor, alive: me.alive, x: me.x, y: me.y, flashlight: me.flashlight },
        beams: st.soldiers.filter((s) => s.alive && s.team === 0 && s.flashlight).length }; })()`,
  );

/** What the HUD prints: the bar's tiles, the clock, the sky's hour, the call, the rise, the banner. */
interface Hud {
  tiles: string[];
  clock: string;
  goal: string;
  hour: string;
  call: string;
  rise: string;
  banner: string;
  detail: string;
}
const hudOf = (page: Page) =>
  get<Hud>(
    page,
    `(() => { const q = (s) => document.querySelector(s); const t = (s) => (q(s)?.textContent ?? "").trim(); const up = (s) => { const n = q(s); return !!n && !n.hidden; };
      return { tiles: [...document.querySelectorAll(".mode-scores .mode-tile")].map((n) => n.textContent.trim()), clock: t(".mode-clock"), goal: t(".mode-goal"),
        hour: up('[data-ui="nf-sky"]') ? t(".nf-sky-hour") : "", call: up('[data-ui="nf-call"]') ? t(".nf-call-title") : "", rise: up('[data-ui="nf-rise"]') ? t('[data-ui="nf-rise"]') : "",
        banner: up('[data-ui="mode-banner"]') ? t(".mode-title") : "", detail: t(".mode-detail") }; })()`,
  );

/** The night's call held where it reads whole — its entrance done, its fade not begun —: a still is not real time. */
const holdCall = (page: Page): Promise<unknown> => run(page, `document.getAnimations().forEach((a) => { if (a.animationName === "nf-call") { a.pause(); a.currentTime = 1100; } })`);

/** The team pings off the map (a bot's "enemy spotted" is not what a still of a body is of). */
async function noPings(page: Page): Promise<void> {
  await run(page, `(() => { __scrim.game.sim.state.pings.length = 0; })()`);
  await hold(page, 1 / 64);
}

/** Push the night on to `share` of it (0 dusk .. 1 dawn): its start moved back on the server's sim. */
const pushTo = (page: Page, share: number): Promise<unknown> =>
  run(page, `(() => { const g = __scrim.game; const n = g.sim.state.mode.state; n.startedAt = g.sim.state.time - ${share} * n.length; })()`);

/** A still: the world rendered, the HUD's motion settled (the call held), then a frame. */
async function still(page: Page, snap: Snap, label: string, at: [number, number, number] | null): Promise<void> {
  const wanted = process.env.NIGHTFALL_SHOTS?.split(",").map((n) => n.trim());
  await run(page, "__scrim.game.render()");
  await holdCall(page);
  await settle(page, ["nf-call"]);
  await frameAt(page, wanted && !wanted.some((w) => label.endsWith(w)) ? async () => {} : snap, label, at);
}

/** The frame's brightness (0..255) over a square `half` m each way round (x, y), the camera pinned at `at`. */
async function glowAt(page: Page, x: number, y: number, at: [number, number, number], half = 0.5): Promise<number> {
  const [cx, cy, vh] = at;
  const asp = 1280 / 720;
  const u = 0.5 + (x - cx) / (vh * asp);
  const v = 0.5 + (y - cy) / vh;
  const du = half / (vh * asp);
  const dv = half / vh;
  return brightness(page, [u - du, v - dv, u + du, v + dv]);
}

/** The bots a night opens with, tried in turn until the dice leave the player a survivor at the wake (the page's dice are its own). */
const ROSTERS = [7, 6, 5, 4] as const;

export const NIGHTFALL_SCENARIOS: Scenarios = {
  async nightfall(page, snap) {
    let n: Night | null = null;
    let h: Hud | null = null;
    let duskShot = false;
    for (const bots of ROSTERS) {
      await reopen(page, `mode=nightfall&map=depot&bots=${bots}v0`);
      await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { fogOfWar: true, botsAi: true, botsFire: true }); g.applySettings(); __scrim.camera(null); __scrim.setAim(null); })()`);

      // Dusk: the night's first seconds.
      await hold(page, 4);
      n = await night(page);
      h = await hudOf(page);
      console.log(`[nightfall] dusk: ${js({ ...n, turns: n.turns.length })}; ${js(h)}`);
      check(n.phase === "evening" && n.me.team === 0 && n.me.actor === "soldier" && n.survivors === bots + 1 && n.hollow === 0, `a night on the Depot: the player one of ${bots + 1} survivors, the Hollow not awake`);
      check(h.hour.startsWith("19:") && /Survive until dawn/.test(h.goal) && h.tiles.length === 2, `the sky strip at dusk, the goal, the two counts (${js([h.hour, h.goal, h.tiles])})`);
      if (!duskShot) await still(page, snap, "1-dusk", null);
      duskShot = true;

      // The wake: whoever turned, where it stands up.
      await stepUntil(page, `${ST}.phase === "night"`, 70);
      await hold(page, 0.2);
      n = await night(page);
      if (n.me.team === 0) break;
      console.log(`[nightfall] the dice turned the player at the wake with ${bots} bots: another night`);
    }
    n = n!;
    h = await hudOf(page);
    const woke = n.turns.filter((t) => t.how === "wake");
    const turned = woke.find((t) => t.id !== n!.me.id);
    check(n.me.team === 0 && turned !== undefined, `the Hollow wake: ${woke.length} turned, the player still a survivor (${js(woke)})`);
    const body = await get<{ x: number; y: number; actor: string; status: string[]; hp: number; alive: boolean; deaths: number }>(
      page,
      `(() => { const s = __scrim.game.sim.soldier(${turned!.id}); return { x: s.x, y: s.y, actor: s.actor, status: s.status.map((i) => i.id), hp: s.hp, alive: s.alive, deaths: s.deaths }; })()`,
    );
    console.log(`[nightfall] turning: ${js(body)}; ${js(h)}`);
    check(body.actor === "hollow" && body.alive && body.status.includes("rising"), "the turned one is Hollow, staggering up");
    check(h.call === "The Hollow wake", `the call says so (${h.call})`);
    // The player a few steps off, looking at it: what the fog of war shows of it is the body, not the side's marker
    // (and a moment for a ping's ring to fade). Then back where it stood, out on the street alone.
    const home = await get<{ x: number; y: number }>(page, `(() => { const me = ${ME}; return { x: me.x, y: me.y }; })()`);
    await run(page, `(() => { __scrim.teleport(${body.x - 2.6}, ${body.y + 1}); __scrim.setAim(${body.x}, ${body.y}); })()`);
    await noPings(page);
    await hold(page, 0.4);
    // (The frame low and to the left of it: the call is at the top centre.)
    await still(page, snap, "2-turning", [body.x - 0.6, body.y - 0.4, 7]);
    await run(page, `(() => { __scrim.teleport(${home.x}, ${home.y}); __scrim.setAim(null); })()`);

    // Midnight: the player's beam on, a few seconds for the survivors to light theirs and the Hollow to come.
    await pushTo(page, 0.455);
    await run(page, `(() => { ${ME}.flashlight = true; })()`);
    await hold(page, 4);
    n = await night(page);
    h = await hudOf(page);
    console.log(`[nightfall] midnight: ${js({ ...n, turns: n.turns.length })}; ${js(h)}`);
    check(h.hour.startsWith("00:") || h.hour.startsWith("23:5"), `the sky strip at midnight (${h.hour})`);
    check(n.beams >= 2, `the survivors' beams are on in the dark (${n.beams})`);
    await still(page, snap, "3-midnight", n.me.alive ? [n.me.x, n.me.y - 2, 20] : null);

    // A Hollow close up, in the player's beam: put 3 m before the player, facing it (one felled waits a few seconds in the dark).
    await stepUntil(page, `__scrim.game.sim.state.soldiers.some((s) => s.alive && s.actor === "hollow" && s.id !== __scrim.game.localId)`, 15);
    const pair = await get<{ id: number; x: number; y: number; me: [number, number] } | null>(
      page,
      `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); if (!me.alive) return null;
        const h = g.sim.state.soldiers.filter((s) => s.alive && s.actor === "hollow" && s.id !== me.id).sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
        if (!h) return null; me.flashlight = true; const x = me.x + Math.cos(me.aim) * 3, y = me.y + Math.sin(me.aim) * 3;
        __scrim.teleport(x, y, h.id); h.aim = me.aim + Math.PI; __scrim.setAim(x, y); return { id: h.id, x, y, me: [me.x, me.y] }; })()`,
    );
    check(pair !== null, "a Hollow to show, and the player alive to light it");
    await hold(page, 0.12);
    const close = await get<{ x: number; y: number; status: string[]; lit: boolean }>(page, `(() => { const s = __scrim.game.sim.soldier(${pair!.id}); return { x: s.x, y: s.y, status: s.status.map((i) => i.id), lit: s.lit }; })()`);
    // Both in the frame, the Hollow nearer the middle (the HUD's bar is over the frame's top).
    const view: [number, number, number] = [pair!.me[0] + (close.x - pair!.me[0]) * 0.6, pair!.me[1] + (close.y - pair!.me[1]) * 0.6, 7.5];
    await noPings(page);
    await still(page, snap, "4-hollow", view);
    const inBeam = await glowAt(page, close.x, close.y, view);
    console.log(`[nightfall] the Hollow close up: ${js(close)}; the frame round it ${inBeam.toFixed(1)} of 255`);
    check(close.status.includes("glare") || close.status.includes("searing") || close.lit, `it stands in the beam: the light is on it (${js(close.status)})`);
    // Its beam off and the player turned away: what is left round it is the night's, not its own.
    await run(page, `(() => { ${ME}.flashlight = false; __scrim.setAim(${pair!.me[0]} - 5, ${pair!.me[1]}); })()`);
    await hold(page, 0.05);
    const dark = await glowAt(page, close.x, close.y, view);
    console.log(`[nightfall] the same, no beam on it: ${dark.toFixed(1)} of 255`);
    check(dark < inBeam, "out of the beam it is darker: it gives off no light of its own");

    // The player down by the Hollow's claws: it lets the Hollow come, the player not firing.
    await run(page, `(() => { ${ME}.flashlight = true; __scrim.setAim(null); })()`);
    let t = await stepUntil(page, `!${ME}.alive`, 20);
    if (await run(page, `${ME}.alive`)) {
      await run(page, `(() => { const me = ${ME}; __scrim.teleport(me.x + 0.9, me.y, ${pair!.id}); })()`);
      t += await stepUntil(page, `!${ME}.alive`, 20);
    }
    await hold(page, 1.2);
    n = await night(page);
    h = await hudOf(page);
    console.log(`[nightfall] fallen after ${t.toFixed(1)} s: ${js({ ...n, turns: n.turns.length })}; ${js(h)}`);
    check(!n.me.alive && /rise Hollow in/i.test(h.rise), `the player is down and will rise Hollow (${h.rise})`);
    check(h.tiles.length === 2 && h.clock !== "" && h.hour !== "", `the HUD: the counts, the clock, the sky (${js([h.tiles, h.clock, h.hour])})`);
    await still(page, snap, "5-fallen", null);

    // Dawn: the night's last seconds, played out.
    await pushTo(page, 0.992);
    await stepUntil(page, `${ST}.phase === "over"`, 12);
    await hold(page, 1.5);
    n = await night(page);
    h = await hudOf(page);
    console.log(`[nightfall] the end: ${js({ ...n, turns: n.turns.length })}; ${js(h)}`);
    check(n.phase === "over" && h.banner !== "" && (n.result === "dawn" ? h.banner === "Dawn" : h.banner === "No dawn"), `the night is over: the banner says how (${n.result}: ${h.banner} · ${h.detail})`);
    check(n.hour >= 5.4 && n.hour <= 5.6, `the hour is dawn's (${n.hour})`);
    await still(page, snap, "6-dawn", null);
  },
};
