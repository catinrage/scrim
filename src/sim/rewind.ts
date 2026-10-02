/**
 * Lag compensation (docs/plan M8.7): what strikes at once — a round, a beam, a blade — is judged against the other
 * bodies **as its shooter saw them**. A player on a link that takes time sees the others a little in the past
 * (client/net/playout.ts), and its command is taken a little later still: by the tick its shot is made, a running
 * body has moved most of a metre from under the crosshair. So a command may say how old its player's picture was
 * (`Command.rewind`, in ticks: a server writes it from what its client says it saw — server/match-server.ts), and
 * for that soldier's step the others are where they stood that many ticks ago.
 *
 * - **The trail** (`Soldier.trail`): each living soldier's pose as each of the last TRAIL_TICKS ticks ended — where
 *   it stood, how low, where it aimed — a ring by tick, plain numbers in the state: the hash, a snapshot and a
 *   replay carry it, so a recorded match and a state loaded mid-match judge the same shots the same way. It is the
 *   server's own (sim/field-groups.ts): no client is sent it.
 * - **Only where it is asked for.** No trail is kept until a command first asks for a rewind
 *   (`SimState.trailsFrom`), and a command without one judges at the present: a bot, a player whose server steps
 *   inside its frame and every recorded script do exactly what they always did, to the bit.
 * - **The judgement** (`SimContext.judging`): while a rewinding soldier's command is stepped, whoever asks for the
 *   bodies a round or a blade may meet (sim/items/targets.ts) and for the plates in a line's way
 *   (sim/melee/shield-plate.ts) is given the others' poses of that tick (`poseThen`). The shooter's own body is
 *   where it is. What is hit is hurt now, and the blow lands on the body as it stands now (`Target.dx`, `dy`: how
 *   far it has come since). Hearing, sight and everything else are the present's.
 * - **Limits.** Never further back than `REWIND_MOST` ticks (200 ms; sim/command.ts: the command's own check), than the
 *   trail holds, or than the body has been where it is: it is not put back before it spawned, nor across a jump (a
 *   respawn, a teleport, a portal: `JUMP`).
 */
import { angleDiff } from "../core/math";
import type { SimContext } from "./context";
import type { Soldier } from "./state";

/** Ticks a trail holds: the oldest a command may ask for (sim/command.ts `REWIND_MOST`) and a few to spare. */
export const TRAIL_TICKS = 16;
/** Numbers a pose takes: x, y (m), crouch (0 standing .. 1 down: sim/stance.ts), aim (rad). */
export const TRAIL_STRIDE = 4;
/** A body that moved further than this in one tick (m) did not walk, ride or fall there: it jumped, and its trail begins again where it landed. */
const JUMP = 2;

/** A soldier's last few ticks: plain data in the state. */
export interface Trail {
  /** The first tick of the unbroken run it holds: since the body spawned, or last jumped. */
  from: number;
  /** Its pose as tick t ended, at (t mod TRAIL_TICKS) × TRAIL_STRIDE. */
  poses: number[];
}

/** Whose command is being stepped with a rewind, and the tick the others are judged at (`SimContext.judging`). */
export interface Judging {
  id: number;
  at: number;
}

/** A body's pose at a tick gone by. */
export interface PoseThen {
  x: number;
  y: number;
  crouch: number;
  aim: number;
}

export const poseThenScratch = (): PoseThen => ({ x: 0, y: 0, crouch: 0, aim: 0 });

/** The judgement under way for shooter `id` — its command asked for a rewind, and its step is running — or null: the present. */
export function judgingFor(ctx: Pick<SimContext, "judging">, id: number): Judging | null {
  const j = ctx.judging;
  return j && j.id === id ? j : null;
}

/**
 * Soldier `o`'s pose at `at` — a tick, or between two: as the picture that showed it blended them — while tick `now`
 * is being made, into `out`; the oldest it has of its present run when `at` is before that; null when it has none
 * (no trail yet, a body just spawned or just landed from a jump): it is judged where it stands.
 */
export function poseThen(o: Readonly<Soldier>, at: number, now: number, out: PoseThen): PoseThen | null {
  const trail = o.trail;
  if (!trail) return null;
  // What it holds: the tick before the one being made, back to where its run began or the ring ends.
  const newest = now - 1;
  const oldest = Math.max(trail.from, now - TRAIL_TICKS);
  if (oldest > newest) return null;
  const tick = Math.min(newest, Math.max(oldest, at));
  const whole = Math.floor(tick);
  const part = tick - whole;
  const i = (whole % TRAIL_TICKS) * TRAIL_STRIDE;
  const p = trail.poses;
  out.x = p[i]!;
  out.y = p[i + 1]!;
  out.crouch = p[i + 2]!;
  out.aim = p[i + 3]!;
  if (part > 0) {
    // (Measured — tests/net-rewind.test.ts: at a run the half tick a whole one may be off by is 4 cm, and a round
    // held on the outer sixth of a body misses one time in ten for it.)
    const j = ((whole + 1) % TRAIL_TICKS) * TRAIL_STRIDE;
    out.x += (p[j]! - out.x) * part;
    out.y += (p[j + 1]! - out.y) * part;
    out.crouch += (p[j + 2]! - out.crouch) * part;
    out.aim += angleDiff(out.aim, p[j + 3]!) * part;
  }
  return out;
}

/**
 * Once a tick, after everything has moved (sim/sim.ts): each living soldier's pose into its trail (roster order) —
 * from the tick a command first asked for a rewind on. A dead body keeps none of its own (its next life's begins as
 * it stands up), and one that jumped begins again where it landed.
 */
export function recordTrails(ctx: SimContext): void {
  const st = ctx.state;
  if (st.trailsFrom === undefined) return;
  const tick = st.tick;
  const at = (tick % TRAIL_TICKS) * TRAIL_STRIDE;
  const before = ((tick - 1) % TRAIL_TICKS) * TRAIL_STRIDE;
  for (const s of st.soldiers) {
    let trail = s.trail;
    if (!s.alive) {
      if (trail) trail.from = tick + 1;
      continue;
    }
    if (!trail) trail = s.trail = { from: tick, poses: new Array<number>(TRAIL_TICKS * TRAIL_STRIDE).fill(0) };
    const p = trail.poses;
    if (trail.from < tick) {
      const dx = s.x - p[before]!;
      const dy = s.y - p[before + 1]!;
      if (dx * dx + dy * dy > JUMP * JUMP) trail.from = tick;
    }
    p[at] = s.x;
    p[at + 1] = s.y;
    p[at + 2] = s.crouch;
    p[at + 3] = s.aim;
  }
}
