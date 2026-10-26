/**
 * The units up close (base war): each unit on foot drawn as one of Scrim's soldiers — its own CPU rig (client/rig/),
 * fed where it is between ticks, the way it faces and what it carries (its def's item), drawn by the soldier shader
 * in its side's colours with its sun and contact shadows and its ring — so the commander's view, dropped to Scrim's
 * height, is the full game. It fires as its rounds go (the `shot` events of its mount), and falls where it dies (the
 * unit core's `unitDown`), its body lying a while.
 *
 * Only what is near enough to be drawn has a rig: a unit gets one as it comes into the view (plus a margin) while the
 * bodies' band shows (zoom.ts `Lod.bodies`), and loses it once it has been out of sight a while — so a whole map of
 * squads costs nothing until the camera comes down. The band's fade is the bodies' own fade (`SoldierLook.alpha`).
 * Vehicles and drones are the icons' and the world's (their looks come with them).
 */
import { ITEMS } from "../../sim/content";
import type { CameraView } from "../../render/frame";
import type { DrawLists } from "../frame-builder";
import type { Pose } from "../interpolate";
import { paletteRow, teamRing } from "../looks/team-looks";
import { SoldierRig } from "../rig/rig";
import { bodyBuffers, drawSoldier, MARK, NO_PAINT, ORDER, type BodyBuffers, type SoldierLook } from "../rig/draw";
import { toBody } from "../rig/space";
import type { ClientContext, FrameInfo } from "../system";
import type { CmdUnit } from "./port";

/** How far past the view's edge a unit keeps its rig (m), how long out of it before it goes (s), a body's stay (s). */
const KEEP = { margin: 6, gone: 3, lie: 7, fade: 1.5 } as const;
const RIM = 0.2;

interface Body {
  rig: SoldierRig;
  buf: BodyBuffers;
  team: number;
  item: string | null;
  /** Its pose between ticks, last seen (frame time), and whose skin it wears. */
  x: number;
  y: number;
  angle: number;
  seen: number;
  skin: number;
  /** It fell (frame time); null standing. */
  fell: number | null;
}

export class CommanderBodies {
  private readonly bodies = new Map<number, Body>();
  private readonly lying: Body[] = [];
  private readonly pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  private readonly look: SoldierLook = { row: 0, ring: NO_PAINT, local: false, seed: 0, alpha: 1, rim: RIM, flashlight: false, lie: null, held: 0, crouch: 0, spin: 0, heat: 0, worn: 0, kit: null, mark: MARK.None };
  private time = 0;
  private offs: (() => void)[] = [];

  /** Its own events: a unit's round (its mount's shot), a unit down. */
  attach(ctx: ClientContext): () => void {
    const ev = ctx.sim.events;
    this.offs.push(
      ev.on("shot", (e) => {
        if (e.mountId !== undefined) this.bodies.get(e.mountId)?.rig.onShot(this.time, e.weapon);
      }),
      ev.on("unitDown" as never, ((e: { unitId: number; angle: number }) => this.down(e.unitId, e.angle)) as never),
    );
    return () => {
      for (const off of this.offs) off();
      this.offs.length = 0;
    };
  }

  /** Unit `id` fell along `angle`: its rig plays the fall, and its body lies a while. */
  down(id: number, angle: number): void {
    const b = this.bodies.get(id);
    if (!b || b.fell !== null) return;
    b.fell = this.time;
    b.rig.onDeath(this.time, angle);
    this.bodies.delete(id);
    this.lying.push(b);
  }

  update(ctx: ClientContext, frame: FrameInfo, units: readonly CmdUnit[], alpha: number): void {
    this.time = frame.time;
    const cam = ctx.camera.view();
    const halfH = cam.viewHeight / 2 + KEEP.margin;
    const halfW = (cam.viewHeight * (ctx.input.viewWidth / Math.max(1, ctx.input.viewHeight))) / 2 + KEEP.margin;
    if (alpha > 0.01) {
      for (const u of units) {
        if (u.role === "vehicle" || u.role === "air") continue;
        if (Math.abs(u.x - cam.x) > halfW || Math.abs(u.y - cam.y) > halfH) continue;
        const p = frame.interp.pose(u.id, u.x, u.y, 0, u.angle, frame.alpha, this.pose);
        let b = this.bodies.get(u.id);
        if (!b) {
          b = { rig: new SoldierRig(u.id, toBody(p.x), toBody(p.y), p.angle), buf: bodyBuffers(), team: u.team, item: u.item && ITEMS.has(u.item) ? u.item : null, x: p.x, y: p.y, angle: p.angle, seen: frame.time, skin: u.id % 4, fell: null };
          this.bodies.set(u.id, b);
        }
        b.x = p.x;
        b.y = p.y;
        b.angle = p.angle;
        b.seen = frame.time;
        const aim = u.aim;
        b.rig.update({ x: toBody(p.x), y: toBody(p.y), aim, aimX: toBody(p.x + Math.cos(aim) * 6), aimY: toBody(p.y + Math.sin(aim) * 6), inHand: b.item, grenadeHold: 0, time: frame.time, dt: frame.dt });
      }
    }
    // (Gone from the state without a word — a unit the view never saw fall — or out of sight a while: let go.)
    const alive = new Set<number>();
    for (const u of units) alive.add(u.id);
    for (const [id, b] of this.bodies) if (!alive.has(id) || frame.time - b.seen > KEEP.gone) this.bodies.delete(id);
    for (let i = this.lying.length - 1; i >= 0; i--) if (frame.time - this.lying[i]!.fell! > KEEP.lie) this.lying.splice(i, 1);
  }

  draw(ctx: ClientContext, frame: FrameInfo, out: DrawLists, alpha: number): void {
    if (alpha <= 0.01) return;
    const cam: CameraView = ctx.camera.view();
    const teams = ctx.sim.state;
    const look = this.look;
    for (const b of this.bodies.values()) {
      if (frame.time - b.seen > 0.05) continue;
      this.lookOf(teams, b, alpha);
      drawSoldier(out, cam, b.rig.pose, look, b.buf, frame.time, ORDER.soldier);
    }
    for (const b of this.lying) {
      const left = KEEP.lie - (frame.time - b.fell!);
      this.lookOf(teams, b, alpha * Math.min(1, left / KEEP.fade));
      drawSoldier(out, cam, b.rig.fall(frame.time), look, b.buf, frame.time, ORDER.corpse);
    }
  }

  private lookOf(teams: Parameters<typeof paletteRow>[0], b: Body, alpha: number): void {
    const look = this.look;
    look.row = paletteRow(teams, b.team, b.skin);
    look.ring = teamRing(teams, b.team) ?? NO_PAINT;
    look.seed = b.rig.seed;
    look.alpha = alpha;
  }

  /** How many rigs it holds (the bounded-memory checks). */
  get held(): number {
    return this.bodies.size + this.lying.length;
  }

  reset(): void {
    this.bodies.clear();
    this.lying.length = 0;
  }
}
