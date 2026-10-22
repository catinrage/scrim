/**
 * Hooks: what is about to happen, put to the script before it does — a **proposal** (plain data) its hook reads and
 * answers with one of:
 *
 * - nothing (`undefined`): let it be;
 * - `null`: cancel it (what cancelling means is said on each proposal);
 * - a record of **changes**: the fields to change, of those the point lets change (said on each). A field it does not
 *   let change, or a value of the wrong kind, is ignored.
 *
 * Several hooks at one point run in the order they were added; each sees the proposal as those before it left it.
 * A hook runs inside the tick, synchronously, under the script's budget: keep it short — a hook that throws or runs
 * over leaves the proposal as it was.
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
/** The tick's start or end (`preStep`, `postStep`): told, nothing asked. */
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

/** Every hook point and its proposal. */
export interface ScrimHooks extends ControlProposals {
  damage: DamageProposal;
  hurt: HurtProposal;
  heal: HealProposal;
  statusApply: StatusApplyProposal;
  statusExpire: StatusExpireProposal;
  preStep: StepInfo;
  postStep: StepInfo;
  join: JoinProposal;
  spawn: SpawnProposal;
  death: DeathProposal;
  respawnDelay: RespawnProposal;
  fire: FireProposal;
  reload: ReloadProposal;
  pickup: PickupProposal;
  drop: DropProposal;
  interact: InteractProposal;
  buy: BuyProposal;
  footstep: FootstepProposal;
  noise: NoiseProposal;
  roundPhase: RoundPhaseProposal;
  matchEnd: MatchEndProposal;
  zoneEnter: ZoneCrossing;
  zoneLeave: ZoneCrossing;
  chat: ChatProposal;
  teamChange: TeamChangeProposal;
  suicide: SuicideProposal;
}

/** A hook point's name. */
export type HookPoint = keyof ScrimHooks;

/** What a hook answers (see the file's comment). */
export type HookAnswer<P> = { -readonly [K in keyof P]?: P[K] } | null | undefined | void;

/** Put what is about to happen at `point` to `fn` (see the file's comment). */
export function hook<K extends HookPoint>(point: K, fn: (p: ScrimHooks[K]) => HookAnswer<ScrimHooks[K]>): Off {
  return addHook(point, fn as (p: never) => unknown);
}

/** A player requests suicide. Cancel (`null`) or set `refusal` to keep their life and inventory unchanged. */
export interface SuicideProposal {
  readonly soldierId: number;
  readonly refusal: string;
}
