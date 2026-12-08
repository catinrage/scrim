import { visible } from "../hooks/control-visibility";
/**
 * A player's view (docs/plan principle 6 "the server only sends a client what its player may know"; M7): what the
 * fog of war shows the player who is a given soldier, as one rule. A server's interest filter (sim/interest/) and the
 * client's fog (client/visibility.ts) both ask it, so what is sent and what is drawn cannot disagree.
 *
 * A player looks through **eyes** (`playerView`), each with its **screen** (sim/perception/screen.ts: a rule of the
 * match, never the local camera's zoom):
 *
 * - its **soldier's**, at its stance's height — or, dead, from where it fell;
 * - a **drone** it flies instead (a remote seat): a camera in the sky, which sees down past walls but not under
 *   roofs, palm crowns or dense smoke (sim/drone/sky.ts), in heat when its camera is in thermal, and — its gain up —
 *   with no dark limit;
 * - a **device** it sits at, when that entity's kind gives one (`EntityKindDef.view`: a tower's glass, a camera): a
 *   `Viewer` (sim/perception/viewer.ts) — its place, height, arc and range — beside the soldier's own eyes;
 * - dead, as the match lets its dead watch (sim/perception/watch.ts: the rules `spectate` and `freeCamera`, and what
 *   its client asks): from where it fell; through the eyes of the one it follows, alone — its fog, its screen, its
 *   whiteout and its ear —; or a free camera's: its side's eyes (its own and every living friend's), or none hidden.
 *
 * An eye **sees a point** inside its screen, within the weather's visibility (never past DARK_SIGHT.far), when the
 * line from it to the point at its height is clear (sim/los.ts: the 2.5D line rule, dense smoke — none for an eye
 * that sees heat), or through a linked pair of **portals** (sim/portals/sight.ts: the entry's window on its screen
 * and in its line, the point inside the exit's window and in the line of its peek point). It sees **a body** the same
 * way at the body's eyes, and a living one only if the dark shows it (sim/dark-sight.ts: lit, near enough, or the eye
 * sees in the dark — through a window, as near as the window is) and its **veil** does not hide it (sim/veil.ts: a
 * veiled body is made out only within its veil's reach of the eye, as the crow flies — by any eye, a camera's too).
 *
 * What lifts the fog (`all`): the match's rule (`rules.fogOfWar` off), a spectator (no soldier, no side), the dead's
 * free camera where they may watch everyone. One who **watches with a side** and has no soldier (a server's watcher or
 * late joiner, where the mode's watchers know a side's alone: sim/teams/modes.ts `watchers`) watches as that side's
 * dead do (`sideWatchView`) and is no spectator: nothing is known to it that its side does not know (`nobodys` tells
 * the two apart). A friend (sim/teams/teams.ts `friendly`: itself, its team unless a free-for-all,
 * its allies) is always known; what its **team** sees beyond its own eyes is the team's sightings (the radar:
 * sim/team-sight.ts), never the enemy's body.
 *
 * A **whiteout** shuts every eye of it: while a flash has the player's screen white (`WHITEOUT`: the client draws the
 * `blinded` status's own amount as white over everything) it sees no place and nobody's body but its own and its
 * friends' — so a flash blinds by what is sent, not by a client's honour. A partial flash leaves the picture washed
 * and still seen, and hides nothing (a bot's screen shrinks with any whiteout — sim/perception/view.ts `sightScale` —
 * and so does the team's sight through that soldier; a player's picture does not).
 *
 * Pure questions: nothing written but the view handed in, no randomness drawn. A view is made each time it is asked
 * for (nothing of it is state).
 */
import * as smath from "../../core/smath";
import type { SimRead } from "../context";
import { blindness } from "../damage/status";
import { DARK_SIGHT, darkReachOf, darkSightRange } from "../dark-sight";
import { skyClear } from "../drone/sky";
import { lineOfSight } from "../los";
import { inWindow, peekX, peekY, seesWindow, spotX, spotY } from "../portals/sight";
import { links } from "../portals/transit";
import { eyeAt, eyeHeight } from "../stance";
import type { SmokeCloud } from "../state";
import { friendly, sharesSight } from "../teams/teams";
import { NO_SMOKE, seesHeat } from "../thermal-sight";
import { veilReach } from "../veil";
import { EYE_HEIGHT, NO_TEAM } from "../types";
import { lineBlockers } from "../world/blockers";
import { kindOf } from "../world/kind-registry";
import { flownBy, playerScreen } from "./screen";
import type { BotView } from "./view";
import { inArc, type Viewer } from "./viewer";
import { resolveWatch, sideRule, SPECTATE, spectateOf, type WatchAsk, type Watching } from "./watch";
import { watchersOf } from "../teams/mode-registry";
import type { KnownSoldier } from "../known";

/** One eye of a player's view. */
export interface PlayerEye {
  /** Where it looks from (m), and how high above the floor. */
  x: number;
  y: number;
  z: number;
  /** Its screen: it sees nothing outside it. */
  readonly screen: BotView;
  /** A camera in the sky (a drone's): it looks down past walls, not under roofs, crowns or dense smoke; the dark does not limit it. */
  sky: boolean;
  /** It sees heat: smoke hides nothing from it. */
  heat: boolean;
  /** How far it makes out a body that is not lit (m; Infinity: the dark hides nobody from it). */
  dark: number;
  /** A device's eye (sim/perception/viewer.ts): what is outside its arc and range it does not see. Null: no device's. */
  device: Viewer | null;
  /** Entity id this eye is seated in (-1: none): ignored as a hull blocker when looking out. */
  seat: number;
}

/** A player's view: who looks, and through what. */
export interface PlayerView {
  /** The soldier the player is (-1: none — a spectator), and its team (NO_TEAM): a `Side`. */
  id: number;
  team: number;
  /** Nothing is hidden from it (see the file's comment). */
  all: boolean;
  /** Its screen is white (a flash: `WHITEOUT`): its eyes see nothing while it lasts. */
  blind: boolean;
  /** Its team shares what its members see: the team's sightings are its to know. */
  shares: boolean;
  /** How far any eye sees (m): the weather's visibility, DARK_SIGHT.far at most. */
  sight: number;
  /** Its eyes: the first `count` of them (the rest are spare). */
  readonly eyes: PlayerEye[];
  count: number;
  // appended (spectating: sim/perception/watch.ts)
  /** Down, the soldier whose eyes it looks through (-1: none — its own, or a free camera's). Always known to it, as itself. */
  follows: number;
  /** Down, it watches through a free camera. */
  free: boolean;
  /** The soldiers whose places it hears from (sim/interest/ear.ts; empty: its own soldier's — alive, or where it fell). */
  readonly hears: number[];
}

const blankEye = (): PlayerEye => ({ x: 0, y: 0, z: EYE_HEIGHT, screen: { x: 0, y: 0, halfWidth: 0, halfHeight: 0 }, sky: false, heat: false, dark: Number.POSITIVE_INFINITY, device: null, seat: -1 });

/** A view to fill (`playerView` reuses the one it is handed: its eyes are kept from one ask to the next). */
export const newPlayerView = (): PlayerView => ({ id: -1, team: NO_TEAM, all: true, blind: false, shares: false, sight: DARK_SIGHT.far, eyes: [], count: 0, follows: -1, free: false, hears: [] });

/**
 * At or past this whiteout (the `blinded` status's amount, which the client draws as that share of white over the
 * whole picture: client/systems/effects-post.ts) a player sees nothing: what is left of the picture under it is
 * a twentieth of its contrast.
 */
export const WHITEOUT = 0.95;

function nextEye(v: PlayerView): PlayerEye {
  const e = v.eyes[v.count] ?? (v.eyes[v.count] = blankEye());
  v.count++;
  return e;
}

/** How far anyone sees under these rules (m): the weather's visibility, DARK_SIGHT.far at most. */
export const sightReach = (rules: { readonly visibility: number }): number => Math.min(DARK_SIGHT.far, rules.visibility);

/** The eyes of soldier `s` — its own, or the drone's it flies — and the device's it sits at, into `v`. */
function addEyesOf(ctx: SimRead, v: PlayerView, s: Readonly<KnownSoldier>): void {
  const rules = ctx.state.rules;
  const e = nextEye(v);
  e.device = null;
  playerScreen(ctx, s, e.screen);
  const flown = flownBy(ctx, s);
  if (flown) {
    // A camera in the sky: its own modes (a drone's thermal), and its gain up at night.
    e.x = flown.x;
    e.y = flown.y;
    e.z = flown.z;
    e.sky = true;
    e.heat = (flown as { thermal?: boolean }).thermal === true;
    e.dark = Number.POSITIVE_INFINITY;
    e.seat = -1;
    return;
  }
  e.x = s.x;
  e.y = s.y;
  // A dead soldier still looks from where it fell, as it stood.
  e.z = s.alive ? eyeHeight(s) : eyeAt(0);
  e.sky = false;
  e.heat = s.alive && seesHeat(s);
  e.dark = s.alive ? darkReachOf(rules, s) : darkSightRange(rules);
  e.seat = s.alive ? s.seat : -1;
  // What it sits at may be an eye of its own (a tower's glass, a camera's feed): beside the soldier's.
  if (!s.alive || s.seat < 0) return;
  const seat = ctx.world.get(s.seat);
  const device = seat ? kindOf(seat).view?.(ctx, seat, s) : null;
  if (!device) return;
  const d = nextEye(v);
  d.x = device.x;
  d.y = device.y;
  d.z = device.z;
  d.sky = false;
  d.heat = device.thermal === true;
  d.dark = device.night === true ? Number.POSITIVE_INFINITY : darkSightRange(rules);
  d.device = device;
  d.seat = s.seat;
  // A device has no screen but its arc and range: a square round it that holds them.
  const reach = Math.min(device.range, DARK_SIGHT.far);
  d.screen.x = device.x;
  d.screen.y = device.y;
  d.screen.halfWidth = reach;
  d.screen.halfHeight = reach;
}

/** The soldier with this id (the roster is short; the world's own index is only as fresh as its last query). */
function soldierOf<S extends Pick<KnownSoldier, "id">>(st: { readonly soldiers: readonly S[] }, id: number): S | undefined {
  for (const s of st.soldiers) if (s.id === id) return s;
  return undefined;
}

/** Nothing asked (NO_ASK, as a default its module may not have made yet). */
const NO_ASK_HERE: Readonly<WatchAsk> = { follow: -1, free: false };
/** How the player watches (reused; made here, not by its module, which may not have run yet: the modes lead back to it). */
const watching: Watching = { follow: -1, free: false };

/**
 * Nobody's view: no soldier and no side — one who watches with nothing kept from it (a spectator, in every mode where
 * the match allows them). One who watches with a side is not this, whatever the fog: it knows what its side knows, and
 * an owner's own fields of nobody.
 */
export const nobodys = (v: Readonly<Pick<PlayerView, "id" | "team">>): boolean => v.id < 0 && v.team === NO_TEAM;

/** Add eyes of every living non-blinded ally when Dota-style `rules.sharedVision` is enabled. */
function addSharedAllyEyes(ctx: SimRead, out: PlayerView, anchor: Readonly<KnownSoldier>): void {
  const st = ctx.state;
  if (!st.rules.sharedVision || !sharesSight(st, anchor.team)) return;
  for (const s of st.soldiers) {
    if (!s.alive || s.id === anchor.id || s.summon || !friendly(st, anchor, s) || blindness(s) >= WHITEOUT) continue;
    addEyesOf(ctx, out, s);
  }
}

/**
 * The view of the player who is soldier `id` (-1, or no such soldier: a spectator — or, `side` a team in play where the
 * mode's watchers know a side's alone, one who watches with that side), into `out` (made afresh when none is handed
 * in). `ask`: how its client asks to watch while it is down, or while it watches (sim/perception/watch.ts) — judged by
 * the rule.
 */
export function playerView(ctx: SimRead, id: number, out: PlayerView = newPlayerView(), ask: Readonly<WatchAsk> = NO_ASK_HERE, side: number = NO_TEAM): PlayerView {
  const st = ctx.state;
  const me = id >= 0 ? soldierOf(st, id) : undefined;
  if (!me && Number.isInteger(side) && side >= 0 && side < st.teams.length && watchersOf(ctx) === "side") return sideWatchView(ctx, out, side, ask);
  out.count = 0;
  out.follows = -1;
  out.free = false;
  out.hears.length = 0;
  out.sight = sightReach(st.rules);
  out.id = me ? me.id : -1;
  out.team = me ? me.team : NO_TEAM;
  // (What its team sees beyond its eyes is the radar's: with no radar in the match, nothing of it — fail closed.)
  out.shares = me !== undefined && st.rules.radar && sharesSight(st, me.team);
  out.all = !me || !st.rules.fogOfWar;
  // (The whiteout stays on one who is down, as its status does: its screen is as white.)
  out.blind = me !== undefined && blindness(me) >= WHITEOUT;
  if (!me || out.all) return out;
  if (!me.alive) return watchView(ctx, out, me, ask);
  addEyesOf(ctx, out, me);
  addSharedAllyEyes(ctx, out, me);
  return out;
}

/** The view of `me`, down, as the rule lets it watch what its client asks (see sim/perception/watch.ts). */
function watchView(ctx: SimRead, out: PlayerView, me: Readonly<KnownSoldier>, ask: Readonly<WatchAsk>): PlayerView {
  const st = ctx.state;
  const w = resolveWatch(st, me, ask, watching);
  const followed = w.follow >= 0 ? soldierOf(st, w.follow) : undefined;
  if (followed) {
    // Its eyes alone — and its whiteout: a flash that blinds it blinds whoever watches it.
    out.follows = followed.id;
    out.blind = blindness(followed) >= WHITEOUT;
    out.hears.push(followed.id);
    addEyesOf(ctx, out, followed);
    addSharedAllyEyes(ctx, out, followed);
    return out;
  }
  if (w.free && spectateOf(st) === SPECTATE.Everyone) {
    out.free = true;
    out.all = true;
    return out;
  }
  addEyesOf(ctx, out, me);
  if (!w.free) {
    addSharedAllyEyes(ctx, out, me);
    return out;
  }
  // A free camera that watches its side: its own fallen eyes and ears, and every living friend's.
  out.free = true;
  out.hears.push(me.id);
  for (const s of st.soldiers) {
    if (!s.alive || s.id === me.id || s.summon || !friendly(st, me, s)) continue;
    addEyesOf(ctx, out, s);
    out.hears.push(s.id);
  }
  return out;
}

/**
 * The view of one who watches with side `team` and has no soldier (see the file's comment): as that side's dead watch,
 * held to its side (sim/perception/watch.ts `sideRule`) — the eyes and the ear of the one it follows, or a free
 * camera's side's; nobody to follow, none at all: it knows its side and what its side shares, and sees nothing.
 */
function sideWatchView(ctx: SimRead, out: PlayerView, team: number, ask: Readonly<WatchAsk>): PlayerView {
  const st = ctx.state;
  out.count = 0;
  out.follows = -1;
  out.free = false;
  out.hears.length = 0;
  out.sight = sightReach(st.rules);
  out.id = -1;
  out.team = team;
  out.shares = st.rules.radar && sharesSight(st, team);
  out.all = !st.rules.fogOfWar;
  out.blind = false;
  if (out.all) return out;
  const me = { id: -1, team };
  const w = resolveWatch(st, me, ask, watching, sideRule(st));
  const followed = w.follow >= 0 ? soldierOf(st, w.follow) : undefined;
  if (followed) {
    out.follows = followed.id;
    out.blind = blindness(followed) >= WHITEOUT;
    out.hears.push(followed.id);
    addEyesOf(ctx, out, followed);
    addSharedAllyEyes(ctx, out, followed);
    return out;
  }
  if (!w.free) return out;
  out.free = true;
  for (const s of st.soldiers) {
    if (!s.alive || s.summon || !friendly(st, me, s)) continue;
    addEyesOf(ctx, out, s);
    out.hears.push(s.id);
  }
  return out;
}

/** Move eye `index` of `v` to (x, y), `z` up: the client's eye between two ticks (its interpolated pose). The screen stays the tick's. */
export function moveEye(v: PlayerView, index: number, x: number, y: number, z: number): void {
  const e = v.eyes[index];
  if (!e || index >= v.count) return;
  e.x = x;
  e.y = y;
  e.z = z;
}

const onScreen = (s: Readonly<BotView>, x: number, y: number): boolean => Math.abs(x - s.x) <= s.halfWidth && Math.abs(y - s.y) <= s.halfHeight;

/** The smoke an eye's lines cross: none for one that sees heat. */
const smokesOf = (ctx: SimRead, e: Readonly<PlayerEye>): readonly SmokeCloud[] => (e.heat ? NO_SMOKE : ctx.world.sightBlockers());

/** Eye `e` has (x, y) before it: on its screen, within sight, and inside its arc and range when it is a device's. */
function before(v: Readonly<PlayerView>, e: Readonly<PlayerEye>, x: number, y: number): boolean {
  if (!onScreen(e.screen, x, y)) return false;
  const dx = x - e.x;
  const dy = y - e.y;
  if (dx * dx + dy * dy > v.sight * v.sight) return false;
  return e.device === null || inArc(e.device, x, y);
}

/**
 * Eye `e` sees the point (x, y), `z` up, straight: before it, and the line clear — from the sky, by the sky's rule;
 * to a point up in the sky, the same rule the other way (what sees down is seen from below).
 */
function straight(ctx: SimRead, v: Readonly<PlayerView>, e: Readonly<PlayerEye>, x: number, y: number, z: number, ignoreEnd = false, skip2 = -1): boolean {
  if (!before(v, e, x, y)) return false;
  const smokes = smokesOf(ctx, e);
  if (e.sky) return z >= e.z || skyClear(ctx.map, smokes, e.x, e.y, e.z, x, y, z);
  return lineOfSight(ctx.map, smokes, e.x, e.y, x, y, e.z, z, lineBlockers(ctx.world, { skip: e.seat, skip2, ignoreStart: e.device !== null, ignoreEnd }));
}

/**
 * Eye `e` sees the point (x, y), `z` up, through a linked pair of portals: how far off the entry's window is (m), or
 * -1 when it sees it through none. Not from the sky, nor through a device (they look straight).
 */
function through(ctx: SimRead, v: Readonly<PlayerView>, e: Readonly<PlayerEye>, x: number, y: number, z: number, ignoreEnd = false, skip2 = -1): number {
  if (e.sky || e.device !== null) return -1;
  const pairs = links(ctx.world);
  if (pairs.length === 0) return -1;
  const smokes = smokesOf(ctx, e);
  for (const l of pairs) {
    if (!inWindow(l.to, x, y)) continue;
    const sx = spotX(l.from);
    const sy = spotY(l.from);
    if (!onScreen(e.screen, sx, sy) || !seesWindow(ctx.map, smokes, l.from, e.x, e.y, e.z, v.sight)) continue;
    if (!lineOfSight(ctx.map, smokes, peekX(l.to), peekY(l.to), x, y, EYE_HEIGHT, z, lineBlockers(ctx.world, { skip: skip2, ignoreEnd }))) continue;
    const dx = sx - e.x;
    const dy = sy - e.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  return -1;
}

/**
 * Could the view `v` see anything within `pad` m of (x, y) at all — is it on one of its screens, or might a portal's
 * window show it? The cheap half of every question: what fails it is not seen, whatever stands between.
 */
export function viewReaches(ctx: SimRead, v: Readonly<PlayerView>, x: number, y: number, pad = 0): boolean {
  if (v.all) return true;
  if (v.blind) return false;
  for (let i = 0; i < v.count; i++) {
    const s = v.eyes[i]!.screen;
    if (Math.abs(x - s.x) <= s.halfWidth + pad && Math.abs(y - s.y) <= s.halfHeight + pad) return true;
  }
  return links(ctx.world).length > 0;
}

/**
 * Is (x, y) on one of the view's screens — `pad` m beyond their edges counted in —, whatever stands between? What
 * light is judged by: the fog of war dims the ground the eye does not see, it does not put the lights on it out
 * (render/glsl/lighting-fog.ts), so what throws light on a player's screen is the player's to know. Exact: no
 * portal's window is counted (`viewReaches` is the generous half of a sight question, and counts them).
 */
export function viewHolds(v: Readonly<PlayerView>, x: number, y: number, pad = 0): boolean {
  if (v.all) return true;
  if (v.blind) return false;
  for (let i = 0; i < v.count; i++) {
    const s = v.eyes[i]!.screen;
    if (Math.abs(x - s.x) <= s.halfWidth + pad && Math.abs(y - s.y) <= s.halfHeight + pad) return true;
  }
  return false;
}

/** The view `v` sees the point (x, y), `z` above the floor (the floor itself by default). */
export function viewSeesPoint(ctx: SimRead, v: Readonly<PlayerView>, x: number, y: number, z = 0): boolean {
  if (v.all) return true;
  if (v.blind) return false;
  for (let i = 0; i < v.count; i++) {
    const e = v.eyes[i]!;
    if (straight(ctx, v, e, x, y, z, true) || through(ctx, v, e, x, y, z, true) >= 0) return true;
  }
  return false;
}

/**
 * The view `v` sees a body at (x, y), its eyes `eyeZ` up. `lit`: whether the dark shows it wherever it is (a living
 * soldier's `lit`); leave it out for a body the dark's rule does not judge (one lying dead). `near`: how near an eye
 * must be to make it out (m: a living soldier's veil — sim/veil.ts `veilReach`); leave it out for a body with none.
 */
export function viewSeesBody(ctx: SimRead, v: Readonly<PlayerView>, x: number, y: number, eyeZ: number = EYE_HEIGHT, lit?: boolean, near: number = Number.POSITIVE_INFINITY, skip2 = -1): boolean {
  if (v.all) return true;
  if (v.blind) return false;
  for (let i = 0; i < v.count; i++) {
    const e = v.eyes[i]!;
    // A veil: past its reach of this eye — straight or through a window, as the crow flies — the body is not made out.
    if (near !== Number.POSITIVE_INFINITY && !within(e, x, y, near)) continue;
    const shown = lit !== false || e.dark === Number.POSITIVE_INFINITY;
    if (shown || within(e, x, y, e.dark)) {
      if (straight(ctx, v, e, x, y, eyeZ, false, skip2)) return true;
    }
    // Through a window it is as far off as the window.
    const d = through(ctx, v, e, x, y, eyeZ, false, skip2);
    if (d >= 0 && (shown || d <= e.dark)) return true;
  }
  return false;
}

/** (x, y) is within `range` m of eye `e`. */
function within(e: Readonly<PlayerEye>, x: number, y: number, range: number): boolean {
  const dx = x - e.x;
  const dy = y - e.y;
  return dx * dx + dy * dy <= range * range;
}

/** How far along the blow that felled it a body is looked for (m): it lies along it from where it stood, a body's length. */
const LIES = [0, 1, 2] as const;

/**
 * The view `v` sees a body that fell at (x, y) to a blow along `angle`: where it stood, or the floor it lies on along
 * the blow — a client lays it out so, and judges it where it lies (client/rig/fallen.ts `lyingPoint`: its pelvis, its
 * chest, its head). Generous, as a server's rule must be where a client's own fog has the last word: the body may lie
 * turned along a wall, short of where this looks.
 */
export function viewSeesFallen(ctx: SimRead, v: Readonly<PlayerView>, x: number, y: number, angle: number): boolean {
  if (v.all) return true;
  const ux = smath.cos(angle);
  const uy = smath.sin(angle);
  for (const d of LIES) if (viewSeesBody(ctx, v, x + ux * d, y + uy * d)) return true;
  return false;
}

/**
 * The view `v` knows of soldier `s`'s body: itself, the one it follows and its friends always; anyone else while one of its eyes sees it —
 * a living one eye to eye, as the dark shows it and its veil lets it, one lying dead where it lies — and nobody who
 * rides inside a hull.
 */
export function viewSeesSoldier(ctx: SimRead, v: Readonly<PlayerView>, s: Readonly<KnownSoldier>): boolean {
  // The local body and followed camera must stay present. Other bodies are controlled per viewer.
  if (s.id === v.id || s.id === v.follows) return true;
  return visible(ctx, v.id, s.id, baseSeesSoldier(ctx, v, s));
}
function baseSeesSoldier(ctx: SimRead, v: Readonly<PlayerView>, s: Readonly<KnownSoldier>): boolean {
  if (v.all || s.id === v.id || s.id === v.follows) return true;
  // (Its own side's, whoever looks — its soldier, or one who watches with the side.)
  if (!nobodys(v) && friendly(ctx.state, v, s)) return true;
  if (s.hidden) return false;
  if (s.alive) return viewSeesBody(ctx, v, s.x, s.y, eyeHeight(s), s.lit, veilReach(s), s.seat);
  const f = s.fell;
  return f && f.life === s.deaths ? viewSeesFallen(ctx, v, s.x, s.y, f.angle) : viewSeesBody(ctx, v, s.x, s.y);
}
