/** HTTP's replay boundary: requests are deterministic; completion timing/results enter through script actions.
 * The response payload stays in external inputs, keeping the action itself small. Pending callbacks are state.
 */
import type { HostedScript } from "./script";
import type { GuestValue } from "../engine/quickjs";
import type { ScriptHttpPart } from "../../sim/scripts/types";
import type { FetchResult } from "../guest/fetch";
import { HTTP_INPUT_LIMIT, HTTP_RESULT_LIMIT, httpError, httpRequest, type HttpClient } from "./fetch-policy";
export interface HttpJournal { entries: { tick: number; request: string; result?: FetchResult }[]; }
export class ScriptFetch {
  private readonly active = new Map<number, AbortController>();
  private disposed = false;
  constructor(private readonly hs: HostedScript, private readonly client: HttpClient | undefined, private readonly playback: boolean) {}
  private part(): ScriptHttpPart { return this.hs.part().http ??= { cursor: 0, pending: {} }; }
  begin(): void {
    const hs = this.hs;
    hs.api.onDetach(() => this.dispose());
    hs.api.handle("fetch:done", (args) => {
      const id = args[0];
      if (typeof id !== "number" || !Number.isSafeInteger(id)) return false;
      const part = this.part(), pending = part.pending[String(id)];
      if (!pending) return false;
      const entry = hs.input.http?.entries[id - 1];
      if (!entry?.result) { hs.fail(new Error("HTTP replay response is missing")); return false; }
      delete part.pending[String(id)];
      hs.failures(hs.call("call", [`fetch:${pending.callback}`, JSON.stringify([entry.result, pending.data])]));
    });
  }
  request(value: GuestValue): number {
    const hs = this.hs;
    hs.must("fetch");
    if (typeof value !== "string") throw new Error("invalid HTTP request");
    const parsed = httpRequest(value), request = JSON.stringify(parsed), part = this.part();
    let journal = hs.input.http;
    if (!journal) {
      if (this.playback) throw new Error("HTTP replay requests are missing");
      journal = { entries: [] }; Object.assign(hs.input, { http: journal });
    }
    const pending = Object.keys(part.pending).length;
    const used = journal.entries.slice(0, part.cursor);
    // Future responses exist in a replay journal already. Only count them after their delivery action,
    // reserving the full result budget for requests still pending in the snapshotted state.
    const requestBytes = used.reduce((n, e, i) => n + e.request.length * 6 + 64 +
      (part.pending[String(i + 1)] ? HTTP_RESULT_LIMIT : e.result ? JSON.stringify(e.result).length : 0), 0);
    if (pending >= 4 || part.cursor >= 256 || requestBytes + request.length * 6 + HTTP_RESULT_LIMIT + 64 > HTTP_INPUT_LIMIT) throw new Error("HTTP pending/request/replay limit reached");
    const at = part.cursor, tick = hs.api.sim.state.tick;
    const entry = journal.entries[at];
    if (this.playback) {
      if (!entry || entry.tick !== tick || entry.request !== request) throw new Error("HTTP replay request differs");
    } else {
      if (at !== journal.entries.length) throw new Error("HTTP live cursor differs");
      journal.entries.push({ tick, request });
    }
    const id = ++part.cursor;
    part.pending[String(id)] = { callback: parsed.callback, data: parsed.data };
    if (!this.playback) {
      const controller = new AbortController(); this.active.set(id, controller);
      void Promise.resolve().then(() => {
        if (controller.signal.aborted || this.disposed) return httpError("HTTP request cancelled");
        return this.client ? this.client.request(hs.id, parsed, controller.signal) : httpError("HTTP is unavailable in browser single-player; host or join a Bun server");
      }).catch(() => httpError("HTTP request failed")).then((result) => {
        if (this.disposed || controller.signal.aborted || this.active.get(id) !== controller || !hs.engine.alive || hs.off !== "") return;
        this.active.delete(id);
        const bounded = JSON.stringify(result).length <= HTTP_RESULT_LIMIT ? result : httpError("HTTP response exceeds its replay limit");
        journal!.entries[at]!.result = bounded;
        hs.api.sim.dispatch({ type: "script", op: "call", id: hs.id, name: "fetch:done", args: [id] });
      }).catch(() => hs.report("error", "HTTP completion could not be delivered"));
    }
    return id;
  }
  cancel(value: GuestValue): boolean {
    this.hs.must("cancelFetch");
    if (typeof value !== "number" || !Number.isSafeInteger(value)) return false;
    const part = this.part();
    if (!Object.hasOwn(part.pending, String(value))) return false;
    delete part.pending[String(value)]; this.active.get(value)?.abort(); this.active.delete(value);
    return true;
  }
  dispose(): void { this.disposed = true; for (const c of this.active.values()) c.abort(); this.active.clear(); }
}
