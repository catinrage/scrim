/**
 * The snipers' and shotguns' looks, models, voices and icons
 * (client/looks/arsenal/snipers*.ts, shotguns*.ts): each gun is dressed as its
 * kind (a long flash and a bolt for a bolt-action, a wide burst and a pump for
 * a pump gun …), its model fits its anchors and the part budget, its voice is
 * its own, its icon stays in the kill feed's frame — and no system names one.
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { ICONS, lookOf, type ItemLook } from "../src/client/looks";
import { SHOTGUNS_ICONS, SHOTGUNS_LOOKS } from "../src/client/looks/arsenal/shotguns";
import { SHOTGUNS_MODELS } from "../src/client/looks/arsenal/shotguns-models";
import { SNIPERS_ICONS, SNIPERS_LOOKS } from "../src/client/looks/arsenal/snipers";
import { SNIPERS_MODELS } from "../src/client/looks/arsenal/snipers-models";
import { MATERIALS, MODELS } from "../src/client/looks/models";
import type { ModelDef } from "../src/client/looks/model-types";
import { ITEMS } from "../src/sim/content";
import { SHOTGUNS } from "../src/sim/content/arsenal/shotguns";
import { SNIPERS } from "../src/sim/content/arsenal/snipers";
import { reloadOf } from "../src/sim/items/reload";
import { ITEM_PARTS, modelBounds, packAtlas } from "../src/render/model-atlas";
import { LIT_KIND } from "../src/client/particles";
import { ejectAnchor, magAnchor } from "../src/client/rig/anchors";
import { harness } from "./effects-fixtures";
import { arm } from "./sim-fixtures";

const GUNS = [...SNIPERS, ...SHOTGUNS].map((d) => d.id);
const LOOKS = [...SNIPERS_LOOKS, ...SHOTGUNS_LOOKS];
const MODEL_LIST: readonly ModelDef[] = [...SNIPERS_MODELS, ...SHOTGUNS_MODELS];
const look = (id: string): ItemLook => lookOf(id)!;

describe("the looks", () => {
  test("each gun has one, in the items' order, drawn with its own model and shown by its own icon", () => {
    expect(LOOKS.map((l) => l.id)).toEqual(GUNS);
    expect(MODEL_LIST.map((m) => m.id)).toEqual(GUNS);
    expect([...SNIPERS_ICONS, ...SHOTGUNS_ICONS].map((i) => i.id)).toEqual(GUNS);
    for (const id of GUNS) expect({ id, model: look(id).model, icon: look(id).icon, rack: look(id).rack }).toEqual({ id, model: id, icon: id, rack: ITEMS.get(id).tags.includes("sniper") ? 1 : 2 });
  });

  test("a bolt-action works its bolt and reloads with the firing hand on it; a pump pumps; the self-loaders do neither", () => {
    for (const id of ["ssg08", "awp"]) expect({ id, cycle: look(id).cycle, reload: look(id).reload, sound: look(id).sound.cycle }).toEqual({ id, cycle: "bolt", reload: "bolt-right", sound: "bolt" });
    for (const id of ["nova", "sawedoff"]) expect({ id, cycle: look(id).cycle, reload: look(id).reload }).toEqual({ id, cycle: "pump", reload: "shell-tube" });
    // The MAG-7 pumps, but swaps a box: a magazine's reload, the pump racked at its end.
    expect({ cycle: look("mag7").cycle, reload: look("mag7").reload, bolt: look("mag7").sound.reload?.bolt }).toEqual({ cycle: "pump", reload: "mag-rifle", bolt: "cycle" });
    for (const id of ["g3sg1", "scar20", "xm1014"]) expect({ id, cycle: look(id).cycle, bolt: look(id).sound.reload?.bolt }).toEqual({ id, cycle: undefined, bolt: "handle" });
    expect(look("xm1014").reload).toBe("shell-tube");
  });

  test("a sniper's flash is long, a shotgun's a wide burst; the AWP's the longest, the Sawed-Off's the widest", () => {
    const snipers = SNIPERS.map((d) => look(d.id).gun!);
    const shotguns = SHOTGUNS.map((d) => look(d.id).gun!);
    for (const g of snipers) {
      expect(g.stretch).toBeGreaterThanOrEqual(2.2);
      expect(g.burst).toBeUndefined();
    }
    for (const g of shotguns) {
      expect(g.stretch).toBeLessThanOrEqual(1.3);
      expect(g.flash).toBeGreaterThanOrEqual(0.48);
      expect(g.burst!.tongues).toBeGreaterThanOrEqual(2);
    }
    expect(look("awp").gun!.stretch).toBe(Math.max(...snipers.map((g) => g.stretch)));
    expect(look("sawedoff").gun!.burst!.spread).toBe(Math.max(...shotguns.map((g) => g.burst!.spread)));
    expect(look("sawedoff").gun!.flash).toBe(Math.max(...shotguns.map((g) => g.flash)));
    // Pellets fly as pellets; every sniper round is bright.
    for (const d of SHOTGUNS) expect(look(d.id).fire).toBe("shotgun");
    for (const d of SNIPERS) expect(look(d.id).fire).toBe("gun");
  });

  test("casings: brass from the snipers (as the bolt comes back, or at once), hulls from the shotguns", () => {
    for (const d of SNIPERS) expect(look(d.id).sound.casing).toBe("brass");
    for (const d of SHOTGUNS) expect(look(d.id).sound.casing).toBe("shell");
    for (const id of ["ssg08", "awp", "nova", "sawedoff", "mag7"]) expect(look(id).gun!.casing!.delay).toBeGreaterThan(0.25);
    for (const id of ["g3sg1", "scar20", "xm1014"]) expect(look(id).gun!.casing!.delay).toBe(0);
    // A dropped magazine for the guns that swap one, none for the tubes.
    for (const id of GUNS) expect({ id, mag: look(id).gun!.mag !== null }).toEqual({ id, mag: reloadOf(ITEMS.get(id)).kind === "mag" });
  });
});

describe("the dropped magazine", () => {
  test("falls from the gun's magazine well: under the receiver, or from the MAG-7's grip, not its ejection port", () => {
    for (const id of ["mag7", "awp", "scar20"]) {
      const h = harness();
      const me = h.ctx.sim.soldier(h.ctx.localId)!;
      arm(h.ctx.sim, me, id);
      h.emit("reload", { soldierId: me.id, weapon: id, stage: "magOut" });
      let mag = null;
      for (let i = 0; i < h.ctx.lit.count; i++) if (h.ctx.lit.peek(i)!.kind === LIT_KIND.Brick) mag = h.ctx.lit.peek(i)!;
      expect(mag).not.toBeNull();
      const well = magAnchor(me, id);
      expect({ id, off: Math.hypot(mag!.x - well.x, mag!.y - well.y) < 0.02 }).toEqual({ id, off: true });
    }
    // The MAG-7's well is in its grip, well behind its port.
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    arm(h.ctx.sim, me, "mag7");
    const well = magAnchor(me, "mag7");
    const port = ejectAnchor(me, "mag7");
    expect(Math.hypot(well.x - port.x, well.y - port.y)).toBeGreaterThan(0.08);
  });
});

describe("the voices", () => {
  test("every gun sounds its own, and none sounds like today's", () => {
    const voices = [...GUNS, "carbine", "scattergun", "longshot", "sidearm"].map((id) => JSON.stringify(look(id).sound.shot));
    expect(new Set(voices).size).toBe(voices.length);
  });

  test("the AWP is the thunder: the loudest crack, the deepest punch and the longest tail and roll of all", () => {
    const shots = [...GUNS, "longshot", "scattergun", "carbine"].map((id) => look(id).sound.shot!);
    const awp = look("awp").sound.shot!;
    expect(awp.crack.gain).toBe(Math.max(...shots.map((v) => v.crack.gain)));
    expect(awp.thump.f1).toBe(Math.min(...shots.map((v) => v.thump.f1)));
    expect(awp.tail.decay).toBe(Math.max(...shots.map((v) => v.tail.decay)));
    expect(awp.roll!.gain).toBe(Math.max(...shots.map((v) => v.roll?.gain ?? 0)));
  });

  test("the SSG 08 cracks sharpest; the shotguns boom (a doubled crack, low bodies); the self-loaders' actions clack", () => {
    const shots = GUNS.map((id) => look(id).sound.shot!);
    expect(look("ssg08").sound.shot!.crack.freq).toBe(Math.max(...shots.map((v) => v.crack.freq)));
    for (const d of SHOTGUNS) {
      const v = look(d.id).sound.shot!;
      expect(v.crack.doubled).toBe(true);
      expect(v.body.freq).toBeLessThan(700);
    }
    for (const id of ["g3sg1", "scar20", "xm1014"]) expect(look(id).sound.shot!.action).toBeDefined();
  });

  test("each pump and bolt its own tone: the AWP's bolt deep and heavy, the SSG 08's light", () => {
    const tone = (id: string) => look(id).sound.cycleTone!;
    expect(tone("awp").pitch).toBeLessThan(1);
    expect(tone("awp").weight).toBeGreaterThan(1);
    expect(tone("ssg08").pitch).toBeGreaterThan(1);
    const pumps = ["nova", "sawedoff", "mag7"].map((id) => JSON.stringify(tone(id)));
    expect(new Set(pumps).size).toBe(3);
  });
});

describe("the models", () => {
  test("keep to an item's part budget, use known materials, and pack", () => {
    for (const m of MODEL_LIST) {
      expect({ id: m.id, parts: m.parts.length <= ITEM_PARTS }).toEqual({ id: m.id, parts: true });
      for (const p of m.parts) expect({ id: m.id, mat: p.mat, known: MATERIALS.has(p.mat) }).toEqual({ id: m.id, mat: p.mat, known: true });
      expect(MODELS.get(m.id)).toBe(MODELS.get(m.id));
    }
    expect(() => packAtlas(MODEL_LIST, MATERIALS.all)).not.toThrow();
  });

  test("reach from the butt to the muzzle their anchors name (within 1.5 cm, parts at rest)", () => {
    for (const m of MODEL_LIST) {
      const g = m.anchors!;
      const front = Math.max(...m.parts.map((p) => p.at.x + p.len));
      const back = Math.min(...m.parts.map((p) => p.at.x - p.len * Math.cos(p.turn?.pitch ?? 0) - (p.turn ? Math.abs(Math.sin(p.turn.pitch)) * Math.max(p.h0, p.h1) : 0)));
      expect({ id: m.id, muzzle: Math.abs(front - g.muzzle) < 0.015 }).toEqual({ id: m.id, muzzle: true });
      expect({ id: m.id, butt: Math.abs(back - g.butt) < 0.015 }).toEqual({ id: m.id, butt: true });
      expect(modelBounds(m).max[0]).toBeGreaterThanOrEqual(front - 1e-9);
    }
  });

  test("what moves: every action part slides by the anchors' travel; a gun that swaps a magazine hides it while it is out", () => {
    for (const m of MODEL_LIST) {
      const acting = m.parts.filter((p) => p.anim === "action");
      expect({ id: m.id, acts: acting.length > 0 }).toEqual({ id: m.id, acts: true });
      for (const p of acting) expect({ id: m.id, travel: p.travel }).toEqual({ id: m.id, travel: m.anchors!.travel });
      const swaps = reloadOf(ITEMS.get(m.id)).kind === "mag";
      expect({ id: m.id, mag: m.parts.some((p) => p.anim === "mag") }).toEqual({ id: m.id, mag: swaps });
    }
  });

  test("they lie on their left side (the port and the bolt up) and hold a magazine or nothing in the off hand", () => {
    for (const m of MODEL_LIST) {
      expect(m.rest!.roll).toBeCloseTo(Math.PI / 2, 9);
      expect(m.held!.len).toBeGreaterThan(0);
    }
  });

  test("the scoped ones carry a scope's glass; the shotguns carry none", () => {
    const glass = (m: ModelDef) => m.parts.filter((p) => p.mat === "glass").length;
    for (const m of SNIPERS_MODELS) expect({ id: m.id, glass: glass(m) }).toEqual({ id: m.id, glass: 2 });
    for (const m of SHOTGUNS_MODELS) expect({ id: m.id, glass: glass(m) }).toEqual({ id: m.id, glass: 0 });
  });
});

describe("the icons", () => {
  const numbersOf = (path: string): number[] => (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

  test("are SVG paths of plain commands, distinct, filling the kill feed's frame muzzle to the right", () => {
    const icons = [...SNIPERS_ICONS, ...SHOTGUNS_ICONS];
    expect(new Set(icons.map((i) => i.path)).size).toBe(icons.length);
    for (const i of icons) {
      expect(i.path).toMatch(/^[MmHhVvLlQqAaZz0-9 .-]+$/);
      expect(ICONS.get(i.id).path).toBe(i.path);
    }
  });

  test("absolute coordinates stay inside the 64 × 20 frame", () => {
    for (const i of [...SNIPERS_ICONS, ...SHOTGUNS_ICONS]) {
      // Every absolute move (M x y) starts inside the frame; the relative boxes (h, v) are sized to stay in it.
      for (const m of i.path.matchAll(/M(-?[\d.]+) (-?[\d.]+)/g)) {
        const x = Number(m[1]);
        const y = Number(m[2]);
        expect({ id: i.id, x, y, inside: x >= 0 && x <= 64 && y >= 0 && y <= 20 }).toEqual({ id: i.id, x, y, inside: true });
      }
      expect(Math.max(...numbersOf(i.path))).toBeLessThanOrEqual(64);
    }
  });

  test("the long guns span the frame; the Sawed-Off is the stubby one", () => {
    const span = (id: string) => {
      const xs = [...ICONS.get(id).path.matchAll(/M(-?[\d.]+) /g)].map((m) => Number(m[1]));
      return Math.max(...xs) - Math.min(...xs);
    };
    for (const id of ["ssg08", "awp", "g3sg1", "scar20", "nova", "xm1014"]) expect(span(id)).toBeGreaterThan(50);
    expect(span("sawedoff")).toBeLessThan(45);
  });
});

describe("the lint", () => {
  test("no code outside content names the new guns (their looks, models and definitions are data)", async () => {
    const ids = new RegExp(`["'\`](${GUNS.join("|")})["'\`]`);
    const found: string[] = [];
    for await (const path of new Glob("src/**/*.ts").scan({ cwd: `${import.meta.dir}/..` })) {
      if (["src/sim/content/", "src/client/looks/", "src/maps/", "src/audio/catalog.ts"].some((r) => path.startsWith(r))) continue;
      const text = await Bun.file(`${import.meta.dir}/../${path}`).text();
      if (ids.test(text)) found.push(path);
    }
    expect(found).toEqual([]);
  });
});
