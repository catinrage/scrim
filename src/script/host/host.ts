/**
 * The script host (M10 SC3): a server's scripts — server.cfg's, `--script`'s, the host setup's, single player's
 * addons — run on its match.
 *
 * - **Loading** is a seam (`ScriptSource`: an id, a file's name, its code as JS — a loader compiled TypeScript first —
 *   and its imports): src/script/load/ makes sources from files; SC6's packages and hot reload hand in the same.
 * - **Each match gets fresh engines** (`prepare`: asynchronous — the wasm), attached as it is made (`attachTo`, at
 *   tick 0: before anything is played or recorded) — or, prepared later, by a `script` action (mid-match, an input a
 *   replay plays). A spare set is prepared as soon as one is taken, so the next match (a `changelevel`) gets its
 *   scripts at once.
 * - **Commands and rules** (src/script/host/book.ts) are the console's and the chat's: `runCommand`, `setRule`.
 * - **Saved stores** are written back (`flush`) as a match ends and when the host is closed.
 * - **Replays** of a scripted match are played with `resolver`: the scripts are made again from their refs (their
 *   code and their input are carried in the replay).
 */
import type { MatchServer } from "../../server/match-server";
import type { CommandProposal } from "../../server/hooks";
import type { ScriptModule, ScriptRef, ScriptResolver } from "../../sim/scripts/host";
import { registerContentHost, releaseContentHost } from "../../sim/script-content";
import type { Json } from "../../sim/scripts/types";
import type { Sim } from "../../sim/sim";
import type { JsonValue } from "../../sim/teams/modes";
import { ScriptBook } from "./book";
import { prepare, SCRIPT_RUNTIME, type Prepared, type ScriptInput } from "./load";
import { memoryStores, type HostOptions, type SavedStores } from "./options";

/** A script to host: its id (a file's name without its extension), the file it came from, its code (JS), its imports. */
export interface ScriptSource {
  readonly id: string;
  readonly file: string;
  readonly code: string;
  /** Its imports' texts (a package's other files: SC6), "scrim" aside. */
  readonly modules?: (name: string) => string | null;
}

/** The shape of a script's id. */
export const SCRIPT_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** A script's id from its file's name: "Gun Game.ts" → "gun-game". */
export function scriptIdOf(file: string): string {
  const base = file.replace(/\\/g, "/").split("/").pop() ?? file;
  return (
    base
      .replace(/\.(m?[jt]s)$/i, "")
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "script"
  );
}

const readHostContentState = (host: ScriptHost) => host.contentState();

export class ScriptHost {
  readonly book: ScriptBook;
  private readonly saved: SavedStores;
  /** The scripts of the match that runs, as they were prepared for it. */
  private live: Prepared[] = [];
  /** A set prepared for the next match, and the set itself once it is ready. */
  private spare: Promise<Prepared[]> | null = null;
  private spareSet: Prepared[] | null = null;
  private server: MatchServer | null = null;
  /** The match its scripts are attached to. */
  private sim: Sim | null = null;
  private offCommand: (() => void) | null = null;

  private list: ScriptSource[] = [];

  constructor(
    sources: readonly ScriptSource[],
    private readonly o: HostOptions = {},
    taken?: (name: string) => boolean,
  ) {
    for (const s of sources) this.check(s);
    this.list = [...sources];
    this.book = new ScriptBook(taken);
    this.saved = o.saved ?? memoryStores();
  }

  /** The scripts it hosts, in their order. */
  get sources(): readonly ScriptSource[] {
    return this.list;
  }

  /** State currently attached to this host, used weakly by script-content eviction. */
  contentState(): Sim["state"] | null {
    return this.sim?.state ?? null;
  }

  private check(s: ScriptSource): void {
    if (!SCRIPT_ID.test(s.id)) throw new Error(`"${s.id}" is no script's id (lower case letters, digits, . _ -)`);
    if (this.list.some((o) => o.id === s.id)) throw new Error(`two scripts are called "${s.id}"`);
  }

  /** The spare set is no longer what the next match should have (a script added or taken away): it is let go. */
  private stale(): void {
    const spare = this.spare;
    this.spare = null;
    this.spareSet = null;
    void spare?.then((set) => {
      for (const p of set) p.hs.dispose();
    });
  }

  /**
   * Host `source` from now on: in the match that runs (attached by a `script` action — mid-match, so a replay plays it)
   * and every match after. Answers whether it loaded into the match that runs (false too where none runs yet).
   */
  async add(source: ScriptSource): Promise<boolean> {
    this.check(source);
    this.list = [...this.list, source];
    this.stale();
    const sim = this.sim;
    if (!sim) return false;
    let p: Prepared;
    try {
      p = await prepare(source, this.o, this.list.length - 1, this.book);
    } catch (e) {
      this.say(source.id, "error", `could not be made ready: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
    if (this.sim !== sim) {
      p.hs.dispose();
      return false;
    }
    const ok = this.attachOne(sim, p, false);
    this.server?.sync();
    return ok;
  }

  /** Host script `id` no more: taken off the match that runs (a `script` action) and left out of the next. False: none such. */
  remove(id: string): boolean {
    if (!this.list.some((s) => s.id === id)) return false;
    this.list = this.list.filter((s) => s.id !== id);
    this.stale();
    const live = this.live.find((p) => p.hs.id === id);
    if (live && this.sim) {
      this.flush();
      this.sim.dispatch({ type: "script", op: "detach", id, note: "unloaded" });
      live.hs.off = "unloaded";
      live.hs.dispose();
      this.live = this.live.filter((p) => p !== live);
      this.server?.sync();
    }
    return true;
  }

  /**
   * Reload `source` live in the match that runs (and every match after): prepares the fresh engine first so a broken
   * edit leaves the previous script untouched, then detaches the old instance (if any) and attaches the new one by
   * recorded `script` actions.
   */
  async reload(source: ScriptSource, existingId?: string): Promise<boolean> {
    if (!SCRIPT_ID.test(source.id)) throw new Error(`"${source.id}" is no script's id (lower case letters, digits, . _ -)`);
    const replaceId = existingId ?? source.id;
    if (this.list.some((o) => o.id === source.id && o.id !== replaceId)) {
      throw new Error(`two scripts are called "${source.id}"`);
    }
    const existingIndex = this.list.findIndex((o) => o.id === replaceId);
    const index = existingIndex >= 0 ? existingIndex : this.list.length;
    const sim = this.sim;
    if (!sim) {
      const next = this.list.filter((o) => o.id !== replaceId);
      next.splice(Math.min(index, next.length), 0, source);
      this.list = next;
      this.stale();
      return false;
    }
    let prepared: Prepared;
    try {
      prepared = await prepare(source, this.o, index, this.book);
    } catch (e) {
      this.say(source.id, "error", `could not be made ready: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
    if (this.sim !== sim) {
      prepared.hs.dispose();
      return false;
    }
    const oldLive = this.live.find((p) => p.hs.id === replaceId || p.hs.id === source.id);
    if (oldLive) {
      this.flush();
      sim.dispatch({ type: "script", op: "detach", id: oldLive.hs.id, note: "reloaded" });
      oldLive.hs.off = "reloaded";
      oldLive.hs.dispose();
      this.live = this.live.filter((p) => p !== oldLive);
    }
    const next = this.list.filter((o) => o.id !== replaceId && o.id !== source.id);
    next.splice(Math.min(index, next.length), 0, source);
    this.list = next;
    this.stale();
    const ok = this.attachOne(sim, prepared, false);
    this.server?.sync();
    return ok;
  }

  /** The runtime its scripts run in (a replay holds them to it). */
  get runtime(): string {
    return SCRIPT_RUNTIME;
  }

  /** Engines for one match, every source made ready (one that does not load is reported and left out). */
  async prepare(): Promise<Prepared[]> {
    const out: Prepared[] = [];
    for (const [i, s] of this.list.entries()) {
      try {
        out.push(await prepare(s, this.o, i, this.book));
      } catch (e) {
        this.say(s.id, "error", `could not be made ready: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return out;
  }

  /** Make a spare set ready (the next match's), unless one is: kept, once ready, for `attachTo` to take at once. */
  ready(): Promise<Prepared[]> {
    this.spare ??= this.prepare().then((set) => (this.spareSet = set));
    return this.spare;
  }

  /** What a script is handed as it is attached: its saved store, its rules as the server set them. */
  private inputOf(id: string): ScriptInput {
    return { saved: this.saved.load(id), rules: { ...this.book.inputRules(), ...this.o.ruleValues?.() } };
  }

  /**
   * Attach `set` to `sim`: directly where nothing has been played (tick 0, no action since it was made) — else each by a
   * `script` action, staged first. A script whose loading fails is reported and left out; the match goes on.
   */
  attachSet(sim: Sim, set: readonly Prepared[], direct: boolean): void {
    this.sim = sim;
    registerContentHost(this, readHostContentState);
    this.book.clear();
    this.live = [];
    for (const p of set) this.attachOne(sim, p, direct);
    sim.events.on("mode", (e) => {
      if (e.what === "end") this.flush();
    });
  }

  /** Attach one prepared script (see `attachSet`): whether it loaded. */
  private attachOne(sim: Sim, p: Prepared, direct: boolean): boolean {
    const module = p.module(this.inputOf(p.hs.id));
    if (this.server) p.hs.server = this.server.hooks;
    try {
      if (direct) sim.scripts.attach(module);
      else {
        const hash = sim.scripts.stage(module);
        if (sim.dispatch({ type: "script", op: "attach", id: p.hs.id, hash }) !== true) throw new Error(p.hs.off !== "" ? p.hs.off : "its setup threw (the log says what)");
      }
      this.live.push(p);
      this.say(p.hs.id, "info", `loaded (${p.hs.code.file})`);
      return true;
    } catch (e) {
      p.hs.dispose();
      this.say(p.hs.id, "error", `did not load: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  /**
   * Attach the scripts to `server`'s match (a new match: the last one's are let go, their saved stores written). With
   * a spare set ready, at once, before its first tick; else as soon as one is (mid-match: an action). Its chat
   * commands are the scripts' from now on.
   */
  attachTo(server: MatchServer): Promise<void> {
    this.flush();
    this.release();
    this.server = server;
    this.listenToCommands(server);
    const sim = server.sim;
    const start = sim.actionLog.length;
    // (Nothing played yet, nothing done to it since it was made: what is attached now is the match's from its start.)
    const fresh = (): boolean => sim.state.tick === 0 && sim.actionLog.length === start;
    const take = (set: readonly Prepared[]): void => {
      this.spare = null;
      this.spareSet = null;
      if (this.server !== server || server.ended) {
        for (const p of set) p.hs.dispose();
        return;
      }
      const direct = fresh();
      this.attachSet(sim, set, direct);
      if (!direct) server.sync();
      void this.ready();
    };
    const set = this.spareSet;
    if (set) {
      take(set);
      return Promise.resolve();
    }
    return this.ready().then(take);
  }

  /** The server's chat commands, taken by the scripts' (server/hooks.ts `command`): run as a `script` action's call. */
  private listenToCommands(server: MatchServer): void {
    this.offCommand?.();
    this.offCommand = server.hooks.command.add((sim, p: Readonly<CommandProposal>) => {
      if (p.command === "__ui") {
        const event = p.args[0];
        const payloadJson = p.args[1] ?? "null";
        if (typeof event !== "string" || event === "") return { show: false };
        const listeners = this.book.uiEvents.get(event);
        if (!listeners || listeners.size === 0) return { show: false };
        let dispatched = false;
        for (const script of listeners) {
          if (script.off !== "") continue;
          sim.dispatch({ type: "script", op: "call", id: script.id, name: `ui:${event}`, args: [p.soldierId, payloadJson] });
          dispatched = true;
        }
        if (dispatched) server.sync();
        return { show: false };
      }
      const c = this.book.commands.get(`!${p.command}`);
      if (!c || c.script.off !== "") return undefined;
      sim.dispatch({ type: "script", op: "call", id: c.script.id, name: `cmd:${c.word}`, args: [p.soldierId, ...p.args.slice(0, 16)] });
      server.sync();
      return { show: false };
    }, 0);
  }

  /** A console command of a script's, typed in the server's console: run in the match (false: no such command). */
  runCommand(word: string, args: readonly string[]): boolean {
    const c = this.book.commands.get(word.toLowerCase());
    const sim = this.sim;
    if (!c || c.chat || c.script.off !== "" || !sim) return false;
    sim.dispatch({ type: "script", op: "call", id: c.script.id, name: `cmd:${c.word}`, args: [-1, ...args.slice(0, 16)] });
    this.server?.sync();
    return true;
  }

  /** The value of a script's rule `name` now (undefined: no such rule). */
  ruleNow(name: string): Json | undefined {
    const def = this.book.rules.get(name);
    if (!def) return this.book.values.get(name);
    return this.sim?.state.scripts?.bags[def.script.id]?.host?.rules[name] ?? this.book.values.get(name);
  }

  /** Set a script's rule (the console, server.cfg): kept for the next matches, and set in this one. False: no such rule, or not its kind of value. */
  setRule(name: string, value: unknown): boolean {
    const def = this.book.rules.get(name);
    if (!def) return false;
    const sim = this.sim;
    if (!sim) return false;
    const ok = sim.dispatch({ type: "script", op: "call", id: def.script.id, name: `rule:${name}`, args: [value as JsonValue] }) === true;
    if (ok) this.book.values.set(name, this.ruleNow(name) ?? null);
    this.server?.sync();
    return ok;
  }

  /** Write the scripts' saved stores back (their place: the server's disk, single player's storage). */
  flush(): void {
    const sim = this.sim;
    for (const p of this.live) {
      const part = sim?.state.scripts?.bags[p.hs.id]?.host;
      if (part) this.saved.save(p.hs.id, part.saved);
    }
  }

  /** The scripts of the match that runs: id, file, whether it runs (or why it stopped). */
  status(): { readonly id: string; readonly file: string; readonly running: boolean; readonly why: string; readonly errors: number }[] {
    const sim = this.sim;
    return this.live.map((p) => {
      const part = sim?.state.scripts?.bags[p.hs.id]?.host;
      return { id: p.hs.id, file: p.hs.code.file, running: p.hs.off === "", why: p.hs.off, errors: part?.errors ?? 0 };
    });
  }

  /** Let the match that ran go: its engines (their memory) and unpinned derived definitions with it. */
  private release(): void {
    const prev = this.sim;
    for (const p of this.live) p.hs.dispose();
    this.live = [];
    releaseContentHost(this, prev?.state);
  }

  /** Done: the saved stores written, every engine and SQLite worker let go. */
  close(): void {
    this.flush();
    this.release();
    this.o.database?.close?.();
    this.offCommand?.();
    this.offCommand = null;
    this.server = null;
    this.sim = null;
    void this.spare?.then((set) => {
      for (const p of set) p.hs.dispose();
    });
    this.spare = null;
    this.spareSet = null;
  }

  private say(script: string, level: "info" | "error", text: string): void {
    this.o.report?.({ script, level, text, tick: this.sim?.state.tick ?? 0 });
  }

  /**
   * What plays back a replay of a scripted match: each of its scripts (those of this build's runtime) made again from
   * its ref — its code, its input —, in engines of their own. Refs of another runtime are left out: the replay says
   * it cannot be played as it was (sim/replay.ts `replayProblems`).
   */
  static async resolver(refs: readonly ScriptRef[], o: HostOptions = {}): Promise<ScriptResolver> {
    const book = new ScriptBook();
    const made = new Map<string, ScriptModule>();
    for (const [i, ref] of refs.entries()) {
      if (ref.runtime !== SCRIPT_RUNTIME || ref.source === undefined) continue;
      const p = await prepare({ id: ref.id, file: `${ref.id}.js`, code: ref.source }, { ...o, database: undefined, http: undefined, playback: true }, i, book);
      made.set(`${ref.id}@${ref.hash}`, p.module(ref.input as ScriptInput | undefined));
    }
    return (ref) => made.get(`${ref.id}@${ref.hash}`) ?? null;
  }
}
