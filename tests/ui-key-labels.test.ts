/**
 * The keys the game prints follow the bindings (src/ui/key-labels.ts; shell.md SH.4): a hint or a key cap names an
 * action by the key it had at first, and once the player gives the action another key, that key is what is printed —
 * in the hint under the crosshair, on the HUD's reminder, on the caps already on the page. The kit's own menu keys
 * are never touched.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { bindId } from "../src/client/config";
import { SettingsHost } from "../src/client/config/host";
import { SettingsStore } from "../src/client/config/store";
import { BINDABLE, CONTEXT, DEFAULT_BINDINGS, type Bindings } from "../src/core/bindings";
import { mapById } from "../src/maps";
import { formatKeys, fromHtml } from "../src/ui/dom";
import { hudModel } from "../src/ui/format";
import { HudView } from "../src/ui/hud-view";
import { WornRow } from "../src/ui/status-row";
import { keyLabel, keyLabels, NO_KEY_LABELS, relabelKeys, UNBOUND_LABEL } from "../src/ui/key-labels";
import { installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { gamesToEnd } from "./game-fixtures";

const games = gamesToEnd();

const bound = (changes: Partial<Bindings>): Bindings => ({ ...DEFAULT_BINDINGS, ...changes });

describe("the labels the bindings give", () => {
  test("with every action on the key it had at first, nothing is printed differently", () => {
    expect(keyLabels(DEFAULT_BINDINGS).size).toBe(0);
    expect(NO_KEY_LABELS.size).toBe(0);
    expect(keyLabel("E", NO_KEY_LABELS)).toBe("E");
  });

  test("an action given another key: its first key's label is printed as the new one's", () => {
    const labels = keyLabels(bound({ use: "KeyF Pad1", reload: "KeyL Pad2" }));
    expect([...labels]).toEqual([
      ["R", "L"],
      ["E", "F"],
    ]);
    expect(keyLabel("E", labels)).toBe("F");
    expect(keyLabel("G", labels)).toBe("G");
  });

  test("two actions that swapped keys print each other's", () => {
    const labels = keyLabels(bound({ use: "KeyR Pad1", reload: "KeyE Pad2" }));
    expect([keyLabel("E", labels), keyLabel("R", labels)]).toEqual(["R", "E"]);
  });

  test("the first key is what a keyboard's player presses: a second key, or a gamepad's button, changes nothing printed", () => {
    expect(keyLabels(bound({ up: "KeyW KeyI", use: "KeyE Pad3" })).size).toBe(0);
    // A mouse button and the wheel are keys too.
    expect(keyLabels(bound({ fire: "Mouse4 Pad7", crouch: "ControlLeft Pad11" }))).toEqual(
      new Map([
        ["C", "Ctrl"],
        ["LMB", "Mouse 4"],
      ]),
    );
  });

  test("an action left with no key prints a dash", () => {
    const labels = keyLabels(bound({ drop: "", flashlight: "Pad12" }));
    expect([keyLabel("G", labels), keyLabel("F", labels)]).toEqual([UNBOUND_LABEL, UNBOUND_LABEL]);
  });

  test("every action that has a key at first has a label of its own: no two share one", () => {
    const first = BINDABLE.map((a) => [...keyLabels({ ...DEFAULT_BINDINGS, [a]: "F9" })]).filter((l) => l.length > 0);
    const labels = first.map((l) => l[0]![0]);
    expect(new Set(labels).size).toBe(labels.length);
    // (But those of a context of their own — the spectator's, which share play's keys and print theirs by action.)
    expect(labels.length).toBe(BINDABLE.filter((a) => CONTEXT[a] === undefined).length);
    expect(keyLabels({ ...DEFAULT_BINDINGS, spectateNext: "KeyJ" }).size).toBe(0);
  });
});

describe("a hint printed through them", () => {
  test("as written when nothing changed: the key caps of the text", () => {
    expect(formatKeys("[E] Pick up Longshot")).toBe("<kbd>E</kbd> Pick up Longshot");
    expect(formatKeys("[W][S] Drive · [Space] Brake", NO_KEY_LABELS)).toBe("<kbd>W</kbd><kbd>S</kbd> Drive · <kbd>Space</kbd> Brake");
    expect(formatKeys("Low ammo — [R] reload")).toBe("Low ammo — <kbd>R</kbd> reload");
    expect(formatKeys("no keys <b>here</b>")).toBe("no keys &lt;b&gt;here&lt;/b&gt;");
  });

  test("a key given away is printed as the key the action has now, and keeps its own label on the cap", () => {
    const labels = keyLabels(bound({ use: "KeyF Pad1" }));
    expect(formatKeys("Hold [E] Pick the lock · 6 s", labels)).toBe('Hold <kbd data-key="E">F</kbd> Pick the lock · 6 s');
    expect(formatKeys("[R] Reload", labels)).toBe("<kbd>R</kbd> Reload");
  });

  test("what is printed is escaped: a key's label is text, never markup", () => {
    const labels = new Map([["E", "<i>"]]);
    expect(formatKeys("[E] & [<x>]", labels)).toBe('<kbd data-key="E">&lt;i&gt;</kbd> &amp; <kbd>&lt;x&gt;</kbd>');
  });
});

describe("the key caps on the page", () => {
  let dom: FakeDom | null = null;
  afterEach(() => {
    games.end();
    dom?.restore();
    dom = null;
  });

  const texts = (root: FakeElement): string[] => (root.querySelectorAll("kbd") as unknown as FakeElement[]).map((k) => k.textContent);

  test("each prints the key its action has now, whatever it was written with; back at first, as written", () => {
    dom = installFakeDom();
    const root = fromHtml(`<p><kbd>W</kbd><kbd>A</kbd> move <kbd>Shift</kbd> walk <kbd>R</kbd> reload <kbd>Esc</kbd> menu</p>`) as unknown as FakeElement;
    relabelKeys(root as unknown as ParentNode, keyLabels(bound({ walk: "ControlLeft", reload: "KeyL" })));
    expect(texts(root)).toEqual(["W", "A", "Ctrl", "L", "Esc"]);
    // Again, with other keys: from the label each cap was written with, not from what it shows.
    relabelKeys(root as unknown as ParentNode, keyLabels(bound({ walk: "KeyR", reload: "ShiftLeft" })));
    expect(texts(root)).toEqual(["W", "A", "R", "Shift", "Esc"]);
    relabelKeys(root as unknown as ParentNode, NO_KEY_LABELS);
    expect(texts(root)).toEqual(["W", "A", "Shift", "R", "Esc"]);
  });

  test("a hint's caps, already printed through the labels, are not translated twice", () => {
    dom = installFakeDom();
    // Use moved to F, the flashlight (F at first) to V: "[E]" is F — and stays F.
    const labels = keyLabels(bound({ use: "KeyF", flashlight: "KeyV" }));
    const hint = fromHtml(`<p>${formatKeys("[E] Open the door", labels)}</p>`) as unknown as FakeElement;
    relabelKeys(hint as unknown as ParentNode, labels);
    expect(texts(hint)).toEqual(["F"]);
  });

  test("the kit's own key caps are left alone", () => {
    dom = installFakeDom();
    const root = fromHtml(`<p><kbd class="k-key">E</kbd><span class="k-key">R</span><kbd>E</kbd></p>`) as unknown as FakeElement;
    relabelKeys(root as unknown as ParentNode, keyLabels(bound({ use: "KeyF" })));
    expect(texts(root)).toEqual(["E", "F"]);
    expect((root.querySelector("span") as unknown as FakeElement).textContent).toBe("R");
  });

  test("the HUD's strip and the worn kit: caps made after the labels were printed are printed through them too", () => {
    dom = installFakeDom("?manual");
    const { game } = games.make({ map: mapById("test-yard"), bots: [0, 1] });
    const me = game.sim.soldier(game.localId)!;
    const hud = new HudView(dom.document.createElement("div") as unknown as HTMLElement);
    const root = hud.root as unknown as FakeElement;
    const strip = (): string[] => texts(root.querySelector('[data-ui="slots"]') as unknown as FakeElement);
    const labels = keyLabels(bound({ slot1: "KeyY", slot3: "KeyU", mask: "KeyB" }));
    // The labels are printed before the strip is first built (a new match, an action already rebound).
    hud.setKeyLabels(labels);
    const model = hudModel(me, game.sim.rules);
    hud.render(model, { hint: "", respawn: null, killer: null });
    // (A key's cap is drawn over what it holds: the keys with something under them.)
    const relabelled: Record<string, string> = { "1": "Y", "3": "U" };
    const shown = model.strip.filter((k) => model.bar.some((t) => t.slot === k.index)).map((k) => relabelled[k.key] ?? k.key);
    expect(shown).toContain("Y");
    expect(strip()).toEqual(shown);
    // The strip is rebuilt (a key that holds something now): every cap still by its action's key.
    const tile = { slot: 4, uid: 9999, kind: "drone", name: "Drone", glyph: null, count: 1, selected: false };
    hud.render({ ...model, strip: [...model.strip, { index: 4, key: "5", owned: true }], bar: [...model.bar, tile] }, { hint: "", respawn: null, killer: null });
    expect(strip()).toEqual([...shown, "5"]);
    // A chip of the worn kit made after a rebind shows the key its action has now.
    const worn = new WornRow(dom.document.createElement("div") as unknown as HTMLElement);
    worn.keys = labels;
    worn.render([{ slot: 0, key: "X", item: "gas-mask", icon: null, label: "Mask", on: false, battery: -1, flat: false }]);
    expect(texts(worn.root as unknown as FakeElement)).toEqual(["B"]);
  });

  test("the HUD: its reminder's caps and its hint follow the bindings as they change", () => {
    dom = installFakeDom();
    const hud = new HudView(dom.document.createElement("div") as unknown as HTMLElement);
    const root = hud.root as unknown as FakeElement;
    const reminder = (): string[] => texts(root.querySelector('[data-ui="keys"]') as unknown as FakeElement);
    expect(reminder()).toEqual(["W", "A", "S", "D", "Shift", "C", "R", "Tab", "Z", "F1", "F2", "Esc"]);
    const host = new SettingsHost(new SettingsStore(null));
    host.set(bindId("crouch"), "ControlLeft Pad11");
    host.set(bindId("up"), "KeyI ArrowUp");
    hud.setKeyLabels(keyLabels(host.bindings()));
    expect(reminder()).toEqual(["I", "A", "S", "D", "Shift", "Ctrl", "R", "Tab", "Z", "F1", "F2", "Esc"]);
    // The stance's cap and the respawn's are the same actions' keys.
    expect((root.querySelector('[data-ui="stance"] kbd') as unknown as FakeElement).textContent).toBe("Ctrl");
    host.reset(bindId("crouch"));
    host.reset(bindId("up"));
    hud.setKeyLabels(keyLabels(host.bindings()));
    expect(reminder()).toEqual(["W", "A", "S", "D", "Shift", "C", "R", "Tab", "Z", "F1", "F2", "Esc"]);
  });
});
