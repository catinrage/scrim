/**
 * The local player's soldier, as its game drives it (client/game.ts): where it aims, what it commands on each tick,
 * and how everything local goes with it when it jumps or becomes another.
 *
 * - **The aim** (client/local-aim.ts): the aim point, the scope's axis, a drone taken overhead.
 * - **A tick's commands** (`sample`): the player's own from its controls — aimed at the aim point, or down at a mine
 *   and up at a lamp under the cursor —, a debug's forced fields and puppets, the move keys carried through a portal
 *   (client/portal-steer.ts), and an idle one for every human body nobody is at the controls of in a match this
 *   client runs.
 * - **What follows it** (`listen`): a respawn is a cut through a dip to black; a take-over moves everything local to
 *   the other body (`follow`); through a portal, or warped, the camera and the aim point jump with it, keeping the
 *   framing — a cut, never a pan across the map.
 */
import { idleCommand, type Command } from "../sim/command";
import type { CommandSet } from "../sim/sim";
import { aimAtMine } from "./aim-deployed";
import { aimAtBuilding } from "./build/aim";
import type { CommandSampler } from "./controls";
import { firesPerPress, pinOut } from "./controls";
import type { SimDriver } from "./driver";
import { FADE, type FadeCut, type ScreenFade } from "./fade";
import type { GameInput } from "./game-options";
import type { Interpolator, Pose } from "./interpolate";
import { LocalAim, type AimHost } from "./local-aim";
import { PortalSteer } from "./portal-steer";
import type { ClientContext } from "./system";

/** The game, as far as its local player's part drives it. */
export interface LocalGame extends ClientContext, AimHost {
  readonly input: GameInput;
  readonly controls: CommandSampler;
  readonly fade: ScreenFade;
  readonly interp: Interpolator;
  readonly driver: Pick<SimDriver, "alpha">;
  /** Debug: commands for other soldiers by id, and fields forced into the local player's command every tick. */
  readonly puppets: Map<number, Partial<Command>>;
  readonly forced: Partial<Command> | null;
  readonly remote: boolean;
  readonly guest: boolean;
  /** The soldier the player is: this part moves it on a take-over. */
  localId: number;
}

export class LocalPlayer {
  /** Where the local player aims (client/local-aim.ts): the aim point, the scope's axis, a drone taken overhead. */
  readonly aiming = new LocalAim();
  private readonly commands = new Map<number, Command>();
  private readonly scratch: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  /** The move keys through a portal (the portal gun), and the last command's move before them. */
  private readonly steer = new PortalSteer();
  private readonly rawMove = { x: 0, y: 0 };

  constructor(private readonly game: LocalGame) {}

  /** Follow what the sim says of the local soldier (see the header): the listeners are the match's own sim's, and go with it. */
  listen(): void {
    const game = this.game;
    const events = game.sim.events;
    // A respawn is a jump: the local camera cuts through a dip to black.
    events.on("spawn", (e) => {
      if (e.soldierId !== game.localId) return;
      game.camera.snap(e.x, e.y);
      game.fade.cut(FADE.respawn);
      this.steer.clear();
    });
    // Taking control of another soldier (the sandbox's: Sim.takeControl, whoever asked): everything local follows it.
    events.on("control", (e) => {
      if (e.fromId === game.localId) this.follow(e.soldierId);
    });
    // Through a portal (the portal gun): the camera and the aim point jump with the local soldier, keeping the framing;
    // the move keys held carry on the way they did (client/portal-steer.ts).
    events.on("transit", (e) => {
      if (e.what !== "soldier" || e.id !== game.localId) return;
      const dx = e.x2 - e.x;
      const dy = e.y2 - e.y;
      game.camera.x += dx;
      game.camera.y += dy;
      this.aiming.shift(dx, dy);
      this.steer.through(e.turn, this.rawMove.x, this.rawMove.y);
    });
    // A jump of the local soldier's (a teleport, a swap, a rewind: sim/warp.ts): the camera and the aim point go with
    // it at once, keeping the framing — a cut, never a pan across the map.
    events.on("warp", (e) => {
      if (e.soldierId !== game.localId) return;
      const dx = e.x2 - e.x;
      const dy = e.y2 - e.y;
      game.camera.x += dx;
      game.camera.y += dy;
      this.aiming.shift(dx, dy);
    });
  }

  /**
   * The player is soldier `id` now: the camera cuts to it through a short dip, the aim starts along its own, the toggled
   * crouch and the portal steering start afresh, and a debug puppet command on it lets go. The HUD, the radar and the
   * team's sight, the fog of war, the name tags, the kill feed's "You", the audio listener, the channel dial, the mode
   * HUD and the scope read `localId` each frame and follow.
   */
  follow(id: number): void {
    this.game.localId = id;
    this.settleOn(FADE.control);
  }

  /** Everything local settles on soldier `localId`, the camera cutting to it through the dip `cut`. */
  settleOn(cut: FadeCut): void {
    const game = this.game;
    game.puppets.delete(game.localId);
    game.controls.standUp();
    this.steer.clear();
    const s = game.sim.soldier(game.localId);
    if (!s) return;
    game.camera.snap(s.x, s.y);
    game.fade.cut(cut);
    this.aiming.face(s.x, s.y, s.aim);
  }

  /** Interpolated pose of the local soldier (or the camera centre when there is none). */
  pose(): Pose {
    const game = this.game;
    const me = game.sim.soldier(game.localId);
    if (!me) return { x: game.camera.x, y: game.camera.y, z: 0, angle: 0 };
    // z: how far down it is (client/interpolate.ts), for the eye's height.
    return game.interp.pose(me.id, me.x, me.y, me.crouch, me.aim, game.driver.alpha, this.scratch);
  }

  /** The commands of the tick the driver is about to make (asked once per tick: client/driver.ts). */
  sample(): CommandSet {
    const game = this.game;
    this.commands.clear();
    const me = game.sim.soldier(game.localId);
    // A toggled crouch ends with the life it was pressed in.
    if (me && !me.alive) game.controls.standUp();
    if (me) {
      const dx = this.aiming.point.x - me.x;
      const dy = this.aiming.point.y - me.y;
      // A gun with the cursor on a mine the player can see: aimed down at it (client/aim-deployed.ts).
      const input = game.input;
      const onScreen = game.controlsLive !== false && input.mouseInside && !game.aimOverride;
      const mine = onScreen ? aimAtMine(game, game.camera, me, input.mouseX / input.viewWidth, input.mouseY / input.viewHeight, game.aspect()) : null;
      // … or on a lamp's head, or a site lower than a chest: up or down at it (client/build/aim.ts).
      const low = mine ?? (onScreen ? aimAtBuilding(game, game.camera, me, input.mouseX / input.viewWidth, input.mouseY / input.viewHeight, game.aspect()) : null);
      const aim = low ? { angle: low.angle, dist: low.dist, z: low.z } : { angle: Math.atan2(dy, dx), dist: Math.hypot(dx, dy) };
      let cmd = game.controls.next(game.input, aim, pinOut(me), firesPerPress(me));
      // Aimed at a drone overhead: up at its height (client/air-aim.ts).
      const air = this.aiming.air;
      if (air) cmd = { ...cmd, aimZ: air.z };
      if (game.forced) cmd = { ...cmd, ...game.forced };
      // Through a portal, the move keys held carry on the way they did (client/portal-steer.ts).
      this.rawMove.x = cmd.moveX;
      this.rawMove.y = cmd.moveY;
      cmd = this.steer.apply(cmd);
      this.commands.set(me.id, cmd);
    }
    for (const [id, c] of game.puppets) {
      const s = game.sim.soldier(id);
      if (s?.alive && id !== game.localId) this.commands.set(id, { ...idleCommand(s.aim), ...c });
    }
    // A human soldier nobody is at the controls of idles, and is told so: the sim would hold its last command for a
    // while (sim/sim.ts `CommandSet`), which is for commands lost on the way, not for bodies nobody drives. (In a match
    // this client runs in its own page: on a server elsewhere another human's soldier is another client's.)
    if (!game.remote && !game.guest) for (const s of game.sim.state.soldiers) if (!s.isBot && !this.commands.has(s.id)) this.commands.set(s.id, idleCommand(s.aim));
    return this.commands;
  }
}
