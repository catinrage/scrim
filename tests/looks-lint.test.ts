/**
 * The legacy-id lint (docs/design/foundation.md §2 principle 2, §6 "Content
 * lint"; work package P7a): no gameplay, presentation or bot code names an
 * item. Today's eight ids (content/items-legacy.ts) may appear as strings
 * only where content lives — the sim's definitions (src/sim/content/), the
 * client's looks (src/client/looks/) and the maps (src/maps/: racks and item
 * spawns name what they hold) — and, for the two that are also event names
 * ("flash", "smoke"), where an event is named: `on("flash", …)`,
 * `emit("smoke", …)`, `SimEventMap["flash"]`, an effects counter. The five
 * whose names mean nothing else (the guns and the knife) and "he" are not
 * object keys or properties outside content either (a per-id table).
 *
 * PENDING lists the files other packages clear, each with who: a new file
 * never goes there — look an item up by its id (client/looks `lookOf`, the
 * definitions' ITEMS) and read its style instead.
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { LEGACY_ITEMS } from "../src/sim/content/items-legacy";

const ROOT = `${import.meta.dir}/..`;

/** Where item ids belong: content. */
const CONTENT_ROOTS = ["src/sim/content/", "src/client/looks/", "src/maps/"] as const;

/** Files still naming today's ids, and the package that takes the names away. */
const PENDING: Readonly<Record<string, string>> = {
  "src/sim/bots.ts": "P3c: the bots' BOT tables become the items' own hints (ItemDef.bot)",
  "src/sim/grenades.ts": "P4: FUSE and what goes off come from the projectile's definition",
  "src/sim/types.ts": "the closed unions (GunId, GrenadeKind, WeaponId) go with their last readers (P3c, P4, P7b)",
  "src/audio/catalog.ts": "the WAV catalog: reference sounds, named by the items they are heard with (data, like a map)",
};

const IDS: ReadonlySet<string> = new Set(LEGACY_ITEMS.map((d) => d.id));
/** The ids that name nothing but an item: never a key or a property outside content either. */
const PLAIN_IDS = LEGACY_ITEMS.map((d) => d.id).filter((id) => id !== "flash" && id !== "smoke");
/** Where a string names an event, not an item. */
const EVENT_NAME = /(?:\.(?:on|off|once|count)|\bemit)\(\s*$|SimEventMap\[\s*$/;

interface Scanned {
  /** The code with comments and strings blanked out (lines and columns kept). */
  code: string;
  /** Every string literal without substitutions: its text and where it starts. */
  strings: { text: string; at: number }[];
}

/** Split TypeScript into code and string literals (comments dropped; a template with `${…}` is no literal). */
function scan(src: string): Scanned {
  const out: string[] = [];
  const strings: { text: string; at: number }[] = [];
  let i = 0;
  const blank = (s: string): string => s.replace(/[^\n]/g, " ");
  while (i < src.length) {
    const c = src[i]!;
    const next = src[i + 1];
    if (c === "/" && next === "/") {
      const end = src.indexOf("\n", i);
      const stop = end < 0 ? src.length : end;
      out.push(blank(src.slice(i, stop)));
      i = stop;
    } else if (c === "/" && next === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end < 0 ? src.length : end + 2;
      out.push(blank(src.slice(i, stop)));
      i = stop;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      let substitution = false;
      while (j < src.length && src[j] !== c) {
        if (src[j] === "\\") j++;
        else if (c === "`" && src[j] === "$" && src[j + 1] === "{") substitution = true;
        j++;
      }
      const text = src.slice(i + 1, j);
      if (!substitution) strings.push({ text, at: i });
      out.push(blank(src.slice(i, j + 1)));
      i = j + 1;
    } else {
      out.push(c);
      i++;
    }
  }
  return { code: out.join(""), strings };
}

const lineOf = (text: string, at: number): number => text.slice(0, at).split("\n").length;

/** Where a file names today's items (empty: nowhere). */
function legacyNames(path: string, src: string): string[] {
  const { code, strings } = scan(src);
  const found: string[] = [];
  for (const s of strings) {
    if (!IDS.has(s.text) || EVENT_NAME.test(code.slice(Math.max(0, s.at - 40), s.at))) continue;
    found.push(`${path}:${lineOf(src, s.at)} "${s.text}"`);
  }
  const plain = PLAIN_IDS.join("|");
  for (const m of code.matchAll(new RegExp(`(?<![.\\w$])(${plain})\\s*:(?!:)`, "g"))) found.push(`${path}:${lineOf(src, m.index)} key ${m[1]}`);
  for (const m of code.matchAll(new RegExp(`\\.(${plain})\\b`, "g"))) found.push(`${path}:${lineOf(src, m.index)} .${m[1]}`);
  return found;
}

describe("the legacy-id lint", () => {
  test("no code outside content names one of today's items (event names aside)", async () => {
    const found: string[] = [];
    for await (const path of new Glob("src/**/*.ts").scan({ cwd: ROOT })) {
      if (CONTENT_ROOTS.some((r) => path.startsWith(r)) || PENDING[path] !== undefined) continue;
      found.push(...legacyNames(path, await Bun.file(`${ROOT}/${path}`).text()));
    }
    expect(found).toEqual([]);
  });

  test("every pending file still names one (else it comes off the list), and exists", async () => {
    for (const path of Object.keys(PENDING)) {
      const file = Bun.file(`${ROOT}/${path}`);
      expect({ path, exists: await file.exists() }).toEqual({ path, exists: true });
      expect({ path, names: legacyNames(path, await file.text()).length > 0 }).toEqual({ path, names: true });
    }
  });

  test("it catches an id as a string, a key or a property, and passes event names, comments and other words", () => {
    const hits = (src: string): number => legacyNames("x.ts", src).length;
    expect(hits(`if (e.weapon === "scattergun") pellets();`)).toBe(1);
    expect(hits(`const kind = 'he';`)).toBe(1);
    expect(hits("const t = `knife`;")).toBe(1);
    expect(hits(`const RANGE = { carbine: 22, he: 3 };`)).toBe(2);
    expect(hits(`const g = WEAPON_GEOMETRY.longshot;`)).toBe(1);
    expect(hits(`ev.on("flash", onFlash); ctx.emit("smoke", e); fx.count("flash"); type F = SimEventMap["smoke"];`)).toBe(0);
    expect(hits(`// the carbine's "carbine"\n/* "knife" */ const x = look.flash + stats.smoke;`)).toBe(0);
    expect(hits("const s = `shot-${id}`; const h = \"hello\"; const t = { the: 1, they: 2 };")).toBe(0);
    expect(hits(`const cloud = "smoke";`)).toBe(1);
  });
});
