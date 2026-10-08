/**
 * What the bodies wear and carry that their hands do not hold (Heist: the
 * thief and the guard as characters; a team look's `wears`,
 * client/looks/types.ts WornLook): each soldier's worn things drawn where
 * its rig has them (client/worn.ts) with the `model` entity shader, just
 * after its body — a guard's torch in his off hand, its lens lit; his
 * sidearm in its holster until the rig draws it; his keys and his cuffs on
 * the belt; the tins of a thief's noise makers, one fewer for each thrown —
 * and, on every soldier, an item it carries whose look rides the body out of
 * the hands (`ItemLook.worn`: binoculars on their strap at the chest).
 *
 * A soldier the fog of war hides (the soldiers system's rule: friends
 * always, enemies eye to eye) hides what it wears; the dead wear nothing
 * (their kit is the sim's to drop). `__scrim.ext.worn.stats()`.
 */
import { eyeHeight } from "../../sim/stance";
import { registerDebug } from "../debug-ext";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { teamLook } from "../looks/team-looks";
import { livePose } from "../rig/anchors";
import { ORDER } from "../rig/draw";
import { DRAW_SCALE } from "../rig/space";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { carriesWorn, wornMount, wornNow, wornPlace, type WornPlace } from "../worn";
import { cloakToLocal } from "../armour-wear";
import { cloakShown } from "../rig/armour-draw";
import { lookOf, type ModelId, type WornLook } from "../looks";
import type { RigPose } from "../rig/body";
import type { KnownSoldier } from "../../sim/known";
import { seenByLocal } from "../seen";

export interface WornStats {
  drawn: number;
}

/** No team wears. */
const NONE: readonly WornLook[] = [];
/** Drawn just after its wearer, each a little after the one before (a look's `wears` are in draw order). */
const AFTER = 0.012;
const STEP = 0.001;

export function wornKitSystem(): ClientSystem {
  const stats: WornStats = { drawn: 0 };
  const place = placeOf();
  const at: WornPlace = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  /** A torch's lens lit (the model's `light` channel), and nothing lit. */
  const lit: [number, number, number, number] = [0, 1, 0, 0];
  const unlit: [number, number, number, number] = [0, 0, 0, 0];

  /** The soldiers system's fog of war: the local player always, anyone else — friend or foe — seen eye to eye. */
  function visible(ctx: ClientContext, s: KnownSoldier): boolean {
    return seenByLocal(ctx, s);
  }

  /** Draw worn look `w` with `model` on soldier `s` posed `pose` (the `n`-th of its things, for the draw order). */
  function put(out: Parameters<NonNullable<ClientSystem["draw"]>>[2], cam: ReturnType<ClientContext["camera"]["view"]>, s: KnownSoldier, pose: RigPose, w: WornLook, model: ModelId, order: number): void {
    wornPlace(w, pose, at, wornMount(w, s));
    place.x = at.x;
    place.y = at.y;
    place.z = at.z;
    place.yaw = at.yaw;
    place.pitch = at.pitch;
    place.roll = at.roll;
    // At the body's own draw scale, larger by the look's.
    place.scale = w.scale === undefined || w.scale === 1 ? -1 : w.scale * DRAW_SCALE.xy;
    place.anim = w.light && s.flashlight ? lit : unlit;
    place.baseX = s.x;
    place.baseY = s.y;
    place.floor = eyeHeight(s);
    place.shadow = 0;
    drawModel(out, cam, modelRow(model), place, order);
    stats.drawn++;
  }

  function draw(ctx: ClientContext, _frame: FrameInfo, out: Parameters<NonNullable<ClientSystem["draw"]>>[2]): void {
    stats.drawn = 0;
    const cam = ctx.camera.view();
    for (const s of ctx.sim.state.soldiers) {
      if (s.hidden) continue;
      const wears = teamLook(ctx.sim.state, s.team)?.wears;
      // What its team wears, and what it carries that rides the body out of the hands (an item look's `worn`).
      if (!wears && !carriesWorn(s)) continue;
      const pose = livePose(s.id);
      // (Down in the sim, its fall not shown yet, it still stands in its kit; a fallen body's is not drawn.)
      if (!pose || pose.fallen > 0 || !visible(ctx, s)) continue;
      // (Under a stealth suit's cloak, to an enemy's eye and to its wearer's, its kit goes with its body.)
      if (cloakShown(cloakToLocal(ctx, s)) < 0.5) continue;
      const order = (s.id === ctx.localId ? ORDER.local : ORDER.soldier) + AFTER;
      let n = 0;
      for (const w of wears ?? NONE) {
        const model = wornNow(w, s, pose.weapon.id);
        if (model !== null) put(out, cam, s, pose, w, model, order + n * STEP);
        n++;
      }
      for (const it of s.items) {
        const look = lookOf(it.def);
        if (!look?.worn || it.def === pose.weapon.id) continue;
        put(out, cam, s, pose, look.worn, look.model, order + n * STEP);
        n++;
      }
    }
  }

  return {
    name: "worn-kit",
    attach() {
      registerDebug("worn", { stats: () => ({ ...stats }) });
    },
    draw,
  };
}
