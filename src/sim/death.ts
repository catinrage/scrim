/**
 * A soldier's death (PLAN §4) — the game's rules for it, apart from the
 * damage that caused it (sim/damage/damage.ts): the reload and scope stop,
 * the body stops where it stands, the score counts it (an enemy's: not a
 * friend's or yourself, sim/teams/teams.ts), the respawn clock starts
 * (sim/respawn.ts brings it back), the statuses that do not outlast death
 * end, and the gun in hand flies loose along the killing blow, a little to
 * one side, clear of the body. The foundation's Sandbox mode takes the
 * scoring and the flung gun as its `onKill` (docs/design/foundation.md §3.9).
 */
import { ITEMS } from "./content";
import type { SimContext } from "./context";
import type { DamageInfo } from "./damage/damage";
import { endStatusesAtDeath } from "./damage/status";
import { spawnDrop } from "./drops";
import { held, heldDef, NO_ITEM, unstow, type ItemInstance } from "./items/inventory";
import { setScope } from "./loadout";
import { nextRandom } from "./random";
import { cancelChannel } from "./items/channel";
import { cancelReload } from "./items/reload";
import { releaseTrigger } from "./items/trigger";
import { ownHands } from "./items/wielder";
import { leaveSeat } from "./seats/seats";
import type { Soldier } from "./state";
import { hostile, score } from "./teams/teams";

/**
 * Throw speeds (m/s) of the gun a soldier dies with: it flies past where the
 * body falls and off to one side of the blow (`side`, rad, either way), so it
 * comes to rest clear of the corpse (the body lies ~1.9 m along the blow,
 * rig/death.ts).
 */
export const DEATH_FLING = { speed: 3.4, up: 1.5, side: [0.4, 0.6] } as const;

/**
 * Death: the reload and scope stop, the body stops where it stands, the score
 * counts it (an enemy's, for the killer and its team), the respawn clock starts, and the
 * weapon in hand falls along the killing blow.
 */
export function killSoldier(ctx: SimContext, victim: Soldier, info: DamageInfo): void {
  const st = ctx.state;
  // Out of any seat it held: its gun lets go, the seat empties (sim/seats/seats.ts); the body falls where it stood.
  leaveSeat(ctx, victim, "died");
  cancelChannel(ctx, victim);
  cancelReload(ctx, victim);
  setScope(ctx, victim, 0);
  // A burst under way ends, a charge is lost (sim/items/trigger.ts).
  if (victim.burstLeft > 0 || victim.charge > 0) releaseTrigger(ctx, ownHands(victim), heldDef(victim));
  victim.alive = false;
  victim.hp = 0;
  victim.vx = 0;
  victim.vy = 0;
  victim.drawTimer = 0;
  victim.grenadeHold = 0;
  victim.actionTimer = 0;
  victim.deaths++;
  const killer = st.soldiers.find((o) => o.id === info.attackerId);
  // A kill of an enemy scores, for the killer and its team (sim/teams/teams.ts): not a friend's, a neutral's, its own.
  if (killer && hostile(st, killer, victim)) {
    killer.kills++;
    score(st, killer.team);
  }
  victim.respawnTimer = victim.isBot ? st.rules.botRespawnDelay : st.rules.respawnDelay;
  ctx.emit("death", {
    victimId: victim.id,
    victimKind: "soldier",
    killerId: info.attackerId,
    source: info.source,
    x: victim.x,
    y: victim.y,
    angle: info.angle,
    headshot: info.headshot ?? false,
    damageType: info.type,
  });
  // Burning, bleeding … end with it; the whiteout and the ringing fade while it is down (sim/damage/status.ts).
  endStatusesAtDeath(ctx, victim);
  dropOnDeath(ctx, victim, info.angle);
}

/** A gun: what G drops and a death flings. */
const droppable = (it: ItemInstance): boolean => ITEMS.get(it.def).droppable;

/** The gun a dead soldier lets go of: the one in hand, else the first one carried (by category: the primary, then the sidearm). */
function deathItem(s: Soldier): ItemInstance | null {
  const inHand = held(s);
  if (inHand && droppable(inHand)) return inHand;
  return s.items.find(droppable) ?? null;
}

/** A dead soldier's gun flies loose along the killing blow (out of its hands: they hold nothing now). */
export function dropOnDeath(ctx: SimContext, s: Soldier, angle: number): void {
  const item = deathItem(s);
  if (!item) return;
  unstow(s, item.uid);
  if (s.hand === item.uid) s.hand = NO_ITEM;
  const st = ctx.state;
  const [least, most] = DEATH_FLING.side;
  const side = (nextRandom(st) < 0.5 ? -1 : 1) * (least + (most - least) * nextRandom(st));
  spawnDrop(ctx, s, item, angle + side, DEATH_FLING);
}
