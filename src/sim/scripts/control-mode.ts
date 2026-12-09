/**
 * Script-driven soldier control modes (`player.setControlMode("soldier" | "cursor" | "raw")`):
 * - `"soldier"` (default): normal WASD + aim + fire/alt/use controls.
 * - `"cursor"`: suppresses weapon Fire/Alt and emits `"cursorClick"` events at the world aim point
 *   (with the closest entity within 1.5 m, or `-1`) on left/right click rising edges.
 * - `"raw"`: suppresses standard movement and weapon fire/alt/reload/use while leaving button/aim
 *   state readable by scripts (`player.aimAngle`, `cursorClick`, etc.).
 */
import * as smath from "../../core/smath";
import { BUTTON, type Command } from "../command";
import type { SimContext } from "../context";
import type { SimState, Soldier } from "../state";
import type { ScriptsState } from "./types";

export type SoldierControlMode = "soldier" | "cursor" | "raw";

const CLICK_PICK_R2 = 1.5 * 1.5;

/** Read a soldier's active control mode from replicated script bags (fast-path `"soldier"` when no scripts). */
export function soldierControlMode(scripts: Readonly<ScriptsState> | undefined, soldierId: number): SoldierControlMode {
  const bags = scripts?.bags;
  if (!bags) return "soldier";
  const key = String(soldierId);
  let mode: SoldierControlMode = "soldier";
  for (const name in bags) {
    const row = bags[name]?.soldiers[key];
    const raw = row?.$ctrl_mode;
    if (raw === "cursor" || raw === "raw") mode = raw;
  }
  return mode;
}

function closestEntityAt(st: Readonly<SimState>, x: number, y: number): number {
  let bestId = -1;
  let bestD2 = CLICK_PICK_R2;
  for (const e of st.entities) {
    const dx = e.x - x;
    const dy = e.y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 <= bestD2) {
      bestD2 = d2;
      bestId = e.id;
    }
  }
  return bestId;
}

/**
 * Filter a command according to the soldier's script control mode and emit `cursorClick` events.
 * Returns the original `cmd` object unchanged in normal `"soldier"` mode (zero allocation).
 */
export function applyControlMode(ctx: SimContext, s: Soldier, cmd: Command): Command {
  if (!ctx.state.scripts) return cmd;
  const mode = soldierControlMode(ctx.state.scripts, s.id);
  if (mode === "soldier") return cmd;

  const fireEdge = (cmd.buttons & BUTTON.Fire) !== 0 && (s.buttons & BUTTON.Fire) === 0;
  const altEdge = (cmd.buttons & BUTTON.Alt) !== 0 && (s.buttons & BUTTON.Alt) === 0;
  if (fireEdge || altEdge) {
    const dist = Number.isFinite(cmd.aimDist) ? Math.max(0, cmd.aimDist) : 0;
    const wx = s.x + smath.cos(cmd.aimAngle) * dist;
    const wy = s.y + smath.sin(cmd.aimAngle) * dist;
    const entityId = closestEntityAt(ctx.state, wx, wy);
    if (fireEdge) ctx.emit("cursorClick", { soldierId: s.id, button: 0, x: wx, y: wy, entityId });
    if (altEdge) ctx.emit("cursorClick", { soldierId: s.id, button: 2, x: wx, y: wy, entityId });
  }

  if (mode === "cursor") {
    return { ...cmd, buttons: cmd.buttons & ~(BUTTON.Fire | BUTTON.Alt) };
  }
  // "raw": suppress standard soldier locomotion and weapon/item triggers.
  return {
    ...cmd,
    moveX: 0,
    moveY: 0,
    buttons: cmd.buttons & ~(BUTTON.Fire | BUTTON.Alt | BUTTON.Reload | BUTTON.Drop | BUTTON.Gadget),
  };
}
