/**
 * UI hot-loop thrashing regressions:
 *  - ShardfallHud: no per-frame getBoundingClientRect() forced synchronous layout in render()
 *  - ScriptScreen / ScriptBestiary / scriptScreenSystem: no per-frame triple JSON.stringify or DOM rebuilds
 *  - ScriptWidgets: no per-frame JSON.stringify or redundant DOM attribute writes
 *  - CommanderOverlay: no per-frame JSON.stringify for hover/picked checks
 *  - Scoreboard: in-place cell updates without rebuilding 64 <tr> nodes on 1 ms ping jitter
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { HEROES } from "../src/sim/content/shardfall";
import { createMatch } from "../src/sim/recipe";
import { ShardfallHud } from "../src/ui/shardfall/hud";
import type { BarModel } from "../src/ui/shardfall/model";
import { ScriptBestiary } from "../src/ui/script-bestiary";
import { ScriptScreen } from "../src/ui/script-screen";
import type { ScreenModel } from "../src/ui/script-screen-model";
import { ScriptWidgets } from "../src/ui/script-widgets";
import { CommanderOverlay, type OverlayModel } from "../src/ui/commander/overlay";
import { Scoreboard } from "../src/ui/scoreboard";
import { scriptScreenSystem } from "../src/client/systems/script-screen";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { harness } from "./effects-fixtures";

let dom: FakeDom | null = null;
afterEach(() => {
  dom?.restore();
  dom = null;
});

function sampleBar(left = 0): BarModel {
  return {
    hero: HEROES[0]!,
    live: true,
    shield: 40,
    gold: 250,
    tiles: [
      { key: "Q", icon: "dash", name: "Dash", detail: "Surge forward", total: 6, left, ready: left <= 0, charges: 1, most: 1 },
      { key: "E", icon: "wall", name: "Barrier", detail: "Raise cover", total: 10, left: 0, ready: true, charges: 2, most: 2 },
    ],
  };
}

function sampleScreen(overrides: Partial<ScreenModel> = {}): ScreenModel {
  return {
    version: 1,
    title: "Outbreak",
    phase: "prepare",
    stageLabel: "Wave",
    stage: 1,
    remaining: 0,
    total: 10,
    deadline: 640,
    balance: 150,
    currency: "salvage",
    objective: "Prepare defenses",
    shop: {
      title: "Armory",
      command: "!buy",
      offers: [
        { id: "carbine", name: "Carbine", detail: "Rifle", group: "Rifles", price: 100, item: "carbine" },
        { id: "medkit", name: "Medkit", detail: "Heal", group: "Gear", price: 50, item: "medkit" },
      ],
    },
    bestiary: {
      cleared: 1,
      entries: [
        {
          id: "runner",
          name: "Runner",
          unlocked: true,
          firstWave: 1,
          actor: "runner",
          kit: [],
          description: "Fast infected.",
          stats: [{ label: "HP", value: "60" }],
          traits: ["Fast"],
          weaknesses: ["Fire"],
          strengths: ["Speed"],
        },
      ],
    },
    actions: [{ label: "Ready", command: "!ready" }],
    summary: [{ label: "Waves", value: "1" }],
    ...overrides,
  };
}

describe("UI hot-loop thrashing", () => {
  test("ShardfallHud does not call getBoundingClientRect() on every render() frame and updates tooltip cleanly", () => {
    const d = (dom = installFakeDom());
    const mount = d.document.querySelector<FakeElement>("#ui")!;
    const hud = new ShardfallHud(mount as unknown as HTMLElement);
    const bar = sampleBar(3);
    hud.render(bar, null);

    // Attach mock rects to the rendered tile elements and count getBoundingClientRect calls.
    const tilesEl = mount.querySelector<FakeElement>('[data-ui="sf-tiles"]')!;
    let rectCalls = 0;
    tilesEl.children.forEach((li, i) => {
      (li as unknown as { offsetLeft: number; offsetWidth: number; getBoundingClientRect: () => DOMRect }).offsetLeft = i * 60;
      (li as unknown as { offsetWidth: number }).offsetWidth = 50;
      (li as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = () => {
        rectCalls++;
        return { left: 100 + i * 60, right: 150 + i * 60, top: 600, bottom: 650, width: 50, height: 50, x: 100 + i * 60, y: 600, toJSON() {} };
      };
    });

    // Move pointer over tile 0, then render 60 frames with changing cooldowns.
    d.window.fire(fakeEvent("pointermove", { clientX: 120, clientY: 620 }));
    for (let f = 0; f < 60; f++) hud.render(sampleBar(3 - f * 0.02), null);
    // At most one measurement pass (2 tiles), NOT 60 * 2 = 120 calls!
    expect(rectCalls).toBeLessThanOrEqual(2);
    const tip = mount.querySelector<FakeElement>('[data-ui="sf-tip"]')!;
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toContain("Dash");

    // Moving pointer to tile 1 switches tooltip without re-measuring rects.
    const beforeMove = rectCalls;
    d.window.fire(fakeEvent("pointermove", { clientX: 180, clientY: 620 }));
    hud.render(sampleBar(1), null);
    expect(rectCalls).toBe(beforeMove);
    expect(tip.textContent).toContain("Barrier");

    // Moving pointer off tiles hides tooltip without re-measuring.
    d.window.fire(fakeEvent("pointermove", { clientX: 10, clientY: 10 }));
    hud.render(sampleBar(1), null);
    expect(rectCalls).toBe(beforeMove);
    expect(tip.hidden).toBe(true);

    hud.dispose();
  });

  test("ScriptScreen, ScriptBestiary, and scriptScreenSystem avoid per-frame JSON.stringify and redundant DOM rebuilds", () => {
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCancel = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = (() => 1) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = (() => {}) as typeof cancelAnimationFrame;
    const origStringify = JSON.stringify;
    try {
      const d = (dom = installFakeDom());
      const mount = d.document.querySelector<FakeElement>("#ui")!;
      const screen = new ScriptScreen(mount as unknown as HTMLElement, () => {}, () => {});
      const bestiary = new ScriptBestiary();
      const model = sampleScreen();
      screen.render(model, 10);
      bestiary.render(model.bestiary!);
      const firstOfferNode = mount.querySelector<FakeElement>(".sg-offer");
      const firstCreatureNode = (bestiary.root as unknown as FakeElement).querySelector<FakeElement>(".sg-creature-row");
      expect(firstOfferNode).not.toBeNull();
      expect(firstCreatureNode).not.toBeNull();

      let stringifyCalls = 0;
      JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
        stringifyCalls++;
        return origStringify(...args);
      }) as typeof JSON.stringify;
      try {
        // 30 steady frames where only scalar balance changes (shop & bestiary unchanged): zero JSON.stringify & same DOM nodes.
        for (let i = 0; i < 30; i++) {
          screen.render(sampleScreen({ balance: 150 + i }), 10 + i);
          bestiary.render(model.bestiary!);
        }
        expect(stringifyCalls).toBe(0);
        expect(mount.querySelector<FakeElement>(".sg-offer")).toBe(firstOfferNode);
        expect((bestiary.root as unknown as FakeElement).querySelector<FakeElement>(".sg-creature-row")).toBe(firstCreatureNode);

        // In-place mutation of bestiary (as delta-apply does): still detected and updates DOM without JSON.stringify.
        (model.bestiary as { cleared: number }).cleared = 2;
        bestiary.render(model.bestiary!);
        expect((bestiary.root as unknown as FakeElement).textContent).toContain("Wave 2 cleared");
        expect(stringifyCalls).toBe(0);
      } finally {
        JSON.stringify = origStringify;
        screen.dispose();
        bestiary.dispose();
      }

      // scriptScreenSystem must also avoid JSON.stringify across repeated frames.
      const h = harness({ fog: false });
      const meId = h.ctx.localId;
      h.ctx.sim.state.scripts = {
        bags: {
          mod: { rng: 1, data: {}, soldiers: { [String(meId)]: { $screen: sampleScreen() as unknown as never } }, entities: {}, shown: {} },
        },
        events: [],
        inside: {},
        zones: [],
      };
      const sys = scriptScreenSystem();
      const cleanup = sys.attach?.(h.ctx);
      sys.update?.(h.ctx, h.frame(1 / 60));

      let sysStringify = 0;
      JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
        sysStringify++;
        return origStringify(...args);
      }) as typeof JSON.stringify;
      try {
        for (let i = 0; i < 20; i++) sys.update?.(h.ctx, h.frame(1 / 60));
        expect(sysStringify).toBe(0);
      } finally {
        JSON.stringify = origStringify;
        if (typeof cleanup === "function") cleanup();
      }
    } finally {
      JSON.stringify = origStringify;
      if (prevRaf === undefined) delete (globalThis as Record<string, unknown>).requestAnimationFrame;
      else globalThis.requestAnimationFrame = prevRaf;
      if (prevCancel === undefined) delete (globalThis as Record<string, unknown>).cancelAnimationFrame;
      else globalThis.cancelAnimationFrame = prevCancel;
    }
  });

  test("ScriptWidgets skips per-frame JSON.stringify and redundant DOM attribute writes when unchanged", () => {
    const d = (dom = installFakeDom());
    const mount = d.document.querySelector<FakeElement>("#ui")!;
    const widgets = new ScriptWidgets(mount as unknown as HTMLElement, () => {}, () => {}, () => {});
    const views = [
      {
        key: "mod:hud",
        script: "mod",
        widget: {
          id: "hud",
          kind: "panel" as const,
          serial: 1,
          title: "Mission",
          anchor: "right" as const,
          text: ["Hold the yard"],
          bars: [{ label: "Charge", value: 50, max: 100 }],
          buttons: [{ label: "Ping", command: "!ping" }],
        },
      },
    ];
    const actions = [{ label: "Dash", key: "KeyL", command: "!dash" }];
    const binds = new Map<string, string>();
    widgets.render(views, actions, binds);

    const panel = (widgets.root as unknown as FakeElement).querySelector<FakeElement>(".sw-panel.sw-panel")!;
    let attrWrites = 0;
    const origSetAttr = panel.setAttribute.bind(panel);
    panel.setAttribute = (name: string, value: string) => {
      attrWrites++;
      origSetAttr(name, value);
    };

    const origStringify = JSON.stringify;
    let stringifyCalls = 0;
    JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
      stringifyCalls++;
      return origStringify(...args);
    }) as typeof JSON.stringify;
    try {
      for (let i = 0; i < 30; i++) widgets.render(views, actions, binds);
      expect(stringifyCalls).toBe(0);
      expect(attrWrites).toBe(0);
    } finally {
      JSON.stringify = origStringify;
      panel.setAttribute = origSetAttr;
      widgets.dispose();
    }
  });

  test("CommanderOverlay compares hover/picked without calling JSON.stringify", () => {
    const d = (dom = installFakeDom());
    const mount = d.document.querySelector<FakeElement>("#ui")!;
    const overlay = new CommanderOverlay(mount as unknown as HTMLElement);
    overlay.resize(800, 600);
    const model: OverlayModel = {
      state: {
        side: 0,
        zones: [],
        routes: [],
        sides: [{ shield: false }],
        pads: [{ x: 10, y: 10, radius: 4, team: 0 }],
        lanes: [{ index: 0, team: 0, path: [0, 0, 20, 20], rally: 0.5, stance: "hold" }],
        buildings: [{ id: 7, team: 0, x: 5, y: 5, hq: true, ruin: false, health: 0.8, def: { works: [] } as never }],
      } as unknown as OverlayModel["state"],
      squads: [],
      pulses: [],
      lod: { map: 0.5, outline: 0.5, icons: 0.8 } as OverlayModel["lod"],
      time: 1,
      project: (x, y) => ({ x: x * 10, y: y * 10 }),
      metre: 10,
      colors: ["#5fa8ff"],
      hover: { kind: "building", id: 7 },
      picked: { kind: "rally", lane: 0 },
      placing: null,
      dragging: null,
    };

    const origStringify = JSON.stringify;
    let stringifyCalls = 0;
    JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
      stringifyCalls++;
      return origStringify(...args);
    }) as typeof JSON.stringify;
    try {
      overlay.draw(model);
      expect(stringifyCalls).toBe(0);
    } finally {
      JSON.stringify = origStringify;
    }
  });

  test("Scoreboard updates cells in place on 1 ms ping jitter without rebuilding 64 <tr> nodes or calling JSON.stringify", () => {
    const d = (dom = installFakeDom());
    const { sim, players } = createMatch({ mode: "tdm", map: mapById("dust-yard"), bots: [31, 32], options: { players: [{ name: "Ada", team: 0 }] } });
    const mount = d.document.querySelector<FakeElement>("#ui")!;
    const board = new Scoreboard(mount as unknown as HTMLElement, "Dust Yard");
    board.show(true);
    const adaId = players[0]!;
    board.render(sim.state, adaId, null, new Map([[adaId, 42]]));

    const rowsBefore = d.document.querySelectorAll<FakeElement>(".score-row");
    expect(rowsBefore).toHaveLength(64);
    const bodies = d.document.querySelectorAll<FakeElement>("tbody");
    let replaceCalls = 0;
    for (const b of bodies) {
      const orig = b.replaceChildren.bind(b);
      b.replaceChildren = (...nodes: Parameters<typeof orig>) => {
        replaceCalls++;
        orig(...nodes);
      };
    }

    const origStringify = JSON.stringify;
    let stringifyCalls = 0;
    JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
      stringifyCalls++;
      return origStringify(...args);
    }) as typeof JSON.stringify;
    try {
      // 1 ms ping jitter: must update only the ping cell in place with zero <tr> rebuilds and zero JSON.stringify.
      board.render(sim.state, adaId, null, new Map([[adaId, 43]]));
      const rowsAfter = d.document.querySelectorAll<FakeElement>(".score-row");
      expect(replaceCalls).toBe(0);
      expect(stringifyCalls).toBe(0);
      expect(rowsAfter).toHaveLength(64);
      for (let i = 0; i < 64; i++) expect(rowsAfter[i]).toBe(rowsBefore[i]);
      const localRow = d.document.querySelector<FakeElement>(".score-row.is-local")!;
      expect(localRow.querySelector<FakeElement>(".c-ping")!.textContent).toBe("43");

      // Alive -> dead transition updates classes and down icon in place without replacing <tr>.
      const ada = sim.soldier(adaId)!;
      ada.alive = false;
      ada.deaths = 1;
      board.render(sim.state, adaId, null, new Map([[adaId, 210]]));
      expect(replaceCalls).toBe(0);
      expect(d.document.querySelector<FakeElement>(".score-row.is-local")!.classList.contains("is-dead")).toBe(true);
      const deadMark = d.document.querySelector<FakeElement>(".score-row.is-local .score-mark--dead")!;
      expect(deadMark.classList.contains("is-on")).toBe(true);
      expect(deadMark.getAttribute("aria-hidden")).toBe("false");
      const botMark = d.document.querySelector<FakeElement>(".score-row.is-local .score-mark--bot")!;
      expect(botMark.classList.contains("is-on")).toBe(false);
      expect(botMark.getAttribute("aria-hidden")).toBe("true");
      expect(d.document.querySelector<FakeElement>(".score-row.is-local .c-ping")!.dataset.tone).toBe("bad");
    } finally {
      JSON.stringify = origStringify;
    }
  });
});
