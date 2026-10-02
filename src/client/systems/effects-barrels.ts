/**
 * Hot barrels (effects track; the Phase 3 heavies): a gun's barrel that a
 * long burst has made hot (client/barrels.ts: the sim's heat for the M134, a
 * machine gun's shown heat) gives off smoke — thin grey wisps curling up off
 * its length, more the hotter it is, for as long as it stays hot — and an
 * overheat (the `overheat` event, locking) bursts into a cloud of steam and
 * smoke off the barrels, which keep smoking hard while it cools.
 */
import type { SimEventMap } from "../../sim/events";
import { barrelOf } from "../barrels";
import { LIT_KIND } from "../particles";
import { muzzleAnchor, type Anchor } from "../rig/anchors";
import { TIER, type FxEnv } from "./effects-core";
import { GUN_SMOKE, scale } from "./effects-palette";
import type { KnownSoldier } from "../../sim/known";

/** From this heat a barrel smokes (a dull red glow comes on a little later). */
const SMOKE_FROM = 0.3;
/** Wisps a second at full heat, and while it cools locked. */
const WISPS = 22;
const WISPS_LOCKED = 34;
/** How far back from the muzzle along the barrel the smoke rises from (m). */
const ALONG = 0.5;
/** Steam's colour: a little whiter and bluer than gun smoke. */
const STEAM: readonly [number, number, number] = [0.86, 0.87, 0.9];

/** Fractions of a wisp owed to each soldier's barrel (spawns carry over between frames). */
const owed = new Map<number, number>();
const at: Anchor = { x: 0, y: 0, z: 0, dirX: 1, dirY: 0, dirZ: 0 };

/** One frame of smoke off every hot barrel (dt s of game time). */
export function barrelSmoke(fx: FxEnv, dt: number): void {
  if (dt <= 0) return;
  for (const s of fx.ctx.sim.state.soldiers) {
    const b = barrelOf(s.id);
    const heat = b?.heat ?? 0;
    if (!s.alive || heat <= SMOKE_FROM) {
      owed.delete(s.id);
      continue;
    }
    const locked = heldLocked(s);
    const k = (heat - SMOKE_FROM) / (1 - SMOKE_FROM);
    let n = (owed.get(s.id) ?? 0) + (locked ? WISPS_LOCKED : WISPS * k * k) * dt;
    const whole = Math.floor(n);
    n -= whole;
    owed.set(s.id, n);
    if (whole > 0) wisps(fx, s, whole, locked ? 1 : k, locked);
  }
}

/** Is what `s` holds locked by its heat (overheated)? */
function heldLocked(s: KnownSoldier): boolean {
  // (Its bearer's to know: of anyone else's a client is told none — its heat shows, and smokes by itself.)
  for (const it of s.items) if (it.uid === s.hand) return it.locked === true;
  return false;
}

/** `n` wisps off `s`'s barrel, `k` how hot (0..1); steam too while it is locked. */
function wisps(fx: FxEnv, s: KnownSoldier, n: number, k: number, locked: boolean): void {
  const { ctx, rng } = fx;
  muzzleAnchor(s, undefined, s.aim, undefined, at);
  if (fx.hidden(s, at.x, at.y, at.z)) return;
  const count = fx.budget(ctx.lit, n, TIER.Cosmetic);
  for (let i = 0; i < count; i++) {
    const back = rng.range(0.02, ALONG);
    const steam = locked && rng.chance(0.45);
    ctx.lit.spawn({
      x: at.x - at.dirX * back + rng.range(-0.02, 0.02),
      y: at.y - at.dirY * back + rng.range(-0.02, 0.02),
      z: at.z + 0.03,
      vx: s.vx * 0.6 + rng.range(-0.12, 0.12),
      vy: s.vy * 0.6 + rng.range(-0.12, 0.12),
      vz: rng.range(0.35, 0.8) * (steam ? 1.6 : 1),
      life: rng.range(1.2, 2.2),
      size: rng.range(0.025, 0.045),
      sizeEnd: rng.range(0.16, 0.3) * (steam ? 1.3 : 1),
      color: steam ? STEAM : scale(GUN_SMOKE, 0.9),
      alpha: rng.range(0.07, 0.15) * (0.5 + 0.5 * k) * (steam ? 1.6 : 1),
      drag: 1.4,
      walls: true,
      kind: LIT_KIND.Puff,
      fadeIn: 0.15,
    });
  }
}

/** An overheat: as it locks, a burst of steam and smoke off the whole barrel. */
export function onOverheat(fx: FxEnv, e: SimEventMap["overheat"]): void {
  if (!e.locked) return;
  const s = fx.ctx.sim.soldier(e.soldierId);
  if (!s?.alive) return;
  const { ctx, rng } = fx;
  muzzleAnchor(s, undefined, s.aim, undefined, at);
  if (fx.hidden(s, at.x, at.y, at.z)) return;
  const count = fx.budget(ctx.lit, 26, TIER.Normal);
  for (let i = 0; i < count; i++) {
    const back = rng.range(0, ALONG + 0.1);
    const a = rng.range(0, Math.PI * 2);
    const v = rng.range(0.2, 0.9);
    ctx.lit.spawn({
      x: at.x - at.dirX * back,
      y: at.y - at.dirY * back,
      z: at.z + 0.02,
      vx: Math.cos(a) * v + s.vx * 0.5,
      vy: Math.sin(a) * v + s.vy * 0.5,
      vz: rng.range(0.6, 1.6),
      life: rng.range(1.4, 2.6),
      size: rng.range(0.05, 0.09),
      sizeEnd: rng.range(0.35, 0.6),
      color: rng.chance(0.6) ? STEAM : GUN_SMOKE,
      alpha: rng.range(0.16, 0.3),
      drag: 1.8,
      walls: true,
      kind: LIT_KIND.Puff,
      fadeIn: 0.05,
    });
  }
}

/** Forget the owed wisps (a restart). */
export function resetBarrelSmoke(): void {
  owed.clear();
}
