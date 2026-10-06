/**
 * What an area raises, as it is seen (the sim's `AreaDef.raises`, sim/areas/raise.ts: a hedge of thorn; how it looks
 * is its area look's `hedge`, a `HedgeLook` — an area without one raises bare tiles). The tiles themselves are the
 * scene's: solid, lit, shadowed, drawn in their wall material as they change (the sim's `tile`). This system is what
 * makes them grow instead of popping up, and stand as a thicket instead of a box:
 *
 * - **Growing** (a `tile` of the hedge's ring that stands taller than it did): from bare ground, earth thrown aside
 *   round it; at every step, leaves bursting up out of it.
 * - **Standing**: sprigs — canes and leaves — standing ragged out of each tile's top and its sides, each in its own
 *   place and stirring a little, so its outline is no straight edge.
 * - **Struck** (a tile of its ring that took a blow and stands): a few leaves shaken off it. **Cut down** (broken
 *   by blows): leaves and twigs flying. **Sinking** (its last seconds, or its strength going): leaves gone brown,
 *   falling.
 * - **Burning** (its area's strength falling: something hot beside it): flames along what still stands, embers
 *   going up, smoke, a light; burned away (`areaEnd` "burned"), a last gust of embers and ash off every tile.
 *
 * Sprigs and bursts are drawn where the local eye sees the tile, or for the side that grew it (the rule the other
 * effects keep). Cosmetic: its own RNG, nothing here is the sim's.
 */
import type { RGB } from "../../../core/math";
import { hash2, Rng } from "../../../core/rng";
import { ringTiles } from "../../../sim/areas/raise";
import { AREAS } from "../../../sim/content";
import type { SimEventMap } from "../../../sim/events";
import { WALL } from "../../../sim/map-types";
import type { DrawLists } from "../../frame-builder";
import { areaLookOf } from "../../looks/area-looks";
import type { HedgeLook } from "../../looks/types";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, PRIORITY, TIER, TimedLights } from "../effects-core";

const TAU = Math.PI * 2;
/** A sprig's leaf is drawn this wide (m); it stirs this far (rad) at this pace (rad/s). */
const SPRIG = { width: 0.035, stir: 0.22, pace: 1.7 } as const;
/** Flames a second off each standing tile of a hedge that burns, at its fiercest. */
const FLAMES = 9;

/** `c` × `k`. */
const scaled = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
/** From `a` to `b` by `t`. */
const mixed = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** A hedge standing: its area, whose it is, its ring's tiles and how tall each was last seen standing as the hedge's. */
interface Hedge {
  id: number;
  look: HedgeLook;
  owner: number;
  team: number;
  x: number;
  y: number;
  tiles: number[];
  heights: number[];
  /** The hit points each tile was last said to have (a blow that leaves it standing takes some). */
  hps: number[];
  /** Flames owed (fractions of one), and when its light was last lit (frame time). */
  owed: number;
  lit: number;
}

export function hedgeSystem(): ClientSystem {
  const rng = new Rng(0x7402_5eed);
  const lights = new TimedLights();
  const hedges = new Map<number, Hedge>();
  const offs: (() => void)[] = [];
  let time = 0;

  /** Does the local eye see tile (tx, ty) of hedge `h` (its side always does)? */
  const seen = (ctx: ClientContext, h: Hedge, tx: number, ty: number, z: number): boolean => seenByEye(ctx, h.owner, h.team, tx + 0.5, ty + 0.5, z);

  /** Leaves (and, `twigs`, bits of cane) thrown off tile (tx, ty) from `z0` up to `z1`: `n` of them, in `color`. */
  function leaves(ctx: ClientContext, L: HedgeLook, tx: number, ty: number, z0: number, z1: number, n: number, color: RGB, speed: number, twigs: boolean): void {
    const count = budgeted(ctx.lit, n, TIER.Cosmetic);
    for (let i = 0; i < count; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(0.3, 1) * speed;
      const twig = twigs && i % 3 === 0;
      ctx.lit.spawn({
        x: tx + rng.range(0.1, 0.9),
        y: ty + rng.range(0.1, 0.9),
        z: rng.range(z0, z1),
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        vz: rng.range(0.5, 1.6) * speed,
        life: rng.range(1.4, 3),
        size: twig ? rng.range(0.012, 0.018) : rng.range(0.016, 0.03),
        color: scaled(twig ? L.cane : color, rng.range(0.75, 1.2)),
        gravity: twig ? 9.8 : 3.2,
        drag: twig ? 0.6 : 2.4,
        kind: LIT_KIND.Slab,
        stretch: twig ? rng.range(3, 5) : rng.range(1.2, 2.2),
        walls: true,
        restitution: 0.15,
        slide: 10,
        angle: rng.range(0, TAU),
        spin: rng.range(-9, 9),
        fadeIn: 1e-4,
        fadeOut: 0.7,
      });
    }
  }

  /** Tile `k` of hedge `h` stands at `now` m where it stood at `was`: what that looks like. */
  function changed(ctx: ClientContext, h: Hedge, k: number, was: number, now: number, broke: boolean): void {
    const w = ctx.sim.map.w;
    const i = h.tiles[k]!;
    const tx = i % w;
    const ty = (i - tx) / w;
    if (!seen(ctx, h, tx, ty, Math.max(was, now))) return;
    const L = h.look;
    if (now > was) {
      // Out of bare ground: the earth it breaks thrown aside.
      if (was <= 0) {
        const puffs = budgeted(ctx.lit, 4, TIER.Cosmetic);
        for (let j = 0; j < puffs; j++) {
          const a = rng.range(0, TAU);
          ctx.lit.spawn({ x: tx + 0.5 + Math.cos(a) * 0.45, y: ty + 0.5 + Math.sin(a) * 0.45, z: 0.06, vx: Math.cos(a) * rng.range(0.3, 0.9), vy: Math.sin(a) * rng.range(0.3, 0.9), vz: rng.range(0.2, 0.6), life: rng.range(0.6, 1.1), size: 0.1, sizeEnd: rng.range(0.35, 0.55), color: L.earth, alpha: 0.3, drag: 2.6, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.03 });
        }
      }
      leaves(ctx, L, tx, ty, was, now + 0.15, L.burst, L.leaf, 1.6, false);
      return;
    }
    if (broke) leaves(ctx, L, tx, ty, 0.1, was, L.cut, L.leaf, 3.2, true);
    else leaves(ctx, L, tx, ty, now, was, Math.ceil(L.burst * 0.7), L.dead, 0.7, false);
  }

  /** The hedge is gone at once — burned away, or put out by a newer one —: what still stood goes up in embers and ash, or falls. */
  function gone(ctx: ClientContext, h: Hedge, burned: boolean): void {
    const w = ctx.sim.map.w;
    const L = h.look;
    for (let k = 0; k < h.tiles.length; k++) {
      const z = h.heights[k]!;
      if (z <= 0) continue;
      const i = h.tiles[k]!;
      const tx = i % w;
      const ty = (i - tx) / w;
      if (!seen(ctx, h, tx, ty, z)) continue;
      if (!burned) {
        leaves(ctx, L, tx, ty, 0.05, z, L.burst, L.dead, 0.8, true);
        continue;
      }
      leaves(ctx, L, tx, ty, 0.05, z + 0.2, Math.ceil(L.burst * 0.6), [0.03, 0.028, 0.026], 1.2, true);
      const embers = budgeted(ctx.glow, 7, TIER.Cosmetic);
      for (let j = 0; j < embers; j++) {
        const life = rng.range(0.6, 1.4);
        ctx.glow.spawn({ x: tx + rng.range(0.1, 0.9), y: ty + rng.range(0.1, 0.9), z: rng.range(0.1, z), vx: rng.range(-0.4, 0.4), vy: rng.range(-0.4, 0.4), vz: rng.range(0.8, 2.4), life, size: rng.range(0.014, 0.026), color: scaled(L.light, rng.range(0.8, 1.6)), kind: GLOW_KIND.Spark, stretch: 0.04, swirl: 2.4, fadeIn: 1e-3, fadeOut: life * 0.6 });
      }
      ctx.lit.spawn({ x: tx + 0.5, y: ty + 0.5, z: z * 0.6, vz: 0.7, life: rng.range(1.2, 1.9), size: 0.4, sizeEnd: 1.0, color: [0.05, 0.047, 0.044], alpha: 0.34, drag: 1.2, kind: LIT_KIND.Smoke, fadeIn: 0.08 });
    }
  }

  /** A hedge whose strength is going burns: flames along what stands, embers, and a light, by how fast it goes. */
  function burn(ctx: ClientContext, h: Hedge, strength: number, dt: number): void {
    const L = h.look;
    const w = ctx.sim.map.w;
    const fierce = Math.min(1, (1 - strength) * 2.5 + 0.35);
    if (time - h.lit > 0.12) {
      h.lit = time;
      lights.add({ x: h.x, y: h.y, z: 1.1, color: scaled(L.light, 0.6 + 0.4 * fierce), radius: L.reach, shadows: false, priority: PRIORITY.embers, life: 0.3, hold: 0.5 });
    }
    h.owed += FLAMES * fierce * dt * h.tiles.length;
    for (let n = budgeted(ctx.lit, Math.floor(h.owed), TIER.Normal); h.owed >= 1; h.owed--) {
      if (n-- <= 0) continue;
      const k = rng.int(0, h.tiles.length);
      const z = h.heights[k]!;
      if (z <= 0) continue;
      const i = h.tiles[k]!;
      const tx = i % w;
      const ty = (i - tx) / w;
      if (!seen(ctx, h, tx, ty, z)) continue;
      const life = rng.range(0.3, 0.55);
      // (A lit fire: its red is its brightness, its alpha its heat.)
      ctx.lit.spawn({ x: tx + rng.range(0.05, 0.95), y: ty + rng.range(0.05, 0.95), z: z * rng.range(0.5, 1.05), vx: rng.range(-0.2, 0.2), vy: rng.range(-0.2, 0.2), vz: rng.range(0.9, 1.9), life, size: rng.range(0.22, 0.4), sizeEnd: 0.08, color: [L.flame * rng.range(0.8, 1.2), 0, 0], alpha: rng.range(0.55, 0.9), kind: LIT_KIND.Fire, fadeIn: life * 0.15, fadeOut: life * 0.5 });
    }
  }

  /** The sprigs of tile (tx, ty), `z` tall: each in its own place round its top and down its sides, stirring. */
  function sprigs(ctx: ClientContext, h: Hedge, tx: number, ty: number, z: number, dying: number): void {
    const L = h.look;
    const full = Math.min(1, z / 0.5);
    for (let j = 0; j < L.sprigs; j++) {
      const r1 = hash2(tx * 7 + j * 13, ty * 11 + j * 5);
      const r2 = hash2(ty * 3 + j * 17, tx * 19 + j);
      const a = ((j + r1) / L.sprigs) * TAU;
      // Alternately out of its top's rim, and out of its sides lower down.
      const side = j % 2 === 1;
      const out = side ? 0.5 : 0.3 + 0.16 * r2;
      const stir = Math.sin(time * SPRIG.pace * (0.7 + 0.6 * r2) + r1 * TAU) * SPRIG.stir;
      const dir = a + (r2 - 0.5) * 0.9 + stir;
      // A cane is thinner and longer than a leaf; either is a blade `len` m long (a slab's stretch is its extra
      // length, in units of its size).
      const cane = j % 3 === 0;
      const width = SPRIG.width * (cane ? 0.55 : 0.8 + 0.5 * r2);
      const len = L.sprig * (cane ? 1.15 : 0.6 + 0.7 * r1) * full;
      ctx.lit.emit({
        x: tx + 0.5 + Math.cos(a) * out,
        y: ty + 0.5 + Math.sin(a) * out,
        z: side ? z * (0.35 + 0.5 * r2) : z + 0.03,
        size: width,
        color: cane ? L.cane : mixed(scaled(L.leaf, 0.7 + 0.6 * r2), L.dead, dying),
        alpha: 1,
        kind: LIT_KIND.Slab,
        dirX: Math.cos(dir),
        dirY: Math.sin(dir),
        stretch: Math.max(0, len / width - 1),
        seed: r1,
      });
    }
  }

  function clear(): void {
    lights.clear();
    hedges.clear();
  }

  /** A hedge's ring changed: `e` is one of its tiles' new layers. */
  function onTile(ctx: ClientContext, e: SimEventMap["tile"]): void {
    if (hedges.size === 0) return;
    const i = ctx.sim.map.index(e.tx, e.ty);
    const now = e.wall === WALL.hedge && e.height > 0 ? e.height : 0;
    for (const h of hedges.values()) {
      const k = h.tiles.indexOf(i);
      if (k < 0) continue;
      const was = h.heights[k]!;
      const hp = h.hps[k]!;
      h.hps[k] = e.hp;
      if (Math.abs(now - was) < 1e-4) {
        // Struck, and standing: leaves shaken off it.
        if (now > 0 && e.hp < hp && seen(ctx, h, e.tx, e.ty, now)) leaves(ctx, h.look, e.tx, e.ty, now * 0.4, now, Math.ceil(h.look.burst / 2), h.look.leaf, 2.2, true);
        continue;
      }
      h.heights[k] = now;
      changed(ctx, h, k, was, now, e.broke);
    }
  }

  return {
    name: "hedges",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("area", (e) => {
          const L = areaLookOf(e.def).hedge;
          const raises = AREAS.find(e.def)?.raises;
          if (!L || !raises) return;
          const tiles = ringTiles(ctx.sim, { originX: e.x, originY: e.y }, raises).slice();
          hedges.set(e.areaId, { id: e.areaId, look: L, owner: e.owner, team: ctx.sim.soldier(e.owner)?.team ?? -1, x: e.x, y: e.y, tiles, heights: tiles.map(() => 0), hps: tiles.map(() => 0), owed: 0, lit: -1 });
        }),
        ev.on("tile", (e) => onTile(ctx, e)),
        ev.on("areaEnd", (e) => {
          const h = hedges.get(e.areaId);
          if (!h) return;
          hedges.delete(e.areaId);
          if (e.reason !== "expired") gone(ctx, h, e.reason === "burned");
        }),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      time = frame.time;
      lights.update(frame.dt);
      if (frame.dt <= 0 || hedges.size === 0) return;
      for (const e of ctx.sim.state.entities) {
        const h = hedges.get(e.id);
        const strength = h ? (e as { strength?: number }).strength : undefined;
        if (h && strength !== undefined && strength < 1) burn(ctx, h, strength, frame.dt);
      }
    },
    draw(ctx: ClientContext, _frame: FrameInfo, out: DrawLists) {
      lights.draw(out.lights);
      if (hedges.size === 0) return;
      const w = ctx.sim.map.w;
      for (const h of hedges.values()) {
        // (Its leaves go brown as it burns.)
        const area = ctx.sim.state.entities.find((e) => e.id === h.id) as { strength?: number } | undefined;
        const dying = 1 - Math.min(1, Math.max(0, area?.strength ?? 1));
        for (let k = 0; k < h.tiles.length; k++) {
          const z = h.heights[k]!;
          if (z <= 0.05) continue;
          const i = h.tiles[k]!;
          const tx = i % w;
          const ty = (i - tx) / w;
          if (seen(ctx, h, tx, ty, z)) sprigs(ctx, h, tx, ty, z, dying);
        }
      }
    },
    // A new round takes the same (client/round-clean.ts).
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      clear();
    },
  };
}
