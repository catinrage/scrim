/**
 * What the local player does while it is down, as the match's rule lets it watch (sim/perception/watch.ts: the rules
 * `spectate` — CS2's mp_forcecamera — and `freeCamera`), in every mode:
 *
 * - **Whom**: the first it may follow, then as it asks — the next player (`spectateNext`, the left button), the one
 *   before (`spectatePrev`, the right), round the ends; one that falls gives way to the next after it. Its ask goes to
 *   the server (client/dead-watch.ts), which sends it that player's view and no more; the fog here is the same rule's.
 * - **The camera** follows the one watched, leaning toward the pointer as in play — or, with no pointer on the screen
 *   (a gamepad), a little the way the one watched looks.
 * - **The free camera** (`spectateMode`, Space — CS's jump: follow → free → follow), where the match gives one: the
 *   move keys move it, `spectateFast` (Shift) faster, the wheel zooms it within the match's limits
 *   (client/free-camera.ts). Under Team only its fog is its side's: the scene darkened from the living team mate
 *   nearest the camera, the bodies any of them sees drawn; under Everyone nothing is hidden.
 * - **The picture** has its colour back (the death's drain says the player fell; what it watches is the game, a trace
 *   of the drain left: `WATCH_DRAIN`), and the picture's fog is drawn from the watched soldier's eye, on its screen.
 * - **Nobody to watch** (the rule None, or nobody left it may follow): the camera stays on its fallen body; where it
 *   waits for the next round the screen darkens and the bar says so — a respawn's wait keeps today's view and prompt.
 * - **Space** in a mode with respawns: the free camera and back until the respawn is ready, the respawn from then on
 *   (client/dead-watch.ts `respawnReady`) — never both at one press; the bar's hint says which.
 * - **The bar** (ui/spectate-bar.ts): whom, the rule, the one watched's health and weapon, the keys.
 *
 * - **One who watches a live match** by its server's word (`ClientContext.watcher`: no soldier — a spectator, or one
 *   who came late and plays once its mode lets it in) watches as the dead do: with a side where the mode's watchers
 *   know a side's alone, as that side's dead (held to its side: sim/perception/watch.ts `sideRule`); with none — a
 *   spectator, in every mode —, anyone, with a free camera: it is sent everything. The bar says which, and when it
 *   plays — and the team menu's key, its way to play (ui/team-menu.ts).
 *
 * Alive again the camera is its own. Not a match that is watched, not played (client/spectate.ts: a replay's bar and
 * camera): there this does nothing. The player is still the player: its id, its HUD, what it owns.
 */
import { ITEMS } from "../../sim/content";
import { held } from "../../sim/items/inventory";
import { formatRule, ruleById } from "../../sim/match-rules";
import { playerScreen } from "../../sim/perception/screen";
import { freeCameraOf, nextWatched, resolveWatch, sideRule, SPECTATE, spectateOf, watchable, type SpectateRule } from "../../sim/perception/watch";
import { eyeHeight } from "../../sim/stance";
import { respawnDelayOf, watchersOf } from "../../sim/teams/modes";
import { friendly, sharesSight, teamDef } from "../../sim/teams/teams";
import { MAX_HP } from "../../sim/types";
import { ownSoldier } from "../../sim/view";
import type { KnownSoldier } from "../../sim/known";
import { heldIcon } from "../../ui/format";
import { SpectateBar, type FollowedModel, type SpectateModel } from "../../ui/spectate-bar";
import { registerDebug } from "../debug-ext";
import { respawnReady, type DeadWatch } from "../dead-watch";
import { FreeCamera } from "../free-camera";
import type { Pose } from "../interpolate";
import { teamCss } from "../looks/team-looks";
import { matchLayer } from "../match-layer";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { fillSharedEyes, setFog } from "./fog";

/** How far ahead of the one watched the camera leans where it looks, with no pointer on the screen (m: the camera goes a share of it). */
const WATCH_LEAD = 4;
/** What is left of the death's drain of colour while somebody is watched (0 none .. 1 grey). */
export const WATCH_DRAIN = 0.22;
/** How dark the screen goes while the dead watch nobody (its fade to black), and how fast it gets there (a second). */
export const WAIT_DARK = { level: 0.42, rate: 1.2 } as const;
/** What the bar says while nobody is watched and the mode brings the player back (the next round). */
export const WAITING = "Waiting for the next round";

const SPECTATE_RULE = ruleById("spectate");
/** What the bar says of one who came late, and watches until its mode lets it in. */
export const LATE = "You play when the next round begins";
/** The bar's line over whom a spectator follows: no side, the whole match to watch (its server sends it everything). */
export const SPECTATOR = "Spectator · the whole match";

/** How the one who watches may: whom (the rule), and whether a free camera is its to take. */
interface Ways {
  readonly rule: SpectateRule;
  readonly free: boolean;
  /** The bar's line over whom it follows ("" none). */
  readonly note: string;
  /** It watches with no soldier: the team menu is its way to play (the bar says its key). */
  readonly team?: boolean;
}

/**
 * Who watches, and how it may (see the header): the local soldier, down — by the match's rule —; or, with none, one
 * who watches a live match by its server's word, as itself: no soldier (`id` -1) of the side it watches with.
 */
function watcherOf(ctx: ClientContext): { readonly me: Readonly<KnownSoldier>; readonly ways: Ways } | null {
  const own = ownSoldier(ctx.sim, ctx.localId);
  const st = ctx.sim.state;
  if (own) return { me: own, ways: { rule: spectateOf(st), free: freeCameraOf(st), note: "" } };
  const w = ctx.watcher;
  if (!w || ctx.localId >= 0) return null;
  const sided = w.side >= 0 && w.side < st.teams.length && watchersOf(ctx.sim) === "side";
  const me = { id: -1, team: sided ? w.side : -1, alive: false } as unknown as Readonly<KnownSoldier>;
  const side = sided ? ` with ${teamDef(st, w.side).name}` : "";
  // (The team menu's key is the way to play for one that watches with no soldier: the bar says it.)
  const team = ctx.team ? true : undefined;
  const note = w.waits ? LATE : sided ? `Watching${side}` : SPECTATOR;
  return { me, ways: sided ? { rule: sideRule(st), free: freeCameraOf(st), note, ...(team ? { team } : {}) } : { rule: SPECTATE.Everyone, free: true, note, ...(team ? { team } : {}) } };
}

export function spectateSystem(): ClientSystem {
  let bar: SpectateBar | null = null;
  let model: SpectateModel | null = null;
  /** The camera follows a point of this system's; the one followed's body has been seen since it was taken (its place is known). */
  let held = false;
  let known = false;
  let wasFree = false;
  /** The waiting's darkness, eased. */
  let dim = 0;
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  const follow = { x: 0, y: 0 };
  const lookAt = { x: 0, y: 0 };
  const screen = { x: 0, y: 0, halfWidth: 0, halfHeight: 0 };
  const mates: number[] = [];
  const free = new FreeCamera();

  const release = (ctx: ClientContext): void => {
    if (held && (ctx.camera.follow === follow || ctx.camera.follow === free.spot)) ctx.camera.follow = null;
    if (ctx.camera.followAim === lookAt || ctx.camera.followAim === free.spot) ctx.camera.followAim = null;
    held = known = wasFree = false;
  };

  /**
   * The keys, while the controls are the player's (no menu holds them). Space (the free camera) gives way to the
   * respawn once that is ready, where they share the key: one press never does both (client/controls.ts `respawnHeld`).
   */
  const steer = (ctx: ClientContext, dw: DeadWatch, respawns: boolean, canFree: boolean): void => {
    const input = ctx.input;
    const step = (input.pressed("spectateNext") ? 1 : 0) - (input.pressed("spectatePrev") ? 1 : 0);
    if (step !== 0) dw.set(nextWatched(mates, dw.ask.follow, step), false);
    else if (input.pressed("spectateMode") && !(respawns && input.pressed("respawn"))) {
      if (dw.now.free) dw.set(dw.ask.follow, false);
      else if (canFree) dw.set(dw.ask.follow, true);
    }
  };

  /** The free camera's frame: taken up where the camera is, moved and zoomed by the keys and the wheel. */
  const freeFrame = (ctx: ClientContext, frame: FrameInfo, live: boolean): void => {
    if (!wasFree) free.place(ctx.camera.x, ctx.camera.y);
    wasFree = true;
    if (live) free.zoomBy((ctx.input.pressed("next") ? 1 : 0) - (ctx.input.pressed("prev") ? 1 : 0));
    ctx.camera.baseViewHeight = free.viewHeight(ctx.settings.viewHeight, ctx.sim.rules);
    const map = ctx.sim.map.data;
    if (live) free.move(ctx.input.moveVector(), ctx.input.isDown("spectateFast"), frame.realDt, ctx.camera.viewHeight, map.w, map.h);
    ctx.camera.follow = free.spot;
    ctx.camera.followAim = free.spot;
    held = true;
  };

  /** The camera on soldier `id`: where its body is drawn (its last place while its body is not known yet). */
  const followFrame = (ctx: ClientContext, frame: FrameInfo, id: number): void => {
    wasFree = false;
    const s = ctx.sim.soldier(id);
    if (s) {
      frame.interp.pose(s.id, s.x, s.y, s.crouch, s.aim, frame.alpha, pose);
      follow.x = pose.x;
      follow.y = pose.y;
      lookAt.x = pose.x + Math.cos(pose.angle) * WATCH_LEAD;
      lookAt.y = pose.y + Math.sin(pose.angle) * WATCH_LEAD;
      known = true;
    } else if (!known) {
      // (Its body comes with the server's next word: until then the camera stays where it is.)
      follow.x = lookAt.x = ctx.camera.x;
      follow.y = lookAt.y = ctx.camera.y;
    }
    ctx.camera.follow = follow;
    // The lean: toward the pointer where there is one; else where the one watched looks.
    ctx.camera.followAim = ctx.input.mouseInside ? null : lookAt;
    held = true;
  };

  return {
    name: "spectate",
    attach(ctx) {
      const root = matchLayer();
      if (root) bar = new SpectateBar(root);
      const profile = ctx.profile;
      if (bar && profile) {
        bar.bindings = profile.bindings();
        ctx.scope?.add(
          profile.on((def) => {
            if (def.apply === "bind" && bar) bar.bindings = profile.bindings();
          }),
          "spectate keys",
        );
      }
      registerDebug("spectate", {
        /** Whom the local player watches (-1: nobody), whether through its free camera, those it may follow, and the rule. */
        state: () => ({ watched: ctx.deadWatch?.now.follow ?? -1, free: ctx.deadWatch?.now.free ?? false, mates: [...mates], rule: spectateOf(ctx.sim.state) }),
        /** Watch soldier `id` (one it may), or take the free camera (`free`). */
        watch: (id: number, free = false) => ctx.deadWatch?.set(id, free),
      });
      return ctx.sim.events.on("reset", () => {
        ctx.deadWatch?.reset();
        release(ctx);
      });
    },
    update(ctx, frame) {
      const dw = ctx.deadWatch;
      const who = watcherOf(ctx);
      const me = who?.me;
      model = null;
      // (One off the field — a base war commander: sim/basewar/bench.ts — is not dead: it watches from its own view.)
      if (!dw || ctx.watch || ctx.backdrop || !who || !me || me.alive || me.offField === true) {
        mates.length = 0;
        dw?.reset();
        dw?.tell(ctx);
        if (held) release(ctx);
        dim = Math.max(0, dim - WAIT_DARK.rate * 2 * frame.realDt);
        return;
      }
      const st = ctx.sim.state;
      const ways = who.ways;
      watchable(st, me, mates, ways.rule);
      const live = ctx.controlsLive ?? true;
      const respawns = respawnReady(ctx.sim, me);
      if (live) steer(ctx, dw, respawns, ways.free);
      resolveWatch(st, me, dw.ask, dw.now, ways.rule);
      // (One who watches with no side is sent everything: its free camera is its own, whatever the dead's rule.)
      if (ways.free && dw.ask.free && !dw.now.free) {
        dw.now.free = true;
        dw.now.follow = -1;
      }
      // What it follows now is what it asks for (the server's "next after" is then the client's); a free camera the
      // rule took away is asked for no more.
      if (dw.now.follow >= 0) dw.set(dw.now.follow, false);
      else if (dw.ask.free && !dw.now.free) dw.set(dw.ask.follow, false);
      dw.tell(ctx);
      const waiting = !dw.now.free && dw.now.follow < 0;
      // Darkened only where the dead wait for the next round: a respawn's wait keeps the fallen body's view as it is,
      // with its own prompt and timer (ui/hud-view.ts).
      // (One who watches with no soldier has no respawn of its own: it waits as a round's dead do.)
      const forRound = me.id < 0 || respawnDelayOf(ctx.sim, me) === null;
      dim = waiting && forRound ? Math.min(WAIT_DARK.level, dim + WAIT_DARK.rate * frame.realDt) : Math.max(0, dim - WAIT_DARK.rate * 2 * frame.realDt);
      const rule = SPECTATE_RULE ? formatRule(SPECTATE_RULE, ways.rule) : "";
      const note = { ...(ways.note !== "" ? { note: ways.note } : {}), ...(ways.team ? { team: true } : {}) };
      if (waiting) {
        if (held) release(ctx);
        model = { mode: "none", rule, followed: null, more: false, canFree: false, waiting: ways.note || (forRound ? WAITING : ""), respawn: respawns };
        return;
      }
      const canFree = ways.free;
      if (dw.now.free) {
        freeFrame(ctx, frame, live);
        model = { mode: "free", rule, followed: null, more: mates.length > 0, canFree, waiting: "", respawn: respawns, ...note };
        return;
      }
      followFrame(ctx, frame, dw.now.follow);
      const s = ctx.sim.soldier(dw.now.follow);
      model = { mode: "follow", rule, followed: s ? followedModel(ctx, me, s) : null, more: mates.length > 1, canFree, waiting: "", respawn: respawns, ...note };
    },
    draw(ctx, frame, out) {
      if (dim > 0) out.post.fade = Math.max(out.post.fade, dim);
      bar?.render(model);
      const dw = ctx.deadWatch;
      if (!dw || !model || model.mode === "none") return;
      const rules = ctx.sim.rules;
      // The colour comes back to what is watched (the effects drained it for the fall: systems/effects-post.ts).
      out.post.lowHp = Math.min(out.post.lowHp, WATCH_DRAIN);
      const who = watcherOf(ctx);
      if (dw.now.free && who?.ways.rule === SPECTATE.Everyone) {
        // Nothing hidden: no eye darkens the scene.
        setFog(out.fog, false, free.spot.x, free.spot.y, 0);
        out.fog.view = null;
        return;
      }
      // The eye the scene is darkened from: the one followed, or — a free camera of its side's — the living team mate
      // nearest it (the systems' own questions ask every one of their eyes: client/visibility.ts).
      const me = who?.me;
      const eye = dw.now.free ? (me ? nearestFriend(ctx, me, free.spot.x, free.spot.y) : undefined) : ctx.sim.soldier(dw.now.follow);
      if (!eye) return;
      frame.interp.pose(eye.id, eye.x, eye.y, eye.crouch, eye.aim, frame.alpha, pose);
      setFog(out.fog, rules.fogOfWar, pose.x, pose.y, pose.angle, eyeHeight(eye));
      out.fog.view = rules.fogOfWar ? playerScreen(ctx.sim, eye, screen) : null;
      fillSharedEyes(ctx, frame, eye, out.fog);
    },
    dispose() {
      bar?.dispose();
      bar = null;
    },
  };
}

/** The living team mate of `me` nearest (x, y), among the bodies the client knows (friends are always known). */
function nearestFriend(ctx: ClientContext, me: Readonly<KnownSoldier>, x: number, y: number): Readonly<KnownSoldier> | undefined {
  const st = ctx.sim.state;
  let best: Readonly<KnownSoldier> | undefined;
  let bestD = Number.POSITIVE_INFINITY;
  for (const s of st.soldiers) {
    if (!s.alive || s.id === me.id || s.summon || !friendly(st, me, s)) continue;
    const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
    if (d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

/** The one followed as the bar shows it: its name and side, its health, its armour where its side's is `me`'s to know, what is in its hand. */
function followedModel(ctx: ClientContext, me: Readonly<KnownSoldier>, s: Readonly<KnownSoldier>): FollowedModel {
  const st = ctx.sim.state;
  const it = held(s);
  return {
    name: s.name,
    side: sharesSight(st, s.team) ? teamDef(st, s.team).name : "",
    color: teamCss(st, s.team),
    hp: Math.max(0, Math.round(s.hp)),
    hpFill: Math.max(0, Math.min(1, s.hp / MAX_HP)),
    armour: friendly(st, me, s) && s.armour !== undefined ? Math.max(0, Math.round(s.armour)) : null,
    weapon: heldIcon(s),
    weaponName: it ? (ITEMS.find(it.def)?.name ?? "") : "",
  };
}
