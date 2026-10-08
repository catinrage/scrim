/**
 * Grenades before they go off (effects track, PLAN §4 "Grenades", §3): a
 * faint trail behind them in flight; the predicted arc as a dot trail while
 * the local player holds one (the sim's throwArc, the dots' shadows cast
 * along the sun by effects-arc-shadow.ts, bounces and landing marked); sparks
 * and dust where they bounce. The grenades themselves — in flight, rolling,
 * at rest, and a smoke grenade's canister under its cloud — are drawn with
 * their models by the projectile renderer (client/renderers/projectile.ts,
 * P7c); `drawGrenade` here is the sprite they were drawn as before (the
 * arsenal scenario's originals).
 */
import { ITEMS, PROJECTILES } from "../../sim/content";
import type { ArcPrediction, GroundGrip } from "../../sim/projectiles/motion-bounce";
import { THROW, throwArc } from "../../sim/projectiles/throw";
import { links, PortalGate, type Link } from "../../sim/portals/transit";
import { groundGrip } from "../../sim/areas/ground";
import { throwHeight } from "../../sim/stance";
import { PROJECTILE, type ProjectileEntity } from "../../sim/projectiles/projectile";
import type { SimEventMap } from "../../sim/events";
import type { RGB } from "../../core/math";
import type { GameMap } from "../../sim/game-map";
import type { ItemId } from "../../sim/items/types";
import { lookOf, type GrenadeLook } from "../looks";
import { ownItemUp } from "../mounts";
import { shownHeight } from "../altitude";
import type { DrawLists } from "../frame-builder";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import { sunShadowAt } from "./effects-arc-shadow";
import type { FrameInfo } from "../system";
import { TIER, type FxEnv } from "./effects-core";
import { DUST, SPARK } from "./effects-palette";
import type { Known, KnownSoldier } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** Entity draw order: shadows under everything that stands, grenades over bodies (as renderers/thrown.ts THROWN_ORDER). */
const ORDER_SHADOW = 1;
const ORDER_GRENADE = 7;
/** Every Nth predicted point becomes a dot. */
const ARC_EVERY = 3;

/** Entity parameters, filled per draw (EntityList.add copies them). */
const P0 = [0, 0, 0, 0];
const P1 = [0, 0, 0, 0];
/** A thrown item's look (none: an item without a grenade look: no trail, no arc). */
const grenadeLook = (item: ItemId): GrenadeLook | undefined => lookOf(item)?.grenade;
/** The per-frame particle arc dots are handed over in (emit copies it). */
const dot: FrameParticle = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 0, kind: GLOW_KIND.Glow };

/** The last predicted throw and what it was predicted from: while nothing changes it is not run again. */
const last = { map: null as GameMap | null, pairs: null as readonly Link[] | null, x: NaN, y: NaN, z: NaN, aim: NaN, dist: NaN, kind: "", arc: null as ArcPrediction | null, iced: false };
/** The arc's way through the portals (the portal gun): the linked pairs now, announcing nothing. */
const THROUGH = new PortalGate();

/**
 * The throw of projectile `kind` at the aim point (`dist` m along `aim`) from the soldier's hand (lower crouched): the
 * sim's throwArc, exactly the throw — through the linked portals `pairs` as the throw will go, and skidding over what
 * lies on the ground as it will (`ground`: the sim's, sim/areas/ground.ts `groundGrip`; null while nothing does — and
 * only then is the last prediction kept: ice spreads and melts under a throw held still).
 */
export function predicted(map: GameMap, pairs: readonly Link[], s: KnownSoldier, kind: string, aim: number, dist: number, ground: GroundGrip | null = null): ArcPrediction {
  const c = last;
  const z = throwHeight(s, THROW.height);
  if (ground === null && !c.iced && c.arc && c.map === map && c.pairs === pairs && c.x === s.x && c.y === s.y && c.z === z && c.aim === aim && c.dist === dist && c.kind === kind) return c.arc;
  c.iced = ground !== null;
  c.map = map;
  c.pairs = pairs;
  c.x = s.x;
  c.y = s.y;
  c.z = z;
  c.aim = aim;
  c.dist = dist;
  c.kind = kind;
  c.arc = throwArc(map, { x: s.x, y: s.y, aim, aimDist: dist, z }, kind, pairs.length > 0 ? THROUGH.over(pairs) : null, ground);
  return c.arc;
}

/** An arc dot's shadow: the grenade's soft footprint (shadow mode), set down where the sun casts it. */
const spot = { x: 0, y: 0, z: 0 };
const SHADOW_P0 = [0, 0, 0, 1];
const SHADOW_P1 = [0, 0, 0, 0];
/**
 * Its radius (m) at the ground, growing with height; its darkness against
 * the dot's alpha, fading with height; and how far along the floor from its
 * dot it may fall (m) before it fades out: a low sun throws the shadows of a
 * high arc metres away, where they read as a stray dotted line, not as the
 * arc's height. So at noon every dot has its shadow close under it; at golden
 * hour only the low end of the throw does, meeting the arc where it lands.
 */
const ARC_SHADOW = { radius: 0.045, spread: 0.3, dark: 0.75, fade: 0.35, reach: 1.5, reachFade: 1.5 };

function arcShadow(out: DrawLists, map: GameMap, x: number, y: number, z: number, alpha: number): void {
  const sun = out.sky.sunDir;
  if (alpha < 0.01 || !sunShadowAt(map, x, y, z, sun, spot)) return;
  const far = Math.min(1, Math.max(0, (Math.hypot(spot.x - x, spot.y - y) - ARC_SHADOW.reach) / ARC_SHADOW.reachFade));
  if (far >= 1) return;
  const h = z - spot.z;
  const r = ARC_SHADOW.radius * (1 + h * ARC_SHADOW.spread);
  SHADOW_P1[0] = r;
  SHADOW_P1[1] = r;
  SHADOW_P1[2] = ((1 - far) * alpha * ARC_SHADOW.dark) / (1 + h * ARC_SHADOW.fade);
  // Drawn a little long along the sun, as the grenade's own shadow is.
  out.entities.add("grenade", spot.x, spot.y, spot.z + 0.004, Math.atan2(sun[1], sun[0]), r * 2.4, r * 2.4, ORDER_SHADOW, SHADOW_P0, SHADOW_P1);
}

function emitDot(fx: FxEnv, x: number, y: number, z: number, size: number, color: RGB, alpha: number, kind: number): void {
  dot.x = x;
  dot.y = y;
  dot.z = z;
  dot.size = size;
  dot.color = color;
  dot.alpha = alpha;
  dot.kind = kind;
  fx.ctx.glow.emit(dot);
}

/**
 * The sprite of a grenade (or a canister) of item `item`, by its look, and its shadow — as grenades were drawn before
 * they had models (the arsenal scenario's originals). `roll` turns it round its axis; `fore` foreshortens it (a tumble).
 */
export function drawGrenade(out: DrawLists, item: ItemId, x: number, y: number, z: number, heading: number, roll: number, fore: number, ground: number): void {
  const look = grenadeLook(item);
  if (!look) return;
  const half = Math.max(look.half, look.radius) + 0.05;
  P0[0] = look.shader;
  P0[1] = roll;
  P0[2] = fore;
  P0[3] = 0;
  P1[0] = look.half;
  P1[1] = look.radius;
  P1[2] = 0;
  P1[3] = 0;
  // Its depth: over the overhead layer (a canopy, a roof) when it flies above it, under it below (the overhead round).
  out.entities.add("grenade", x, y, z + look.radius, heading, half, half, ORDER_GRENADE, P0, P1).depth = true;
  // The shadow on the ground under it, pushed along the sun by its height; softer and fainter the higher it flies.
  const sun = out.sky.sunDir;
  const h = Math.max(0, z - ground);
  const k = sun[2] > 0.05 ? h / sun[2] : 0;
  const sx = x - sun[0] * k;
  const sy = y - sun[1] * k;
  const dark = 0.55 / (1 + h * 1.5);
  P0[1] = 0;
  P0[3] = 1;
  P1[0] = look.half * (1 + h * 0.3);
  P1[1] = look.radius * (1 + h * 0.4);
  P1[2] = dark;
  out.entities.add("grenade", sx, sy, ground + 0.005, heading, half * 1.4, half * 1.4, ORDER_SHADOW, P0, P1);
}

/** A faint trail behind grenades in flight, so the eye follows the throw (behind its body as drawn: client/altitude.ts). */
export function grenadeTrails(fx: FxEnv): void {
  const { ctx } = fx;
  const camHeight = ctx.camera.view().height;
  for (const g of ctx.sim.world.all(PROJECTILE)) {
    const look = grenadeLook(g.item);
    if (!look || g.resting || Math.hypot(g.vx, g.vy, g.vz) < 1.5 || fx.hidden(fx.ownerOf(g), g.x, g.y, g.z + PROJECTILES.get(g.def).radius)) continue;
    if (fx.budget(ctx.glow, 1, TIER.Cosmetic) === 0) return;
    ctx.glow.spawn({ x: g.x, y: g.y, z: shownHeight(g.z, camHeight) + look.radius, life: 0.22, size: 0.05, sizeEnd: 0.02, color: look.trail, kind: GLOW_KIND.Glow, fadeIn: 1e-4 });
  }
}

/**
 * While the local player holds a grenade: the throw it would make — one
 * throw, aimed at the cursor (sim/grenades.ts throwArc) — as dots (bright
 * once the pin is out) with their shadows cast along the sun (so the eye
 * reads how high it flies; none by night: the moon casts none worth seeing),
 * bounce marks, and a ring where it ends up: on open ground, on the cursor.
 */
export function drawArc(fx: FxEnv, frame: FrameInfo, out: DrawLists): number {
  const { ctx } = fx;
  const s = ownSoldier(ctx.sim, ctx.localId);
  // A throw in hand (a grenade on the belt), up and ready — never from a seat whose hands are its gun's (a quad's
  // pillion throws its own) —: the arc of what it throws, in its look's colour.
  const up = s && s.alive ? ownItemUp(ctx.sim, s) : null;
  const fire = up ? ITEMS.get(up.def).fire : undefined;
  const look = up && fire?.kind === "throw" ? grenadeLook(up.def) : undefined;
  if (!s || fire?.kind !== "throw" || !look || s.drawTimer > 0 || s.actionTimer > 0) return 0;
  const map = ctx.sim.map;
  const aim = Math.atan2(frame.aim.y - s.y, frame.aim.x - s.x);
  const arc = predicted(map, links(ctx.sim.world), s, fire.projectile, aim, Math.hypot(frame.aim.x - s.x, frame.aim.y - s.y), groundGrip(ctx.sim));
  const pinned = s.grenadeHold > 0;
  const color = look.arc;
  const strength = pinned ? 1 : 0.4;
  const sunlit = 1 - fx.dark;
  const n = arc.points.length;
  let dots = 0;
  for (let i = ARC_EVERY; i < n; i += ARC_EVERY) {
    const p = arc.points[i]!;
    const alpha = strength * (0.9 - (i / n) * 0.45);
    emitDot(fx, p.x, p.y, p.z + 0.06, 0.05, color, alpha, GLOW_KIND.Glow);
    arcShadow(out, map, p.x, p.y, p.z + 0.06, alpha * sunlit);
    dots++;
  }
  for (const b of arc.bounces) emitDot(fx, b.x, b.y, b.z + 0.03, 0.14, color, strength * 0.8, GLOW_KIND.Ring);
  const e = arc.end;
  emitDot(fx, e.x, e.y, e.z + 0.02, look.ring, color, strength * 0.9, GLOW_KIND.Ring);
  emitDot(fx, e.x, e.y, e.z + 0.04, 0.09, color, strength, GLOW_KIND.Glow);
  return dots;
}

/** A grenade hit a wall or the floor: sparks off stone and metal, dust off sand and earth. */
export function onBounce(fx: FxEnv, e: SimEventMap["bounce"]): void {
  fx.count("bounce");
  const { ctx, rng } = fx;
  const g = ctx.sim.world.get(e.grenadeId) as Known<ProjectileEntity> | undefined;
  if (fx.hidden(g ? fx.ownerOf(g) : null, e.x, e.y, e.z)) return;
  const k = Math.min(1, e.speed / 8);
  const hard = e.surface === "stone" || e.surface === "metal";
  if (hard) {
    const n = fx.budget(ctx.glow, Math.round(2 + 6 * k), TIER.Cosmetic);
    for (let i = 0; i < n; i++) {
      const a = Math.atan2(e.ny, e.nx) + rng.range(-1.4, 1.4);
      const v = rng.range(1, 3.5) * (0.5 + k);
      ctx.glow.spawn({ x: e.x, y: e.y, z: e.z + 0.03, vx: e.nz > 0.5 ? Math.cos(a) * v : e.nx * v + rng.range(-1, 1), vy: e.nz > 0.5 ? Math.sin(a) * v : e.ny * v + rng.range(-1, 1), vz: rng.range(0.4, 2), life: rng.range(0.1, 0.25), size: 0.016, color: SPARK, kind: GLOW_KIND.Spark, stretch: 0.04, gravity: 6, bounce: true });
    }
  }
  const puffs = fx.budget(ctx.lit, hard ? 1 : Math.round(1 + 3 * k), TIER.Cosmetic);
  for (let i = 0; i < puffs; i++) {
    ctx.lit.spawn({ x: e.x, y: e.y, z: e.z + 0.03, vx: e.nx * 0.5 + rng.range(-0.4, 0.4), vy: e.ny * 0.5 + rng.range(-0.4, 0.4), vz: rng.range(0.1, 0.4), life: rng.range(0.5, 0.9), size: 0.05, sizeEnd: 0.18 + 0.2 * k, color: DUST[e.surface], alpha: 0.35, drag: 3, kind: LIT_KIND.Puff, fadeIn: 0.03 });
  }
}
