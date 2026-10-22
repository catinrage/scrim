/** Command interventions and final tile notifications. Ephemeral tile samples are rebuilt every tick after seeks. */
import { idleCommand, sanitizeCommand, type Command } from "../command";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { control } from "./control";
export function movementInput(ctx: SimContext, s: Soldier, cmd: Command): Command {
  if (ctx.hooks.move.size === 0) return cmd;
  const p = control(ctx, "move", { soldierId: s.id, moveX: cmd.moveX, moveY: cmd.moveY });
  return sanitizeCommand({ ...cmd, moveX: p?.moveX ?? 0, moveY: p?.moveY ?? 0 });
}
export function botInput(ctx: SimContext, s: Soldier, cmd: Command): Command {
  if (!s.isBot || ctx.hooks.botAction.size === 0) return cmd;
  const p = control(ctx, "botAction", { soldierId: s.id, moveX: cmd.moveX, moveY: cmd.moveY, buttons: cmd.buttons, aimAngle: cmd.aimAngle, aimDist: cmd.aimDist });
  return p ? sanitizeCommand({ ...cmd, ...p }) : idleCommand(s.aim);
}
export function tileSample(ctx: SimContext): readonly (readonly [number, number, number])[] | null {
  return ctx.hooks.tileChanged.size === 0 ? null : ctx.state.soldiers.map(s => [s.id, Math.floor(s.x), Math.floor(s.y)] as const);
}
export function tellTiles(ctx: SimContext, before: ReturnType<typeof tileSample>): void {
  if (!before) return;
  for (const [id, x, y] of before) {
    const s = ctx.world.soldier(id);
    if (!s?.alive) continue;
    const tx = Math.floor(s.x), ty = Math.floor(s.y);
    if (tx !== x || ty !== y) control(ctx, "tileChanged", { soldierId: id, fromX: x, fromY: y, toX: tx, toY: ty });
  }
}
