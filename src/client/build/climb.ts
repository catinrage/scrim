/**
 * A ladder climbed, as it is seen (sim/build/work-platform.ts: the Watchtower). The sim sets a soldier on the deck
 * when its held E has run its time — a jump of a metre along and 1.2 m up in one tick; the eye wants the climb. While
 * the channel runs, the body is drawn on its way: up the ladder from its foot to its head as the dial fills, or down
 * from where it stood on the deck to the foot. Where the sim then puts it is where the drawing has just arrived.
 */
import { BUILDING } from "../../sim/build/building";
import type { BuildingEntity, PlatformWork } from "../../sim/build/types";
import { CLIMB, ladderFoot, ladderHead } from "../../sim/build/work-platform";
import { BUILDINGS } from "../../sim/content";
import type { SimView } from "../../sim/view";
import type { Known, KnownSoldier } from "../../sim/known";

/** How far soldier `s` is drawn from where the sim has it: across the floor (m) and up (m). */
export interface Climb {
  dx: number;
  dy: number;
  lift: number;
}

const out: Climb = { dx: 0, dy: 0, lift: 0 };
const spot = { x: 0, y: 0 };

/** A climb's pace: slow off the ground, quick over the rail (0..1 of the way for 0..1 of the time). */
const ease = (t: number): number => t * t * (3 - 2 * t);

/** Where soldier `s` is on a ladder now, as an offset from where the sim has it; null: it is climbing none. */
export function climbOf(sim: SimView, s: Readonly<KnownSoldier>): Climb | null {
  const b = s.busy;
  if (!b || b.entity === undefined || (b.what !== CLIMB.up && b.what !== CLIMB.down) || b.total <= 0) return null;
  const e = sim.world.get(b.entity) as Known<BuildingEntity> | undefined;
  if (!e || e.kind !== BUILDING.id) return null;
  const def = BUILDINGS.get(e.def);
  const work = def.works.find((w): w is PlatformWork => w.kind === "platform");
  if (!work) return null;
  const t = ease(Math.min(1, Math.max(0, 1 - b.left / b.total)));
  if (b.what === CLIMB.up) {
    ladderHead(e, def, work, s, spot);
    out.lift = work.z * t;
  } else {
    ladderFoot(e, def, s, spot);
    out.lift = -work.z * t;
  }
  out.dx = (spot.x - s.x) * t;
  out.dy = (spot.y - s.y) * t;
  return out;
}
