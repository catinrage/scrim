/**
 * The gust behaviour (the elements: a fan's beat — `GustAction`): a cone of wind from the wielder along its aim.
 *
 * A beat whenever its button is down and the hands are ready (drawn, the last beat over: a blade's rhythm,
 * sim/items/melee.ts), then one cycle of its trigger — slower in hands a status slows. Nothing is spent.
 *
 * The cone starts at the wielder's centre, at chest height, and is carried as a blast is
 * (sim/projectiles/blast-reach.ts: an open line, or a little round an edge — a wall shields what is behind it).
 * What it reaches is pushed, by how near it is and how near the cone's axis (sim/items/backblast.ts `coneShare`):
 *
 * - **Soldiers** but the wielder — friend or foe, bot or not; not one inside a hull — take `push` m/s away from the
 *   wielder. It hurts nobody: where they end up may (a fire, the edge of the ice).
 * - **Loose things**: every projectile a blast would shove (a grenade resting, rolling or in the air; not a rocket)
 *   and every weapon lying loose take `loose` m/s the same way, with a little lift; a `push` event each.
 * - **Areas** take `areas` m/s along the aim as their definitions say (sim/areas/push.ts): a cloud is blown along,
 *   a burning pool fanned.
 *
 * A `gust` event says where the cone was and what it moved. Deterministic: bodies and things in id order, no
 * randomness. In a prediction (sim/predict.ts: a client's own step on its replica) the beat is taken and announced —
 * what it would move is counted — and nothing but the wielder is written: the shoves are the server's.
 */
import * as smath from "../../core/smath";
import { pushAreas } from "../areas/push";
import { isPrediction, type SimContext } from "../context";
import { PICKUP } from "../drops";
import { blastReaches } from "../projectiles/blast-reach";
import { pushable } from "../projectiles/motions";
import { PROJECTILE } from "../projectiles/projectile";
import { LAYER } from "../world/entity";
import { coneShare } from "./backblast";
import type { ActionBehaviour } from "./behaviour-registry";
import { botPressOf } from "./trigger";
import type { GustAction, ItemDef } from "./types";
import { mountOf, type Wielder } from "./wielder";
import { pushShare } from "../armour/worn";

export const gustBehaviour: ActionBehaviour<GustAction> = {
  kind: "gust",
  onPress: false,
  use(ctx, w, _item, def, action, button) {
    const h = w.hands;
    if (!button.held || h.drawTimer > 0 || h.fireCooldown > 0) return false;
    blow(ctx, w, def, action);
    const interval = 60 / action.trigger.rpm / (w.pace ?? 1);
    h.fireCooldown = interval + (button.cycling ? h.fireCooldown : 0);
    h.actionTimer = interval;
    h.sinceShot = 0;
    return true;
  },
  botPress: (action) => botPressOf(action.trigger),
};

/** The height the wind reaches a body at (m: the torso, as a blast's does), and a loose thing over its base. */
const BODY_Z = 1;
const LOOSE_Z = 0.15;
/** What a loose thing takes of its shove upward, the spin a shoved weapon picks up per m/s, and a shoved grenade's tumble (rad/s). */
const LIFT = 0.3;
const SPIN = 1.6;
const TUMBLE = 12;
/** The radius a loose thing is given in the cone (m). */
const LOOSE_R = 0.1;

const near: number[] = [];
const dir = { x: 0, y: 0 };

/** The way from (x, y) to (tx, ty) (unit, into `dir`): the aim (ux, uy) for a thing right on top of it. */
function away(x: number, y: number, tx: number, ty: number, ux: number, uy: number): void {
  const d = smath.hypot(tx - x, ty - y);
  dir.x = d > 1e-3 ? (tx - x) / d : ux;
  dir.y = d > 1e-3 ? (ty - y) / d : uy;
}

/** One beat of `action` by `w` with item `def`: the cone, what it pushes, its `gust` event. */
export function blow(ctx: SimContext, w: Wielder, def: ItemDef, action: GustAction): void {
  const { x, y } = w;
  const z = w.muzzleZ;
  const ux = smath.cos(w.aim);
  const uy = smath.sin(w.aim);
  const share = (tx: number, ty: number, r: number, tz: number): number => {
    const k = coneShare(x, y, ux, uy, action.arc, action.length, tx, ty, r);
    return k > 0 && blastReaches(ctx.map, x, y, z, tx, ty, tz) ? k : 0;
  };
  // A prediction's context writes its own soldier alone: it counts what the beat would move, and moves nothing.
  const dry = isPrediction(ctx);
  let soldiers = 0;
  for (const id of ctx.world.near(x, y, action.length + 1, LAYER.Body, near)) {
    const s = ctx.world.soldier(id);
    if (!s || !s.alive || s.hidden || s.id === w.id) continue;
    const k = share(s.x, s.y, s.radius, BODY_Z + s.lift);
    if (k <= 0) continue;
    soldiers++;
    if (dry) continue;
    away(x, y, s.x, s.y, ux, uy);
    // (Less of it on one whose armour takes some: the bomb suit's — sim/armour/worn.ts.)
    const kb = k * pushShare(s);
    s.vx += dir.x * action.push * kb;
    s.vy += dir.y * action.push * kb;
  }
  let loose = 0;
  for (const d of ctx.world.all(PICKUP)) {
    if (d.rack >= 0) continue;
    const k = share(d.x, d.y, LOOSE_R, d.z + LOOSE_Z);
    if (k <= 0) continue;
    if (dry) {
      loose++;
      continue;
    }
    away(x, y, d.x, d.y, ux, uy);
    const v = action.loose * k;
    d.vx += dir.x * v;
    d.vy += dir.y * v;
    d.vz += v * LIFT;
    d.spin += SPIN * v * (d.id % 2 === 0 ? 1 : -1);
    loose++;
    ctx.emit("push", { grenadeId: -1, targetKind: "drop", targetId: d.id, x: d.x, y: d.y, z: d.z, vx: dir.x * v, vy: dir.y * v, vz: v * LIFT });
  }
  for (const o of ctx.world.all(PROJECTILE)) {
    if (!pushable(o)) continue;
    const k = share(o.x, o.y, LOOSE_R, o.z + LOOSE_Z);
    if (k <= 0) continue;
    if (dry) {
      loose++;
      continue;
    }
    away(x, y, o.x, o.y, ux, uy);
    const v = action.loose * k;
    o.vx += dir.x * v;
    o.vy += dir.y * v;
    o.vz += v * LIFT;
    o.resting = false;
    o.spinRate = TUMBLE;
    loose++;
    ctx.emit("push", { grenadeId: -1, targetKind: "grenade", targetId: o.id, x: o.x, y: o.y, z: o.z, vx: dir.x * v, vy: dir.y * v, vz: v * LIFT });
  }
  const areas = pushAreas(ctx, { x, y, z, angle: w.aim, arc: action.arc, length: action.length, speed: action.areas });
  ctx.emit("gust", { soldierId: w.id, item: def.id, x, y, z, angle: w.aim, arc: action.arc, length: action.length, soldiers, loose, areas, ...mountOf(w) });
}
