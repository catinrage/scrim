/**
 * Hot Potato: knives only, and they hurt nobody. Each team starts with a lit bomb on one of its own; its carrier runs a
 * little faster and hands it on by stabbing an enemy (who cannot hand it straight back). When a fuse runs out the bomb
 * goes off where its carrier stands — a real blast, credited to whoever passed it — and a fresh one is lit on a player
 * of the side with more left standing. A bomb whose carrier fell some other way is lit again the same way.
 */
import { audio, centerPrint, dice, effects, match, math, player, store, tick, world, type Player } from "scrim";
import type { Game, Table } from "./games";

interface Bomb { holder: number; fuse: number; from: number; guard: number; told: number }
const FUSE = 8 * 64, GUARD = 64, BLAST = 3, HASTE = 1.3, WARY = 6;
/** The bombs as kept (read once a tick: the bot director asks after them for every bot; a fresh copy to change). */
let read: { tick: number; bombs: Bomb[] } = { tick: -1, bombs: [] };
const bombs = (): Bomb[] => {
  if (read.tick !== tick()) read = { tick: tick(), bombs: (store.get("bombs") as unknown as Bomb[] | undefined) ?? [] };
  return read.bombs.map(b => ({ ...b }));
};
const save = (b: Bomb[]) => { store.set("bombs", b as never); read = { tick: -1, bombs: [] }; };
const carries = (id: number) => bombs().some(b => b.holder === id);

/** Light a bomb on a random standing player of `team` (or of the side with more standing) who holds none of `lit`. */
function light(t: Table, lit: readonly Bomb[], team?: number): Bomb | null {
  const living = t.living().filter(p => !lit.some(b => b.holder === p.id));
  const count = (k: number) => living.filter(p => p.team === k).length;
  const side = team ?? (count(0) === count(1) ? dice.int(0, 1) : count(0) > count(1) ? 0 : 1);
  const p = dice.pick(living.filter(q => q.team === side)) ?? dice.pick(living);
  return p ? { holder: p.id, fuse: tick() + FUSE, from: -1, guard: 0, told: -1 } : null;
}
function speed(t: Table, p: Player | null, carrying: boolean): void { p?.tune({ speed: t.card.speed * (carrying ? HASTE : 1) }); }

export const hotPotato: Game = {
  start(t) {
    const lit: Bomb[] = [];
    for (const team of [0, 1]) { const b = light(t, lit, team); if (b) lit.push(b); }
    save(lit);
  },
  // A stab passes the bomb (an enemy, holding none, not the one who just passed it); no blade hurts anyone here.
  damage(t, e) {
    if (e.damageType !== "melee") return undefined;
    const all = bombs(), bomb = all.find(b => b.holder === e.attackerId), a = player(e.attackerId), v = player(e.targetId);
    if (bomb && a && v && v.alive && match.enemies(a.team, v.team) && !carries(v.id) && !(bomb.from === v.id && tick() < bomb.guard)) {
      Object.assign(bomb, { holder: v.id, from: a.id, guard: tick() + GUARD });
      save(all); speed(t, a, false); speed(t, v, true);
    }
    return null;
  },
  tick(t) {
    const all = bombs();
    for (const [i, b] of all.entries()) {
      const p = player(b.holder);
      if (!p || !p.alive) { const fresh = light(t, all); if (fresh) all[i] = { ...fresh, fuse: Math.max(fresh.fuse, b.fuse) }; continue; }
      if (tick() >= b.fuse) {
        world.blast(p.x, p.y, BLAST, 250, b.from >= 0 && player(b.from)?.exists ? b.from : -1);
        b.holder = -1; continue;
      }
      if (b.told !== b.holder) {
        b.told = b.holder; speed(t, p, true);
        p.centerPrint("Hot Potato · You have the bomb! Stab someone!");
        audio.play("toggle", { x: p.x, y: p.y, volume: .7 });
      }
      // The fuse ticks louder as it burns down; a spark trail shows who carries it.
      const left = b.fuse - tick();
      effects.emit("sparks", { x: p.x, y: p.y, scale: .6 });
      if (left <= 192 || left % 64 < 16) audio.play("scope", { x: p.x, y: p.y, volume: left <= 192 ? .7 : .4 });
      if (left % 64 < 16) effects.emit("ring", { x: p.x, y: p.y, scale: .5 });
    }
    save(all);
    if (all.some(b => b.holder < 0)) centerPrint("Hot Potato · BOOM");
  },
  // A carrier chases the nearest enemy it may hand to; everyone else keeps away from enemy bombs.
  intent(_t, p, enemies) {
    const all = bombs(), mine = all.find(b => b.holder === p.id);
    if (mine) {
      const prey = enemies.find(q => !carries(q.id) && !(mine.from === q.id && tick() < mine.guard));
      if (!prey) return { fight: false };
      const d = math.hypot(prey.x - p.x, prey.y - p.y);
      return { goal: prey.position, face: prey.position, fire: d < 1.6, fight: false };
    }
    const threat = enemies.find(q => carries(q.id));
    if (threat && math.hypot(threat.x - p.x, threat.y - p.y) < WARY) return { flee: threat.position, face: threat.position, fight: false };
    return { fight: false, face: threat?.position };
  },
  note: () => bombs().filter(b => b.holder >= 0).map(b => `${player(b.holder)?.name ?? "?"} ${Math.max(0, Math.ceil((b.fuse - tick()) / 64))} s`).join(" · "),
};
