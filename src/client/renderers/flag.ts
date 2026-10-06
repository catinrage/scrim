/**
 * The `flag` kind's renderer (Capture the Flag; P7c's recipe): a team's flag as its look says (FLAG_LOOKS, by its
 * definition) — its stand always at its base, so the base reads where the flag is not; its pole and its cloth, in the
 * team's colour, by its state. Nothing is drawn round it: no ring, no wave (its marker on the HUD and the radar says
 * where it is: client/ctf/flag-marks.ts).
 *
 *  - **Home**: upright on its stand, its cloth lifting off the pole's top and rippling — a little larger than life, so
 *    it reads from the camera's height.
 *  - **Carried**: its pole strapped up the carrier's back, leaning back over his shoulders, its cloth streaming behind
 *    him — out flat and fast as he runs, hanging and slow as he stands — drawn just after the body, as he is: where the
 *    local eye makes him out (client/seen.ts). An unseen carrier's flag is its marker alone.
 *  - **Dropped**: lying where it fell, its pole along the ground, its cloth spread flat beside it.
 *
 * The cloth is the look's strips (client/looks/ctf/models.ts) laid one after another along the fly, each lifted off the
 * cloth's plane by a wave running down it and tilted by its slope (the light catches the ripples): a model is rigid,
 * a cloth of strips is not. The wave's phase is kept per flag and runs as fast as the cloth streams.
 */
import { FLAG } from "../../sim/ctf/flag";
import { FLAG_STATE, type FlagEntity } from "../../sim/ctf/types";
import type { Known, KnownSoldier } from "../../sim/known";
import { teamDef } from "../../sim/teams/teams";
import type { CameraView } from "../../render/frame";
import { FLAG_LOOKS, type FlagLook } from "../looks/ctf/looks";
import { POLE, STRIP } from "../looks/ctf/models";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import type { DrawLists } from "../frame-builder";
import { livePose } from "../rig/anchors";
import type { RigPose } from "../rig/body";
import { ORDER } from "../rig/draw";
import { DRAW_SCALE } from "../rig/space";
import { seenByLocal } from "../seen";
import type { ClientContext, FrameInfo } from "../system";
import type { EntityRenderer } from "./types";

/** Drawn just after its carrier; on the floor with what lies there. */
const AFTER = 0.04;
/** Where a carried pole's foot rides (body space, the chest's frame): behind the chest and down at the small of the back. */
const STRAPPED = { back: -0.17, down: -0.34 } as const;
/** The run speed a cloth streams fully at (m/s). */
const FULL_STREAM = 5;
/** A cloth on a back is this share of its size on the stand. */
const WORN_CLOTH = 0.68;

interface Spot {
  x: number;
  y: number;
  z: number;
}

const place = placeOf();
const foot: Spot = { x: 0, y: 0, z: 0 };
const top: Spot = { x: 0, y: 0, z: 0 };

/** The cloth's strip for team `team`'s flag (its team's dye, else the plain one). */
function clothOf(ctx: ClientContext, look: FlagLook, team: number): number {
  const id = ctx.sim.state.teams[team] ? teamDef(ctx.sim.state, team).id : "";
  return modelRow(look.cloths[id] ?? look.cloth);
}

/** Set the shared place for a part at (x, y, z), turned (yaw, pitch, roll), at `scale`, judged by the fog over (bx, by) on `floor`. */
function at(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, scale: number, bx: number, by: number, floor: number, shadow: number): void {
  place.x = x;
  place.y = y;
  place.z = z;
  place.yaw = yaw;
  place.pitch = pitch;
  place.roll = roll;
  place.scale = scale;
  place.baseX = bx;
  place.baseY = by;
  place.floor = floor;
  place.shadow = shadow;
}

/**
 * The cloth: `look.strips` strips of model `row` laid one after another along its top edge from `from`, flying
 * `heading` (rad), leaning `lean` from hanging (0) to flat on the air (π/2) — seen from overhead, a cloth that hangs
 * is a line —, at `scale` (m per model metre). Its wave runs down the fly as the cloth billows: each strip leans a
 * little more or less than the last about the top edge (`amplitude`: rad at the free end), so its lower edge rises and
 * falls and the light runs along the folds; the top edge stays one straight line, the cloth whole.
 */
function cloth(out: DrawLists, cam: CameraView, look: FlagLook, row: number, from: Spot, heading: number, lean: number, amplitude: number, phase: number, scale: number, base: Spot, order: number): void {
  const n = look.strips;
  const len = STRIP.length * scale;
  const half = STRIP.half * scale;
  const k = (Math.PI * 2 * look.ripple.waves) / n;
  const cf = Math.cos(heading);
  const sf = Math.sin(heading);
  for (let i = 0; i < n; i++) {
    const reach = (i + 0.5) / n;
    // The strip's lean about the top edge: the cloth's, and the wave's at its place.
    const roll = -(Math.PI / 2 - lean) + amplitude * reach * Math.sin(phase - k * i);
    const across = Math.cos(roll) * half;
    const down = Math.sin(roll) * half;
    // Its middle line sits half its width out from the top edge, across the fly and down.
    at(from.x + cf * i * len - sf * across, from.y + sf * i * len + cf * across, from.z + down, heading, 0, roll, scale, base.x, base.y, base.z, 0);
    drawModel(out, cam, row, place, order);
  }
}

/** Where a carried flag's pole stands on a pose (world, into `foot`), the way the carrier faces (rad). */
function strapped(rig: RigPose): number {
  const facing = Math.atan2(rig.chestForward.y, rig.chestForward.x);
  foot.x = (rig.chest.x + Math.cos(facing) * STRAPPED.back) * DRAW_SCALE.xy;
  foot.y = (rig.chest.y + Math.sin(facing) * STRAPPED.back) * DRAW_SCALE.xy;
  foot.z = (rig.chest.z + STRAPPED.down) * DRAW_SCALE.z;
  return facing;
}

export function flagRenderer(): EntityRenderer<Known<FlagEntity>> {
  /** Each flag's wave phase (rad), by entity id: it runs as fast as the cloth streams. */
  const phases = new Map<number, number>();
  /** The phase of flag `id` moved on by `dt` s at `rate` rad/s. */
  const wave = (id: number, dt: number, rate: number): number => {
    const p = ((phases.get(id) ?? id * 1.7) + dt * rate) % (Math.PI * 200);
    phases.set(id, p);
    return p;
  };
  /** The real seconds since the last frame (the cloth moves while the game is paused too: the wind does). */
  let dt = 0;

  /** Every flag on a back, as its carrier is seen. */
  function drawCarried(ctx: ClientContext, out: DrawLists, cam: CameraView): void {
    for (const e of ctx.sim.world.all(FLAG) as readonly Known<FlagEntity>[]) {
      if (e.state !== FLAG_STATE.Carried) continue;
      const look = FLAG_LOOKS[e.def];
      const s = ctx.sim.state.soldiers.find((o) => o.id === e.carrier) as KnownSoldier | undefined;
      const rig = s ? livePose(s.id) : undefined;
      if (!look || !s || !rig || !s.alive || s.hidden || rig.fallen > 0 || !seenByLocal(ctx, s)) continue;
      const facing = strapped(rig);
      const back = facing + Math.PI;
      const pitch = Math.PI / 2 - look.worn.lean;
      const scale = look.worn.length * DRAW_SCALE.z;
      const order = (s.id === ctx.localId ? ORDER.local : ORDER.soldier) + AFTER;
      const ground = ctx.sim.map.groundAt(s.x, s.y);
      at(foot.x, foot.y, foot.z, back, pitch, 0, scale, s.x, s.y, ground, 0);
      drawModel(out, cam, modelRow(look.pole), place, order);
      // The cloth off the pole's top, streaming away from the way he runs (behind him as he stands).
      const reach = (POLE.length - POLE.tie) * scale;
      top.x = foot.x + Math.cos(back) * Math.cos(pitch) * reach;
      top.y = foot.y + Math.sin(back) * Math.cos(pitch) * reach;
      top.z = foot.z + Math.sin(pitch) * reach;
      const speed = Math.hypot(s.vx, s.vy);
      const run = Math.min(1, speed / FULL_STREAM);
      const heading = speed > 0.3 ? Math.atan2(-s.vy, -s.vx) : back;
      const lean = look.lean.rest + (look.lean.run - look.lean.rest) * run;
      const phase = wave(e.id, dt, look.ripple.idle + (look.ripple.run - look.ripple.idle) * run);
      // (A run straightens the cloth out behind him: its waves smaller and quicker.)
      const amplitude = look.ripple.amplitude * (1 - 0.6 * run);
      cloth(out, cam, look, clothOf(ctx, look, e.team), top, heading, lean, amplitude, phase, WORN_CLOTH * look.flag, { x: s.x, y: s.y, z: ground }, order);
    }
  }

  return {
    kind: FLAG.id,
    update(_ctx, frame: FrameInfo) {
      dt = frame.realDt;
    },
    // Known wherever it is (sim/interest/kinds.ts): its stand, and home or lying the flag, drawn as the fog lets the
    // ground show; carried, the flag is its carrier's to show (`drawAfter`).
    visible: () => true,
    draw(ctx, _frame, e, pose, out, cam) {
      const look = FLAG_LOOKS[e.def];
      if (!look) return;
      const map = ctx.sim.map;
      const stand = map.groundAt(e.homeX, e.homeY);
      at(e.homeX, e.homeY, stand, e.homeAngle, 0, 0, look.scale, e.homeX, e.homeY, stand, look.shadow);
      drawModel(out, cam, modelRow(look.stand), place, ORDER.drop);
      if (e.state === FLAG_STATE.Carried) return;
      const row = clothOf(ctx, look, e.team);
      if (e.state === FLAG_STATE.Home) {
        const lift = 0.1 * look.scale;
        at(e.homeX, e.homeY, stand + lift, e.homeAngle, Math.PI / 2, 0, look.flag, e.homeX, e.homeY, stand, 0);
        drawModel(out, cam, modelRow(look.pole), place, ORDER.drop + AFTER);
        top.x = e.homeX;
        top.y = e.homeY;
        top.z = stand + lift + (POLE.length - POLE.tie) * look.flag;
        // Lifting off the pole the way the base faces, swaying a little as the air moves.
        const t = ctx.sim.state.time;
        const heading = e.homeAngle + 0.28 * Math.sin(t * 0.45 + e.id) + 0.1 * Math.sin(t * 1.3 + e.id * 2.1);
        const phase = wave(e.id, dt, look.ripple.idle);
        cloth(out, cam, look, row, top, heading, look.lean.rest, look.ripple.amplitude, phase, look.flag, { x: e.homeX, y: e.homeY, z: stand }, ORDER.drop + AFTER);
        return;
      }
      // Lying where it fell: the pole along the ground the way its carrier faced, the cloth spread flat off its top.
      const ground = map.groundAt(pose.x, pose.y);
      const lie = POLE.r * look.flag;
      const length = (POLE.length * look.flag) / 2;
      const fx = pose.x - Math.cos(pose.angle) * length;
      const fy = pose.y - Math.sin(pose.angle) * length;
      at(fx, fy, ground + lie, pose.angle, 0, 0, look.flag, pose.x, pose.y, ground, look.shadow);
      drawModel(out, cam, modelRow(look.pole), place, ORDER.drop);
      const reach = (POLE.length - POLE.tie) * look.flag;
      top.x = fx + Math.cos(pose.angle) * reach;
      top.y = fy + Math.sin(pose.angle) * reach;
      top.z = ground + lie;
      cloth(out, cam, look, row, top, pose.angle + Math.PI / 2, Math.PI / 2, 0.18, e.id, look.flag, { x: pose.x, y: pose.y, z: ground }, ORDER.drop);
    },
    drawAfter(ctx, _frame, out, cam) {
      drawCarried(ctx, out, cam);
    },
    forget(id) {
      phases.delete(id);
    },
    reset() {
      phases.clear();
    },
    held: () => phases.size,
  };
}
