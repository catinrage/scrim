/**
 * The pistols' looks (client/looks/arsenal/pistols*.ts): their models fit
 * their anchors (the muzzle at the front, the butt at the back, what moves
 * moving by the anchors' travel, the magazine or the cylinder hiding in a
 * reload), keep to an item's part budget, lie on their side, and are each
 * their own; their looks' flashes, kicks and voices order as the guns do (a
 * suppressed shot the smallest and quietest, the magnums the biggest); their
 * icons draw.
 */
import { describe, expect, test } from "bun:test";
import { anchorsOf, ICONS, lookOf } from "../src/client/looks";
import { PISTOLS_MODELS } from "../src/client/looks/arsenal/pistols-models";
import { MATERIALS, MODELS } from "../src/client/looks/models";
import { modelBounds, packAtlas } from "../src/render/model-atlas";
import { PISTOLS } from "../src/sim/content/arsenal/pistols";

const shotLevel = (id: string, mode?: number): number => {
  const v = lookOf(id, mode)!.sound.shot!;
  return v.body.gain + v.thump.gain + v.crack.gain;
};

describe("the pistols' models", () => {
  test("one per pistol (and the USP-S without its can), in the atlas, each its own shape", () => {
    expect(PISTOLS_MODELS.map((m) => m.id)).toEqual(["glock-18", "usp-s", "usp-s-bare", "p2000", "p250", "five-seven", "tec-9", "cz75-auto", "deagle", "r8-revolver"]);
    for (const m of PISTOLS_MODELS) expect(MODELS.get(m.id)).toBe(m);
    for (const d of PISTOLS) expect(lookOf(d.id)!.model).toBe(d.id);
    const shapes = new Set(PISTOLS_MODELS.map((m) => JSON.stringify(m.parts)));
    expect(shapes.size).toBe(PISTOLS_MODELS.length);
  });

  test("fit their anchors: the muzzle at the front, the butt at the body's back (within 1.5 cm), the bore over the grip", () => {
    for (const m of PISTOLS_MODELS) {
      const g = m.anchors!;
      const front = Math.max(...m.parts.map((p) => p.at.x + p.len));
      // The body's back: its unturned parts' above the grip (a raked grip's foot reaches further back, below the butt).
      const back = Math.min(...m.parts.filter((p) => !p.turn && p.at.z > 0).map((p) => p.at.x - p.len));
      expect({ id: m.id, front: Math.abs(front - g.muzzle) < 0.015, back: Math.abs(back - g.butt) < 0.015 }).toEqual({ id: m.id, front: true, back: true });
      expect({ id: m.id, bore: g.bore > 0.03 && g.bore < 0.06, support: g.support !== null }).toEqual({ id: m.id, bore: true, support: true });
      // A pistol: 15–40 cm long (the USP-S with its can the longest).
      const b = modelBounds(m);
      expect({ id: m.id, long: front - back > 0.15 && front - back < 0.4 }).toEqual({ id: m.id, long: true });
      expect(b.max[0]).toBeGreaterThanOrEqual(front);
    }
  });

  test("what moves moves by the anchors' travel; the magazine hides while it is out, a revolver's cylinder swings out", () => {
    for (const m of PISTOLS_MODELS) {
      const g = m.anchors!;
      for (const p of m.parts.filter((q) => q.anim === "action")) expect({ id: m.id, travel: p.travel }).toEqual({ id: m.id, travel: g.travel });
      expect({ id: m.id, mag: m.parts.some((p) => p.anim === "mag" || p.anim === "crane") }).toEqual({ id: m.id, mag: true });
      expect({ id: m.id, held: (m.held?.len ?? 0) > 0 }).toEqual({ id: m.id, held: true });
    }
    // The R8's hammer rides the action channel (drawn back by its charge); its cylinder and flutes swing out on the
    // crane in a reload (a quarter turn, to the left of the frame), never hidden.
    const r8 = MODELS.get("r8-revolver");
    expect(r8.parts.filter((p) => p.anim === "action").length).toBeGreaterThanOrEqual(2);
    expect(r8.parts.filter((p) => p.anim === "mag")).toEqual([]);
    expect(r8.parts.filter((p) => p.anim === "crane").map((p) => [p.shape, p.travel])).toEqual([
      ["tube", Math.PI / 2],
      ["cluster", Math.PI / 2],
    ]);
    expect(r8.crane).toBeDefined();
  });

  test("keep to an item's part budget, lie on their side, and pack", () => {
    for (const m of PISTOLS_MODELS) {
      expect({ id: m.id, parts: m.parts.length <= 32 }).toEqual({ id: m.id, parts: true });
      expect(m.rest!.roll).toBeCloseTo(Math.PI / 2, 9);
      for (const p of m.parts) expect({ id: m.id, mat: MATERIALS.has(p.mat) }).toEqual({ id: m.id, mat: true });
    }
    expect(() => packAtlas(PISTOLS_MODELS, MATERIALS.all)).not.toThrow();
  });

  test("the USP-S's two models differ only by the can: the same grips, the muzzle at the can's end or the barrel's", () => {
    const can = anchorsOf("usp-s")!;
    const bare = anchorsOf("usp-s-bare")!;
    expect({ ...can, muzzle: 0 }).toEqual({ ...bare, muzzle: 0 });
    expect(can.muzzle - bare.muzzle).toBeGreaterThan(0.14);
  });
});

describe("the pistols' looks", () => {
  test("flashes and kicks order as the guns do: the can's the smallest, the magnums' the biggest", () => {
    const flash = (id: string, mode?: number) => lookOf(id, mode)!.gun!.flash;
    const kick = (id: string) => lookOf(id)!.gun!.kick;
    for (const d of PISTOLS) {
      expect(flash("usp-s")).toBeLessThan(flash(d.id, d.id === "usp-s" ? 1 : undefined));
      if (d.id !== "deagle" && d.id !== "r8-revolver") expect(kick(d.id)).toBeLessThan(kick("deagle"));
    }
    expect(lookOf("usp-s")!.gun!.light).toBe(0);
    expect(flash("r8-revolver")).toBeGreaterThan(flash("glock-18"));
  });

  test("voices: each gun its own, the suppressed one the quietest, the magnums the loudest", () => {
    const voices = new Set(PISTOLS.map((d) => JSON.stringify(lookOf(d.id)!.sound.shot)));
    expect(voices.size).toBe(PISTOLS.length);
    for (const d of PISTOLS) {
      expect(shotLevel("usp-s")).toBeLessThanOrEqual(shotLevel(d.id));
      if (d.id !== "deagle" && d.id !== "r8-revolver") expect(shotLevel(d.id)).toBeLessThan(shotLevel("deagle"));
    }
    expect(shotLevel("usp-s", 1)).toBeGreaterThan(shotLevel("usp-s") * 2);
  });

  test("brass for all but the R8, whose empties fall out of its cylinder in a reload", () => {
    for (const d of PISTOLS) {
      const l = lookOf(d.id)!;
      const revolver = d.tags.includes("revolver");
      expect({ id: d.id, casing: l.gun!.casing !== null, sound: l.sound.casing, dump: l.gun!.dump?.count ?? 0 }).toEqual({ id: d.id, casing: !revolver, sound: revolver ? "none" : "brass", dump: revolver ? d.ammo!.magazine : 0 });
    }
    expect(lookOf("r8-revolver")!.reload).toBe("cylinder");
  });

  test("the mechanics sound: the R8's hammer, the Glock's selector, the USP-S's thread", () => {
    expect([lookOf("r8-revolver")!.sound.charge, lookOf("glock-18")!.sound.toggle, lookOf("usp-s")!.sound.toggle]).toEqual(["hammer", "selector", "suppressor"]);
    expect(lookOf("usp-s")!.toggle).toBe("suppressor");
  });

  test("each pistol has its own kill-feed icon: a closed path in the 64 × 20 frame", () => {
    const paths = new Set<string>();
    for (const d of PISTOLS) {
      const icon = ICONS.get(lookOf(d.id)!.icon);
      paths.add(icon.path);
      const numbers = [...icon.path.matchAll(/-?\d+(\.\d+)?/g)].map((m) => Number(m[0]));
      expect({ id: d.id, finite: numbers.every(Number.isFinite), closed: icon.path.includes("Z") || icon.path.includes("z") }).toEqual({ id: d.id, finite: true, closed: true });
    }
    expect(paths.size).toBe(PISTOLS.length);
  });
});
