/**
 * Host natives for Scrim Surface SyncTables (`tables.*`) and Typed Custom UI Events (`ui.*`).
 *
 * Built directly on top of Scrim's replicated `sim.state.scripts` + `show(key, visibility)` mechanism:
 * - Public SyncTable: `bag.data["$st:" + table]` (`show(..., "public")`)
 * - Team SyncTable: `bag.data["$st_t:" + team + ":" + table]` (`show(..., "team")`, filtered by `shown.ts`)
 * - Owner SyncTable: `bag.soldiers[who]["$st_o:" + table]` (`show(..., "owner")`)
 * - Server -> Client UI events ring buffer (max 32 per stream, monotonic per-script `$ui_seq`):
 *   - Broadcast: `bag.data["$ui_ev"]` (`show(..., "public")`)
 *   - Team: `bag.data["$ui_ev_t:" + team]` (`show(..., "team")`)
 *   - Owner: `bag.soldiers[who]["$ui_ev"]` (`show(..., "owner")`)
 * - Client -> Server UI events: registered in `ScriptBook.uiEvents`, invoked via authenticated `!__ui` command.
 *
 * Zero wire-protocol changes; deterministic in multiplayer, loopback, interest filtering, and replays.
 */
import { BAG_BYTES_MAX, bagBytes, checkKey, cleanJson, jsonBytes } from "../../../sim/scripts/store";
import type { Json, ScriptBag } from "../../../sim/scripts/types";
import type { GuestValue, NativeFn } from "../../engine/quickjs";
import type { HostedScript } from "../script";
import type { Registrar } from "./own";

export const SYNCTABLE_NAME_RE = /^[a-zA-Z0-9_.-]{1,48}$/;
export const SYNCTABLE_KEY_RE = /^[a-zA-Z0-9_.:-]{1,64}$/;
export const SYNCTABLE_VALUE_BYTES_MAX = 16 * 1024;
export const SYNCTABLE_KEYS_MAX = 64;
export const SYNCTABLE_TABLES_MAX = 32;

export const UI_EVENT_NAME_RE = /^[a-zA-Z0-9_.:-]{1,64}$/;
export const UI_EVENT_RING_MAX = 32;
export const UI_SERVER_EVENT_BYTES_MAX = 8 * 1024;

const ST_PUBLIC_PREFIX = "$st:";
const ST_OWNER_PREFIX = "$st_o:";
const ST_TEAM_PREFIX = "$st_t:";
const UI_EV_PUBLIC_KEY = "$ui_ev";
const UI_EV_OWNER_KEY = "$ui_ev_o";
const UI_EV_TEAM_PREFIX = "$ui_ev_t:";
const UI_SEQ_KEY = "$ui_seq";

type SyncScope = "public" | "owner" | "team";

interface UiEventRecord {
  readonly seq: number;
  readonly tick: number;
  readonly event: string;
  readonly payload: Json;
}

function asScope(raw: GuestValue): SyncScope {
  if (raw === "public" || raw === "owner" || raw === "team") return raw;
  throw new Error(`Invalid SyncTable/UI scope "${String(raw)}"`);
}

function asTable(raw: GuestValue): string {
  if (typeof raw !== "string" || !SYNCTABLE_NAME_RE.test(raw)) {
    throw new Error(`Invalid SyncTable name "${String(raw)}" (1-48 chars: letters, digits, _, ., -)`);
  }
  return raw;
}

function asKey(raw: GuestValue): string {
  if (typeof raw !== "string" || !SYNCTABLE_KEY_RE.test(raw)) {
    throw new Error(`Invalid SyncTable key "${String(raw)}" (1-64 chars: letters, digits, _, ., :, -)`);
  }
  checkKey(raw);
  return raw;
}

function asEvent(raw: GuestValue): string {
  if (typeof raw !== "string" || !UI_EVENT_NAME_RE.test(raw)) {
    throw new Error(`Invalid UI event name "${String(raw)}" (1-64 chars: letters, digits, _, ., :, -)`);
  }
  return raw;
}

function asTarget(raw: GuestValue, what: string): number {
  if (typeof raw !== "number" || !Number.isInteger(raw)) throw new Error(`${what} must be an integer`);
  return raw;
}

function isPlainRecord(v: unknown): v is Record<string, Json> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function tableCountOf(bag: Readonly<ScriptBag>): number {
  const seen = new Set<string>();
  for (const k of Object.keys(bag.data)) {
    if (k.startsWith(ST_PUBLIC_PREFIX)) seen.add(k.slice(ST_PUBLIC_PREFIX.length));
    else if (k.startsWith(ST_TEAM_PREFIX)) {
      const rest = k.slice(ST_TEAM_PREFIX.length);
      const colon = rest.indexOf(":");
      if (colon > 0) seen.add(rest.slice(colon + 1));
    }
  }
  for (const id of Object.keys(bag.soldiers)) {
    for (const k of Object.keys(bag.soldiers[id]!)) {
      if (k.startsWith(ST_OWNER_PREFIX)) seen.add(k.slice(ST_OWNER_PREFIX.length));
    }
  }
  return seen.size;
}

function parseJsonCapped(raw: GuestValue, capBytes: number, label: string): Json {
  if (typeof raw !== "string") throw new Error(`${label} must be serialized JSON`);
  if (raw.length > capBytes) throw new Error(`${label} exceeds ${capBytes} bytes`);
  const parsed = JSON.parse(raw, (key, value) => {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      throw new Error(`reserved key "${key}"`);
    }
    return value;
  }) as unknown;
  const cleaned = cleanJson(parsed);
  if (jsonBytes(cleaned) > capBytes) throw new Error(`${label} exceeds ${capBytes} bytes`);
  return cleaned;
}

export function uiNatives(hs: HostedScript, reg: Registrar): Record<string, NativeFn> {
  const env = () => hs.api.env;
  const bag = (): ScriptBag | undefined => hs.api.sim.state.scripts?.bags[hs.id];

  const checkTarget = (scope: SyncScope, target: number): void => {
    if (scope === "owner") {
      if (!hs.api.sim.state.soldiers.some((s) => s.id === target)) {
        throw new Error(`Player #${target} does not exist`);
      }
    } else if (scope === "team") {
      if (target < 0 || target >= hs.api.sim.state.teams.length) {
        throw new Error(`Team ${target} is out of range`);
      }
    }
  };

  const storageKey = (scope: SyncScope, target: number, table: string): string => {
    if (scope === "public") return `${ST_PUBLIC_PREFIX}${table}`;
    if (scope === "owner") return `${ST_OWNER_PREFIX}${table}`;
    return `${ST_TEAM_PREFIX}${target}:${table}`;
  };

  const readTableObj = (scope: SyncScope, target: number, table: string): Record<string, Json> | undefined => {
    const key = storageKey(scope, target, table);
    const val = scope === "owner" ? env().soldierGet(target, key) : env().get(key);
    return isPlainRecord(val) ? val : undefined;
  };

  const writeTableObj = (scope: SyncScope, target: number, table: string, next: Record<string, Json> | undefined): void => {
    const key = storageKey(scope, target, table);
    if (next !== undefined) {
      const b = bag();
      if (b) {
        const oldVal = scope === "owner" ? b.soldiers[String(target)]?.[key] : b.data[key];
        const oldBytes = oldVal === undefined ? 0 : key.length + 4 + jsonBytes(oldVal);
        const nextBytes = key.length + 4 + jsonBytes(next);
        if (bagBytes(b) - oldBytes + nextBytes > BAG_BYTES_MAX) {
          throw new Error(`A script's data bag exceeds ${BAG_BYTES_MAX} bytes`);
        }
      }
    }
    if (scope === "owner") {
      if (next !== undefined) env().show(key, "owner");
      env().soldierSet(target, key, next);
    } else if (scope === "team") {
      if (next !== undefined) env().show(key, "team");
      env().set(key, next);
    } else {
      if (next !== undefined) env().show(key, "public");
      env().set(key, next);
    }
  };

  return {
    stSet: (rawScope, rawTarget, rawTable, rawKey, rawJson) => {
      hs.must("Writing a SyncTable");
      const scope = asScope(rawScope);
      const target = scope === "public" ? -1 : asTarget(rawTarget, scope === "owner" ? "player" : "team");
      checkTarget(scope, target);
      const table = asTable(rawTable);
      const key = asKey(rawKey);
      const val = parseJsonCapped(rawJson, SYNCTABLE_VALUE_BYTES_MAX, "SyncTable value");

      const prev = readTableObj(scope, target, table);
      if (!prev) {
        const b = bag();
        if (b && tableCountOf(b) >= SYNCTABLE_TABLES_MAX) {
          throw new Error(`At most ${SYNCTABLE_TABLES_MAX} SyncTables per script`);
        }
      }
      const next: Record<string, Json> = prev ? { ...prev } : {};
      if (!Object.hasOwn(next, key) && Object.keys(next).length >= SYNCTABLE_KEYS_MAX) {
        throw new Error(`SyncTable "${table}" exceeds ${SYNCTABLE_KEYS_MAX} keys`);
      }
      next[key] = val;
      writeTableObj(scope, target, table, next);
    },

    stGet: (rawScope, rawTarget, rawTable, rawKey) => {
      const scope = asScope(rawScope);
      const target = scope === "public" ? -1 : asTarget(rawTarget, scope === "owner" ? "player" : "team");
      const table = asTable(rawTable);
      const key = asKey(rawKey);
      const obj = readTableObj(scope, target, table);
      if (!obj || !Object.hasOwn(obj, key)) return undefined;
      return JSON.stringify(obj[key]);
    },

    stDel: (rawScope, rawTarget, rawTable, rawKey) => {
      hs.must("Deleting from a SyncTable");
      const scope = asScope(rawScope);
      const target = scope === "public" ? -1 : asTarget(rawTarget, scope === "owner" ? "player" : "team");
      if (scope !== "public") checkTarget(scope, target);
      const table = asTable(rawTable);
      const key = asKey(rawKey);
      const prev = readTableObj(scope, target, table);
      if (!prev || !Object.hasOwn(prev, key)) return;
      const next: Record<string, Json> = { ...prev };
      delete next[key];
      writeTableObj(scope, target, table, Object.keys(next).length === 0 ? undefined : next);
    },

    stKeys: (rawScope, rawTarget, rawTable) => {
      const scope = asScope(rawScope);
      const target = scope === "public" ? -1 : asTarget(rawTarget, scope === "owner" ? "player" : "team");
      const table = asTable(rawTable);
      const obj = readTableObj(scope, target, table);
      return JSON.stringify(obj ? Object.keys(obj) : []);
    },

    stClear: (rawScope, rawTarget, rawTable) => {
      hs.must("Clearing a SyncTable");
      const scope = asScope(rawScope);
      const table = asTable(rawTable);
      if (scope === "owner") {
        const target = asTarget(rawTarget, "player");
        checkTarget(scope, target);
        writeTableObj("owner", target, table, undefined);
        return;
      }
      if (scope === "team") {
        const target = asTarget(rawTarget, "team");
        checkTarget(scope, target);
        writeTableObj("team", target, table, undefined);
        return;
      }
      // Clearing a public table name clears public + any team + any owner scopes for that table.
      writeTableObj("public", -1, table, undefined);
      const b = bag();
      if (b) {
        const teamSuffix = `:${table}`;
        for (const k of Object.keys(b.data)) {
          if (k.startsWith(ST_TEAM_PREFIX) && k.endsWith(teamSuffix)) env().set(k, undefined);
        }
        const ownerKey = `${ST_OWNER_PREFIX}${table}`;
        for (const sid of Object.keys(b.soldiers)) {
          if (Object.hasOwn(b.soldiers[sid]!, ownerKey)) env().soldierSet(Number(sid), ownerKey, undefined);
        }
      }
    },

    uiSend: (rawScope, rawTarget, rawEvent, rawJson) => {
      hs.must("Sending a custom UI event");
      const scope = asScope(rawScope);
      const target = scope === "public" ? -1 : asTarget(rawTarget, scope === "owner" ? "player" : "team");
      checkTarget(scope, target);
      const event = asEvent(rawEvent);
      const payload = rawJson === undefined || rawJson === null ? null : parseJsonCapped(rawJson, UI_SERVER_EVENT_BYTES_MAX, "UI event payload");

      const prevSeq = env().get(UI_SEQ_KEY);
      const seq = (typeof prevSeq === "number" && Number.isFinite(prevSeq) ? prevSeq : 0) + 1;
      env().set(UI_SEQ_KEY, seq);

      const rec: UiEventRecord = { seq, tick: hs.api.sim.state.tick, event, payload };
      const streamKey = scope === "public" ? UI_EV_PUBLIC_KEY : scope === "owner" ? UI_EV_OWNER_KEY : `${UI_EV_TEAM_PREFIX}${target}`;
      const existing = scope === "owner" ? env().soldierGet(target, streamKey) : env().get(streamKey);
      const list = Array.isArray(existing) ? existing.slice(-(UI_EVENT_RING_MAX - 1)) : [];
      const next = [...list, rec] as unknown as Json;

      const b = bag();
      if (b) {
        const oldVal = scope === "owner" ? b.soldiers[String(target)]?.[streamKey] : b.data[streamKey];
        const oldBytes = oldVal === undefined ? 0 : streamKey.length + 4 + jsonBytes(oldVal);
        const nextBytes = streamKey.length + 4 + jsonBytes(next);
        if (bagBytes(b) - oldBytes + nextBytes > BAG_BYTES_MAX) {
          throw new Error(`A script's data bag exceeds ${BAG_BYTES_MAX} bytes`);
        }
      }

      if (scope === "owner") {
        env().show(streamKey, "owner");
        env().soldierSet(target, streamKey, next);
      } else if (scope === "team") {
        env().show(streamKey, "team");
        env().set(streamKey, next);
      } else {
        env().show(streamKey, "public");
        env().set(streamKey, next);
      }
    },

    uiOn: (rawEvent) => {
      const event = asEvent(rawEvent);
      reg.uiEvent(hs, event);
    },
  };
}
