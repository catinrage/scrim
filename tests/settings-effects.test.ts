/**
 * What the settings that came with the settings page do in the game (shell.md SH.4: the Game and Accessibility tabs):
 * the crosshair takes the player's shape, colour and size; with weaker flashes a flashbang darkens the screen instead
 * of whiting it out — as blind, without the glare —, the radar goes dark with it, and a blast's and lightning's flash
 * of the screen are dimmer. And the pictures the page draws beside a value: a kit as worn, the crosshair as drawn.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { SETTINGS } from "../src/client/config";
import { TEAM_LOOKS } from "../src/client/looks/team-looks";
import { createPost, flashGain, resetTransientPost, WEAK_FLASH } from "../src/client/post";
import { CROSSHAIR_COLORS, CROSSHAIR_STYLES, DEFAULT_SETTINGS } from "../src/client/settings";
import { COMPOSITE_FS } from "../src/render/glsl/post";
import { Crosshair, CROSSHAIR_TINTS } from "../src/ui/crosshair";
import { Writer } from "../src/ui/dom";
import { KitField } from "../src/ui/kit/field";
import { kitFigure, swatch } from "../src/ui/kit-figure";
import { RadarGlare } from "../src/ui/radar-glare";
import { FIGURES, figureOf, type ValueOf } from "../src/ui/settings/figures";
import { fieldView } from "../src/ui/settings/rows";
import { setBlind } from "./damage-fixtures";
import { harness } from "./effects-fixtures";
import { installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";

describe("the crosshair's look", () => {
  let dom: FakeDom | null = null;
  afterEach(() => {
    dom?.restore();
    dom = null;
  });

  function crosshair(): { ch: Crosshair; root: FakeElement; vars: () => Record<string, string> } {
    dom = installFakeDom();
    const ch = new Crosshair(dom.document.createElement("div") as unknown as HTMLElement);
    const root = ch.root as unknown as FakeElement;
    const props = (root as unknown as { style: { getPropertyValue(name: string): string } }).style;
    return { ch, root, vars: () => ({ tint: props.getPropertyValue("--ch-tint"), glow: props.getPropertyValue("--ch-glow"), size: props.getPropertyValue("--ch-size") }) };
  }

  test("every colour a setting may name has its tint", () => {
    expect(Object.keys(CROSSHAIR_TINTS).sort()).toEqual([...CROSSHAIR_COLORS].sort());
    for (const tint of Object.values(CROSSHAIR_TINTS)) {
      expect(tint.tick).toMatch(/^#[0-9a-f]{6}$/);
      expect(tint.glow).toMatch(/^rgba\(/);
    }
    // The default is the crosshair as it always was.
    expect(CROSSHAIR_TINTS[DEFAULT_SETTINGS.crosshairColor].tick).toBe("#fff4e2");
    expect([DEFAULT_SETTINGS.crosshairStyle, DEFAULT_SETTINGS.crosshairSize]).toEqual(["cross", 1]);
  });

  test("its shape, colour and size are written on it — the ticks and the dot follow in the stylesheet", () => {
    const { ch, root, vars } = crosshair();
    ch.setLook("open", "cyan", 1.25);
    expect(root.dataset.shape).toBe("open");
    expect(vars()).toEqual({ tint: CROSSHAIR_TINTS.cyan.tick, glow: CROSSHAIR_TINTS.cyan.glow, size: "1.25" });
    for (const shape of CROSSHAIR_STYLES) {
      ch.setLook(shape, "bone", 1);
      expect(root.dataset.shape).toBe(shape);
    }
    // A size out of range is brought within what can be drawn.
    ch.setLook("dot", "gold", 9);
    expect(vars().size).toBe("2");
  });

  test("written only when one of them changes (it is asked every frame)", () => {
    const { ch, root } = crosshair();
    ch.setLook("cross", "bone", 1);
    root.dataset.shape = "mark";
    ch.setLook("cross", "bone", 1);
    expect(root.dataset.shape).toBe("mark");
    ch.setLook("cross", "bone", 1.05);
    expect(root.dataset.shape).toBe("cross");
  });

  test("the stylesheet draws each shape from the same parts, at the size given", async () => {
    const css = await Bun.file(new URL("../src/ui/css/marks.css", import.meta.url)).text();
    expect(css).toContain("--tick: var(--ch-tint, #fff4e2)");
    expect(css).toContain("--len: calc(max(7px, 0.45rem) * var(--ch-size))");
    expect(css).toContain('.crosshair[data-shape="open"] .ch-dot');
    expect(css).toContain('.crosshair[data-shape="dot"] .ch-tick');
    // The hit flash still lights the ticks, whatever their colour: it sets the tick's own colour, over the tint.
    expect(css).toMatch(/\.crosshair\.is-flash \{\s*--tick: #ffffff;/);
  });
});

describe("weaker flashes", () => {
  test("a flash of the screen is a third as bright with them on, as it is with them off", () => {
    expect(flashGain({ reduceFlashes: false })).toBe(1);
    expect(flashGain({ reduceFlashes: true })).toBe(WEAK_FLASH);
    expect(WEAK_FLASH).toBeGreaterThan(0.2);
    expect(WEAK_FLASH).toBeLessThan(0.5);
    expect(DEFAULT_SETTINGS.reduceFlashes).toBe(false);
  });

  test("flashed, the local player is as blind — but the screen goes dark, not white", () => {
    const blindView = (weak: boolean) => {
      const h = harness();
      h.ctx.settings.reduceFlashes = weak;
      const me = h.ctx.sim.soldier(h.ctx.localId)!;
      setBlind(me, 0.7);
      h.emit("blind", { soldierId: me.id, amount: 0.7, fromX: me.x + 2, fromY: me.y });
      return h.build().post;
    };
    const plain = blindView(false);
    const weak = blindView(true);
    expect([plain.whiteout, weak.whiteout]).toEqual([0.7, 0.7]);
    expect([plain.darkGlare ?? 0, weak.darkGlare ?? 0]).toEqual([0, 1]);
    expect(weak.afterimage).toBe(plain.afterimage);
  });

  test("it is a transient of the frame: nothing of it lingers once the blindness has gone", () => {
    const post = createPost();
    post.darkGlare = 1;
    resetTransientPost(post);
    expect(post.darkGlare).toBe(0);
  });

  test("the composite takes the whiteout's tone from it, and shows the afterimage without its glare", () => {
    expect(COMPOSITE_FS).toContain("uPost8.w");
    expect(COMPOSITE_FS).toMatch(/col = mix\(col, mix\(mix\(vec3\(1\.0\), vec3\(0\.78, 1\.0, 0\.74\), uPost7\.x\), vec3\(0\.035, 0\.03, 0\.028\), uPost8\.w\), clamp\(uPost4\.x, 0\.0, 1\.0\)\);/);
    expect(COMPOSITE_FS).toContain("texture(uAfterimage, vUv).rgb * mix(1.4, 0.7, uPost8.w)");
  });

  test("a flashbang's pop is a dimmer light, and a blast's flash of the screen a dimmer one", () => {
    const popped = (weak: boolean) => {
      const h = harness();
      h.ctx.settings.reduceFlashes = weak;
      const me = h.ctx.sim.soldier(h.ctx.localId)!;
      h.emit("flash", { grenadeId: 2, ownerId: me.id, x: me.x + 2, y: me.y, z: 0 });
      const view = h.build();
      const light = view.lights.reduce((best, l) => (l.color[0] > best ? l.color[0] : best), 0);
      return { light, flash: view.post.flash[3] };
    };
    const plain = popped(false);
    const weak = popped(true);
    expect(plain.light).toBeGreaterThan(10);
    expect(weak.light).toBeCloseTo(plain.light * WEAK_FLASH, 5);
    expect(plain.flash).toBeGreaterThan(0);
    expect(weak.flash).toBeCloseTo(plain.flash * WEAK_FLASH, 6);
  });

  test("the radar goes dark with the screen: a dark wash, no white bloom round it — its labels still give way", () => {
    const stops: string[] = [];
    const g = new Proxy(
      { globalCompositeOperation: "", globalAlpha: 1, filter: "none", fillStyle: "" as unknown },
      {
        get(target, key) {
          if (key in target) return target[key as keyof typeof target];
          if (key === "createRadialGradient") return () => ({ addColorStop: (_at: number, c: string) => stops.push(c) });
          return () => undefined;
        },
        set(target, key, value) {
          (target as Record<string, unknown>)[key as string] = value;
          return true;
        },
      },
    ) as unknown as CanvasRenderingContext2D;
    const props = new Map<string, string>();
    const root = { style: { setProperty: (k: string, v: string) => props.set(k, v) } } as unknown as HTMLElement;
    const canvas = { width: 0, height: 0, getContext: () => g } as unknown as HTMLCanvasElement;
    const saved = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = { createElement: () => canvas };
    try {
      const glare = new RadarGlare();
      glare.apply(g, canvas, 168, root, new Writer(), 0.8, true);
      expect(stops.every((c) => /^rgba\((9|12), /.test(c))).toBe(true);
      expect([props.get("--glare"), props.get("--glare-glow")]).toEqual(["0.800", "0"]);
      stops.length = 0;
      new RadarGlare().apply(g, canvas, 168, root, new Writer(), 0.8, false);
      expect(stops.every((c) => c.startsWith("rgba(255, "))).toBe(true);
      expect([props.get("--glare"), props.get("--glare-glow")]).toEqual(["0.800", "0.800"]);
      // Clear again: both go.
      glare.apply(g, canvas, 168, root, new Writer(), 0, true);
      expect([props.get("--glare"), props.get("--glare-glow")]).toEqual(["0", "0"]);
    } finally {
      if (saved === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = saved;
    }
  });
});

describe("the pictures beside a value on the settings page", () => {
  let dom: FakeDom | null = null;
  afterEach(() => {
    dom?.restore();
    dom = null;
  });

  const defaults: ValueOf = (id) => SETTINGS.get(id).default;

  test("a kit's row shows the kit as worn: each kit of the team its own figure, in the team's colours", () => {
    for (const team of TEAM_LOOKS.all.filter((l) => l.pick)) {
      const def = SETTINGS.get(`game.kit_${team.id}`);
      expect(def.figure).toBe("kit");
      const figures = team.skins.map((s) => figureOf(def, s.id, defaults));
      for (const [i, svg] of figures.entries()) {
        expect(svg).toBe(kitFigure(team.skins[i]!, team));
        expect(svg.startsWith("<svg")).toBe(true);
        expect(svg).toContain(swatch(team.color));
      }
      expect(new Set(figures).size).toBe(team.skins.length);
      // A kit the team has not: no picture.
      expect(figureOf(def, "no-such-kit", defaults)).toBe("");
    }
  });

  test("the crosshair's row shows it as it will be drawn: its shape, in the colour and at the size the rows under it set", () => {
    const def = SETTINGS.get("game.crosshair");
    expect(def.figure).toBe("crosshair");
    const at = (colour: string, size: number): ValueOf => (id) => (id === "game.crosshair_colour" ? colour : id === "game.crosshair_size" ? size : SETTINGS.get(id).default);
    const cross = figureOf(def, "cross", at("bone", 1));
    const open = figureOf(def, "open", at("bone", 1));
    const dot = figureOf(def, "dot", at("bone", 1));
    const count = (svg: string, tag: string): number => svg.split(`<${tag} `).length - 1;
    // Four ticks round a dot; the ticks alone; the dot alone (a round one).
    expect([count(cross, "rect"), count(cross, "circle")]).toEqual([5, 0]);
    expect([count(open, "rect"), count(open, "circle")]).toEqual([4, 0]);
    expect([count(dot, "rect"), count(dot, "circle")]).toEqual([0, 1]);
    expect(cross).toContain(CROSSHAIR_TINTS.bone.tick);
    const cyan = figureOf(def, "cross", at("cyan", 1));
    expect(cyan).toContain(CROSSHAIR_TINTS.cyan.tick);
    expect(cyan).not.toContain(CROSSHAIR_TINTS.bone.tick);
    // Larger: longer, thicker ticks.
    const big = figureOf(def, "cross", at("bone", 1.75));
    expect(big).not.toBe(cross);
    expect(big).toContain('height="18.38"');
    expect(cross).toContain('height="10.5"');
  });

  test("a setting that names no figure has none, and no other names one that is not there", () => {
    expect(figureOf(SETTINGS.get("video.quality"), "high", defaults)).toBe("");
    for (const def of SETTINGS.all) if (def.figure !== undefined) expect(Object.keys(FIGURES)).toContain(def.figure);
  });

  test("the row prints it before the value and stands taller; a row without one is as it was", () => {
    dom = installFakeDom();
    const def = SETTINGS.get("game.kit_raiders");
    const view = fieldView(def, def.default);
    expect(view.figure).toBe(figureOf(def, def.default, defaults));
    const field = new KitField("step", { point() {}, step() {}, press() {}, drag() {} });
    const root = field.root as unknown as FakeElement;
    field.render(view);
    expect(root.classList.contains("has-figure")).toBe(true);
    const figure = root.querySelector(".k-field-value .k-field-figure") as unknown as FakeElement;
    expect(figure.querySelector("svg.kit-figure")).not.toBeNull();
    const drawn = (): number => (figure.querySelectorAll("*") as unknown as FakeElement[]).length;
    const first = drawn();
    expect(first).toBeGreaterThan(8);
    // Another kit: another figure in the same place.
    const other = String(def.choices![1]!.value);
    field.render(fieldView(def, other));
    expect((root.querySelectorAll(".k-field-figure") as unknown as FakeElement[]).length).toBe(1);
    expect((root.querySelectorAll("svg.kit-figure") as unknown as FakeElement[]).length).toBe(1);
    expect(fieldView(def, other).figure).toContain(`kit-torso-${other}`);
    // The same value again writes nothing.
    const svg: FakeElement | null = figure.querySelector("svg");
    field.render(fieldView(def, other));
    expect(figure.querySelector("svg") === svg && svg !== null).toBe(true);
    const plain = new KitField("step", { point() {}, step() {}, press() {}, drag() {} });
    plain.render(fieldView(SETTINGS.get("video.quality"), "high"));
    expect((plain.root as unknown as FakeElement).classList.contains("has-figure")).toBe(false);
    expect((plain.root as unknown as FakeElement).querySelector(".k-field-figure")).toBeNull();
  });
});
