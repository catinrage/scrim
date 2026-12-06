/**
 * The vehicles' effects (docs/tracks/vehicles.md "Looks"), from the sim's state each frame and its events:
 *
 *  - on the move: a plume of dust behind it on sand, earth and gravel (thicker the faster), the tracks its tyres press
 *    into soft ground (decals), the rubber a skid burns onto a hard one and its white smoke, and its exhaust's puffs
 *    (blacker as it revs);
 *  - hurt: grey smoke out of its engine from half its hit points, and from a quarter fire — flames rolling up out of
 *    its engine (a fire volume: client/fire-volume.ts) and a thick black smoke (a flickering light that flickers with
 *    them);
 *  - a round on the hull: sparks and a puff of paint and dust (`vehicleHit`); a crash: sparks, dust and the camera
 *    shaken for its driver (`vehicleCrash`);
 *  - blowing up (`vehicleWrecked`): a big ball of fire climbing over the grenade's own blast (the `explode` it
 *    comes with; fireballs.ts), panels and burning pieces flung out, a wide scorch; then its wreck burning — big
 *    rolling flames over the hull (a fire volume), thick black smoke climbing in a column and drifting on the wind,
 *    embers spiralling up — for its `wreck.burn` s, dying down, then smouldering.
 *
 * An enemy's vehicle the local eye cannot see makes none of it (the fog of war) — its tyre tracks neither: a decal
 * stays for good.
 */
import { UNIT_LOOKS } from "../looks/unit-looks";
import { TAU } from "../../core/math";
import { VEHICLES } from "../../sim/content";
import type { SimEventMap } from "../../sim/events";
import { FLOOR, type Surface } from "../../sim/map-types";
import { forwardSpeed } from "../../sim/vehicles/drive";
import { VEHICLE_STATE, type VehicleEntity, type WreckEntity } from "../../sim/vehicles/types";
import { VEHICLE } from "../../sim/vehicles/vehicle";
import { WRECK } from "../../sim/vehicles/wreck";
import { DECAL_KIND } from "../../render/decal-layout";
import type { CameraView, DecalStamp, ShockView } from "../../render/frame";
import { FIRE_MODE, fireVolume, FireVolumes, solidsNear } from "../fire-volume";
import { hullSeenByEye } from "../renderers/fog";
import type { DrawLists, LightInput } from "../frame-builder";
import { VEHICLE_LOOKS, type VehicleLook } from "../looks/vehicle-looks";
import { GLOW_KIND, LIT_KIND } from "../particles";
import type { ClientContext, ClientSystem } from "../system";
import { budgeted, TIER } from "./effects-core";
import { drift } from "./effects-blasts";
import { windAt } from "../../sim/weather";
import { DUST, SCORCH, scale, SPARK } from "./effects-palette";
import { fireFlicker, fireSeen } from "./area-fire";
import { darkness } from "../sky";
import { spawnEmber } from "./fire-embers";
import { Fireballs } from "./fireballs";
import type { Known } from "../../sim/known";
import { extendRut, newRut, onMud, type Rut } from "./mud-marks";
import { ownSoldier } from "../../sim/view";

/** A smoke column's lean: this share of the wind's speed, and never slower than `least` (m/s). */
const COLUMN = { share: 0.6, least: 1.6 } as const;
const gust = { x: 0, y: 0, speed: 0, gust: 0 };

/** Fine dust in the air is paler and greyer than the ground it came off: `c` a share `k` of the way to a pale haze. */
const paler = (c: readonly [number, number, number], k: number): [number, number, number] => [c[0] + (0.93 - c[0]) * k, c[1] + (0.9 - c[1]) * k, c[2] + (0.84 - c[2]) * k];

/** How much dust a surface throws up behind a wheel (0: none), and how deep its tracks are (decal alpha; 0 none). */
const DUSTY: Readonly<Record<Surface, number>> = { sand: 1, earth: 0.85, stone: 0.08, wood: 0, metal: 0, cloth: 0, flesh: 0, water: 0 };
/** The share of an earth floor's dust a grass one throws up (grass that grows: the turf holds the soil). */
const GRASS_DUST = 0.12;
const TRACKS: Readonly<Record<Surface, number>> = { sand: 0.42, earth: 0.32, stone: 0, wood: 0, metal: 0, cloth: 0, flesh: 0, water: 0 };
/** Dust billows a second off each rear wheel at full dustiness (fast, on sand). */
const DUST_RATE = 42;
/** A tyre track's stamp every this far (m), and how long each stamp is (half, m). */
const MARK_STEP = 0.32;
const MARK_HALF = 0.26;
const TRACK_COLOR = [0.07, 0.055, 0.04] as const;
const RUBBER_COLOR = [0.025, 0.024, 0.024] as const;
/** Mud clods flung off a wheel a second at speed, and their colour. */
const CLOD_RATE = 26;
const MUD_CLOD: readonly [number, number, number] = [0.15, 0.1, 0.06];
/** A tyre's width as its tracks' seed (0..1 of the decal shapes' range): a bigger wheel, a wider tyre. */
const rutWidth = (look: VehicleLook): number => 0.5 + 0.3 * Math.min(1, look.wheelRadius / 0.46);
/** A skid (sideways, m/s) that burns rubber and smokes. */
const SKID = 1.6;
const EXHAUST: readonly [number, number, number] = [0.32, 0.31, 0.3];
const SOOT: readonly [number, number, number] = [0.055, 0.05, 0.047];
const ENGINE_SMOKE: readonly [number, number, number] = [0.46, 0.45, 0.44];

/**
 * A hull's fire (fire volumes, mode Box): an engine burning — over the front `engine` of the hull's length, its flames
 * `height` m tall from `base` of the hull's height — and a wreck — flames over `cover` of its hull from `base` of its
 * height, up to `height` m at first; their brightness, heat, soot, grain, and their lean on the wind (m per m per m/s).
 */
const HULL_FIRE = {
  engine: { length: 0.3, width: 0.7, base: 0.55, height: 1.0 },
  wreck: { cover: 0.92, base: 0.44, top: 0.47, height: 2.4, embers: 7 },
  bright: 2.2,
  heat: 0.76,
  soot: 0.5,
  grain: 1.5,
  lean: 0.28,
  maxLean: 0.8,
} as const;
/**
 * A vehicle going up: its fireball's size (an HE's is 1) — a truck's (its blast's reach `reach` m or more), a smaller
 * one's (a quad's) as much smaller as its blast reaches less.
 */
const WRECK_FIREBALL = { size: 2.3, reach: 6.5 } as const;

/** What the system keeps per vehicle: each wheel's travel since its last stamp and where it was, the clocks. */
interface Track {
  readonly last: { x: number; y: number }[];
  readonly run: number[];
  /** Each wheel's rut in mud (mud-marks.ts): mud keeps it whole, segment to segment. */
  readonly ruts: Rut[];
  exhaust: number;
  dust: number;
  smoke: number;
  seen: boolean;
}

/** A light that fades (a crash's flash, the wreck's fire). */
interface Glow extends LightInput {
  age: number;
  life: number;
  base: readonly [number, number, number];
}

export function vehicleFxSystem(): ClientSystem {
  const tracks = new Map<number, Track>();
  const stamps: DecalStamp[] = [];
  const lights: Glow[] = [];
  const burning = new Map<number, LightInput>();
  const fires = new FireVolumes(8);
  const fireballs = new Fireballs();
  const vol = fireVolume(FIRE_MODE.Box);
  const offs: (() => void)[] = [];
  let seed = 0x9e3779b9;
  const rand = (): number => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  const range = (a: number, b: number): number => a + (b - a) * rand();

  const trackOf = (e: Known<VehicleEntity>, look: VehicleLook): Track => {
    let t = tracks.get(e.id);
    if (!t) {
      t = { last: look.contacts.map(() => ({ x: NaN, y: NaN })), run: look.contacts.map(() => 0), ruts: look.contacts.map(newRut), exhaust: 0, dust: 0, smoke: 0, seen: true };
      tracks.set(e.id, t);
    }
    return t;
  };

  /**
   * Does the local player see it — is its hull drawn (renderers/fog.ts: friends' and nobody's always, an enemy's while
   * its middle or any corner of it is in sight)? One rule with its model: a vehicle that shows makes its dust, its
   * smoke and its tracks; one that does not makes none.
   */
  function seen(ctx: ClientContext, e: Known<VehicleEntity>): boolean {
    return hullSeenByEye(ctx, e.owner, e.team, e.x, e.y, e.angle, VEHICLES.get(e.def).hull);
  }

  /** A point of `e`'s frame (x forward, y right) in the world, into `p`. */
  const world = (e: { x: number; y: number; angle: number }, fx: number, fy: number, p: { x: number; y: number }) => {
    const c = Math.cos(e.angle);
    const s = Math.sin(e.angle);
    p.x = e.x + c * fx - s * fy;
    p.y = e.y + s * fx + c * fy;
    return p;
  };
  const pt = { x: 0, y: 0 };

  /** Clods of mud flung back and up off a rear wheel in mud, more the faster (they land and lie a moment). */
  function fling(lit: ClientContext["lit"], t: Track, e: Known<VehicleEntity>, look: VehicleLook, dt: number, speed: number): void {
    const kick = look.dust ?? 1;
    t.dust += dt * Math.max(0, Math.min(1, (speed - 1.5) / 9)) * CLOD_RATE * kick;
    const n = budgeted(lit, Math.floor(t.dust), TIER.Cosmetic);
    t.dust -= Math.floor(t.dust);
    for (let k = 0; k < n; k++) {
      lit.spawn({
        x: pt.x + range(-0.12, 0.12),
        y: pt.y + range(-0.12, 0.12),
        z: range(0.05, 0.25),
        vx: -e.vx * range(0.25, 0.6) + range(-0.9, 0.9),
        vy: -e.vy * range(0.25, 0.6) + range(-0.9, 0.9),
        vz: range(1, 3) * Math.min(1, speed / 8),
        life: range(1, 1.8),
        size: range(0.022, 0.045) * kick,
        color: scale(MUD_CLOD, range(0.75, 1.15)),
        gravity: 9.8,
        drag: 0.3,
        kind: LIT_KIND.Chunk,
        bounce: true,
        restitution: 0.05,
        friction: 0.9,
        walls: true,
        fadeIn: 1e-4,
        fadeOut: 0.5,
      });
    }
  }

  function moving(ctx: ClientContext, e: Known<VehicleEntity>, look: VehicleLook, dt: number): void {
    const t = trackOf(e, look);
    t.seen = seen(ctx, e);
    const map = ctx.sim.map;
    const fwd = forwardSpeed(e);
    const speed = Math.hypot(e.vx, e.vy);
    const wind = drift(ctx);
    const lit = ctx.lit;
    for (let i = 0; i < look.contacts.length; i++) {
      const c = look.contacts[i]!;
      world(e, c.x, c.y, pt);
      const last = t.last[i]!;
      const moved = Number.isNaN(last.x) ? 0 : Math.hypot(pt.x - last.x, pt.y - last.y);
      last.x = pt.x;
      last.y = pt.y;
      if (moved > 2) continue;
      const surf = map.floorSurface(Math.floor(pt.x), Math.floor(pt.y));
      const onFloor = map.groundAt(pt.x, pt.y) === 0;
      // Tracks: pressed into soft ground; rubber burnt onto a hard one in a skid. A decal is for good: an enemy's
      // vehicle the local eye cannot see leaves none (its trail behind a wall would tell where it drove).
      t.run[i]! += moved;
      const skid = e.slip > SKID;
      const depth = TRACKS[surf] + (skid ? 0.35 : 0);
      // Mud keeps a wheel's whole rut, its ridges and its lugs (mud-marks.ts); elsewhere a track is stamped as before.
      const mud = onMud(map, pt.x, pt.y);
      extendRut(t.ruts[i]!, pt.x, pt.y, mud && t.seen, rutWidth(look), skid, stamps);
      if (mud) t.run[i] = 0;
      else if (t.run[i]! >= MARK_STEP) {
        t.run[i] = 0;
        if (t.seen && onFloor && depth > 0) stamps.push({ x: pt.x, y: pt.y, z: 0, radius: MARK_HALF, rot: Math.atan2(e.vy, e.vx) || e.angle, kind: DECAL_KIND.TyreMark, color: skid && TRACKS[surf] === 0 ? RUBBER_COLOR : TRACK_COLOR, alpha: Math.min(0.75, depth), seed: rutWidth(look) });
      }
      if (!t.seen || c.x > 0) continue;
      // Dust off the rear wheels (the front ones' is in it), thicker the faster; a wisp off a lawn (its roots hold it).
      // (Wet mud throws no dust: clods of it, flung back off the tread.)
      const turf = map.floorAt(Math.floor(pt.x), Math.floor(pt.y)) === FLOOR.grass ? GRASS_DUST : 1;
      const dusty = mud ? 0 : DUSTY[surf] * turf * Math.max(0, Math.min(1, (speed - 1.5) / 10));
      if (mud && onFloor) fling(lit, t, e, look, dt, speed);
      if (dusty > 0 && onFloor) {
        // (A small vehicle's narrow tyres throw smaller billows, fewer: its look's `dust`.)
        const kick = look.dust ?? 1;
        t.dust += dt * dusty * DUST_RATE * kick;
        const n = budgeted(lit, Math.floor(t.dust), TIER.Cosmetic);
        t.dust -= Math.floor(t.dust);
        for (let k = 0; k < n; k++) {
          // Lumpy, sunlit billows a shade paler than the ground they came off, rolling back and rising.
          lit.spawn({
            x: pt.x + range(-0.3, 0.3),
            y: pt.y + range(-0.3, 0.3),
            z: range(0.2, 0.5),
            vx: -e.vx * range(0.12, 0.35) + wind.x * 2 + range(-1.3, 1.3),
            vy: -e.vy * range(0.12, 0.35) + wind.y * 2 + range(-1.3, 1.3),
            vz: range(0.4, 1.4),
            life: range(2.4, 4.4) * (0.6 + 0.5 * dusty),
            size: range(0.55, 0.9) * kick,
            sizeEnd: range(2.8, 4.6) * (0.65 + 0.45 * dusty) * kick,
            color: paler(DUST[surf], range(0.3, 0.5)),
            alpha: range(0.55, 0.78) * (0.45 + 0.55 * dusty),
            drag: 1.1,
            kind: LIT_KIND.Smoke,
            fadeIn: 0.12,
          });
        }
      }
      // A skid's white smoke off hard ground.
      if (skid && DUSTY[surf] < 0.5 && budgeted(lit, 1, TIER.Cosmetic) > 0 && rand() < dt * 30) {
        lit.spawn({ x: pt.x, y: pt.y, z: 0.15, vx: wind.x + range(-0.4, 0.4), vy: wind.y + range(-0.4, 0.4), vz: range(0.2, 0.6), life: range(1.2, 2), size: 0.3, sizeEnd: 1.3, color: [0.78, 0.78, 0.8], alpha: 0.28, drag: 1.2, kind: LIT_KIND.Smoke });
      }
    }
    if (!t.seen) return;
    // The exhaust: a puff a moment, more and darker under throttle.
    const aboard = e.seats.some((id) => id >= 0);
    if (aboard) {
      const rev = Math.abs(e.throttle);
      t.exhaust += dt * (3 + 14 * rev);
      if (t.exhaust >= 1 && budgeted(lit, 1, TIER.Cosmetic) > 0) {
        t.exhaust = 0;
        world(e, look.exhaust.at.x, look.exhaust.at.y, pt);
        const c = Math.cos(e.angle);
        const s = Math.sin(e.angle);
        const dx = c * look.exhaust.dir.x - s * look.exhaust.dir.y;
        const dy = s * look.exhaust.dir.x + c * look.exhaust.dir.y;
        const v = 0.8 + 1.8 * rev;
        lit.spawn({ x: pt.x, y: pt.y, z: look.exhaust.at.z, vx: dx * v + e.vx * 0.5 + wind.x, vy: dy * v + e.vy * 0.5 + wind.y, vz: range(0.2, 0.5), life: range(0.8, 1.4), size: 0.12, sizeEnd: 0.55 + 0.4 * rev, color: scale(EXHAUST, 1 - 0.55 * rev), alpha: 0.18 + 0.2 * rev, drag: 2.2, kind: LIT_KIND.Smoke });
      }
    }
    void fwd;
    hurt(ctx, e, look, t, dt);
  }

  /**
   * The way a column of smoke leans (m/s): the wind's, never less than a slow drift (still air takes it off its
   * fire too), so from above it trails away downwind — the fire under it stays in sight — into `out`.
   */
  const column = { x: 0, y: 0 };
  function lean(ctx: ClientContext): { x: number; y: number } {
    windAt(ctx.sim.rules, ctx.sim.state.time, gust);
    const speed = Math.hypot(gust.x, gust.y);
    const k = Math.max(COLUMN.least, COLUMN.share * speed) / Math.max(speed, 1e-6);
    column.x = speed > 1e-3 ? gust.x * k : COLUMN.least * Math.SQRT1_2;
    column.y = speed > 1e-3 ? gust.y * k : COLUMN.least * Math.SQRT1_2;
    return column;
  }

  /** Smoke from the engine once it is hurt; fire and black smoke once it burns. */
  function hurt(ctx: ClientContext, e: Known<VehicleEntity>, look: VehicleLook, t: Track, dt: number): void {
    if (e.state === VEHICLE_STATE.Fine) return;
    const wind = lean(ctx);
    const lit = ctx.lit;
    const fire = e.state === VEHICLE_STATE.Burning;
    const def = VEHICLES.get(e.def);
    const nose = def.hull.length * 0.32;
    t.smoke += dt * (fire ? 16 : 6);
    const n = budgeted(lit, Math.floor(t.smoke), TIER.Normal);
    t.smoke -= Math.floor(t.smoke);
    const ws = Math.hypot(wind.x, wind.y) || 1;
    for (let k = 0; k < n; k++) {
      world(e, nose + range(-0.4, 0.4), range(-0.4, 0.4), pt);
      // Burning, it climbs off the crown of the engine's flames on their downwind side (they show under it).
      const off = fire ? range(0.3, 0.9) : 0;
      const top = def.hull.height * (fire ? 1.3 : 0.8);
      // It leaves the engine thin and small, thickening and spreading as it drifts off downwind.
      lit.spawn({ x: pt.x + (wind.x / ws) * off, y: pt.y + (wind.y / ws) * off, z: top, vx: wind.x * range(0.8, 1.2) + e.vx * 0.3 + range(-0.25, 0.25), vy: wind.y * range(0.8, 1.2) + e.vy * 0.3 + range(-0.25, 0.25), vz: range(0.7, 1.4), life: range(3, 5), size: fire ? 0.35 : 0.25, sizeEnd: fire ? range(2.4, 3.6) : range(1.5, 2.3), color: fire ? scale(SOOT, range(0.8, 1.3)) : scale(ENGINE_SMOKE, range(0.8, 1.1)), alpha: fire ? 0.55 : 0.3, drag: 0.4, kind: LIT_KIND.Smoke, fadeIn: fire ? 0.9 : 0.5 });
    }
    if (!fire) return;
    // Embers spiralling up out of the engine (its flames are a volume: drawn each frame, `hullFires`).
    if (rand() < dt * 4 && budgeted(ctx.glow, 1, TIER.Cosmetic) > 0) {
      world(e, nose + range(-0.4, 0.4), range(-0.5, 0.5), pt);
      spawnEmber(ctx.glow, range, pt.x, pt.y, def.hull.height * 0.8, gust.x, gust.y, 2.2);
    }
    void look;
  }

  /** A wreck: burning — flames and a column of black smoke on the wind — then smouldering, a thin grey smoke. */
  function wreck(ctx: ClientContext, w: Known<WreckEntity>, dt: number): void {
    const def = VEHICLES.get(w.def);
    const lit = ctx.lit;
    const wind = lean(ctx);
    const fire = Math.max(0, 1 - w.age / def.wreck.burn);
    const smoulder = fire <= 0 ? Math.max(0, 1 - (w.age - def.wreck.burn) / def.wreck.smoulder) : 0;
    const dark = darkness(ctx.settings.timeOfDay);
    const t = tracks.get(w.id) ?? { last: [], run: [], ruts: [], exhaust: 0, dust: 0, smoke: 0, seen: true };
    tracks.set(w.id, t);
    const rate = fire > 0 ? 6 + 10 * fire : smoulder * 3;
    t.smoke += dt * rate;
    const n = budgeted(lit, Math.floor(t.smoke), fire > 0 ? TIER.Normal : TIER.Cosmetic);
    t.smoke -= Math.floor(t.smoke);
    // Downwind (unit): the column leaves the crown of the flames on that side, so from above the fire under it shows.
    const ws = Math.hypot(wind.x, wind.y) || 1;
    // How far the hull reaches downwind of its middle (m): burning, the column climbs from there on.
    const reach = Math.abs(Math.cos(w.angle) * wind.x + Math.sin(w.angle) * wind.y) / ws * def.hull.length * 0.5 + Math.abs(-Math.sin(w.angle) * wind.x + Math.cos(w.angle) * wind.y) / ws * def.hull.width * 0.5;
    for (let k = 0; k < n; k++) {
      world(w, range(-def.hull.length * 0.35, def.hull.length * 0.35), range(-0.6, 0.6), pt);
      if (fire > 0) {
        pt.x = w.x + (pt.x - w.x) * 0.35;
        pt.y = w.y + (pt.y - w.y) * 0.35;
      }
      const off = fire > 0 ? reach + range(0.4, 1.2) : 0;
      // Thick and black while it burns, climbing off the flames' crown and leaning away on the wind, billowing as it
      // goes (it thickens as it leaves them); a thin grey once it only smoulders.
      const sx = pt.x + (wind.x / ws) * off;
      const sy = pt.y + (wind.y / ws) * off;
      const sz = def.hull.height * (fire > 0 ? 0.9 + 1.2 * fire : 0.7);
      const vx = wind.x * range(0.85, 1.25) + range(-0.2, 0.2);
      const vy = wind.y * range(0.85, 1.25) + range(-0.2, 0.2);
      const vz = range(1.1, 2.2) * (fire > 0 ? 1 : 0.5);
      lit.spawn({ x: sx, y: sy, z: sz, vx, vy, vz, life: range(4.5, 7.5) * (fire > 0 ? 1 : 0.7), size: fire > 0 ? 0.6 : 0.3, sizeEnd: fire > 0 ? range(3, 4.8) : range(1.6, 2.6), color: fire > 0 ? scale(SOOT, range(0.75, 1.35)) : scale(ENGINE_SMOKE, range(0.8, 1.05)), alpha: fire > 0 ? 0.66 : 0.22 * smoulder + 0.05, drag: 0.3, kind: LIT_KIND.Smoke, fadeIn: fire > 0 ? 1.3 : 0.6 });
      // At night the column's root glows with the flames under it (smoke lit from below), dimming as it climbs away.
      const g = fire * dark * 0.5;
      if (g > 0.05 && budgeted(ctx.glow, 1, TIER.Cosmetic) > 0) {
        ctx.glow.spawn({ x: sx, y: sy, z: sz - 0.3, vx, vy, vz, life: 1.6, size: 0.7, sizeEnd: 2.2, color: [0.55 * g, 0.2 * g, 0.05 * g], drag: 0.3, kind: GLOW_KIND.Glow, fadeIn: 0.5, fadeOut: 1 });
      }
    }
    // Its fire: rolling flames over the hull (a volume, drawn each frame: `hullFires`), embers, a light flickering with them.
    if (fire > 0) {
      t.dust += dt * HULL_FIRE.wreck.embers * fire;
      const embers = budgeted(ctx.glow, Math.floor(t.dust), TIER.Cosmetic);
      t.dust -= Math.floor(t.dust);
      for (let k = 0; k < embers; k++) {
        world(w, range(-def.hull.length * 0.35, def.hull.length * 0.35), range(-0.6, 0.6), pt);
        spawnEmber(ctx.glow, range, pt.x, pt.y, def.hull.height * range(0.7, 1.4), gust.x, gust.y, 3);
      }
      let l = burning.get(w.id);
      if (!l) {
        l = { x: w.x, y: w.y, z: 1.6, color: [0, 0, 0], radius: 9, shadows: true, priority: 3 };
        burning.set(w.id, l);
      }
      const k = (0.4 + 0.6 * fire) * (0.62 + 0.38 * fireFlicker(ctx.sim.state.time, w.id + 303));
      l.color = [2.6 * k, 0.95 * k, 0.24 * k];
    } else burning.delete(w.id);
  }

  /** Heat haze over each burning hull (by id), reused frame after frame. */
  const hazes = new Map<number, ShockView>();

  /** The flames of hull `e` (a burning vehicle's engine, or a wreck: `wreck` 0..1 how fully it burns) this frame. */
  function hullFire(ctx: ClientContext, out: DrawLists, cam: CameraView, e: { id: number; x: number; y: number; angle: number; def: string }, wreckFire: number): void {
    const def = VEHICLES.get(e.def);
    const t = ctx.sim.state.time;
    const fl = fireFlicker(t, e.id + 303);
    windAt(ctx.sim.rules, t, gust);
    const lean = Math.min(HULL_FIRE.maxLean, HULL_FIRE.lean * gust.speed) / Math.max(gust.speed, 1e-6);
    vol.leanX = gust.x * lean;
    vol.leanY = gust.y * lean;
    vol.ground = ctx.sim.map.groundAt(e.x, e.y);
    vol.seed = ((e.id * 0.754877666) % 1 + 1) % 1;
    vol.turn = e.angle;
    const dim = fireSeen(darkness(ctx.settings.timeOfDay));
    vol.heat = HULL_FIRE.heat;
    vol.soot = HULL_FIRE.soot;
    vol.grain = HULL_FIRE.grain;
    vol.fade = 1;
    let H: number;
    if (wreckFire > 0) {
      const W = HULL_FIRE.wreck;
      vol.x = e.x;
      vol.y = e.y;
      vol.a = (def.hull.length / 2) * W.cover;
      vol.b = (def.hull.width / 2) * W.cover;
      H = W.height * (0.45 + 0.55 * wreckFire) * (0.82 + 0.36 * fl);
      vol.m0 = def.hull.height * W.top;
      vol.m1 = def.hull.height * W.base;
      vol.bright = HULL_FIRE.bright * (0.7 + 0.3 * wreckFire) * (0.85 + 0.3 * fl) * dim;
    } else {
      const E = HULL_FIRE.engine;
      world(e, def.hull.length * (0.5 - E.length / 2), 0, pt);
      vol.x = pt.x;
      vol.y = pt.y;
      vol.a = (def.hull.length * E.length) / 2;
      vol.b = (def.hull.width * E.width) / 2;
      H = E.height * (0.8 + 0.4 * fl);
      vol.m0 = def.hull.height * E.base;
      vol.m1 = def.hull.height * E.base;
      vol.bright = HULL_FIRE.bright * 0.9 * (0.85 + 0.3 * fl) * dim;
    }
    vol.height = H;
    vol.m2 = 0;
    vol.top = vol.m1 + H * 1.65;
    vol.bottom = Math.max(0, vol.m1 - 0.5);
    vol.reach = Math.hypot(vol.a, vol.b) + 0.5 + 0.15 * vol.top;
    vol.steps = wreckFire > 0 ? 28 : 18;
    // Heat haze shimmering over it.
    let haze = hazes.get(e.id);
    if (!haze) hazes.set(e.id, (haze = { x: 0, y: 0, radius: 0, width: 0, strength: 0, kind: 1 }));
    haze.x = vol.x + vol.leanX * H;
    haze.y = vol.y + vol.leanY * H;
    haze.radius = Math.hypot(vol.a, vol.b) + 0.6;
    haze.strength = wreckFire > 0 ? 0.55 + 0.45 * wreckFire : 0.45;
    out.shocks.push(haze);
    vol.walls = solidsNear(ctx.sim.map, vol.x, vol.y, vol.reach + Math.hypot(vol.leanX, vol.leanY) * vol.top, vol.ground);
    fires.draw(out.entities, cam, vol);
  }

  function onHit(ctx: ClientContext, e: SimEventMap["vehicleHit"]): void {
    if (ctx.visibility.enabled && !ctx.visibility.canSee(e.x, e.y, e.z)) return;
    const n = budgeted(ctx.glow, e.damageType === "explosive" ? 0 : 5, TIER.Normal);
    const back = e.angle + Math.PI;
    for (let i = 0; i < n; i++) {
      const a = back + range(-1.1, 1.1);
      const v = range(2, 6);
      ctx.glow.spawn({ x: e.x, y: e.y, z: e.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: range(-0.5, 2.5), life: range(0.12, 0.3), size: range(0.015, 0.03), color: scale(SPARK, range(0.7, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.03, gravity: 9.8, drag: 1.5 });
    }
    if (budgeted(ctx.lit, 1, TIER.Cosmetic) > 0) ctx.lit.spawn({ x: e.x, y: e.y, z: e.z, vx: Math.cos(back) * 0.6, vy: Math.sin(back) * 0.6, vz: 0.4, life: 0.6, size: 0.08, sizeEnd: 0.35, color: [0.55, 0.52, 0.48], alpha: 0.35, drag: 2, kind: LIT_KIND.Dust });
  }

  function onCrash(ctx: ClientContext, e: SimEventMap["vehicleCrash"]): void {
    const hard = Math.min(1, e.speed / 14);
    const me = ownSoldier(ctx.sim, ctx.localId);
    if (me && me.seat === e.entityId) ctx.camera.shake(0.15 + 0.55 * hard);
    if (ctx.visibility.enabled && !ctx.visibility.canSee(e.x, e.y, 0.8)) return;
    const n = budgeted(ctx.glow, Math.round(4 + 20 * hard), TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = range(0, TAU);
      const v = range(1.5, 7) * (0.5 + hard);
      ctx.glow.spawn({ x: e.x, y: e.y, z: range(0.4, 1), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: range(0, 3), life: range(0.15, 0.45), size: 0.025, color: scale(SPARK, range(0.7, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.03, gravity: 9.8, drag: 1.2 });
    }
    const surf = ctx.sim.map.floorSurface(Math.floor(e.x), Math.floor(e.y));
    const dust = budgeted(ctx.lit, Math.round(3 + 10 * hard), TIER.Cosmetic);
    for (let i = 0; i < dust; i++) {
      const a = range(0, TAU);
      ctx.lit.spawn({ x: e.x, y: e.y, z: 0.3, vx: Math.cos(a) * range(0.5, 2), vy: Math.sin(a) * range(0.5, 2), vz: range(0.2, 1), life: range(1, 2), size: 0.3, sizeEnd: 1.4, color: scale(DUST[surf], 0.9), alpha: 0.3, drag: 1.5, kind: LIT_KIND.Dust });
    }
  }

  function onWrecked(ctx: ClientContext, e: SimEventMap["vehicleWrecked"]): void {
    const def = VEHICLES.get(e.def);
    // The fire's light and the flash, never hidden.
    lights.push({ x: e.x, y: e.y, z: 2.5, color: [0, 0, 0], base: [9, 3.6, 0.9], radius: 22, shadows: true, priority: 7, age: 0, life: 1.6 });
    stamps.push({ x: e.x, y: e.y, z: 0, radius: def.hull.length * 0.62, rot: e.angle, kind: DECAL_KIND.Scorch, color: SCORCH, alpha: 0.95, seed: rand() });
    const me = ownSoldier(ctx.sim, ctx.localId);
    const d = me ? Math.hypot(me.x - e.x, me.y - e.y) : Math.hypot(ctx.camera.x - e.x, ctx.camera.y - e.y);
    ctx.camera.shake(0.35 + 0.65 * Math.max(0, 1 - d / 28));
    if (ctx.visibility.enabled && !ctx.visibility.canSee(e.x, e.y, 1.5)) return;
    const lit = ctx.lit;
    // A big ball of fire climbing over the grenade's blast: white-hot at its heart, orange tongues, a dark rolling cloud.
    const size = WRECK_FIREBALL.size * Math.min(1, def.explosion.radius / WRECK_FIREBALL.reach);
    fireballs.add(ctx.sim.map, e.x, e.y, 0.6, ctx.sim.map.groundAt(e.x, e.y), size, ctx.sim.state.time, rand());
    // Its smoke rolls up as the ball of fire cools into it (a moment later: fade in slowly).
    const smoke = budgeted(lit, 22, TIER.Normal);
    for (let i = 0; i < smoke; i++) {
      const a = range(0, TAU);
      lit.spawn({ x: e.x + Math.cos(a) * range(0, 1.5), y: e.y + Math.sin(a) * range(0, 1.5), z: range(1.5, 3.5), vx: Math.cos(a) * range(0.5, 2.5), vy: Math.sin(a) * range(0.5, 2.5), vz: range(2, 5.5), life: range(3.5, 6), size: range(0.8, 1.4), sizeEnd: range(3, 5), color: scale(SOOT, range(0.7, 1.3)), alpha: 0.62, drag: 1.1, kind: LIT_KIND.Smoke, fadeIn: range(0.7, 1.1) });
    }
    // Panels and parts flung out, some burning.
    const bits = budgeted(lit, 16, TIER.Normal);
    for (let i = 0; i < bits; i++) {
      const a = range(0, TAU);
      const v = range(3, 11);
      lit.spawn({ x: e.x, y: e.y, z: 1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: range(3, 10), life: range(6, 12), size: range(0.06, 0.16), color: scale([0.1, 0.09, 0.08], range(0.6, 1.4)), gravity: 9.8, drag: 0.15, kind: rand() < 0.5 ? LIT_KIND.Slab : LIT_KIND.Brick, walls: true, restitution: 0.25, friction: 0.5, slide: 6, angle: a, spin: range(-10, 10), fadeIn: 1e-4, fadeOut: 1.5 });
    }
    const embers = budgeted(ctx.glow, 40, TIER.Normal);
    for (let i = 0; i < embers; i++) {
      const a = range(0, TAU);
      const v = range(2, 10);
      ctx.glow.spawn({ x: e.x, y: e.y, z: 1.2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: range(2, 9), life: range(0.8, 2.2), size: range(0.02, 0.04), color: scale([4.2, 1.7, 0.45], range(0.6, 1.3)), kind: GLOW_KIND.Spark, stretch: 0.03, gravity: 9.8, drag: 0.8, walls: true, restitution: 0.3 });
    }
  }

  /** What a restart, or a new round, takes (client/round-clean.ts): the tyres' tracks, the wrecks' fires and their lights, the fireballs, the heat haze. */
  const clear = (): void => {
    tracks.clear();
    burning.clear();
    lights.length = 0;
    fireballs.clear();
    hazes.clear();
  };
  return {
    name: "vehicle-fx",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("vehicleHit", (e) => onHit(ctx, e)),
        ev.on("vehicleCrash", (e) => onCrash(ctx, e)),
        ev.on("vehicleWrecked", (e) => onWrecked(ctx, e)),
        // (A base-war vehicle unit down blows up as the vehicle it is drawn as: client/looks/unit-looks.ts.)
        ev.on("unitDown", (e) => {
          const v = UNIT_LOOKS.find(e.def)?.vehicle;
          if (v && VEHICLES.find(v.look)) onWrecked(ctx, { entityId: e.unitId, def: v.look, x: e.x, y: e.y, angle: e.angle, by: e.byId, source: e.source });
        }),
        ev.on("entityEnd", (e) => {
          tracks.delete(e.entityId);
          burning.delete(e.entityId);
          hazes.delete(e.entityId);
        }),
        ev.on("reset", clear),
      );
    },
    update(ctx, f) {
      const dt = f.dt;
      if (dt <= 0) return;
      for (const e of ctx.sim.world.all(VEHICLE)) {
        const look = VEHICLE_LOOKS.find(e.def);
        if (look) moving(ctx, e, look, dt);
      }
      for (const w of ctx.sim.world.all(WRECK)) wreck(ctx, w, dt);
      for (let i = lights.length - 1; i >= 0; i--) {
        const l = lights[i]!;
        l.age += dt;
        const k = Math.max(0, 1 - l.age / l.life) ** 2;
        l.color = [l.base[0] * k, l.base[1] * k, l.base[2] * k];
        if (l.age >= l.life) lights.splice(i, 1);
      }
    },
    draw(ctx, _f, out) {
      for (const s of stamps) out.decals.push(s);
      stamps.length = 0;
      const cam = ctx.camera.view();
      fires.begin();
      // The flames of burning engines and wrecks the local eye sees (the fog of war hides an enemy's engine).
      for (const e of ctx.sim.world.all(VEHICLE)) {
        if (e.state !== VEHICLE_STATE.Burning) continue;
        const t = tracks.get(e.id);
        if (!t || t.seen) hullFire(ctx, out, cam, e, 0);
      }
      for (const w of ctx.sim.world.all(WRECK)) {
        const fire = Math.max(0, 1 - w.age / VEHICLES.get(w.def).wreck.burn);
        if (fire > 0) hullFire(ctx, out, cam, w, fire);
      }
      if (fireballs.count > 0) fireballs.draw(out.entities, cam, ctx.sim.state.time, fireSeen(darkness(ctx.settings.timeOfDay)));
      for (const l of lights) out.lights.add(l);
      for (const [id, l] of burning) {
        const w = ctx.sim.world.get(id);
        if (!w) continue;
        l.x = w.x;
        l.y = w.y;
        out.lights.add(l);
      }
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}
