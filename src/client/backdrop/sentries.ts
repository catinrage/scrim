/**
 * The guards of a backdrop's stage (client/looks/backdrops.ts `GuardPost`):
 * soldiers of the map's first team who stand at a post or walk a beat, their
 * lights on after dark. Nobody fights — there is one team — and nobody runs:
 * a menu's scene is quiet.
 *
 * They join through the sim's own `addSoldier` action (at their posts) — each
 * is a guard here once the match has answered with who it is — and are
 * driven by commands, like any soldier: the game's puppet commands
 * (`Game.puppets`, the scenarios' hook), written here once a frame. A guard
 * walks (the Walk button, at a stroll) straight to the next point of its
 * beat, waits there and sweeps its light either side, then goes back the way
 * it came; it turns at a walker's pace, never at once.
 */
import { angleDiff, wrapAngle } from "../../core/math";
import { BUTTON, type Command } from "../../sim/command";
import { requestBy, type Dispatch, type Request } from "../../sim/actions";
import type { SimView } from "../../sim/view";
import { teamDef } from "../../sim/teams/teams";
import type { GuardPost } from "../looks/backdrops";

export const SENTRY = {
  /** Share of walking speed it strolls at. */
  pace: 0.8,
  /** Within this of a point of its beat it has arrived (m). */
  arrive: 0.25,
  /** Seconds it waits at each end of its beat, and how far either side it sweeps its light there (rad). */
  wait: 7,
  sweep: 0.75,
  /** How fast it sweeps (rad/s of the sweep's phase), and how far it glances either side as it walks (rad). */
  sweepRate: 0.42,
  glance: 0.22,
  /** How fast it turns (rad/s). */
  turn: 1.6,
  /** How far ahead its aim point is (m): where its light falls. */
  reach: 7,
} as const;

/** The team the guards are on: the map's first. */
const GUARD_TEAM = 0;

interface Sentry {
  readonly id: number;
  readonly post: GuardPost;
  /** The point of its beat it heads for, and which way it goes through them. */
  next: number;
  step: 1 | -1;
  /** Seconds left of its wait (0: walking). */
  waiting: number;
  /** Where it looks while it waits. */
  facing: number;
  /** Its sweep's phase (rad), and the angle it holds now. */
  phase: number;
  aim: number;
  /** Its command (the game's puppet command for it: the same object every frame). */
  readonly command: Partial<Command>;
}

/** What the sentries drive: the sim they join (read, and asked by action), and the game's commands for other soldiers by id. */
export interface SentryHost {
  readonly sim: SimView;
  readonly dispatch: Dispatch;
  /** The way to ask and hear the answer when it is known (absent: `dispatch`'s, at once). */
  readonly request?: Request;
  readonly puppets: Map<number, Partial<Command>>;
}

export class Sentries {
  private readonly list: Sentry[] = [];

  /** Post the guards: each joins at the first point of its beat, named and armed from its team's roster. */
  constructor(
    private readonly host: SentryHost,
    posts: readonly GuardPost[],
  ) {
    const { names, primaries } = teamDef(host.sim.state, GUARD_TEAM).roster;
    const request: Request = host.request ? (action, answer) => host.request!(action, answer) : requestBy((action) => host.dispatch(action));
    posts.forEach((post, i) => {
      const [x, y] = post.beat[0]!;
      const to = post.beat[1];
      const facing = post.facing ?? (to ? Math.atan2(to[1] - y, to[0] - x) : 0);
      const primary = primaries[i % Math.max(1, primaries.length)];
      // It is a guard once the match says who it is (a match stepped in the page: before this returns).
      request({ type: "addSoldier", init: { name: names[i % Math.max(1, names.length)] ?? `Guard ${i + 1}`, team: GUARD_TEAM, isBot: true, x, y, aim: facing, ...(primary ? { primary } : {}) } }, (id) => {
        if (id === undefined || id < 0) throw new Error(`The backdrop's guard ${i + 1} could not join at (${x}, ${y})`);
        const command: Partial<Command> = { moveX: 0, moveY: 0, aimAngle: facing, aimDist: SENTRY.reach, buttons: BUTTON.Walk };
        host.puppets.set(id, command);
        // Each starts somewhere else in its sweep and its wait, so they never move as one.
        this.list.push({ id, post, next: post.beat.length > 1 ? 1 : 0, step: 1, waiting: (i * 2.3) % (post.wait ?? SENTRY.wait), facing, phase: i * 1.7, aim: facing, command });
      });
    });
  }

  /** The guards' soldier ids, in the order of their posts. */
  get ids(): readonly number[] {
    return this.list.map((g) => g.id);
  }

  /** Once a frame: each guard's command for the ticks to come (`dt` game seconds; `lit`: lights on). */
  update(dt: number, lit: boolean): void {
    for (const g of this.list) {
      const s = this.host.sim.soldier(g.id);
      if (!s || !s.alive) continue;
      const beat = g.post.beat;
      const cmd = g.command;
      let want = g.facing;
      let moveX = 0;
      let moveY = 0;
      g.phase += dt * SENTRY.sweepRate;
      if (g.waiting > 0 || beat.length < 2) {
        g.waiting = Math.max(0, g.waiting - dt);
        want = g.facing + Math.sin(g.phase) * (g.post.sweep ?? SENTRY.sweep);
      } else {
        const [tx, ty] = beat[g.next]!;
        const dx = tx - s.x;
        const dy = ty - s.y;
        const d = Math.hypot(dx, dy);
        if (d <= SENTRY.arrive) {
          // There: wait, looking back down the beat it will walk next.
          if (g.next + g.step < 0 || g.next + g.step >= beat.length) g.step = g.step === 1 ? -1 : 1;
          g.next += g.step;
          const [nx, ny] = beat[g.next]!;
          g.facing = Math.atan2(ny - s.y, nx - s.x);
          g.waiting = g.post.wait ?? SENTRY.wait;
          want = g.facing;
        } else {
          moveX = (dx / d) * SENTRY.pace;
          moveY = (dy / d) * SENTRY.pace;
          want = Math.atan2(dy, dx) + Math.sin(g.phase * 1.9) * SENTRY.glance;
        }
      }
      const turn = angleDiff(g.aim, want);
      const most = SENTRY.turn * dt;
      g.aim = wrapAngle(g.aim + Math.max(-most, Math.min(most, turn)));
      cmd.moveX = moveX;
      cmd.moveY = moveY;
      cmd.aimAngle = g.aim;
      // A press of F while its light is not as the hour asks: the sim acts on the edge, and the bit goes once it has.
      cmd.buttons = BUTTON.Walk | (s.flashlight !== lit ? BUTTON.Flashlight : 0);
    }
  }
}
