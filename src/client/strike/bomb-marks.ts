/**
 * The bomb's markers (docs/plan M6.4: "radar and HUD markers"): the planted bomb is marked for everyone — its site, the
 * seconds its fuse has left —, and a dropped one for its own side, which is the only side that is told where it lies
 * (sim/interest/kinds.ts). They are the pings' own marks (ui/ping-model.ts `PingMark`): the same tag over it, held at
 * the screen's edge toward it when it is off the screen, and the same dot on the radar — the list the pings system
 * hands both (client/systems/pings.ts) —, but still (`pulse` false): nothing on the floor round it or over it (its own
 * blinking light shows), no ring pulsing on the radar.
 */
import type { Known } from "../../sim/known";
import { BOMB } from "../../sim/strike/bomb";
import { BOMB_STATE, type BombEntity } from "../../sim/strike/bomb-types";
import type { PingMark } from "../../ui/ping-model";
import type { SimView } from "../../sim/view";

/** Marks of the bomb take ids no ping has: below nothing a soldier's counter reaches. */
const MARK_ID = -1_000_000;

/** Colours (CSS), as the ping kinds have them: a fuse running in danger red, a bomb lying in amber. */
const COLOR = { planted: "#ff4655", dropped: "#ffd23f" } as const;

/** The bomb, in 24 × 24 (even-odd): a slab with its timer's window and its light cut out, an antenna, a wire. */
const ICON = "M2.5 9.5h19v9h-19zM5 12h6.4v3.6H5zM14 12.3h2.4v2.4H14zM17.4 5.2H19v3.3h-1.6zM5.5 6.3h8.2v1.6H5.5z";

/** The marks of the bomb as the local eye at `from` knows it, at sim time `now`: none while it is carried, or defused. */
export function bombMarks(sim: SimView, from: { readonly x: number; readonly y: number }, now: number, spectator = false): PingMark[] {
  const out: PingMark[] = [];
  for (const e of sim.world.all(BOMB) as readonly Known<BombEntity>[]) {
    if (e.state === BOMB_STATE.Planted) {
      const label = spectator ? `Bomb ${e.site} · ${Math.ceil(Math.max(0, e.until - now))}` : `Bomb ${e.site}`;
      out.push(mark(e, "bomb", label, COLOR.planted, from, now - e.plantedAt));
    } else if (e.state === BOMB_STATE.Dropped) out.push(mark(e, "bomb-dropped", "Bomb dropped", COLOR.dropped, from, now));
  }
  return out;
}

function mark(e: Known<BombEntity>, kind: string, label: string, color: string, from: { readonly x: number; readonly y: number }, age: number): PingMark {
  return { id: MARK_ID - e.id, kind, x: e.x, y: e.y, label, color, icon: ICON, rides: false, item: null, dist: Math.hypot(e.x - from.x, e.y - from.y), age: Math.max(0, age), fade: 1, mine: false, pulse: false };
}
