/**
 * Before hooks intervene in a proposal; after hooks report a completed change or phase. Each receives plain data and
 * intervention hooks answer with one of:
 *
 * - nothing (`undefined`): let it be;
 * - `null`: cancel it (what cancelling means is said on each proposal);
 * - a record of **changes**: the fields to change, of those the point lets change (said on each). A field it does not
 *   let change, or a value of the wrong kind, is ignored.
 *
 * Several hooks at one point run in the order they were added; each sees the proposal as those before it left it.
 * Hooks run synchronously under the script's budget: keep them short. A throw or overrun leaves the proposal as it
 * was. Simulation hooks run inside the tick; server lifecycle and read-only query hooks can run outside it.
 */
import type { ControlProposals } from "./control-hooks";
import { addHook } from "./_runtime";
import type { Off } from "./types";

/** A blow about to land, before anything takes its share. Change `damage`; cancel: no blow at all. */
export interface DamageProposal {
  readonly targetId: number;
  readonly attackerId: number;
  readonly source: string;
  readonly damageType: string;
  readonly damage: number;
  readonly headshot: boolean;
}
/** A blow on a soldier after its armour: what it takes of health (`hp`) and kevlar (`armour`). Change either; cancel: nothing lands. */
export interface HurtProposal {
  readonly targetId: number;
  readonly attackerId: number;
  readonly source: string;
  readonly damageType: string;
  readonly headshot: boolean;
  readonly hp: number;
  readonly armour: number;
}
/** An amount about to be healed. Change `amount`; cancel: nothing healed. */
export interface HealProposal {
  readonly targetId: number;
  readonly amount: number;
  readonly source: string;
}
/** A dose of a status about to take. Change `amount`, `hold` (s); cancel: it does not take. */
export interface StatusApplyProposal {
  readonly targetId: number;
  readonly status: string;
  readonly amount: number;
  readonly hold: number;
  readonly source: string;
  readonly by: number;
}
/** A status that has faded out. Change `hold` (s) to keep it on; cancel: kept one tick more. */
export interface StatusExpireProposal {
  readonly targetId: number;
  readonly status: string;
  readonly hold: number;
}
/** The tick's start or end (`beforeStep`, `afterStep`): told, nothing asked. */
export interface StepInfo {
  readonly tick: number;
  readonly time: number;
}
/** A soldier joining. Change `team`; cancel: refused. */
export interface JoinProposal {
  readonly name: string;
  readonly isBot: boolean;
  readonly team: number;
}
/** How a soldier spawns ("join", "respawn", "round"). Change `x`, `y`, `angle`, `protection` (s), `kit` (item ids); cancel a respawn: it stays down. */
export interface SpawnProposal {
  readonly soldierId: number;
  readonly team: number;
  readonly why: "join" | "respawn" | "round";
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly protection: number;
  readonly kit: readonly string[];
}
/** A player's death about to happen. Change `killerId`, `source`, `headshot`; cancel: it survives at 1 hp. */
export interface DeathProposal {
  readonly victimId: number;
  readonly killerId: number;
  readonly source: string;
  readonly damageType: string;
  readonly headshot: boolean;
}
/** How long one who just died stays down (s; -1: until the mode brings it back). Change `delay`. */
export interface RespawnProposal {
  readonly soldierId: number;
  readonly delay: number;
}
/** A round about to go off. Change `damage` (per bullet/blow; -1: it deals none of its own) and `spreadScale`; cancel: a misfire. */
export interface FireProposal {
  readonly soldierId: number;
  readonly item: string;
  readonly uid: number;
  readonly damage: number;
  readonly spreadScale: number;
}
/** A reload about to start. Cancel: it does not. */
export interface ReloadProposal {
  readonly soldierId: number;
  readonly item: string;
  readonly uid: number;
  readonly mag: number;
  readonly reserve: number;
}
/** An item about to be picked up. Change `mag`, `reserve`; cancel: it stays. */
export interface PickupProposal {
  readonly soldierId: number;
  readonly entityId: number;
  readonly item: string;
  readonly mag: number;
  readonly reserve: number;
  readonly auto: boolean;
}
/** An item about to land loose. Change `speed` (m/s); cancel: it is gone. */
export interface DropProposal {
  readonly soldierId: number;
  readonly item: string;
  readonly uid: number;
  readonly speed: number;
}
/** E about to act on a thing (a door, a switch, a bomb …). Cancel: nothing is done. */
export interface InteractProposal {
  readonly soldierId: number;
  readonly entityId: number;
  readonly kind: string;
}
/** A purchase about to be made. Change `price`, or `refusal` (words the buyer is told); cancel: refused. */
export interface BuyProposal {
  readonly soldierId: number;
  readonly buy: string;
  readonly price: number;
  readonly refusal: string;
}
/** A foot coming down. Change `loud`, `far` (× its reach); cancel: silent. */
export interface FootstepProposal {
  readonly soldierId: number;
  readonly x: number;
  readonly y: number;
  readonly loud: boolean;
  readonly far: number;
}
/** A noise about to be made. Change `reach` (m), `loud` (0..1); cancel: not made. */
export interface NoiseProposal {
  readonly x: number;
  readonly y: number;
  readonly reach: number;
  readonly by: number;
  readonly source: string;
  readonly loud: number;
}
/** A round's phase about to change. Into "over", change `winner`, `reason`; cancel: the phase holds (asked again next tick). */
export interface RoundPhaseProposal {
  readonly mode: string;
  readonly round: number;
  readonly from: string;
  readonly to: string;
  readonly winner: number;
  readonly reason: string;
}
/** The match about to end. Change `winner` (-1: a draw); cancel: play goes on. */
export interface MatchEndProposal {
  readonly mode: string;
  readonly winner: number;
  readonly reason: string;
}
/** A living soldier stepped onto a zone, or off it ("site:A", "buy-zone:0", "script:<id>" …): told, nothing asked. */
export interface ZoneCrossing {
  readonly soldierId: number;
  readonly zone: string;
}
/** A line of chat about to be relayed. Change `text`, `team`; cancel: nobody hears it. */
export interface ChatProposal {
  readonly seatId: number;
  readonly soldierId: number;
  readonly name: string;
  readonly text: string;
  readonly team: boolean;
}
/** A client asks to watch, or to play for a side. Change `side`, `watch`, or `refusal`; cancel: refused. */
export interface TeamChangeProposal {
  readonly seatId: number;
  readonly soldierId: number;
  readonly side: number;
  readonly watch: boolean;
  readonly refusal: string;
}

/** Preferred hook names: before an intervention, after a completed change or phase. */
export interface TimedHooks {
  /** See DamageProposal for timing, changes and cancellation. */
  beforeDamage: DamageProposal;
  /** See HurtProposal for timing, changes and cancellation. */
  beforeHurt: HurtProposal;
  /** See HealProposal for timing, changes and cancellation. */
  beforeHeal: HealProposal;
  /** See StatusApplyProposal for timing, changes and cancellation. */
  beforeStatusApply: StatusApplyProposal;
  /** See StatusExpireProposal for timing, changes and cancellation. */
  beforeStatusExpire: StatusExpireProposal;
  /** At the beginning of a simulation step, after queued actions/time advancement, before thinking and movement. Notification; return values are ignored. */
  beforeStep: StepInfo;
  /** After simulation work and event delivery, before the host finishes its tick callbacks. Notification; return values are ignored. */
  afterStep: StepInfo;
  /** See JoinProposal for timing, changes and cancellation. */
  beforeJoin: JoinProposal;
  /** Before spawn finalization and its event. Respawns are proposed before placement; joins/rounds after mode placement. Change position, protection or kit; only a dead-player respawn can be cancelled. */
  beforeSpawnFinalize: SpawnProposal;
  /** See DeathProposal for timing, changes and cancellation. */
  beforeDeath: DeathProposal;
  /** Before assigning the dead player's respawn delay. Change delay (-1: kept down); cancellation retains the mode's delay. */
  beforeRespawnDelay: RespawnProposal;
  /** See FireProposal for timing, changes and cancellation. */
  beforeFire: FireProposal;
  /** See ReloadProposal for timing, changes and cancellation. */
  beforeReload: ReloadProposal;
  /** See PickupProposal for timing, changes and cancellation. */
  beforePickup: PickupProposal;
  /** See DropProposal for timing, changes and cancellation. */
  beforeDrop: DropProposal;
  /** See InteractProposal for timing, changes and cancellation. */
  beforeInteract: InteractProposal;
  /** See BuyProposal for timing, changes and cancellation. */
  beforeBuy: BuyProposal;
  /** See FootstepProposal for timing, changes and cancellation. */
  beforeFootstep: FootstepProposal;
  /** See NoiseProposal for timing, changes and cancellation. */
  beforeNoise: NoiseProposal;
  /** See RoundPhaseProposal for timing, changes and cancellation. */
  beforeRoundPhase: RoundPhaseProposal;
  /** See MatchEndProposal for timing, changes and cancellation. */
  beforeMatchEnd: MatchEndProposal;
  /** After a living soldier crosses into a zone at tick end. Notification; return values are ignored. */
  afterZoneEnter: ZoneCrossing;
  /** After a living soldier crosses out of a zone at tick end. Notification; return values are ignored. */
  afterZoneLeave: ZoneCrossing;
  /** See ChatProposal for timing, changes and cancellation. */
  beforeChat: ChatProposal;
  /** See TeamChangeProposal for timing, changes and cancellation. */
  beforeTeamChange: TeamChangeProposal;
  /** See SuicideProposal for timing, changes and cancellation. */
  beforeSuicide: SuicideProposal;
  /** Before equipping or holstering; change toUid to another usable carried item (-1: hands). Cancel keeps the current hand. */
  beforeWeaponSwitch: ControlProposals["weaponSwitch"];
  /** Before a held item secondary action; cancel suppresses it for this tick. */
  beforeSecondaryAction: ControlProposals["secondaryAction"];
  /** Before a fire mode, suppressor or zoom changes; cancel keeps its old mode. */
  beforeWeaponModeChange: ControlProposals["weaponModeChange"];
  /** Before applying voluntary movement. Change direction components (-1..1); cancel gives zero movement input, retaining physical drift. */
  beforeMove: ControlProposals["move"];
  /** Before the crouch amount changes; to is clamped to 0..1. Cancel preserves the amount. */
  beforeStanceChange: ControlProposals["stanceChange"];
  /** Notification after a living player changes tiles at tick end, including teleports. Return values are ignored. */
  afterTileChange: ControlProposals["tileChanged"];
  /** After hit zones/resistance are resolved, before soldier armour and health. Change damage/headshot; cancel discards the hit. */
  beforeHitApply: ControlProposals["hitResolve"];
  /** Before a projectile is created. Change velocity/fuse; cancel prevents creation and launch effects (the firing action may already spend ammo). */
  beforeProjectileLaunch: ControlProposals["projectileLaunch"];
  /** Before a detected collision applies bounce/stick/detonation. Change outgoing velocity; cancel passes through this tick. */
  beforeProjectileImpact: ControlProposals["projectileImpact"];
  /** Before a blast applies damage, push, sound or its explosion event. Cancel suppresses the blast. */
  beforeExplode: ControlProposals["explode"];
  /** Before ammunition/stack counts change. Cancel preserves all counts; a cancelled firing debit prevents the round. */
  beforeAmmoChange: ControlProposals["ammoChange"];
  /** Before give, take, transfer or strip changes inventory. Cancel refuses that operation. */
  beforeInventoryChange: ControlProposals["inventoryChange"];
  /** Before an aged loose item is removed. Cancel keeps it and retries next tick. */
  beforeItemExpire: ControlProposals["itemExpire"];
  /** Before a money balance changes; change to or cancel to preserve the balance. Existing match caps still apply. */
  beforeMoneyChange: ControlProposals["moneyChange"];
  /** Before team score or a player kills/assists counter changes; cancel preserves it. Match resets are excluded. */
  beforeScoreChange: ControlProposals["scoreChange"];
  /** Before assigning an eligible assist; replacement must be a roster identity hostile to the victim and not the killer. Cancel awards none. */
  beforeAssistCredit: ControlProposals["assistCredit"];
  /** Before validating and placing a building site, including each dragged line piece. Cancel places nothing. */
  beforeBuildAttempt: ControlProposals["buildAttempt"];
  /** Before a site becomes operational. Cancel holds construction below completion and retries while worked. */
  beforeConstructionComplete: ControlProposals["constructionComplete"];
  /** Before a building fitting begins and before it is committed; cancel prevents fitting. */
  beforeBuildingUpgrade: ControlProposals["buildingUpgrade"];
  /** Before damage is applied to a non-player body, after resistance. Cancel spares it. */
  beforeEntityDamage: ControlProposals["entityDamage"];
  /** Before lethal damage is applied to a non-player body. Cancel keeps it at at least one health and prevents destruction effects. */
  beforeEntityDestroy: ControlProposals["entityDestroy"];
  /** Before voluntary seat entry, exit or transfer. Cancel keeps the current seat; forced ejection/death bypasses this hook. */
  beforeSeatChange: ControlProposals["seatChange"];
  /** Before a sentry commits to a target; replacement must pass the sentry own target checks. Cancel selects nobody. */
  beforeTargetSelect: ControlProposals["targetSelect"];
  /** Before a bot command executes; changes are sanitized as normal commands. Cancel idles it for this step. */
  beforeBotAction: ControlProposals["botAction"];
  /** Before a bomb plant/defuse channel starts or a flag is taken. Change channel duration; cancel prevents starting. */
  beforeObjectiveStart: ControlProposals["objectiveStart"];
  /** Before a bomb plant/defuse channel or bomb fuse advances. Cancel holds progress for this tick. */
  beforeObjectiveProgress: ControlProposals["objectiveProgress"];
  /** Before planting, defusing, bomb detonation, flag capture or a beacon score. Cancel prevents its outcome and rewards. */
  beforeObjectiveComplete: ControlProposals["objectiveComplete"];
  /** Before a door opens, closes or unlocks; cancel keeps its state. Safety reopening for an occupied doorway cannot be cancelled. */
  beforeDoorStateChange: ControlProposals["doorStateChange"];
  /** Notification when a map/script zone is entered or left at tick end. Return values are ignored. */
  afterMapTrigger: ControlProposals["mapTrigger"];
  /** Before soldier visibility is returned to perception/bots. Cancel hides the target. This query hook cannot mutate match state. */
  beforeVisibilityCheck: ControlProposals["visibilityCheck"];
  /** Before changing a built-in or custom rule. value is JSON text; replacements must pass the original rule validator. Cancel keeps the old value. */
  beforeRuleChange: ControlProposals["ruleChange"];
  /** Before Player.rename changes a name. Change to or cancel; the final name is cleaned and limited to 32 characters. */
  beforeNameChange: ControlProposals["nameChange"];
  /** Before a registered script command executes. Cancel prevents its callback. */
  beforePlayerAction: ControlProposals["playerAction"];
  /** Server-only: before allocating a client seat. Cancel closes the connection. The address/name are unverified client information. */
  beforeConnectAttempt: ControlProposals["connectAttempt"];
  /** Server-only notification after a client enters the ready state. Return values are ignored. */
  afterClientReady: ControlProposals["clientReady"];
  /** Server-only: before accepting a spectator camera request; normal camera permissions still apply. Cancel keeps the old request. */
  beforeSpectatorTargetChange: ControlProposals["spectatorTargetChange"];
  /** Server-only: before an operator changes the map. Cancel keeps the current match. */
  beforeMapChange: ControlProposals["mapChange"];
  /** Server-only notification before graceful MatchServer.close. Return values are ignored; process crashes cannot fire it. */
  beforeServerStop: ControlProposals["serverStopping"];
}

/** Every hook point and its proposal, including deprecated names for SDK 1.x compatibility. */
export interface ScrimHooks extends ControlProposals, TimedHooks {
  /** @deprecated Use beforeDamage. */
  damage: DamageProposal;
  /** @deprecated Use beforeHurt. */
  hurt: HurtProposal;
  /** @deprecated Use beforeHeal. */
  heal: HealProposal;
  /** @deprecated Use beforeStatusApply. */
  statusApply: StatusApplyProposal;
  /** @deprecated Use beforeStatusExpire. */
  statusExpire: StatusExpireProposal;
  /** @deprecated Use beforeStep. */
  preStep: StepInfo;
  /** @deprecated Use afterStep. */
  postStep: StepInfo;
  /** @deprecated Use beforeJoin. */
  join: JoinProposal;
  /** @deprecated Use beforeSpawnFinalize. */
  spawn: SpawnProposal;
  /** @deprecated Use beforeDeath. */
  death: DeathProposal;
  /** @deprecated Use beforeRespawnDelay. */
  respawnDelay: RespawnProposal;
  /** @deprecated Use beforeFire. */
  fire: FireProposal;
  /** @deprecated Use beforeReload. */
  reload: ReloadProposal;
  /** @deprecated Use beforePickup. */
  pickup: PickupProposal;
  /** @deprecated Use beforeDrop. */
  drop: DropProposal;
  /** @deprecated Use beforeInteract. */
  interact: InteractProposal;
  /** @deprecated Use beforeBuy. */
  buy: BuyProposal;
  /** @deprecated Use beforeFootstep. */
  footstep: FootstepProposal;
  /** @deprecated Use beforeNoise. */
  noise: NoiseProposal;
  /** @deprecated Use beforeRoundPhase. */
  roundPhase: RoundPhaseProposal;
  /** @deprecated Use beforeMatchEnd. */
  matchEnd: MatchEndProposal;
  /** @deprecated Use afterZoneEnter. */
  zoneEnter: ZoneCrossing;
  /** @deprecated Use afterZoneLeave. */
  zoneLeave: ZoneCrossing;
  /** @deprecated Use beforeChat. */
  chat: ChatProposal;
  /** @deprecated Use beforeTeamChange. */
  teamChange: TeamChangeProposal;
  /** @deprecated Use beforeSuicide. */
  suicide: SuicideProposal;
}

/** A hook point's name. */
export type HookPoint = keyof ScrimHooks;

/** What a hook answers (see the file's comment). */
export type HookAnswer<P> = { -readonly [K in keyof P]?: P[K] } | null | undefined | void;

/** Register a before intervention or an after notification. Prefer the explicit timing names in TimedHooks. */
export function hook<K extends HookPoint>(point: K, fn: (p: ScrimHooks[K]) => HookAnswer<ScrimHooks[K]>): Off {
  return addHook(point, fn as (p: never) => unknown);
}

/** A player requests suicide. Cancel (`null`) or set `refusal` to keep their life and inventory unchanged. */
export interface SuicideProposal {
  readonly soldierId: number;
  readonly refusal: string;
}
