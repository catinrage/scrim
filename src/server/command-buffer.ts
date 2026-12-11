/**
 * A client's commands as its server keeps them until they are run
 * (docs/plan M8.3: a jitter buffer; server/match-server.ts).
 *
 * A command is **for a tick**: the client stamps it with the server tick it
 * is meant for (net/protocol.ts `CommandsMessage.tick`), ahead of the server's
 * clock by what its link takes, and repeats the last few with every message.
 * Each stamp is a step of the soldier's own, and the server runs every one of
 * them once, in order — late ones too, as CS runs a player's usercmds:
 *
 * - **once, in order**: the first copy of a tick's commands is kept, every
 *   later one is dropped (a repeat, a duplicate); the stamps are run one
 *   after another, never two the same and never one before an earlier;
 * - **on time**: stamped for the tick being made, it is run on that tick
 *   (stamped further ahead than `AHEAD_MOST`, it is refused: a clock that far
 *   off is a broken one);
 * - **late, not lost**: when the commands of a tick have not come as it is
 *   made — a stream held up by a lost segment, the commands of a few hundred
 *   milliseconds coming at once after it — the soldier **waits** (it takes no
 *   step: sim/command.ts `Command.steps`), and as they come they are run, up
 *   to `CATCH_UP_MOST` a tick, until it has caught up. So no press of the
 *   player's is lost and none is made twice, and its own prediction — every
 *   command stepped once, in order — is what the server does
 *   (client/net/prediction.ts: the state says how many ticks its soldier is
 *   behind, `pending`, and the client replays from there);
 * - **given up**: a tick whose commands will not come — a later one came
 *   (the client passed it over: its clock jumped), or it is `LATE_MOST` late —
 *   is run as one that brought none: the sim's rule (`rules.commandHold`, the
 *   soldier's last held a while), and its commands are dropped if they come.
 *
 * A client gains nothing by sending in bursts: a stamp is a step, there is
 * never one a tick more than the ticks made, and never more than
 * `CATCH_UP_MOST` in one.
 *
 * It also tells the client how its commands arrive, which is what the client
 * steers its clock by (`report`): for the command that came the latest of
 * those newly learnt, how many ticks before its tick it came (under 0: after
 * it) — measured on the server's own tick time, so no wall clock is compared
 * across the link.
 */
import type { TickCommands } from "../net/protocol";
import { REWIND_MOST, STEPS_MOST, type Command } from "../sim/command";
import { stripTickCommands } from "./checks";

/** Commands stamped further ahead of the tick being made than this are refused (half a second). */
export const AHEAD_MOST = 32;
/** A tick's commands are waited for this long after it is made, at most (half a second: a stream's resend at a ping of 400), then it is given up. */
export const LATE_MOST = 32;
/** The most of a client's ticks run in one of the server's: a late burst is caught up with this many a tick. */
export const CATCH_UP_MOST = Math.min(4, STEPS_MOST);
/** Ticks given up that are remembered, to know commands that came too late from a repeat. */
const GIVEN_UP_KEPT = 64;

/** How a client's commands arrived since it was last told (see the header). */
export interface ArrivalReport {
  /** The tick of the command that came the latest, of those newly learnt. */
  readonly of: number;
  /** How many ticks before that tick was due it came (the server's tick time): under 0, after it. */
  readonly lead: number;
}

/** One of the client's ticks, run now (`CommandBuffer.take`): its commands, or none (the sim's rule), and how old the picture was that they were given by. */
export interface Slot {
  /** The tick it was stamped for. */
  readonly tick: number;
  /** Its commands; null: they never came (given up), or the client has sent none yet. */
  readonly commands: TickCommands | null;
  /** How old the player's picture of the others was as it gave them, in ticks (NaN: it did not say). */
  readonly age: number;
}

export class CommandBuffer {
  /** Commands that wait to be run, by the tick each is stamped for. */
  private readonly waiting = new Map<number, TickCommands>();
  /** How old the picture was that each of them was given by, in ticks (those that said). */
  private readonly ages = new Map<number, number>();
  /** Ticks given up lately (oldest first). */
  private readonly givenUp: number[] = [];
  /** The last tick made. */
  private made = 0;
  /** The next of the client's ticks to run: those before it are done. */
  private next = 1;
  /** The latest tick any of the client's commands is stamped for. */
  private newest = 0;
  /** A command of the client's has arrived: from then on a tick without one is waited for. */
  private began = false;
  /** The ticks run by the last `take`. */
  private readonly ran: Slot[] = [];
  /** The tick of the last commands run (-1: none yet). */
  ack = -1;
  /** Ticks given up since its first commands came: each ran as one that brought none (the sim held its soldier's last). */
  held = 0;
  /** Ticks made on which none of the client's ran: its soldier waited for commands on their way. */
  waited = 0;
  /** Commands that came after their tick was made, and were run all the same (caught up). */
  late = 0;
  /** Commands that came after their tick was given up, and were dropped. */
  dropped = 0;
  /** Commands that came again (a repeat, a duplicate), and commands refused as stamped too far ahead. */
  copies = 0;
  refused = 0;
  /** The arrival not reported yet (`of` < 0: none). */
  private of = -1;
  private lead = 0;

  /** Commands that wait to be run. */
  get depth(): number {
    return this.waiting.size;
  }

  /** How many of the ticks made so far are still to run: the client's soldier is that far behind (0: up to date). */
  get pending(): number {
    return this.began ? Math.max(0, this.made - (this.next - 1)) : 0;
  }

  /**
   * A message arrived at `time` (the server's tick time: the ticks made, and how far the next one is): the commands
   * for `tick`, and in `back` those of the ticks before it, the newest first. Each is kept if it is the first for a
   * tick still to run. `age`: how old the player's picture of the others was as it gave them, in ticks (NaN: not
   * said) — the repeats' too: a picture ages no faster than the ticks pass.
   */
  put(tick: number, commands: TickCommands, back: readonly TickCommands[], time: number, age = Number.NaN): void {
    if (!Number.isSafeInteger(tick) || tick < 0) return;
    // A client's first commands, come after their tick: nothing was waited for yet (it had not begun), and it must
    // hear how late it is all the same.
    if (!this.began && tick < this.next) this.note(tick, tick - time);
    this.began = true;
    const ahead = tick > Math.max(this.made, Math.floor(time)) + AHEAD_MOST;
    const baseAge = !ahead && Number.isFinite(age) && age >= 0 ? Math.min(age, REWIND_MOST) : Number.NaN;
    this.learn(tick, stripTickCommands(commands), time, baseAge === baseAge && tick >= 0 ? Math.min(baseAge, tick) : Number.NaN);
    for (let i = 0; i < back.length; i++) {
      const t = tick - 1 - i;
      this.learn(t, stripTickCommands(back[i]!), time, baseAge === baseAge && t >= 0 ? Math.min(baseAge, t) : Number.NaN);
    }
  }

  private learn(tick: number, commands: TickCommands, time: number, age: number): void {
    if (tick < this.next) {
      // Its tick is done: a repeat of commands that were run — or commands that came after it was given up.
      const at = this.givenUp.indexOf(tick);
      if (at < 0) {
        this.copies++;
        return;
      }
      this.givenUp.splice(at, 1);
      this.dropped++;
    } else if (tick > Math.max(this.made, Math.floor(time)) + AHEAD_MOST) this.refused++;
    else if (this.waiting.has(tick)) {
      this.copies++;
      return;
    } else {
      this.waiting.set(tick, commands);
      if (Number.isFinite(age) && age >= 0) this.ages.set(tick, age);
      if (tick <= this.made) this.late++;
      if (tick > this.newest) this.newest = tick;
    }
    this.note(tick, tick - time);
  }

  /** The commands for `tick` came `lead` ticks before it was due: kept for the client if they came the latest so far. */
  private note(tick: number, lead: number): void {
    if (this.of >= 0 && lead >= this.lead) return;
    this.of = tick;
    this.lead = lead;
  }

  /**
   * Tick `tick` is being made: the client's ticks it runs, in order (see the header) — its own, on time; late ones
   * as they came, `CATCH_UP_MOST` at most; none while the soldier waits. A client that has sent nothing yet runs one
   * that brought none (the sim's rule), and is not waited for. Asked once a tick, in order; the list is reused.
   */
  take(tick: number): readonly Slot[] {
    if (tick <= this.made) throw new Error(`CommandBuffer.take(${tick}) after tick ${this.made}: a tick is made once, and in order`);
    this.made = tick;
    const ran = this.ran;
    ran.length = 0;
    if (!this.began) {
      this.next = tick + 1;
      ran.push({ tick, commands: null, age: Number.NaN });
      return ran;
    }
    // Ticks it was not asked about (made while nobody was at its controls: its seat held for a dropped link) are not
    // its to run: those older than it would wait for are passed over whole.
    if (tick - this.next > LATE_MOST) {
      this.next = tick - LATE_MOST;
      for (const t of this.waiting.keys()) {
        if (t < this.next) {
          this.waiting.delete(t);
          this.ages.delete(t);
        }
      }
    }
    while (ran.length < CATCH_UP_MOST && this.next <= tick) {
      const at = this.next;
      const commands = this.waiting.get(at);
      if (commands) {
        ran.push({ tick: at, commands, age: this.ages.get(at) ?? Number.NaN });
        this.waiting.delete(at);
        this.ages.delete(at);
        this.ack = at;
      } else if (this.newest > at || tick - at >= LATE_MOST) {
        // It will not come (a later one has: it was passed over), or it is too late to wait for: one that brought none.
        ran.push({ tick: at, commands: null, age: Number.NaN });
        this.held++;
        this.givenUp.push(at);
        if (this.givenUp.length > GIVEN_UP_KEPT) this.givenUp.shift();
      } else break;
      this.next = at + 1;
    }
    if (ran.length === 0) this.waited++;
    return ran;
  }

  /** How the client's commands arrived since this was last asked (null: none came), for its next state. */
  report(): ArrivalReport | null {
    if (this.of < 0) return null;
    const out = { of: this.of, lead: this.lead };
    this.of = -1;
    return out;
  }
}

/**
 * A client's command as the sim is given it: with how old the picture was that it was given by (`Command.rewind`,
 * sim/rewind.ts) — `age` ticks, when that is one at least; the sim holds it to its cap — or without,
 * whatever the client wrote there itself. Client-supplied `steps` is always stripped so only `asCommand` creates it.
 */
export function judgedBy(command: Command, age: number): Command {
  if (command === null || typeof command !== "object") return command;
  const hasSteps = "steps" in command;
  const hasRewind = "rewind" in command;
  if (age >= 1) {
    if (!hasSteps) return { ...command, rewind: age };
    const { steps: _steps, ...rest } = command;
    return { ...rest, rewind: age };
  }
  if (!hasSteps && !hasRewind) return command;
  const { steps: _steps, rewind: _claimed, ...rest } = command;
  return rest;
}

/** A soldier's steps of one tick (sim/command.ts `Command.steps`), as one command: the one alone; none (a step that brought none: no command); else a command that carries them. */
function asCommand(steps: readonly (Command | null)[]): Command | null {
  if (steps.length === 1) return steps[0]!;
  return { moveX: 0, moveY: 0, aimAngle: 0, aimDist: 0, buttons: 0, slot: -1, steps };
}

/** How a client's steps are judged beside what they say (`stepsTaken`). */
export interface StepJudging {
  /** The oldest picture they are judged by, in ticks (Infinity: the sim's cap alone). */
  readonly cap: number;
  /** Is there a soldier `id`? */
  readonly exists: (id: number) => boolean;
}

const ANY: StepJudging = { cap: Number.POSITIVE_INFINITY, exists: () => true };

/**
 * What the ticks a client ran on tick `tick` (`ran`, from `CommandBuffer.take`) give the soldiers they drive, into
 * `out`: its own soldier `own` each step judged by the picture it was given by — as old as it was, and as many ticks
 * older as it was run late (sim/rewind.ts: the sim holds it to its cap) —; any other it names (`operator`: a debug
 * puppet, a body left idle — none in `driven`, which some other client is at the controls of) at the present.
 * `drives`: the soldiers its last commands named, kept here — a tick that brought none, or a wait, is theirs.
 * `judging` (M8b hardening): how old a picture the client's link can have shown it (`cap`, ticks: its measured delay —
 * a step run late no older either), and the soldiers there are (`exists`: an operator's puppet is one of them; a
 * client that watches drives nobody, its "-1" none).
 */
export function stepsTaken(ran: readonly Slot[], tick: number, own: number, operator: boolean, driven: ReadonlySet<number>, drives: Set<number>, out: Map<number, Command>, judging: StepJudging = ANY): void {
  // (Nothing of a client that has sent nothing yet, or drives nobody: the sim's rule for those it would.)
  if (drives.size === 0 && ran.every((slot) => slot.commands === null)) return;
  const { cap, exists } = judging;
  const mine = (id: number): boolean => (id === own && id >= 0) || (operator && !driven.has(id) && exists(id));
  const ageFor = (age: number, slotTick: number): number => (Number.isFinite(age) && age >= 0 ? Math.min(age + Math.max(0, tick - slotTick), cap) : Number.NaN);
  // The usual: its own tick, on time, its commands alone.
  const first = ran.length === 1 ? ran[0]! : null;
  if (first?.commands) {
    const { commands, age } = first;
    drives.clear();
    for (const [id, command] of commands) {
      if (!mine(id)) continue;
      drives.add(id);
      out.set(id, judgedBy(command, id === own ? ageFor(age, first.tick) : Number.NaN));
    }
    return;
  }
  const steps = new Map<number, (Command | null)[]>();
  for (const id of drives) steps.set(id, []);
  const slotSeen = new Set<number>();
  for (const slot of ran) {
    if (slot.commands) {
      drives.clear();
      slotSeen.clear();
      for (const [id, command] of slot.commands) {
        if (!mine(id)) continue;
        drives.add(id);
        const judged = judgedBy(command, id === own ? ageFor(slot.age, slot.tick) : Number.NaN);
        let list = steps.get(id);
        if (!list) steps.set(id, (list = []));
        if (slotSeen.has(id)) list[list.length - 1] = judged;
        else {
          slotSeen.add(id);
          list.push(judged);
        }
      }
      for (const [id, list] of steps) if (!slotSeen.has(id)) list.push(null);
    } else for (const list of steps.values()) list.push(null);
  }
  for (const [id, list] of steps) {
    const command = asCommand(list);
    if (command) out.set(id, command);
  }
}
