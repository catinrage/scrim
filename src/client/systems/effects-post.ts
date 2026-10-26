/**
 * Post layers from the local soldier (effects track, PLAN §3
 * "Post-processing"): damage arcs toward where each blow came from, low-HP
 * desaturation with a heartbeat, the sniper scope mask (and the camera pushed
 * along the aim), the flashbang whiteout fading through a frozen afterimage,
 * and short full-screen flashes from blasts close by. Transient layers are
 * raised with Math.max every frame (client/post.ts).
 *
 * A blow on the local player is felt when its tracer lands (client/tracer.ts),
 * as the HUD's health drop and the hurt sound are: the arc, its kick, the
 * low-HP drain and the "down" grey wait for it (client/shown-vitals.ts).
 */
import { damp } from "../../core/math";
import { blindness } from "../../sim/damage/status";
import type { SimEventMap } from "../../sim/events";
import { heldDef } from "../../sim/items/inventory";
import { runSpeedOf } from "../../sim/items/scoped-speed";
import { movingFactor } from "../../sim/items/spread";
import { SCREEN } from "../../sim/perception/screen";
import { lookOf } from "../looks";
import { AIM_HEIGHT } from "../../sim/types";
import { MAX_ARCS } from "../../render/frame-uniforms";
import type { DamageArc, PostParams } from "../../render/frame";
import type { Pose } from "../interpolate";
import { flashGain, raiseFlash } from "../post";
import { livePunch, punchedPoint } from "../shown-punch";
import { SIM_VITALS, type VitalsView } from "../shown-vitals";
import type { ClientContext, FrameInfo } from "../system";
import type { FxEnv } from "./effects-core";
import { ownSoldier } from "../../sim/view";

/** Seconds a damage arc takes to fade. */
export const ARC_LIFE = 0.9;
/** Blows closer than this (rad) share an arc. */
const ARC_MERGE = 0.5;
/** Below this HP the world starts to drain of colour. */
export const LOW_HP = 45;
/**
 * Scope push along the aim (tiles, PLAN §3: "far along the aim line") — the match's rule, what a scoped player's
 * screen is pushed by (sim/perception/screen.ts) — and mask radius (share of the screen height) per scope level.
 */
const SCOPE_PUSH = SCREEN.scope;
const SCOPE_RADIUS = [0.38, 0.38, 0.19] as const;
/**
 * Binoculars' eyepieces (an item look's `view`): each circle's radius per level — two side by side (glsl/post.ts
 * BINOCULAR_SPREAD), a little smaller at the second level, as a scope's circle is.
 */
const BINOCULAR_RADIUS = [0.36, 0.36, 0.3] as const;
/** How fast the scope's blur follows the soldier's speed (1/s). */
const SCOPE_BLUR_RATE = 10;
/** Half width (m, at chest height) of the line of fire shown through the scope's black: a body in the way reads. */
export const SCOPE_LANE = 0.45;
/** Scratch: the local soldier's interpolated pose. */
const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
/** The aim point turned by the local player's punch (reused). */
const punched = { x: 0, y: 0 };

interface Arc {
  angle: number;
  amount: number;
  age: number;
  /** What it hands the frame each frame (reused). */
  view: DamageArc;
}

export class PostFx {
  private readonly arcs: Arc[] = [];
  private scope = 0;
  /** Scoped and moving: the view through the scope blurs as the gun loses its accuracy (0..1). */
  private blur = 0;
  /** What the scope looked through is (1 binoculars, 0 a rifle's scope): kept while the mask fades out. */
  private shape = 0;
  /** An afterimage was captured and the whiteout has not yet faded. */
  private afterimage = false;
  private beat = 0;

  /** A blow on the local soldier: an arc toward where it came from, when its tracer lands. */
  onHit(fx: FxEnv, e: SimEventMap["hit"]): void {
    if (e.targetKind !== "soldier" || e.targetId !== fx.ctx.localId) return;
    fx.whenTracerArrives(e.attackerId, e.source, e.x, e.y, () => this.hurt(fx.ctx, e));
  }

  /** The arc toward where the blow came from, stronger for bigger hits, and a kick. */
  private hurt(ctx: ClientContext, e: SimEventMap["hit"]): void {
    const toward = e.angle + Math.PI;
    const amount = Math.min(1, 0.45 + e.damage / 45);
    const same = this.arcs.find((a) => Math.abs(Math.atan2(Math.sin(a.angle - toward), Math.cos(a.angle - toward))) < ARC_MERGE);
    if (same) {
      same.angle = toward;
      same.amount = Math.min(1, Math.max(same.amount * (1 - same.age / ARC_LIFE), 0) + amount * 0.6);
      same.age = 0;
      return;
    }
    this.arcs.push({ angle: toward, amount, age: 0, view: { angle: toward, amount } });
    if (this.arcs.length > MAX_ARCS) this.arcs.shift();
    ctx.camera.kick(Math.cos(e.angle) * 0.06, Math.sin(e.angle) * 0.06);
  }

  update(fx: FxEnv, dt: number): void {
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const a = this.arcs[i]!;
      a.age += dt;
      if (a.age >= ARC_LIFE) this.arcs.splice(i, 1);
    }
    const { ctx } = fx;
    const me = ownSoldier(ctx.sim, ctx.localId);
    const level = me?.alive ? Math.min(2, me.scope) : 0;
    this.scope = damp(this.scope, level > 0 ? 1 : 0, 22, dt);
    // What it looks through (its look's `view`), while it looks.
    if (me && level > 0) this.shape = lookOf(heldDef(me).id)?.view === "binoculars" ? 1 : 0;
    ctx.camera.scopePush = damp(ctx.camera.scopePush, SCOPE_PUSH[level] ?? 0, 6, dt);
    // Sharp standing or walking, blurred running: the sim's own measure of how movement spoils the aim.
    const moving = me && level > 0 ? movingFactor(Math.hypot(me.vx, me.vy), runSpeedOf(heldDef(me), me.scope)) : 0;
    this.blur = damp(this.blur, moving, SCOPE_BLUR_RATE, dt);
    this.beat += dt;
    if (!me || blindness(me) <= 0.01) this.afterimage = false;
  }

  /** `vitals`: the local player's health and life as shown (a blow counts when its tracer lands). */
  draw(fx: FxEnv, frame: FrameInfo, post: PostParams, vitals: VitalsView = SIM_VITALS): void {
    const { ctx } = fx;
    const me = ownSoldier(ctx.sim, ctx.localId);
    // Damage: every live arc, the strongest also as the general pulse.
    for (const a of this.arcs) {
      const k = a.amount * Math.pow(1 - a.age / ARC_LIFE, 1.5);
      a.view.angle = a.angle;
      a.view.amount = k;
      post.arcs?.push(a.view);
      if (k > post.damage) {
        post.damage = k;
        post.damageDir = a.angle;
      }
    }
    // (One off the field — a base war commander: sim/basewar/bench.ts — has no body to be hurt: no colour drains.)
    if (me && me.offField !== true) {
      // Low HP: colour drains below LOW_HP, pulsing with a heartbeat that quickens as it falls.
      const up = vitals.alive(me);
      const hp = up ? vitals.hp(me) : 0;
      if (hp < LOW_HP) {
        const k = 1 - hp / LOW_HP;
        const rate = 1.1 + k * 1.2;
        const pulse = Math.pow(Math.max(0, Math.sin(this.beat * rate * Math.PI * 2)), 8);
        post.lowHp = Math.max(post.lowHp, Math.min(1, k * 0.85 + pulse * 0.15 * k));
      }
      if (!up) post.lowHp = Math.max(post.lowHp, 0.9);
      // Scope: a circle round the aim, the rest black.
      if (this.scope > 0.01) {
        const binoculars = this.shape === 1;
        const level = Math.min(2, Math.max(0, me.scope));
        post.scope = Math.max(post.scope, this.scope);
        post.scopeRadius = (binoculars ? BINOCULAR_RADIUS[level] : SCOPE_RADIUS[level]) ?? SCOPE_RADIUS[1];
        post.scopeShape = this.shape;
        post.scopeBlur = this.blur;
        const aspect = ctx.aspect();
        const at = frame.interp.pose(me.id, me.x, me.y, 0, me.aim, frame.alpha, pose);
        // Round the aim point, turned by a hit's punch as the crosshair is (client/shown-punch.ts).
        const aim = punchedPoint(at.x, at.y, frame.aim.x, frame.aim.y, livePunch(me.id), punched);
        const p = ctx.camera.worldToScreen(aim.x, aim.y, aspect, AIM_HEIGHT);
        post.scopeX = p.x;
        post.scopeY = p.y;
        // The line of fire, from the shooter's chest to the circle, at the lane's width on screen.
        const from = ctx.camera.worldToScreen(at.x, at.y, aspect, AIM_HEIGHT);
        const side = ctx.camera.worldToScreen(at.x, at.y + SCOPE_LANE, aspect, AIM_HEIGHT);
        post.scopeFromX = from.x;
        post.scopeFromY = from.y;
        // (Binoculars fire nothing: no line of fire through their black.)
        post.scopeLane = binoculars ? 0 : Math.abs(side.y - from.y);
      }
      // Flashbang: the whiteout is the sim's blindness, as it is — a partial flash a partial whiteout, no floor
      // under it (sim/flash.ts sizes the light to what should show) —; the afterimage shows through as it fades.
      const blind = Math.max(0, Math.min(1, blindness(me)));
      if (blind > 0.005) {
        post.whiteout = Math.max(post.whiteout, blind);
        // (Weaker flashes: as blind, but the screen goes dark instead of white.)
        if (ctx.settings.reduceFlashes) post.darkGlare = 1;
        if (this.afterimage) post.afterimage = Math.max(post.afterimage, Math.min(0.85, blind * 1.3));
      }
    }
    if (fx.captureAfterimage) {
      post.captureAfterimage = true;
      fx.captureAfterimage = false;
      this.afterimage = true;
    }
    // A blast's flash of the screen (dimmer with the player's weaker flashes).
    const gain = flashGain(ctx.settings);
    for (const f of fx.screenFlashes) {
      const t = f.age / f.life;
      raiseFlash(post, f.color[0], f.color[1], f.color[2], f.amount * (1 - t) * (1 - t) * gain);
    }
  }

  reset(): void {
    this.arcs.length = 0;
    this.afterimage = false;
    this.scope = 0;
    this.blur = 0;
    this.shape = 0;
  }
}
