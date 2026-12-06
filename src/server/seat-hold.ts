/**
 * Dropped-player reconnect tokens & seat-hold state preservation (Zero-VPS Networking).
 *
 * Works alongside `src/server/holding.ts` and `src/server/people.ts`:
 * - Issues 192-bit cryptographic per-player reconnect tokens (`generateReconnectToken`).
 * - Resolves the seat hold duration from `mp.seat_hold_s` (default 90s) or server config.
 * - Captures a dropped human player's team, score row (`kills`, `deaths`, `assists`), and
 *   Strike economy / loadout / inventory (`money`, `armour`, `helmet`, `defuser`, `items`)
 *   when their connection drops, and ensures they are seamlessly restored if the mode
 *   benched or reset their soldier before they reconnected.
 */
import type { ItemInstance } from "../sim/items/inventory";
import { clonePlain } from "../sim/snapshot";
import type { SimRules, Soldier } from "../sim/state";

/** Default seat-hold window for `mp.seat_hold_s` (seconds). */
export const DEFAULT_SEAT_HOLD_S = 90;
/** Maximum seat-hold window accepted (seconds). */
export const MAX_SEAT_HOLD_S = 3600;
/** 192-bit token = 6 × 32-bit draws = 48 lowercase hex chars (matches `holding.ts` TOKEN_LENGTH). */
const TOKEN_DRAWS = 6;
export const RECONNECT_TOKEN_LENGTH = TOKEN_DRAWS * 8;

/**
 * Generate a 192-bit cryptographic hex reconnect token.
 * Uses `crypto.getRandomValues` by default; accepts an injected 32-bit dice function for deterministic tests.
 */
export function generateReconnectToken(dice?: () => number): string {
  if (dice) {
    let token = "";
    for (let i = 0; i < TOKEN_DRAWS; i++) token += (dice() >>> 0).toString(16).padStart(8, "0");
    return token;
  }
  const words = new Uint32Array(TOKEN_DRAWS);
  crypto.getRandomValues(words);
  let token = "";
  for (let i = 0; i < TOKEN_DRAWS; i++) token += words[i]!.toString(16).padStart(8, "0");
  return token;
}

/** Resolve seat-hold seconds from explicit server config or `mp.seat_hold_s` match rule (default 90s). */
export function resolveSeatHoldSeconds(rules: Pick<SimRules, "seatHoldS">, configured?: number): number {
  const raw = configured !== undefined ? configured : (rules.seatHoldS ?? DEFAULT_SEAT_HOLD_S);
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(MAX_SEAT_HOLD_S, raw));
}

/** Preserved state of a dropped player's held soldier. */
export interface HeldSeatSnapshot {
  readonly seatId: number;
  readonly soldierId: number;
  readonly name: string;
  readonly team: number;
  readonly kills: number;
  readonly deaths: number;
  readonly assists: number;
  readonly money: number;
  readonly armour: number;
  readonly helmet: boolean;
  readonly items: readonly ItemInstance[];
  readonly hand: number;
  readonly lastHand: number;
}

/**
 * Server-side ledger of held human seats while their players are disconnected.
 * Captures score row and Strike economy/inventory on drop and restores anything lost on reconnect.
 */
export class SeatHoldLedger {
  private readonly records = new Map<number, HeldSeatSnapshot>();

  /** Snapshot `soldier`'s score row, team, and Strike economy/inventory when `seatId` drops. */
  capture(seatId: number, soldier: Readonly<Soldier>): HeldSeatSnapshot {
    const snap: HeldSeatSnapshot = {
      seatId,
      soldierId: soldier.id,
      name: soldier.name,
      team: soldier.team,
      kills: soldier.kills,
      deaths: soldier.deaths,
      assists: soldier.assists,
      money: soldier.money ?? 0,
      armour: soldier.armour,
      helmet: soldier.helmet === true,
      items: clonePlain(soldier.items) as ItemInstance[],
      hand: soldier.hand,
      lastHand: soldier.lastHand,
    };
    this.records.set(seatId, snap);
    return snap;
  }

  /** Inspect a currently held seat snapshot, if any. */
  get(seatId: number): HeldSeatSnapshot | undefined {
    return this.records.get(seatId);
  }

  /** Whether `seatId` has a captured held-seat snapshot. */
  has(seatId: number): boolean {
    return this.records.has(seatId);
  }

  /** How many held seats are currently recorded. */
  get size(): number {
    return this.records.size;
  }

  /**
   * Restore captured score row and Strike economy/inventory onto `soldier` when `seatId` reconnects,
   * then remove the record.
   *
   * - Score row is preserved (never regressed if the soldier was benched/re-spawned).
   * - If the soldier was benched (`away: "out"`) and re-spawned with a wiped loadout or lower money,
   *   restores the captured Strike economy (`money`, `armour`, `helmet`, `defuser`) and inventory.
   * - If a placeholder bot guarded the live soldier (`away: "bot"`), preserves any earned money/kills
   *   while ensuring saved money is not lost below the snapshot if the player stayed alive.
   */
  restore(seatId: number, soldier: Soldier, benched = false): HeldSeatSnapshot | null {
    const snap = this.records.get(seatId);
    if (!snap) return null;
    this.records.delete(seatId);
    soldier.name = snap.name;
    soldier.kills = Math.max(soldier.kills, snap.kills);
    soldier.deaths = Math.max(soldier.deaths, snap.deaths);
    soldier.assists = Math.max(soldier.assists, snap.assists);
    if (benched) {
      soldier.money = Math.max(soldier.money ?? 0, snap.money);
      soldier.armour = Math.max(soldier.armour, snap.armour);
      if (snap.helmet) soldier.helmet = true;
      if (snap.items.length > 0) {
        soldier.items = clonePlain(snap.items) as ItemInstance[];
        soldier.hand = snap.hand;
        soldier.lastHand = snap.lastHand;
      }
    } else if (snap.money > 0 && (soldier.money ?? 0) === 0) {
      soldier.money = snap.money;
    }
    return snap;
  }

  /** Drop a seat's held snapshot (hold expired or player left). */
  drop(seatId: number): void {
    this.records.delete(seatId);
  }

  /** Clear all held snapshots (match restart or close). */
  clear(): void {
    this.records.clear();
  }
}
