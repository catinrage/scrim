/**
 * The raise behaviour (a wand that raises the dead: `RaiseAction`, sim/items/types-summon.ts). Fire pressed with it
 * up in hand — drawn, its last cycle over, a round in its magazine (none: `dryfire`) —, the aim on a body it may
 * raise (sim/summons/remains.ts `bodyFor`: an enemy's, near the aim point, in range, in sight, nothing built on it),
 * starts a channel of the action's `time` (sim/items/channel.ts) that needs Fire held all along. When it runs its
 * time — the aim still on such a body — that body is gone (`Fallen.raised`) and what the action names stands where
 * it fell, facing back along the way it had fallen (sim/summons/summon.ts `raise`): its raiser's. A round is spent,
 * `use` and `raise` say so.
 *
 * A press — or a channel's end — that finds no such body does nothing but say why (`callRefused`: "body" no body
 * there, "range", "unseen", "blocked"). In a prediction (sim/predict.ts) the channel runs and the round is spent;
 * nobody is added and no body is taken: the server's to do.
 */
import * as smath from "../../core/smath";
import { isPrediction, type SimContext } from "../context";
import type { Soldier } from "../state";
import { bodyFor, type BodyFound } from "../summons/remains";
import { raise as raiseSummon } from "../summons/summon";
import type { ActionBehaviour } from "./behaviour-registry";
import { startChannel } from "./channel";
import type { ItemInstance } from "./inventory";
import { spendRound } from "./reload";
import type { ItemDef, RaiseAction } from "./types";
import type { OwnSoldier } from "../known";

/** An item's raise action, if Fire or Alt is one. */
export const raiseOf = (def: ItemDef): RaiseAction | null => (def.fire?.kind === "raise" ? def.fire : def.alt?.kind === "raise" ? def.alt : null);

const found: BodyFound = { soldier: null, why: null };

/** The body `s` means now with `action` (where its hands aim), or why none: into the one record (read at once). */
export function bodyAimed(ctx: SimContext, s: Readonly<OwnSoldier>, action: RaiseAction): BodyFound {
  const aim = s.aim + s.punch;
  return bodyFor(ctx, s, s.x + smath.cos(aim) * s.aimDist, s.y + smath.sin(aim) * s.aimDist, action.reach, action.range, found);
}

/** Nothing to raise where `s` aims: say why. */
function refuse(ctx: SimContext, s: Readonly<OwnSoldier>, def: ItemDef, why: string): void {
  const aim = s.aim + s.punch;
  ctx.emit("callRefused", { soldierId: s.id, item: def.id, reason: why, x: s.x + smath.cos(aim) * s.aimDist, y: s.y + smath.sin(aim) * s.aimDist });
}

/** Wands that raise the dead: a press on a body starts the channel (its button held all along), or raises at once. Soldiers only. */
export const raiseBehaviour: ActionBehaviour<RaiseAction> = {
  kind: "raise",
  onPress: false,
  use(ctx, w, item, def, action, button) {
    const s = w.soldier;
    const h = w.hands;
    if (!s || !item || !button.pressed || h.drawTimer > 0 || h.fireCooldown > 0) return false;
    if (def.ammo && item.mag <= 0) {
      ctx.emit("dryfire", { soldierId: s.id, weapon: def.id });
      return false;
    }
    const body = bodyAimed(ctx, s, action);
    if (!body.soldier) {
      refuse(ctx, s, def, body.why ?? "body");
      return false;
    }
    if (action.time > 0) startChannel(ctx, s, "raise", item, action.time, button.bit, action.breaks);
    else raise(ctx, s, item, def, action);
    return false;
  },
  botPress: () => "hold",
  finish(ctx, s, item, def) {
    const action = raiseOf(def);
    if (action) raise(ctx, s, item, def, action);
  },
};

/** `s` raises the body its hands aim at now, if it still may: what `action` names stands there, a round of `item` spent. */
function raise(ctx: SimContext, s: Soldier, item: ItemInstance, def: ItemDef, action: RaiseAction): void {
  const body = bodyAimed(ctx, s, action);
  const of = body.soldier;
  const fell = of?.fell;
  if (!of || !fell) {
    refuse(ctx, s, def, body.why ?? "body");
    return;
  }
  ctx.emit("use", { soldierId: s.id, item: def.id });
  if (def.ammo && !spendRound(ctx.state.rules, item, ctx, s.id)) return;
  s.sinceShot = 0;
  if (isPrediction(ctx)) return;
  // It gets up facing back along the way it fell: toward whoever felled it.
  const up = raiseSummon(ctx, s, def.id, action.summon, fell.x, fell.y, fell.angle + Math.PI);
  if (!up) return;
  fell.raised = true;
  ctx.emit("raise", { soldierId: s.id, item: def.id, summonId: up.id, bodyId: of.id, life: fell.life, x: fell.x, y: fell.y, angle: fell.angle, rise: action.summon.rise });
}
