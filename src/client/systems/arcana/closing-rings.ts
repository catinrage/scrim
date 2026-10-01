/**
 * The picture drawn in toward a point: a ring of the shock pass (render/glsl/post.ts: a ring that bends the picture
 * along its radius) closing on the point with its strength turned round, so what is round it is pulled in as it
 * shuts — where a jump left (warp-fx.ts), where a rewind lands (rewind-fx.ts).
 */
import type { ShockView } from "../../../render/frame";

interface Closing {
  radius: number;
  strength: number;
  age: number;
  life: number;
  view: ShockView;
}

export class ClosingRings {
  private readonly list: Closing[] = [];

  /** A ring `radius` m wide closing on (x, y) over `life` s, pulling the picture in by `strength` (0..1) at its peak. */
  add(x: number, y: number, radius: number, strength: number, life: number): void {
    this.list.push({ radius, strength, age: 0, life, view: { x, y, radius: 0, width: 0, strength: 0, kind: 0 } });
  }

  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i]!;
      c.age += dt;
      if (c.age >= c.life) this.list.splice(i, 1);
    }
  }

  /** Into the frame's shocks, first: rings win the slots. */
  draw(out: ShockView[]): void {
    for (const c of this.list) {
      const t = c.age / c.life;
      c.view.radius = c.radius * (1 - t);
      c.view.width = 0.5 + 0.4 * (1 - t);
      c.view.strength = -c.strength * Math.sin(Math.PI * Math.min(1, t * 1.15));
      out.unshift(c.view);
    }
  }

  get count(): number {
    return this.list.length;
  }

  clear(): void {
    this.list.length = 0;
  }
}
