/**
 * Strike's events (docs/plan M6; sim/strike/), part of the sim's event map (sim/events.ts: `SimEventMap` extends this
 * — that file is as long as a module may be).
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
export interface StrikeEvents {
  /**
   * The match of rounds moved on (sim/strike/round.ts; its state, `state.mode.state`, holds the same: the HUD reads
   * that, the audio may sting). `what`, in round `round` (1 the first), with the team it is about (`team`, an index
   * into `state.teams`; -1: none) and the side that team plays (`side`: 0 the attackers, 1 the defenders; -1), who
   * did it (`by`, a soldier's id; -1: nobody), a number (`value`) and a word (`note`) of its own:
   * - "freeze": the round begins — everyone is back at its side's spawns, held there, and may buy; `value` the
   *   seconds until it goes live (every soldier's `spawn` came first);
   * - "live": the round is on; `value` its seconds on the clock (0: it has none);
   * - "objective": an objective went live for `side` (`team` plays it): `note` what it is ("planted"), `by` who did
   *   it, `value` the seconds it runs for (0: it says none) — from now the clock does not end the round;
   * - "won": the round is over — `team` won it, playing `side`; `note` why ("eliminated": the other side is dead;
   *   "time": the clock ran out; else an objective's own word: "exploded", "defused" …), `by` whoever the objective
   *   names; `value` the rounds that team has won now;
   * - "swap": the half — the sides have swapped (the next "freeze" follows), money and the loss counts start again;
   *   `value` the half that begins (2);
   * - "match": the match is over — `team` won it (-1: a draw); `note` why ("score": it reached the rounds that win;
   *   "rounds": every round was played); `value` the winner's rounds. A `mode` "end" comes with it.
   */
  strike: { what: string; round: number; team: number; side: number; by: number; value: number; note: string };
  /**
   * Soldier `soldierId`'s money changed by `amount` (below 0: it paid) and stands at `money` (sim/strike/economy.ts,
   * sim/strike/buy.ts). `why`: "kill" (an enemy killed: `item` what with), "won" and "lost" (the round's pay: `item`
   * why the round ended), "bought" and "refunded" (`item` the catalogue's entry), "start" (a half's first money),
   * else an objective's own bonus by its name ("planted", "defused" …). Its own to know.
   */
  money: { soldierId: number; amount: number; money: number; why: string; item: string };
  // appended (Strike's bomb, sim/strike/bomb.ts)
  /**
   * The bomb (entity `entityId`, sim/strike/bomb.ts) changed hands or state, `by` whoever did it (a soldier's id; -1:
   * nobody), at (x, y), for the attackers' team `team` (an index into `state.teams`):
   * - "issued": the round's bomb was given to `by`, an attacker — `note` "kept" (it carried it through the last round)
   *   or "chosen" (picked by the dice); only its side is told;
   * - "taken": attacker `by` took the bomb up — `note` "walked" (over it) or "used" (E); only its side is told;
   * - "dropped": the bomb's carrier `by` let go of it where it fell — `note` why: "died", "gone" (left the match);
   *   told to its side, and to whoever sees the place;
   * - "planted": `by` finished planting it in site `note` — told to everyone, as the objective's word is;
   * - "defused": defender `by` finished defusing it; "exploded": the fuse ran out, and the blast follows (`explode`).
   *   Both are told to everyone.
   */
  bomb: { what: string; entityId: number; by: number; team: number; x: number; y: number; note: string };
}
