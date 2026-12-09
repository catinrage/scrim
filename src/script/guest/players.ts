/**
 * Players: every soldier of the match — people and bots — by its number (a handle). A `Player` is a light wrapper:
 * each getter asks the match as it stands now, each action does it now (inside the tick), and two wrappers of the
 * same number are the same player (`is`). A player that left answers as nobody: `exists` is false, its getters say
 * nothing (0, "", false) and its actions do nothing.
 */
import { N, parsed } from "./_natives";
import { math } from "./core";
import type { Json, Vec } from "./types";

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
  readonly uid:number;
  readonly item: string;
  /** Rounds in it, and in reserve (0 for what has none); how many of it (a stack). */
  readonly mag: number;
  readonly reserve: number;
  readonly count: number;
  /** It is the one in hand. */
  readonly held: boolean;
}

export type BotDirective=({readonly kind:"follow";readonly target:number}|{readonly kind:"defend"|"hold";readonly x:number;readonly y:number})&{readonly radius?:number;readonly offset?:number};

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
  /** Raise an exact carried instance (-1: holster), through beforeWeaponSwitch. */
  equip(uid: number): boolean { return N.sDo(this.id, "equip", uid) === true; }
  /** Drop one of an exact carried instance, preserving its ammunition and ordinary drop behavior. */
  drop(uid: number): boolean { return N.sDo(this.id, "drop", uid) === true; }
  /** Begin an ordinary reload of the item in hand; returns false if unavailable or refused. */
  reload(): boolean { return N.sDo(this.id, "reload") === true; }
  /** Add horizontal velocity (m/s, each component -30..30); normal collision/friction applies. */
  applyImpulse(x: number, y: number): boolean { return N.sDo(this.id, "impulse", x, y) === true; }
  /** Rename this player; nameChange can modify or refuse it. */
  rename(name: string): boolean { return N.sDo(this.id, "rename", name) === true; }
  constructor(readonly id: number) {}

  /** It is in the match. */
  get exists(): boolean {
    return N.sGet(this.id, "exists") === true;
  }
  get name(): string {
    return (N.sGet(this.id, "name") as string | undefined) ?? "";
  }
  /** Its team: an index into `match.teams()`. */
  get team(): number {
    return (N.sGet(this.id, "team") as number | undefined) ?? -1;
  }
  get isBot(): boolean {
    return N.sGet(this.id, "isBot") === true;
  }
  /** A temporary actor raised by another player, with no player seat. */
  get isSummon(): boolean {
    return N.sGet(this.id, "isSummon") === true;
  }
  get alive(): boolean {
    return N.sGet(this.id, "alive") === true;
  }
  get hp(): number {
    return (N.sGet(this.id, "hp") as number | undefined) ?? 0;
  }
  set hp(v: number) {
    N.sSet(this.id, "hp", v);
  }
  /** Its most hit points (its body's, or its tuning's). */
  get hpMax(): number {
    return (N.sGet(this.id, "hpMax") as number | undefined) ?? 0;
  }
  /** Its kevlar's points. */
  get armour(): number {
    return (N.sGet(this.id, "armour") as number | undefined) ?? 0;
  }
  set armour(v: number) {
    N.sSet(this.id, "armour", v);
  }
  get x(): number {
    return (N.sGet(this.id, "x") as number | undefined) ?? 0;
  }
  get y(): number {
    return (N.sGet(this.id, "y") as number | undefined) ?? 0;
  }
  get position(): Vec {
    return { x: this.x, y: this.y };
  }
  /** Where it aims (radians, 0 east, π/2 south). */
  get aim(): number {
    return (N.sGet(this.id, "aim") as number | undefined) ?? 0;
  }
  set aim(v: number) {
    N.sSet(this.id, "aim", v);
  }
  /** How far off the point it aims at is (m: a player's cursor, a bot's target). */
  get aimDist(): number {
    return (N.sGet(this.id, "aimDist") as number | undefined) ?? 0;
  }
  /** The point it aims at (its aim, `aimDist` out). */
  get aimPoint(): Vec {
    const a = this.aim, d = this.aimDist;
    return { x: this.x + math.cos(a) * d, y: this.y + math.sin(a) * d };
  }
  get kills(): number {
    return (N.sGet(this.id, "kills") as number | undefined) ?? 0;
  }
  set kills(v: number) {
    N.sSet(this.id, "kills", v);
  }
  get deaths(): number {
    return (N.sGet(this.id, "deaths") as number | undefined) ?? 0;
  }
  set deaths(v: number) {
    N.sSet(this.id, "deaths", v);
  }
  get assists(): number {
    return (N.sGet(this.id, "assists") as number | undefined) ?? 0;
  }
  set assists(v: number) {
    N.sSet(this.id, "assists", v);
  }
  /** The primary weapon id the player chose to spawn with (e.g. "m4a1", or "" for default). */
  get spawnPrimary(): string {
    return (N.sGet(this.id, "spawnPrimary") as string | undefined) ?? "";
  }
  /** Current player control mode ("soldier", "cursor", or "raw"). */
  get controlMode(): ControlMode {
    return ((N.sGet(this.id, "controlMode") as string | undefined) ?? "soldier") as ControlMode;
  }
  /** Switch how this player controls the game ("soldier" = tactical shooter, "cursor" = free cursor/RTS, "raw" = script-driven). */
  setControlMode(mode: ControlMode): boolean {
    return N.sDo(this.id, "controlMode", mode) === true;
  }
  /** Its money (a mode with a shop: Strike). */
  get money(): number {
    return (N.sGet(this.id, "money") as number | undefined) ?? 0;
  }
  set money(v: number) {
    N.sSet(this.id, "money", v);
  }
  /** Its skin: an index into its team's looks. */
  get skin(): number {
    return (N.sGet(this.id, "skin") as number | undefined) ?? 0;
  }
  set skin(v: number) {
    N.sDo(this.id, "skin", v);
  }
  /** Its body's radius (m). */
  get radius(): number {
    return (N.sGet(this.id, "radius") as number | undefined) ?? 0;
  }
  /** The item in its hand ("" for none). */
  get held(): string {
    return (N.sGet(this.id, "held") as string | undefined) ?? "";
  }
  /** It is crouched (0 standing .. 1). */
  get crouch(): number {
    return (N.sGet(this.id, "crouch") as number | undefined) ?? 0;
  }
  /** Seconds of spawn protection left. */
  get protection(): number {
    return (N.sGet(this.id, "protection") as number | undefined) ?? 0;
  }
  set protection(v: number) {
    N.sSet(this.id, "protection", v);
  }

  /** What it carries. */
  items(): CarriedItem[] {
    return parsed(N.sDo(this.id, "items") as string | undefined, []);
  }
  /** Does it carry `item`? */
  has(item: string): boolean {
    return N.sDo(this.id, "has", item) === true;
  }
  /** Heal it by `amount` (up to its most): what it gained. */
  heal(amount: number): number {
    return (N.sDo(this.id, "heal", amount) as number | undefined) ?? 0;
  }
  /** Hurt it as a blow of `amount` would, `by` (a player's id; -1 the world) of damage type `type`: what it lost. */
  damage(amount: number, by = -1, type = "bullet"): number {
    return (N.sDo(this.id, "damage", amount, by, type) as number | undefined) ?? 0;
  }
  /** Kill it now (credited to `by`; -1 the world). False: it was not alive. */
  kill(by = -1): boolean {
    return N.sDo(this.id, "kill", by) === true;
  }
  /** Bring it back now, where its mode spawns it (a dead one). False: it is alive, or there is no room. */
  respawn(): boolean {
    return N.sDo(this.id, "respawn") === true;
  }
  /** Set a dead player's respawn countdown in seconds (< 0: stay dead until respawned by script). */
  setRespawnTimer(seconds: number): boolean {
    return N.sDo(this.id, "respawnTimer", seconds) === true;
  }
  /** Put a living player into or out of round-freeze standby. */
  standBy(on: boolean): boolean {
    return N.sDo(this.id, "standBy", on) === true;
  }
  /** Put it at (x, y), at rest. */
  teleport(x: number, y: number): boolean {
    return N.sDo(this.id, "teleport", x, y) === true;
  }
  /** Give it a fresh `item` (raised): false for no such item, or a dead player. */
  give(item: string): boolean {
    return N.sDo(this.id, "give", item) === true;
  }
  /** Move one exact item (one from a stack) to a nearby friendly player with free inventory space. */
  transferTo(other:Player,uid:number):boolean{return N.sDo(this.id,"transfer",other.id,uid)===true;}
  /** Direct a bot this script spawned. It keeps ordinary perception, combat and pathfinding. */
  order(order:BotDirective|null):boolean{return N.sDo(this.id,"order",order===null?null:JSON.stringify(order))===true;}
  /** Take `item` from it (one of a stack): false if it has none. */
  take(item: string): boolean {
    return N.sDo(this.id, "take", item) === true;
  }
  /** Take everything it carries (`keep`: but these). */
  strip(keep: readonly string[] = []): void {
    N.sDo(this.id, "strip", JSON.stringify(keep));
  }
  /** Fill its magazines and reserves. */
  refill(): void {
    N.sDo(this.id, "refill");
  }
  /** Set what is in its `item`: `mag` rounds loaded and `reserve` spare (absent: as it is). False: it has no such item. */
  ammo(item: string, mag: number, reserve?: number): boolean {
    return N.sDo(this.id, "ammo", item, mag, reserve ?? -1) === true;
  }
  /** Hold it where it stands, its hands empty of use, for `seconds` (Infinity: until `unfreeze`). */
  freeze(seconds = Infinity): void {
    N.sDo(this.id, "freeze", Number.isFinite(seconds) ? seconds : -1);
  }
  unfreeze(): void {
    N.sDo(this.id, "unfreeze");
  }
  /** End one active status, such as bleeding after a field treatment. */
  clearStatus(status: string): boolean { return N.sDo(this.id, "clearStatus", status) === true; }
  /**
   * Dose it with status `status` ("burning", "blinded", "stunned" …): `amount` (1: full), held `hold` s, dosed `by` a
   * player (its id; -1: the world) — a "spotted" status shows it to `by`'s team, a blow it deals is `by`'s.
   */
  status(status: string, amount = 1, hold = -1, by = -1): boolean {
    return N.sDo(this.id, "status", status, amount, hold, by) === true;
  }
  /** Hide it from its enemies beyond `within` m (and make it `stealth` see-through); `hide(null)` shows it again. */
  hide(within: number | null = 0, stealth = 1): void {
    this.tune(within === null ? { hide: null, stealth: null } : { hide: within, stealth });
  }
  /** Its body's radius (m: 0.2 .. 2). */
  resize(radius: number): boolean {
    return N.sDo(this.id, "resize", radius) === true;
  }
  /** The body it fights in (an actor's id: "soldier", or one of `actors.define`). */
  get actor(): string {
    return String(N.sGet(this.id, "actor") ?? "");
  }
  /** Fight in actor `actor`'s body from now on (its look, radius, health and speed; its tuning stays): false for no such actor. */
  become(actor: string): boolean {
    return N.sDo(this.id, "become", actor) === true;
  }
  /**
   * Throw projectile `def` ("he", "smoke", "rime-flask" …) from its hand as a grenade is thrown: on the arc that lands
   * at its aim point, or `range` m out along its aim; it is `item`'s (default: `def`) and its own. Its id, or null
   * (dead, no such projectile or item, or too many in flight).
   */
  throwProjectile(def: string, item = "", range = -1): number | null {
    const id = N.sDo(this.id, "throw", def, item, range);
    return typeof id === "number" ? id : null;
  }
  /** Move it to `team` (a team in play): it keeps its life and what it carries. */
  setTeam(team: number): boolean {
    return N.sDo(this.id, "team", team) === true;
  }
  /** Tune it (see `PlayerTune`): the fields given change. */
  tune(t: PlayerTune): boolean {
    return N.sTune(this.id, JSON.stringify(t));
  }
  /** Its tuning now (only what is set). */
  tuning(): PlayerTune {
    return parsed(N.sDo(this.id, "tuning") as string | undefined, {});
  }
  /** Can it see `other` (eye to eye: walls, smoke)? */
  sees(other: Player): boolean {
    return N.sees(this.id, other.id);
  }
  /** Is it the same player as `other`? */
  is(other: Player | null | undefined): boolean {
    return !!other && other.id === this.id;
  }
  /** Its data, kept per player by this script (see `show`). */
  get data(): PlayerData {
    const id = this.id;
    return {
      get: (key) => parsed<Json | undefined>(N.dGet("player", id, key), undefined),
      set: (key, value) => N.dSet("player", id, key, value === undefined ? undefined : JSON.stringify(value)),
      keys: () => parsed<string[]>(N.dKeys("player", id), []),
    };
  }
  /** A line in its chat, from the server. */
  tell(text: string): void {
    N.say("chat", this.id, -1, String(text));
  }
  /** Words in the middle of its screen, a moment. */
  centerPrint(text: string): void {
    N.say("center", this.id, -1, String(text));
  }
}

/** Which players a query takes. */
export interface PlayerFilter {
  readonly team?: number;
  readonly alive?: boolean;
  readonly bots?: boolean;
}

/** The player of number `id`, or null: no such player. */
export function player(id: number): Player | null {
  return Number.isInteger(id) && id >= 0 && N.sGet(id, "exists") === true ? new Player(id) : null;
}

const listOf = (json: string): Player[] => parsed<number[]>(json, []).map((id) => new Player(id));

/** The match's players. */
export const players = Object.freeze({
  /** Spawn a script-owned bot in an actor's body (64 per script). Null for an invalid or blocked position. */
  spawn(team: number, actor: string, name: string, x: number, y: number): Player | null {
    const id = N.sSpawn(team, actor, name, x, y);
    return id >= 0 ? new Player(id) : null;
  },
  /** Remove a bot this script spawned. Human players and another script's actors cannot be removed. */
  remove(who: Player | number): boolean {
    return N.sRemove(typeof who === "number" ? who : who.id);
  },
  /** Everyone in the match, in the roster's order (or those `filter` takes). */
  all(filter: PlayerFilter = {}): Player[] {
    return listOf(N.sIds(JSON.stringify(filter)));
  },
  /** The living (of `team`, given one). */
  alive(team?: number): Player[] {
    return listOf(N.sIds(JSON.stringify(team === undefined ? { alive: true } : { alive: true, team })));
  },
  /** Those of `team`. */
  ofTeam(team: number): Player[] {
    return listOf(N.sIds(JSON.stringify({ team })));
  },
  /** Those within `r` m of (x, y), nearest first. */
  near(x: number, y: number, r: number, filter: PlayerFilter = {}): Player[] {
    return listOf(N.sNear(x, y, r, JSON.stringify(filter)));
  },
  /** The one called `name` (any case), or null. */
  named(name: string): Player | null {
    const n = name.toLowerCase();
    return players.all().find((p) => p.name.toLowerCase() === n) ?? null;
  },
  /** How many there are (that `filter` takes). */
  count(filter: PlayerFilter = {}): number {
    return parsed<number[]>(N.sIds(JSON.stringify(filter)), []).length;
  },
});
