/**
 * What is hot, as the thermal view sees it (thermal goggles; a drone's thermal camera): heat stamps
 * (render/frame.ts HeatStamp) from what the sim already has, by data, never by id. The thermal system
 * (client/systems/thermal.ts) sends them while the view shows; render/heat.ts draws them and glsl/post.ts thermalView
 * lays them on the cold world. On the view's scale (THERMAL): the world sits at ~0.05–0.3, a body at +0.8.
 *
 *  - a living soldier: its body warm, across its shoulders at its chest's height — shown on its silhouette with a faint
 *    halo; burning (a status whose StatusDef.heat > 0), blazing, the ground round it too;
 *  - a fallen one: as warm, along its fall, cooling to nothing over ~20 s;
 *  - a gun's barrel after firing: its shots, the sim's heat for one that heats (the minigun, a mounted MG, the laser)
 *    and a machine gun's shown heat (client/barrels.ts);
 *  - a beam (the laser's) and a flamethrower's stream: their line and where they strike, a moment;
 *  - a hot area (AreaDef.heat: a fire, a Molotov's pool, a patch, a flare) round itself as it is now; gas (an area drawn
 *    as gas) a faint cool haze, smoke (drawn as a cloud) a thin warm one; frost (drawn as frost) very cold, and a body
 *    iced over (an ice status look's `thermal`) cold;
 *  - a blast: a flash, then a hot spot fading; a flashbang's pop a small white flash;
 *  - a footprint: warm, gone in a couple of seconds;
 *  - a vehicle's engine warm while it runs (cooling after), its exhaust; a burning hull, a burning wreck, a
 *    smouldering one.
 */
import type { HeatStamp } from "../render/frame";

export const THERMAL = {
  /** A living body: its heat, the capsule across its shoulders (half its length, its radius: m), seen this far under its eyes (m). */
  body: { heat: 0.8, half: 0.15, r: 0.33, below: 0.35 },
  /** A fallen body: as warm as a living one at first, cooling (e-folding `cool` s: nothing left by ~20 s); its radius and height (m). */
  corpse: { heat: 0.8, cool: 6.5, r: 0.3, z: 0.2, least: 0.04 },
  /** Burning (a status with StatusDef.heat): the body this much hotter, and the ground round it (out to its heat m) this hot. */
  burning: { body: 0.6, ground: 0.7 },
  /** A gun's barrel: heat a shot and cooling a second (0..1), how hot at the top, its length back from the muzzle and radius (m). */
  barrel: { perShot: 0.07, cool: 0.12, heat: 0.75, length: 0.45, r: 0.08, least: 0.03 },
  /**
   * A beam or a stream: its line's heat and radius (m), its strike's, how long either shows (s); an enemy's is judged
   * for the fog of war in pieces this long (m), as a beam is drawn.
   */
  beam: { heat: 0.7, r: 0.06, strike: 1.6, strikeR: 0.35, fade: 0.2, piece: 2 },
  /** A hot area (AreaDef.heat): its core's heat (× its strength), out to its extent × its heat (m); seen this high (m). */
  area: { heat: 1.35, z: 0.3 },
  /** Gas (an area drawn as gas): a faint cool haze over its extent (× its strength), seen this high (m). */
  gas: { heat: -0.08, z: 0.8 },
  /** Smoke (an area drawn as a cloud): a thin, faintly warm haze over its extent (× its density): all that shows of it. */
  smoke: { heat: 0.06, z: 1.2 },
  // appended (the freeze grenade)
  /** Frost (an area drawn as frost): very cold over its extent (× its strength and density), low on the ground — deep blue to black. */
  frost: { heat: -0.95, z: 0.15 },
  /** A blast: its flash (for `flashTime` s, over this share of its radius, at most `max` m), then a hot spot fading. */
  blast: { flash: 2.4, flashTime: 0.18, share: 0.7, max: 6, spot: 0.8, spotShare: 0.35, spotMin: 0.6, spotMax: 3.5, cool: 2.8, life: 9 },
  /** A flashbang's pop: a small white-hot flash. */
  pop: { heat: 2.2, r: 1.0, time: 0.12 },
  /** A footprint: warm at first, gone in `life` s; at most `max` kept. */
  step: { heat: 0.3, r: 0.11, life: 2.2, max: 128, side: 0.1 },
  /** A vehicle's engine: warming over `warm` s while it runs, cooling over `cool` s; how hot, where (a share of its hull's length ahead). */
  engine: { heat: 0.55, warm: 8, cool: 40, nose: 0.32, exhaust: 0.8, exhaustR: 0.3 },
  /** A burning hull or wreck: how hot on it and on the ground round it; a smouldering wreck's heat. */
  hull: { heat: 1.2, ground: 0.5, smoulder: 0.45 },
} as const;

/** How warm a body is `age` s after it fell (0: gone). */
export function corpseHeat(age: number): number {
  const C = THERMAL.corpse;
  const h = C.heat * Math.exp(-Math.max(0, age) / C.cool);
  return h < C.least ? 0 : h;
}

/** A blast `age` s old of `radius` m: its flash (radius, heat; 0 once over) and its hot spot (radius, heat; 0 once cold). */
export function blastHeat(age: number, radius: number): { flashR: number; flash: number; spotR: number; spot: number } {
  const B = THERMAL.blast;
  const k = age / B.flashTime;
  const flashR = k < 1 ? Math.min(B.max, radius * B.share) * (0.45 + 0.55 * k) : 0;
  const spot = age < B.life ? B.spot * Math.exp(-age / B.cool) * Math.min(1, age / B.flashTime) : 0;
  return { flashR, flash: k < 1 ? B.flash * (1 - 0.5 * k) : 0, spotR: Math.min(B.spotMax, Math.max(B.spotMin, radius * B.spotShare)), spot };
}

/** An engine's warmth after `dt` s, running or not (0..1). */
export const engineWarmth = (warmth: number, running: boolean, dt: number): number =>
  running ? Math.min(1, warmth + dt / THERMAL.engine.warm) : Math.max(0, warmth - dt / THERMAL.engine.cool);

/**
 * Writes a frame's stamps into a list, from a pool of its own (no garbage once warm): `begin` each frame with the
 * frame's list, then `disc` and `capsule`.
 */
export class HeatWriter {
  private readonly pool: HeatStamp[] = [];
  private used = 0;
  private out: HeatStamp[] = [];

  begin(out: HeatStamp[]): void {
    this.out = out;
    this.used = 0;
  }

  /** A capsule from (x, y) to (x2, y2), `r` m round the line, seen `z` m up, `heat` at its core (`body`: on bodies only). */
  capsule(x: number, y: number, x2: number, y2: number, z: number, r: number, heat: number, body: boolean): void {
    if (heat === 0 || !(r > 0)) return;
    let s = this.pool[this.used];
    if (!s) this.pool.push((s = { x: 0, y: 0, x2: 0, y2: 0, z: 0, r: 0, heat: 0, body: false }));
    this.used++;
    s.x = x;
    s.y = y;
    s.x2 = x2;
    s.y2 = y2;
    s.z = z;
    s.r = r;
    s.heat = heat;
    s.body = body;
    this.out.push(s);
  }

  disc(x: number, y: number, z: number, r: number, heat: number, body: boolean): void {
    this.capsule(x, y, x, y, z, r, heat, body);
  }

  /** A living body at (x, y) facing `angle`, its eyes `eye` m up: warm across its shoulders (`extra`: hotter, burning). */
  body(x: number, y: number, angle: number, eye: number, extra = 0): void {
    const B = THERMAL.body;
    const px = -Math.sin(angle) * B.half;
    const py = Math.cos(angle) * B.half;
    this.capsule(x - px, y - py, x + px, y + py, Math.max(0.3, eye - B.below), B.r, B.heat + extra, true);
  }
}
