/**
 * Restraints (the `restrain` behaviour: handcuffs, content/heist.ts). A
 * soldier who carries one and presses E within its reach of an enemy held by
 * the status it needs (a taser's stun) starts a channel of the action's
 * `time` on him — E held all along; let go, walk off or be hit and it is
 * lost. While his hands work, the hold on the enemy does not run out: the
 * status that held him is kept on for the channel's length, so he neither
 * gets up nor crawls off under them. When the channel has run its time the
 * nearest such enemy still in reach is restrained: he wears the action's
 * `status` for good (`cuffed`: held where he kneels — out of play), and the
 * restraint is locked on him as an entity of the `cuffs` kind
 * (sim/heist/cuffs.ts). A `heist` event says each step: "cuffing", "caught".
 *
 * With the restraint **in hand** (the owner, 2026-10-16) it goes on one on his feet too — from behind: within its
 * `behind.arc` of straight behind his facing. Nothing holds him meanwhile, so he may get away: the work is lost when
 * he steps `behind.move` m from where he stood, or turns `behind.turn` rad from how he faced, when it began (the busy
 * record keeps that: `Busy.on`). One the status holds is the easy case still, from any side, the restraint anywhere in
 * the kit. Whoever it is going on bears `seized` meanwhile, its amount how far the hands have got: his HUD says so.
 *
 * A restraint with a `hold` of its own (the thief's sap, content/sap.ts) is a takedown: its status (`out`) holds that
 * long and nothing is locked on him — the event says "takedown".
 *
 * E asks here first (sim/pickup.ts `tryPickup`): an enemy to restrain comes
 * before a thing to use. With the restraint in hand, Fire does the same.
 */
import { angleDiff } from "../../core/math";
import * as smath from "../../core/smath";
import { BUTTON } from "../command";
import { ITEMS } from "../content";
import { mayWrite, type SimContext, type SimRead } from "../context";
import { applyStatus, holdStatus, statusAmount, statusOf } from "../damage/status";
import { lockCuffs } from "../heist/cuffs";
import { announce } from "../heist/state";
import { tilesClear } from "../los";
import type { Soldier } from "../state";
import { hostile } from "../teams/teams";
import type { ActionBehaviour } from "./behaviour-registry";
import { cancelChannel, startChannel } from "./channel";
import type { Busy, ItemInstance } from "./inventory";
import type { ItemDef, RestrainAction, RestrainBehind } from "./types";
import { TICK_DT } from "../types";
import type { KnownSoldier } from "../known";

/** The hold a restraint's status is dosed with (s): longer than any match — it lasts until something takes it off. */
export const RESTRAINED_HOLD = 1e6;
/** The hold on the enemy outlasts the channel by this much (s): the hands' last turn of the key. */
const GRIP = 0.25;
/** The status whoever a restraint is going on bears meanwhile (its amount: how far the hands have got). */
export const SEIZED = "seized";
/** `seized` is kept up this long at a time (s): a few ticks — the hands gone, it is gone. */
const SEIZED_HOLD = 3 * TICK_DT;

/** An item's restrain action, if Fire or Alt is one. */
export const restrainOf = (def: ItemDef): RestrainAction | null => (def.fire?.kind === "restrain" ? def.fire : def.alt?.kind === "restrain" ? def.alt : null);

/** Is `s` behind `o` by `behind`: within its arc of straight behind `o`'s facing? */
export function isBehind(s: Readonly<Pick<KnownSoldier, "x" | "y">>, o: Readonly<Pick<KnownSoldier, "x" | "y" | "aim">>, behind: RestrainBehind): boolean {
  const toS = smath.atan2(s.y - o.y, s.x - o.x);
  return Math.abs(angleDiff(o.aim + Math.PI, toS)) <= behind.arc;
}

/**
 * Whom `s` could restrain now under `action`: the nearest living enemy within its reach (centre to centre), not yet
 * restrained, with nothing solid between them — held by the status it needs, or (`inHand`: the restraint is in `s`'s
 * hand, and the action goes on from behind) with `s` behind him. Null: nobody.
 */
export function restrainTarget<C extends Pick<SimRead, "state" | "map">>(ctx: C, s: Readonly<KnownSoldier>, action: RestrainAction, inHand = false): C["state"]["soldiers"][number] | null {
  let best: C["state"]["soldiers"][number] | null = null;
  let bestD = action.reach;
  const behind = inHand ? action.behind : undefined;
  for (const o of ctx.state.soldiers) {
    if (!o.alive || o.id === s.id || !hostile(ctx.state, s, o)) continue;
    if (statusAmount(o, action.status) > 0) continue;
    if (statusAmount(o, action.needs) <= 0 && !(behind && isBehind(s, o, behind))) continue;
    const d = smath.hypot(o.x - s.x, o.y - s.y);
    if (d > bestD || !tilesClear(ctx.map, s.x, s.y, o.x, o.y)) continue;
    best = o;
    bestD = d;
  }
  return best;
}

/** The restraint `s` has under way, and on whom: whoever it began on from behind, else whoever its status holds in reach. */
export function restraining<C extends Pick<SimRead, "state" | "map">>(ctx: C, s: Readonly<KnownSoldier>): C["state"]["soldiers"][number] | null {
  const b = s.busy;
  if (!b || b.what !== RESTRAIN || b.item === "") return null;
  if (b.on) return ctx.state.soldiers.find((o) => o.id === b.on!.id && o.alive) ?? null;
  const def = ITEMS.find(b.item);
  const action = def ? restrainOf(def) : null;
  return action ? restrainTarget(ctx, s, action) : null;
}

/** What a restraint's channel is called (`Busy.what`: the action's kind). */
const RESTRAIN = "restrain";

/**
 * `s` starts to restrain whoever is in reach with `item`, `button` held all along (true: the channel began; false:
 * nobody to restrain, or its hands are busy). The hold on one the status holds lasts as long as the hands work; one
 * on his feet is noted as he stands, to see whether he gets away.
 */
function begin(ctx: SimContext, s: Soldier, item: ItemInstance, def: ItemDef, action: RestrainAction, button: number): boolean {
  if (s.busy || item.count <= 0) return false;
  const on = restrainTarget(ctx, s, action, s.hand === item.uid);
  if (!on) return false;
  const held = statusAmount(on, action.needs) > 0;
  // (A prediction's hands start their work; the hold on the other is the server's to give: sim/predict.ts.)
  if (held && mayWrite(ctx, on.id)) holdStatus(on, action.needs, action.time + GRIP);
  startChannel(ctx, s, RESTRAIN, item, action.time, button, action.breaks);
  // (The channel just begun: TypeScript still has the hands free, as they were above.)
  const work = s.busy as Busy | null;
  if (!held && work) work.on = { id: on.id, x: on.x, y: on.y, aim: on.aim };
  seize(ctx, on, def.id, s.id, 0);
  announce(ctx, "cuffing", { by: s.id, target: on.id, x: on.x, y: on.y, note: def.id });
  return true;
}

/** `on` bears `seized` a few ticks more, at `progress` (its first tick: dosed and said; after, kept up in silence). */
function seize(ctx: SimContext, on: Soldier, source: string, by: number, progress: number): void {
  if (!mayWrite(ctx, on.id)) return;
  const inst = statusOf(on, SEIZED);
  if (!inst) {
    applyStatus(ctx, on, SEIZED, Math.max(progress, 1e-3), { source, by, hold: SEIZED_HOLD });
    return;
  }
  inst.amount = Math.min(1, Math.max(progress, 1e-3));
  inst.hold = SEIZED_HOLD;
  inst.by = by;
}

/** Has `on` got away from a restraint begun on him on his feet: stepped or turned past the action's limits, or out of reach? */
function slipped(s: Readonly<Soldier>, on: Readonly<Soldier>, from: NonNullable<Busy["on"]>, action: RestrainAction): boolean {
  const lim = action.behind;
  if (!lim) return true;
  if (smath.hypot(on.x - from.x, on.y - from.y) > lim.move) return true;
  if (Math.abs(angleDiff(from.aim, on.aim)) > lim.turn) return true;
  return smath.hypot(on.x - s.x, on.y - s.y) > action.reach + lim.move;
}

/**
 * One tick of a restraint under way, before its channel steps (sim/items/hands.ts): one begun on someone on his feet
 * is lost ("slipped") when he gets away — gone, stepped or turned past the limits —; else he bears `seized` at how far
 * the hands have got. Nothing for any other channel.
 */
export function keepRestraint(ctx: SimContext, s: Soldier): void {
  const b = s.busy;
  if (!b || b.what !== RESTRAIN || b.item === "") return;
  const def = ITEMS.find(b.item);
  const action = def ? restrainOf(def) : null;
  if (!def || !action) return;
  const on = restraining(ctx, s) as Soldier | null;
  if (b.on && (!on || slipped(s, on, b.on, action))) return cancelChannel(ctx, s, "slipped");
  if (on) seize(ctx, on, def.id, s.id, b.total > 0 ? 1 - b.left / b.total : 1);
}

/** E pressed by `s`: the first restraint it carries that has someone in reach starts on him. True when one did. */
export function restrainOnUse(ctx: SimContext, s: Soldier): boolean {
  for (const it of s.items) {
    const def = ITEMS.get(it.def);
    const action = restrainOf(def);
    if (action && begin(ctx, s, it, def, action, BUTTON.Use)) return true;
  }
  return false;
}

/** Restraints: a press starts the channel on whoever is in reach; done, he is restrained. Soldiers only. */
export const restrainBehaviour: ActionBehaviour<RestrainAction> = {
  kind: RESTRAIN,
  onPress: true,
  use(ctx, w, item, def, action, button) {
    if (w.soldier && item) begin(ctx, w.soldier, item, def, action, button.bit);
    return false;
  },
  botPress: () => "hold",
  finish(ctx, s, item, def, done) {
    const action = restrainOf(def);
    // Begun on him on his feet: on him, still there (keepRestraint saw he had not got away); else whoever the status holds.
    const on = !action ? null : done?.on ? (ctx.world.soldier(done.on.id) ?? null) : restrainTarget(ctx, s, action);
    if (!action || !on || !on.alive || statusAmount(on, action.status) > 0) return;
    // A knock-out (a sap's `hold`): for that long, nothing locked on him.
    if (action.hold !== undefined) {
      if (applyStatus(ctx, on, action.status, 1, { source: def.id, by: s.id, hold: action.hold })) announce(ctx, "takedown", { by: s.id, target: on.id, x: on.x, y: on.y, note: def.id });
      return;
    }
    // Held for good: the status's dose names its hold. One it does not take on (a spawn's protection) stays free.
    if (!applyStatus(ctx, on, action.status, 1, { source: def.id, by: s.id, hold: RESTRAINED_HOLD })) return;
    const cuffs = lockCuffs(ctx, s, on, item.def, action.status);
    announce(ctx, "caught", { by: s.id, target: on.id, entityId: cuffs.id, x: on.x, y: on.y, note: def.id });
  },
};
