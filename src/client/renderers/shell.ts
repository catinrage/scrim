/**
 * A projectile with no model of its own (foundation P4's test rockets,
 * 40 mm rounds and mortar shells, until the launchers bring their looks in
 * Phases 5 and 7): a plain shell — the grenade shader's canister look — drawn
 * along its flight, turned to its heading and foreshortened as it tips up or
 * down, with its shadow on the ground under it pushed along the sun by its
 * height. Its size comes from its definition's radius (larger than life, as
 * grenades are, to read from the camera's height). The flame, light, smoke
 * and glint round it are the effects' (client/systems/projectiles.ts).
 */
import type { ProjectileEntity } from "../../sim/projectiles/projectile";
import type { ProjectileDef } from "../../sim/projectiles/types";
import type { DrawLists } from "../frame-builder";
import type { Pose } from "../interpolate";
import { THROWN_ORDER } from "./thrown";
import type { Known } from "../../sim/known";

/** The grenade shader's canister (its kind 2): the plain shell. */
const SHELL_KIND = 2;
/** How big a shell is drawn from its radius (larger than life, as grenades are, to read at play height). */
const SHELL = { length: 6, width: 1.4, minHalf: 0.16, maxHalf: 0.5, minRadius: 0.05, maxRadius: 0.09 } as const;

const size = { half: 0, radius: 0 };

/** A plain shell's half length and radius as drawn (scratch: read at once). */
export function shellSize(def: ProjectileDef): { half: number; radius: number } {
  size.half = Math.min(SHELL.maxHalf, Math.max(SHELL.minHalf, def.radius * SHELL.length));
  size.radius = Math.min(SHELL.maxRadius, Math.max(SHELL.minRadius, def.radius * SHELL.width));
  return size;
}

const P0 = [0, 0, 0, 0];
const P1 = [0, 0, 0, 0];

/** The shell of `p` (definition `def`) at its interpolated pose, along its flight, and its shadow on the `ground` under it. */
export function drawShell(out: DrawLists, p: Known<ProjectileEntity>, def: ProjectileDef, pose: Pose, ground: number): void {
  const { half, radius } = shellSize(def);
  const level = Math.hypot(p.vx, p.vy);
  const heading = level > 0.5 ? Math.atan2(p.vy, p.vx) : pose.angle;
  // Tipped up or down, it is seen end on: foreshortened by its pitch.
  const fore = level > 0.5 || Math.abs(p.vz) > 0.5 ? level / Math.hypot(level, p.vz) : 1;
  const extent = Math.max(half, radius) + 0.05;
  P0[0] = SHELL_KIND;
  P0[1] = 0;
  P0[2] = fore;
  P0[3] = 0;
  P1[0] = half;
  P1[1] = radius;
  P1[2] = 0;
  P1[3] = 0;
  // Its depth: at its apex a shell stays over the palms' crowns and the roofs it flies above (the overhead round).
  out.entities.add("grenade", pose.x, pose.y, pose.z + radius, heading, extent, extent, THROWN_ORDER.body, P0, P1).depth = true;
  // Its shadow on the ground under it, pushed along the sun by its height: softer and fainter the higher it flies.
  const sun = out.sky.sunDir;
  const h = Math.max(0, pose.z - ground);
  const k = sun[2] > 0.05 ? h / sun[2] : 0;
  P0[3] = 1;
  P1[0] = half * (1 + h * 0.1);
  P1[1] = radius * (1 + h * 0.2);
  P1[2] = 0.5 / (1 + h * 0.8);
  out.entities.add("grenade", pose.x - sun[0] * k, pose.y - sun[1] * k, ground + 0.005, heading, extent * 1.4, extent * 1.4, THROWN_ORDER.shadow, P0, P1);
}
