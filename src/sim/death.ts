import { hostile } from "./teams/teams";
import { control } from "./hooks/control";
/**
 * A soldier's death (PLAN §4), apart from the damage that caused it
 * (sim/damage/damage.ts): the reload and scope stop, the body stops where it
 * stands, its death is counted, who helped the killer is found (the assist,
 * sim/assists.ts); then its game mode's rules (sim/teams/modes.ts): what the
 * kill scores (`onKill`: the sandbox's — an enemy's kill, not a friend's or
 * yourself, for the killer and its team, and the assist for its assister,
 * sim/teams/teams.ts), how long it stays down (`respawnDelay`: the respawn
 * clock, sim/respawn.ts brings it back); the `death` event; the statuses
 * that do not outlast death end; and what the body leaves (`onDeath`: the
 * sandbox's is the gun in hand flying loose along the killing blow, a little
 * to one side, clear of the body — `dropOnDeath`, which also lets go of what lies as a thing of its own: the bomb).
 */
import { ITEMS } from "./content";
import type { SimContext } from "./context";
import type { DamageInfo } from "./damage/damage";
import { endStatusesAtDeath } from "./damage/status";
import { spawnDrop } from "./drops";
import { ALERT, ALERT_WHY, setAlert } from "./guards/alert";
import { flungAtDeath, held, NO_ITEM, unstow, wieldedDef, type ItemInstance } from "./items/inventory";
import { setScope } from "./loadout";
import { cosmeticRandom } from "./random";
import { cancelChannel } from "./items/channel";
import { letGoOfAll, liesAlone } from "./items/lies";
import { cancelReload } from "./items/reload";
import { letGoOnDeath } from "./items/throw";
import { releaseTrigger } from "./items/trigger";
import { ownHands } from "./items/wielder";
import { leaveSeat } from "./seats/seats";
import { assistOf, clearLedger } from "./assists";
import { NO_RESPAWN } from "./respawn";
import type { Soldier } from "./state";
import { creditOf } from "./summons/bond";
import { noteFall } from "./summons/remains";
import { modeOf, respawnDelayOf } from "./teams/mode-registry";
import { disarmAtDeath } from "./armour/wear";
import { askDeath, askRespawnDelay } from "./hooks/life";

/**
 * Throw speeds (m/s) of the gun a soldier dies with: it flies past where the
 * body falls and off to one side of the blow (`side`, rad, either way), so it
 * comes to rest clear of the corpse (the body lies ~1.9 m along the blow,
 * rig/death.ts).
 */
export const DEATH_FLING = { speed: 3.4, up: 1.5, side: [0.4, 0.6] } as const;

/**
 * Death: the reload and scope stop, the body stops where it stands, the mode
 * scores it, the respawn clock starts, and the mode says what the body leaves
 * (the sandbox: the weapon in hand falls along the killing blow). `switched`:
 * its player changed sides (sim/presence.ts `leaveSide`: CS's team change) —
 * nobody's kill, no assist, nothing scored, and the feed names nobody.
 */
export function killSoldier(ctx: SimContext, victim: Soldier, killing: DamageInfo, switched = false): void {
  // A player's death (not a summon's, not a change of sides): its hooks may credit another, or let it live at 1 hp.
  const blow = switched || victim.summon !== null ? killing : askDeath(ctx, ctx.hooks.death, victim, killing);
  if (!blow) {
    victim.hp = Math.max(1, victim.hp);
    return;
  }
  const mode = modeOf(ctx);
  // Whose kill it is: a summon's is its master's, with the item that raised it (sim/summons/bond.ts).
  const info = creditOf(ctx.state, blow);
  // A summon is no player (sim/summons/summon.ts): its death scores for nobody, and nothing brings it back.
  const player = victim.summon === null;
  // (A side changed: the life is counted — it is its body's —, and nobody scores it.)
  const scored = player && !switched;
  // Out of any seat it held: its gun lets go, the seat empties (sim/seats/seats.ts); the body falls where it stood.
  leaveSeat(ctx, victim, "died");
  cancelChannel(ctx, victim);
  // A blast vest arming goes off no more (sim/armour/vest.ts).
  disarmAtDeath(ctx, victim);
  cancelReload(ctx, victim);
  setScope(ctx, victim, 0);
  // A burst under way ends, a charge is lost (sim/items/trigger.ts).
  if (victim.burstLeft > 0 || victim.charge > 0) releaseTrigger(ctx, ownHands(victim), wieldedDef(victim));
  // A throw being wound (the pin out) lets what was in hand go live where the body falls (sim/items/throw.ts).
  letGoOnDeath(ctx, victim);
  // A guard that falls is calm, and notices nobody (sim/guards/alert.ts: said, if its alert was up).
  setAlert(ctx, victim, ALERT.Calm, victim.x, victim.y, ALERT_WHY.Clear);
  victim.notice = 0;
  victim.alive = false;
  victim.hp = 0;
  victim.vx = 0;
  victim.vy = 0;
  victim.drawTimer = 0;
  victim.grenadeHold = 0;
  victim.actionTimer = 0;
  victim.deaths++;
  // Its body lies where it fell, for a while (sim/summons/remains.ts: what may be raised).
  noteFall(ctx, victim, info.angle);
  // Who helped (sim/assists.ts: 41+ damage, or the flash it dies blinded by); its part in this life is over.
  let assist = scored ? assistOf(ctx, victim, info.attackerId) : null;
  if (assist && ctx.hooks.assistCredit.size) {
    const p = control(ctx, "assistCredit", { victimId: victim.id, killerId: info.attackerId, soldierId: assist.id, flash: assist.flash });
    const by = p ? ctx.world.soldier(p.soldierId) : undefined;
    assist = p && by && by.id !== info.attackerId && by.id !== victim.id && hostile(ctx.state, by, victim) ? { id: by.id, flash: p.flash } : null;
  }
  clearLedger(victim);
  // What it scores, and for whom (the sandbox: an enemy's kill, for the killer and its team; the assist).
  if (scored) mode.onKill(ctx, victim, info, ctx.state.mode.state, assist);
  // (How long it stays down: its mode's, unless the hooks say otherwise — sim/hooks/life.ts.)
  victim.respawnTimer = player ? askRespawnDelay(ctx, ctx.hooks.respawnDelay, victim, respawnDelayOf(ctx, victim) ?? NO_RESPAWN) : NO_RESPAWN;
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
    ...(assist ? { assisterId: assist.id, flashAssist: assist.flash } : {}),
    ...(victim.summon ? { summon: victim.summon.item } : {}),
    ...(switched ? { switched: true as const } : {}),
  });
  // Burning, bleeding … end with it; the whiteout and the ringing fade while it is down (sim/damage/status.ts).
  endStatusesAtDeath(ctx, victim);
  // What the body leaves (the sandbox: the gun in hand, flung along the blow) — a summon's goes with it.
  if (player) mode.onDeath?.(ctx, victim, info, ctx.state.mode.state);
}

/** A gun: what a death flings (`droppable` true; not what lies as a thing of its own: that is let go of whole, below). */
const droppable = (it: ItemInstance): boolean => flungAtDeath(ITEMS.get(it.def)) && !liesAlone(it.def);

/** The gun a dead soldier lets go of: the one in hand, else the first one carried (by category: the primary, then the sidearm). */
function deathItem(s: Soldier): ItemInstance | null {
  const inHand = held(s);
  if (inHand && droppable(inHand)) return inHand;
  return s.items.find(droppable) ?? null;
}

/** A dead soldier's gun flies loose along the killing blow (out of its hands: they hold nothing now). */
export function dropOnDeath(ctx: SimContext, s: Soldier, angle: number): void {
  // What lies as a thing of its own (the bomb) is let go of where the body falls, wherever it was carried.
  letGoOfAll(ctx, s, "died");
  const item = deathItem(s);
  if (!item) return;
  unstow(s, item.uid);
  if (s.hand === item.uid) s.hand = NO_ITEM;
  const st = ctx.state;
  const [least, most] = DEATH_FLING.side;
  const side = (cosmeticRandom(st) < 0.5 ? -1 : 1) * (least + (most - least) * cosmeticRandom(st));
  spawnDrop(ctx, s, item, angle + side, DEATH_FLING);
}
