/**
 * Health as the screen shows it (presentation only: the sim stays
 * authoritative). A blow counts when its tracer arrives (client/tracer.ts), so
 * the HUD's health and armour, a name tag's bar, the low-HP drain and "down"
 * change when the round lands, with the flinch, the blood and the hurt sound,
 * not on the sim's instant bullet. Until then the damage is "in flight": the
 * shown health is the sim's plus what is still on its way, and a soldier whose
 * killing round is in flight still shows alive.
 */
import type { Emitter } from "../core/events";
import type { SimEventMap } from "../sim/events";
import { MAX_HP } from "../sim/types";
import { TracerClock } from "./tracer";

/** What a view needs of a soldier's health. */
export interface VitalsOf {
  id: number;
  hp: number;
  armour: number;
  alive: boolean;
}

/** Health, armour and life as shown: the sim's own (no blow in flight) or ShownVitals'. */
export interface VitalsView {
  hp(s: VitalsOf): number;
  armour(s: VitalsOf): number;
  alive(s: VitalsOf): boolean;
}

/** The sim's numbers as they are (tests, tools, a view without a clock). */
export const SIM_VITALS: VitalsView = {
  hp: (s) => s.hp,
  armour: (s) => s.armour,
  alive: (s) => s.alive,
};

interface InFlight {
  hp: number;
  armour: number;
  /** Killing rounds on their way (one, but a shotgun's pellets each carry a hit). */
  deaths: number;
}

export class ShownVitals implements VitalsView {
  private readonly clock: TracerClock;
  private readonly owed = new Map<number, InFlight>();
  /** Each soldier's health in the sim as last seen (a killing blow's damage may be more than it had). */
  private readonly known = new Map<number, number>();

  /** `now`: the sim's clock (seconds) when an event arrives. */
  constructor(now: () => number) {
    this.clock = new TracerClock(now);
  }

  /** Follow the sim's events; returns the unsubscribe. */
  follow(events: Emitter<SimEventMap>): () => void {
    const offs = [
      this.clock.follow(events),
      events.on("hit", (e) => {
        if (e.targetKind !== "soldier") return;
        const before = this.known.get(e.targetId) ?? Math.min(MAX_HP, e.hpLeft + e.damage);
        this.known.set(e.targetId, e.hpLeft);
        const hp = Math.max(0, Math.min(e.damage, before - e.hpLeft));
        const armour = e.armourDamage;
        if (hp <= 0 && armour <= 0) return;
        const f = this.entry(e.targetId);
        f.hp += hp;
        f.armour += armour;
        this.clock.when(key(e.targetId), e.attackerId, e.source, e.x, e.y, () => {
          f.hp -= hp;
          f.armour -= armour;
          this.tidy(e.targetId, f);
        });
      }),
      events.on("death", (e) => {
        if (e.victimKind !== "soldier") return;
        const f = this.entry(e.victimId);
        f.deaths++;
        this.clock.when(key(e.victimId), e.killerId, e.source, e.x, e.y, () => {
          f.deaths--;
          this.tidy(e.victimId, f);
        });
      }),
      // Back on its feet (or gone): nothing it was owed still shows.
      events.on("spawn", (e) => this.forget(e.soldierId)),
      events.on("leave", (e) => this.forget(e.soldierId)),
      events.on("reset", () => {
        this.owed.clear();
        this.known.clear();
      }),
    ];
    return () => offs.forEach((off) => off());
  }

  /**
   * Count the blows whose tracers have arrived by `time` (the render clock,
   * game seconds), and note the sim's health of `soldiers` (a sandbox tool may
   * set it without an event).
   */
  update(time: number, soldiers: Iterable<VitalsOf> = []): void {
    this.clock.update(time);
    for (const s of soldiers) this.known.set(s.id, s.hp);
  }

  hp(s: VitalsOf): number {
    const f = this.owed.get(s.id);
    return f ? s.hp + f.hp : s.hp;
  }

  armour(s: VitalsOf): number {
    const f = this.owed.get(s.id);
    return f ? s.armour + f.armour : s.armour;
  }

  alive(s: VitalsOf): boolean {
    return s.alive || (this.owed.get(s.id)?.deaths ?? 0) > 0;
  }

  /** Is a blow on soldier `id` still in flight? */
  pending(id: number): boolean {
    return this.owed.has(id);
  }

  private entry(id: number): InFlight {
    let f = this.owed.get(id);
    if (!f) this.owed.set(id, (f = { hp: 0, armour: 0, deaths: 0 }));
    return f;
  }

  private tidy(id: number, f: InFlight): void {
    if (f.deaths <= 0 && f.hp <= 1e-6 && f.armour <= 1e-6 && !this.clock.pending(key(id)) && this.owed.get(id) === f) this.owed.delete(id);
  }

  private forget(id: number): void {
    this.clock.cancel(key(id));
    this.owed.delete(id);
    this.known.delete(id);
  }
}

const key = (id: number): string => `v${id}`;
