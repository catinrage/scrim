// Made by tools/script-api.ts from src/script/guest/ (the API's own source) — do not edit.
// Scrim's script API v1: put this file beside your scripts (or name it in your tsconfig's "types").

declare module "scrim" {
  /**
   * The values the API speaks in. Everything a script keeps or is told is plain data: what JSON holds.
   */
  /** A value a script may keep (in the match's store, a player's data, the saved store) or send. */
  export type Json = null | boolean | number | string | readonly Json[] | {
      readonly [key: string]: Json;
  };
  /** A point on the map, in metres (x east, y south). */
  export interface Vec {
      readonly x: number;
      readonly y: number;
  }
  /** The way to take a handler off again (a listener, a hook, a timer). */
  export type Off = () => void;
  /** Where an event was told: the tick it happened in, and its number in that tick. */
  export interface Stamp {
      readonly tick: number;
      readonly seq: number;
  }
  /**
   * Who may know a key a script keeps (`show`). By default nobody but the server.
   * - "public": everyone;
   * - "team": of a player's data, its side;
   * - "owner": of a player's data, its own player;
   * - "presence": of a player's (an entity's) data, whoever sees its body (it);
   * - "server": nobody but the server (takes a showing back).
   */
  export type Visibility = "public" | "team" | "owner" | "presence" | "server";
  /** A rule's value: a number, a switch, or a word. */
  export type RuleValue = number | boolean | string;

  /** The API's version (semver), apart from the rest so that the host reads it without the guest's natives. */
  export const API_VERSION = "1.8.0";

  /** This API's version (semver): a script written for 1.x runs on any 1.y with y ≥ x. */
  /** Ticks a second: the match is stepped at this rate, always. */
  export const TICK_RATE = 64;
  /** The tick under way (the match's clock: it never goes back, but a restart starts it again). */
  export function tick(): number;
  /** Seconds of the match (tick / TICK_RATE). */
  export function seconds(): number;
  /** The script's id (its file's name, without its extension). */
  export function scriptId(): string;
  /** The script's own dice: a stream of the match's (seeded by it and the script's id), replayed exactly. */
  export interface Dice {
      /** A number in [0, 1). */
      random(): number;
      /** A number in [min, max). */
      range(min: number, max: number): number;
      /** A whole number from `min` to `max`, both included. */
      int(min: number, max: number): number;
      /** True with probability `p`. */
      chance(p: number): boolean;
      /** One of `list` (undefined for an empty one). */
      pick<T>(list: readonly T[]): T | undefined;
      /** A shuffled copy of `list`. */
      shuffle<T>(list: readonly T[]): T[];
  }
  export const dice: Dice;
  /**
   * The match's maths (the sim's own `smath`): the same bits in every engine. `Math.sqrt`, `Math.abs`, `Math.floor`
   * and the like are exact everywhere and may be used as they are; the transcendental `Math.*` are not — use these.
   */
  export interface ScrimMath {
      sin(x: number): number;
      cos(x: number): number;
      tan(x: number): number;
      asin(x: number): number;
      acos(x: number): number;
      atan(x: number): number;
      atan2(y: number, x: number): number;
      exp(x: number): number;
      log(x: number): number;
      pow(x: number, y: number): number;
      cbrt(x: number): number;
      hypot(x: number, y: number): number;
      hypot3(x: number, y: number, z: number): number;
  }
  export const math: ScrimMath;
  /** Words for the server's log (and its operator's console), with the script's name. `console`'s `log` says the same. */
  export function log(...words: unknown[]): void;
  /** Words for the server's log as a warning. */
  export function warn(...words: unknown[]): void;

  /** The typed events (see the file's comment). */
  export interface ScrimEvents {
      /** A soldier (re)spawned. */
      spawn: {
          readonly soldierId: number;
          readonly team: number;
          readonly x: number;
          readonly y: number;
          readonly angle: number;
      };
      /** A body died (`victimKind` "soldier"; a dummy fell over). `killerId` -1: the world. */
      death: {
          readonly victimId: number;
          readonly victimKind: string;
          readonly killerId: number;
          readonly source: string;
          readonly x: number;
          readonly y: number;
          readonly angle: number;
          readonly headshot: boolean;
          readonly damageType?: string;
          readonly assisterId?: number;
          /** A summon's (no player's death), or a change of sides (no blow): present only then. */
          readonly summon?: string;
          readonly switched?: true;
      };
      /** A blow landed: what it took of health (`damage`) and of kevlar. */
      hit: {
          readonly targetId: number;
          readonly targetKind: string;
          readonly attackerId: number;
          readonly source: string;
          readonly damage: number;
          readonly armourDamage: number;
          readonly hpLeft: number;
          readonly x: number;
          readonly y: number;
          readonly headshot: boolean;
          readonly damageType?: string;
      };
      /** A round went off (a gun, per shot). */
      shot: {
          readonly soldierId: number;
          readonly weapon: string;
          readonly x: number;
          readonly y: number;
          readonly angle: number;
          readonly mag: number;
      };
      /** A reload's stage ("start" … "done", "cancel"). */
      reload: {
          readonly soldierId: number;
          readonly weapon: string;
          readonly stage: string;
      };
      /** A weapon was taken off the floor (or a rack). */
      pickup: {
          readonly soldierId: number;
          readonly dropId: number;
          readonly weapon: string;
      };
      /** A weapon was let go. */
      drop: {
          readonly soldierId: number;
          readonly dropId: number;
          readonly weapon: string;
          readonly x: number;
          readonly y: number;
      };
      /** An item was given (the sandbox's Give, a script's). */
      give: {
          readonly soldierId: number;
          readonly item: string;
      };
      /** A soldier switched what is in its hand. */
      switch: {
          readonly soldierId: number;
          readonly slot: number;
          readonly from: string | null;
          readonly to: string;
      };
      /** Something was healed. */
      heal: {
          readonly targetId: number;
          readonly targetKind: string;
          readonly amount: number;
          readonly hpLeft: number;
          readonly source: string;
      };
      /** A status took (burning, blinded …), and one ended. */
      status: {
          readonly targetId: number;
          readonly status: string;
          readonly amount: number;
          readonly hold: number;
          readonly source: string;
          readonly by: number;
      };
      statusEnd: {
          readonly targetId: number;
          readonly status: string;
          readonly reason: string;
      };
      /** A grenade or a shell burst. */
      explode: {
          readonly grenadeId: number;
          readonly ownerId: number;
          readonly x: number;
          readonly y: number;
          readonly radius: number;
      };
      /** A soldier left the match. */
      leave: {
          readonly soldierId: number;
      };
      /** A player went away, came back, or left for good. */
      presence: {
          readonly soldierId: number;
          readonly name: string;
          readonly team: number;
          readonly what: string;
      };
      /** The match's mode said something: a match began ("start") or ended ("end", won by `winner`). */
      mode: {
          readonly mode: string;
          readonly what: string;
          readonly winner: number;
          readonly match: number;
      };
      /** Money changed hands (Strike). */
      money: {
          readonly soldierId: number;
          readonly amount: number;
          readonly money: number;
          readonly why: string;
          readonly item: string;
      };
      /** Strike's rounds: "freeze", "live", "over" (won by `team`) … */
      strike: {
          readonly what: string;
          readonly round: number;
          readonly team: number;
          readonly side: number;
          readonly by: number;
          readonly value: number;
          readonly note: string;
      };
      /** The world was reset for a new round (or the next match). */
      roundReset: {
          readonly mode: string;
          readonly cleared: number;
          readonly restored: number;
      };
      /** The match began again from its first tick (a restart). */
      reset: {
          readonly seed: number;
      };
  }
  /** A typed event's type. */
  export type ScrimEventType = keyof ScrimEvents;
  /** Hear events of `type` from now on (see the file's comment). */
  export function on<K extends ScrimEventType>(type: K, fn: (e: ScrimEvents[K], at: Stamp) => void): Off;
  export function on(type: string, fn: (e: {
      readonly [key: string]: unknown;
  }, at: Stamp) => void): Off;
  /** Hear every event of the game (its type, its fields, its stamp). */
  export function onAny(fn: (type: string, e: {
      readonly [key: string]: unknown;
  }, at: Stamp) => void): Off;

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
  export interface ScrimHooks {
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
  export type HookAnswer<P> = {
      -readonly [K in keyof P]?: P[K];
  } | null | undefined | void;
  /** Put what is about to happen at `point` to `fn` (see the file's comment). */
  export function hook<K extends HookPoint>(point: K, fn: (p: ScrimHooks[K]) => HookAnswer<ScrimHooks[K]>): Off;
  /** A player requests suicide. Cancel (`null`) or set `refusal` to keep their life and inventory unchanged. */
  export interface SuicideProposal {
      readonly soldierId: number;
      readonly refusal: string;
  }

  /**
   * Per-player tuning: each a multiplier (1: as the game has it), but `hpMax` (hit points) and `hide`/`stealth`.
   * Set what changes (`tune`); a field set to `null` goes back to the game's.
   */
  export interface PlayerTune {
      /** Top speed. */
      readonly speed?: number | null;
      /** The spread of what it fires (> 1 is worse). */
      readonly accuracy?: number | null;
      /** Rate of fire (2: twice as fast). */
      readonly fireRate?: number | null;
      /** Reload speed (2: reloads in half the time). */
      readonly reload?: number | null;
      /** Raising what it switches to (0.5: twice as fast). */
      readonly draw?: number | null;
      /** Damage it deals, and damage it takes. */
      readonly dealt?: number | null;
      readonly taken?: number | null;
      /** Its most hit points (healing tops up to it; it spawns with it). */
      readonly hpMax?: number | null;
      /** Its enemies make it out only within this many metres (0: hidden from everyone farther than touching). */
      readonly hide?: number | null;
      /** How see-through it is to its enemies, 0 (whole) .. 1. */
      readonly stealth?: number | null;
  }
  /** An item a player carries. */
  export interface CarriedItem {
      /** The exact carried instance, usable for a lossless handover. */
      readonly uid: number;
      readonly item: string;
      /** Rounds in it, and in reserve (0 for what has none); how many of it (a stack). */
      readonly mag: number;
      readonly reserve: number;
      readonly count: number;
      /** It is the one in hand. */
      readonly held: boolean;
  }
  export type BotDirective = ({
      readonly kind: "follow";
      readonly target: number;
  } | {
      readonly kind: "defend" | "hold";
      readonly x: number;
      readonly y: number;
  }) & {
      readonly radius?: number;
      readonly offset?: number;
  };
  /** What a player's data holds: its own per-player values, under the script's keys (see `show` for who may know them). */
  export interface PlayerData {
      get(key: string): Json | undefined;
      /** Keep `value` (JSON; copied) under `key`; undefined deletes it. */
      set(key: string, value: Json | undefined): void;
      keys(): string[];
  }
  /** A soldier of the match (see the file's comment). */
  export class Player {
      readonly id: number;
      constructor(id: number);
      /** It is in the match. */
      get exists(): boolean;
      get name(): string;
      /** Its team: an index into `match.teams()`. */
      get team(): number;
      get isBot(): boolean;
      /** A temporary actor raised by another player, with no player seat. */
      get isSummon(): boolean;
      get alive(): boolean;
      get hp(): number;
      set hp(v: number);
      /** Its most hit points (its body's, or its tuning's). */
      get hpMax(): number;
      /** Its kevlar's points. */
      get armour(): number;
      set armour(v: number);
      get x(): number;
      get y(): number;
      get position(): Vec;
      /** Where it aims (radians, 0 east, π/2 south). */
      get aim(): number;
      set aim(v: number);
      get kills(): number;
      set kills(v: number);
      get deaths(): number;
      set deaths(v: number);
      get assists(): number;
      /** Its money (a mode with a shop: Strike). */
      get money(): number;
      set money(v: number);
      /** Its skin: an index into its team's looks. */
      get skin(): number;
      set skin(v: number);
      /** Its body's radius (m). */
      get radius(): number;
      /** The item in its hand ("" for none). */
      get held(): string;
      /** It is crouched (0 standing .. 1). */
      get crouch(): number;
      /** Seconds of spawn protection left. */
      get protection(): number;
      set protection(v: number);
      /** What it carries. */
      items(): CarriedItem[];
      /** Does it carry `item`? */
      has(item: string): boolean;
      /** Heal it by `amount` (up to its most): what it gained. */
      heal(amount: number): number;
      /** Hurt it as a blow of `amount` would, `by` (a player's id; -1 the world) of damage type `type`: what it lost. */
      damage(amount: number, by?: number, type?: string): number;
      /** Kill it now (credited to `by`; -1 the world). False: it was not alive. */
      kill(by?: number): boolean;
      /** Bring it back now, where its mode spawns it (a dead one). False: it is alive, or there is no room. */
      respawn(): boolean;
      /** Put it at (x, y), at rest. */
      teleport(x: number, y: number): boolean;
      /** Give it a fresh `item` (raised): false for no such item, or a dead player. */
      give(item: string): boolean;
      /** Move one exact item (one from a stack) to a nearby friendly player with free inventory space. */
      transferTo(other: Player, uid: number): boolean;
      /** Direct a bot this script spawned. It keeps ordinary perception, combat and pathfinding. */
      order(order: BotDirective | null): boolean;
      /** Take `item` from it (one of a stack): false if it has none. */
      take(item: string): boolean;
      /** Take everything it carries (`keep`: but these). */
      strip(keep?: readonly string[]): void;
      /** Fill its magazines and reserves. */
      refill(): void;
      /** Set what is in its `item`: `mag` rounds loaded and `reserve` spare (absent: as it is). False: it has no such item. */
      ammo(item: string, mag: number, reserve?: number): boolean;
      /** Hold it where it stands, its hands empty of use, for `seconds` (Infinity: until `unfreeze`). */
      freeze(seconds?: number): void;
      unfreeze(): void;
      /** Dose it with status `status` ("burning", "blinded", "stunned" …): `amount` (1: full), held `hold` s. */
      /** End one active status, such as bleeding after a field treatment. */
      clearStatus(status: string): boolean;
      status(status: string, amount?: number, hold?: number): boolean;
      /** Hide it from its enemies beyond `within` m (and make it `stealth` see-through); `hide(null)` shows it again. */
      hide(within?: number | null, stealth?: number): void;
      /** Its body's radius (m: 0.2 .. 2). */
      resize(radius: number): boolean;
      /** Move it to `team` (a team in play): it keeps its life and what it carries. */
      setTeam(team: number): boolean;
      /** Tune it (see `PlayerTune`): the fields given change. */
      tune(t: PlayerTune): boolean;
      /** Its tuning now (only what is set). */
      tuning(): PlayerTune;
      /** Can it see `other` (eye to eye: walls, smoke)? */
      sees(other: Player): boolean;
      /** Is it the same player as `other`? */
      is(other: Player | null | undefined): boolean;
      /** Its data, kept per player by this script (see `show`). */
      get data(): PlayerData;
      /** A line in its chat, from the server. */
      tell(text: string): void;
      /** Words in the middle of its screen, a moment. */
      centerPrint(text: string): void;
  }
  /** Which players a query takes. */
  export interface PlayerFilter {
      readonly team?: number;
      readonly alive?: boolean;
      readonly bots?: boolean;
  }
  /** The player of number `id`, or null: no such player. */
  export function player(id: number): Player | null;
  /** The match's players. */
  export const players: Readonly<{
      /** Spawn a script-owned bot in an actor's body (64 per script). Null for an invalid or blocked position. */
      spawn(team: number, actor: string, name: string, x: number, y: number): Player | null;
      /** Remove a bot this script spawned. Human players and another script's actors cannot be removed. */
      remove(who: Player | number): boolean;
      /** Everyone in the match, in the roster's order (or those `filter` takes). */
      all(filter?: PlayerFilter): Player[];
      /** The living (of `team`, given one). */
      alive(team?: number): Player[];
      /** Those of `team`. */
      ofTeam(team: number): Player[];
      /** Those within `r` m of (x, y), nearest first. */
      near(x: number, y: number, r: number, filter?: PlayerFilter): Player[];
      /** The one called `name` (any case), or null. */
      named(name: string): Player | null;
      /** How many there are (that `filter` takes). */
      count(filter?: PlayerFilter): number;
  }>;

  /** A thing of the world (see the file's comment). */
  export class Entity {
      readonly id: number;
      constructor(id: number);
      get exists(): boolean;
      /** Its kind ("pickup", "grenade", "smoke", "vehicle", "door" …). */
      get kind(): string;
      get x(): number;
      get y(): number;
      get position(): Vec;
      /** Whose it is (a player's number; -1: nobody's). */
      get owner(): number;
      get team(): number;
      /** The item it is (a weapon lying loose: "ak47"), its definition (a vehicle's "humvee"), or "". */
      get def(): string;
      /** Take it out of the world. */
      remove(): boolean;
      /** Put it at (x, y). */
      moveTo(x: number, y: number): boolean;
      /** What this script keeps of it (see `show`: "presence" lets whoever sees it know). */
      get data(): {
          get(key: string): Json | undefined;
          set(key: string, value: Json | undefined): void;
      };
  }
  /** A zone of the script's own: a disc of `r`, or a `w` × `h` box turned `angle`. */
  export interface ZoneShape {
      readonly x: number;
      readonly y: number;
      readonly r?: number;
      readonly w?: number;
      readonly h?: number;
      readonly angle?: number;
  }
  /** A map-authored region: a named objective, entry, buy zone or flag base. Sizes are metres; angles are radians. */
  export interface MapRegion {
      readonly kind: string;
      readonly name: string;
      /** Spawn group, or -1 for either side. */
      readonly team: number;
      readonly x: number;
      readonly y: number;
      readonly angle: number;
      readonly w: number;
      readonly h: number;
      /** Positive for a disc; zero for a box. */
      readonly radius: number;
  }
  /** The map as a script may know it. */
  export interface MapInfo {
      readonly id: string;
      readonly name: string;
      /** Its size (m). */
      readonly width: number;
      readonly height: number;
      /** Its spawn points, by team (index), and its regions' zones ("site:A", "buy-zone:0" …). */
      readonly spawns: readonly (readonly Vec[])[];
      readonly zones: readonly string[];
      /** Authored regions and their geometry, so scripts can use map data for objectives and teleports. */
      readonly regions: readonly MapRegion[];
  }
  export const world: Readonly<{
      /** A real radial blast: shared wall occlusion, armour, damage, noise and visual effects. Radius ≤12 m; damage ≤5000. */
      blast(x: number, y: number, radius: number, damage: number, owner?: number): boolean;
      /** The thing of number `id`, or null. */
      entity(id: number): Entity | null;
      /** Every thing (of `kind`). */
      entities(kind?: string): Entity[];
      /** The things within `r` m of (x, y) (of `kind`), nearest first. */
      near(x: number, y: number, r: number, kind?: string): Entity[];
      /** Does a line from (ax, ay) to (bx, by), at eye height, pass walls and smoke? */
      lineOfSight(ax: number, ay: number, bx: number, by: number): boolean;
      /** Put a weapon (an item that lies loose) down at (x, y): its number, or -1. */
      spawnItem(item: string, x: number, y: number): number;
      /** Put a vehicle of definition `def` ("pickup", "humvee", "quad") at (x, y) facing `angle`: its number, or -1. */
      spawnVehicle(def: string, x: number, y: number, angle?: number): number;
      /**
       * Put down a thing a map may place ("mg", "mortar", "drone-station", "switch", "door", "safe"), at (x, y) facing
       * `angle`, with the placement's parameters: true when it was put down.
       */
      place(kind: string, x: number, y: number, angle?: number, params?: {
          readonly [key: string]: Json;
      }): boolean;
      /** Make (or move) zone `id` of the script's own. */
      zone(id: string, shape: ZoneShape): boolean;
      /** Take zone `id` away. */
      unzone(id: string): boolean;
      /** The map (its id, size, spawns and zones). */
      map(): MapInfo;
  }>;

  /** A team in play. */
  export interface TeamInfo {
      /** Its index (what a player's `team` is). */
      readonly index: number;
      /** Its definition's id ("raiders", "taskforce", "t", "ct" …) and its name. */
      readonly id: string;
      readonly name: string;
      readonly score: number;
  }
  export const match: Readonly<{
      /** Reset round-scoped world pieces and presentation, preserving players and script data. For a fresh run. */
      cleanArena(): boolean;
      /** The mode in play ("tdm", "dm", "strike", "sandbox" …). */
      readonly mode: string;
      /** The teams in play. */
      teams(): TeamInfo[];
      /** Team `team`'s score. */
      score(team: number): number;
      /** Set team `team`'s score. */
      setScore(team: number, score: number): boolean;
      /** Are the teams `a` and `b` enemies (in a free-for-all a team is its own enemy)? */
      enemies(a: number, b: number): boolean;
      /** A mode's knob as the match plays it (a score limit, a round's time …), or undefined: the mode has none. */
      option(name: string): number | undefined;
      /** The round (a mode of rounds), its number from 1 (0: none). */
      readonly round: number;
      /** The round's phase ("freeze", "live", "over"), or "" in a mode without rounds. */
      readonly phase: string;
      /** The freeze over now: the round live. False: not in a freeze. */
      startRound(): boolean;
      /** The live round over now, won by `team` (for `reason`). False: no live round. */
      endRound(team: number, reason?: string): boolean;
      /** The round's end over now: the next round's freeze (or the match's end, after the last). */
      nextRound(): boolean;
      /** End the match now, won by `team` (-1: a draw). The `matchEnd` hooks are asked, as when the mode ends it. */
      end(team: number): boolean;
      /** Has the match ended (and not yet begun again)? */
      readonly over: boolean;
  }>;

  export const rules: Readonly<{
      /** A rule of the match by its name ("friendlyFire", "damageScale", "respawnDelay" …), or undefined: none such. */
      get(name: string): RuleValue | undefined;
      /** Set a rule of the match (held to its range): false — no such rule, or not that kind of value. */
      set(name: string, value: RuleValue): boolean;
      /** Every rule of the match and its value. */
      all(): Readonly<Record<string, RuleValue>>;
  }>;
  /** How an item is tuned: multipliers (1: as it is), and its price in the shop (absolute). */
  export interface ItemTune {
      /** The damage of each of its rounds (bullets, pellets, blows). */
      readonly damage?: number | null;
      /** Its spread cone. */
      readonly spread?: number | null;
      /** What the shop asks for it (Strike). */
      readonly price?: number | null;
  }
  export const items: Readonly<{
      /** Every item's id. */
      list(): string[];
      /** Item `id`'s definition, whole (plain data: its every number — damage, rate, spread, recoil, magazine, reload, price …), or null. */
      def(id: string): {
          readonly [key: string]: Json;
      } | null;
      /** Tune item `id` for everyone (fields set to null go back to the item's own). */
      tune(id: string, t: ItemTune): void;
      /** Tune item `id` for one player (over the global tuning). */
      tuneFor(playerId: number, id: string, t: ItemTune): void;
      /** How item `id` is tuned now (for `playerId`: its own over everyone's). */
      tuning(id: string, playerId?: number): ItemTune;
  }>;
  /** A rule of the script's own (`defineRule`). */
  export interface RuleSpec<T extends RuleValue> {
      /** Its value unless the server says otherwise. */
      readonly value: T;
      /** One line of help, for the console's `help`. */
      readonly help?: string;
      /** A number's range. */
      readonly min?: number;
      readonly max?: number;
  }
  /** A rule of the script's own, as it stands. */
  export interface ScriptRule<T extends RuleValue> {
      readonly name: string;
      /** Its value now. */
      readonly value: T;
      /** Set it (held to its kind and range): false — not that kind of value. */
      set(value: T): boolean;
      /** Hear it change (from the console, server.cfg, or a `set`). */
      onChange(fn: (value: T) => void): void;
  }
  /**
   * A rule of the script's own: a variable of the server's console (`name`, lower case: letters, digits, `_`, `.`) and
   * of its server.cfg, its value kept in the match (replayed). Defined as the script loads.
   */
  export function defineRule<T extends RuleValue>(name: string, spec: RuleSpec<T>): ScriptRule<T>;

  /** A table of values by key. */
  export interface Store {
      get(key: string): Json | undefined;
      /** Keep `value` (JSON; copied) under `key`; undefined deletes it. */
      set(key: string, value: Json | undefined): void;
      has(key: string): boolean;
      keys(): string[];
  }
  /** The match's store (see the file's comment). */
  export const store: Store;
  /** The server's store, across matches (see the file's comment). */
  export const saved: Store;
  /**
   * Who may know key `key` — of the match's store ("public" alone counts there), and of every player's and thing's
   * data: "public", "team" (a player's side), "owner" (its own player), "presence" (whoever sees it), "server" (back to
   * nobody). A client is sent what it may know: what a HUD of SC4's shows, it reads from there.
   */
  export function show(key: string, who: Visibility): void;

  export type SqlValue = string | number | null;
  export type SqlParams = readonly SqlValue[] | Readonly<Record<string, SqlValue>>;
  export interface SqlStatement {
      readonly sql: string;
      readonly params?: SqlParams;
  }
  export interface SqlResult {
      readonly rows: Readonly<Record<string, SqlValue>>[];
      readonly changes: number;
      readonly lastInsertRowid: number;
  }
  /** Parameters bind values, never identifiers. Integers must fit JS safe integers; blobs are unsupported.
   * transaction executes the whole list on one connection and rolls it all back on any SQL/result-limit error.
   * Queries, DML, ordinary schema changes, CTEs, joins and indexes are supported; file/extension/PRAGMA/virtual-table
   * operations and explicit transaction SQL are forbidden. Calls are synchronous and should be infrequent.
   */
  export const database: Readonly<{
      query(sql: string, params?: SqlParams): SqlResult["rows"];
      execute(sql: string, params?: SqlParams): SqlResult;
      transaction(statements: readonly SqlStatement[]): SqlResult[];
  }>;

  export interface FetchOptions {
      readonly method?: "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS";
      readonly headers?: Readonly<Record<string, string>>;
      readonly body?: string;
      readonly timeoutMs?: number;
  }
  export interface FetchResult {
      readonly ok: boolean;
      readonly status: number;
      readonly statusText: string;
      readonly url: string;
      readonly headers: Readonly<Record<string, string>>;
      readonly body: string;
      /** null for HTTP responses (including 4xx/5xx); a message for network/policy/size/timeout errors. */
      readonly error: string | null;
  }
  export interface FetchResponse extends FetchResult {
      /** Parse the buffered text body. Throws if it is not JSON. */
      json<T = Json>(): T;
  }
  /** Register at module top level, as with timer(). The callback runs inside a recorded script action. */
  export function onFetch(name: string, fn: (response: FetchResponse, data: Json) => void): void;
  /** Send HTTP(S) from the server without blocking the match. The operator grants allowed origins per game.
   * Returns a request id. Response callback names must be registered with onFetch(). Options/data are copied.
   * This is a named-callback API, not the browser's Promise/Request/Response API.
   */
  export function fetch(url: string, callback: string, options?: FetchOptions, data?: Json): number;
  /** Cancel a pending callback and abort its request. A remote service may already have processed it. */
  export function cancelFetch(id: number): boolean;

  /** A timer set. */
  export interface Timer {
      readonly id: number;
      /** Call it off. */
      cancel(): void;
  }
  /** Call `fn` once, `seconds` from now — or the timer named `name` (see `timer`), with `arg`. */
  export function after(seconds: number, fn: (() => void) | string, arg?: Json): Timer;
  /** Call `fn` every `seconds` — or the timer named `name`, with `arg`. */
  export function every(seconds: number, fn: (() => void) | string, arg?: Json): Timer;
  /** The function the timers named `name` call (`after(5, "wave")`): give it as the script loads. */
  export function timer(name: string, fn: (arg: Json) => void): void;

  /**
   * What a command does: `who` said it (null: the server's console), with the words after it. What it returns is
   * said back to whoever said it, alone.
   */
  export type CommandFn = (who: Player | null, args: string[]) => string | void;
  /**
   * A command of the script's own. Named "!word" or "/word", it is a chat command: a player's line that begins so is
   * not said in chat, it is this. Named "word" (letters, digits, `_`, `.`), it is a command of the server's console
   * (its operator's, rcon's). Given as the script loads.
   */
  export function command(name: string, fn: CommandFn, help?: string): void;
  /** A line in everyone's chat, from the server. */
  export function say(text: string): void;
  /** A line in the chat of team `team`'s players. */
  export function sayTeam(team: number, text: string): void;
  /** Words in the middle of everyone's screen (of team `team`'s, given one), a moment. */
  export function centerPrint(text: string, team?: number): void;
  /** A line of the HUD's feed, for everyone. */
  export function announce(text: string): void;

  export interface ScreenOffer {
      readonly id: string;
      readonly name: string;
      readonly detail: string;
      readonly group: string;
      readonly price: number;
      /** A bundled item id, for its existing icon. */
      readonly item?: string;
      /** Why the purchase is unavailable. Empty or absent: available. */
      readonly locked?: string;
      /** Talent node required by this offer; shown as a link into the tree. */
      readonly talent?: string;
  }
  export interface ScreenTalent {
      readonly id: string;
      readonly name: string;
      readonly detail: string;
      readonly branch: string;
      readonly tier: number;
      readonly lane: number;
      readonly rank: number;
      readonly max: number;
      readonly price: number;
      readonly requires: readonly string[];
      readonly any?: boolean;
      readonly locked: string;
      readonly talent?: string;
  }
  export interface ScreenTree {
      readonly points: number;
      readonly command: string;
      readonly nodes: readonly ScreenTalent[];
      readonly currency?: string;
      readonly branches: readonly {
          readonly id: string;
          readonly name: string;
          readonly color: string;
          readonly detail: string;
      }[];
      readonly stats: readonly {
          readonly label: string;
          readonly value: string;
      }[];
  }
  export interface ScreenAction {
      readonly label: string;
      /** A registered chat command, beginning ! or /. Scripts must validate its caller and phase. */
      readonly command: string;
  }
  export interface ScreenMarker {
      readonly x: number;
      readonly y: number;
      readonly label: string;
      readonly kind: "supply" | "breach" | "uplink";
  }
  export type ScreenCreature = {
      readonly id: string;
      readonly unlocked: false;
  } | {
      readonly id: string;
      readonly unlocked: true;
      readonly name: string;
      readonly actor: string;
      readonly description: string;
      readonly firstWave: number;
      readonly traits: readonly string[];
      readonly strengths: readonly string[];
      readonly weaknesses: readonly string[];
      readonly stats: readonly {
          readonly label: string;
          readonly value: string;
      }[];
      readonly kit: readonly string[];
  };
  export interface ScreenSquadItem {
      readonly uid: number;
      readonly item: string;
      readonly name: string;
      readonly mag: number;
      readonly reserve: number;
      readonly count: number;
      readonly held: boolean;
  }
  export interface ScreenSquad {
      readonly title: string;
      readonly command: string;
      readonly cost: number;
      readonly limit: number;
      readonly used: number;
      readonly losses: number;
      readonly hireLocked: string;
      readonly commandLocked: string;
      readonly owner: number;
      readonly x: number;
      readonly y: number;
      readonly inventory: readonly ScreenSquadItem[];
      readonly units: readonly {
          readonly id: number;
          readonly name: string;
          readonly commander: string;
          readonly owned: boolean;
          readonly hp: number;
          readonly hpMax: number;
          readonly x: number;
          readonly y: number;
          readonly order: string;
          readonly targetX: number;
          readonly targetY: number;
          readonly items: readonly ScreenSquadItem[];
      }[];
  }
  export interface GameScreen {
      /** A discovered creature's actual actor and authored counterplay; undiscovered entries carry only an opaque id. */
      readonly bestiary?: {
          readonly cleared: number;
          readonly entries: readonly ScreenCreature[];
      };
      /** World-space guidance and beacons. Never HTML or shader code. */
      readonly markers?: readonly ScreenMarker[];
      readonly title: string;
      readonly phase: "prepare" | "active" | "over";
      readonly stage: number;
      readonly stageLabel: string;
      readonly remaining: number;
      readonly total: number;
      readonly deadline: number;
      readonly balance: number;
      readonly currency: string;
      readonly objective: string;
      readonly notice?: {
          readonly serial: number;
          readonly text: string;
          readonly tone: "good" | "danger" | "neutral";
      };
      /** Known bundled cues only; unknown names are silent. Serial changes play once, including repeated cue types. */
      readonly cue?: {
          readonly serial: number;
          readonly id: string;
      };
      readonly shop?: {
          readonly title: string;
          readonly command: string;
          readonly offers: readonly ScreenOffer[];
      };
      readonly tree?: ScreenTree;
      readonly upgrades?: ScreenTree;
      readonly actions?: readonly ScreenAction[];
      readonly summary?: readonly {
          readonly label: string;
          readonly value: string;
      }[];
      /** Owner-scoped NPC roster, equipment and validated command controls, available during active play too. */
      readonly squad?: ScreenSquad;
  }
  export const screen: Readonly<{
      /** One player's private HUD; null clears it. No DOM, HTML, external URLs or code crosses the wire. */
      set(who: Player, view: GameScreen | null): void;
  }>;
}

/** The API as a global, for a script that does not import it. */
declare const scrim: typeof import("scrim");
