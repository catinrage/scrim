/**
 * An armour on a body, as drawn (rig/draw.ts `drawSoldier` calls these for a body that wears one: client/armour-wear.ts
 * says what it shows): its pieces — each a model of the atlas on a joint of the pose (rig/armour-frames.ts), drawn just
 * after the body with the `model` shader, at the body's draw scale, faded with it, its livery painted in the wearer's
 * team colour or the ground's, charred while it burns, a lamp lit as the wear says —; and what the soldier shader
 * itself takes of it: the suit the body's own clothes become (a palette row: uExtra[6].w), the helmet or hood that
 * hides the kit's headgear (the worn kit's first float: 65536), the cloak that thins it (uExtra[8].w).
 *
 * A piece is drawn where the body is seen (the fog of war judges it where the body stands, at its eyes); it writes its
 * depth, so it lies over the body where it is higher and under it where it is lower, part by part. Nothing allocates.
 */
import type { CameraView } from "../../render/frame";
import { CLOAK_OWN } from "../../render/glsl/entity-soldier-common";
import { eyeAt } from "../../sim/stance";
import type { DrawLists } from "../frame-builder";
import type { ArmourLook } from "../looks/armour/types";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import type { RigPose } from "./body";
import { frameOf, jointFrame, placeOn, type PiecePlace } from "./armour-frames";
import type { Rgb } from "./skins";

/** What a body's armour shows now (client/armour-wear.ts keeps it per body). */
export interface ArmourShown {
  readonly look: ArmourLook;
  /** Its livery paints (linear): the wearer's team colour, the ground under it (a ghillie's). */
  readonly team: Rgb;
  readonly ground: Rgb;
  /** Burning: how charred it is, how bright its embers (0..1). */
  readonly scorch: number;
  readonly embers: number;
  /** Its lamp (its pieces' `led` parts): how lit (0..1). */
  readonly led: number;
  /** A blast vest armed: its trigger up in the fist. */
  readonly armed: boolean;
  /** How much of the body a cloak hides (0 none .. 1 all): a stealth suit seen by an enemy, or by its wearer. */
  readonly cloak: number;
  /** …seen by its wearer (the player's own body, or the one a spectator follows): a little more of it shows (CLOAK_OWN). */
  readonly cloakOwn: boolean;
  /** Its loose pieces' sway now (rad, at a piece's full `sway`: about its pitch and its roll). */
  readonly swayPitch: number;
  readonly swayRoll: number;
  /** The palette row of its suit (0: none: the team's kit). */
  readonly suitRow: number;
}

/** What a body keeps between frames for its armour's draws: the paints its pieces' uExtra are (kept by reference). */
export interface ArmourBuffers {
  readonly team: Float32Array;
  readonly ground: Float32Array;
}

/** uExtra[0..2] of a dressed model (glsl/entity-model.ts): mag/turret/barrel/wheel, steering/embers/parts/alpha, livery/scorch. */
const PAINT_FLOATS = 12;

export const armourBuffers = (): ArmourBuffers => ({ team: new Float32Array(PAINT_FLOATS), ground: new Float32Array(PAINT_FLOATS) });

/** The worn kit's first float's shares for what an armour hides of the kit (render/glsl/entity-soldier-worn.ts hoodOf): the headgear, the pack. */
export const HOOD = 65536;
export const BACK = 2 * HOOD;

/** What armour `a` hides of the kit under it, as the worn kit's first float takes it. */
export const hidesOf = (a: ArmourShown | null): number => (a ? (a.look.hood ? HOOD : 0) + (a.look.back ? BACK : 0) : 0);
/** The spare joint floats the soldier shader reads an armour's suit row and cloak from (rig/pack.ts' uExtra, as floats). */
export const SUIT_FLOAT = 27;
export const CLOAK_FLOAT = 35;
/** …and the ground a cloaked suit shows (r, g, b: render/glsl/entity-soldier-light.ts gGround). */
export const GROUND_FLOATS = [39, 43, 47] as const;

/** A body's armour is drawn just after it, each piece a little after the one before (worn kit — rig/worn-kit — after them). */
const AFTER = 0.004;
const STEP = 0.0003;

/**
 * How much of a body under a cloak `cloak` (0..1) still shows — its pieces, its shadow, its outline (the soldier
 * shader's bodyOutAt keeps the same): (1 − cloak)², a fifth hidden leaving most of it, four fifths a trace; to its
 * wearer (`own`) never less than CLOAK_OWN's `keep` while it is cloaked.
 */
export const cloakShown = (cloak: number, own = false): number => {
  const keep = (1 - cloak) * (1 - cloak);
  return own && cloak > 0 ? Math.max(keep, CLOAK_OWN.keep) : keep;
};

/**
 * The pose buffer's spare floats for armour `a` (none: 0): the suit's row, the cloak — negative when its wearer sees
 * it (render/glsl/entity-soldier-light.ts gCloakOwn) —, the ground the cloak shows.
 */
export function packArmour(a: ArmourShown | null, pose: Float32Array): void {
  pose[SUIT_FLOAT] = a?.suitRow ?? 0;
  const cloak = a?.cloak ?? 0;
  pose[CLOAK_FLOAT] = a?.cloakOwn && cloak > 0 ? -cloak : cloak;
  for (let c = 0; c < 3; c++) pose[GROUND_FLOATS[c]!] = cloak > 0 ? a!.ground[c]! : 0;
}

/** Fill a paint buffer: its livery `c`, the burning, and how much of it shows (`alpha`; 1 → 0: all of it, the shader's rule). */
function paint(buf: Float32Array, c: Rgb, a: ArmourShown, alpha: number): Float32Array {
  buf[5] = a.embers;
  buf[7] = alpha >= 0.999 ? 0 : Math.min(0.999, Math.max(0.001, alpha));
  buf[8] = c[0];
  buf[9] = c[1];
  buf[10] = c[2];
  buf[11] = a.scorch;
  return buf;
}

const FRAME = jointFrame();
const AT: PiecePlace = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
const place = placeOf();
const LIT: [number, number, number, number] = [0, 0, 0, 0];
const DARK: [number, number, number, number] = [0, 0, 0, 0];

/**
 * Armour `a`'s pieces on pose `pose` (body space), the body standing at (x, y) in the world and `crouch` down (its fog
 * of war is judged there, at its eyes), as much of it shown as `alpha`, after the body's own draw at `order`.
 */
export function drawArmour(out: DrawLists, cam: CameraView, pose: RigPose, a: ArmourShown, buf: ArmourBuffers, x: number, y: number, crouch: number, alpha: number, order: number): number {
  if (alpha < 0.02) return 0;
  const look = a.look;
  const shown = alpha * cloakShown(a.cloak, a.cloakOwn);
  const team = paint(buf.team, a.team, a, shown);
  const ground = paint(buf.ground, a.ground, a, shown);
  LIT[1] = a.led;
  place.scale = -1;
  place.baseX = x;
  place.baseY = y;
  place.floor = eyeAt(crouch);
  place.shadow = 0;
  let n = 0;
  for (const piece of look.pieces) {
    if (piece.only !== undefined && (piece.only === "armed") !== a.armed) continue;
    frameOf(pose, piece.on, FRAME);
    const k = piece.sway ?? 0;
    // (Hanging with gravity: the joint's lean forward and to the side taken back.)
    const hang = piece.hang ?? 0;
    const lean = hang > 0 ? hang * Math.asin(Math.max(-1, Math.min(1, -FRAME.f.z))) : 0;
    const tilt = hang > 0 ? hang * Math.asin(Math.max(-1, Math.min(1, -FRAME.r.z))) : 0;
    placeOn(FRAME, piece.at, piece.turn, AT, a.swayPitch * k + lean, a.swayRoll * k + tilt);
    place.x = AT.x;
    place.y = AT.y;
    place.z = AT.z;
    place.yaw = AT.yaw;
    place.pitch = AT.pitch;
    place.roll = AT.roll;
    place.anim = piece.led ? LIT : DARK;
    place.anim2 = piece.paint === "ground" ? ground : team;
    if (drawModel(out, cam, modelRow(piece.model), place, order + AFTER + n * STEP)) n++;
  }
  return n;
}
