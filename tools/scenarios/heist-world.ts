/**
 * Heist's world pieces on the test annex (src/maps/test-annex.ts: `map=test-annex`), three stills:
 *
 *   doors-night:    night, from the yard: the wooden door open — its leaf swung in against the jamb, the lit room
 *                   beyond it —, the steel door shut beside it, the porch's lanterns over both, their switch between
 *   doors-lamp-off: the same, the porch's lanterns switched off at that switch: the porch dark, the room's light
 *                   falling out through the open door only
 *   noise-ring:     by day, both doors shut: a noise maker thrown into the yard has just gone off — the tin lying
 *                   there, its ring on its way out to its reach; the fuse box on the annex's west wall
 *
 * HEIST_DRY=1: the run and its log, no stills (the shaders built, the systems run: any console error fails it).
 */
import type { Page } from "playwright-core";
import { run, type Scenarios } from "./common";
import { hold, stepUntil, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { countEvents, frameAt, put, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** Button bits (sim/command.ts BUTTON): Fire, Use. */
const FIRE = 1;
const USE = 8;
/** Where the stills look from: the yard south of the porch, the annex's south wall across the top. */
const VIEW: [number, number, number] = [12.5, 13.3, 9.8];
const NORTH = -Math.PI / 2;

/** The local player to (x, y), facing north, standing; then a press of E there. */
async function useAt(page: Page, me: number, x: number, y: number): Promise<void> {
  await put(page, me, x, y, NORTH, "noise-maker");
  await hold(page, 0.05, { buttons: USE });
  await hold(page, 0.05);
}

/** One tick and its frame, drawn and finished by the GPU, holding `buttons`: how long it took (ms). */
const timedFrame = (page: Page, buttons: number): Promise<number> =>
  run(
    page,
    `(() => { const g = __scrim.game; const gl = g.renderer.gl; const before = g.forced; const t = performance.now();
      g.forced = { ...before, buttons: ${buttons} };
      try { g.advance(1 / 64, false); } finally { g.forced = before; }
      g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      return Math.round((performance.now() - t) * 10) / 10; })()`,
  ) as Promise<number>;

/**
 * A door's toggle does not stall a frame: the tick that opens it and its frame (one tile texel and a patch of the
 * distance field uploaded, the light's and the eye's occlusion rows cast again) against plain frames beside it.
 */
async function toggleCost(page: Page, me: number): Promise<void> {
  await put(page, me, 10.5, 10.6, NORTH, "noise-maker");
  await hold(page, 0.3);
  const plain = [await timedFrame(page, 0), await timedFrame(page, 0), await timedFrame(page, 0)];
  const open = await timedFrame(page, USE);
  const after = [await timedFrame(page, 0), await timedFrame(page, 0)];
  await hold(page, 0.6);
  const shut = await timedFrame(page, USE);
  await hold(page, 0.6);
  console.log(`[heist-world] a door toggle's frame: open ${open} ms, shut ${shut} ms; plain frames ${plain.join(", ")} ms, then ${after.join(", ")} ms`);
}

/** What the doors, the lamps and the frame are doing (the run's log). */
async function logState(page: Page, label: string): Promise<void> {
  const s = await run(
    page,
    `(() => { const g = __scrim.game; const st = g.sim.state; g.render();
      return JSON.stringify({ doors: st.entities.filter((e) => e.kind === "door").map((d) => ({ def: d.def, open: d.open, swing: +d.swing.toFixed(2), locked: d.locked, solid: g.sim.map.isSolid(d.tx, d.ty) })),
        lamps: st.lamps, lights: g.stats.lights, drawn: __scrim.ext.entities.stats().drawn, pings: __scrim.ext.ui.stats().pings, rings: __scrim.ext.ui.stats().rings }); })()`,
  );
  console.log(`[heist-world] ${label}: ${s}`);
}

export const HEIST_WORLD_SCENARIOS: Scenarios = {
  async "heist-world"(page, shoot) {
    const snap: Snap = process.env.HEIST_DRY ? async () => {} : shoot;
    const [me] = await stage(page, { time: "night", ai: false, fog: true, god: true });
    // A dim moon: the lamps' pools are what light the yard.
    await run(page, `(() => { const g = __scrim.game; g.settings.moonlight = 0.4; g.applySettings(); })()`);
    await hud(page, false);
    await warmUp(page);
    await toggleCost(page, me!);
    // The wooden door opened from the porch; then back into the yard, looking at the wall.
    await useAt(page, me!, 10.5, 10.6);
    await hold(page, 0.6);
    await put(page, me!, 12.5, 12.4, NORTH, "noise-maker");
    await hold(page, 0.4);
    await logState(page, "doors at night");
    await frameAt(page, snap, "doors-night", VIEW);
    // The porch's lanterns off at their switch (on the wall between the doors); the room's burn on.
    await useAt(page, me!, 12.5, 10.7);
    await put(page, me!, 12.5, 12.4, NORTH, "noise-maker");
    await hold(page, 0.5);
    await logState(page, "the porch's lamps off");
    await frameAt(page, snap, "doors-lamp-off", VIEW);
    // By day: the lamps back on, the wooden door shut again; a noise maker thrown into the yard, its ring on its way out.
    await useAt(page, me!, 12.5, 10.7);
    await useAt(page, me!, 10.5, 10.6);
    await hold(page, 0.6);
    await run(page, `__scrim.timeOfDay("golden")`);
    await put(page, me!, 4.5, 15.2, 0, "noise-maker");
    await run(page, `__scrim.setAim(10.5, 14.6)`);
    await countEvents(page, ["noise", "throw"]);
    await hold(page, 0.45, { buttons: FIRE });
    await stepUntil(page, "(window.__sig.noise || 0) > 0", 5);
    await hold(page, 0.62);
    await run(page, `__scrim.setAim(null)`);
    await logState(page, "the noise maker's ring");
    // From the south-west: the annex's west wall, with the fuse box on it, is in the frame too.
    await frameAt(page, snap, "noise-ring", [6.4, 13.2, 13]);
  },
};
