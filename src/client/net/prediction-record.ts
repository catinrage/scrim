/**
 * What of a predicted soldier the replica shows (client/net/prediction.ts): the working copy's **body** and
 * **hands** are written into the replica's own record of the soldier, in place of the server's, so that the camera,
 * the crosshair, the HUD, the rig and every other system read the predicted soldier with nothing changed — and
 * taken out again before the next state is applied (a state is a patch against what the server sent, and the
 * fields that move by themselves take their steps from it: net/delta-apply.ts).
 *
 * - `BODY`: where it is, how it moves, where it aims, how low it is, its stride, its torch, its hands up.
 * - `HANDS`: its item's timers — the draw, the cycle, the reload and its stage, the burst, the bloom, the kick, a
 *   charge, a pin out, a swing — what is in hand and what was, its scope, and the jolt a hit gave its aim as it
 *   settles; and, held: what it carries (each item's rounds, spares, heat, spin, mode …), which of each category it
 *   picked, and a channel under way.
 *
 * Everything else of the soldier is the server's, as the state shown has it: its health and armour, its statuses,
 * its score, a seat. Flat fields are copied by value. What is held — lists and records — is shown as records of this
 * module's own, filled from the copy (an item by its uid is the same object from frame to frame): the server's own
 * lists and records are put back untouched, the very objects the next patch is applied to.
 */
import type { Busy, ItemInstance } from "../../sim/items/inventory";
import type { Soldier } from "../../sim/state";

/** The fields of a soldier its own step writes without its hands (tests/sim-predict.test.ts), less the buttons. */
export const BODY = ["x", "y", "vx", "vy", "aim", "aimDist", "aimZ", "crouch", "walking", "stride", "foot", "flashlight", "handsUp"] as const;

/** The flat fields its hands write (sim/items/hands.ts; tests/sim-predict.test.ts holds the list to what a predicted step writes). */
export const HANDS = [
  "drawTimer",
  "fireCooldown",
  "reloadTimer",
  "reloadStage",
  "burst",
  "burstLeft",
  "spread",
  "recoil",
  "sinceShot",
  "scope",
  "charge",
  "grenadeHold",
  "actionTimer",
  "triggerArmed",
  "hand",
  "lastHand",
  "punch",
  "punchVel",
] as const;

/** What its hands write that is held, not flat: lists and a record (shown as this module's own). */
export const HELD = ["items", "picks", "busy"] as const;

/** What a predicted step may write of its soldier that is never shown: the server's word alone moves these in the record. */
export const UNSHOWN = ["buttons", "lastCommand", "missed", "shotCount", "spawnGuard", "status", "plan", "seat", "seatIndex", "putAway"] as const;

const FLAT: readonly string[] = [...BODY, ...HANDS];

type Fields = Record<string, unknown>;

export class ShownSoldier {
  /** The record the copy is shown in, while it is (null: nothing is shown). */
  private record: Soldier | null = null;
  /** The server's values of the flat fields, and its own lists and records, while the copy's are shown. */
  private readonly kept: Fields = {};
  /** The items shown, by uid: the same object for an item from frame to frame. */
  private readonly byUid = new Map<number, ItemInstance>();
  private readonly items: ItemInstance[] = [];
  private readonly picks: number[] = [];
  private readonly busy = {} as Busy;

  /** `copy`'s body and hands into `record`, in place of the server's (kept for `restore`). */
  show(copy: Soldier, record: Soldier): void {
    if (this.record !== record) {
      this.restore();
      this.record = record;
      const from = record as unknown as Fields;
      for (const k of FLAT) this.kept[k] = from[k];
      for (const k of HELD) this.kept[k] = from[k];
    }
    const to = record as unknown as Fields;
    const of = copy as unknown as Fields;
    for (const k of FLAT) to[k] = of[k];
    record.items = this.itemsOf(copy.items);
    this.picks.length = 0;
    for (const uid of copy.picks) this.picks.push(uid);
    record.picks = this.picks;
    record.busy = copy.busy ? Object.assign(this.busy, copy.busy) : null;
  }

  /** The record as the server sent it again: before a state is applied to the replica. */
  restore(): void {
    const record = this.record as unknown as Fields | null;
    if (!record) return;
    this.record = null;
    for (const k of FLAT) record[k] = this.kept[k];
    for (const k of HELD) {
      record[k] = this.kept[k];
      this.kept[k] = null;
    }
  }

  /** The copy's items as records of this module's own: one an item, the same from frame to frame. */
  private itemsOf(from: readonly ItemInstance[]): ItemInstance[] {
    const { items, byUid } = this;
    items.length = 0;
    for (const it of from) {
      let mine = byUid.get(it.uid);
      if (!mine) byUid.set(it.uid, (mine = { ...it }));
      else Object.assign(mine, it);
      items.push(mine);
    }
    // (An item that left its hands — dropped, used up and gone — is forgotten once the list is short of it.)
    if (byUid.size > items.length + 8) {
      for (const uid of byUid.keys()) if (!items.some((it) => it.uid === uid)) byUid.delete(uid);
    }
    return items;
  }
}
