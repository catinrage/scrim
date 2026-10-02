/**
 * Every event type has a class (sim/interest/event-classes.ts; docs/plan principle 6, M7): who may know of it —
 * everyone, whoever sees or hears it, its side, its owner, nobody. A type added to src/sim/events.ts without a rule
 * fails here by name (and does not compile: the table is typed by the events), so nothing new is ever sent to
 * everyone by default.
 */
import { describe, expect, test } from "bun:test";
import { EVENT_FIELDS } from "./golden/format";
import type { SimEventType } from "../src/sim/events";
import { classOf, EVENT_RULES, ruleOf, type EventClass, type EventRule } from "../src/sim/interest/event-classes";

/** The event types as src/sim/events.ts declares them: the keys of `SimEventMap`, read off the source. */
async function declaredTypes(): Promise<string[]> {
  const src = await Bun.file(new URL("../src/sim/events.ts", import.meta.url)).text();
  const from = src.indexOf("export interface SimEventMap {");
  const to = src.indexOf("\nexport type SimEventType", from);
  expect(from).toBeGreaterThan(0);
  expect(to).toBeGreaterThan(from);
  // A member of the interface: two spaces, its name, a colon (its own fields are indented further).
  return [...src.slice(from, to).matchAll(/^ {2}([A-Za-z]\w*): /gm)].map((m) => m[1]!);
}

const CLASSES: readonly EventClass[] = ["public", "seen", "heard", "team", "owner", "server"];
const rules = EVENT_RULES as unknown as Readonly<Record<string, EventRule<SimEventType>>>;

describe("every event type has a class", () => {
  test("each type src/sim/events.ts declares has a rule; no rule is left of a type that is gone", async () => {
    const declared = await declaredTypes();
    expect(declared.length).toBeGreaterThan(90);
    // (The golden master's thirty are among them: the parse reads the interface.)
    for (const type of Object.keys(EVENT_FIELDS)) expect(declared).toContain(type);
    const unclassed = declared.filter((type) => !Object.hasOwn(rules, type));
    expect({ "event types without a class in src/sim/interest/event-classes.ts (public, seen, heard, team, owner or server)": unclassed }).toEqual({
      "event types without a class in src/sim/interest/event-classes.ts (public, seen, heard, team, owner or server)": [],
    });
    expect(Object.keys(rules).filter((type) => !declared.includes(type))).toEqual([]);
  });

  test("a type no rule knows is the server's: what is not classed is not sent", () => {
    expect(ruleOf("no-such-event").to).toBe("server");
    expect(ruleOf("toString").to).toBe("server");
  });

  test("each rule says what its class needs: a seen one where, a heard one how far, a side's whose, an owner's who", () => {
    for (const [type, rule] of Object.entries(rules)) {
      const to = rule.to;
      if (typeof to === "function") {
        // Classed by what it says (a heist's): it has everything any of its classes asks.
        expect({ type, of: !!rule.of, side: !!rule.side, at: !!rule.at, sound: rule.sound !== undefined }).toEqual({ type, of: true, side: true, at: true, sound: true });
        continue;
      }
      expect(CLASSES).toContain(to);
      const placed = !!(rule.at || rule.line || rule.body || rule.thing);
      if (to === "seen" || to === "heard") expect({ type, placed }).toEqual({ type, placed: true });
      if (to === "heard") expect({ type, sound: rule.sound !== undefined }).toEqual({ type, sound: true });
      if (to === "owner") expect({ type, of: !!rule.of }).toEqual({ type, of: true });
      if (to === "team") expect({ type, side: !!rule.side }).toEqual({ type, side: true });
      if (to === "public" || to === "server") expect({ type, bare: !rule.at && !rule.sound && !rule.hush }).toEqual({ type, bare: true });
      // Only a sound is hushed.
      if (rule.hush) expect({ type, heard: to === "heard" }).toEqual({ type, heard: true });
    }
  });

  test("the classes as they stand: what everyone gets is short, and nothing of a body or a place is in it", () => {
    const by = (c: EventClass): string[] => Object.keys(rules).filter((type) => rules[type]!.to === c).sort();
    expect(by("public")).toEqual(["control", "leave", "mode", "reset"]);
    expect(by("owner")).toEqual(["buildRefused", "callRefused", "deployRefused", "give", "pingRefused", "whizz"]);
    expect(by("team")).toEqual(["mineSpotted", "ping", "sighting"]);
    // The world's own word of a thing or a tile, which the filter says itself, and the filter's own two.
    expect(by("server")).toEqual(["areaEnd", "entity", "entityEnd", "kill", "smokeEnd", "sound", "tile"]);
    expect(by("seen").length + by("heard").length).toBeGreaterThan(70);
    // A heist's is classed by what it says.
    const heist = (what: string): EventClass => classOf("heist", { what, phase: "", by: -1, target: -1, entityId: -1, x: 0, y: 0, value: 0, note: "" });
    expect([heist("phase"), heist("won"), heist("sighted"), heist("suspicious"), heist("safe"), heist("caught")]).toEqual(["public", "public", "team", "team", "heard", "heard"]);
  });

  test("a hearer never learns who: every heard event that names a soldier names nobody once hushed", () => {
    const naming = ["soldierId", "attackerId", "ownerId", "owner", "pilotId", "by", "killerId"];
    const told: string[] = [];
    for (const [type, rule] of Object.entries(rules)) {
      if (rule.to !== "heard" || typeof rule.hush === "function") continue;
      // A death's names are the kill feed's, and everyone's.
      if (type === "death") continue;
      const hush = (rule.hush ?? {}) as Record<string, unknown>;
      const sample = rule.of ? naming.filter((k) => new RegExp(`\\be\\.${k}\\b`).test(String(rule.of))) : [];
      for (const key of sample) if (hush[key] !== -1) told.push(`${type}.${key}`);
    }
    expect(told).toEqual([]);
  });
});
