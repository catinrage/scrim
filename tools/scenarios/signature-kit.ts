/**
 * Helpers for the signature-moment scenarios (tools/scenarios/signature.ts,
 * PLAN §8): staging a moment, and **playing it in real time** so the harness
 * records a clip (SHOT_VIDEO=1 writes <outDir>/<scenario>.webm).
 *
 * Stills are stepped tick by tick (deterministic, effects-kit.ts); clips run
 * the page's own requestAnimationFrame loop: each frame advances the game by
 * the real time since the last one (slow motion applies), exactly as the live
 * loop does, with a small per-frame script that changes the commands and the
 * aim as the clip goes on. With SHOT_LIVE=1 the game's live loop is already
 * running, so `play` only runs the script and waits.
 */
import type { Page } from "playwright-core";
import { fail, run } from "./common";
import { js } from "./effects-kit";

export { js };

/** Below this frame rate a clip is not worth watching (the harness shares the machine; recording costs frames). */
const MIN_CLIP_FPS = 8;

/** How a clip went: frames drawn, seconds played, the worst frame (ms). */
export interface Clip {
  frames: number;
  seconds: number;
  worstMs: number;
}

/**
 * Play `seconds` of real time. `script` is page JS run before every frame
 * with `g` (the game), `t` (seconds played so far) and `me` (the local
 * soldier); it may set `g.forced`, `g.aimOverride`, camera overrides or the
 * state. The command forced by the script is cleared at the end.
 */
export async function play(page: Page, seconds: number, script = ""): Promise<Clip> {
  const clip = (await page.evaluate(
    `new Promise((resolve, reject) => {
      const g = __echo.game;
      const manual = new URLSearchParams(location.search).has("manual");
      let t = 0, frames = 0, worst = 0, last = performance.now();
      const frame = (now) => {
        try {
          const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
          last = now;
          t += dt;
          frames++;
          worst = Math.max(worst, dt);
          const me = g.sim.soldier(g.localId);
          ${script}
          if (manual) g.advance(dt);
          if (t < ${seconds}) requestAnimationFrame(frame);
          else { g.forced = null; resolve({ frames, seconds: t, worstMs: Math.round(worst * 1000) }); }
        } catch (e) { g.forced = null; reject(e); }
      };
      requestAnimationFrame(frame);
    })`,
  )) as Clip;
  console.log(`[sig] clip: ${clip.frames} frames in ${clip.seconds.toFixed(1)} s, worst ${clip.worstMs} ms`);
  if (clip.frames < seconds * MIN_CLIP_FPS) fail(`the clip drew only ${clip.frames} frames in ${seconds} s`);
  return clip;
}

/**
 * The moment's stage: the hour, the bots' AI and fire, fog of war, god mode
 * off, normal speed, and every bot but those listed (by roster index) taken
 * off the map, so the stills show only the moment.
 */
export async function stage(page: Page, o: { time: string | number; ai?: boolean; keepBots?: number; fog?: boolean; god?: boolean }): Promise<number[]> {
  await run(
    page,
    `(() => { const g = __echo.game;
      const bots = g.sim.state.soldiers.filter((s) => s.isBot);
      for (const b of bots.slice(${o.keepBots ?? 0})) g.sim.removeSoldier(b.id);
      Object.assign(g.settings, { botsAi: ${o.ai ?? true}, botsFire: true, fogOfWar: ${o.fog ?? true}, godMode: ${o.god ?? false}, slowMotion: 1 });
      g.applySettings(); __echo.timeOfDay(${js(o.time)}); __echo.camera(null); __echo.setAim(null); })()`,
  );
  return (await run(page, `__echo.game.sim.state.soldiers.map((s) => s.id)`)) as number[];
}

/** Put soldier `id` at (x, y) aiming at `aim` (radians) with `weapon` drawn and loaded, standing still. */
export async function put(page: Page, id: number, x: number, y: number, aim: number, weapon = "carbine"): Promise<void> {
  await run(
    page,
    `(() => { const s = __echo.game.sim.soldier(${id}); const w = ${js(weapon)};
      const slot = w === "sidearm" ? 1 : 0;
      s.slots[slot] = { id: w, mag: w === "carbine" ? 30 : w === "scattergun" ? 7 : w === "sidearm" ? 12 : 5, reserve: 90 };
      s.activeSlot = slot; s.drawTimer = 0; s.reloadStage = "idle"; s.reloadTimer = 0; s.fireCooldown = 0; s.aim = ${aim}; s.hp = 100;
      __echo.teleport(${x}, ${y}, ${id}); })()`,
  );
}

/** Add a bot (team 0 or 1) with a primary weapon; returns its id. */
export async function recruit(page: Page, team: 0 | 1, name: string, primary = "carbine"): Promise<number> {
  return (await run(page, `__echo.game.sim.addSoldier({ name: ${js(name)}, team: ${team}, isBot: true, primary: ${js(primary)} }).id`)) as number;
}

/** A still of what the camera sees now, with the camera pinned (x, y, view height) or following (null). */
export async function frameAt(page: Page, snap: (n: string) => Promise<void>, label: string, at: [number, number, number] | null): Promise<void> {
  await run(page, at ? `__echo.camera(${js({ x: at[0], y: at[1], viewHeight: at[2] })})` : "__echo.camera(null)");
  await run(page, "__echo.game.render()");
  await snap(label);
}

/** Mean luminance (0..255) of the canvas right now, over a rectangle in normalised screen coordinates (y down). */
export async function brightness(page: Page, rect: [number, number, number, number] = [0, 0, 1, 1]): Promise<number> {
  return (await run(
    page,
    `(() => { const g = __echo.game; g.render(); const c = document.getElementById("view"); const w = 128, h = 72;
      const k = document.createElement("canvas"); k.width = w; k.height = h; const x = k.getContext("2d");
      x.drawImage(c, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data; const [x0, y0, x1, y1] = ${js(rect)};
      let s = 0, n = 0;
      for (let j = Math.floor(y0 * h); j < Math.ceil(y1 * h); j++) for (let i = Math.floor(x0 * w); i < Math.ceil(x1 * w); i++) {
        const o = (j * w + i) * 4; s += 0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2]; n++; }
      return s / Math.max(1, n); })()`,
  )) as number;
}

/** Count the sim events of `type` from now on (window.__sig[type]). */
export async function countEvents(page: Page, types: readonly string[]): Promise<void> {
  await run(
    page,
    `(() => { window.__sig = window.__sig || {}; window.__sigOff = window.__sigOff || [];
      for (const off of window.__sigOff) off(); window.__sigOff = [];
      for (const t of ${js(types)}) { window.__sig[t] = 0; window.__sigOff.push(__echo.game.sim.events.on(t, () => window.__sig[t]++)); } })()`,
  );
}

/** The counts since countEvents(). */
export const counted = async (page: Page): Promise<Record<string, number>> => JSON.parse((await run(page, "JSON.stringify(window.__sig || {})")) as string) as Record<string, number>;

/** Fail unless each event happened at least `n` times since countEvents(). */
export async function expectCounts(page: Page, what: Record<string, number>, label: string): Promise<void> {
  const c = await counted(page);
  console.log(`[sig] ${label}: ${js(c)}`);
  for (const [k, n] of Object.entries(what)) if ((c[k] ?? 0) < n) fail(`${label}: expected ${n}+ ${k}, saw ${c[k] ?? 0}`);
}
