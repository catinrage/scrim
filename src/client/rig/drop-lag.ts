/**
 * A gun a soldier lets go of as it dies, drawn behind the sim (soldier track;
 * kept by the pickup renderer, client/renderers/pickup.ts).
 * The fall waits for the killing tracer to arrive (client/tracer.ts), but the
 * sim throws the gun loose at once: until the fall shows, the rig still holds
 * the gun and the loose one is hidden; from then on the loose gun is drawn
 * where it was `lag` seconds ago (a trail of its drawn poses), so it leaves
 * the falling hands instead of popping out ahead of them. Once it has rested
 * longer than its lag, it is drawn as the sim has it again.
 */
import { lerpAngle, type Pose } from "../interpolate";

interface Sample {
  t: number;
  x: number;
  y: number;
  z: number;
  angle: number;
}

interface Lagged {
  owner: number;
  /** Seconds behind the sim; -1 while hidden (the fall not shown yet). */
  lag: number;
  trail: Sample[];
  stillSince: number;
}

/** Samples kept per gun (about two seconds at 60 fps: longer than any tracer's flight). */
const MAX_SAMPLES = 150;

export class DropLag {
  private readonly drops = new Map<number, Lagged>();

  /** A gun let go of by `owner`, whose fall is not shown yet. */
  hold(dropId: number, owner: number): void {
    this.drops.set(dropId, { owner, lag: -1, trail: [], stillSince: Number.POSITIVE_INFINITY });
  }

  /** `owner`'s fall shows, `lag` seconds (the killing tracer's flight) after the sim let its guns go: they appear that far behind the sim. */
  reveal(owner: number, lag: number): void {
    for (const d of this.drops.values()) if (d.owner === owner && d.lag < 0) d.lag = Math.max(0, lag);
  }

  /** Record this frame's drawn pose of a lagged gun (`moving`: it still flies or slides). */
  record(dropId: number, time: number, pose: Pose, moving: boolean): void {
    const d = this.drops.get(dropId);
    if (!d) return;
    if (moving) d.stillSince = Number.POSITIVE_INFINITY;
    else if (!Number.isFinite(d.stillSince)) d.stillSince = time;
    // Rested longer than its lag: the lagged pose is the sim's.
    if (d.lag >= 0 && time - d.stillSince > d.lag) {
      this.drops.delete(dropId);
      return;
    }
    const last = d.trail[d.trail.length - 1];
    if (last && last.t >= time) return;
    d.trail.push({ t: time, x: pose.x, y: pose.y, z: pose.z, angle: pose.angle });
    if (d.trail.length > MAX_SAMPLES) d.trail.shift();
  }

  /**
   * The pose to draw a gun in at `time`: false when it is hidden, `out`
   * unchanged when it is not lagged, else where it was `lag` seconds ago.
   */
  pose(dropId: number, time: number, out: Pose): boolean {
    const d = this.drops.get(dropId);
    if (!d) return true;
    if (d.lag < 0) return false;
    const trail = d.trail;
    if (trail.length === 0) return true;
    const t = time - d.lag;
    let i = 0;
    while (i < trail.length - 1 && trail[i + 1]!.t <= t) i++;
    const a = trail[i]!;
    const b = trail[Math.min(i + 1, trail.length - 1)]!;
    const k = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
    out.x = a.x + (b.x - a.x) * k;
    out.y = a.y + (b.y - a.y) * k;
    out.z = a.z + (b.z - a.z) * k;
    out.angle = lerpAngle(a.angle, b.angle, k);
    return true;
  }

  /** Forget guns no longer on the floor (picked up, despawned) and every gun of a soldier who left. */
  prune(alive: (dropId: number) => boolean, left = -1): void {
    for (const [id, d] of this.drops) if (!alive(id) || d.owner === left) this.drops.delete(id);
  }

  clear(): void {
    this.drops.clear();
  }

  get size(): number {
    return this.drops.size;
  }
}
