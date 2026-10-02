/**
 * The actions a replica's driver has asked its server for, and their answers (client/replica-driver.ts): each is
 * numbered as it is sent; the server's answer comes with the state that shows what the action did.
 *
 * - `dispatch` waits for its answer while its message is sent (`awaiting`): a server in this process has answered,
 *   and its state is shown, before the send returns — one elsewhere has not, and the answer is not known.
 * - `request` leaves someone to hear it (`hearer`): told once the state that brings it is shown and its events heard.
 */
import type { ActionAnswer } from "../net/protocol";
import type { Answer } from "../sim/actions";

export class Asks {
  /** Actions asked so far. */
  private asked = 0;
  /** The ones whose answer is waited for inside `dispatch`, and the answers that came for them. */
  private readonly awaited = new Set<number>();
  private readonly answers = new Map<number, ActionAnswer>();
  /** Who asked to hear an action's answer (`request`), by the action's number, until it comes. */
  private readonly hearers = new Map<number, Answer>();

  /** The number of the next action asked. */
  next(): number {
    return ++this.asked;
  }

  /** Action `seq` is sent by `send`, its answer waited for meanwhile: the answer that came (undefined: none yet). */
  awaiting(seq: number, send: () => void): ActionAnswer | undefined {
    this.awaited.add(seq);
    try {
      send();
    } finally {
      this.awaited.delete(seq);
    }
    const answer = this.answers.get(seq);
    this.answers.delete(seq);
    return answer;
  }

  /** `hear` is told action `seq`'s answer when it comes. */
  hearer(seq: number, hear: Answer): void {
    this.hearers.set(seq, hear);
  }

  /** A state brought these answers: those waited for inside `dispatch` are kept for it. */
  keep(answers: readonly ActionAnswer[]): void {
    for (const answer of answers) if (this.awaited.has(answer.seq)) this.answers.set(answer.seq, answer);
  }

  /** The state that brought these answers is shown and its events were heard: whoever asked to hear one hears it now. */
  tell(answers: readonly ActionAnswer[]): void {
    if (this.hearers.size === 0) return;
    for (const answer of answers) {
      const hear = this.hearers.get(answer.seq);
      if (!hear) continue;
      this.hearers.delete(answer.seq);
      hear(answer.error === undefined ? answer.result : undefined, answer.error);
    }
  }

  /** The driver is closed: nothing waits. */
  clear(): void {
    this.answers.clear();
    this.hearers.clear();
  }
}
