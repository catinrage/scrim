/**
 * Fog of war as the client systems see it (PLAN §3 "Line of sight"). Owned by
 * the world+light track; the lead wired it to the sim's line of sight.
 *
 * `canSee(x, y, z)` is the sim's sight rule, `lineOfSight()` in sim/los.ts,
 * from the eye (EYE_HEIGHT) to a point at its own height — the one 2.5D line
 * rule (a solid blocks the line only where it passes below the solid's top;
 * low solids are 0.95 m) plus smoke: a dense cloud hides what lies more
 * than SMOKE_SEE_DEPTH into it — the rule the bots see by and a server will
 * use to decide what to send. The GPU's occlusion row 0 (glsl/occlusion.ts,
 * CPU reference client/sight.ts) is that line per angle, up to
 * EYE_SIGHT_MAX, so what a system hides and what the scene darkens agree
 * (tests/integration-dust-yard.test.ts checks the two on Dust Yard).
 *
 * Soldiers (bodies, corpses, name tags, radar blips, the awnings over them,
 * the pings of their shots and steps) are seen by `canSeeSoldier()`, the
 * bots' own rule: `soldiersSee()`, eye to eye over low solids. So whoever
 * can see — and shoot — the player over a crate or a low wall is drawn.
 *
 * The soldier, effects and ui tracks ask before drawing anything that
 * belongs to an enemy (bodies, their grenades, muzzle flashes, tracers,
 * radar blips). Explosion light and all sound are never hidden.
 *
 * Portals (the portal gun): the eye also sees through a linked pair — what is
 * inside the far end's window, from where that end looks out
 * (sim/portals/sight.ts `seenThrough`, the view the renderer draws in the
 * near end's window) — so an enemy seen only through a portal is drawn.
 *
 * Weather (weather round): mist, rain and snow shorten how far anyone sees —
 * the sim's `rules.visibility`, the very limit the bots see by — so both
 * questions stop at `eyeSight(rules)`, and the GPU's eye row marches no
 * farther (uWeather2.w).
 *
 * The dark (the sandbox's moonlight): on a dark night a soldier past the
 * dark-sight range is seen only while it is lit — the sim's rule, the bots'
 * and the teams' (sim/dark-sight.ts: `darkSightRange`, `Soldier.lit`) — unless
 * the local eye wears night vision on. `canSeeSoldier` applies it when told
 * which soldier it asks about (`id`).
 *
 * A veil (sim/veil.ts): a veiled soldier is made out only close by — the sight
 * rule's own test (`veiledFrom`), applied with the dark's when `canSeeSoldier`
 * is told which soldier it asks about.
 *
 * Heat (thermal goggles on, or the flown drone's thermal camera): smoke hides
 * nothing from the eye — the sim's rule for the wearer (sim/thermal-sight.ts);
 * walls, roofs and crowns still do (`heat`, the frame's thinned smoke:
 * client/frame-builder.ts).
 *
 * Its own view (the gadgets playtest: the mortar's targeting view showed
 * enemies nobody on the team saw): while the camera shows far more than the
 * soldier sees in play — the targeting view, 64 m tall — the eye still sees
 * only its play screen as the sim judges team sight (sim/bot-senses.ts
 * `botView`: the view rectangle round it, leaned toward its aim): `view`, set
 * by `bound`; nothing outside it is seen (the GPU's fog darkens it too:
 * uEyeView). What the team knows beyond it is the targeting view's own marks.
 */
import type { GameMap } from "../sim/game-map";
import { botView, type BotView } from "../sim/bot-senses";
import { darkSightRange, seesInDark } from "../sim/dark-sight";
import { lineOfSight, soldiersSee } from "../sim/los";
import { DRONE } from "../sim/drone/drone";
import { skyClear } from "../sim/drone/sky";
import type { DroneEntity } from "../sim/drone/types";
import { NO_SMOKE, seesHeat } from "../sim/thermal-sight";
import { seenThrough } from "../sim/portals/sight";
import { links, type Link } from "../sim/portals/transit";
import { eyeAt } from "../sim/stance";
import { veiledFrom } from "../sim/veil";
import type { SimView } from "../sim/view";
import type { SimRules, SmokeCloud, Soldier } from "../sim/state";
import { EYE_HEIGHT } from "../sim/types";
import { EYE_SIGHT_MAX, type SmokeDisc } from "./sight";
import { smokeDisc } from "./sight-carve";

/** How far the local eye sees (m): EYE_SIGHT_MAX, or the weather's visibility when that is shorter (the bots' limit). */
export const eyeSight = (rules: Readonly<Pick<SimRules, "visibility">>): number => Math.min(EYE_SIGHT_MAX, rules.visibility);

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
   * (default: the floor itself): the sim's lineOfSight from the eye
   * (EYE_HEIGHT) to that height — the one 2.5D line rule, so the floor
   * just behind a low wall is in its shadow and a muzzle flash over it is
   * not — within EYE_SIGHT_MAX (always true with fog of war off). Ask at
   * the thing's own height: a grenade on a crate top at the top's height.
   */
  canSee(x: number, y: number, z?: number): boolean;
  /**
   * True if the local player sees a soldier standing at (x, y) (or lying
   * there, fallen), its eyes `eyeZ` up (EYE_HEIGHT standing; lower crouched:
   * sim/stance.ts `eyeHeight`): eye to eye, the bots' rule (`soldiersSee` in
   * sim/los.ts), within EYE_SIGHT_MAX — over crates, sandbags and low walls,
   * not through walls or dense smoke (always true with fog of war off).
   * Given its `id`, on a dark night it must also be within the dark-sight
   * range or lit (sim/dark-sight.ts), as the bots see.
   */
  canSeeSoldier(x: number, y: number, eyeZ?: number, id?: number): boolean;
  /** The eye's own view while bound (the mortar's targeting view: `Visibility.bound`), else null or absent. */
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
  private sim: SimView | null = null;
  /** Smoke clouds as sight sees them this frame (radius and density from sim/smoke.ts, their open holes), as the GPU row gets them. */
  readonly smokes: SmokeDisc[] = [];
  private map: GameMap | null = null;
  private clouds: readonly SmokeCloud[] = [];
  /** The linked pairs of portals this frame: what the eye also sees through. */
  private pairs: readonly Link[] = [];

  /**
   * Once per rendered frame, after the sim ticks: the eye follows the local
   * soldier — at `eye`, its interpolated pose (where the fog system puts the
   * GPU's eye; its `z` the soldier's crouch, client/interpolate.ts), else where
   * the last tick left it — at its stance's eye height (lower crouched: less
   * floor is seen behind a low wall). A dead soldier still looks from where it
   * fell; spectating, with no local soldier, sees everything.
   */
  update(sim: SimView, localId: number, eye?: { readonly x: number; readonly y: number; readonly z?: number }, sky = false): void {
    this.map = sim.map;
    this.sim = sim;
    const me = sim.soldier(localId);
    // Eyes that see heat (thermal goggles on; the flown drone's thermal camera) look through smoke (sim/thermal-sight.ts).
    this.heat = !!me && (sky && eye?.z !== undefined ? droneThermal(sim, me.seat) : seesHeat(me));
    // The world's sight blockers (smoke: sim/areas/), as they are this frame — none for eyes that see heat.
    const clouds = this.heat ? NO_SMOKE : sim.world.sightBlockers();
    this.clouds = clouds;
    this.pairs = links(sim.world);
    this.sight = eyeSight(sim.rules);
    this.smokes.length = 0;
    for (const c of clouds) {
      const d = smokeDisc(c);
      if (d) this.smokes.push(d);
    }
    // The fog of war is the match's rule (`rules.fogOfWar`), not this client's to switch.
    this.enabled = sim.rules.fogOfWar && !!me;
    // Night vision on sees in the dark: no range limits it (sim/dark-sight.ts seesInDark).
    this.darkSight = me && !seesInDark(me) ? darkSightRange(sim.rules) : Number.POSITIVE_INFINITY;
    if (!me) return;
    this.eyeX = eye?.x ?? me.x;
    this.eyeY = eye?.y ?? me.y;
    // A camera in the sky (a drone's): its eye is its height, and it looks down past roofs and crowns (sim/drone/sky.ts).
    this.sky = sky && eye?.z !== undefined;
    // (From where its feet are: on a platform's deck its eye is that much higher — sim/stance.ts `eyeHeight`.)
    this.eyeZ = this.sky ? eye!.z! : eyeAt(me.alive ? (eye?.z ?? me.crouch) : 0) + (me.alive ? me.lift : 0);
  }

  /** The eye is a camera in the sky (a drone's): roofs, palm crowns and smoke below hide what is under them. */
  sky = false;

  /** The eye's own view while the camera shows more (the mortar's targeting view): nothing outside it is seen. Null: none. */
  view: BotView | null = null;
  private readonly rect: BotView = { x: 0, y: 0, halfWidth: 0, halfHeight: 0 };

  /**
   * After `update`: bound the eye to soldier `me`'s own view (its play screen as team sight judges it: `botView`) — while
   * the camera shows more than it (the mortar's targeting view) — or not (`me` undefined).
   */
  bound(me: Readonly<Soldier> | undefined, rules: Readonly<SimRules>): void {
    this.view = me && !this.sky ? botView(me, rules, this.rect) : null;
  }

  /** Outside the eye's own view (when bound). */
  private outside(x: number, y: number): boolean {
    const v = this.view;
    return v !== null && (Math.abs(x - v.x) > v.halfWidth || Math.abs(y - v.y) > v.halfHeight);
  }

  canSee(x: number, y: number, z = 0): boolean {
    if (!this.enabled || !this.map) return true;
    if (this.outside(x, y)) return false;
    if (this.sky) return this.fromSky(x, y, z);
    const dx = x - this.eyeX;
    const dy = y - this.eyeY;
    if (dx * dx + dy * dy <= this.sight * this.sight && lineOfSight(this.map, this.clouds, this.eyeX, this.eyeY, x, y, this.eyeZ, z)) return true;
    return this.throughPortal(x, y, z);
  }

  canSeeSoldier(x: number, y: number, eyeZ = EYE_HEIGHT, id?: number): boolean {
    if (!this.enabled || !this.map) return true;
    if (this.outside(x, y)) return false;
    if (this.sky) return this.fromSky(x, y, eyeZ);
    const dx = x - this.eyeX;
    const dy = y - this.eyeY;
    if (id !== undefined && (this.inTheDark(id, dx * dx + dy * dy) || this.veiled(id, dx, dy))) return false;
    if (dx * dx + dy * dy <= this.sight * this.sight && soldiersSee(this.map, this.clouds, this.eyeX, this.eyeY, x, y, this.eyeZ, eyeZ)) return true;
    return this.throughPortal(x, y, eyeZ);
  }

  /**
   * Soldier `id`, `d2` (m²) from the eye, is lost in the dark: past the dark-sight range and not lit (sim/dark-sight.ts,
   * the rule the bots see by). A fallen body is judged as before (it does not stand in the dark's rule).
   */
  private inTheDark(id: number, d2: number): boolean {
    if (this.darkSight === Number.POSITIVE_INFINITY || d2 <= this.darkSight * this.darkSight) return false;
    const s = this.sim?.soldier(id);
    return !!s && s.alive && !s.lit;
  }

  /** Soldier `id`, (dx, dy) m from the eye, is hidden by its veil (sim/veil.ts: the sight rule's own test — a veiled body is made out only close by). */
  private veiled(id: number, dx: number, dy: number): boolean {
    const s = this.sim?.soldier(id);
    return !!s && s.alive && veiledFrom(s, dx, dy);
  }

  /** From the sky (a drone's camera, its gain up at night: no dark limit): within sight, the line down to it clear of blocks, roofs, crowns and smoke. */
  private fromSky(x: number, y: number, z: number): boolean {
    const dx = x - this.eyeX;
    const dy = y - this.eyeY;
    if (dx * dx + dy * dy > this.sight * this.sight) return false;
    return z >= this.eyeZ || skyClear(this.map!, this.clouds, this.eyeX, this.eyeY, this.eyeZ, x, y, z);
  }

  /** Seen through a linked pair of portals (the portal gun: sim/portals/sight.ts, the windows the renderer draws). */
  private throughPortal(x: number, y: number, z: number): boolean {
    return this.pairs.length > 0 && seenThrough(this.map!, this.clouds, this.pairs, this.eyeX, this.eyeY, this.eyeZ, x, y, z, this.sight) !== null;
  }
}

/** The drone seated `seat` (a soldier's `seat`; -1 none) has its camera in thermal (sim/drone/feed.ts). */
function droneThermal(sim: SimView, seat: number): boolean {
  const e = seat >= 0 ? sim.world.get(seat) : undefined;
  return e?.kind === DRONE.id && (e as DroneEntity).thermal === true;
}
