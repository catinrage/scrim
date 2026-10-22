/**
 * Where a hosted script meets the match (M10 SC3; SC1's boundary): SC2's hook points and events bridged into its
 * engine, plain data across.
 *
 * - **Hooks** (`hookOn`, when the script first hooks a point): one sim hook a point, which puts the proposal to the
 *   script as JSON in one call (`__guest.hook`) and takes its answer back — nothing, a cancel, or the changes
 *   (sim/hooks/list.ts filters them to what the point allows). The two oldest points (`damage`, `heal`) are shown as
 *   proposals too. `chat` and `teamChange` are the server's (server/hooks.ts), hooked where the script is attached
 *   to a match's server.
 * - **Events** (`listen`, when the script first listens): the tick's events, those of the types it listens to, in one
 *   call as the tick ends (`__guest.batch`, sim/scripts/bus.ts `onBatch`).
 * - **The host's own turns**: as each tick begins (its stop kept, the item-tuning hooks in place: `ensure`) and as it
 *   ends (its timers due: `__guest.timers`).
 * - **Item tunings** (src/script/guest/rules.ts `items.tune`): hooks of the host's own at `fire` (damage, spread) and
 *   `buy` (price), after the scripts' own, once any tuning is kept.
 */
import type { DamageInfo } from "../../sim/damage/types";
import { HOOK_POINTS, type HookPoint } from "../../sim/hooks";
import type { FireProposal } from "../../sim/hooks/items";
import type { BuyProposal } from "../../sim/hooks/economy";
import type { PendingEvent, ItemTuning, ScriptHostPart } from "../../sim/scripts/types";
import type { ServerHook } from "../../server/hooks";
import type { HostedScript } from "./script";

/** A hook of the host's own runs after the scripts' own (order 0): at this order, plus its script's index. */
const HOST_ORDER = 1000;
/** As a tick begins, before any script's own; as it ends, after. */
const FIRST = -1e9;
const LAST = 1e9;

/** A script's answer to a proposal: nothing, a cancel, or its changes. */
function answerOf(text: unknown): Record<string, unknown> | null | undefined {
  if (typeof text !== "string" || text === "") return undefined;
  if (text === "null") return null;
  const out = JSON.parse(text) as unknown;
  return out !== null && typeof out === "object" && !Array.isArray(out) ? (out as Record<string, unknown>) : undefined;
}

export class Bridge {
  private readonly points = new Set<string>();
  private readonly types = new Set<string>();
  private all = false;
  private batching = false;
  private tuned = false;

  constructor(private readonly hs: HostedScript) {}

  /** Its own turns, as it is attached (see the file's comment). */
  begin(): void {
    const api = this.hs.api;
    api.hook("preStep", () => this.ensure(), FIRST);
    api.hook("postStep", () => this.timers(), LAST);
    this.ensure();
  }

  /** Put the proposal `p` at `point` to the script: its answer. */
  private ask(point: string, p: object): Record<string, unknown> | null | undefined {
    if (point === "visibilityCheck") this.hs.queryDepth++;
    try { return answerOf(this.hs.call("hook", [point, JSON.stringify(p)])); }
    finally { if (point === "visibilityCheck") this.hs.queryDepth--; }
  }

  /** The script hooks `point` (once a point). */
  hookOn(point: string): void {
    if (this.points.has(point)) return;
    this.points.add(point);
    const hs = this.hs;
    const api = hs.api;
    if (point === "chat" || point === "teamChange") return this.serverHook(point);
    if (!HOOK_POINTS.includes(point as HookPoint)) {
      hs.report("warn", `there is no hook point "${point}"`);
      return;
    }
    switch (point as HookPoint) {
      case "damage":
        api.hook("damage", (_ctx, targetId, info) => {
          const out = this.ask("damage", { targetId, attackerId: info.attackerId, source: info.source, damageType: info.type, damage: info.damage, headshot: info.headshot ?? false });
          if (out === null) return null;
          const d = out?.damage;
          return typeof d === "number" && Number.isFinite(d) && d >= 0 ? ({ ...info, damage: d } as DamageInfo) : info;
        });
        return;
      case "heal":
        api.hook("heal", (_ctx, targetId, amount, source) => {
          const out = this.ask("heal", { targetId, amount, source });
          if (out === null) return 0;
          const a = out?.amount;
          return typeof a === "number" && Number.isFinite(a) && a >= 0 ? a : amount;
        });
        return;
      case "preStep":
      case "postStep":
      case "zoneEnter":
      case "zoneLeave":
        api.hook(point as "preStep", (_ctx, p) => void this.ask(point, p));
        return;
      default:
        api.hook(point as "fire", (_ctx, p) => this.ask(point, p) as never);
    }
  }

  /** A point of the server's (server/hooks.ts), where the script is attached to a match's server. */
  private serverHook(point: "chat" | "teamChange"): void {
    const server = this.hs.server;
    if (!server) return;
    const fn: ServerHook<object> = (_sim, p) => this.ask(point, p) as never;
    const off = (server[point] as unknown as { add(f: unknown, o: number): () => void }).add(fn, 0);
    this.hs.api.onDetach(off);
  }

  /** The script listens to events of `type` ("*": every type). */
  listen(type: string): void {
    if (type === "*") this.all = true;
    else this.types.add(type);
    if (this.batching) return;
    this.batching = true;
    this.hs.api.onBatch((events) => this.batch(events));
  }

  private batch(events: readonly Readonly<PendingEvent>[]): void {
    const rows: unknown[] = [];
    for (const e of events) if (this.all || this.types.has(e.type)) rows.push([e.type, e.payload, e.tick, e.seq]);
    if (rows.length === 0) return;
    this.hs.failures(this.hs.call("batch", [JSON.stringify(rows)]));
  }

  /** As a tick begins: a stop the state says (a snapshot of a match that had stopped it), the tuning hooks once there is a tuning. */
  ensure(): void {
    const hs = this.hs;
    if (hs.off !== "") return;
    const part = hs.api.sim.state.scripts?.bags[hs.id]?.host;
    if (!part) return;
    if (part.off !== "") {
      hs.stop(part.off, false);
      return;
    }
    if (!this.tuned && (Object.keys(part.items).length > 0 || Object.keys(part.kits).length > 0)) this.tune();
  }

  /** The hooks of the host's own that apply item tunings (see the file's comment). */
  tune(): void {
    if (this.tuned) return;
    this.tuned = true;
    const hs = this.hs;
    const api = hs.api;
    const order = HOST_ORDER + hs.index;
    // (One player's over everyone's, field by field.)
    const tuning = (part: ScriptHostPart, soldier: number, item: string): ItemTuning | undefined => {
      const own = part.kits[String(soldier)]?.[item];
      const all = part.items[item];
      return own && all ? { ...all, ...own } : (own ?? all);
    };
    api.hook(
      "fire",
      (ctx, p: Readonly<FireProposal>) => {
        const part = ctx.state.scripts?.bags[hs.id]?.host;
        const t = part && tuning(part, p.soldierId, p.item);
        if (!t || (t.damage === undefined && t.spread === undefined)) return undefined;
        return { ...(t.damage !== undefined && p.damage >= 0 ? { damage: p.damage * t.damage } : {}), ...(t.spread !== undefined ? { spreadScale: p.spreadScale * t.spread } : {}) };
      },
      order,
    );
    api.hook(
      "buy",
      (ctx, p: Readonly<BuyProposal>) => {
        const part = ctx.state.scripts?.bags[hs.id]?.host;
        const price = part && tuning(part, p.soldierId, p.buy)?.price;
        return price === undefined ? undefined : { price };
      },
      order,
    );
  }

  /** As a tick ends: the script's timers that are due, in one call. */
  private timers(): void {
    const hs = this.hs;
    if (hs.off !== "") return;
    const part = hs.api.sim.state.scripts?.bags[hs.id]?.host;
    if (!part || part.timers.length === 0) return;
    const tick = hs.api.sim.state.tick;
    const due: [number, string, boolean][] = [];
    for (const t of part.timers) if (t.at <= tick) due.push([t.id, t.name, t.every <= 0]);
    if (due.length === 0) return;
    // (Moved on before they run: a timer one of them sets or cancels is the script's own to keep.)
    part.timers = part.timers.flatMap((t) => (t.at > tick ? [t] : t.every > 0 ? [{ ...t, at: tick + t.every }] : []));
    hs.failures(hs.call("timers", [JSON.stringify(due)]));
  }
}
