/**
 * The `bomb` kind's renderer (docs/plan M6.4; P7c's recipe): Strike's bomb as its look says (BOMB_LOOKS, by its
 * definition) — larger than life, so it reads from the camera's height. Nothing is drawn around it: no ring, no wave
 * (its beeps are heard, not seen).
 *
 *  - **Carried** — an item in a soldier's inventory, not in his hands (in them, the rig draws it as it draws any item) —,
 *    it is slung on its carrier's back, strapped across the shoulder blades and leaning out from them, drawn just after
 *    the body (as a worn thing is), as the carrier is: his side always, anyone else eye to eye (as in CS).
 *  - **Lying** — dropped, or defused — it is on the floor where it is.
 *  - **Planted**, its light blinks with each beep of its fuse (the sim's own schedule, sim/strike/bomb-read.ts
 *    `lastBeep`): a blink is a small red light in the world (a shadowed point light) and the model's lens lit. The last
 *    seconds are brighter. A defused one shows a steady green and no more.
 */
import { friendly } from "../../sim/teams/teams";
import { BOMB } from "../../sim/strike/bomb";
import { bombCarried, bombOfItem, lastBeep } from "../../sim/strike/bomb-read";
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
import type { DrawLists } from "../frame-builder";
import type { ClientContext } from "../system";
import type { CameraView } from "../../render/frame";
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
/** The green of a defused bomb's light (HDR), and how far it shines (m). */
const SAFE_LIGHT = { color: [0.25, 2.4, 0.4], radius: 1.8 } as const;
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

/** Every carried bomb not in its carrier's hands, slung on his back (as he is seen). */
function drawSlung(ctx: ClientContext, out: DrawLists, cam: CameraView): void {
  for (const s of ctx.sim.state.soldiers) {
    if (!s.alive || s.hidden) continue;
    const it = bombCarried(s);
    const look = it ? BOMB_LOOKS[bombOfItem(it.def)?.id ?? ""] : undefined;
    const rig = look ? livePose(s.id) : undefined;
    // (In his hands it is the rig's to draw; a fallen body's kit is the sim's to drop.)
    if (!it || !look || !rig || rig.fallen > 0 || rig.weapon.id === it.def || !carrierSeen(ctx, s)) continue;
    slungOn(rig, at);
    place.x = at.x;
    place.y = at.y;
    place.z = at.z;
    place.yaw = at.yaw;
    place.pitch = 0;
    // Strapped across the blades, its top face leaning out from the back (so the camera over him reads the timer).
    place.roll = SLUNG.lean;
    place.scale = look.worn;
    place.baseX = s.x;
    place.baseY = s.y;
    place.floor = 0;
    place.shadow = 0;
    ANIM[1] = 0;
    drawModel(out, cam, modelRow(look.model), place, (s.id === ctx.localId ? ORDER.local : ORDER.soldier) + AFTER);
  }
}

export function bombRenderer(): EntityRenderer<Known<BombEntity>> {
  return {
    kind: BOMB.id,
    visible(ctx, e, pose) {
      return seenByEye(ctx, e.owner, e.team, pose.x, pose.y, pose.z + 0.2);
    },
    draw(ctx, _frame, e, pose, out, cam) {
      const look = BOMB_LOOKS[e.def];
      if (!look) return;
      const now = ctx.sim.state.time;
      const ground = ctx.sim.map.groundAt(pose.x, pose.y);
      place.x = pose.x;
      place.y = pose.y;
      place.z = ground + pose.z;
      place.yaw = pose.angle;
      place.pitch = 0;
      place.roll = 0;
      place.scale = look.scale;
      place.baseX = pose.x;
      place.baseY = pose.y;
      place.floor = ground;
      place.shadow = look.shadow;
      ANIM[1] = 0;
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
      }
      drawModel(out, cam, modelRow(look.model), place, ORDER.drop);
    },
    drawAfter(ctx, _frame, out, cam) {
      drawSlung(ctx, out, cam);
    },
  };
}

/** A point light at the bomb's light (the model's frame turned by `yaw`, scaled), `color` at `radius`; `shadows`: it casts them (a blink does). */
function lampAt(out: DrawLists, x: number, y: number, ground: number, yaw: number, scale: number, radius: number, color: readonly [number, number, number], shadows: boolean): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.lights.add({ x: x + (c * BOMB_LIGHT.x - s * BOMB_LIGHT.y) * scale, y: y + (s * BOMB_LIGHT.x + c * BOMB_LIGHT.y) * scale, z: ground + BOMB_LIGHT.z * scale, color: [color[0], color[1], color[2]], radius, shadows, priority: 2 });
}
