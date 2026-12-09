/**
 * Events: what happened in the match, told once a tick is whole (as it ends), in the order it happened, each with
 * its stamp. Every event of the game can be heard by its type (`on("bounce", …)`); those below are typed, and their
 * fields are pinned by API v1 (the compatibility suite holds the game to them). Hearing is not changing: to change or
 * cancel what is about to happen, use a hook (`hook`).
 *
 * Players and things are numbers in events (`victimId`, `soldierId`, `entityId`): `player(id)` wraps one.
 */
import { addAnyListener, addListener } from "./_runtime";
import type { Off, Stamp } from "./types";

/** The typed events (see the file's comment). */
export interface ScrimEvents {
  /** A soldier (re)spawned. */
  spawn: { readonly soldierId: number; readonly team: number; readonly x: number; readonly y: number; readonly angle: number };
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
  shot: { readonly soldierId: number; readonly weapon: string; readonly x: number; readonly y: number; readonly angle: number; readonly mag: number };
  /** A reload's stage ("start" … "done", "cancel"). */
  reload: { readonly soldierId: number; readonly weapon: string; readonly stage: string };
  /** A weapon was taken off the floor (or a rack). */
  pickup: { readonly soldierId: number; readonly dropId: number; readonly weapon: string };
  /** A weapon was let go. */
  drop: { readonly soldierId: number; readonly dropId: number; readonly weapon: string; readonly x: number; readonly y: number };
  /** An item was given (the sandbox's Give, a script's). */
  give: { readonly soldierId: number; readonly item: string };
  /** A soldier switched what is in its hand. */
  switch: { readonly soldierId: number; readonly slot: number; readonly from: string | null; readonly to: string };
  /** Something was healed. */
  heal: { readonly targetId: number; readonly targetKind: string; readonly amount: number; readonly hpLeft: number; readonly source: string };
  /** A status took (burning, blinded …), and one ended. */
  status: { readonly targetId: number; readonly status: string; readonly amount: number; readonly hold: number; readonly source: string; readonly by: number };
  statusEnd: { readonly targetId: number; readonly status: string; readonly reason: string };
  /** A grenade or a shell burst. */
  explode: { readonly grenadeId: number; readonly ownerId: number; readonly x: number; readonly y: number; readonly radius: number };
  /** A soldier left the match. */
  leave: { readonly soldierId: number };
  /** A player went away, came back, or left for good. */
  presence: { readonly soldierId: number; readonly name: string; readonly team: number; readonly what: string };
  /** The match's mode said something: a match began ("start") or ended ("end", won by `winner`). */
  mode: { readonly mode: string; readonly what: string; readonly winner: number; readonly match: number };
  /** Money changed hands (Strike). */
  money: { readonly soldierId: number; readonly amount: number; readonly money: number; readonly why: string; readonly item: string };
  /** Strike's rounds: "freeze", "live", "over" (won by `team`) … */
  strike: { readonly what: string; readonly round: number; readonly team: number; readonly side: number; readonly by: number; readonly value: number; readonly note: string };
  /** The world was reset for a new round (or the next match). */
  roundReset: { readonly mode: string; readonly cleared: number; readonly restored: number };
  /** A game of rounds (Elimination, Wildcard) moved on: "freeze", "live", "won" (by `team`; -1: drawn), "match". */
  round: { readonly what: string; readonly round: number; readonly team: number; readonly by: number; readonly value: number; readonly note: string };
  /** The match began again from its first tick (a restart). */
  reset: { readonly seed: number };
  /** A player interacted (pressed or held E) with a script-spawned custom entity (`world.spawnEntity`). */
  entityInteract: { readonly entityId: number; readonly soldierId: number; readonly tag: string; readonly label: string; readonly x: number; readonly y: number };
  /** A player in `"cursor"` control mode clicked the world. */
  cursorClick: { readonly soldierId: number; readonly button: number; readonly x: number; readonly y: number; readonly entityId: number };
}

/** A typed event's type. */
export type ScrimEventType = keyof ScrimEvents;

/** Hear events of `type` from now on (see the file's comment). */
export function on<K extends ScrimEventType>(type: K, fn: (e: ScrimEvents[K], at: Stamp) => void): Off;
export function on(type: string, fn: (e: { readonly [key: string]: unknown }, at: Stamp) => void): Off;
export function on(type: string, fn: (e: never, at: Stamp) => void): Off {
  return addListener(type, fn);
}

/** Hear every event of the game (its type, its fields, its stamp). */
export function onAny(fn: (type: string, e: { readonly [key: string]: unknown }, at: Stamp) => void): Off {
  return addAnyListener(fn as (type: string, e: never, at: Stamp) => void);
}
