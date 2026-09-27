/**
 * The DOM overlay (PLAN §5: "The HUD and panels are a DOM overlay"): builds
 * every view inside #ui and drives them from the client system in
 * client/systems/hud.ts — update() reads the input and moves timers, draw()
 * places everything pinned to the world after the camera moved.
 */
import type { Point } from "../client/camera";
import type { Pose } from "../client/interpolate";
import type { ClientContext, FrameInfo } from "../client/system";
import { PICKUP_RADIUS } from "../sim/drops";
import { spreadCone } from "../sim/spread";
import type { Soldier } from "../sim/state";
import { AIM_HEIGHT } from "../sim/types";
import { WEAPONS } from "../sim/weapons-data";
import { Crosshair } from "./crosshair";
import { Floaters, type Projector } from "./floaters";
import { hudModel, killedBy, respawnModel, spreadPixels } from "./format";
import { HudView } from "./hud-view";
import { KillFeed } from "./killfeed";
import type { UiEvents } from "./ui-events";

/** Seconds of play before the key reminder fades. */
const KEYS_FADE_AFTER = 14;
/** Keep projected points this far outside the screen (px) before dropping them. */
const SCREEN_MARGIN = 60;

export class GameUi {
  readonly hud: HudView;
  readonly crosshair: Crosshair;
  readonly feed: KillFeed;
  readonly floaters: Floaters;
  private played = 0;
  private readonly pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  private readonly tagPose: Pose = { x: 0, y: 0, z: 0, angle: 0 };

  constructor(
    private readonly root: HTMLElement,
    ctx: ClientContext,
    private readonly events: UiEvents,
  ) {
    root.replaceChildren();
    root.classList.add("is-live");
    this.floaters = new Floaters(root);
    this.hud = new HudView(root);
    this.feed = new KillFeed(root);
    this.crosshair = new Crosshair(root);
    void ctx;
  }

  /** True while a menu or panel has the pointer (the OS cursor shows, the crosshair hides). */
  get menuOpen(): boolean {
    return false;
  }

  update(ctx: ClientContext, frame: FrameInfo): void {
    const dt = ctx.paused ? 0 : frame.realDt;
    this.played += dt;
    this.hud.keysVisible = this.played < KEYS_FADE_AFTER;
    const marker = this.events.takeMarker();
    if (marker) this.crosshair.hit(marker, ctx.settings.hitFlash);
  }

  draw(ctx: ClientContext, frame: FrameInfo): void {
    const me = ctx.sim.soldier(ctx.localId);
    const proj = this.projector(ctx);
    const dt = ctx.paused ? 0 : frame.realDt;
    if (me) {
      const model = hudModel(me, ctx.sim.rules);
      this.hud.render(model, {
        hint: me.alive ? this.pickupHint(ctx, me) : "",
        respawn: me.alive ? null : respawnModel(me, ctx.sim.rules),
        killer: me.alive ? null : killedBy(me, (id) => this.events.nameOf(id)),
      });
      const at = this.crosshairAt(ctx, frame, proj);
      const dist = Math.hypot(frame.aim.x - me.x, frame.aim.y - me.y);
      const gap = spreadPixels(spreadCone(me), dist, ctx.camera.view(), ctx.input.viewHeight, AIM_HEIGHT);
      const visible = me.alive && !model.scoped && !ctx.paused && !this.menuOpen && at !== null;
      this.crosshair.update(frame.realDt, at?.x ?? 0, at?.y ?? 0, gap, visible);
    } else {
      this.crosshair.update(frame.realDt, 0, 0, 8, false);
    }
    this.feed.render(this.events.feed);
    const myTeam = me?.team ?? -1;
    this.floaters.renderTags(
      ctx.sim.state.soldiers,
      (s) => s.id !== ctx.localId && (s.team === myTeam || ctx.visibility.canSee(s.x, s.y)),
      (s) => frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, this.tagPose),
      proj,
    );
    this.floaters.renderNumbers(this.events.numbers, ctx.settings.damageNumbers, proj);
    void dt;
  }

  dispose(): void {
    this.root.replaceChildren();
    this.root.classList.remove("is-live");
  }

  /** World → CSS px on the canvas (null well off screen). */
  projector(ctx: ClientContext): Projector {
    const w = ctx.input.viewWidth;
    const h = ctx.input.viewHeight;
    const aspect = ctx.aspect();
    return {
      toScreen: (x, y, z) => {
        const p = ctx.camera.worldToScreen(x, y, aspect, z);
        const sx = p.x * w;
        const sy = p.y * h;
        if (sx < -SCREEN_MARGIN || sy < -SCREEN_MARGIN || sx > w + SCREEN_MARGIN || sy > h + SCREEN_MARGIN) return null;
        return { x: sx, y: sy };
      },
    };
  }

  /** The cursor itself when the mouse is over the game (no lag), else the aim point (stick, debug aim). */
  private crosshairAt(ctx: ClientContext, frame: FrameInfo, proj: Projector): Point | null {
    const input = ctx.input;
    if (input.mouseInside) return { x: input.mouseX, y: input.mouseY };
    return proj.toScreen(frame.aim.x, frame.aim.y, AIM_HEIGHT);
  }

  /** "[E] Pick up Longshot" when a weapon lies within reach. */
  private pickupHint(ctx: ClientContext, me: Soldier): string {
    let best = PICKUP_RADIUS;
    let name = "";
    for (const d of ctx.sim.state.drops) {
      if (!d.fromRack && d.z > 0.05) continue;
      const dist = Math.hypot(d.x - me.x, d.y - me.y);
      if (dist <= best) {
        best = dist;
        name = WEAPONS[d.item.id].name;
      }
    }
    void this.pose;
    return name ? `[E] Pick up ${name}` : "";
  }
}
