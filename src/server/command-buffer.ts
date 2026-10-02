/**
 * A client's commands as its server keeps them until their ticks come
 * (docs/plan M8.3: a jitter buffer; server/match-server.ts).
 *
 * A command is **for a tick**: the client stamps it with the server tick it
 * is meant for (net/protocol.ts `CommandsMessage.tick`), ahead of the server's
 * clock by what its link takes, and repeats the last few with every message.
 * The server keeps each under its tick and takes it as that tick is made —
 * so what a tick takes depends on the stamps alone, never on when or how
 * often a message arrived:
 *
 * - **once**: the first copy of a tick's commands is kept, every later one is
 *   dropped (a repeat, a duplicate), and a tick that was made keeps nothing;
 * - **in order**: tick N takes the commands stamped N, and no others;
 * - **on time or not at all**: commands that arrive after their tick was made
 *   are dropped — that tick held the soldier's last command, by the sim's own
 *   rule (`rules.commandHold`) — and commands stamped further ahead than
 *   `AHEAD_MOST` are refused (a clock that far off is a broken one), so a
 *   client is never more than that many ticks deep in here.
 *
 * It also tells the client how its commands arrive, which is what the client
 * steers its clock by (`report`): for the command that came the latest of
 * those newly learnt, how many ticks before its tick it came (under 0: after
 * it) — measured on the server's own tick time, so no wall clock is compared
 * across the link.
 */
import type { TickCommands } from "../net/protocol";
import type { Command } from "../sim/command";

/** Commands stamped further ahead of the tick being made than this are refused (half a second). */
export const AHEAD_MOST = 32;
/** Ticks made without the client's commands that are remembered, to know a late arrival from a repeat. */
const MISSED_KEPT = 64;

/** How a client's commands arrived since it was last told (see the header). */
export interface ArrivalReport {
  /** The tick of the command that came the latest, of those newly learnt. */
  readonly of: number;
  /** How many ticks before that tick was due it came (the server's tick time): under 0, after it. */
  readonly lead: number;
}

export class CommandBuffer {
  /** Commands that wait for their tick, by it. */
  private readonly waiting = new Map<number, TickCommands>();
  /** How old the picture was that each of them was given by, in ticks (those that said). */
  private readonly ages = new Map<number, number>();
  /** How old the picture was that the commands last taken were given by, in ticks (NaN: none were taken, or they did not say). */
  age = Number.NaN;
  /** Ticks made lately with none of the client's commands (oldest first). */
  private readonly missed: number[] = [];
  /** The last tick made: what is stamped for it, or before, is late. */
  private made = 0;
  /** A command of the client's has arrived: from then on a tick without one is held. */
  private began = false;
  /** The tick of the last commands a tick took (-1: none yet). */
  ack = -1;
  /** Ticks made with none of the client's commands, since its first arrived: each held its soldier's last. */
  held = 0;
  /** Commands that came after their tick was made, and were dropped. */
  late = 0;
  /** Commands that came again (a repeat, a duplicate), and commands refused as stamped too far ahead. */
  copies = 0;
  refused = 0;
  /** The arrival not reported yet (`of` < 0: none). */
  private of = -1;
  private lead = 0;

  /** Commands that wait for their tick. */
  get depth(): number {
    return this.waiting.size;
  }

  /**
   * A message arrived at `time` (the server's tick time: the ticks made, and how far the next one is): the commands
   * for `tick`, and in `back` those of the ticks before it, the newest first. Each is kept if it is the first for a
   * tick still to be made. `age`: how old the player's picture of the others was as it gave them, in ticks (NaN: not
   * said) — the repeats' too: a picture ages no faster than the ticks pass.
   */
  put(tick: number, commands: TickCommands, back: readonly TickCommands[], time: number, age = Number.NaN): void {
    // A client's first commands, come after their tick: no tick was held for it yet (it had not begun), and it must
    // hear how late it is all the same.
    if (!this.began && tick <= this.made) this.note(tick, tick - time);
    this.began = true;
    this.learn(tick, commands, time, age);
    for (let i = 0; i < back.length; i++) this.learn(tick - 1 - i, back[i]!, time, age);
  }

  private learn(tick: number, commands: TickCommands, time: number, age: number): void {
    if (tick <= this.made) {
      // After its tick: a repeat of commands that were taken — or commands that came too late for it.
      const at = this.missed.indexOf(tick);
      if (at < 0) {
        this.copies++;
        return;
      }
      this.missed.splice(at, 1);
      this.late++;
    } else if (tick > this.made + AHEAD_MOST) this.refused++;
    else if (this.waiting.has(tick)) {
      this.copies++;
      return;
    } else {
      this.waiting.set(tick, commands);
      if (age === age) this.ages.set(tick, age);
    }
    this.note(tick, tick - time);
  }

  /** The commands for `tick` came `lead` ticks before it was due: kept for the client if they came the latest so far. */
  private note(tick: number, lead: number): void {
    if (this.of >= 0 && lead >= this.lead) return;
    this.of = tick;
    this.lead = lead;
  }

  /** Tick `tick` is being made: its commands, if they came in time (null: none — the sim holds the soldier's last). Asked once a tick, in order. */
  take(tick: number): TickCommands | null {
    if (tick <= this.made) throw new Error(`CommandBuffer.take(${tick}) after tick ${this.made}: a tick is made once, and in order`);
    this.made = tick;
    const commands = this.waiting.get(tick) ?? null;
    this.age = this.ages.get(tick) ?? Number.NaN;
    if (commands) {
      this.waiting.delete(tick);
      this.ages.delete(tick);
      this.ack = tick;
    } else if (this.began) {
      this.held++;
      this.missed.push(tick);
      if (this.missed.length > MISSED_KEPT) this.missed.shift();
    }
    // (A tick skipped by whoever asks leaves nothing behind either.)
    if (this.waiting.size > AHEAD_MOST)
      for (const t of [...this.waiting.keys()])
        if (t <= tick) {
          this.waiting.delete(t);
          this.ages.delete(t);
        }
    return commands;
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
 * whatever the client wrote there itself.
 */
export function judgedBy(command: Command, age: number): Command {
  if (age >= 1) return { ...command, rewind: age };
  if (command === null || typeof command !== "object" || !("rewind" in command)) return command;
  const { rewind: _claimed, ...rest } = command;
  return rest;
}
