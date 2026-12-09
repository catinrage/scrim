// Made by tools/script-api.ts from src/script/guest/ (the API's own source) — do not edit.
// Scrim's script API v1: put this file beside your scripts (or name it in your tsconfig's "types").

declare module "scrim" {
  /** Data-only content variant contracts, shared by the simulation and the generated scripting SDK. */
  export interface ItemSpec {
      readonly extends: string;
      readonly name: string;
      /** A shipped item whose model, icon and sound recipes are inherited (default: extends). */
      readonly look?: string;
      readonly damage?: number;
      readonly rpm?: number;
      readonly magazine?: number;
      readonly reserve?: number;
      readonly reloadTime?: number;
      readonly drawTime?: number;
      readonly weight?: number;
      readonly runSpeed?: number;
  }
  export interface ActorSpec {
      readonly extends: string;
      readonly name: string;
      readonly look?: string;
      readonly hp?: number;
      readonly speed?: number;
      readonly radius?: number;
      readonly crowdRadius?: number;
      readonly darkSight?: number;
  }

  /** Data-only custom VFX shape and decal style unions, shared by package data, client looks, and the script SDK. */
  export type VfxParticleShape = "spark" | "orb" | "smoke" | "ring" | "shard" | "streak";
  export type VfxDecalStyle = "scorch" | "rune" | "ring" | "crack" | "splat";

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
  export const API_VERSION = "1.19.0";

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
      /** A game of rounds (Elimination, Wildcard) moved on: "freeze", "live", "won" (by `team`; -1: drawn), "match". */
      round: {
          readonly what: string;
          readonly round: number;
          readonly team: number;
          readonly by: number;
          readonly value: number;
          readonly note: string;
      };
      /** The match began again from its first tick (a restart). */
      reset: {
          readonly seed: number;
      };
      /** A player interacted (pressed or held E) with a script-spawned custom entity (`world.spawnEntity`). */
      entityInteract: {
          readonly entityId: number;
          readonly soldierId: number;
          readonly tag: string;
          readonly label: string;
          readonly x: number;
          readonly y: number;
      };
      /** A player in `"cursor"` control mode clicked the world. */
      cursorClick: {
          readonly soldierId: number;
          readonly button: number;
          readonly x: number;
          readonly y: number;
          readonly entityId: number;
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

  /** Additional script control points. Field identities are read-only; only documented fields can be changed. */
  export interface ControlProposals {
      /** Before equipping or holstering; change toUid to another usable carried item (-1: hands). Cancel keeps the current hand. @deprecated Use beforeWeaponSwitch. */
      weaponSwitch: {
          readonly soldierId: number;
          readonly fromUid: number;
          readonly toUid: number;
      };
      /** Before a held item secondary action; cancel suppresses it for this tick. @deprecated Use beforeSecondaryAction. */
      secondaryAction: {
          readonly soldierId: number;
          readonly item: string;
          readonly uid: number;
      };
      /** Before a fire mode, suppressor or zoom changes; cancel keeps its old mode. @deprecated Use beforeWeaponModeChange. */
      weaponModeChange: {
          readonly soldierId: number;
          readonly item: string;
          readonly uid: number;
          readonly from: number;
          readonly to: number;
      };
      /** Before applying voluntary movement. Change direction components (-1..1); cancel gives zero movement input, retaining physical drift. @deprecated Use beforeMove. */
      move: {
          readonly soldierId: number;
          readonly moveX: number;
          readonly moveY: number;
      };
      /** Before the crouch amount changes; to is clamped to 0..1. Cancel preserves the amount. @deprecated Use beforeStanceChange. */
      stanceChange: {
          readonly soldierId: number;
          readonly from: number;
          readonly to: number;
      };
      /** Notification after a living player changes tiles at tick end, including teleports. Return values are ignored. @deprecated Use afterTileChange. */
      tileChanged: {
          readonly soldierId: number;
          readonly fromX: number;
          readonly fromY: number;
          readonly toX: number;
          readonly toY: number;
      };
      /** After hit zones/resistance are resolved, before soldier armour and health. Change damage/headshot; cancel discards the hit. @deprecated Use beforeHitApply. */
      hitResolve: {
          readonly targetId: number;
          readonly attackerId: number;
          readonly source: string;
          readonly damage: number;
          readonly headshot: boolean;
      };
      /** Before a projectile is created. Change velocity/fuse; cancel prevents creation and launch effects (the firing action may already spend ammo). @deprecated Use beforeProjectileLaunch. */
      projectileLaunch: {
          readonly ownerId: number;
          readonly team: number;
          readonly def: string;
          readonly item: string;
          readonly x: number;
          readonly y: number;
          readonly z: number;
          readonly vx: number;
          readonly vy: number;
          readonly vz: number;
          readonly fuse: number;
      };
      /** Before a detected collision applies bounce/stick/detonation. Change outgoing velocity; cancel passes through this tick. @deprecated Use beforeProjectileImpact. */
      projectileImpact: {
          readonly projectileId: number;
          readonly targetId: number;
          readonly x: number;
          readonly y: number;
          readonly z: number;
          readonly vx: number;
          readonly vy: number;
          readonly vz: number;
      };
      /** Before a blast applies damage, push, sound or its explosion event. Cancel suppresses the blast. @deprecated Use beforeExplode. */
      explode: {
          readonly sourceId: number;
          readonly ownerId: number;
          readonly item: string;
          readonly x: number;
          readonly y: number;
          readonly z: number;
          readonly radius: number;
          readonly damage: number;
      };
      /** Before ammunition/stack counts change. Cancel preserves all counts; a cancelled firing debit prevents the round. @deprecated Use beforeAmmoChange. */
      ammoChange: {
          readonly soldierId: number;
          readonly item: string;
          readonly uid: number;
          readonly mag: number;
          readonly reserve: number;
          readonly count: number;
          readonly reason: string;
      };
      /** Before give, take, transfer or strip changes inventory. Cancel refuses that operation. @deprecated Use beforeInventoryChange. */
      inventoryChange: {
          readonly soldierId: number;
          readonly item: string;
          readonly uid: number;
          readonly operation: string;
          readonly otherId: number;
      };
      /** Before an aged loose item is removed. Cancel keeps it and retries next tick. @deprecated Use beforeItemExpire. */
      itemExpire: {
          readonly entityId: number;
          readonly item: string;
          readonly reason: string;
      };
      /** Before a money balance changes; change to or cancel to preserve the balance. Existing match caps still apply. @deprecated Use beforeMoneyChange. */
      moneyChange: {
          readonly soldierId: number;
          readonly from: number;
          readonly to: number;
          readonly reason: string;
      };
      /** Before team score or a player kills/assists counter changes; cancel preserves it. Match resets are excluded. @deprecated Use beforeScoreChange. */
      scoreChange: {
          readonly team: number;
          readonly soldierId: number;
          readonly field: string;
          readonly from: number;
          readonly to: number;
      };
      /** Before assigning an eligible assist; replacement must be a roster identity hostile to the victim and not the killer. Cancel awards none. @deprecated Use beforeAssistCredit. */
      assistCredit: {
          readonly victimId: number;
          readonly killerId: number;
          readonly soldierId: number;
          readonly flash: boolean;
      };
      /** Before validating and placing a building site, including each dragged line piece. Cancel places nothing. @deprecated Use beforeBuildAttempt. */
      buildAttempt: {
          readonly soldierId: number;
          readonly def: string;
          readonly x: number;
          readonly y: number;
          readonly angle: number;
      };
      /** Before a site becomes operational. Cancel holds construction below completion and retries while worked. @deprecated Use beforeConstructionComplete. */
      constructionComplete: {
          readonly entityId: number;
          readonly def: string;
          readonly soldierId: number;
      };
      /** Before a building fitting begins and before it is committed; cancel prevents fitting. @deprecated Use beforeBuildingUpgrade. */
      buildingUpgrade: {
          readonly entityId: number;
          readonly def: string;
          readonly soldierId: number;
      };
      /** Before damage is applied to a non-player body, after resistance. Cancel spares it. @deprecated Use beforeEntityDamage. */
      entityDamage: {
          readonly entityId: number;
          readonly kind: string;
          readonly attackerId: number;
          readonly source: string;
          readonly damage: number;
      };
      /** Before lethal damage is applied to a non-player body. Cancel keeps it at at least one health and prevents destruction effects. @deprecated Use beforeEntityDestroy. */
      entityDestroy: {
          readonly entityId: number;
          readonly kind: string;
          readonly attackerId: number;
          readonly source: string;
      };
      /** Before voluntary seat entry, exit or transfer. Cancel keeps the current seat; forced ejection/death bypasses this hook. @deprecated Use beforeSeatChange. */
      seatChange: {
          readonly soldierId: number;
          readonly entityId: number;
          readonly from: number;
          readonly to: number;
      };
      /** Before a sentry commits to a target; replacement must pass the sentry own target checks. Cancel selects nobody. @deprecated Use beforeTargetSelect. */
      targetSelect: {
          readonly entityId: number;
          readonly targetId: number;
      };
      /** Before a bot command executes; changes are sanitized as normal commands. Cancel idles it for this step. @deprecated Use beforeBotAction. */
      botAction: {
          readonly soldierId: number;
          readonly moveX: number;
          readonly moveY: number;
          readonly buttons: number;
          readonly aimAngle: number;
          readonly aimDist: number;
      };
      /** Before a bomb plant/defuse channel starts or a flag is taken. Change channel duration; cancel prevents starting. @deprecated Use beforeObjectiveStart. */
      objectiveStart: {
          readonly soldierId: number;
          readonly entityId: number;
          readonly objective: string;
          readonly duration: number;
      };
      /** Before a bomb plant/defuse channel or bomb fuse advances. Cancel holds progress for this tick. @deprecated Use beforeObjectiveProgress. */
      objectiveProgress: {
          readonly soldierId: number;
          readonly entityId: number;
          readonly objective: string;
          readonly from: number;
          readonly to: number;
      };
      /** Before planting, defusing, bomb detonation, flag capture or a beacon score. Cancel prevents its outcome and rewards. @deprecated Use beforeObjectiveComplete. */
      objectiveComplete: {
          readonly soldierId: number;
          readonly entityId: number;
          readonly objective: string;
          readonly team: number;
      };
      /** Before a door opens, closes or unlocks; cancel keeps its state. Safety reopening for an occupied doorway cannot be cancelled. @deprecated Use beforeDoorStateChange. */
      doorStateChange: {
          readonly entityId: number;
          readonly soldierId: number;
          readonly open: boolean;
          readonly locked: boolean;
          readonly reason: string;
      };
      /** Notification when a map/script zone is entered or left at tick end. Return values are ignored. @deprecated Use afterMapTrigger. */
      mapTrigger: {
          readonly soldierId: number;
          readonly trigger: string;
          readonly phase: string;
      };
      /** Before soldier visibility is returned to perception/bots. Cancel hides the target. This query hook cannot mutate match state. @deprecated Use beforeVisibilityCheck. */
      visibilityCheck: {
          readonly viewerId: number;
          readonly targetId: number;
          readonly visible: boolean;
      };
      /** Before changing a built-in or custom rule. value is JSON text; replacements must pass the original rule validator. Cancel keeps the old value. @deprecated Use beforeRuleChange. */
      ruleChange: {
          readonly name: string;
          readonly value: string;
      };
      /** Before Player.rename changes a name. Change to or cancel; the final name is cleaned and limited to 32 characters. @deprecated Use beforeNameChange. */
      nameChange: {
          readonly soldierId: number;
          readonly from: string;
          readonly to: string;
      };
      /** Before a registered script command executes. Cancel prevents its callback. @deprecated Use beforePlayerAction. */
      playerAction: {
          readonly soldierId: number;
          readonly action: string;
      };
      /** Server-only: before allocating a client seat. Cancel closes the connection. The address/name are unverified client information. @deprecated Use beforeConnectAttempt. */
      connectAttempt: {
          readonly name: string;
          readonly address: string;
          readonly operator: boolean;
      };
      /** Server-only notification after a client enters the ready state. Return values are ignored. @deprecated Use afterClientReady. */
      clientReady: {
          readonly seatId: number;
          readonly soldierId: number;
          readonly watching: boolean;
      };
      /** Server-only: before accepting a spectator camera request; normal camera permissions still apply. Cancel keeps the old request. @deprecated Use beforeSpectatorTargetChange. */
      spectatorTargetChange: {
          readonly seatId: number;
          readonly soldierId: number;
          readonly follow: number;
          readonly free: boolean;
      };
      /** Server-only: before an operator changes the map. Cancel keeps the current match. @deprecated Use beforeMapChange. */
      mapChange: {
          readonly from: string;
          readonly to: string;
          readonly mode: string;
      };
      /** Server-only notification before graceful MatchServer.close. Return values are ignored; process crashes cannot fire it. @deprecated Use beforeServerStop. */
      serverStopping: {
          readonly reason: string;
      };
  }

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
  export type HookAnswer<P> = {
      -readonly [K in keyof P]?: P[K];
  } | null | undefined | void;
  /** Register a before intervention or an after notification. Prefer the explicit timing names in TimedHooks. */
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
  /** Player control mode (`player.setControlMode`). */
  export type ControlMode = "soldier" | "cursor" | "raw";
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
      /** Raise an exact carried instance (-1: holster), through beforeWeaponSwitch. */
      equip(uid: number): boolean;
      /** Drop one of an exact carried instance, preserving its ammunition and ordinary drop behavior. */
      drop(uid: number): boolean;
      /** Begin an ordinary reload of the item in hand; returns false if unavailable or refused. */
      reload(): boolean;
      /** Add horizontal velocity (m/s, each component -30..30); normal collision/friction applies. */
      applyImpulse(x: number, y: number): boolean;
      /** Rename this player; nameChange can modify or refuse it. */
      rename(name: string): boolean;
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
      /** How far off the point it aims at is (m: a player's cursor, a bot's target). */
      get aimDist(): number;
      /** The point it aims at (its aim, `aimDist` out). */
      get aimPoint(): Vec;
      get kills(): number;
      set kills(v: number);
      get deaths(): number;
      set deaths(v: number);
      get assists(): number;
      set assists(v: number);
      /** The primary weapon id the player chose to spawn with (e.g. "m4a1", or "" for default). */
      get spawnPrimary(): string;
      /** Current player control mode ("soldier", "cursor", or "raw"). */
      get controlMode(): ControlMode;
      /** Switch how this player controls the game ("soldier" = tactical shooter, "cursor" = free cursor/RTS, "raw" = script-driven). */
      setControlMode(mode: ControlMode): boolean;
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
      /** Set a dead player's respawn countdown in seconds (< 0: stay dead until respawned by script). */
      setRespawnTimer(seconds: number): boolean;
      /** Put a living player into or out of round-freeze standby. */
      standBy(on: boolean): boolean;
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
      /** End one active status, such as bleeding after a field treatment. */
      clearStatus(status: string): boolean;
      /**
       * Dose it with status `status` ("burning", "blinded", "stunned" …): `amount` (1: full), held `hold` s, dosed `by` a
       * player (its id; -1: the world) — a "spotted" status shows it to `by`'s team, a blow it deals is `by`'s.
       */
      status(status: string, amount?: number, hold?: number, by?: number): boolean;
      /** Hide it from its enemies beyond `within` m (and make it `stealth` see-through); `hide(null)` shows it again. */
      hide(within?: number | null, stealth?: number): void;
      /** Its body's radius (m: 0.2 .. 2). */
      resize(radius: number): boolean;
      /** The body it fights in (an actor's id: "soldier", or one of `actors.define`). */
      get actor(): string;
      /** Fight in actor `actor`'s body from now on (its look, radius, health and speed; its tuning stays): false for no such actor. */
      become(actor: string): boolean;
      /**
       * Throw projectile `def` ("he", "smoke", "rime-flask" …) from its hand as a grenade is thrown: on the arc that lands
       * at its aim point, or `range` m out along its aim; it is `item`'s (default: `def`) and its own. Its id, or null
       * (dead, no such projectile or item, or too many in flight).
       */
      throwProjectile(def: string, item?: string, range?: number): number | null;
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

  /** High-level tactical behaviour role for a bot when patrolling out of combat. */
  export type BotRole = "assault" | "defend" | "flank" | "support" | "wander";
  /** Movement posture options for `bot.moveTo`. */
  export interface BotMoveOptions {
      /** Move at full running speed when true (default: true); walk quietly when false. */
      readonly sprint?: boolean;
      /** Crouch while moving and arriving (default: false). */
      readonly crouch?: boolean;
  }
  /** Snapshot of a bot's active script-issued order. */
  export type BotScriptOrder = {
      readonly kind: "moveTo";
      readonly x: number;
      readonly y: number;
      readonly sprint: boolean;
      readonly crouch: boolean;
  } | {
      readonly kind: "attack";
      readonly targetId: number;
  } | {
      readonly kind: "hold";
      readonly x: number;
      readonly y: number;
      readonly lookAngle?: number;
  } | {
      readonly kind: "follow";
      readonly leaderId: number;
      readonly distance: number;
  };
  /** Server-scripted bot command and role controller. */
  export interface BotApi {
      /** Order bot `soldierId` to navigate deterministically to `(x, y)`. */
      moveTo(soldierId: number, x: number, y: number, options?: BotMoveOptions): boolean;
      /** Prioritize engaging hostile `targetId` (strictly respects perception & line-of-sight fairness). */
      attack(soldierId: number, targetId: number): boolean;
      /** Order bot `soldierId` to move to `(x, y)` and hold the position, optionally watching `lookAngle` (radians). */
      hold(soldierId: number, x: number, y: number, lookAngle?: number): boolean;
      /** Order bot `soldierId` to follow friendly `leaderId` at `distance` metres (default 3 m). */
      follow(soldierId: number, leaderId: number, distance?: number): boolean;
      /** Assign a tactical patrol role (`assault`, `defend`, `flank`, `support`, or `wander`). */
      setRole(soldierId: number, role: BotRole): boolean;
      /** Clear any active script order on bot `soldierId`. */
      clearOrder(soldierId: number): boolean;
      /** Read the current active script order on bot `soldierId`, or `null` if none. */
      getOrder(soldierId: number): BotScriptOrder | null;
      /** Read the current tactical role of bot `soldierId`, or `null` if not a bot. */
      getRole(soldierId: number): BotRole | null;
  }
  /** Control bots with deterministic, perception-fair tactical orders and roles. */
  export const bot: BotApi;

  /** World coordinates are metres; tile coordinates are integer grid cells. Queries never mutate the world. */
  export interface RayPoint extends Vec {
      readonly z?: number;
  }
  export interface RayHit extends RayPoint {
      readonly z: number;
      readonly distance: number;
      readonly tileX: number;
      readonly tileY: number;
      readonly normal: {
          readonly x: number;
          readonly y: number;
          readonly z: number;
      };
  }
  export interface TileInfo {
      readonly x: number;
      readonly y: number;
      readonly solid: "floor" | "low" | "wall" | "tall";
      readonly height: number;
      readonly floor: string;
      readonly wall: string;
      readonly flags: number;
      readonly hp: number;
      readonly walkable: boolean;
  }
  export interface TileEdit {
      readonly solid?: TileInfo["solid"];
      readonly height?: number;
      readonly floor?: string;
      readonly wall?: string;
      readonly flags?: number;
      readonly hp?: number;
  }
  export interface ProjectileOptions {
      readonly owner?: number;
      readonly item?: string;
      readonly z?: number;
      readonly vx?: number;
      readonly vy?: number;
      readonly vz?: number;
      readonly fuse?: number;
  }
  export interface BuildingOptions {
      readonly owner: number;
      readonly turn?: number;
  }

  /** Declarative, player-private widgets. Commands use the same authenticated path as chat commands. */
  export interface WidgetButton {
      readonly label: string;
      readonly command: string;
      readonly disabled?: boolean;
  }
  export interface WidgetBar {
      readonly label: string;
      readonly value: number;
      readonly max: number;
  }
  export interface PanelSpec {
      readonly title: string;
      /** Top: a compact, non-interactive match HUD (no buttons); right: the ordinary widget rail. */
      readonly anchor?: "right" | "top";
      readonly text?: readonly string[];
      readonly bars?: readonly WidgetBar[];
      readonly buttons?: readonly WidgetButton[];
  }
  export interface MenuSpec {
      readonly title: string;
      readonly text?: readonly string[];
      readonly options: readonly WidgetButton[];
  }
  export interface DialogSpec {
      readonly title: string;
      readonly message: string;
      readonly choices: readonly WidgetButton[];
  }

  export const actors: Readonly<{
      define(name: string, spec: ActorSpec): string;
      list(): string[];
  }>;
  /** Read-only query API for custom 3D SDF models declared by the package (`data/models.json`). */
  export const models: Readonly<{
      list(): string[];
      exists(id: string): boolean;
  }>;

  export interface ActionSpec {
      readonly label: string;
      /** Suggested key token, e.g. KeyL. Existing player bindings always take priority. */
      readonly defaultKey?: string;
      /** Server-enforced cooldown in simulation seconds (default .25). */
      readonly cooldown?: number;
      /**
       * Take `defaultKey` over from the game's own controls (an ability on Q in a game of one gun, where Q's weapon swap has
       * nothing to do): its press is the action's alone. A player's own binding of the action, or of the key, still wins.
       */
      readonly claim?: boolean;
      /**
       * Listed in the game-actions panel, where a player can rebind it (default true). False: the game shows its keys
       * itself (an ability bar): the panel leaves it out, and a binding a player once made of it there is dropped.
       */
      readonly listed?: boolean;
  }
  export const input: Readonly<{
      registerAction(name: string, spec: ActionSpec, fn: (who: Player) => void): void;
  }>;

  export type SoundId = "pickup" | "dryfire" | "bounce" | "explode" | "scope" | "toggle" | "warp" | "charge" | "gust" | "thunder" | "frost" | "ignite" | "flare" | "bell" | "scream" | "hedge" | "sun" | "dark" | "veil" | "leech" | "armour" | "raise" | "meteor" | "call" | "field" | "taser" | "water" | "shatter" | "sting" | "boom";
  /**
   * The bundled effect recipes. Ability recipes (a hero's): "burst" (a flash and sparks), "blink" (a rift opening),
   * "shockwave" (a ring along the ground), "motes" (rising light: healing), "aura" (a ring that swells: a buff), "shield"
   * (a ward's shimmer), "embers" (sparks of fire), "trail" and "beam" (along a line to `tx`, `ty`), "telegraph" (a
   * warning ring on the ground, of radius `scale` m: emit it again to keep it), "sigil" (a mark on the ground).
   */
  export type EffectId = "sparks" | "smokePuff" | "ring" | "burst" | "blink" | "shockwave" | "motes" | "aura" | "shield" | "embers" | "trail" | "beam" | "telegraph" | "sigil";
  export interface MediaOptions {
      readonly x: number;
      readonly y: number;
      readonly z?: number;
      /** Soldier id, or -1 for everyone. Mutually exclusive with team. */
      readonly to?: number;
      readonly team?: number;
      readonly volume?: number;
      /** Its size, × (0.1 .. 12; an effect's every size, reach and speed). */
      readonly scale?: number;
      /** An effect's colour, "#rrggbb" (absent: its recipe's own). */
      readonly color?: string;
      /** The far end of a line effect ("trail", "beam"), in metres; both or neither. */
      readonly tx?: number;
      readonly ty?: number;
  }
  export const audio: Readonly<{
      play(id: SoundId, options: MediaOptions): boolean;
  }>;
  export const effects: Readonly<{
      emit(id: EffectId, options: MediaOptions): boolean;
  }>;

  /** Match-wide, per-team, or per-player post-processing colour grade & screen effects (all optional; clamped to safe bounds). */
  export interface PostOverride {
      /** Colour saturation (`0` = pure grayscale, `1` = normal, up to `2.5`). */
      readonly saturation?: number;
      /** Contrast multiplier (`0.2..2.5`, default `1`). */
      readonly contrast?: number;
      /** Additive brightness offset (`-0.8..0.8`, default `0`). */
      readonly brightness?: number;
      /** Exposure multiplier (`0.2..3.0`, default `1`). */
      readonly exposure?: number;
      /** Colour tint in `"#rrggbb"` format. */
      readonly tint?: string;
      /** Tint blend strength (`0..1`). */
      readonly tintStrength?: number;
      /** Split-toning shadow colour (`"#rrggbb"`). */
      readonly shadowTint?: string;
      /** Split-toning highlight colour (`"#rrggbb"`). */
      readonly highlightTint?: string;
      /** Split-toning blend strength (`0..1`). */
      readonly splitToneStrength?: number;
      /** Hue rotation in degrees (`-180..180`). */
      readonly hueShift?: number;
      /** Sepia tone blend (`0..1`). */
      readonly sepia?: number;
      /** Colour inversion blend (`0..1`). */
      readonly invert?: number;
      /** Colour posterization levels (`0` = off, `2..32`). */
      readonly posterize?: number;
      /** Pixelation block size in screen pixels (`0` = off, `2..16`). */
      readonly pixelate?: number;
      /** CRT scanline intensity (`0..1`). */
      readonly scanlines?: number;
      /** Extra screen-edge vignette (`0..1`). */
      readonly vignette?: number;
      /** Extra film grain intensity (`0..1`). */
      readonly grain?: number;
      /** Extra chromatic aberration (`0..1`). */
      readonly chromaticAberration?: number;
      /** Screen blur amount (`0..1`). */
      readonly blur?: number;
      /** HDR bloom multiplier (`0..3`, default `1`). */
      readonly bloom?: number;
      /** Seconds to smoothly transition into this override (default `0.25`). */
      readonly transition?: number;
  }
  /** Match-wide atmospheric colour, fog, heat shimmer, and wind override. */
  export interface AtmosphereOverride {
      /** Atmospheric fog colour (`"#rrggbb"`). */
      readonly fogColor?: string;
      /** Atmospheric fog density (`0..1`). */
      readonly fogDensity?: number;
      /** Sunlight colour tint (`"#rrggbb"`). */
      readonly sunTint?: string;
      /** Sky/ground ambient colour tint (`"#rrggbb"`). */
      readonly ambientTint?: string;
      /** Heat shimmer strength (`0..1`). */
      readonly heat?: number;
      /** Wind X velocity in m/s (`-20..20`). */
      readonly windX?: number;
      /** Wind Y velocity in m/s (`-20..20`). */
      readonly windY?: number;
      /** Seconds to smoothly transition into this override (default `0.25`). */
      readonly transition?: number;
  }
  /** Match-wide or per-player 2D/2.5D camera override (zoom, offset, fixed lock, entity follow, look-ahead). */
  export interface CameraOverride {
      /** Zoom factor (`0.45..2.2`; `>1` zooms in, `<1` zooms out). */
      readonly zoom?: number;
      /** Horizontal world-space camera offset in metres (`-30..30`). */
      readonly offsetX?: number;
      /** Vertical world-space camera offset in metres (`-30..30`). */
      readonly offsetY?: number;
      /** Camera roll angle in degrees (`-15..15`). */
      readonly roll?: number;
      /** Lock camera horizontally to a fixed world X coordinate (metres). */
      readonly lockX?: number;
      /** Lock camera vertically to a fixed world Y coordinate (metres). */
      readonly lockY?: number;
      /** Follow a world entity id instead of the local soldier (-1 clears). */
      readonly followEntity?: number;
      /** Follow another soldier id instead of the local soldier (-1 clears). */
      readonly followSoldier?: number;
      /** Enable or disable cursor look-ahead offset (false for fixed arena/RTS framing). */
      readonly lookAhead?: boolean;
      /** Seconds to smoothly transition into this override (default `0.25`). */
      readonly transition?: number;
  }
  /** Safe numeric uniform value passed to a validated custom post shader (`float` or `vec2`/`vec3`/`vec4`). */
  export type ShaderUniformValue = number | readonly number[];
  /** Map of uniform name to scalar or vector value (up to 16 entries). */
  export type ShaderUniforms = Readonly<Record<string, ShaderUniformValue>>;
  export const graphics: Readonly<{
      /** Set or clear (`null`) the match-wide post-processing override. */
      setPost(spec: PostOverride | null): void;
      /** Set or clear (`null`) a player-specific post-processing override (takes precedence over team and match). */
      setPostFor(who: Player, spec: PostOverride | null): void;
      /** Set or clear (`null`) a team-wide post-processing override (takes precedence over match). */
      setPostTeam(team: number, spec: PostOverride | null): void;
      /** Set or clear (`null`) the match-wide atmosphere override (fog, lighting tints, heat, wind). */
      setAtmosphere(spec: AtmosphereOverride | null): void;
      /** Set or clear (`null`) the match-wide camera override. */
      setCamera(spec: CameraOverride | null): void;
      /** Set or clear (`null`) a player-specific camera override (takes precedence over match). */
      setCameraFor(who: Player, spec: CameraOverride | null): void;
      /** Trigger a one-shot camera shake (`who`: omitted = everyone, `Player` = that player, `number` = team index). */
      shake(intensity: number, duration?: number, who?: Player | number): boolean;
      /** Trigger a one-shot coloured screen flash (`who`: omitted = everyone, `Player` = that player, `number` = team index). */
      flash(color: string, amount?: number, duration?: number, who?: Player | number): boolean;
      /** Activate or clear (`null`) a validated package post shader match-wide (from `shaders/<id>.frag`). */
      setShader(shaderId: string | null, uniforms?: ShaderUniforms): void;
      /** Activate or clear (`null`) a validated package post shader for one player. */
      setShaderFor(who: Player, shaderId: string | null, uniforms?: ShaderUniforms): void;
      /** Update a single uniform value on the active match-wide or player-specific custom post shader. */
      setUniform(name: string, value: ShaderUniformValue, who?: Player): void;
  }>;

  export interface VfxParticleLayerSpec {
      readonly kind: "particles";
      /** Particle count (1..64). */
      readonly count: number;
      readonly shape: VfxParticleShape;
      /** Outward radial speed [min, max] in m/s. */
      readonly speed: readonly [number, number];
      /** Angular spread in radians (0..2π; default full 2π). */
      readonly spread?: number;
      /** Downward acceleration in m/s² (-50..50). */
      readonly gravity?: number;
      /** Velocity damping (0..30). */
      readonly drag?: number;
      /** Particle lifetime [min, max] in seconds (0.02..15). */
      readonly life: readonly [number, number];
      readonly sizeStart: number;
      readonly sizeEnd: number;
      /** Start hex colour ("#rrggbb"). */
      readonly colorStart: string;
      /** Optional end hex colour ("#rrggbb"). */
      readonly colorEnd?: string;
      /** Emissive HDR boost (0..8). */
      readonly emissive?: number;
      /** Spawn height offset above ground in metres (0..8). */
      readonly z?: number;
      /** Vertical velocity [min, max] in m/s (-30..30). */
      readonly zSpeed?: readonly [number, number];
      /** Spawn disc radius in metres (0..20). */
      readonly radius?: number;
  }
  export interface VfxShockLayerSpec {
      readonly kind: "shock";
      readonly radius: number;
      readonly strength?: number;
      readonly duration?: number;
      readonly color?: string;
  }
  export interface VfxLightLayerSpec {
      readonly kind: "light";
      readonly color: string;
      readonly radius: number;
      readonly intensity?: number;
      readonly duration?: number;
      readonly z?: number;
      readonly flicker?: number;
  }
  export interface VfxBeamLayerSpec {
      readonly kind: "beam";
      readonly width: number;
      readonly color: string;
      readonly colorEnd?: string;
      readonly glow?: number;
      readonly jitter?: number;
      readonly duration?: number;
  }
  export interface VfxDecalLayerSpec {
      readonly kind: "decal";
      readonly style: VfxDecalStyle;
      readonly radius: number;
      readonly color: string;
      readonly duration?: number;
  }
  export type VfxLayerSpec = VfxParticleLayerSpec | VfxShockLayerSpec | VfxLightLayerSpec | VfxBeamLayerSpec | VfxDecalLayerSpec;
  /** A custom multi-layer VFX recipe registered with `vfx.define(id, recipe)`. */
  export interface VfxRecipeSpec {
      /** 1..8 layers executed together when the recipe is emitted. */
      readonly layers: readonly VfxLayerSpec[];
  }
  /** Placement, orientation, tint, and recipient options for `vfx.emit(id, options)`. */
  export interface VfxEmitOptions {
      readonly x: number;
      readonly y: number;
      readonly z?: number;
      /** Far end of a beam/line effect in metres (tx and ty must both be given or omitted). */
      readonly tx?: number;
      readonly ty?: number;
      readonly tz?: number;
      /** Uniform scale multiplier (0.1..12; default 1). */
      readonly scale?: number;
      /** Optional "#rrggbb" tint override. */
      readonly color?: string;
      /** Orientation angle in radians (used by spread cones, decals, and untargeted beams). */
      readonly angle?: number;
      /** Soldier id, or -1 for everyone. Mutually exclusive with team. */
      readonly to?: number;
      /** Team index, or -1 for everyone. Mutually exclusive with to. */
      readonly team?: number;
  }
  /** Persistent dynamic 3D point or spot light created via `vfx.addLight(id, spec)`. */
  export interface DynamicLightSpec {
      readonly x: number;
      readonly y: number;
      readonly z?: number;
      readonly color: string;
      readonly radius: number;
      readonly intensity?: number;
      /** Spotlight cone angle in radians (omitted: omnidirectional point light). */
      readonly coneAngle?: number;
      /** Spotlight direction angle in radians (atan2(dy, dx)). */
      readonly coneDir?: number;
      /** Flicker amplitude (0..1). */
      readonly flicker?: number;
      /** Pulse frequency in Hz (0..30). */
      readonly pulseSpeed?: number;
      /** Lifetime in seconds (0 or omitted: persists until removed). */
      readonly duration?: number;
      /** Optional team index (-1 or omitted: visible to everyone). */
      readonly team?: number;
  }
  /** Persistent 3D beam or tether created via `vfx.addBeam(id, spec)`. */
  export interface PersistentBeamSpec {
      readonly x: number;
      readonly y: number;
      readonly z?: number;
      readonly tx: number;
      readonly ty: number;
      readonly tz?: number;
      readonly width?: number;
      readonly color?: string;
      readonly glow?: number;
      readonly jitter?: number;
      /** Lifetime in seconds (0 or omitted: persists until removed). */
      readonly duration?: number;
      /** Optional team index (-1 or omitted: visible to everyone). */
      readonly team?: number;
  }
  /** Persistent ground decal, rune, or ring created via `vfx.addDecal(id, spec)`. */
  export interface PersistentDecalSpec {
      readonly x: number;
      readonly y: number;
      readonly style: VfxDecalStyle;
      readonly radius: number;
      readonly color?: string;
      readonly angle?: number;
      /** Lifetime in seconds (0 or omitted: persists until removed). */
      readonly duration?: number;
      /** Optional team index (-1 or omitted: visible to everyone). */
      readonly team?: number;
  }
  /** Custom data-driven VFX recipes, dynamic 3D lights, 3D beams/tethers, and world decals. */
  export const vfx: Readonly<{
      define(id: string, recipe: VfxRecipeSpec): boolean;
      emit(id: string, options: VfxEmitOptions): boolean;
      addLight(id: string, spec: DynamicLightSpec): boolean;
      removeLight(id: string): boolean;
      addBeam(id: string, spec: PersistentBeamSpec): boolean;
      removeBeam(id: string): boolean;
      addDecal(id: string, spec: PersistentDecalSpec): boolean;
      removeDecal(id: string): boolean;
      clear(): void;
  }>;

  /** A thing of the world (see the file's comment). */
  export class Entity {
      readonly id: number;
      constructor(id: number);
      get exists(): boolean;
      /** Its kind ("pickup", "grenade", "smoke", "vehicle", "door" …). */
      get kind(): string;
      /** Its public objective state (e.g. a bomb's "dropped", "planted", "defused", or a custom entity's state), or "". */
      get state(): string;
      /** Script-assigned tag on a custom entity (`world.spawnEntity`), or "". */
      get tag(): string;
      /** Display label on a custom entity, or "". */
      get label(): string;
      /** Hex color tint on a custom entity, or "". */
      get color(): string;
      /** Visual shape or 3D SDF model id on a custom entity, or "". */
      get shape(): string;
      /** Soldier id carrying/attached to this entity (-1 if not carried). */
      get carrier(): number;
      /** True when players can press/hold E to interact with this custom entity. */
      get interactable(): boolean;
      /** Interaction prompt shown in the HUD when in reach, or "". */
      get prompt(): string;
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
      /** Attach a custom entity to a living player (e.g. carried flag on `"back"`). Automatically detaches on death. */
      attachTo(playerId: number, slot?: EntityAttachSlot): boolean;
      /** Detach a custom entity from its carrier, optionally placing it at `(x, y)`. */
      detach(x?: number, y?: number): boolean;
      /** Update a custom entity's state string (e.g. `"home"`, `"carried"`, `"dropped"`). */
      setState(state: string): boolean;
      /** Update a custom entity's display label. */
      setLabel(label: string): boolean;
      /** Update a custom entity's hex color (`"#rrggbb"`). */
      setColor(hex: string): boolean;
      /** Update a custom entity's shape (`"flag"`, `"beacon"`, `"orb"`, `"crate"`, `"pillar"`, `"pad"`) or 3D SDF model id. */
      setShape(shape: string): boolean;
      /** Configure E-interaction on a custom entity. */
      setInteract(opts: EntityInteractOptions): boolean;
      /** Configure dynamic point light on a custom entity (`radius <= 0` disables). */
      setLight(radius: number, intensity?: number): boolean;
      /** Toggle map-wide objective visibility on a custom entity. */
      setEverywhere(on: boolean): boolean;
      /** What this script keeps of it (see `show`: "presence" lets whoever sees it know). */
      get data(): {
          get(key: string): Json | undefined;
          set(key: string, value: Json | undefined): void;
      };
  }
  /** Attachment slot for a carried custom entity (`entity.attachTo`). */
  export type EntityAttachSlot = "back" | "hand" | "head" | "overhead";
  /** Interactive configuration for a custom entity (`entity.setInteract`). */
  export interface EntityInteractOptions {
      readonly interactable?: boolean;
      readonly prompt?: string;
      readonly radius?: number;
      readonly time?: number;
  }
  /** Specification for spawning a generic scriptable 3D entity (`world.spawnEntity`). */
  export interface CustomEntitySpec {
      readonly x: number;
      readonly y: number;
      readonly z?: number;
      readonly angle?: number;
      /** Built-in shape ("flag" | "beacon" | "crate" | "orb" | "pillar" | "pad") OR registered 3D SDF model id. */
      readonly shape?: string;
      readonly tag?: string;
      readonly label?: string;
      /** Hex color tint ("#rrggbb"). */
      readonly color?: string;
      readonly state?: string;
      readonly team?: number;
      readonly owner?: number;
      readonly radius?: number;
      readonly height?: number;
      readonly solid?: boolean;
      readonly interactable?: boolean;
      readonly prompt?: string;
      readonly interactRadius?: number;
      readonly interactTime?: number;
      readonly lightRadius?: number;
      readonly lightIntensity?: number;
      readonly everywhere?: boolean;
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
  /** A resolved spawn position and facing angle (radians). */
  export interface SpawnPoint {
      readonly x: number;
      readonly y: number;
      readonly angle: number;
  }
  /** A map-authored entity placement (hq, pad, extraction, safe, loot, guard-post, etc.). */
  export interface MapPlacement {
      readonly kind: string;
      readonly x: number;
      readonly y: number;
      readonly angle: number;
      readonly params: Readonly<Record<string, string | number | boolean>>;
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
      /** Authored map placements (`hq`, `pad`, `extraction`, `safe`, `loot`, `guard-post`, etc.). */
      readonly placements: readonly MapPlacement[];
  }
  export const world: Readonly<{
      raycast(from: RayPoint, to: RayPoint): RayHit | null;
      findPath(from: Vec, to: Vec, maxNodes?: number): Vec[] | null;
      isWalkable(x: number, y: number): boolean;
      tile(x: number, y: number): TileInfo | null;
      setTile(x: number, y: number, edit: TileEdit): boolean;
      spawnProjectile(def: string, x: number, y: number, options?: ProjectileOptions): number | null;
      spawnBuilding(def: string, x: number, y: number, options: BuildingOptions): number | null;
      /** A real radial blast: shared wall occlusion, armour, damage, noise and visual effects. Radius ≤12 m; damage ≤5000. */
      blast(x: number, y: number, radius: number, damage: number, owner?: number): boolean;
      /** The thing of number `id`, or null. */
      entity(id: number): Entity | null;
      /** Every thing (of `kind`). */
      entities(kind?: string): Entity[];
      /** Every script-spawned custom entity matching `tag`. */
      entitiesByTag(tag: string): Entity[];
      /** Spawn a generic scriptable 3D entity (flag, beacon, crate, orb, pad, pillar, or custom 3D SDF model). */
      spawnEntity(spec: CustomEntitySpec): Entity | null;
      /** The things within `r` m of (x, y) (of `kind`), nearest first. */
      near(x: number, y: number, r: number, kind?: string): Entity[];
      /** Does a line from (ax, ay) to (bx, by), at eye height, pass walls and smoke? */
      lineOfSight(ax: number, ay: number, bx: number, by: number): boolean;
      /** Put a loose item or a bomb objective down at (x, y): its number, or -1. */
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
      /** Find a safe random walkable Deathmatch spawn away from enemy sight and reach, or null if none fits. */
      findDmSpawn(playerId: number): SpawnPoint | null;
      /** Find the next available team spawn point for `playerId`, or null if none fits. */
      findTeamSpawn(playerId: number, joining?: boolean): SpawnPoint | null;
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
  /** Relation between two teams (`match.setRelation`). */
  export type TeamRelation = "ally" | "enemy" | "neutral";
  /** HUD presentation mode (`match.setHud`). */
  export type HudMode = "default" | "replace" | "overlay" | "none";
  /** Options for `match.setHud`. */
  export interface HudOptions {
      /** Sections of the default tactical HUD to hide (e.g. `"radar"`, `"arms"`, `"vitals"`, `"killfeed"`, `"scoreboard"`, `"matchbar"`, `"keys"`). */
      readonly hide?: readonly string[];
      /** Show or hide the native cursor crosshair (default true). */
      readonly crosshair?: boolean;
  }
  /** Public match state shared with the HUD, results screen, and replays. */
  export interface MatchStateInfo {
      readonly phase: string;
      readonly match: number;
      readonly round: number;
      readonly startedAt: number;
      readonly endedAt: number;
      readonly scoreLimit: number;
      readonly timeLimit: number;
      readonly intermission: number;
      readonly winner: number;
      readonly endedBy: string;
      readonly frozen: boolean;
      readonly botsThink: boolean;
      readonly dropOnDeath: boolean;
      readonly hurry: boolean;
      readonly hudMode: HudMode;
      readonly hudHide: readonly string[];
      readonly crosshair: boolean;
      readonly title: string;
      readonly goal: string;
      readonly banner: string;
      readonly ffa: boolean;
  }
  /** Patch accepted by `match.setState`. */
  export interface MatchStatePatch {
      readonly phase?: string;
      readonly match?: number;
      readonly round?: number;
      readonly startedAt?: number;
      readonly endedAt?: number;
      readonly scoreLimit?: number;
      readonly timeLimit?: number;
      readonly intermission?: number;
      readonly winner?: number;
      readonly endedBy?: string;
      readonly frozen?: boolean;
      readonly botsThink?: boolean;
      readonly dropOnDeath?: boolean;
      readonly hurry?: boolean;
      readonly title?: string;
      readonly goal?: string;
      readonly banner?: string;
      readonly ffa?: boolean;
  }
  export const match: Readonly<{
      /** The map's current hour (0..24), or undefined when it has no environment. */
      readonly hour: number | undefined;
      /** Set the hour immediately, wrapping into 0..24; optionally set moonlight (0..1). Replayed with the script. */
      setTimeOfDay(hour: number, moonlight?: number): boolean;
      /** Reset round-scoped world pieces and presentation, preserving players and script data. For a fresh run. */
      cleanArena(): boolean;
      /** Reset round-scoped world pieces and optionally respawn every player with a fresh loadout. */
      resetRound(respawnAll?: boolean): boolean;
      /** Clear every team's score and every player's kills, assists, and deaths back to 0. */
      clearScores(): boolean;
      /** The mode in play ("scripted", "tdm", "dm", "strike", "sandbox" …). */
      readonly mode: string;
      /** The teams in play. */
      teams(): TeamInfo[];
      /** Team `team`'s score. */
      score(team: number): number;
      /** Set team `team`'s score. */
      setScore(team: number, score: number): boolean;
      /** Are the teams `a` and `b` enemies (in a free-for-all a team is its own enemy)? */
      enemies(a: number, b: number): boolean;
      /** Set how team `a` stands toward team `b` ("ally", "enemy", or "neutral"). Replayed deterministically. */
      setRelation(a: number, b: number, rel: TeamRelation): boolean;
      /** A mode's knob as the match plays it (a score limit, a round's time …), or undefined: the mode has none. */
      option(name: string): number | undefined;
      /** The base tactical loadout item ids from Scrim's content registry. */
      defaultKit(): string[];
      /** The round (a mode of rounds), its number from 1 (0: none). */
      readonly round: number;
      /** The round's phase ("freeze", "live", "over", "play" …), or "". */
      readonly phase: string;
      /** True when the match is currently frozen (no movement, firing, or bot AI). */
      readonly frozen: boolean;
      /** Freeze or unfreeze play (scripted games). */
      setFrozen(on: boolean): boolean;
      /** Enable or pause bot AI thinking without freezing players (e.g. round freeze). */
      setBotsThink(on: boolean): boolean;
      /** Toggle whether dying soldiers fling their held weapon onto the floor. */
      setDropOnDeath(on: boolean): boolean;
      /** Toggle whether dead players can press Space to skip remaining respawn wait. */
      setHurry(on: boolean): boolean;
      /** Configure the match's Surface HUD ("default", "replace", "overlay", or "none") and optional hidden sections. */
      setHud(mode: HudMode, opts?: HudOptions): boolean;
      /** Read the current public match state (phase, clock limits, winner, HUD config, etc.). */
      state(): MatchStateInfo;
      /** Update public match state fields (phase, round, match, limits, winner, banner, title, etc.). */
      setState(patch: MatchStatePatch): boolean;
      /** Emit a standard `mode` event ("start", "end", "round", etc.) for audio, results UI, and replays. */
      emitMode(what: string, winner?: number, matchNum?: number): boolean;
      /** The freeze over now: the round live. False: not in a freeze. */
      startRound(): boolean;
      /** The live round over now, won by `team` (for `reason`; -1: drawn, where the game has draws — not Strike). False: no live round. */
      endRound(team: number, reason?: string): boolean;
      /** The round's end over now: the next round's freeze (or the match's end, after the last). */
      nextRound(): boolean;
      /** End the match now, won by `team` (-1: a draw). The `matchEnd` hooks are asked, as when the mode ends it. */
      end(team: number, reason?: string): boolean;
      /** Has the match ended (and not yet begun again)? */
      readonly over: boolean;
  }>;

  export const rules: Readonly<{
      /** A rule of the match by its name ("friendlyFire", "damageScale", "respawnDelay" …), or undefined: none such. */
      get(name: string): RuleValue | undefined;
      /** Set a rule of the match (held to its range): false — no such rule, invalid value, or refused by ruleChange. */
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
      /** Define a data-only variant of a shipped item and return its content-addressed id. */
      define(name: string, spec: ItemSpec): string;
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
      panel(who: Player, id: string, spec: PanelSpec | null): void;
      menu(who: Player, id: string, spec: MenuSpec | null): void;
      dialog(who: Player, id: string, spec: DialogSpec | null): void;
      /** One player's private HUD; null clears it. No DOM, HTML, external URLs or code crosses the wire. */
      set(who: Player, view: GameScreen | null): void;
  }>;

  /** Callback invoked when a client's custom UI sends an event via `ScrimUI.send(event, payload)`. */
  export type UiEventFn = (who: Player, payload: Json) => void;
  /** Replicated key-value SyncTables pushed to clients' sandboxed Surface UIs. */
  export interface SyncTables {
      /** Set a public key replicated to all clients. */
      set(table: string, key: string, value: Json): void;
      /** Set an owner-private key replicated ONLY to `who`'s client. */
      setFor(who: Player, table: string, key: string, value: Json): void;
      /** Set a team-scoped key replicated ONLY to players on `team`. */
      setTeam(team: number, table: string, key: string, value: Json): void;
      /** Read a public key from `table` (undefined if absent). */
      get(table: string, key: string): Json | undefined;
      /** Read an owner-private key for `who` from `table` (undefined if absent). */
      getFor(who: Player, table: string, key: string): Json | undefined;
      /** Read a team-scoped key for `team` from `table` (undefined if absent). */
      getTeam(team: number, table: string, key: string): Json | undefined;
      /** Delete a public key from `table`. */
      delete(table: string, key: string): void;
      /** Delete an owner-private key for `who` from `table`. */
      deleteFor(who: Player, table: string, key: string): void;
      /** Delete a team-scoped key for `team` from `table`. */
      deleteTeam(team: number, table: string, key: string): void;
      /** List all public keys currently set in `table`. */
      keys(table: string): string[];
      /** Clear all keys in `table` (public, team, and owner-private). */
      clear(table: string): void;
      /** Clear all owner-private keys for `who` in `table`. */
      clearFor(who: Player, table: string): void;
      /** Clear all team-scoped keys for `team` in `table`. */
      clearTeam(team: number, table: string): void;
  }
  /** Bidirectional typed event channel between server scripts and sandboxed Surface UIs. */
  export interface UiApi {
      /** Send a typed event to one player's custom UI. */
      send(who: Player, event: string, payload?: Json): void;
      /** Send a typed event to every player on `team`. */
      sendTeam(team: number, event: string, payload?: Json): void;
      /** Broadcast a typed event to every connected client's custom UI. */
      broadcast(event: string, payload?: Json): void;
      /** Listen for authenticated events sent from a player's custom UI via `ScrimUI.send(event, payload)`. */
      on(event: string, fn: UiEventFn): Off;
  }
  /** Replicated SyncTables API (`tables.set`, `setFor`, `setTeam`, `get`, `delete`, `keys`, `clear`). */
  export const tables: SyncTables;
  /** Bidirectional custom UI events API (`ui.send`, `sendTeam`, `broadcast`, `on`). */
  export const ui: UiApi;
}

declare module "scrim/std" {
  import type { Player, ScrimEvents, Vec } from "scrim";
  /** Build a standard tactical loadout honoring a player's chosen primary weapon (`player.spawnPrimary`). */
  export function kitLoadout(primary?: string, base?: readonly string[]): string[];
  /** Leading side (team index or player id), its score, and whether another side ties it. */
  export interface Standing {
      readonly leader: number;
      readonly score: number;
      readonly tied: boolean;
  }
  /** Find the leading team across `match.teams()`. */
  export function teamLead(): Standing;
  /** Find the leading non-summon player by kills across `players.all()`. */
  export function soldierLead(): Standing;
  /** Options for `scoreEnemyKill`. */
  export interface ScoreKillOptions {
      /** Also increment the killer's team score (default true; set false for FFA/round modes). */
      readonly teamScore?: boolean;
      /** Points per kill (default 1). */
      readonly points?: number;
  }
  /**
   * Score a standard hostile kill from a `"death"` event:
   * ignores summons, team-switch deaths, self-kills, and friendly kills; credits killer kills,
   * optional team score, and assister assists.
   */
  export function scoreEnemyKill(e: ScrimEvents["death"], opts?: ScoreKillOptions): boolean;
  /** Hook `spawn` so every spawning soldier receives the standard tactical loadout honoring `spawnPrimary`. */
  export function useSandboxLoadout(extra?: readonly string[]): () => void;
  /** Hook `spawn` so every respawn picks a safe random walkable Deathmatch spot away from enemies. */
  export function useDmSpawns(): () => void;
  /** Configuration for `runScoreMatch` (used by TDM, DM, and custom score-limit games). */
  export interface ScoreMatchConfig {
      /** Display title on the Surface HUD. */
      readonly title: string;
      /** Score target (0 = no score limit). Falls back to `match.option("scoreLimit")`. */
      readonly scoreLimit?: number;
      /** Time limit in seconds (0 = no clock limit). Falls back to `match.option("timeLimit")`. */
      readonly timeLimit?: number;
      /** Pause in seconds after match end before restarting. Falls back to `match.option("intermission")`. */
      readonly intermission?: number;
      /** True for individual FFA standings (DM); false for team standings (TDM). */
      readonly ffa?: boolean;
      /** True to automatically score hostile kills while playing (default true). */
      readonly scoreKills?: boolean;
      /** Optional custom standings evaluator (defaults to `soldierLead` when `ffa`, else `teamLead`). */
      readonly lead?: () => Standing;
      /** Optional callback fired whenever a new match starts. */
      readonly onStart?: (matchNumber: number) => void;
      /** Optional callback fired when a match ends. */
      readonly onEnd?: (winner: number, reason: string) => void;
  }
  /**
   * Run a complete score-and-time match lifecycle on the blank scripted engine:
   * live play -> score/time limit -> frozen end banner -> intermission -> score clear & full arena reset.
   */
  export function runScoreMatch(config: ScoreMatchConfig): () => void;
  /** Configuration for `runRoundMatch` (used by Elimination and custom round-based games). */
  export interface RoundMatchConfig {
      /** Display title on the Surface HUD. */
      readonly title: string;
      /** Rounds needed to win the match (default 8). */
      readonly scoreLimit?: number;
      /** Maximum rounds before match ends (default 15). */
      readonly maxRounds?: number;
      /** Pre-round freeze time in seconds (default 4). */
      readonly freezeTime?: number;
      /** Live round clock in seconds (default 90). */
      readonly roundTime?: number;
      /** Post-round celebration time in seconds (default 4). */
      readonly endDelay?: number;
      /** Match-over intermission in seconds (default 10). */
      readonly intermission?: number;
      /** Optional callbacks. */
      readonly onFreeze?: (round: number) => void;
      readonly onRoundStart?: (round: number) => void;
      readonly onRoundEnd?: (round: number, winner: number, reason: string) => void;
      readonly onMatchEnd?: (winner: number, reason: string) => void;
  }
  /**
   * Run a complete round-based elimination lifecycle on the blank scripted engine:
   * freeze (standby) -> live (no mid-round respawn, wipeout or clock win) -> roundOver -> next round -> match end -> intermission.
   */
  export function runRoundMatch(config: RoundMatchConfig): () => void;

  /** A purchasable entry shown in the Surface Buy Menu (`std:shop`). */
  export interface ShopOffer {
      readonly id: string;
      readonly name: string;
      readonly category: string;
      readonly price: number;
      /** Item id to grant via `player.give(item)`. */
      readonly item?: string;
      /** Set kevlar armour to at least this value. */
      readonly armour?: number;
      /** Heal up to this amount of HP. */
      readonly heal?: number;
      /** Refill all carried weapons' magazines and reserves. */
      readonly refill?: boolean;
      /** Restrict purchase to a specific team index (-1 or omitted: any team). */
      readonly team?: number;
  }
  /** Configuration for `runEconomy`. */
  export interface EconomyConfig {
      readonly startMoney?: number;
      readonly maxMoney?: number;
      readonly killReward?: number;
      readonly roundWinReward?: number;
      readonly roundLossBase?: number;
      readonly roundLossStep?: number;
      readonly maxLossStreak?: number;
      /** Keybind for toggling the Surface Buy Menu (default `"KeyB"`). Set `""` to disable keybind. */
      readonly toggleKey?: string;
      /** Static or dynamic shop catalog (defaults to `defaultShopCatalog()`). */
      readonly catalog?: readonly ShopOffer[];
      /** Optional guard controlling when a player may buy (e.g. during freeze/prep phase). */
      readonly canBuy?: (who: Player) => boolean;
      /** Optional callback fired after a successful purchase. */
      readonly onBuy?: (who: Player, offer: ShopOffer) => void;
  }
  /** Handle returned by `runEconomy` to drive round payouts and shop visibility. */
  export interface EconomyHandle {
      openShop(who: Player): void;
      closeShop(who: Player): void;
      toggleShop(who: Player): void;
      sync(who: Player): void;
      syncAll(): void;
      resetAll(): void;
      awardRound(winnerTeam: number): void;
      pay(who: Player, amount: number): number;
      setCatalog(offers: readonly ShopOffer[]): void;
      stop(): void;
  }
  /** Build a registry-driven shop catalog from `items.list()` plus Kevlar Vest, Ammo Refill, and Med Stim. */
  export function defaultShopCatalog(): ShopOffer[];
  /**
   * Run a complete multiplayer economy & interactive Scrim Surface Buy Menu (`tables: "std:shop"`, `ui: "std:buy"`).
   */
  export function runEconomy(config?: EconomyConfig): EconomyHandle;

  /** One phase of a shrinking storm zone. */
  export interface StormPhase {
      /** Hold duration before shrinking begins (seconds). */
      readonly wait: number;
      /** Shrink duration from previous radius to next radius (seconds). */
      readonly shrink: number;
      /** Target radius as a fraction of the initial radius (0..1). */
      readonly radiusRatio: number;
      /** Damage per second dealt to players outside the circle. */
      readonly dps: number;
  }
  /** Configuration for `runStormZone`. */
  export interface StormZoneConfig {
      readonly phases?: readonly StormPhase[];
      readonly center?: Vec;
      readonly initialRadius?: number;
      readonly color?: string;
      readonly onPhase?: (phase: number, snap: StormZoneSnapshot) => void;
  }
  /** Replicated storm zone state published to `tables.get("std:storm", "zone")`. */
  export interface StormZoneSnapshot {
      readonly phase: number;
      readonly active: boolean;
      readonly shrinking: boolean;
      readonly x: number;
      readonly y: number;
      readonly radius: number;
      readonly targetX: number;
      readonly targetY: number;
      readonly targetRadius: number;
      readonly dps: number;
      readonly nextChangeAt: number;
  }
  /** Handle returned by `runStormZone`. */
  export interface StormZoneHandle {
      state(): StormZoneSnapshot;
      reset(): void;
      stop(): void;
  }
  /**
   * Run a deterministic multi-phase shrinking safe zone with damage outside the circle, map decals,
   * and automatic Scrim Surface Radar visualization (`std:storm`).
   */
  export function runStormZone(config?: StormZoneConfig): StormZoneHandle;

  /** One enemy group spawned during a survival wave. */
  export interface WaveEnemySpec {
      readonly actor: string;
      readonly name: string;
      readonly count: number;
      readonly weapon?: string;
      readonly hpMax?: number;
      readonly speed?: number;
      readonly reward?: number;
  }
  /** Configuration for `runWaveSurvival`. */
  export interface WaveSurvivalConfig {
      readonly title: string;
      readonly maxWaves?: number;
      readonly prepTime?: number;
      readonly intermission?: number;
      readonly survivorTeam?: number;
      readonly enemyTeam?: number;
      readonly waves: (waveNum: number) => readonly WaveEnemySpec[];
      readonly onWaveStart?: (waveNum: number) => void;
      readonly onWaveClear?: (waveNum: number) => void;
      readonly onVictory?: () => void;
      readonly onDefeat?: () => void;
  }
  /**
   * Run a deterministic PvE wave-survival lifecycle:
   * prep countdown -> wave spawn -> enemies hunt survivors -> wave clear revive & bonus -> victory / defeat -> restart.
   */
  export function runWaveSurvival(config: WaveSurvivalConfig): () => void;
}

/** The API as a global, for a script that does not import it. */
declare const scrim: typeof import("scrim");
