import { contentAllowed } from "../../../sim/script-content";
import { control } from "../../../sim/hooks/control";
import { ammoChange, inventoryChange, moneyValue, scoreValue } from "../../../sim/hooks/control-values";
/**
 * The soldiers' natives (src/script/guest/players.ts is their face): reading a soldier, setting what may be set, and
 * acting on one — each act through the sim's own functions (a blow is `applyDamage`'s, a death `killSoldier`'s and
 * its hooks', a gift `give`'s), inside the tick. Queries — who is where, who sees whom — are answered here, in the
 * host's speed, never searched by the script.
 */
import { ACTORS, ITEMS, PROJECTILES, STATUSES } from "../../../sim/content";
import { trySpawnProjectile } from "../../../sim/projectiles/projectile";
import { THROW, throwLaunch } from "../../../sim/projectiles/throw";
import { applyDamage } from "../../../sim/damage/damage";
import { heal } from "../../../sim/damage/heal";
import { applyStatus, endStatus } from "../../../sim/damage/status";
import type { DamageInfo } from "../../../sim/damage/types";
import { killSoldier } from "../../../sim/death";
import { bestItem, held, NO_ITEM, restock, unstow, heldDef } from "../../../sim/items/inventory";
import { itemOffered } from "../../../sim/items/offered";
import { equip, holdItem, holster } from "../../../sim/items/switching";
import { canReload, startReload, isReloading } from "../../../sim/items/reload";
import { ownHands } from "../../../sim/items/wielder";
import { dropItem } from "../../../sim/drop-hand";
import { resetLoadout } from "../../../sim/loadout";
import { soldiersSee } from "../../../sim/los";
import { give } from "../../../sim/pickup";
import { respawn } from "../../../sim/respawn";
import { hpMax, TUNE_RANGES, type SoldierTune } from "../../../sim/scripts/tune";
import { validSkin } from "../../../sim/skins";
import { eyeHeight, throwHeight } from "../../../sim/stance";
import type { Soldier } from "../../../sim/state";
import { isTeam, skinsOf } from "../../../sim/teams/teams";
import type { GuestValue, NativeFn } from "../../engine/quickjs";
import type { HostedScript } from "../script";
import {scriptOrder} from "./soldier-orders";
import {transferItem} from "../../../sim/items/transfer";

/** The API's names of a tune's fields, where they are not the sim's (src/script/guest/players.ts `PlayerTune`). */
const TUNE_NAMES: Readonly<Record<string, keyof SoldierTune>> = { speed: "speed", accuracy: "accuracy", fireRate: "fireRate", reload: "reload", draw: "draw", dealt: "dealt", taken: "taken", hpMax: "hp", hide: "cloak", stealth: "stealth" };
/** A frozen soldier's status (it stands, its hands held), and how long "until unfrozen" is. */
const FROZEN = "standby";
const FOREVER = 1e9;
/** The most rounds a script loads into an item, or keeps in its reserve. */
const AMMO_MOST = 10_000;
/** The radii a body may be resized to (m). */
const RADIUS: readonly [number, number] = [0.2, 2];

/** Which soldiers a query takes (src/script/guest/players.ts `PlayerFilter`). */
interface Filter {
  readonly team?: number;
  readonly alive?: boolean;
  readonly bots?: boolean;
}

const filterOf = (text: GuestValue): Filter => (typeof text === "string" && text !== "" ? (JSON.parse(text) as Filter) : {});
/** Does filter `f` take `s`? (Its team is a number asked for, no side's: compared as one.) */
function takes(f: Filter, s: Readonly<Soldier>): boolean {
  const asked = f.team;
  return (asked === undefined || s.team === asked) && (f.alive === undefined || s.alive === f.alive) && (f.bots === undefined || s.isBot === f.bots);
}
const finite = (v: GuestValue): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, [lo, hi]: readonly [number, number]): number => Math.min(hi, Math.max(lo, v));

/** What one carries, as the API lists it. */
function carried(s: Readonly<Soldier>): object[] {
  return s.items.map((it) => ({ uid:it.uid,item: it.def, mag: it.mag, reserve: it.reserve, count: it.count, held: it.uid === s.hand }));
}

export function soldierNatives(hs: HostedScript): Record<string, NativeFn> {
  const ctx = () => hs.api.sim;
  const find = (id: GuestValue): Soldier | undefined => (typeof id === "number" ? ctx().state.soldiers.find((s) => s.id === id) : undefined);
  const get = (id: GuestValue): Soldier => {
    const s = find(id);
    if (!s) throw new Error(`there is no player ${String(id)}`);
    return s;
  };
  const blow = (s: Soldier, by: number, damage: number, type: string): DamageInfo => ({ attackerId: by, source: `script:${hs.id}`, damage, angle: s.aim, x: s.x, y: s.y, z: 1.2, type, penetration: 0, byId: -1, fromAbove: false });

  const read = (s: Soldier, field: string): GuestValue => {
    switch (field) {
      case "exists":
        return true;
      case "isSummon":
        return s.summon !== null;
      case "name":
      case "isBot":
      case "alive":
      case "hp":
      case "armour":
      case "x":
      case "y":
      case "aim":
      case "aimDist":
      case "kills":
      case "deaths":
      case "assists":
      case "money":
      case "skin":
      case "radius":
      case "crouch":
      case "team":
        return s[field];
      case "actor":
        return s.actor;
      case "spawnPrimary":
        return s.spawnPrimary;
      case "controlMode": {
        const cm = hs.api.env.soldierGet(s.id, "$ctrl_mode");
        return cm === "cursor" || cm === "raw" ? cm : "soldier";
      }
      case "hpMax":
        return hpMax(s);
      case "held":
        return held(s)?.def ?? "";
      case "protection":
        return s.spawnGuard;
      default:
        throw new Error(`a player has no "${field}"`);
    }
  };

  const write = (s: Soldier, field: string, v: GuestValue): boolean => {
    if (!finite(v)) return false;
    switch (field) {
      case "hp":
        if (!s.alive) return false;
        if (v <= 0) return kill(s, -1);
        s.hp = Math.min(hpMax(s), Math.round(v));
        return true;
      case "armour":
        s.armour = clamp(Math.round(v), [0, 1000]);
        return true;
      case "money":
        s.money = moneyValue(ctx(), s, v, "script");
        return true;
      case "kills":
      case "assists":
      case "deaths":
        s[field] = field === "kills" || field === "assists" ? scoreValue(ctx(), -1, s.id, field, s[field], Math.round(v)) : Math.round(v);
        return true;
      case "aim":
        s.aim = v;
        return true;
      case "protection":
        s.spawnGuard = Math.max(0, v);
        return true;
      default:
        return false;
    }
  };

  const kill = (s: Soldier, by: number): boolean => {
    if (!s.alive) return false;
    const was = s.hp;
    s.hp = 0;
    killSoldier(ctx(), s, blow(s, by, was, "bullet"));
    return !s.alive;
  };

  /** Take one `item` from `s` (the last of it: out of its hands too, the best thing it has raised). */
  const take = (s: Soldier, item: string): boolean => {
    const it = s.items.find((i) => i.def === item);
    if (!it || !inventoryChange(ctx(), s, item, it.uid, "take")) return false;
    if (it.count > 1) {
      return ammoChange(ctx(), s.id, it, { count: it.count - 1 }, "take");
    }
    const inHand = s.hand === it.uid;
    unstow(s, it.uid);
    if (inHand) {
      const next = bestItem(s, ctx().state.rules);
      if (next) equip(ctx(), s, next, null);
      else s.hand = NO_ITEM;
    }
    return true;
  };

  const act = (s: Soldier, op: string, a: GuestValue, b: GuestValue, c: GuestValue, d?: GuestValue): GuestValue => {
    switch (op) {
      case "items":
        return JSON.stringify(carried(s));
      case "has":
        return s.items.some((it) => it.def === a);
      case "tuning":
        return JSON.stringify(s.tune ?? {});
    }
    hs.must("Acting on a player");
    hs.spendNativeWork(op === "throw" || op === "respawn" || op === "strip" || op === "kill" || op === "damage" ? 16 : 4);
    switch (op) {
      case "equip":
        if (!s.alive || !finite(a) || !Number.isInteger(a)) return false;
        if (a === -1) holster(ctx(),s); else holdItem(ctx(),s,a);
        return s.hand === a;
      case "drop": return finite(a) && Number.isInteger(a) && dropItem(ctx(),s,a);
      case "reload": {
        const it=held(s), def=heldDef(s);
        if (!s.alive || s.seat!==-1 || isReloading(s) || !canReload(it,def.ammo,ctx().state.rules)) return false;
        startReload(ctx(),ownHands(s),def,it);
        return isReloading(s);
      }
      case "impulse":
        if (!s.alive || s.seat!==-1 || !finite(a) || !finite(b) || Math.abs(a)>30 || Math.abs(b)>30) return false;
        s.vx=Math.max(-60,Math.min(60,s.vx+a)); s.vy=Math.max(-60,Math.min(60,s.vy+b));
        return true;
      case "order":return scriptOrder(hs,s,a);
      case "transfer":{const to=find(a);return !!to&&finite(b)&&transferItem(ctx(),s,to,b);}
      case "heal":
        return finite(a) && a > 0 ? heal(ctx(), s.id, a, `script:${hs.id}`) : 0;
      case "damage":
        return finite(a) && a > 0 ? applyDamage(ctx(), s.id, blow(s, finite(b) ? b : -1, a, typeof c === "string" && c !== "" ? c : "bullet")) : 0;
      case "kill":
        return kill(s, finite(a) ? a : -1);
      case "respawn":
        if (s.alive) return false;
        respawn(ctx(), s);
        return s.alive;
      case "respawnTimer":
        if (s.alive || !finite(a)) return false;
        s.respawnTimer = a < 0 ? -1 : a;
        return true;
      case "standBy":
        if (!s.alive || typeof a !== "boolean") return false;
        return a
          ? applyStatus(ctx(), s, FROZEN, 1, { source: `script:${hs.id}`, by: -1, hold: FOREVER }) !== null
          : endStatus(ctx(), s, FROZEN, "script");
      case "controlMode": {
        if (a !== "soldier" && a !== "cursor" && a !== "raw") return false;
        hs.api.env.show("$ctrl_mode", "owner");
        hs.api.env.soldierSet(s.id, "$ctrl_mode", a === "soldier" ? undefined : a);
        if (s.alive) {
          if (a === "soldier") endStatus(ctx(), s, FROZEN, "script");
          else applyStatus(ctx(), s, FROZEN, 1, { source: `script:${hs.id}`, by: -1, hold: FOREVER });
        }
        return true;
      }
      case "teleport": {
        const map = ctx().map;
        if (!finite(a) || !finite(b) || a < 0 || b < 0 || a >= map.w || b >= map.h) return false;
        s.x = a;
        s.y = b;
        s.vx = 0;
        s.vy = 0;
        ctx().world.touch(s);
        return true;
      }
      case "rename": {
        if (typeof a !== "string") return false;
        const p = ctx().hooks.nameChange.size ? control(ctx(), "nameChange", { soldierId: s.id, from: s.name, to: a }) : { to: a };
        if (!p) return false;
        const name = p.to.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 32);
        if (!name) return false;
        s.name = name;
        return true;
      }
      case "give":
        if (!s.alive || typeof a !== "string" || !ITEMS.find(a) || !contentAllowed(ctx().state,a,"item") || !itemOffered(a, ctx().state.mode.id)) return false;
        return give(ctx(), s, a) !== null;
      case "take":
        return typeof a === "string" && take(s, a);
      case "strip": {
        const keep = typeof a === "string" ? (JSON.parse(a) as unknown[]).filter((x): x is string => typeof x === "string" && ITEMS.find(x) !== undefined && contentAllowed(ctx().state,x,"item")) : [];
        if (!inventoryChange(ctx(), s, "", -1, "strip")) return false;
        resetLoadout(ctx().state, s, keep.map((item) => ({ item, count: 1 })));
        return true;
      }
      case "refill":
        restock(s, ctx());
        return true;
      case "ammo": {
        const it = typeof a === "string" ? s.items.find((i) => i.def === a) : undefined;
        if (!it || !finite(b)) return false;
        return ammoChange(ctx(), s.id, it, { mag: clamp(Math.round(b), [0, AMMO_MOST]), reserve: finite(c) && c >= 0 ? clamp(Math.round(c), [0, AMMO_MOST]) : it.reserve }, "script");
      }
      case "freeze":
        return applyStatus(ctx(), s, FROZEN, 1, { source: `script:${hs.id}`, by: -1, hold: finite(a) && a >= 0 ? a : FOREVER }) !== null;
      case "unfreeze":
        return endStatus(ctx(), s, FROZEN, "script");
      case "clearStatus":
        return typeof a === "string" && STATUSES.find(a) !== undefined && endStatus(ctx(), s, a, "script");
      case "status": {
        if (typeof a !== "string" || !STATUSES.find(a)) return false;
        const amount = finite(b) && b > 0 ? b : 1;
        // Whose dose it is (a player's id): a `spotted` status shows its wearer to that player's team.
        const by = finite(d) && Number.isInteger(d) && ctx().state.soldiers.some((o) => o.id === d) ? d : -1;
        return applyStatus(ctx(), s, a, amount, { source: `script:${hs.id}`, by, ...(finite(c) && c >= 0 ? { hold: c } : {}) }) !== null;
      }
      case "resize":
        if (!finite(a)) return false;
        s.radius = clamp(a, RADIUS);
        return true;
      case "become": {
        // A body of the match's content (a shipped actor or the script's own), for the life it has and the ones after.
        if (typeof a !== "string" || !ACTORS.find(a) || !contentAllowed(ctx().state, a, "actor")) return false;
        const body = ACTORS.get(a);
        s.actor = body.id;
        s.radius = clamp(body.radius, RADIUS);
        if (s.alive && s.hp > hpMax(s)) s.hp = hpMax(s);
        return true;
      }
      case "throw": {
        // A projectile thrown as a grenade is: from the hand, on the arc that lands it at the aim point (or `c` m out).
        if (!s.alive || typeof a !== "string" || !PROJECTILES.has(a)) return null;
        const item = typeof b === "string" && b !== "" ? b : a;
        if (!ITEMS.has(item) || !contentAllowed(ctx().state, item, "item")) return null;
        if (ctx().state.entities.filter((e) => !e.dead && e.kind === "projectile").length >= 256) return null;
        const reach = finite(c) && c > 0 ? Math.min(c, THROW.maxRange) : s.aimDist;
        const z = throwHeight(s, THROW.height);
        const v = throwLaunch(ctx().map, { x: s.x, y: s.y, aim: s.aim, aimDist: reach, z }, PROJECTILES.get(a));
        return trySpawnProjectile(ctx(), { def: a, item, owner: s.id, team: s.team, x: v.x, y: v.y, z: v.z, vx: v.vx, vy: v.vy, vz: v.vz })?.id ?? null;
      }
      case "team": {
        if (!finite(a) || !isTeam(ctx().state, a)) return false;
        s.team = a;
        s.skin = validSkin(s.skin, skinsOf(ctx().state, a));
        return true;
      }
      case "skin":
        if (!finite(a)) return false;
        s.skin = validSkin(a, skinsOf(ctx().state, s.team));
        return true;
      default:
        throw new Error(`a player cannot "${op}"`);
    }
  };

  /** Tune `s` by `t` (the API's names): each field held to its range, null taking it back. */
  const tune = (s: Soldier, t: Record<string, unknown>): boolean => {
    const next: SoldierTune = { ...s.tune };
    for (const [name, v] of Object.entries(t)) {
      const field = TUNE_NAMES[name];
      if (!field) throw new Error(`a player's tuning has no "${name}"`);
      if (v === null) delete next[field];
      else if (typeof v === "number" && Number.isFinite(v)) next[field] = clamp(v, TUNE_RANGES[field]);
      else throw new Error(`a player's "${name}" is a number, or null`);
    }
    if (Object.keys(next).length === 0) delete s.tune;
    else s.tune = next;
    if (s.alive && s.hp > hpMax(s)) s.hp = hpMax(s);
    return true;
  };

  return {
    sIds: (filter) => {
      const f = filterOf(filter);
      return JSON.stringify(ctx().state.soldiers.filter((s) => takes(f, s)).map((s) => s.id));
    },
    sNear: (x, y, r, filter) => {
      if (!finite(x) || !finite(y) || !finite(r)) return "[]";
      const f = filterOf(filter);
      const near = ctx()
        .state.soldiers.filter((s) => takes(f, s))
        .map((s) => [s.id, (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y)] as const)
        .filter(([, d]) => d <= r * r);
      near.sort((p, q) => p[1] - q[1]);
      return JSON.stringify(near.map(([id]) => id));
    },
    sGet: (id, field) => {
      const s = find(id);
      if (!s) return field === "exists" ? false : undefined;
      return read(s, String(field));
    },
    sSet: (id, field, v) => {
      hs.must("Setting a player's value");
      hs.spendNativeWork(2);
      const s = find(id);
      return s ? write(s, String(field), v) : false;
    },
    sDo: (id, op, a, b, c, d) => {
      const s = find(id);
      if (!s) return op === "items" || op === "tuning" ? (op === "items" ? "[]" : "{}") : false;
      return act(s, String(op), a, b, c, d);
    },
    sTune: (id, text) => {
      hs.must("Tuning a player");
      hs.spendNativeWork(4);
      return tune(get(id), JSON.parse(String(text)) as Record<string, unknown>);
    },
    sees: (a, b) => {
      hs.spendNativeWork(4);
      const s = find(a);
      const t = find(b);
      if (!s || !t || !s.alive || !t.alive) return false;
      return soldiersSee(ctx().map, ctx().world.sightBlockers(), s.x, s.y, t.x, t.y, eyeHeight(s), eyeHeight(t));
    },
  };
}
