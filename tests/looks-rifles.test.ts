/**
 * The rifles' looks and models (client/looks/arsenal/rifles*.ts): each drawn
 * with its own model of parts — within an item's part budget, lying on its
 * side, its anchors where its parts are (the butt, the muzzle, the magazine
 * well behind the grip on a bullpup), its magazine hidden while it is out and
 * its action travelling as far as the rig works it —, each with an icon and
 * a shot voice of its own, and their flashes, kicks and voices in the order
 * the guns call for (the AK's the biggest, the suppressed M4A1-S's the
 * smallest).
 */
import { describe, expect, test } from "bun:test";
import { ICONS, lookOf, type ShotVoice } from "../src/client/looks";
import { RIFLES_MODELS } from "../src/client/looks/arsenal/rifles-models";
import { MATERIALS, MODELS } from "../src/client/looks/models";
import { itemModelRow } from "../src/client/looks/model-items";
import { modelRow } from "../src/client/looks/models";
import { ITEMS } from "../src/sim/content";
import { RIFLES } from "../src/sim/content/arsenal/rifles";
import { ITEM_PARTS, modelBounds, packAtlas } from "../src/render/model-atlas";

const BULLPUPS = new Set(["famas", "aug", "f2000"]);
const model = (id: string) => MODELS.get(id);

describe("the rifles' models", () => {
  test("each rifle is drawn with its own model, in the atlas, within an item's part budget", () => {
    // (And the M4A1-S without its can: its bare mode's.)
    expect(RIFLES_MODELS.map((m) => m.id).sort()).toEqual([...RIFLES.map((d) => d.id), "m4a1s-bare"].sort());
    for (const d of RIFLES) {
      const look = lookOf(d.id)!;
      expect({ id: d.id, model: look.model, row: itemModelRow(d.id) }).toEqual({ id: d.id, model: d.id, row: modelRow(d.id) });
      expect(model(d.id).parts.length).toBeLessThanOrEqual(ITEM_PARTS);
      for (const p of model(d.id).parts) expect({ id: d.id, mat: MATERIALS.has(p.mat) }).toEqual({ id: d.id, mat: true });
    }
    expect(() => packAtlas(RIFLES_MODELS, MATERIALS.all)).not.toThrow();
  });

  test("they lie on their side on the floor, and the off hand holds a magazine of their colour in a reload", () => {
    for (const m of RIFLES_MODELS) {
      expect({ id: m.id, roll: m.rest!.roll }).toEqual({ id: m.id, roll: Math.PI / 2 });
      expect(m.held!.len).toBeGreaterThan(0.04);
    }
  });

  test("their anchors are where their parts are: the butt and the muzzle within 1.5 cm, the well and the grips inside", () => {
    for (const m of RIFLES_MODELS) {
      const g = m.anchors!;
      const rest = m.parts.filter((p) => p.anim !== "action");
      const front = Math.max(...rest.map((p) => p.at.x + p.len));
      const back = Math.min(...rest.map((p) => p.at.x - p.len));
      expect({ id: m.id, muzzle: Math.abs(front - g.muzzle) < 0.015, butt: Math.abs(back - g.butt) < 0.015 }).toEqual({ id: m.id, muzzle: true, butt: true });
      const b = modelBounds(m);
      for (const p of [g.support!, g.port, g.magWell, g.handle]) {
        expect({ id: m.id, inside: p.x > b.min[0] && p.x < b.max[0] && p.z > b.min[2] - 0.01 && p.z < b.max[2] + 0.01 }).toEqual({ id: m.id, inside: true });
      }
      expect(g.bore).toBe(0.05);
      // A bullpup's magazine well is behind the firing hand; a stocked rifle's in front of it.
      expect({ id: m.id, behind: g.magWell.x < 0 }).toEqual({ id: m.id, behind: BULLPUPS.has(m.id) });
    }
  });

  test("what moves: the magazine hides while it is out, the action (bolt carrier, handle) travels as the rig works it", () => {
    for (const m of RIFLES_MODELS) {
      expect({ id: m.id, mag: m.parts.filter((p) => p.anim === "mag").length >= 2 }).toEqual({ id: m.id, mag: true });
      const action = m.parts.filter((p) => p.anim === "action");
      expect(action.length).toBeGreaterThan(0);
      for (const p of action) expect({ id: m.id, travel: p.travel }).toEqual({ id: m.id, travel: m.anchors!.travel });
    }
  });

  test("what makes each one itself is there: the AK's wood, the M4A1-S's can, the SG's amber magazine, the scopes, the AUG's green", () => {
    const mats = (id: string) => new Set(model(id).parts.map((p) => p.mat));
    expect(mats("ak47").has("wood")).toBe(true);
    expect(mats("sg553").has("amber")).toBe(true);
    expect(mats("aug").has("od-green") && mats("aug").has("smoke")).toBe(true);
    expect(mats("f2000").has("sand")).toBe(true);
    expect(mats("galil").has("olive")).toBe(true);
    for (const id of ["sg553", "aug"]) expect(model(id).parts.filter((p) => p.mat === "glass").length).toBeGreaterThanOrEqual(2);
    // The suppressor: a ribbed can the last 19 cm of the M4A1-S.
    expect(model("m4a1s").parts.some((p) => p.detail === "ribs" && p.at.x - p.len > 0.35 && p.len > 0.08)).toBe(true);
    // The FAMAS's carrying handle: a bar high over the body, most of the gun long.
    expect(model("famas").parts.some((p) => p.at.z > 0.11 && p.len > 0.15)).toBe(true);
  });
});

describe("the rifles' looks", () => {
  test("each has its own icon and its own voice", () => {
    const paths = RIFLES.map((d) => ICONS.get(lookOf(d.id)!.icon).path);
    expect(new Set(paths).size).toBe(RIFLES.length);
    const voices = RIFLES.map((d) => JSON.stringify(lookOf(d.id)!.sound.shot));
    expect(new Set([...voices, JSON.stringify(lookOf("carbine")!.sound.shot)]).size).toBe(RIFLES.length + 1);
  });

  test("a magazine reload each; the right-handled AK, Galil and SG 553 racked by the firing hand", () => {
    for (const d of RIFLES) expect({ id: d.id, reload: lookOf(d.id)!.reload }).toEqual({ id: d.id, reload: ["ak47", "galil", "sg553"].includes(d.id) ? "bolt-right" : "mag-rifle" });
  });

  test("the AK's flash, kick and voice the biggest; the suppressed M4A1-S's the smallest and quietest; the AK's cases steel", () => {
    // (The M4A1-S as it comes: its can on.)
    const gun = (id: string) => lookOf(id)!.gun!;
    const loud = (v: ShotVoice) => v.crack.gain + v.body.gain + v.thump.gain + v.tail.gain;
    const voice = (id: string) => lookOf(id)!.sound.shot!;
    for (const d of RIFLES) {
      if (d.id !== "ak47") expect({ id: d.id, kick: gun(d.id).kick < gun("ak47").kick, loud: loud(voice(d.id)) < loud(voice("ak47")) }).toEqual({ id: d.id, kick: true, loud: true });
      if (d.id !== "m4a1s") expect({ id: d.id, flash: gun(d.id).flash > gun("m4a1s").flash, light: gun(d.id).light > gun("m4a1s").light, loud: loud(voice(d.id)) > 2 * loud(voice("m4a1s")) }).toEqual({ id: d.id, flash: true, light: true, loud: true });
    }
    expect(gun("ak47").casing!.color).not.toEqual(gun("m4a4").casing!.color);
    expect(voice("ak47").crack.doubled).toBe(true);
  });

  test("they hold as rifles and fire as guns — the M4A1-S through its can, and as a gun with it off", () => {
    for (const d of RIFLES) {
      const look = lookOf(d.id)!;
      expect({ id: d.id, hold: look.hold, fire: look.fire, item: ITEMS.find(d.id) !== undefined }).toEqual({ id: d.id, hold: "rifle", fire: d.id === "m4a1s" ? "suppressed" : "gun", item: true });
    }
    const bare = lookOf("m4a1s", 1)!;
    expect({ model: bare.model, fire: bare.fire, flash: bare.gun!.flash > lookOf("m4a1s")!.gun!.flash }).toEqual({ model: "m4a1s-bare", fire: "gun", flash: true });
    expect(bare.sound.shot).not.toEqual(lookOf("m4a1s")!.sound.shot);
    // The can off, the muzzle is the short barrel's; the hands turn the can there, the FAMAS's thumb works its selector.
    expect(model("m4a1s-bare").anchors!.muzzle).toBeLessThan(model("m4a1s").anchors!.muzzle - 0.15);
    expect([lookOf("m4a1s")!.toggle, lookOf("famas")!.toggle]).toEqual(["suppressor", "selector"]);
  });
});
