/**
 * What the dead do in a mode whose dead watch their side (`GameModeDef.dead`:
 * "team" — Strike): the local player, down, watches a living team mate until
 * its mode brings it back. The least that works alone (docs/plan M6; a
 * server's watcher seats and the watcher's bar are other tracks'):
 *
 * - **The camera** follows the team mate (`Camera.follow`, the hook the
 *   drone's view and a watched match's free camera use), leaning toward the
 *   pointer as it does in play — or, with no pointer on the screen (a
 *   gamepad), a little the way the one watched looks.
 * - **The picture** has its colour back: the death's drained grey says the
 *   player fell, and what it then watches is the game as its team mate sees
 *   it, with only a trace of the drain left (`WATCH_DRAIN`).
 * - **The fog** is that team mate's side's: what the client hides is already
 *   the rule's (client/visibility.ts: a dead player of such a mode sees
 *   through its living friends' eyes, as a server sends it), and the picture's
 *   own fog — the line of sight the scene is darkened by — is drawn from the
 *   watched soldier's eye and on its screen, in the place of the body that
 *   fell.
 * - **Next and previous** by the fire buttons (Fire the next living team
 *   mate in roster order, Alt the one before); a watched soldier that falls
 *   gives way to the next.
 * - **One line of print** says whom (ui/dead-view-line.ts).
 *
 * Alive again — the next round — the camera is the player's own.
 *
 * Not the viewer of a match that is watched, not played (client/spectate.ts:
 * a replay's bar says whom its camera follows — and may follow one that is
 * down): there this does nothing. The player here is still the player: its
 * id, its HUD and what it is sent stay its own.
 */
import { playerScreen } from "../../sim/perception/screen";
import { eyeHeight } from "../../sim/stance";
import { modeById } from "../../sim/teams/modes";
import { friendly } from "../../sim/teams/teams";
import { ownSoldier } from "../../sim/view";
import { keyLabels } from "../../ui/key-labels";
import { DeadViewLine, type WatchModel } from "../../ui/dead-view-line";
import { registerDebug } from "../debug-ext";
import type { Pose } from "../interpolate";
import { teamCss } from "../looks/team-looks";
import { matchLayer } from "../match-layer";
import type { ClientContext, ClientSystem } from "../system";
import { setFog } from "./fog";

/** How far ahead of the one watched the camera leans where it looks, with no pointer on the screen (m: the camera goes a share of it). */
const WATCH_LEAD = 4;
/** What is left of the death's drain of colour while a team mate is watched (0 none .. 1 grey). */
export const WATCH_DRAIN = 0.22;

/** The living team mates local soldier `localId` may watch, in roster order (none while it lives, or where the dead do not watch their side). */
export function watchable(ctx: Pick<ClientContext, "sim" | "localId" | "watch">): number[] {
  const st = ctx.sim.state;
  // (A match that is watched has its own word on whom the camera follows.)
  if (ctx.watch) return [];
  const me = ownSoldier(ctx.sim, ctx.localId);
  if (!me || me.alive || modeById(st.mode.id).dead !== "team") return [];
  const out: number[] = [];
  for (const s of st.soldiers) if (s.alive && s.id !== me.id && !s.summon && friendly(st, me, s)) out.push(s.id);
  return out;
}

/** Whom to watch: `watched` while it is among `mates`; a step on (`step` 1) or back (-1) from it; the first where it is not. -1: nobody. */
export function nextWatched(mates: readonly number[], watched: number, step: number): number {
  const n = mates.length;
  if (n === 0) return -1;
  const at = mates.indexOf(watched);
  if (at < 0) {
    // The one it watched is gone: the next after it in roster order (ids ascend with it), else the first.
    const after = mates.findIndex((id) => id > watched);
    return mates[after < 0 || watched < 0 ? 0 : after]!;
  }
  return mates[(((at + step) % n) + n) % n]!;
}

export function deadViewSystem(): ClientSystem {
  let watched = -1;
  let following = false;
  let more = false;
  let line: DeadViewLine | null = null;
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  const follow = { x: 0, y: 0 };
  const lookAt = { x: 0, y: 0 };
  const screen = { x: 0, y: 0, halfWidth: 0, halfHeight: 0 };

  const release = (ctx: ClientContext): void => {
    if (following && ctx.camera.follow === follow) ctx.camera.follow = null;
    if (ctx.camera.followAim === lookAt) ctx.camera.followAim = null;
    following = false;
    watched = -1;
  };

  return {
    name: "deadView",
    attach(ctx) {
      const root = matchLayer();
      if (root) line = new DeadViewLine(root);
      if (line && ctx.profile) {
        line.keys = keyLabels(ctx.profile.bindings());
        const profile = ctx.profile;
        ctx.scope?.add(
          profile.on((def) => {
            if (def.apply === "bind" && line) line.keys = keyLabels(profile.bindings());
          }),
          "dead view key labels",
        );
      }
      registerDebug("deadView", {
        /** Whom the local player watches (-1: nobody), and the team mates it may. */
        state: () => ({ watched, mates: watchable(ctx) }),
        /** Watch soldier `id` (one of the team mates it may). */
        watch: (id: number) => {
          if (watchable(ctx).includes(id)) watched = id;
        },
      });
      return ctx.sim.events.on("reset", () => release(ctx));
    },
    update(ctx, frame) {
      const mates = watchable(ctx);
      if (mates.length === 0) {
        release(ctx);
        return;
      }
      // The fire buttons go to the next and the one before — while the controls are the player's (no menu holds them).
      const live = ctx.controlsLive ?? true;
      const step = live ? (ctx.input.pressed("fire") ? 1 : 0) - (ctx.input.pressed("alt") ? 1 : 0) : 0;
      watched = nextWatched(mates, watched, step);
      more = mates.length > 1;
      const s = ctx.sim.soldier(watched);
      if (!s) {
        release(ctx);
        return;
      }
      frame.interp.pose(s.id, s.x, s.y, s.crouch, s.aim, frame.alpha, pose);
      follow.x = pose.x;
      follow.y = pose.y;
      // (A drone's feed is its pilot's: nobody down flies one.)
      ctx.camera.follow = follow;
      // The lean: toward the pointer where there is one; else where the one watched looks (the player's own aim point
      // is its fallen body's then).
      lookAt.x = pose.x + Math.cos(pose.angle) * WATCH_LEAD;
      lookAt.y = pose.y + Math.sin(pose.angle) * WATCH_LEAD;
      ctx.camera.followAim = ctx.input.mouseInside ? null : lookAt;
      following = true;
    },
    draw(ctx, _frame, out) {
      const s = following ? ctx.sim.soldier(watched) : undefined;
      let model: WatchModel | null = null;
      if (s) {
        // The picture's fog from the watched soldier's eye, on its screen (the systems' own questions already ask every
        // living friend's eyes: client/visibility.ts).
        setFog(out.fog, ctx.sim.rules.fogOfWar, pose.x, pose.y, pose.angle, eyeHeight(s));
        out.fog.view = ctx.sim.rules.fogOfWar ? playerScreen(ctx.sim, s, screen) : null;
        // The colour comes back to what is watched (the effects drained it for the fall: systems/effects-post.ts).
        out.post.lowHp = Math.min(out.post.lowHp, WATCH_DRAIN);
        model = { name: s.name, color: teamCss(ctx.sim.state, s.team), more };
      }
      line?.render(model);
    },
    dispose() {
      line?.dispose();
      line = null;
    },
  };
}
