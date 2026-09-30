/**
 * Walking through a portal (the portal gun): the local player's move keys go
 * on carrying him the way they did. Held as they were when he went through,
 * they are turned by the pair's turn — walk into a portal on a north wall and
 * out of one facing east, and W keeps walking him east, out of it, not back
 * in —; the moment the move input changes (a key let go or pressed), the
 * screen's directions are back. A second portal on the way turns them on.
 * The commands stay the sim's plain input (the sim never knows): bots move by
 * the world's directions and need none of it.
 */
import type { Command } from "../sim/command";

/** A move input this close to the one held through the portal is still it (a stick's wobble). */
const SAME = 0.05;

export class PortalSteer {
  private turn = 0;
  private keyX = 0;
  private keyY = 0;
  private active = false;

  /** The local soldier went through, turned by `turn` (rad), with this raw move input held. */
  through(turn: number, moveX: number, moveY: number): void {
    if (moveX === 0 && moveY === 0) return;
    if (!this.active || !this.held(moveX, moveY)) this.turn = 0;
    this.turn += turn;
    this.keyX = moveX;
    this.keyY = moveY;
    this.active = true;
  }

  /** Forget it (a respawn, a restart). */
  clear(): void {
    this.active = false;
    this.turn = 0;
  }

  /** The command with its move turned, while the keys are held as they were; otherwise as it is (and forgotten). */
  apply(cmd: Command): Command {
    if (!this.active) return cmd;
    if (!this.held(cmd.moveX, cmd.moveY)) {
      this.clear();
      return cmd;
    }
    const c = Math.cos(this.turn);
    const s = Math.sin(this.turn);
    return { ...cmd, moveX: c * cmd.moveX - s * cmd.moveY, moveY: s * cmd.moveX + c * cmd.moveY };
  }

  private held(x: number, y: number): boolean {
    return Math.abs(x - this.keyX) <= SAME && Math.abs(y - this.keyY) <= SAME;
  }
}
