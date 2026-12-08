/**
 * The scream behaviour (sound: a horn blown — `ScreamAction`): the trigger gate (sim/items/trigger.ts: a press a
 * scream, a round of its magazine each — run dry, a dry click), then the scream. The backblast's cone
 * (sim/items/backblast.ts) turned to face forward, and left standing in the air for a moment:
 *
 * - **The mouth** is the wielder's reach ahead of it along its aim, at the height of its hands — pulled in short of a
 *   wall that is nearer, as a muzzle is.
 * - **Whoever stands in the cone** as it sounds — every living soldier but the wielder, friend or foe, not one
 *   inside a hull — where the mouth reaches it by the blast's rule (sim/projectiles/blast-reach.ts: a wall shields
 *   what is behind it) is `deafened` and `dazed`, by how much of the cone reaches it (sim/cone.ts: whole at the
 *   mouth on its axis). It hurts nobody.
 * - **The push** is a force of its own (sim/forces/held.ts `holdForce`, a `push`: sim/forces/forces.ts) that holds
 *   where the scream was made for the action's `hold`: soldiers in the cone are carried away from the mouth on top
 *   of their own steps, grenades and weapons lying loose are thrown down it, and what flies into it — a grenade, a
 *   rocket — is batted back. The same rules, and the same walls, as every force.
 * - **The noise**: heard as far as the action says, put down to the wielder (sim/noise.ts): bots go to look.
 *
 * A `scream` event says where the cone is and how many stood in it. Deterministic: bodies in id order, no dice. In
 * a prediction (sim/predict.ts) the scream is taken, its round spent and its event told; what it does to anyone and
 * the force it leaves are the world's.
 */
import * as smath from "../../core/smath";
import { coneShare } from "../cone";
import type { SimContext } from "../context";
import { applyStatus, DAZED, DEAFENED } from "../damage/status";
import { holdForce } from "../forces/held";
import { TILES_ONLY, traceLine } from "../hitscan";
import { makeNoise } from "../noise";
import { blastReaches } from "../projectiles/blast-reach";
import { LAYER } from "../world/entity";
import type { ActionBehaviour } from "./behaviour-registry";
import type { ItemInstance } from "./inventory";
import { spendRound } from "./reload";
import { botPressOf, pullTrigger } from "./trigger";
import type { ItemDef, ScreamAction } from "./types";
import { mountOf, type Wielder } from "./wielder";

/** The height the scream reaches a body at (m over its feet): the head and chest, as a blast's does the torso. */
const BODY_Z = 1.2;
/** The mouth pulled in short of a wall it would be inside (m). */
const WALL_GAP = 0.02;
/** s the hands are at it (the horn held up: nothing else is done with them meanwhile). */
const BLOW_TIME = 0.45;

export const screamBehaviour: ActionBehaviour<ScreamAction> = {
  kind: "scream",
  onPress: false,
  use: (ctx, w, item, def, action, button) => item !== null && pullTrigger(ctx, w, item, def, action, button, scream),
  botPress: (action) => botPressOf(action.trigger),
};

const near: number[] = [];

/** One scream of `action` by `w` through `item` (the caller checked the trigger, the timers and the magazine). */
export function scream(ctx: SimContext, w: Wielder, def: ItemDef, action: ScreamAction, item: ItemInstance): void {
  if (!spendRound(ctx.state.rules, item, ctx, w.id)) return;
  w.hands.actionTimer = BLOW_TIME;
  const f = action.force;
  const z = w.muzzleZ;
  const ux = smath.cos(w.aim);
  const uy = smath.sin(w.aim);
  const wall = traceLine(ctx.map, w.x, w.y, z, ux, uy, 0, w.reach, TILES_ONLY);
  const out = wall ? Math.max(0, wall.t - WALL_GAP) : w.reach;
  const x = w.x + ux * out;
  const y = w.y + uy * out;
  // Who stands in it now (the event says how many; their statuses follow it).
  const struck: { id: number; share: number }[] = [];
  for (const id of ctx.world.near(x, y, f.radius + 1, LAYER.Body, near)) {
    const s = ctx.world.soldier(id);
    if (!s || !s.alive || s.hidden || s.id === w.id) continue;
    const share = coneShare(x, y, ux, uy, f.arc, f.radius, s.x, s.y, s.radius);
    if (share > 0 && blastReaches(ctx.map, x, y, z, s.x, s.y, BODY_Z + s.lift)) struck.push({ id: s.id, share });
  }
  ctx.emit("scream", { soldierId: w.id, item: def.id, x, y, z, angle: w.aim, arc: f.arc, length: f.radius, time: action.hold, soldiers: struck.length, ...mountOf(w) });
  const dose = { source: def.id, by: w.id, fromX: x, fromY: y };
  for (const t of struck) {
    const s = ctx.world.soldier(t.id);
    if (!s) continue;
    applyStatus(ctx, s, DEAFENED, action.deafen * t.share, dose);
    applyStatus(ctx, s, DAZED, action.daze * t.share, dose);
  }
  holdForce(ctx, { x, y, z, angle: w.aim, owner: w.id, team: w.team, item: def.id, force: f, time: action.hold });
  makeNoise(ctx, { x, y, z, reach: action.heard, by: w.id, source: def.id });
}
