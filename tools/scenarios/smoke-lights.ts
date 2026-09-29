/**
 * Smoke vs lights (docs/tracks/smoke-lights.md): what a smoke cloud does to
 * the light passing through it, at night on Dust Yard, fog of war off.
 *
 * - `smoke-lights`: the player's flashlight shines east into and through a
 *   cloud (and down a bullet's tunnel through it); the floodlight shines
 *   through a cloud across the yard; an arcade lantern stands inside one;
 *   Viper fires from a cloud's heart. Every station is drawn with no smoke,
 *   then with the cloud, and the scenario measures the floor beyond the
 *   cloud, which must fall dark (and open up again down a fresh tunnel).
 *
 * Bots are puppets or stand still, so the stills repeat run to run.
 */
import type { Page } from "playwright-core";
import { ROW_FLOATS, smokeRow, type SmokeLitLight } from "../../src/client/smoke-light";
import type { SmokeView } from "../../src/render/frame";
import { OCC_ANGLES, SMOKE_ROW_TEXELS } from "../../src/render/occlusion-layout";
import { fail, run, type Scenarios } from "./common";
import { FIRE, hold, stepUntil, warmUp } from "./effects-kit";
import { frameAt, js, put, stage } from "./signature-kit";

/** Where the player stands with the flashlight (the courtyard: y 12.5 is clear sand for 20 m east). */
const BEAM = { x: 21.5, y: 12.5 } as const;
/** The camera over the beam. */
const BEAM_VIEW: [number, number, number] = [26.5, 12.5, 12];
/** Where Viper fires from a cloud's heart. */
const CLOUD = { x: 27.5, y: 14.5 } as const;

/** A cloud (only this one) at (x, y): full, holding, no holes. */
export async function oneCloud(page: Page, x: number, y: number, radius = 3.5): Promise<void> {
  await run(
    page,
    `(() => { const st = __echo.game.sim.state; st.smokes.length = 0;
      st.smokes.push({ id: 9000, x: ${x}, y: ${y}, originX: ${x}, originY: ${y}, age: 5, duration: 600, radius: ${radius}, carves: [] }); })()`,
  );
}

export const noSmoke = (page: Page): Promise<unknown> => run(page, "__echo.game.sim.state.smokes.length = 0");

/** Mean luminance (0..255) of the floor in the world rectangle (x0, y0)–(x1, y1), seen by a camera pinned at `at`, HUD hidden. */
export async function floorLuma(page: Page, at: [number, number, number], box: [number, number, number, number]): Promise<number> {
  return (await run(
    page,
    `(() => { const g = __echo.game; __echo.camera(${js({ x: at[0], y: at[1], viewHeight: at[2] })});
      const ui = document.getElementById("ui"); const was = ui.style.visibility; ui.style.visibility = "hidden";
      g.render(); const c = document.getElementById("view"); const W = c.width, H = c.height;
      const k = document.createElement("canvas"); k.width = W; k.height = H; const x = k.getContext("2d"); x.drawImage(c, 0, 0);
      const aspect = W / H, vh = ${at[2]}, vw = vh * aspect;
      const sx = (wx) => (0.5 + (wx - ${at[0]}) / vw) * W, sy = (wy) => (0.5 + (wy - ${at[1]}) / vh) * H;
      const [x0, y0, x1, y1] = ${js(box)};
      const px = Math.max(0, Math.floor(sx(x0))), py = Math.max(0, Math.floor(sy(y0)));
      const pw = Math.max(1, Math.min(W, Math.ceil(sx(x1))) - px), ph = Math.max(1, Math.min(H, Math.ceil(sy(y1))) - py);
      const d = x.getImageData(px, py, pw, ph).data; let s = 0;
      for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      ui.style.visibility = was; return s / (d.length / 4); })()`,
  )) as number;
}

/**
 * The GPU's smoke rows (read back) against the CPU reference (client/smoke-light.ts smokeRow) for every
 * light of the last frame that crosses smoke: fails when more than 1 % of the texels differ.
 */
export async function compareSmokeRows(page: Page, label: string): Promise<number> {
  const frame = JSON.parse(
    (await run(
      page,
      `(() => { const g = __echo.game; g.render(); const b = g.builder;
        const lights = b.lightViews.map((l, i) => ({ ...l, index: i, gpu: l.smokeMask ? Array.from(g.renderer.occlusion.readSmokeRows(i)) : null }));
        return JSON.stringify({ lights, smokes: b.smokeViews }); })()`,
    )) as string,
  ) as { lights: (SmokeLitLight & { index: number; smokeMask?: number; gpu: number[] | null })[]; smokes: SmokeView[] };
  const row = new Float32Array(ROW_FLOATS);
  let lit = 0;
  console.log(`[smoke-lights] ${label}: ${frame.lights.length} lights, ${frame.lights.filter((l) => l.smokeMask).length} crossing smoke; clouds ${frame.smokes.map((c) => `(${c.x.toFixed(1)}, ${c.y.toFixed(1)}) r ${c.radius.toFixed(1)}`).join(", ")}`);
  for (const l of frame.lights) {
    if (!l.gpu || !l.smokeMask) continue;
    lit++;
    let bad = 0;
    let worst = 0;
    for (let i = 0; i < OCC_ANGLES; i++) {
      const a = ((i + 0.5) / OCC_ANGLES) * Math.PI * 2 - Math.PI;
      smokeRow(l, frame.smokes, l.smokeMask, Math.cos(a), Math.sin(a), row);
      for (let k = 0; k < ROW_FLOATS; k++) {
        const t = Math.floor(k / 4);
        const gpu = l.gpu[(t * OCC_ANGLES + i) * 4 + (k % 4)]!;
        const d = Math.abs(gpu - row[k]!);
        worst = Math.max(worst, d);
        if (d > 0.02 + Math.abs(row[k]!) * 0.01) bad++;
      }
    }
    const n = OCC_ANGLES * SMOKE_ROW_TEXELS * 4;
    const where = `(${l.x.toFixed(1)}, ${l.y.toFixed(1)}, ${l.z.toFixed(1)} m, reach ${l.radius.toFixed(1)}${l.coneOuter > -1 ? ", a cone" : ""})`;
    console.log(`[smoke-lights] ${label}: light ${l.index} ${where} smoke rows: ${bad}/${n} texels differ from the CPU (worst ${worst.toFixed(3)})`);
    if (bad > n * 0.01) fail(`${label}: light ${l.index}'s smoke rows disagree with the CPU on ${bad} of ${n} texels`);
  }
  return lit;
}

/** Frames and measures at one station: the floor in `box` with the light off, on in clear air, on with the cloud. */
interface Pools {
  off: number;
  clear: number;
  smoke: number;
}

/** How much of the light's own brightness on the floor in the box the cloud leaves (0 none .. 1 all). */
const kept = (p: Pools): number => (p.smoke - p.off) / Math.max(1, p.clear - p.off);

const log = (label: string, p: Pools): void =>
  console.log(`[smoke-lights] ${label}: luma off ${p.off.toFixed(1)}, lit ${p.clear.toFixed(1)}, lit through smoke ${p.smoke.toFixed(1)} (${Math.round(kept(p) * 100)} % of the light kept)`);

const flashlight = (page: Page, id: number, on: boolean): Promise<unknown> => run(page, `__echo.game.sim.soldier(${id}).flashlight = ${on}`);

/** A young cloud (radius 1.6 m) 3.2 m in front of the flashlight: the floor behind it must not keep a clean pool. */
const SMALL = { x: BEAM.x + 3.2, y: BEAM.y, radius: 1.6 } as const;
const BEHIND: [number, number, number, number] = [SMALL.x + SMALL.radius + 0.5, BEAM.y - 0.45, SMALL.x + SMALL.radius + 2.2, BEAM.y + 0.45];
/** The full cloud, its rim 1.2 m in front of the flashlight, and a strip down its middle along the beam. */
const FULL = { x: BEAM.x + 1.2 + 3.5, y: BEAM.y } as const;
const DOWN: [number, number, number, number] = [FULL.x - 1.8, BEAM.y - 0.2, FULL.x + 0.8, BEAM.y + 0.2];

async function flashlightStation(page: Page, snap: (n: string) => Promise<void>, me: number): Promise<void> {
  await put(page, me, BEAM.x, BEAM.y, 0);
  await run(page, `__echo.setAim(${BEAM.x + 12}, ${BEAM.y})`);
  await noSmoke(page);
  await flashlight(page, me, false);
  await hold(page, 0.2);
  const off = await floorLuma(page, BEAM_VIEW, BEHIND);
  await flashlight(page, me, true);
  await hold(page, 0.1);
  const clear = await floorLuma(page, BEAM_VIEW, BEHIND);
  await frameAt(page, snap, "a-flashlight-no-smoke", BEAM_VIEW);

  // 1. A small, young cloud in the beam: the pool behind it goes dark, the cloud glows where the beam enters it.
  await oneCloud(page, SMALL.x, SMALL.y, SMALL.radius);
  await hold(page, 0.1);
  const behind = { off, clear, smoke: await floorLuma(page, BEAM_VIEW, BEHIND) };
  log("flashlight, the floor behind a small cloud", behind);
  if (kept(behind) > 0.3) fail(`the flashlight still lights the floor behind the cloud (${Math.round(kept(behind) * 100)} % kept)`);
  await frameAt(page, snap, "a-flashlight-small-cloud", BEAM_VIEW);
  await frameAt(page, snap, "a-flashlight-small-cloud-close", [SMALL.x + 0.5, BEAM.y, 7]);
  if ((await compareSmokeRows(page, "flashlight, small cloud")) < 1) fail("the flashlight into the cloud has no smoke rows");

  // 2. Into a full cloud: the beam lights the smoke it enters; no clean pool under the rim.
  await oneCloud(page, FULL.x, FULL.y);
  await hold(page, 0.1);
  await frameAt(page, snap, "a-flashlight-into-cloud", BEAM_VIEW);
  await frameAt(page, snap, "a-flashlight-into-cloud-close", [FULL.x - 1.5, BEAM.y, 8]);
  await compareSmokeRows(page, "flashlight, full cloud");
  const shut = await floorLuma(page, BEAM_VIEW, DOWN);

  // 3. A burst down the beam: the tunnel lets the light through while it is open.
  await run(page, `(() => { const s = __echo.game.sim.soldier(${me}); s.slots[0] = { id: "carbine", mag: 30, reserve: 90 }; s.activeSlot = 0; s.fireCooldown = 0; })()`);
  const shots = (await run(page, "__echo.ext.effects.stats().events.shot || 0")) as number;
  await stepUntil(page, `(fx().events.shot || 0) >= ${shots + 3}`, 1, { buttons: FIRE });
  await hold(page, 0.05);
  const open = await floorLuma(page, BEAM_VIEW, DOWN);
  await frameAt(page, snap, "a-flashlight-tunnel", BEAM_VIEW);
  await compareSmokeRows(page, "flashlight, tunnel");
  console.log(`[smoke-lights] flashlight down the cloud's middle: luma ${shut.toFixed(1)} shut, ${open.toFixed(1)} down a fresh tunnel`);
  if (open < shut + 6) fail(`a fresh tunnel does not let the flashlight through (${open.toFixed(1)} v ${shut.toFixed(1)})`);
  await hold(page, 2);
  await frameAt(page, snap, "a-flashlight-tunnel-closed", BEAM_VIEW);
  await flashlight(page, me, false);
}

/** The floodlight (3.2 m up, aimed across the yard) through a cloud in front of it. */
async function floodlightStation(page: Page, snap: (n: string) => Promise<void>, me: number): Promise<void> {
  const flood = JSON.parse((await run(page, `JSON.stringify(__echo.game.sim.map.data.props.find((p) => p.kind === "floodlight"))`)) as string) as { x: number; y: number; rot: number };
  const dx = Math.cos(flood.rot);
  const dy = Math.sin(flood.rot);
  const at = (d: number): [number, number] => [flood.x + dx * d, flood.y + dy * d];
  const view: [number, number, number] = [...at(6), 16];
  const [bx, by] = at(7.2);
  const behind: [number, number, number, number] = [bx - 0.8, by - 0.8, bx + 0.8, by + 0.8];
  await put(page, me, 22.5, 18.5, 0);
  await noSmoke(page);
  await hold(page, 0.2);
  const clear = await floorLuma(page, view, behind);
  await frameAt(page, snap, "b-floodlight-no-smoke", view);
  const [cx, cy] = at(3.6);
  await oneCloud(page, cx, cy, 2.2);
  await hold(page, 0.2);
  const smoke = await floorLuma(page, view, behind);
  await frameAt(page, snap, "b-floodlight-small-cloud", view);
  await compareSmokeRows(page, "floodlight");
  console.log(`[smoke-lights] floodlight: the floor behind a cloud in its beam, luma ${clear.toFixed(1)} clear → ${smoke.toFixed(1)}`);
  if (smoke > clear * 0.85) fail(`the floodlight lights the floor behind the cloud (${smoke.toFixed(1)} of ${clear.toFixed(1)})`);
  const [fx, fy] = at(5);
  await oneCloud(page, fx, fy);
  await hold(page, 0.2);
  await frameAt(page, snap, "b-floodlight-full-cloud", view);
}

/** An arcade lantern inside a cloud: its glass and halo scattered, its pool gone. */
async function lanternStation(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
  const view: [number, number, number] = [30.5, 8, 12];
  await noSmoke(page);
  await hold(page, 0.1);
  await frameAt(page, snap, "c-lantern-no-smoke", view);
  await oneCloud(page, 30.5, 6.6);
  await hold(page, 0.2);
  await frameAt(page, snap, "c-lantern-smoke", view);
}

/** Viper fires south from a cloud's heart: the flash lights the smoke from inside, no clean pool on the floor round it. */
async function muzzleStation(page: Page, snap: (n: string) => Promise<void>, viper: number): Promise<void> {
  await put(page, viper, CLOUD.x, CLOUD.y, Math.PI / 2);
  await hold(page, 0.2);
  const view: [number, number, number] = [CLOUD.x, CLOUD.y + 0.5, 12];
  for (const smoke of [false, true]) {
    if (!smoke) await noSmoke(page);
    else await oneCloud(page, CLOUD.x, CLOUD.y);
    await run(page, `(() => { const s = __echo.game.sim.soldier(${viper}); s.hp = 1e5; s.aim = Math.PI / 2; s.fireCooldown = 0; })()`);
    const shots = (await run(page, "__echo.ext.effects.stats().events.shot || 0")) as number;
    await run(page, `__echo.game.puppets.set(${viper}, { moveX: 0, moveY: 0, aimAngle: Math.PI / 2, aimDist: 8, buttons: ${FIRE} })`);
    await stepUntil(page, `(fx().events.shot || 0) > ${shots}`, 1);
    await run(page, `__echo.game.puppets.set(${viper}, { moveX: 0, moveY: 0, aimAngle: Math.PI / 2, aimDist: 8 })`);
    await frameAt(page, snap, `d-muzzle-${smoke ? "smoke" : "no-smoke"}`, view);
    await hold(page, 0.4);
  }
}

export const SMOKE_LIGHT_SCENARIOS: Scenarios = {
  async "smoke-lights"(page, snap) {
    const [me, viper] = await stage(page, { time: "night", keepBots: 1, ai: false, god: true, fog: false });
    await put(page, viper!, 40.5, 20.5, Math.PI);
    await run(page, `__echo.game.sim.soldier(${viper}).hp = 1e5`);
    await warmUp(page);
    await flashlightStation(page, snap, me!);
    await floodlightStation(page, snap, me!);
    await lanternStation(page, snap);
    await muzzleStation(page, snap, viper!);
  },
};
