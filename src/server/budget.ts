/**
 * A budget of things a client may ask for (docs/plan track S): `perSecond` of them on average, `burst` at once — a
 * bucket that fills as time passes and empties by one each time something is taken. What is past it is refused by
 * whoever keeps the budget: a guest's sandbox tools under `sv.cheats` (server/match-server.ts), its console's lines
 * (server/admin/remote.ts). No clock of its own: the time is handed in, ms.
 */
export class Budget {
  private left: number;
  private at = Number.NaN;

  constructor(
    private readonly perSecond: number,
    private readonly burst: number,
  ) {
    this.left = burst;
  }

  /** Take one now (`now`: ms): false — the budget is spent, and nothing was taken. */
  take(now: number): boolean {
    if (!Number.isNaN(this.at) && now > this.at) this.left = Math.min(this.burst, this.left + ((now - this.at) / 1000) * this.perSecond);
    if (Number.isNaN(this.at) || now > this.at) this.at = now;
    if (this.left < 1) return false;
    this.left -= 1;
    return true;
  }
}
