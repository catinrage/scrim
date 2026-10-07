/**
 * Fog of war as the client systems see it (PLAN §3 "Line of sight"; docs/plan M7 "a player's view").
 *
 * The rule is the sim's, the one a server's interest filter asks too (sim/perception/player.ts): the local player's
 * **view** — its soldier's eyes, or the camera of the drone it flies; its **screen**, a rule of the match (never this
 * client's zoom: sim/perception/screen.ts); the weather's reach; the dark; smoke, and heat that sees through it;
 * portal windows; and what lifts the fog (the match's rule, no local soldier). This class only holds that view for
 * the frame and puts its eye where the picture has it: between two ticks, at the local soldier's interpolated pose
 * (where the fog system puts the GPU's eye) — so what a system hides and what the scene darkens agree, and so do
 * what is drawn and what a server sends (tests/integration-dust-yard.test.ts checks the first on Dust Yard,
 * tests/interest-*.test.ts the second).
 *
 * `canSee(x, y, z)` asks the view for a point at its own height: the one 2.5D line rule from the eye (a solid blocks
 * the line only where it passes below the solid's top) plus smoke — a dense cloud hides what lies more than
 * SMOKE_SEE_DEPTH into it. The GPU's occlusion row 0 (glsl/occlusion.ts, CPU reference client/sight.ts) is that line
 * per angle, and the screen is its `uEyeView`: outside it the scene is darkened like anything unseen.
 *
 * Soldiers (bodies, corpses, name tags, radar blips, the awnings over them, the pings of their shots and steps) are
 * seen by `canSeeSoldier()`: eye to eye over low solids — whoever can see, and shoot, the player over a crate or a
 * low wall is drawn — and, told which soldier it asks about (`id`), by the dark's rule: on a dark night a living
 * soldier past the dark-sight range shows only while it is lit (sim/dark-sight.ts), unless the eye sees in the dark.
 *
 * A veil (sim/veil.ts) is the same rule's: a veiled soldier is made out only close by, when `canSeeSoldier` is told
 * which soldier it asks about.
 *
 * The soldier, effects and ui tracks ask before drawing anything that belongs to an enemy (bodies, their grenades,
 * muzzle flashes, tracers, radar blips). Explosion light and all sound are never hidden.
 */
import type { BotView } from "../sim/bot-senses";
import { newPlayerView, playerView, sightReach, viewSeesBody, viewSeesPoint, type PlayerView } from "../sim/perception/player";
import { NO_ASK, type WatchAsk } from "../sim/perception/watch";
import { eyeAt } from "../sim/stance";
import { veilReach } from "../sim/veil";
import { ownSoldier, type SimView } from "../sim/view";
import type { SimRules } from "../sim/state";
import { EYE_HEIGHT } from "../sim/types";
import { EYE_SIGHT_MAX, type SmokeDisc } from "./sight";
import { smokeDisc } from "./sight-carve";

/** How far the local eye sees (m): EYE_SIGHT_MAX, or the weather's visibility when that is shorter (the bots' limit). */
export const eyeSight = (rules: Readonly<Pick<SimRules, "visibility">>): number => sightReach(rules);

export interface VisibilityQuery {
  /** Fog of war is on (the match's rule: `rules.fogOfWar`) and there is a local eye. */
  readonly enabled: boolean;
  /** The local eye sees heat (thermal goggles on, a drone's thermal camera): smoke hides nothing from it. Absent: no. */
  readonly heat?: boolean;
  /** The local player's eye, where line of sight starts. */
  readonly eyeX: number;
  readonly eyeY: number;
  readonly eyeZ: number;
  /**
   * True if the local player can see the point (x, y), `z` above the floor
   * (default: the floor itself): the sim's line of sight from the eye to that
   * height — the one 2.5D line rule, so the floor just behind a low wall is
   * in its shadow and a muzzle flash over it is not — on its screen and
   * within its sight (always true with fog of war off). Ask at the thing's
   * own height: a grenade on a crate top at the top's height.
   */
  canSee(x: number, y: number, z?: number): boolean;
  /**
   * True if the local player sees a soldier standing at (x, y) (or lying
   * there, fallen), its eyes `eyeZ` up (EYE_HEIGHT standing; lower crouched:
   * sim/stance.ts `eyeHeight`): eye to eye, the bots' rule — over crates,
   * sandbags and low walls, not through walls or dense smoke (always true
   * with fog of war off). Given its `id`, on a dark night it must also be
   * within the dark-sight range or lit (sim/dark-sight.ts), as the bots see.
   */
  canSeeSoldier(x: number, y: number, eyeZ?: number, id?: number): boolean;
  /** The eye's screen (sim/perception/screen.ts): nothing outside it is seen. Null or absent: no bound (the fog is off). */
  readonly view?: Readonly<BotView> | null;
}

export class Visibility implements VisibilityQuery {
  enabled = false;
  eyeX = 0;
  eyeY = 0;
  eyeZ = EYE_HEIGHT;
  /** How far the eye sees this frame (m): eyeSight of the sim's rules. */
  sight = EYE_SIGHT_MAX;
  /** How far an unlit soldier is seen this frame (m; Infinity: the dark hides nobody — by day, a full moon, night vision). */
  darkSight = Number.POSITIVE_INFINITY;
  /** The eye sees heat this frame (thermal goggles on, a drone's thermal camera): smoke hides nothing from it. */
  heat = false;
  /** The eye is a camera in the sky (a drone's): roofs, palm crowns and smoke below hide what is under them. */
  sky = false;
  /** The eye's screen this frame (the rule's: sim/perception/screen.ts); null while the fog is off. */
  view: BotView | null = null;
  /** Smoke clouds as sight sees them this frame (radius and density from sim/smoke.ts, their open holes), as the GPU row gets them. */
  readonly smokes: SmokeDisc[] = [];
  private sim: SimView | null = null;
  /** The local player's view this frame: the sim's rule, its first eye moved to where the picture has it. */
  private readonly rule: PlayerView = newPlayerView();

  /**
   * Once per rendered frame, after the sim ticks: the local player's view as the sim's rule gives it, its eye at
   * `eye` — the local soldier's interpolated pose (its `z` the soldier's crouch, client/interpolate.ts) or, `sky`, the
   * camera of the drone it flies (its `z` the camera's height) — else where the last tick left it. A dead soldier
   * looks from where it fell, or as its `ask` to watch is let (sim/perception/watch.ts: the eyes of the one it follows
   * — `eye` is then that one's pose —, or its free camera's side's); with no local soldier everything is seen — but by
 * one who watches with side `side` (a server's watcher, a late joiner), who looks as that side's dead do.
   */
  update(sim: SimView, localId: number, eye?: { readonly x: number; readonly y: number; readonly z?: number }, sky = false, ask: Readonly<WatchAsk> = NO_ASK, side?: number): void {
    this.sim = sim;
    const v = playerView(sim, localId, this.rule, ask, side);
    const first = v.count > 0 ? v.eyes[0]! : null;
    // The eye between two ticks: the picture's. (A drone taken up or let go a frame ago: the rule's own place stands.)
    if (first && eye && first.sky === (sky && eye.z !== undefined)) {
      const me = v.follows >= 0 ? sim.soldier(v.follows) : ownSoldier(sim, localId);
      first.x = eye.x;
      first.y = eye.y;
      // (From where its feet are: on a platform's deck its eye is that much higher — sim/stance.ts `eyeHeight`.)
      first.z = first.sky ? eye.z! : eyeAt(me?.alive ? (eye.z ?? me.crouch) : 0) + (me?.alive ? me.lift : 0);
    }
    this.enabled = !v.all;
    this.sight = v.sight;
    this.heat = first?.heat ?? false;
    this.sky = first?.sky ?? false;
    this.darkSight = first?.dark ?? Number.POSITIVE_INFINITY;
    this.view = this.enabled && first ? first.screen : null;
    if (first) {
      this.eyeX = first.x;
      this.eyeY = first.y;
      this.eyeZ = first.z;
    }
    // The world's sight blockers (smoke: sim/areas/), as they are this frame — none for eyes that see heat.
    this.smokes.length = 0;
    if (this.heat) return;
    for (const c of sim.world.sightBlockers()) {
      const d = smokeDisc(c);
      if (d) this.smokes.push(d);
    }
  }

  canSee(x: number, y: number, z = 0): boolean {
    return !this.enabled || !this.sim || viewSeesPoint(this.sim, this.rule, x, y, z);
  }

  canSeeSoldier(x: number, y: number, eyeZ = EYE_HEIGHT, id?: number): boolean {
    if (!this.enabled || !this.sim) return true;
    // The dark's rule and the veil's judge a living soldier it is told of; a fallen body, or one it is not told of, as before.
    const s = id !== undefined ? this.sim.soldier(id) : undefined;
    const living = s?.alive ? s : undefined;
    return viewSeesBody(this.sim, this.rule, x, y, eyeZ, living?.lit, living ? veilReach(living) : undefined);
  }
}
