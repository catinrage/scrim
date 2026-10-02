/**
 * The `loot` kind's renderer (docs/plan M14; P7c's recipe): the bag of loot.
 *
 *  - Lying on the floor, it is its look's model where it was put, a little
 *    larger than life so it reads from the camera's height, a soft contact
 *    shadow under it.
 *  - In its safe's mouth (the sim's `inSafe`), it lies along the safe's
 *    depth, its open end outward, drawn before the safe: the safe's body
 *    covers the end inside it, and the rest shows in the door's opening.
 *  - Carried, it rides slung across its carrier's back: behind the chest of
 *    the rig's live pose, turned with the shoulders, drawn just after the
 *    body (it covers the shoulders from above) — and lower as he crouches,
 *    since the chest is. Its carrier hidden by the fog of war hides it too.
 *  - Taken up or put down, it does not jump: it swings from where it lay up
 *    onto the back, or off the back down to the floor, over its cue's time
 *    (client/rig/work.ts CUES) — and its carrier's hands go with it: the
 *    renderer cues his rig (client/rig/cues.ts) with where the bag is.
 */
import { clamp01, smoothstep } from "../../core/math";
import { isHeld } from "../../sim/damage/status";
import { inSafe, LOOT } from "../../sim/heist/loot";
import type { LootEntity } from "../../sim/heist/types";
import { eyeHeight } from "../../sim/stance";
import { friendly } from "../../sim/teams/teams";
import { LOOT_LOOKS } from "../looks/heist/looks";
import { BAG } from "../looks/heist/models";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { livePose } from "../rig/anchors";
import type { RigPose } from "../rig/body";
import { clearCues, cueBody } from "../rig/cues";
import { ORDER } from "../rig/draw";
import { DRAW_SCALE, toBody } from "../rig/space";
import { CUES, type CueStyleId } from "../rig/work";
import type { ClientContext } from "../system";
import { seenByEye } from "./fog";
import { SAFE_ORDER } from "./safe";
import type { EntityRenderer } from "./types";
import type { Known, KnownSoldier } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** Where a carried bag rides (body space, the chest's frame): behind the chest and a little under the shoulders, slung a little askew across the back. */
export const SLUNG = { back: -0.2, down: -0.16, askew: 0.28 } as const;
/** Drawn just after its carrier. */
const AFTER = 0.03;
/** In its safe's mouth it is drawn this much before the safe (the safe's body lays over the end inside it). */
const BEFORE_SAFE = 0.05;
/** A bag on its way between the floor and a back: the share of its cue it travels over, how high it swings (m), and the scale it is drawn at meanwhile. */
const SWING = { lift: [0.3, 0.92], put: [0, 0.5], arc: 0.14, scale: DRAW_SCALE.xy } as const;

/** A place a bag is drawn at (world). */
interface Spot {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** What the renderer keeps of a bag: who carried it last frame, where it was last drawn lying and slung, and its swing between the two. */
interface Kept {
  carrier: number;
  lay: Spot;
  slung: Spot;
  /** The swing under way (null: none): its way, when it began (frame time), and where it started. */
  move: { style: CueStyleId; at: number; from: Spot } | null;
}

const place = placeOf();
const spot = (): Spot => ({ x: 0, y: 0, z: 0, yaw: 0 });
const at: Spot = spot();

/** The soldiers system's fog of war: the local player and its friends always, anyone else eye to eye (and lit, in the dark). */
function carrierSeen(ctx: ClientContext, s: KnownSoldier): boolean {
  if (s.id === ctx.localId) return true;
  const me = ownSoldier(ctx.sim, ctx.localId);
  return (me !== undefined && friendly(ctx.sim.state, me, s)) || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);
}

/** Where a bag rides on a pose (world, into `out`): slung behind the chest, its length across the back. */
export function slungOn(rig: RigPose, out: Spot): Spot {
  const facing = Math.atan2(rig.chestForward.y, rig.chestForward.x);
  out.x = (rig.chest.x + Math.cos(facing) * SLUNG.back) * DRAW_SCALE.xy;
  out.y = (rig.chest.y + Math.sin(facing) * SLUNG.back) * DRAW_SCALE.xy;
  out.z = (rig.chest.z + SLUNG.down) * DRAW_SCALE.z;
  out.yaw = facing + Math.PI / 2 + SLUNG.askew;
  return out;
}

/** `out` = a + (b − a) k, the yaw the short way round, `lift` higher. */
function between(out: Spot, a: Spot, b: Spot, k: number, lift: number): Spot {
  out.x = a.x + (b.x - a.x) * k;
  out.y = a.y + (b.y - a.y) * k;
  out.z = a.z + (b.z - a.z) * k + lift;
  let d = (b.yaw - a.yaw) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  out.yaw = a.yaw + d * k;
  return out;
}

/** How far a swing of `style` that began at `at` has gone by `time` (0 where it began .. 1 there). */
function swingAt(style: CueStyleId, at: number, time: number): number {
  const span = style === "lift" ? SWING.lift : SWING.put;
  return smoothstep(span[0], span[1], clamp01((time - at) / CUES[style].time));
}

/**
 * Where a bag on its way is at `time`: from where its swing began toward `to` (its place once there), over the
 * swing's arc. Into `out` (which may be `to`); returns how far it has gone (1: no swing, or it is there).
 */
function swung(move: Kept["move"] | undefined, style: CueStyleId, to: Spot, time: number, out: Spot): number {
  const u = move?.style === style ? swingAt(style, move.at, time) : 1;
  if (move && u < 1) between(out, move.from, to, u, Math.sin(Math.PI * u) * SWING.arc * (style === "lift" ? 1 : 0.5));
  else if (out !== to) Object.assign(out, to);
  return u;
}

export function lootRenderer(): EntityRenderer<Known<LootEntity>> {
  const kept = new Map<number, Kept>();
  /** Scratch: where a bag is as one swing takes over from another. */
  const now = spot();

  /** A carrier's rig is cued with the reach: to where the bag lies (its handles), in body space. */
  const cue = (soldier: number, style: CueStyleId, time: number, where: Spot): void =>
    cueBody(soldier, { style, at: time, x: toBody(where.x), y: toBody(where.y), z: (where.z + 2 * BAG.r) / DRAW_SCALE.z });

  return {
    kind: LOOT.id,
    update(ctx, frame) {
      for (const e of ctx.sim.world.all(LOOT)) {
        const look = LOOT_LOOKS[e.def];
        let k = kept.get(e.id);
        if (!k) {
          k = { carrier: e.carrier, lay: spot(), slung: spot(), move: null };
          kept.set(e.id, k);
          k.lay.x = e.x;
          k.lay.y = e.y;
          k.lay.z = e.z;
          k.lay.yaw = e.angle;
        }
        if (e.carrier !== k.carrier) {
          const was = k.carrier;
          k.carrier = e.carrier;
          // Up off the floor onto a back, from where it lay; or off a back down to where it lies now — in either
          // case from where it is, if it was still on its way the other way (taken up and put down again at once).
          if (e.carrier >= 0) {
            swung(k.move, "put", k.lay, frame.time, now);
            k.move = { style: "lift", at: frame.time, from: { ...now } };
            cue(e.carrier, "lift", frame.time, k.lay);
          } else {
            // (From where it rode on his back as he stands now; nobody's back to come off — he is gone —: it lies.)
            const back = livePose(was);
            if (back) swung(k.move, "lift", slungOn(back, k.slung), frame.time, now);
            k.move = back ? { style: "put", at: frame.time, from: { ...now } } : null;
            const s = ctx.sim.soldier(was);
            // Put down by hand (alive, his hands his own): they lower it; a bag that falls from a caught man's back just falls.
            if (s && s.alive && !isHeld(s)) cue(was, "put", frame.time, { x: e.x, y: e.y, z: e.z, yaw: 0 });
          }
        }
        if (e.carrier < 0) {
          k.lay.x = e.x;
          k.lay.y = e.y;
          k.lay.z = e.z;
          k.lay.yaw = e.angle + (inSafe(e) ? 0 : (look?.lie ?? 0));
        }
        if (k.move && frame.time - k.move.at >= CUES[k.move.style].time) k.move = null;
      }
    },
    visible(ctx, e, pose) {
      const s = e.carrier >= 0 ? ctx.sim.soldier(e.carrier) : undefined;
      // Carried: as its carrier is seen (friends always, anyone else eye to eye); lying: the entities' own rule.
      return s ? carrierSeen(ctx, s) : seenByEye(ctx, e.owner, e.team, pose.x, pose.y, pose.z + BAG.z);
    },
    draw(ctx, frame, e, pose, out, cam) {
      const look = LOOT_LOOKS[e.def];
      if (!look) return;
      const row = modelRow(look.model);
      const s = e.carrier >= 0 ? ctx.sim.soldier(e.carrier) : undefined;
      const rig = s ? livePose(s.id) : undefined;
      const k = kept.get(e.id);
      const move = k?.move;
      place.pitch = 0;
      place.roll = 0;
      if (s && rig) {
        // Across the back — or on its way up there from where it lay.
        slungOn(rig, at);
        if (k) Object.assign(k.slung, at);
        const u = swung(move, "lift", at, frame.time, at);
        place.x = at.x;
        place.y = at.y;
        place.z = at.z;
        place.yaw = at.yaw;
        place.scale = u < 1 ? look.scale + (SWING.scale - look.scale) * u : -1;
        place.baseX = s.x;
        place.baseY = s.y;
        place.floor = eyeHeight(s);
        place.shadow = 0;
        drawModel(out, cam, row, place, (s.id === ctx.localId ? ORDER.local : ORDER.soldier) + AFTER);
        return;
      }
      if (s) return;
      const held = inSafe(e);
      at.x = pose.x;
      at.y = pose.y;
      at.z = pose.z;
      at.yaw = pose.angle + (held ? 0 : look.lie);
      // Put down: off the back, down to where it lies.
      const u = swung(move, "put", at, frame.time, at);
      place.x = at.x;
      place.y = at.y;
      place.z = at.z;
      place.yaw = at.yaw;
      place.scale = u < 1 ? SWING.scale + (look.scale - SWING.scale) * u : look.scale;
      place.baseX = pose.x;
      place.baseY = pose.y;
      place.floor = pose.z;
      place.shadow = look.shadow * u;
      drawModel(out, cam, row, place, held ? SAFE_ORDER - BEFORE_SAFE : u < 1 ? ORDER.soldier + AFTER : ORDER.drop);
    },
    forget(id) {
      kept.delete(id);
    },
    reset() {
      kept.clear();
      clearCues();
    },
    held: () => kept.size,
  };
}
