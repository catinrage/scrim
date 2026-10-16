/**
 * How long each clip has before the next sound of the same reload (its "room"), the least over every item that plays
 * it: a take whose sound rings far past it smears into the next event. From the sheet (tools/reload-sfx/sheet.ts):
 * the stages' starts from the item's reload, a tube taken through two shells.
 */
import { ITEMS } from "../../src/sim/content";
import { MAG_STAGES, reloadOf, stageDuration } from "../../src/sim/items/reload";
import type { ReloadStage } from "../../src/sim/state";
import type { SheetItem } from "./sheet";

/** What a clip has after the last event of a reload: the reload's end, and this much more. */
const AFTER_END = 0.3;

/** When each event of `item`'s reload sounds (s from its start), with its clip. */
export function eventTimes(item: SheetItem): { at: number; clip: string }[] {
  const reload = reloadOf(ITEMS.get(item.item));
  const starts = new Map<ReloadStage, number[]>();
  if (reload.kind === "mag") {
    let at = 0;
    for (const [stage, share] of reload.stages ?? MAG_STAGES) {
      starts.set(stage, [at * reload.time]);
      at += share;
    }
  } else if (reload.kind === "shell") {
    const start = stageDuration(reload, "start");
    starts.set("start", [0]);
    starts.set("shell", [start + reload.perShell, start + 2 * reload.perShell]);
    starts.set("bolt", [start + 2 * reload.perShell]);
  }
  return item.events.flatMap((e) => (starts.get(e.stage) ?? []).map((s) => ({ at: s + e.offset, clip: e.clip }))).sort((a, b) => a.at - b.at);
}

/** Each clip's room (s): the least, over every use of it, of the time to the next event (or to the reload's end). */
export function roomsOf(items: readonly SheetItem[]): Map<string, number> {
  const rooms = new Map<string, number>();
  for (const item of items) {
    const times = eventTimes(item);
    const end = Math.max(item.time, times.at(-1)?.at ?? 0) + AFTER_END;
    times.forEach((e, i) => {
      const next = times.slice(i + 1).find((n) => n.at > e.at + 1e-3)?.at ?? end;
      rooms.set(e.clip, Math.min(rooms.get(e.clip) ?? Infinity, next - e.at));
    });
  }
  return rooms;
}
