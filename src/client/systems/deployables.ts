/**
 * What the deployables show round them (ROADMAP Phase 5; their bodies are
 * the renderers': client/renderers/mine.ts, the projectile renderer's
 * satchels): the dust a soldier digs up planting a mine and the puff as it
 * goes down, its LED's blink and glint as it arms, a bounding charge's pop
 * out of the dirt, sparks where a round strikes one, a satchel's LED
 * blinking where it waits — and what the stock blast (effects-blasts.ts)
 * leaves out of the bigger and stranger ones (client/systems/
 * deployables-blasts.ts): a claymore's fan, an air burst's fragments, the
 * column of an AT mine or a satchel. An enemy's the eye cannot see (or, for
 * a hidden mine, whose team does not know it) shows nothing.
 *
 * Debug (`__scrim.ext.deployables`, for scenarios): `plant(def, x, y, o)` puts
 * a mine down as its factory does (armed unless `o.arming`), `wall(def, x, y,
 * aim, o)` sticks one on the wall that way, `list()` reads them, `stats()`
 * counts what was shown.
 */
import { MINES } from "../../sim/content";
import { MINE, type MineEntity } from "../../sim/deployables/mine";
import { knows } from "../../sim/deployables/spotting";
import { deployRefusal, deploySpot } from "../../sim/items/deploy";
import { held, heldDef } from "../../sim/items/inventory";
import { PROJECTILE } from "../../sim/projectiles/projectile";
import { cueBody } from "../rig/cues";
import { DRAW_SCALE, toBody } from "../rig/space";
import { PROJECTILES } from "../../sim/content";
import type { SimEventMap } from "../../sim/events";
import { friendly } from "../../sim/teams/teams";
import { debugOp, registerDebug, type Answered } from "../debug-ext";
import { lookOf } from "../looks";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import { darkness } from "../sky";
import type { ClientContext, ClientSystem } from "../system";
import { deployableBlast } from "./deployables-blasts";
import { FxEnv, TIER } from "./effects-core";
import { CHIPS, DUST, scale } from "./effects-palette";
import type { Known } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** Dust while planting: puffs every `every` s at the spot. */
const DIG = { every: 0.11, puffs: 2, clods: 1 } as const;
/** A resting satchel's LED: a blink every `every` s, `on` s long; its glow (HDR) and size (m). */
const SATCHEL_LED = { every: 1.1, on: 0.14, color: [4, 0.25, 0.1] as const, size: 0.035, up: 0.16 } as const;

export interface DeployableStats {
  dig: number;
  planted: number;
  armed: number;
  pops: number;
  hits: number;
  blasts: number;
}

const led: FrameParticle = { x: 0, y: 0, z: 0, size: SATCHEL_LED.size, color: SATCHEL_LED.color, alpha: 1, kind: GLOW_KIND.Glow };
const side = { id: -1, team: -1 };

export function deployablesSystem(): ClientSystem {
  let fx: FxEnv | null = null;
  const stats: DeployableStats = { dig: 0, planted: 0, armed: 0, pops: 0, hits: 0, blasts: 0 };
  /** Seconds to the next dust puff, per soldier planting. */
  const digging = new Map<number, number>();
  const offs: (() => void)[] = [];
  /** What a restart, or a new round, takes (client/round-clean.ts): the lights, the marks waiting, the digging. */
  const clear = (): void => {
    fx?.reset();
    digging.clear();
  };
  return {
    name: "deployables",
    attach(ctx) {
      const env = new FxEnv(ctx);
      fx = env;
      const ev = ctx.sim.events;
      offs.push(
        ev.on("deploy", (e) => onDeploy(env, e, stats)),
        ev.on("mineArmed", (e) => onArmed(env, e, stats)),
        ev.on("mineTrip", (e) => onTrip(env, e, stats)),
        ev.on("mineHit", (e) => onHit(env, e, stats)),
        ev.on("explode", (e) => {
          if (deployableBlast(env, e)) stats.blasts++;
        }),
        ev.on("reset", clear),
      );
      registerDebug("deployables", debugApi(ctx, stats));
    },
    update(ctx, frame) {
      if (!fx) return;
      fx.update(frame.dt);
      fx.dark = darkness(ctx.settings.timeOfDay);
      if (frame.dt > 0) dig(fx, frame.dt, digging, stats);
    },
    draw(ctx, frame, out) {
      if (!fx) return;
      fx.lights.draw(out.lights);
      fx.shocks.draw(out.shocks);
      fx.decals.flush(out.decals);
      satchelLeds(ctx, frame.time);
      marker(ctx, frame.time);
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      fx = null;
    },
  };
}

/** Is mine `id` shown to the local player (its own side's; else seen, and a hidden one known to its team)? */
function shown(ctx: ClientContext, m: Known<MineEntity> | undefined, x: number, y: number, z: number): boolean {
  if (!m) return true;
  const me = ownSoldier(ctx.sim, ctx.localId);
  side.id = m.owner;
  side.team = m.team;
  if (!me || friendly(ctx.sim.state, me, side)) return true;
  if (MINES.get(m.def).hidden && !knows(m, me.team)) return false;
  return !ctx.visibility.enabled || ctx.visibility.canSee(x, y, z);
}

const mineOf = (ctx: ClientContext, id: number): Known<MineEntity> | undefined => {
  const e = ctx.sim.world.get(id);
  return e?.kind === MINE.id ? (e as Known<MineEntity>) : undefined;
};

/** Planting: dust kicked up where it goes, as long as the channel runs (not what its look lays down clean: `deploy.dust` false). */
function dig(fx: FxEnv, dt: number, digging: Map<number, number>, stats: DeployableStats): void {
  const ctx = fx.ctx;
  for (const s of ctx.sim.state.soldiers) {
    const def = s.alive && s.busy?.what === "deploy" ? heldDef(s) : undefined;
    const fire = def && lookOf(def.id)?.deploy?.dust !== false ? def.fire : undefined;
    if (fire?.kind !== "deploy") {
      digging.delete(s.id);
      continue;
    }
    const next = (digging.get(s.id) ?? 0) - dt;
    if (next > 0) {
      digging.set(s.id, next);
      continue;
    }
    digging.set(s.id, DIG.every);
    const at = deploySpot(ctx.sim, s, fire);
    if (!at || fx.hidden(fx.sideOf(s.id), at.x, at.y, at.z)) continue;
    stats.dig++;
    puffs(fx, at.x, at.y, at.z, DIG.puffs, DIG.clods, 0.5);
  }
}

/** Dust (and a few clods) off the floor at (x, y), `z` up; on a wall's foot, plaster dust. */
function puffs(fx: FxEnv, x: number, y: number, z: number, n: number, clods: number, v: number): void {
  const { ctx, rng } = fx;
  const surf = ctx.sim.map.floorSurface(Math.floor(x), Math.floor(y));
  const k = fx.budget(ctx.lit, n, TIER.Cosmetic);
  for (let i = 0; i < k; i++) {
    const a = rng.range(0, Math.PI * 2);
    const s = rng.range(0.2, 1) * v;
    ctx.lit.spawn({ x: x + Math.cos(a) * 0.05, y: y + Math.sin(a) * 0.05, z: z + 0.03, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: rng.range(0.15, 0.5), life: rng.range(0.8, 1.4), size: rng.range(0.08, 0.13), sizeEnd: rng.range(0.28, 0.45), color: scale(DUST[surf], rng.range(0.8, 1.05)), alpha: 0.6, drag: 2.4, kind: LIT_KIND.Dust, fadeIn: 0.05, fadeOut: 0.7 });
  }
  const c = fx.budget(ctx.lit, clods, TIER.Cosmetic);
  for (let i = 0; i < c; i++) {
    const a = rng.range(0, Math.PI * 2);
    const s = rng.range(0.4, 1.2) * v;
    ctx.lit.spawn({ x, y, z: z + 0.04, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: rng.range(0.6, 1.5), life: rng.range(1.2, 2), size: rng.range(0.012, 0.022), color: scale(CHIPS[surf], rng.range(0.5, 0.8)), gravity: 9.8, drag: 0.4, kind: LIT_KIND.Chunk, bounce: true, restitution: 0.25, friction: 0.5, fadeIn: 1e-4, fadeOut: 0.6 });
  }
}

/** It went down: a last puff of dust (the dirt patted over it); or a charge pressed flat onto a surface (hands reach cue). */
function onDeploy(fx: FxEnv, e: SimEventMap["deploy"], stats: DeployableStats): void {
  if (e.kind === PROJECTILE.id) {
    cueBody(e.soldierId, { style: "stick", at: fx.ctx.sim.state.time, x: toBody(e.x), y: toBody(e.y), z: e.z / DRAW_SCALE.z });
    stats.planted++;
    return;
  }
  const m = mineOf(fx.ctx, e.entityId);
  if (!m || !shown(fx.ctx, m, e.x, e.y, e.z)) return;
  stats.planted++;
  puffs(fx, e.x, e.y, m.nx !== 0 || m.ny !== 0 ? 0 : e.z, 5, 3, 0.8);
}

/** It armed: its LED flares once and throws a tiny glint of light. */
function onArmed(fx: FxEnv, e: SimEventMap["mineArmed"], stats: DeployableStats): void {
  const m = mineOf(fx.ctx, e.entityId);
  if (!shown(fx.ctx, m, e.x, e.y, e.z)) return;
  stats.armed++;
  const z = e.z + (m && (m.nx !== 0 || m.ny !== 0) ? 0.06 : 0.05);
  fx.ctx.glow.spawn({ x: e.x, y: e.y, z, life: 0.25, size: 0.07, sizeEnd: 0.02, color: [4.5, 0.35, 0.12], kind: GLOW_KIND.Glow, fadeIn: 1e-4 });
  fx.lights.add({ x: e.x, y: e.y, z: z + 0.1, color: [1.6, 0.12, 0.05], radius: 1.4, priority: 1, life: 0.22, hold: 0.05 });
}

/** Set off: a bounding charge pops out of the dirt (a flash, a spurt of dirt, a puff); a tripwire clicks (a spark). */
function onTrip(fx: FxEnv, e: SimEventMap["mineTrip"], stats: DeployableStats): void {
  const { ctx, rng } = fx;
  const m = mineOf(ctx, e.entityId);
  if (!shown(ctx, m, e.x, e.y, e.z + 0.3)) return;
  stats.pops++;
  if (e.bound <= 0) {
    ctx.glow.spawn({ x: e.x, y: e.y, z: e.z + 0.06, life: 0.08, size: 0.06, color: [5, 2.4, 1], kind: GLOW_KIND.Spark, fadeIn: 1e-4 });
    return;
  }
  ctx.glow.spawn({ x: e.x, y: e.y, z: e.z + 0.05, life: 0.12, size: 0.25, sizeEnd: 0.55, color: [3.2, 1.8, 0.7], kind: GLOW_KIND.Glow, fadeIn: 1e-4 });
  fx.lights.add({ x: e.x, y: e.y, z: e.z + 0.3, color: [2.2, 1.1, 0.35], radius: 3, priority: 3, life: 0.18, hold: 0.03 });
  puffs(fx, e.x, e.y, e.z, 14, 12, 2.4);
  // A spout of dirt thrown straight up round the charge as it leaves the ground.
  const surf = ctx.sim.map.floorSurface(Math.floor(e.x), Math.floor(e.y));
  const spout = fx.budget(ctx.lit, 10, TIER.Normal);
  for (let i = 0; i < spout; i++) {
    const a = rng.range(0, Math.PI * 2);
    ctx.lit.spawn({ x: e.x + Math.cos(a) * 0.06, y: e.y + Math.sin(a) * 0.06, z: e.z + 0.05, vx: Math.cos(a) * rng.range(0.2, 0.7), vy: Math.sin(a) * rng.range(0.2, 0.7), vz: rng.range(1.8, 3.6), life: rng.range(0.5, 0.9), size: rng.range(0.06, 0.1), sizeEnd: rng.range(0.25, 0.4), color: scale(DUST[surf], rng.range(0.6, 0.85)), alpha: 0.7, gravity: 5, drag: 1.5, kind: LIT_KIND.Dust, fadeIn: 0.02, fadeOut: 0.5 });
  }
  const smoke = fx.budget(ctx.lit, 4, TIER.Normal);
  for (let i = 0; i < smoke; i++) {
    ctx.lit.spawn({ x: e.x + rng.range(-0.05, 0.05), y: e.y + rng.range(-0.05, 0.05), z: e.z + 0.05, vz: rng.range(0.8, 2.2), life: rng.range(0.8, 1.4), size: rng.range(0.08, 0.14), sizeEnd: rng.range(0.35, 0.55), color: [0.2, 0.19, 0.18], alpha: 0.6, drag: 2, kind: LIT_KIND.Smoke, fadeIn: 0.03, fadeOut: 0.9 });
  }
}

/** A round (or a blast) struck a mine: sparks off its steel. */
function onHit(fx: FxEnv, e: SimEventMap["mineHit"], stats: DeployableStats): void {
  const { ctx, rng } = fx;
  if (!shown(ctx, mineOf(ctx, e.entityId), e.x, e.y, e.z)) return;
  stats.hits++;
  const n = fx.budget(ctx.glow, 7, TIER.Normal);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2);
    const v = rng.range(1.5, 4.5);
    ctx.glow.spawn({ x: e.x, y: e.y, z: e.z + 0.02, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.5, 2.5), life: rng.range(0.12, 0.3), size: 0.014, color: [4.5, 3, 1.4], kind: GLOW_KIND.Spark, stretch: 0.03, gravity: 9.8, drag: 1 });
  }
}

/** The placement marker: where the local player's deployable in hand would go, a soft pale ring — red where it may not (too close to another mine); none for what its look keeps unmarked (`deploy.mark` false). */
const MARK = { ok: [0.55, 0.75, 0.6] as const, refused: [2.6, 0.2, 0.12] as const, size: 0.3, wall: 0.07 } as const;
const MARK_COLOR: [number, number, number] = [0, 0, 0];
const mark: FrameParticle = { x: 0, y: 0, z: 0, size: MARK.size, color: MARK_COLOR, alpha: 0.8, kind: GLOW_KIND.Ring };

function marker(ctx: ClientContext, time: number): void {
  const me = ownSoldier(ctx.sim, ctx.localId);
  if (!me || !me.alive) return;
  const def = heldDef(me);
  const action = def.fire;
  if (action?.kind !== "deploy" || lookOf(def.id)?.deploy?.mark === false) return;
  const at = deploySpot(ctx.sim, me, action);
  if (!at) return;
  const refused = deployRefusal(ctx.sim, me, action, at) !== null;
  const c = refused ? MARK.refused : MARK.ok;
  const k = refused ? 0.75 + 0.25 * Math.sin(time * 12) : 1;
  MARK_COLOR[0] = c[0] * k;
  MARK_COLOR[1] = c[1] * k;
  MARK_COLOR[2] = c[2] * k;
  const wall = action.place === "wall";
  mark.x = at.x;
  mark.y = at.y;
  mark.z = wall ? at.z : ctx.sim.map.groundAt(at.x, at.y) + 0.02;
  mark.size = wall ? MARK.wall : MARK.size;
  mark.kind = wall ? GLOW_KIND.Glow : GLOW_KIND.Ring;
  ctx.glow.emit(mark);
}

/** Each satchel lying in wait blinks its LED (its owner's side always; an enemy's where the eye sees it). */
function satchelLeds(ctx: ClientContext, time: number): void {
  for (const p of ctx.sim.world.all(PROJECTILE)) {
    if (!p.resting || PROJECTILES.get(p.def).trigger !== "command") continue;
    if (((time + (p.id % 5) * 0.21) % SATCHEL_LED.every) >= SATCHEL_LED.on) continue;
    const me = ownSoldier(ctx.sim, ctx.localId);
    side.id = p.owner;
    side.team = p.team;
    if (me && !friendly(ctx.sim.state, me, side) && ctx.visibility.enabled && !ctx.visibility.canSee(p.x, p.y, p.z + 0.1)) continue;
    const scale = lookOf(p.item)?.grenade?.scale ?? 1;
    if (p.wallMount) {
      // Mounted flat on a vertical wall/car: the LED sits on the outward-facing front at local (0.092, -0.028, 0.113).
      const r = PROJECTILES.get(p.def).radius;
      const nx = Math.cos(p.angle);
      const ny = Math.sin(p.angle);
      const bx = p.x - nx * r;
      const by = p.y - ny * r;
      led.x = bx + (-ny * 0.092 + nx * 0.12) * scale;
      led.y = by + (nx * 0.092 + ny * 0.12) * scale;
      led.z = p.z - 0.028 * scale;
    } else {
      led.x = p.x;
      led.y = p.y;
      led.z = p.z + SATCHEL_LED.up * scale;
    }
    ctx.glow.emit(led);
  }
}

/** The scenarios' handles: plant mines as their factory does (the sim's debug operations: sim/debug-ops.ts), list them, count what was shown. */
function debugApi(ctx: ClientContext, stats: DeployableStats) {
  const sim = ctx.sim;
  return {
    plant: (def: string, x: number, y: number, o: { owner?: number; angle?: number; arming?: boolean; item?: string } = {}): Answered<number> =>
      debugOp(ctx, "mines.plant", def, o.owner ?? ctx.localId, x, y, o.angle ?? 0, { arming: o.arming === true, ...(o.item !== undefined ? { item: o.item } : {}) }),
    wall: (def: string, x: number, y: number, aim: number, o: { owner?: number; arming?: boolean; item?: string } = {}): Answered<number> =>
      debugOp(ctx, "mines.wall", def, o.owner ?? ctx.localId, x, y, aim, { arming: o.arming === true, ...(o.item !== undefined ? { item: o.item } : {}) }),
    list: () => sim.world.all(MINE).map((m) => JSON.parse(JSON.stringify(m)) as Known<MineEntity>),
    /** Take every mine out of the world (a sandbox action). */
    clear: (): Answered<number> => debugOp(ctx, "mines.clear"),
    stats: () => ({ ...stats }),
    /** What the local player has in hand, and whether it is planting. */
    busy: () => {
      const s = ownSoldier(sim, ctx.localId);
      return s ? { item: held(s)?.def ?? null, busy: s.busy } : null;
    },
  };
}
