/**
 * The controllers: Nyx (lanterns of darkness she can step between, a stone that lies, an eclipse) and Mara (smoke,
 * ice, a cryo burst, a whiteout). They decide what can be seen and where it is safe to stand.
 */
import { match, player, players, store, world, type Json, type Player, type Vec } from "scrim";
import { defineInnate, defineKit, defineLater, definePulse, later, pulse } from "./kit";
import { reveal } from "./heroes-initiators";
import { dist, foesNear, fx, memOf, now, saveMem, sfx, target } from "./state";

const NYX = "#6c5cff", MARA = "#5b8cff";

// ------------------------------------------------------------------ Nyx

/** Her lanterns: the one in flight (its projectile, followed) and where its darkness lies, until it thins. */
interface Cloud { owner: number; id: number; x: number; y: number; until: number }
const getClouds = (): Cloud[] => (store.get("clouds") as unknown as Cloud[] | undefined) ?? [];
const setClouds = (list: Cloud[]): void => store.set("clouds", list.length ? (list as unknown as Json) : undefined);

/** Follow lanterns in flight to where they shatter (the darkness pours out there). Run every quarter second. */
export function trackClouds(): void {
  const prev = getClouds();
  if (!prev.length) return;
  const list = prev.filter((c) => now() < c.until);
  for (const c of list) {
    if (c.id < 0) continue;
    const e = world.entity(c.id);
    if (e?.exists) { c.x = e.x; c.y = e.y; } else c.id = -1;
  }
  setClouds(list);
}
export const forgetClouds = (): void => store.set("clouds", undefined);
/** Nyx's darkness that has landed, as points (the bots step into it too). */
export const cloudsOf = (p: Player): Vec[] => getClouds().filter((c) => c.owner === p.id && c.id < 0).map((c) => ({ x: c.x, y: c.y }));

interface Night { hour: number; until: number }
const getNight = (): Night | null => (store.get("night") as unknown as Night | undefined) ?? null;
const setNight = (n: Night | null): void => store.set("night", n ? (n as unknown as Json) : undefined);

/** The eclipse ends (its time, or a new round): the hour it was. */
export function dawnBreaks(): void {
  const night = getNight();
  if (!night) return;
  match.setTimeOfDay(night.hour, 0.4);
  setNight(null);
}
export const eclipsed = (): boolean => {
  const night = getNight();
  return night !== null && now() < night.until;
};

definePulse("eclipse", (_i, team) => {
  for (const a of players.alive(Number(team))) for (const q of foesNear(a, a.x, a.y, 8)) reveal(q, a, 0.7);
});
defineLater("dawn", () => {
  const night = getNight();
  if (night && now() >= night.until - 0.05) dawnBreaks();
});
definePulse("whiteout_tick", (i, arg) => {
  const [id, x, y] = arg as [number, number, number];
  const p = player(id);
  if (!p) return;
  const at = { x, y }, radius = 7;
  fx("telegraph", at, "#bfe3ff", { scale: radius });
  fx("motes", { x: x + (i % 3 - 1) * 2.5, y: y + ((i + 1) % 3 - 1) * 2.5 }, "#e6f4ff", { scale: 2 });
  for (const q of foesNear(p, x, y, radius)) q.status("chilled", 1, 1, p.id);
});
defineLater("whiteout_end", (arg) => {
  const [id, x, y, power] = arg as [number, number, number, number];
  const p = player(id);
  if (!p) return;
  const at = { x, y };
  for (const q of foesNear(p, x, y, 7)) {
    q.status("frozen", 1, 1.5, p.id);
    q.damage(25 * power, p.id, "cold");
  }
  fx("shockwave", at, "#cfeaff", { scale: 1.6 });
  fx("burst", at, MARA, { scale: 2 });
  sfx("shatter", at);
});

defineKit("nyx", [
  // Q · Dusk Lantern: a sphere of darkness.
  (p) => {
    const id = p.throwProjectile("dusk-lantern", "dusk-lantern");
    if (id === null) return false;
    const list = getClouds();
    list.push({ owner: p.id, id, x: p.x, y: p.y, until: now() + 14 });
    setClouds(list);
    fx("motes", p.position, NYX, { scale: 0.6 });
    sfx("dark", p.position, 0.5);
    return true;
  },
  // E · Whisper Stone: a decoy of steps and shots.
  (p) => {
    if (p.throwProjectile("whisper-stone", "whisper-stone") === null) return false;
    sfx("veil", p.position, 0.3);
    return true;
  },
  // F · Shade Step: into the darkness of hers nearest where she aims, within 25 m.
  (p) => {
    const aim = target(p, 25);
    const into = cloudsOf(p).filter((c) => dist(p.position, c) <= 25).sort((a, b) => dist(a, aim) - dist(b, aim))[0];
    if (!into || !world.isWalkable(into.x, into.y)) return false;
    const from = p.position;
    p.teleport(into.x, into.y);
    fx("blink", from, NYX, { scale: 1.2 });
    fx("blink", into, NYX, { scale: 1.2 });
    sfx("dark", from, 0.6);
    return true;
  },
  // X · Eclipse: night for 12 s; her team sees enemies within 8 m of any of them.
  (p, c) => {
    const hold = 12 * c.duration;
    const night = getNight() ?? { hour: match.hour ?? 12, until: 0 };
    night.until = now() + hold;
    setNight(night);
    match.setTimeOfDay(23.5, 0.02);
    fx("shockwave", p.position, NYX, { scale: 3 });
    fx("burst", p.position, "#2a1a6a", { scale: 2 });
    sfx("dark", p.position);
    pulse("eclipse", Math.ceil(hold * 2), 0.5, p.team);
    later(hold, "dawn");
    return true;
  },
]);
defineInnate("nyx", {
  tick: (p) => {
    const m = memOf(p), hidden = p.crouch > 0.5 && m.still >= 0.5;
    if (hidden && m.veil === 0) { m.veil = -1; saveMem(p, m); p.hide(3, 0.7); fx("blink", p.position, "#1a1040", { scale: 0.5, team: p.team }); }
    else if (!hidden && m.veil === -1) { m.veil = 0; saveMem(p, m); p.hide(null); }
  },
});

// ------------------------------------------------------------------ Mara

defineKit("mara", [
  // Q · Mistwall: smoke.
  (p) => {
    if (p.throwProjectile("smoke", "smoke") === null) return false;
    sfx("gust", p.position, 0.3);
    return true;
  },
  // E · Rime Flask: a sheet of ice.
  (p) => {
    if (p.throwProjectile("rime-flask", "rime-flask") === null) return false;
    fx("motes", p.position, MARA, { scale: 0.5 });
    sfx("frost", p.position, 0.5);
    return true;
  },
  // F · Cold Snap: a cryo grenade.
  (p) => {
    if (p.throwProjectile("freeze-grenade", "freeze-grenade") === null) return false;
    sfx("frost", p.position, 0.4);
    return true;
  },
  // X · Whiteout: a storm 7 m wide; enemies in it are chilled, then frozen solid after 1.5 s.
  (p, c) => {
    const at = target(p, 25);
    sfx("frost", at);
    fx("burst", p.position, MARA, { scale: 1.2 });
    pulse("whiteout_tick", 7, 0.25, [p.id, at.x, at.y]);
    later(1.5, "whiteout_end", [p.id, at.x, at.y, c.power]);
    return true;
  },
]);
defineInnate("mara", {
  hit: (p, q, _damage, source) => { if (source.startsWith("mod-") && q.alive) q.status("chilled", 0.5, 1, p.id); },
});

