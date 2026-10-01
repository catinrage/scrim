/**
 * What the areas' styles share (client/systems/areas.ts and its styles:
 * area-fire.ts, area-gas.ts, area-flare.ts): the client context, a cosmetic
 * RNG (never the sim's), the frame's time and darkness, and what each area
 * keeps between frames — its spawn accumulators (fractional counts carried
 * frame to frame), whether it left its mark, its heat-haze view — dropped
 * when it ends (`forget`) or the sim restarts (`clear`).
 */
import { Rng } from "../../core/rng";
import type { CameraView, ShockView } from "../../render/frame";
import { FireVolumes } from "../fire-volume";
import type { ClientContext } from "../system";

/** Burning pools and patches drawn at most a frame (a flamethrower's sweep leaves up to 32 patches). */
const MAX_AREA_FIRES = 20;

export class AreaEnv {
  readonly rng = new Rng(0x5eed_a2ea);
  /** A random number in [a, b) off the cosmetic RNG. */
  readonly range = (a: number, b: number): number => this.rng.range(a, b);
  /** The fire volumes drawn this frame (client/fire-volume.ts), and the camera they are seen from (set by the draw). */
  readonly fires = new FireVolumes(MAX_AREA_FIRES);
  cam: CameraView = { x: 0, y: 0, viewHeight: 15, height: 20 };
  /** The frame's time (s: the interpolated sim clock, as the shaders') and how dark it is (0 day .. 1 night). */
  time = 0;
  dark = 0;
  private readonly dues = new Map<number, number[]>();
  private readonly marked = new Set<number>();
  private readonly hazes = new Map<number, ShockView>();

  constructor(readonly ctx: ClientContext) {}

  /** Area `id`'s spawn accumulators (index by what they count: embers, smoke …). */
  due(id: number): number[] {
    let d = this.dues.get(id);
    if (!d) {
      d = [];
      this.dues.set(id, d);
    }
    return d;
  }

  /** True the first time it is asked for area `id` (a scorch left once). */
  mark(id: number): boolean {
    if (this.marked.has(id)) return false;
    this.marked.add(id);
    return true;
  }

  /** Area `id`'s heat-haze view this frame. */
  haze(id: number, x: number, y: number, radius: number, strength: number): ShockView {
    let v = this.hazes.get(id);
    if (!v) {
      v = { x, y, radius, width: 0, strength, kind: 1 };
      this.hazes.set(id, v);
    }
    v.x = x;
    v.y = y;
    v.radius = radius;
    v.strength = strength;
    return v;
  }

  /** Area `id` ended: what was kept for it goes. */
  forget(id: number): void {
    this.dues.delete(id);
    this.marked.delete(id);
    this.hazes.delete(id);
  }

  /** A restart: everything kept goes. */
  clear(): void {
    this.dues.clear();
    this.marked.clear();
    this.hazes.clear();
  }

  /** Entries kept (the bounded-memory tests). */
  get held(): number {
    return this.dues.size + this.marked.size + this.hazes.size;
  }
}
