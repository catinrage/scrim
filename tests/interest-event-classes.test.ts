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

/** The members of interface `name` in source file `file`: two spaces, a name, a colon (their own fields are indented further). */
async function membersOf(file: string, name: string): Promise<string[]> {
  const src = await Bun.file(new URL(file, import.meta.url)).text();
  const from = src.indexOf(`export interface ${name} `);
  const to = src.indexOf("\n}\n", from);
  expect({ name, found: from > 0 && to > from }).toEqual({ name, found: true });
  return [...src.slice(from, to).matchAll(/^ {2}([A-Za-z]\w*): /gm)].map((m) => m[1]!);
}

/**
 * The event types as the sim declares them: the keys of `SimEventMap` (src/sim/events.ts) and of every interface it
 * extends (a batch's events live in a file of their own beside it: src/sim/events-sonic.ts), read off the source.
 */
async function declaredTypes(): Promise<string[]> {
  const src = await Bun.file(new URL("../src/sim/events.ts", import.meta.url)).text();
  const head = /export interface SimEventMap(?: extends ([\w, ]+))? \{/.exec(src);
  expect(head).not.toBeNull();
  const out = await membersOf("../src/sim/events.ts", "SimEventMap");
  for (const base of (head![1] ?? "").split(",").map((n) => n.trim()).filter((n) => n !== "")) {
    // Where it is imported from, as events.ts says.
    const from = new RegExp(`import type \\{[^}]*\\b${base}\\b[^}]*\\} from "(\\./[\\w-]+)"`).exec(src);
    expect({ base, imported: from !== null }).toEqual({ base, imported: true });
    out.push(...(await membersOf(`../src/sim/${from![1]!.slice(2)}.ts`, base)));
  }
  return out;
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
      // Heard how far: its own reach, or — a shot's, a step's, a reload's, a decoy's — its `sound` record's.
      if (to === "heard") expect({ type, sound: (rule.sound !== undefined) !== (rule.as !== undefined) }).toEqual({ type, sound: true });
      if (rule.bodiless) expect({ type, as: rule.as !== undefined }).toEqual({ type, as: true });
      if (to === "owner") expect({ type, of: !!rule.of }).toEqual({ type, of: true });
      if (to === "team") expect({ type, side: !!rule.side }).toEqual({ type, side: true });
      if (to === "public" || to === "server") expect({ type, bare: !rule.at && !rule.sound && !rule.hush }).toEqual({ type, bare: true });
      // Only a sound is hushed.
      if (rule.hush) expect({ type, heard: to === "heard" }).toEqual({ type, heard: true });
    }
  });

  test("the classes as they stand: what everyone gets is short, and nothing of a body or a place is in it", () => {
    const by = (c: EventClass): string[] => Object.keys(rules).filter((type) => rules[type]!.to === c).sort();
    // (A flag's news names its place: the flag's own, which everyone knows wherever it is — sim/interest/kinds.ts.)
    expect(by("public")).toEqual(["beacon", "control", "flag", "leave", "mode", "nightfall", "presence", "reset", "round", "roundReset", "strike"]);
    expect(by("owner")).toEqual(["buildRefused", "callRefused", "cursorClick", "deployRefused", "give", "money", "pingRefused", "whizz"]);
    expect(by("team")).toEqual(["decoy", "echo", "mineSpotted", "ping", "sighting"]);
    // The world's own word of a thing or a tile, which the filter says itself, and the filter's own three.
    expect(by("server")).toEqual(["areaEnd", "entity", "entityEnd", "heard", "kill", "remains", "smokeEnd", "tile"]);
    // What is heard as a `sound` (sim/sounds.ts): the three a decoy can make, and a decoy's own.
    expect(Object.keys(rules).filter((type) => rules[type]!.as !== undefined).sort()).toEqual(["reload", "shot", "sound", "step"]);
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
      // A death's names are the kill feed's, and everyone's; a sound with no body is nobody's by the filter's own hand
      // (sim/interest/events-for.ts: tests/interest-decoy.test.ts holds it).
      if (type === "death" || rule.bodiless) continue;
      const hush = (rule.hush ?? {}) as Record<string, unknown>;
      const sample = rule.of ? naming.filter((k) => new RegExp(`\\be\\.${k}\\b`).test(String(rule.of))) : [];
      for (const key of sample) if (hush[key] !== -1) told.push(`${type}.${key}`);
    }
    expect(told).toEqual([]);
  });
});
