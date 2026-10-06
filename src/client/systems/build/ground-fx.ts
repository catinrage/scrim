/**
 * What the walls-and-ground buildings show round them (Buildings, batch 3; their bodies are the renderers' and the
 * level's own tiles, their break-ups the buildings' common effects: client/systems/build/fx.ts) — by what each says
 * of itself (the sim's `building` event, by `what`; no building is named here):
 *
 *  - **a plan staked out** ("staked"): a puff of dust where the stakes go in;
 *  - **a tile going up** (`tile`, a raised tile of a building's): dust shaken off its top as each course is laid, of
 *    what it is made of;
 *  - **a gate** ("open", "shut"): rust and dust shaken down its posts as the leaves start; a shower of sparks off the
 *    track and a slap of dust at its foot as they slam home;
 *  - **wire** ("snag"): whoever it catches loses a fleck of blood and a tatter of cloth, and the coil shivers — a
 *    glint running along it;
 *  - **a ladder** ("climbed", "climbed-down"): dust off the deck's planks, dust at the foot;
 *  - **the pads** ("charging", "sent", "received", "jammed"): motes drawn in and up over the entrance while it counts;
 *    the flash, the ring and the rush of sparks as it sends — out of the floor at the exit; a sputter when there is
 *    no room at the far end.
 *
 * An enemy's the eye cannot see shows nothing (the effects' rule, effects-core.ts `hidden`); a pad's flash is light,
 * and light is never hidden.
 */
import type { RGB } from "../../../core/math";
import { BUILDING, buildings } from "../../../sim/build/building";
import { inBox } from "../../../sim/build/geometry";
import type { BuildingDef, BuildingEntity, PadWork } from "../../../sim/build/types";
import { BUILDINGS } from "../../../sim/content";
import type { SimEventMap } from "../../../sim/events";
import { BUILDING_LOOKS } from "../../looks/buildings";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import type { ClientContext, ClientSystem } from "../../system";
import { FxEnv, PRIORITY, TIER } from "../effects-core";
import { BLOOD, CHIPS, DUST, SPARK, scale } from "../effects-palette";
import type { Known } from "../../../sim/known";

const TAU = Math.PI * 2;
/** What each look's surface sheds as dust and chips (the effects' surfaces). */
const SHED = { metal: "metal", wood: "wood", canvas: "cloth", sand: "sand", concrete: "stone" } as const;
/** A pad's light by its role (HDR): the entrance's blue, the exit's orange — the colours of a pair's two ends. */
const PAD_LIGHT: Readonly<Record<PadWork["role"], RGB>> = { in: [0.5, 1.6, 4.2], out: [4.2, 1.5, 0.3] };
/** A pad's flash: its reach (m) and life (s); the column of motes: how tall (m). */
const JUMP = { radius: 7.5, life: 0.22, tall: 2.1 } as const;

export function groundFxSystem(): ClientSystem {
  let fx: FxEnv | null = null;
  let offs: (() => void)[] = [];
  /** The pads counting now, by entity: the rider's id (their motes are spawned every frame they count). */
  const counting = new Map<number, number>();
  const owed = new Map<number, number>();

  const range = (a: number, b: number): number => fx!.rng.range(a, b);

  /** `puffs` of dust of colour `color` round (x, y) at height `z`, drifting out at `speed`. */
  function dust(ctx: ClientContext, x: number, y: number, z: number, color: RGB, puffs: number, speed: number, spread = 0.5): void {
    const n = fx!.budget(ctx.lit, puffs, TIER.Cosmetic);
    for (let i = 0; i < n; i++) {
      const a = range(0, TAU);
      const d = range(0, spread);
      ctx.lit.spawn({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, z: z + range(0, 0.15), vx: Math.cos(a) * range(0.3, 1) * speed, vy: Math.sin(a) * range(0.3, 1) * speed, vz: range(0.1, 0.45), life: range(0.8, 1.5), size: range(0.1, 0.18), sizeEnd: range(0.4, 0.7), color: scale(color, range(0.8, 1.05)), alpha: 0.36, drag: 2.4, kind: LIT_KIND.Dust, fadeIn: 0.04, fadeOut: 0.7 });
    }
  }

  /** `n` sparks from (x, y, z), thrown round `angle` within `arc`, at up to `v` m/s. */
  function sparks(ctx: ClientContext, x: number, y: number, z: number, n: number, angle: number, arc: number, v: number, color: RGB = SPARK): void {
    const k = fx!.budget(ctx.glow, n, TIER.Normal);
    for (let i = 0; i < k; i++) {
      const a = angle + range(-arc, arc);
      const s = range(0.3, 1) * v;
      ctx.glow.spawn({ x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: range(-0.5, 2.2), life: range(0.15, 0.45), size: range(0.014, 0.028), color: scale(color, range(0.7, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.03, gravity: 9.8, drag: 1.4, bounce: true, restitution: 0.3 });
    }
  }

  /** A gate's leaves start to slide, or slam home: at each of its posts (either side of the doorway, along the wall). */
  function gate(ctx: ClientContext, e: SimEventMap["building"], shut: boolean): void {
    const c = Math.cos(e.angle + Math.PI / 2);
    const s = Math.sin(e.angle + Math.PI / 2);
    const floor = DUST[ctx.sim.map.floorSurface(Math.floor(e.x), Math.floor(e.y))];
    for (const side of [-1, 1]) {
      const x = e.x + c * side * 0.5;
      const y = e.y + s * side * 0.5;
      // Rust shaken off the track; home, the leaves strike sparks where they meet and slap the dust at their foot.
      dust(ctx, x, y, 2.3, [0.32, 0.2, 0.12], shut ? 3 : 4, 0.4, 0.2);
      if (shut) dust(ctx, x, y, 0.05, floor, 3, 1.1, 0.25);
    }
    if (shut) sparks(ctx, e.x, e.y, 2.25, 12, range(0, TAU), Math.PI, 3.2);
  }

  /** Wire catches soldier `id`: blood, a tatter of cloth, the coil's shiver. */
  function snag(ctx: ClientContext, e: SimEventMap["building"]): void {
    const s = ctx.sim.soldier(e.by);
    if (!s || fx!.hiddenSoldier(s, s.x, s.y)) return;
    const back = Math.atan2(-s.vy, -s.vx);
    const drops = fx!.budget(ctx.lit, 5, TIER.Normal);
    for (let i = 0; i < drops; i++) {
      const a = back + range(-1.2, 1.2);
      ctx.lit.spawn({ x: s.x, y: s.y, z: range(0.25, 0.85), vx: Math.cos(a) * range(0.4, 1.8), vy: Math.sin(a) * range(0.4, 1.8), vz: range(0.3, 1.5), life: 1.2, size: range(0.02, 0.035), color: scale(BLOOD, range(0.8, 1.2)), gravity: 9.8, drag: 0.6, kind: LIT_KIND.Droplet, stamp: true });
    }
    const cloth = fx!.budget(ctx.lit, 2, TIER.Cosmetic);
    for (let i = 0; i < cloth; i++) {
      const a = back + range(-1.4, 1.4);
      ctx.lit.spawn({ x: s.x, y: s.y, z: range(0.4, 0.9), vx: Math.cos(a) * range(0.3, 1.1), vy: Math.sin(a) * range(0.3, 1.1), vz: range(0.5, 1.4), life: range(1.4, 2.2), size: range(0.03, 0.05), color: scale(CHIPS.cloth, range(0.6, 1)), gravity: 3, drag: 2.2, kind: LIT_KIND.Slab, bounce: true, restitution: 0.1, friction: 0.4, angle: a, spin: range(-8, 8), fadeIn: 1e-4, fadeOut: 0.7 });
    }
    // The coil shivers: glints along it, either way from where it was pulled.
    const c = Math.cos(e.angle);
    const n = Math.sin(e.angle);
    const glints = fx!.budget(ctx.glow, 6, TIER.Cosmetic);
    for (let i = 0; i < glints; i++) {
      const along = range(-0.5, 0.5);
      ctx.glow.spawn({ x: e.x + c * along, y: e.y + n * along, z: range(0.2, 0.85), vx: c * range(-0.4, 0.4), vy: n * range(-0.4, 0.4), life: range(0.08, 0.2), size: range(0.012, 0.022), color: [1.6, 1.7, 1.9], kind: GLOW_KIND.Star, fadeIn: 1e-3, fadeOut: 0.08 });
    }
  }

  /** The motes a counting entrance draws in and up over itself: `rate` a second. */
  function motes(ctx: ClientContext, e: Readonly<Known<BuildingEntity>>, color: RGB, dt: number, full: number): void {
    const t = (owed.get(e.id) ?? 0) + (14 + 30 * full) * dt;
    const n = fx!.budget(ctx.glow, Math.floor(t), TIER.Cosmetic);
    owed.set(e.id, t - Math.floor(t));
    for (let i = 0; i < n; i++) {
      const a = range(0, TAU);
      const r = range(0.32, 0.5);
      const life = range(0.45, 0.8);
      ctx.glow.spawn({ x: e.x + Math.cos(a) * r, y: e.y + Math.sin(a) * r, z: 0.12, vx: -Math.cos(a) * (r / life) * 0.8, vy: -Math.sin(a) * (r / life) * 0.8, vz: range(0.9, 2.2) * (0.5 + full), life, size: range(0.018, 0.034), sizeEnd: 0.008, color: scale(color, range(0.5, 1) * (0.5 + 0.7 * full)), kind: GLOW_KIND.Spark, stretch: 0.05, swirl: 5, fadeIn: life * 0.2, fadeOut: life * 0.4 });
    }
  }

  /** A pad's flash at (x, y): its light, a ring on the floor, a rush of sparks up (`up` 1) or out of the floor and away (−1 for the far end). */
  function flash(ctx: ClientContext, x: number, y: number, color: RGB, arriving: boolean, shown: boolean): void {
    fx!.lights.add({ x, y, z: 1, color: scale(color, 1.2), radius: JUMP.radius, shadows: true, priority: PRIORITY.muzzle, life: JUMP.life, hold: 0.3 });
    if (!shown) return;
    ctx.glow.spawn({ x, y, z: 0.12, life: 0.34, size: arriving ? 0.2 : 0.9, sizeEnd: arriving ? 1.5 : 0.1, color: scale(color, 1.1), kind: GLOW_KIND.Ring, fadeIn: 1e-3, fadeOut: 0.22 });
    ctx.glow.spawn({ x, y, z: 1, life: 0.16, size: 0.9, sizeEnd: 1.8, color: scale(color, 0.9), kind: GLOW_KIND.Glow, fadeIn: 1e-3, fadeOut: 0.14 });
    const n = fx!.budget(ctx.glow, 34, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = range(0, TAU);
      const r = range(0.05, 0.42);
      const out = arriving ? range(1.2, 4) : range(0.1, 0.6);
      const life = range(0.25, 0.6);
      ctx.glow.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: arriving ? range(0.1, JUMP.tall) : 0.15, vx: Math.cos(a) * out, vy: Math.sin(a) * out, vz: arriving ? range(-0.5, 1.5) : range(2.5, 7), life, size: range(0.016, 0.032), color: scale(color, range(0.6, 1.2)), kind: GLOW_KIND.Spark, stretch: arriving ? 0.04 : 0.16, drag: arriving ? 2.5 : 0.6, fadeIn: 1e-3, fadeOut: life * 0.6 });
    }
  }

  function onBuilding(ctx: ClientContext, e: SimEventMap["building"]): void {
    const def = BUILDINGS.find(e.def);
    const look = BUILDING_LOOKS.find(e.def);
    if (!def || !look) return;
    const thing = ctx.sim.world.get(e.entityId);
    const side = thing ? fx!.ownerOf(thing) : null;
    const pad = def.works.find((w): w is PadWork => w.kind === "pad");
    // A pad's flash is light: its ring and sparks are hidden with the pad, the light never.
    if (pad && (e.what === "sent" || e.what === "received")) {
      counting.delete(e.entityId);
      fx!.count(`ground:${e.what}`);
      flash(ctx, e.x, e.y, PAD_LIGHT[pad.role], e.what === "received", !fx!.hidden(side, e.x, e.y, 0.5));
      return;
    }
    if (fx!.hidden(side, e.x, e.y, 0.6)) return;
    fx!.count(`ground:${e.what}`);
    const floor = DUST[ctx.sim.map.floorSurface(Math.floor(e.x), Math.floor(e.y))];
    switch (e.what) {
      case "staked":
        dust(ctx, e.x, e.y, 0.02, floor, 4, 0.5, 0.5);
        return;
      case "open":
        gate(ctx, e, false);
        return;
      case "shut":
        gate(ctx, e, true);
        return;
      case "snag":
        snag(ctx, e);
        return;
      case "climbed": {
        const s = ctx.sim.soldier(e.by);
        if (s) dust(ctx, s.x, s.y, s.lift + 0.02, CHIPS.wood, 3, 0.5, 0.2);
        return;
      }
      case "climbed-down": {
        const s = ctx.sim.soldier(e.by);
        if (s) dust(ctx, s.x, s.y, 0.02, floor, 5, 0.9, 0.2);
        return;
      }
      case "charging":
        if (pad) counting.set(e.entityId, e.by);
        return;
      case "jammed":
        counting.delete(e.entityId);
        sparks(ctx, e.x, e.y, 0.2, 16, range(0, TAU), Math.PI, 2.6, [4.5, 2.2, 0.5]);
        return;
      default:
    }
  }

  /** The site going up whose box holds tile (tx, ty)'s middle: whose tile it is. */
  function siteOver(ctx: ClientContext, tx: number, ty: number): Known<BuildingEntity> | undefined {
    for (const b of buildings(ctx.sim)) if (b.progress < 1 && inBox(BUILDINGS.get(b.def), b, tx + 0.5, ty + 0.5)) return b;
    return undefined;
  }

  /** A tile of a building's went up a course: dust off its top, of what it is made of. */
  function onTile(ctx: ClientContext, e: SimEventMap["tile"]): void {
    if (e.height <= 0 || e.broke) return;
    // (Whose a raised tile is is the server's bookkeeping: a client reads it off the site whose box holds the tile.)
    const b = siteOver(ctx, e.tx, e.ty);
    if (!b) return;
    const look = BUILDING_LOOKS.find(b.def);
    if (!look || fx!.hidden(fx!.ownerOf(b), b.x, b.y, e.height)) return;
    dust(ctx, e.tx + 0.5, e.ty + 0.5, e.height, DUST[SHED[look.surface]], 2, 0.5, 0.45);
  }

  /** The pads that count: are they counting still (the sim's state says), and for whom? */
  function stillCounting(ctx: ClientContext, id: number, rider: number): { e: Known<BuildingEntity>; def: BuildingDef; pad: PadWork; full: number } | null {
    const e = ctx.sim.world.get(id) as Known<BuildingEntity> | undefined;
    if (!e || e.kind !== BUILDING.id) return null;
    const def = BUILDINGS.get(e.def);
    const i = def.works.findIndex((w) => w.kind === "pad");
    const pad = def.works[i] as PadWork | undefined;
    const st = e.work[i] as { rider?: number; dwell?: number } | undefined;
    if (!pad || !st || st.rider !== rider) return null;
    return { e, def, pad, full: Math.min(1, (st.dwell ?? 0) / pad.dwell) };
  }

  /** What a restart, or a new round, takes (client/round-clean.ts): the lights, the marks waiting, what is counted and owed. */
  const clear = (): void => {
    fx?.reset();
    counting.clear();
    owed.clear();
  };
  return {
    name: "build-ground-fx",
    attach(ctx) {
      fx = new FxEnv(ctx);
      const ev = ctx.sim.events;
      offs = [
        ev.on("building", (e) => onBuilding(ctx, e)),
        ev.on("tile", (e) => onTile(ctx, e)),
        ev.on("entityEnd", (e) => {
          counting.delete(e.entityId);
          owed.delete(e.entityId);
        }),
        ev.on("reset", clear),
      ];
    },
    update(ctx, frame) {
      const dt = frame.dt;
      if (!fx || dt <= 0) return;
      fx.update(dt);
      for (const [id, rider] of counting) {
        const c = stillCounting(ctx, id, rider);
        if (!c) {
          counting.delete(id);
          continue;
        }
        if (fx.hidden(fx.ownerOf(c.e), c.e.x, c.e.y, 0.5)) continue;
        // In its side's colour where the pad's own light is not enough to tell them apart: the entrance's blue.
        motes(ctx, c.e, PAD_LIGHT[c.pad.role], dt, c.full);
      }
    },
    draw(_ctx, _frame, out) {
      if (!fx) return;
      fx.lights.draw(out.lights);
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs = [];
      counting.clear();
      owed.clear();
      fx = null;
    },
  };
}
