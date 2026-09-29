/**
 * The SMGs' looks, models and icons (client/looks/arsenal/smgs*.ts): each
 * model keeps to an item's part budget and reaches from its anchors' butt to
 * their muzzle, its hands and effects' anchors on the gun, its magazine
 * hidden while it is out and its action sliding by the anchors' travel, lying
 * on its side on the floor; each look fits its gun (a rifle's hold, a
 * magazine reload, brass; the MP5-SD's small flash, no light and faint
 * tracer); no two voices, models or icons alike, and every icon inside the
 * kill feed's frame.
 */
import { describe, expect, test } from "bun:test";
import { ICONS, lookOf, type ItemLook } from "../src/client/looks";
import { SMGS_ICONS, SMGS_LOOKS } from "../src/client/looks/arsenal/smgs";
import { SMGS_MODELS } from "../src/client/looks/arsenal/smgs-models";
import { MATERIALS, MODELS } from "../src/client/looks/models";
import type { ModelDef } from "../src/client/looks/model-types";
import { ITEM_PARTS, modelBounds, packAtlas } from "../src/render/model-atlas";
import { magReload } from "../src/client/rig/reloads";
import { SMGS } from "../src/sim/content/arsenal/smgs";
import { giveFamilies } from "../src/ui/give-picker";
import { iconOf } from "../src/client/looks";

const IDS = SMGS.map((d) => d.id);
const model = (id: string): ModelDef => MODELS.get(id);
const look = (id: string): ItemLook => lookOf(id)!;

/** The parts' extent along x at rest (what an action slides back is counted where it rests). */
function span(m: ModelDef): { back: number; front: number } {
  return { back: Math.min(...m.parts.map((p) => p.at.x - p.len)), front: Math.max(...m.parts.map((p) => p.at.x + p.len)) };
}

describe("the SMGs' models", () => {
  test("one per gun, in the gun's order, each its look's, within an item's part budget, packed into the atlas", () => {
    expect(SMGS_MODELS.map((m) => m.id)).toEqual(IDS);
    expect(SMGS_LOOKS.map((l) => l.model)).toEqual(IDS);
    for (const m of SMGS_MODELS) {
      expect(MODELS.get(m.id)).toBe(m);
      expect({ id: m.id, parts: m.parts.length <= ITEM_PARTS }).toEqual({ id: m.id, parts: true });
      for (const p of m.parts) expect({ id: m.id, mat: MATERIALS.has(p.mat) }).toEqual({ id: m.id, mat: true });
    }
    expect(() => packAtlas(SMGS_MODELS, MATERIALS.all)).not.toThrow();
  });

  test("reach from the anchors' butt to their muzzle (within 1.5 cm), shorter than the Carbine, the MAC-10 the shortest", () => {
    for (const m of SMGS_MODELS) {
      const g = m.anchors!;
      const { back, front } = span(m);
      expect({ id: m.id, muzzle: Math.abs(front - g.muzzle) < 0.015, butt: Math.abs(back - g.butt) < 0.015 }).toEqual({ id: m.id, muzzle: true, butt: true });
      expect(g.muzzle - g.butt).toBeLessThan(model("carbine").anchors!.muzzle - model("carbine").anchors!.butt);
    }
    const length = (id: string) => model(id).anchors!.muzzle - model(id).anchors!.butt;
    for (const id of IDS.filter((x) => x !== "mac10")) expect(length("mac10")).toBeLessThan(length(id));
  });

  test("the hands and the effects' anchors sit on the gun: support, port, magazine well and handle inside its bounds", () => {
    for (const m of SMGS_MODELS) {
      const g = m.anchors!;
      const b = modelBounds(m);
      const pad = 0.02;
      for (const [what, p] of [["support", g.support!], ["port", g.port], ["magWell", g.magWell], ["handle", g.handle]] as const) {
        const inside = p.x >= b.min[0] - pad && p.x <= b.max[0] + pad && p.y >= b.min[1] - pad && p.y <= b.max[1] + pad && p.z >= b.min[2] - pad && p.z <= b.max[2] + pad;
        expect({ id: m.id, what, inside }).toEqual({ id: m.id, what, inside: true });
      }
      // The off hand holds it ahead of the firing hand; the bore sits over the grip.
      expect(g.support!.x).toBeGreaterThan(0.05);
      expect(g.bore).toBeGreaterThan(0.02);
      expect(g.bore).toBeLessThan(0.06);
    }
  });

  test("the magazine hides while it is out, the action slides by the anchors' travel, the gun lies on its side", () => {
    for (const m of SMGS_MODELS) {
      expect({ id: m.id, mag: m.parts.some((p) => p.anim === "mag") }).toEqual({ id: m.id, mag: true });
      for (const p of m.parts.filter((q) => q.anim === "action")) expect(p.travel).toBeCloseTo(m.anchors!.travel, 9);
      expect(m.rest!.roll).toBeCloseTo(Math.PI / 2, 9);
      expect(m.held!.len).toBeGreaterThan(0);
    }
  });

  test("what makes each one itself is there: the P90's magazine on top, the Bizon's helix under the barrel, the MP5-SD's fat can", () => {
    const top = (id: string) => Math.max(...model(id).parts.filter((p) => p.anim === "mag").map((p) => p.at.z));
    const bore = (id: string) => model(id).anchors!.bore;
    // The P90's magazine rides over its bore; every other one hangs under it.
    expect(top("p90")).toBeGreaterThan(bore("p90"));
    for (const id of IDS.filter((x) => x !== "p90")) expect(top(id)).toBeLessThan(bore(id));
    // The Bizon's magazine is a ribbed cylinder under the barrel, reaching most of the way to the muzzle, wider than the receiver.
    const helix = model("bizon").parts.find((p) => p.anim === "mag" && p.shape === "tube")!;
    expect(helix.detail).toBe("ribs");
    expect(helix.at.x + helix.len).toBeGreaterThan(model("bizon").anchors!.muzzle * 0.85);
    expect(helix.w0).toBeGreaterThan(0.02);
    // The MP5-SD's suppressor: tubes over a quarter of its length, twice the width of a barrel.
    const can = model("mp5sd").parts.filter((p) => p.shape === "tube" && p.w0 > 0.02 && p.at.x > 0.15);
    expect(can.reduce((n, p) => n + 2 * p.len, 0)).toBeGreaterThan(0.25);
  });
});

describe("the SMGs' looks", () => {
  test("held and reloaded like rifles, brass flies, the charging handle ends the reload", () => {
    for (const id of IDS) {
      const l = look(id);
      expect({ id, hold: l.hold, reload: l.reload, casing: l.sound.casing, bolt: l.sound.reload?.bolt, draw: l.sound.draw }).toEqual({ id, hold: "rifle", reload: "mag-rifle", casing: "brass", bolt: "handle", draw: "rifle" });
      expect(l.gun!.casing).not.toBeNull();
      expect(l.gun!.mag).not.toBeNull();
    }
  });

  test("the MP5-SD's suppressor: the suppressed style, the smallest flash, no light, the faintest tracer, the quietest shot", () => {
    const sd = look("mp5sd");
    expect(sd.fire).toBe("suppressed");
    expect(sd.gun!.light).toBe(0);
    for (const id of IDS.filter((x) => x !== "mp5sd")) expect(look(id).fire).toBe("gun");
    for (const id of IDS.filter((x) => x !== "mp5sd")) {
      const g = look(id).gun!;
      expect(sd.gun!.flash).toBeLessThan(g.flash / 2);
      expect(sd.gun!.light).toBeLessThan(g.light / 5);
      expect(sd.gun!.tracer).toBeLessThan(g.tracer);
      const v = look(id).sound.shot!;
      const w = sd.sound.shot!;
      expect(w.body.gain).toBeLessThan(v.body.gain / 2);
      expect(w.crack.gain).toBeLessThan(v.crack.gain / 2);
    }
  });

  test("a 4.6 or 5.7 case is slim and long, a .45's fat: casings follow the round", () => {
    const casing = (id: string) => look(id).gun!.casing!;
    for (const pdw of ["mp7", "p90"]) for (const fat of ["mac10", "ump45"]) {
      expect(casing(pdw).width).toBeLessThan(casing(fat).width);
      expect(casing(pdw).stretch).toBeGreaterThan(casing(fat).stretch);
    }
  });

  test("no two voices alike; the UMP-45's is the deepest, the MP7's the brightest body, the MAC-10's the shortest of the loud ones", () => {
    const voices = IDS.map((id) => JSON.stringify(look(id).sound.shot));
    expect(new Set(voices).size).toBe(IDS.length);
    const shot = (id: string) => look(id).sound.shot!;
    for (const id of IDS.filter((x) => x !== "ump45")) expect(shot("ump45").thump.f1).toBeLessThan(shot(id).thump.f1);
    for (const id of IDS.filter((x) => x !== "mp7")) expect(shot("mp7").body.freq).toBeGreaterThan(shot(id).body.freq);
    for (const id of IDS.filter((x) => x !== "mac10" && x !== "mp5sd")) expect(shot("mac10").body.decay).toBeLessThan(shot(id).body.decay);
  });
});

describe("the SMGs' reloads", () => {
  /** Where the off hand is (gun frame, when it is on the gun) at fraction u of the reload: the key it is at or leaving. */
  function offHand(id: string, u: number): { frame: string; z: number } {
    const blend = magReload(look(id), u)!.left!;
    const ref = blend.k < 0.5 ? blend.a : blend.b;
    return { frame: ref.frame, z: ref.p.z };
  }

  test("the P90's magazine comes off its top and goes back on from above; every other one drops out below", () => {
    for (const id of IDS) {
      const g = model(id).anchors!;
      // Out (0.2 of the reload) and on its way back in (0.58): over the bore for the P90, under it for the rest.
      for (const u of [0.2, 0.58]) {
        const hand = offHand(id, u);
        expect(hand.frame).toBe("gun");
        expect({ id, u, above: hand.z > g.bore }).toEqual({ id, u, above: id === "p90" });
      }
    }
  });
});

describe("the SMGs' icons", () => {
  /** Every number in a path, as x, y pairs where the command takes absolute points (a rough bound check). */
  function extent(path: string): { minX: number; maxX: number; minY: number; maxY: number } {
    const nums = [...path.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
    // Relative boxes (h/v) and absolute points mix; the absolute M/L/H/V/Q coordinates are what bound it: take the absolute ones.
    const abs: number[][] = [];
    for (const m of path.matchAll(/([MLQHVA])([^MLQHVAZhvz]*)/g)) {
      const v = [...m[2]!.matchAll(/-?\d+(?:\.\d+)?/g)].map((x) => Number(x[0]));
      if (m[1] === "M" || m[1] === "L" || m[1] === "Q") for (let i = 0; i + 1 < v.length; i += 2) abs.push([v[i]!, v[i + 1]!]);
      if (m[1] === "H") for (const x of v) abs.push([x, NaN]);
      if (m[1] === "V") for (const y of v) abs.push([NaN, y]);
    }
    const xs = abs.map((p) => p[0]!).filter((x) => !Number.isNaN(x));
    const ys = abs.map((p) => p[1]!).filter((y) => !Number.isNaN(y));
    expect(nums.length).toBeGreaterThan(0);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  }

  test("one per gun, named by its look, registered, inside the 64 × 20 frame, no two alike", () => {
    expect(SMGS_ICONS.map((i) => i.id)).toEqual(IDS);
    for (const id of IDS) {
      expect(look(id).icon).toBe(id);
      expect(ICONS.get(id).path.length).toBeGreaterThan(50);
      const e = extent(ICONS.get(id).path);
      expect({ id, inside: e.minX >= 0 && e.maxX <= 64 && e.minY >= 0 && e.maxY <= 20 }).toEqual({ id, inside: true });
    }
    expect(new Set(SMGS_ICONS.map((i) => i.path)).size).toBe(IDS.length);
  });
});

describe("the sandbox's Give picker", () => {
  test("lists the seven with the SMGs, in the arsenal's order, each by its name and icon", () => {
    const smgs = giveFamilies().find((f) => f.label === "SMGs")!;
    expect(smgs.items).toEqual(SMGS.map((d) => ({ id: d.id, name: d.name, icon: iconOf(d.id) })));
  });
});
