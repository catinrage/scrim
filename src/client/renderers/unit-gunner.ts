/**
 * The gunner of a base-war vehicle unit (client/renderers/unit.ts; the playtest: the pickup's M2 fired with nobody
 * behind it): one of Scrim's soldiers, in its side's colours, standing on the bed behind the gun — its own CPU rig
 * (client/rig/), stood on the bed's floor as a quad's rider sits its saddle (RideInput: its pelvis and its boots
 * where the bed puts them), its hips turned to the gun, its hands on the gun's spade grips (MountHands) as they swing
 * round with it. Where it stands follows the gun round the pintle, kept inside the bed.
 */
import type { CameraView } from "../../render/frame";
import type { DrawLists } from "../frame-builder";
import type { UnitLook } from "../looks/unit-looks";
import { paletteRow } from "../looks/team-looks";
import { onGun, type MountFrame } from "../mounts";
import { BODY, type MountHands, type RideInput } from "../rig/body";
import { bodyBuffers, drawSoldier, MARK, NO_PAINT, ORDER, type BodyBuffers, type SoldierLook } from "../rig/draw";
import { SoldierRig } from "../rig/rig";
import { DRAW_SCALE, toBody } from "../rig/space";
import type { ClientContext, FrameInfo } from "../system";

type VehicleUnitLook = NonNullable<UnitLook["vehicle"]>;

/** How far apart its boots stand (m, either side of where it stands). */
const STANCE = 0.17;

interface Gunner {
  readonly rig: SoldierRig;
  readonly buf: BodyBuffers;
  readonly ride: RideInput;
  readonly hands: { left: { x: number; y: number; z: number }; right: { x: number; y: number; z: number } };
}

const frame: MountFrame = { x: 0, y: 0, z: 0, yaw: 0, aimDist: 0, pitch: 0 };

export class Gunners {
  private readonly gunners = new Map<number, Gunner>();
  private readonly look: SoldierLook = { row: 0, ring: NO_PAINT, local: false, seed: 0, alpha: 1, rim: 0.2, flashlight: false, lie: null, held: 0, crouch: 0, spin: 0, heat: 0, worn: 0, kit: null, mark: MARK.None };

  /**
   * Unit `id` of `team`: its hull at (x, y) facing `heading`, its gun's pintle at (px, py) turned to `aim` — its
   * gunner posed and drawn this frame.
   */
  draw(ctx: ClientContext, f: FrameInfo, id: number, team: number, x: number, y: number, heading: number, px: number, py: number, aim: number, v: VehicleUnitLook, out: DrawLists, cam: CameraView): void {
    const g = v.gunner;
    // Where it stands: behind the gun along its aim, kept on the bed (the hull's frame).
    const c = Math.cos(heading);
    const n = Math.sin(heading);
    const wx = px - Math.cos(aim) * g.back - x;
    const wy = py - Math.sin(aim) * g.back - y;
    const lx = Math.max(g.x[0], Math.min(g.x[1], c * wx + n * wy));
    const ly = Math.max(-g.y, Math.min(g.y, -n * wx + c * wy));
    const sx = x + c * lx - n * ly;
    const sy = y + n * lx + c * ly;
    let m = this.gunners.get(id);
    if (!m) {
      m = { rig: new SoldierRig(id, toBody(sx), toBody(sy), aim), buf: bodyBuffers(), ride: { heading: aim, swivel: Math.PI / 2, pelvis: 0, footL: { x: 0, y: 0, z: 0 }, footR: { x: 0, y: 0, z: 0 }, hunch: 0.04, side: 0 }, hands: { left: { x: 0, y: 0, z: 0 }, right: { x: 0, y: 0, z: 0 } } };
      this.gunners.set(id, m);
    }
    // On the bed's floor: its pelvis a standing soldier's height over it, its boots apart across its aim.
    const floor = v.gunner.floor / DRAW_SCALE.z;
    const r = m.ride;
    r.heading = aim;
    r.pelvis = floor + BODY.pelvisHeight;
    const ax = -Math.sin(aim) * STANCE;
    const ay = Math.cos(aim) * STANCE;
    r.footL.x = toBody(sx - ax);
    r.footL.y = toBody(sy - ay);
    r.footR.x = toBody(sx + ax);
    r.footR.y = toBody(sy + ay);
    r.footL.z = r.footR.z = floor + BODY.ankleHeight;
    // Its hands on the spade grips, where the gun points now.
    frame.x = px;
    frame.y = py;
    frame.z = v.pintle.z;
    frame.yaw = aim;
    onGun(frame, v.gun.grips[0], 0, m.hands.left);
    onGun(frame, v.gun.grips[1], 0, m.hands.right);
    for (const h of [m.hands.left, m.hands.right]) {
      h.x /= DRAW_SCALE.xy;
      h.y /= DRAW_SCALE.xy;
      h.z /= DRAW_SCALE.z;
    }
    const pose = m.rig.update({ x: toBody(sx), y: toBody(sy), aim, aimX: toBody(sx + Math.cos(aim) * 6), aimY: toBody(sy + Math.sin(aim) * 6), inHand: null, grenadeHold: 0, time: f.time, dt: f.dt, ride: r, mount: m.hands as MountHands });
    const look = this.look;
    look.row = paletteRow(ctx.sim.state, team, id % 4);
    look.seed = m.rig.seed;
    look.noRing = ctx.backdrop === true;
    drawSoldier(out, cam, pose, look, m.buf, f.time, ORDER.soldier);
  }

  forget(id: number): void {
    this.gunners.delete(id);
  }

  reset(): void {
    this.gunners.clear();
  }

  get held(): number {
    return this.gunners.size;
  }
}
