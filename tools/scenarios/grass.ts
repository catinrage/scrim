/**
 * Grass that grows (client/systems/grass.ts, render/grass.ts), on Dust Yard with its courtyard laid with grass for
 * the run (the stepped sim's tiles, as a building's change would lay them):
 *
 * - `grass-look`: the lawn at play zoom at noon and at golden hour, and close up: blades standing out of the turf,
 *   lit as the ground is, in the shadows of the palms and the walls; close, up the player's shins.
 * - `grass-walk`: the player runs across it: the blades part round the body and lie down behind it, then stand again.
 * - `grass-drive`: a pickup drives over it: flattened under the hull, pressed lanes under the wheels.
 * - `grass-blast`: an HE on the lawn: the ring throws the blades outward as it passes; flattened and burnt after.
 * - `grass-crowd`: 8 v 8 bots fighting over the lawn; the field's cells still settling and the blades drawn, logged.
 *
 * Every step is the page's own clock stepped by hand, so the frames are the same every run.
 */
import type { Page } from "playwright-core";
import { BUTTON } from "../../src/sim/command";
import { fail, run, type Scenarios } from "./common";
import { hold, js, stepUntil, warmUp } from "./effects-kit";
import { onDustYard } from "./soldier-kit";

/** The courtyard laid with grass: its open tiles from (x0, y0) to (x1, y1). */
const LAWN = { x0: 12, y0: 12, x1: 47, y1: 24 } as const;

const USE = BUTTON.Use;
const FIRE = BUTTON.Fire;

/** Dust Yard, nobody but the player (unhurt), no fog, the hour; its courtyard laid with grass. */
async function lawn(page: Page, time: string): Promise<void> {
  await onDustYard(page);
  await run(
    page,
    `(() => { const g = __scrim.game; g.restart(); for (const s of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(s.id);
      Object.assign(g.settings, { botsAi: false, godMode: true, fogOfWar: false }); g.applySettings(); __scrim.timeOfDay(${js(time)});
      const s = g.sim; const m = s.map; const L = ${js(LAWN)}; const out = [];
      for (let y = L.y0; y <= L.y1; y++) for (let x = L.x0; x <= L.x1; x++) if (m.heightAt(x, y) === 0) out.push({ i: y * m.w + x, hp: 0, solid: 0, height: 0, wall: 0, flags: m.flagsAt(x, y), floor: 8 });
      s.state.tiles = [...s.state.tiles, ...out].sort((a, b) => a.i - b.i); s.map.applyTiles(s.state.tiles); })()`,
  );
  // The client's copy takes the tiles with the next step; then the level's textures are packed again from it.
  await hold(page, 0.1);
  await run(page, `__scrim.game.textures.markDirty()`);
  await hold(page, 0.05);
  await warmUp(page);
}

/** The grass's own figures (client/systems/grass.ts) and the blades drawn a tile. */
async function report(page: Page, label: string): Promise<{ tiles: number; active: number; blades: number }> {
  const r = JSON.parse((await run(page, `JSON.stringify({ ...__scrim.ext.grass.stats(), blades: __scrim.game.renderer.grass.blades })`)) as string) as { tiles: number; active: number; blades: number };
  console.log(`[grass] ${label}: ${r.tiles} tiles, ${r.blades} blades a tile (${r.tiles * r.blades} blades), ${r.active} cells settling`);
  return r;
}

async function look(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await lawn(page, "noon");
  await run(page, `__scrim.teleport(30, 16.5)`);
  await hold(page, 0.5);
  await snap("look-noon");
  const r = await report(page, "look");
  if (r.tiles < 100 || r.blades < 1) fail("no grass drawn on the lawn");
  // Close, the player off the middle: the blades up its shins, seen from the side as the camera's slant shows them.
  await run(page, `__scrim.teleport(26, 19)`);
  await run(page, `__scrim.camera(${js({ x: 24.6, y: 18.2, viewHeight: 5 })})`);
  await hold(page, 0.3);
  await snap("look-close");
  await run(page, `__scrim.camera(null)`);
  await run(page, `__scrim.timeOfDay("golden")`);
  await hold(page, 0.3);
  await snap("look-golden");
}

async function walk(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await lawn(page, "noon");
  await run(page, `__scrim.teleport(17, 19.5)`);
  await hold(page, 0.3);
  await hold(page, 2.2, { moveX: 1, moveY: 0.25 });
  await run(page, `__scrim.camera(${js({ x: 22, y: 20.5, viewHeight: 7 })})`);
  await hold(page, 0.05);
  await snap("walk-trail");
  console.log(`[grass] soldier ${js(await run(page, "__scrim.soldier()"))}; along the path ${js(await run(page, "[18, 20, 22, 24].map((x) => __scrim.ext.grass.at(x, 19.5 + (x - 17) * 0.25))"))}`);
  const r = await report(page, "walk");
  if (r.active < 20) fail("walking through the grass pressed none of it");
  await hold(page, 3);
  await snap("walk-standing-again");
}

async function drive(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await lawn(page, "noon");
  await run(page, `__scrim.game.sim.spawnVehicle("pickup", 16, 21, 0)`);
  await run(page, `__scrim.teleport(16, 19.4)`);
  await hold(page, 0.2);
  await hold(page, 1 / 64, { buttons: USE });
  await hold(page, 1 / 64, { buttons: 0 });
  const seat = await run(page, `__scrim.game.sim.soldier(__scrim.game.localId).seat`);
  if (typeof seat !== "number" || seat < 0) fail("E did not put the player at the pickup's wheel");
  await hold(page, 1.8, { moveX: 0, moveY: -1, buttons: 0 });
  await hold(page, 0.4, { moveX: 0, moveY: 0, buttons: 0 });
  await run(page, `__scrim.camera(${js({ x: 23, y: 21, viewHeight: 9 })})`);
  await hold(page, 0.05);
  await snap("drive-lanes");
  await report(page, "drive");
  await hold(page, 2.5);
  await snap("drive-lanes-settled");
}

async function blast(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await lawn(page, "noon");
  await run(page, `__scrim.teleport(24, 18.5)`);
  await run(page, `__scrim.arm("he")`);
  await run(page, `__scrim.setAim(31, 18.5)`);
  await run(page, `(() => { window.__boom = 0; __scrim.game.sim.events.on("explode", () => window.__boom++); })()`);
  await hold(page, 0.3, { buttons: FIRE });
  await stepUntil(page, "window.__boom > 0", 4);
  await run(page, `__scrim.camera(${js({ x: 30, y: 18.5, viewHeight: 9 })})`);
  await hold(page, 0.12);
  await snap("blast-ring");
  await hold(page, 1.5);
  await snap("blast-after");
  await report(page, "blast");
}

async function crowd(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await lawn(page, "noon");
  await run(
    page,
    `(() => { const g = __scrim.game; for (let i = 0; i < 16; i++) { const s = g.sim.addSoldier({ name: "G" + i, team: i % 2, isBot: true }); }
      Object.assign(g.settings, { botsAi: true, godMode: true }); g.applySettings(); })()`,
  );
  await run(page, `__scrim.teleport(30, 18.5)`);
  await run(page, `__scrim.camera(${js({ x: 30, y: 18.5, viewHeight: 22 })})`);
  await hold(page, 6);
  await snap("crowd");
  await report(page, "crowd");
}

export const GRASS_SCENARIOS: Scenarios = {
  "grass-look": look,
  "grass-walk": walk,
  "grass-drive": drive,
  "grass-blast": blast,
  "grass-crowd": crowd,
};
