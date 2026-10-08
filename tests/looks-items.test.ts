/**
 * The item looks (docs/design/foundation.md §3.10, §6 "Content lint"; work
 * package P7a): every item has a look and every look an item; what a look
 * names resolves (its icon, its model's anchors); its styles fit its item's
 * definition (a gun shoots and a shotgun fires pellets, a magazine is
 * swapped and a tube loaded shell by shell, a thrown one is a grenade); its
 * numbers are finite; the registries are frozen and refuse a duplicate.
 */
import { describe, expect, test } from "bun:test";
import { ITEMS } from "../src/sim/content";
import { TEST_PREFIX } from "../src/sim/registry";
import type { ItemDef } from "../src/sim/items/types";
import { reloadOf } from "../src/sim/items/reload";
import { anchorsOf, FIRE_STYLES, ICONS, ITEM_LOOKS, lookOf, WORLD_ICON, type ItemLook } from "../src/client/looks";

const real = <T extends { id: string }>(list: readonly T[]): T[] => list.filter((d) => !d.id.startsWith(TEST_PREFIX));
const looks = (): ItemLook[] => real(ITEM_LOOKS.all);

/** Every number in a value (deep). */
function numbers(v: unknown, out: number[] = []): number[] {
  if (typeof v === "number") out.push(v);
  else if (Array.isArray(v)) for (const x of v) numbers(x, out);
  else if (v && typeof v === "object") for (const x of Object.values(v)) numbers(x, out);
  return out;
}

/** The fire styles an item's Fire calls for: a silenced gun's (by its tags or its first mode's) may be through a can. */
function fireStylesFor(def: ItemDef): string[] {
  const fire = def.fire;
  if (fire?.kind === "hitscan") {
    if (fire.pellets > 1) return ["shotgun"];
    const silenced = def.tags.includes("silenced") || (def.modes?.[0]?.tags.includes("silenced") ?? false);
    // A gun that must spin up (the M134) fires a stream; so does one whose rounds leave twenty a second and more,
    // in a burst or without end (a rotary gun on a mount: the Interceptor's).
    if (fire.trigger.needsSpin || (fire.trigger.burst?.rpm ?? fire.trigger.rpm) >= 1200) return ["gun", "minigun"];
    return silenced ? ["gun", "suppressed"] : ["gun"];
  }
  // A launcher: its bolts' energy (the portal gun), or a round leaving it with a flash (a rocket, a 40 mm round), or a
  // taser's probes on their wires.
  if (fire?.kind === "projectile") return ["energy", "projectile", "taser"];
  // A blade that runs (a chainsaw's pulses) cuts as a saw; a shield (its bash) shoves.
  if (fire?.kind === "melee" && fire.pulse !== undefined) return ["saw"];
  // A blunt one (a baton: tagged so) swings and strikes as a club.
  if (fire?.kind === "melee" && def.tags.includes("blunt")) return ["club"];
  if (!fire && def.shield) return ["shield"];
  // A blade that is thrown on Fire and stabs on Alt (a rift dagger) swings and strikes as a blade.
  if (fire?.kind === "throw" && def.alt?.kind === "melee") return ["thrown-blade"];
  return [fire?.kind ?? "none"];
}

/** The reload styles an item's ReloadDef can be dressed in. */
function reloadStylesFor(def: ItemDef): string[] {
  const kind = reloadOf(def).kind;
  if (kind === "mag") return ["mag-rifle", "mag-pistol", "bolt-right", "cylinder", "belt-box", "muzzle", "refuel", "cartridge"];
  if (kind === "shell") return ["shell-tube"];
  return ["none"];
}

describe("the item looks", () => {
  test("every item has a look, every look dresses an item, in the items' order", () => {
    expect(looks().map((l) => l.id)).toEqual(real(ITEMS.all).map((d) => d.id));
  });

  test("what a look names resolves: its icon, its model's anchors", () => {
    for (const l of looks()) {
      expect({ id: l.id, icon: ICONS.find(l.icon) !== undefined }).toEqual({ id: l.id, icon: true });
      expect({ id: l.id, anchors: anchorsOf(l.model) !== undefined }).toEqual({ id: l.id, anchors: true });
    }
    expect(ICONS.get(WORLD_ICON).path.length).toBeGreaterThan(0);
  });

  test("a look's styles fit its item: fire, reload, cycle; a gun shoots, a throw flies", () => {
    for (const l of looks()) {
      const def = ITEMS.get(l.id);
      expect({ id: l.id, fire: fireStylesFor(def).includes(l.fire) }).toEqual({ id: l.id, fire: true });
      expect({ id: l.id, reload: reloadStylesFor(def).includes(l.reload) }).toEqual({ id: l.id, reload: true });
      const hitscan = def.fire?.kind === "hitscan";
      // A gun has its shots' look and voice (a spinning gun's stream: its loops), and its casings land after it; nothing else has them.
      expect({ id: l.id, gun: l.gun !== undefined, voice: l.sound.shot !== undefined || l.sound.spin !== undefined }).toEqual({ id: l.id, gun: hitscan, voice: hitscan });
      if (l.sound.casing && l.sound.casing !== "none") expect({ id: l.id, casingDelay: l.sound.casingDelay !== undefined }).toEqual({ id: l.id, casingDelay: true });
      // A throw is drawn as a grenade in flight and bounces as one.
      const thrown = def.fire?.kind === "throw";
      expect({ id: l.id, grenade: l.grenade !== undefined, bounce: l.sound.bounce !== undefined }).toEqual({ id: l.id, grenade: thrown, bounce: thrown });
      // The action the rig works after a shot is the one heard, when it is heard.
      expect({ id: l.id, cycle: l.sound.cycle ?? null, delay: l.sound.cycleDelay !== undefined }).toEqual({ id: l.id, cycle: l.cycle ?? null, delay: l.cycle !== undefined });
      expect(FIRE_STYLES[l.fire]).toBeDefined();
    }
  });

  test("a look's modes dress modes its item has; a mode's model resolves, its style fits (a can on or off)", () => {
    for (const l of looks()) {
      const def = ITEMS.get(l.id);
      for (const m of l.modes ?? []) {
        const mode = def.modes?.find((x) => x.id === m.mode);
        expect({ id: l.id, mode: m.mode, known: mode !== undefined }).toEqual({ id: l.id, mode: m.mode, known: true });
        if (m.model !== undefined) expect({ id: l.id, mode: m.mode, anchors: anchorsOf(m.model) !== undefined }).toEqual({ id: l.id, mode: m.mode, anchors: true });
        // A mode through a can may look suppressed; one without, as a gun.
        if (m.fire !== undefined) expect({ id: l.id, mode: m.mode, fire: m.fire === "gun" || mode!.tags.includes("silenced") }).toEqual({ id: l.id, mode: m.mode, fire: true });
        // Asked for in that mode, the look is the item's with the mode's changes.
        const index = def.modes!.indexOf(mode!);
        const shown = lookOf(l.id, index)!;
        expect({ id: l.id, model: shown.model, fire: shown.fire }).toEqual({ id: l.id, model: m.model ?? l.model, fire: m.fire ?? l.fire });
        if (m.shot) expect(shown.sound.shot).toEqual(m.shot);
      }
      // In its first mode (or any mode without a look of its own) an item looks as it does.
      if (def.modes) expect(lookOf(l.id, 0)!.model).toBe(l.modes?.find((m) => m.mode === def.modes![0]!.id)?.model ?? l.model);
    }
  });

  test("numbers are finite, sizes and delays positive", () => {
    for (const l of looks()) {
      for (const n of numbers(l)) expect({ id: l.id, finite: Number.isFinite(n) }).toEqual({ id: l.id, finite: true });
      if (l.gun) for (const n of [l.gun.flash, l.gun.reach, l.gun.tracer]) expect(n).toBeGreaterThan(0);
      if (l.grenade) for (const n of [l.grenade.half, l.grenade.radius, l.grenade.ring]) expect(n).toBeGreaterThan(0);
      for (const n of [l.sound.casingDelay, l.sound.cycleDelay]) if (n !== undefined) expect(n).toBeGreaterThan(0);
    }
  });

  test("the registries are frozen, refuse a duplicate, and take test-only looks", () => {
    const carbine = lookOf("carbine")!;
    expect(Object.isFrozen(carbine) && Object.isFrozen(carbine.gun!.splash)).toBe(true);
    expect(() => ITEM_LOOKS.add({ ...carbine })).toThrow(/Duplicate/);
    expect(() => ICONS.add({ id: WORLD_ICON, path: "M0 0" })).toThrow(/Duplicate/);
    expect(lookOf("no-such-item")).toBeUndefined();
    expect(lookOf(null)).toBeUndefined();
  });
});
