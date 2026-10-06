/**
 * The `bomb` kind's renderer (docs/plan M6.4; P7c's recipe): Strike's bomb as its look says (BOMB_LOOKS, by its
 * definition) — larger than life, so it reads from the camera's height.
 *
 *  - **Carried**, it is slung on its carrier's back, strapped across the shoulder blades and leaning out from them, drawn just
 *    after the body (as the heist's loot bag is), as the carrier is: its side always, anyone else eye to eye (as in CS).
 *  - **Lying** — dropped, or defused — it is on the floor where it is; a dropped one wears a slow ring in its team's
 *    colour on the ground, so its side finds it.
 *  - **Planted**, its light blinks with each beep of its fuse (the sim's own schedule, sim/strike/bomb-read.ts
 *    `lastBeep`: the beeps come as noises, and the light and the ring on the floor keep their time): a blink is a
 *    red light in the world (a shadowed point light), the model's lens lit, and a ring running out across the floor
 *    from it. The last seconds are brighter. A defused one shows a steady green and no more.
 */
import { clamp01 } from "../../core/math";
import { friendly } from "../../sim/teams/teams";
import { BOMB } from "../../sim/strike/bomb";
import { lastBeep } from "../../sim/strike/bomb-read";
import { BOMB_STATE, type BombEntity } from "../../sim/strike/bomb-types";
import { roundLive, strikeOf } from "../../sim/strike/state";
import { BOMBS } from "../../sim/content";
import type { Known, KnownSoldier } from "../../sim/known";
import { eyeHeight } from "../../sim/stance";
import { ownSoldier } from "../../sim/view";
import { BOMB_LOOKS } from "../looks/strike/looks";
import { BOMB_LIGHT } from "../looks/strike/models";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { teamRing } from "../looks/team-looks";
import { GLOW_KIND, type FrameParticle } from "../particles";
import type { DrawLists } from "../frame-builder";
import type { ClientContext } from "../system";
import { livePose } from "../rig/anchors";
import type { RigPose } from "../rig/body";
import { ORDER } from "../rig/draw";
import { DRAW_SCALE } from "../rig/space";
import { seenByEye } from "./fog";
import type { EntityRenderer } from "./types";

/** Where a carried bomb rides (body space, the chest's frame): behind the chest, between the shoulder blades, its length across the back. */
export const SLUNG = { back: -0.2, down: -0.08, lean: -0.7 } as const;
/** Drawn just after its carrier. */
const AFTER = 0.03;
/** How long a beep's ring takes to run out across the floor (s), and how far it starts (m). */
const RING = { life: 0.7, from: 0.12, z: 0.05 } as const;
/** The green of a defused bomb's light (HDR), and how far it shines (m). */
const SAFE_LIGHT = { color: [0.25, 2.4, 0.4], radius: 1.8 } as const;
/** A dropped bomb's ring: its radius (m) and its pulse (s). */
const DROPPED_RING = { size: 1.4, pulse: 1.6 } as const;
/** The last this many seconds of a fuse are urgent: the light is brighter. */
const URGENT = 10;

interface Spot {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const place = placeOf();
/** The draw's animation (action, light, spin, heat): the lens rides on the light channel. */
const ANIM: [number, number, number, number] = [0, 0, 0, 0];
place.anim = ANIM;
const at: Spot = { x: 0, y: 0, z: 0, yaw: 0 };
const GLOW: [number, number, number] = [0, 0, 0];

/** Where a carried bomb rides on a pose (world, into `out`). */
export function slungOn(rig: RigPose, out: Spot): Spot {
  const facing = Math.atan2(rig.chestForward.y, rig.chestForward.x);
  out.x = (rig.chest.x + Math.cos(facing) * SLUNG.back) * DRAW_SCALE.xy;
  out.y = (rig.chest.y + Math.sin(facing) * SLUNG.back) * DRAW_SCALE.xy;
  out.z = (rig.chest.z + SLUNG.down) * DRAW_SCALE.z;
  out.yaw = facing + Math.PI / 2;
  return out;
}

/** Is carrier `s` drawn for the local player: itself and its friends always, anyone else eye to eye (the soldiers' own fog of war). */
function carrierSeen(ctx: ClientContext, s: KnownSoldier): boolean {
  if (s.id === ctx.localId) return true;
  const me = ownSoldier(ctx.sim, ctx.localId);
  return (me !== undefined && friendly(ctx.sim.state, me, s)) || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);
}

/** Does the fuse tick: the round is live (a world that is no match of Strike's — a test's — says nothing against it)? One that is won stands silent. */
function ticking(ctx: ClientContext): boolean {
  const st = strikeOf(ctx.sim.state);
  return !st || roundLive(st);
}

export function bombRenderer(): EntityRenderer<Known<BombEntity>> {
  /** The beep each planted bomb last rang its floor for (sim time), by entity id. */
  const rang = new Map<number, number>();
  return {
    kind: BOMB.id,
    update(ctx) {
      const now = ctx.sim.state.time;
      if (!ticking(ctx)) return;
      for (const e of ctx.sim.world.all(BOMB)) {
        if (e.state !== BOMB_STATE.Planted) continue;
        const look = BOMB_LOOKS[e.def];
        if (!look) continue;
        const beep = lastBeep(BOMBS.get(e.def), e.plantedAt, e.until, now);
        if (beep < 0 || beep === rang.get(e.id)) continue;
        const first = !rang.has(e.id);
        rang.set(e.id, beep);
        // (A beep that came before the frame had seen the bomb is not rung for: it was a long time ago, or none.)
        if (first && now - beep > RING.life) continue;
        const left = e.until - beep;
        const k = left <= URGENT ? look.light.urgent : 1;
        const c = look.ring.color;
        ctx.glow.spawn({ x: e.x, y: e.y, z: ctx.sim.map.groundAt(e.x, e.y) + RING.z, life: RING.life, size: RING.from, sizeEnd: look.ring.size, color: [c[0] * k, c[1] * k, c[2] * k], kind: GLOW_KIND.Front, stretch: 0.08, fadeIn: 0.02, fadeOut: RING.life * 0.7 });
      }
    },
    visible(ctx, e, pose) {
      // Carried: as its carrier is seen — its own side always, anyone else eye to eye; lying: the entities' own rule.
      const s = e.state === BOMB_STATE.Carried ? ctx.sim.soldier(e.carrier) : undefined;
      if (s) return carrierSeen(ctx, s);
      return seenByEye(ctx, e.owner, e.team, pose.x, pose.y, pose.z + 0.2);
    },
    draw(ctx, frame, e, pose, out, cam) {
      const look = BOMB_LOOKS[e.def];
      if (!look) return;
      const row = modelRow(look.model);
      const now = ctx.sim.state.time;
      place.pitch = 0;
      place.roll = 0;
      ANIM[1] = 0;
      if (e.state === BOMB_STATE.Carried) {
        const s = ctx.sim.soldier(e.carrier);
        const rig = s ? livePose(s.id) : undefined;
        if (!s || !rig) return;
        slungOn(rig, at);
        place.x = at.x;
        place.y = at.y;
        place.z = at.z;
        place.yaw = at.yaw;
        // Strapped across the blades, its top face leaning out from the back (so the camera over him reads the timer).
        place.roll = SLUNG.lean;
        place.scale = look.worn;
        place.baseX = s.x;
        place.baseY = s.y;
        place.floor = 0;
        place.shadow = 0;
        drawModel(out, cam, row, place, (s.id === ctx.localId ? ORDER.local : ORDER.soldier) + AFTER);
        return;
      }
      const ground = ctx.sim.map.groundAt(pose.x, pose.y);
      place.x = pose.x;
      place.y = pose.y;
      place.z = ground + pose.z;
      place.yaw = pose.angle;
      place.scale = look.scale;
      place.baseX = pose.x;
      place.baseY = pose.y;
      place.floor = ground;
      place.shadow = look.shadow;
      if (e.state === BOMB_STATE.Planted) {
        const beep = lastBeep(BOMBS.get(e.def), e.plantedAt, e.until, now);
        const left = e.until - now;
        // The light shows for a moment after each beep; the last seconds hold it longer and brighter.
        const urgent = left <= URGENT;
        const on = beep >= 0 && ticking(ctx) && now - beep < look.light.hold * (urgent ? 1.6 : 1);
        if (on) {
          ANIM[1] = 1;
          const k = urgent ? look.light.urgent : 1;
          const c = look.light.color;
          GLOW[0] = c[0] * k;
          GLOW[1] = c[1] * k;
          GLOW[2] = c[2] * k;
          lampAt(out, pose.x, pose.y, ground, pose.angle, look.scale, look.light.radius, GLOW, true);
        }
      } else if (e.state === BOMB_STATE.Defused) {
        lampAt(out, pose.x, pose.y, ground, pose.angle, look.scale, SAFE_LIGHT.radius, SAFE_LIGHT.color, false);
      } else if (e.state === BOMB_STATE.Dropped) droppedRing(ctx, e, ground, frame.time);
      drawModel(out, cam, row, place, ORDER.drop);
    },
    forget(id) {
      rang.delete(id);
    },
    reset() {
      rang.clear();
    },
    held: () => rang.size,
  };
}

/** A point light at the bomb's light (the model's frame turned by `yaw`, scaled), `color` at `radius`; `shadows`: it casts them (a blink does). */
function lampAt(out: DrawLists, x: number, y: number, ground: number, yaw: number, scale: number, radius: number, color: readonly [number, number, number], shadows: boolean): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.lights.add({ x: x + (c * BOMB_LIGHT.x - s * BOMB_LIGHT.y) * scale, y: y + (s * BOMB_LIGHT.x + c * BOMB_LIGHT.y) * scale, z: ground + BOMB_LIGHT.z * scale, color: [color[0], color[1], color[2]], radius, shadows, priority: 2 });
}

const RING_RGB: [number, number, number] = [0, 0, 0];
const ring: FrameParticle = { x: 0, y: 0, z: 0, size: 0, color: RING_RGB, alpha: 1, kind: GLOW_KIND.Ring };

/** A dropped bomb's ring on the floor, in its team's colour, breathing slowly: its side's marker where it lies. */
function droppedRing(ctx: ClientContext, e: Known<BombEntity>, ground: number, time: number): void {
  const me = ownSoldier(ctx.sim, ctx.localId);
  if (me && !friendly(ctx.sim.state, me, { id: e.owner, team: e.team })) return;
  const c = teamRing(ctx.sim.state, e.team) ?? [1, 0.8, 0.3];
  const k = 0.55 + 0.45 * clamp01(0.5 + 0.5 * Math.sin((time / DROPPED_RING.pulse) * Math.PI * 2));
  ring.x = e.x;
  ring.y = e.y;
  ring.z = ground + 0.03;
  ring.size = DROPPED_RING.size;
  RING_RGB[0] = c[0] * 0.9 * k + 0.08;
  RING_RGB[1] = c[1] * 0.9 * k + 0.08;
  RING_RGB[2] = c[2] * 0.9 * k + 0.08;
  ring.alpha = 0.42;
  ctx.glow.emit(ring);
}
