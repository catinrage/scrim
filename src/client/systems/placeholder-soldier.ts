/**
 * M0 placeholder bodies: every soldier is a disc in team colours with a
 * facing notch; dummies are grey discs. Enemies the local player cannot see
 * (ctx.visibility.canSee, the sim's line of sight) are not drawn: PLAN §3
 * fog of war. The soldier track replaces this with the rigged soldier (M2) —
 * delete the registry line, add its own, and keep the enemy check.
 */
import type { Pose } from "../interpolate";
import type { ClientSystem } from "../system";

export const TEAM_COLORS: readonly (readonly [number, number, number])[] = [
  [0.78, 0.38, 0.2],
  [0.24, 0.42, 0.74],
];

/** Height of the disc quad: about shoulder height, so it leans with the walls. */
const BODY_Z = 1.1;

export function placeholderSoldierSystem(): ClientSystem {
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  return {
    name: "placeholder-soldier",
    draw(ctx, frame, out) {
      const state = ctx.sim.state;
      for (const d of state.dummies) {
        if (d.resetTimer > 0) continue;
        out.entities.add("disc", d.x, d.y, BODY_Z, d.facing, 0.55, 0.55, 5, [0.5, 0.48, 0.45, 0], [d.radius, frame.time, 0, 0]);
      }
      const myTeam = ctx.sim.soldier(ctx.localId)?.team;
      for (const s of state.soldiers) {
        if (!s.alive) continue;
        frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, pose);
        const local = s.id === ctx.localId;
        if (!local && s.team !== myTeam && !ctx.visibility.canSee(pose.x, pose.y)) continue;
        // The local soldier faces the live cursor: no tick of latency on the aim.
        const aim = local ? Math.atan2(frame.aim.y - pose.y, frame.aim.x - pose.x) : pose.angle;
        const [r, g, b] = TEAM_COLORS[s.team]!;
        out.entities.add("disc", pose.x, pose.y, BODY_Z, aim, 0.55, 0.55, 6, [r, g, b, local ? 1 : 0], [s.radius, frame.time, 0, 0]);
      }
    },
  };
}
