/**
 * Arcana's scaffolding (docs/plan/milestones/arcana.md "Rules for every batch"): the batches are registered through
 * the two indexes (sim/content/arcana/, client/looks/arcana/), every item is complete — tagged, with a look, a model,
 * an icon and a name —, the sandbox's Give picker lists them under "Arcana" whatever their category, and nothing
 * outside depends on them: no import of a batch's file, no Arcana id in code.
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { ICONS, lookOf, PROJECTILE_LOOKS } from "../src/client/looks";
import { ARCANA_LOOKS } from "../src/client/looks/arcana";
import { areaLookOf } from "../src/client/looks/area-looks";
import { MODELS } from "../src/client/looks/models";
import { ACTORS, AMMO, AREAS, DAMAGE_TYPES, ITEMS, PROFILES, PROJECTILES, STATUSES } from "../src/sim/content";
import { ARCANA_BATCHES, ARCANA_ITEMS, ARCANA_TAG } from "../src/sim/content/arcana";
import type { ItemDef } from "../src/sim/items/types";
import { familyOf, giveFamilies } from "../src/ui/give-picker";

const ROOT = `${import.meta.dir}/..`;

/** Where Arcana's content lives: the only places its ids are written. */
const CONTENT_ROOTS = ["src/sim/content/arcana/", "src/client/looks/arcana/"] as const;

/** The registries' own files, which append a batch's lists: the only importers of the two indexes. */
const IMPORTERS: Readonly<Record<string, readonly string[]>> = {
  "sim/content/arcana": ["src/sim/content/index.ts"],
  "client/looks/arcana": ["src/client/looks/index.ts", "src/ui/item-guides.ts", "src/client/looks/models.ts", "src/client/looks/area-looks.ts", "src/client/looks/status-looks.ts", "src/client/looks/actor-looks.ts"],
};

/** TypeScript without its comments (strings kept: a `//` inside one is rare enough in this code to check by hand). */
const uncommented = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

async function sources(): Promise<{ path: string; code: string }[]> {
  const out: { path: string; code: string }[] = [];
  for await (const raw of new Glob("src/**/*.ts").scan({ cwd: ROOT })) {
    const path = raw.replaceAll("\\", "/");
    out.push({ path, code: uncommented(await Bun.file(`${ROOT}/${path}`).text()) });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

describe("Arcana's registration", () => {
  test("each batch has its definitions and its looks under the same name, in the same order", () => {
    expect(ARCANA_LOOKS.map((b) => b.id)).toEqual(ARCANA_BATCHES.map((b) => b.id));
    expect(new Set(ARCANA_BATCHES.map((b) => b.id)).size).toBe(ARCANA_BATCHES.length);
  });

  test("whatever a batch brings is in its registry", () => {
    for (const b of ARCANA_BATCHES) {
      for (const d of b.ammo ?? []) expect(AMMO.get(d.id)).toBe(d);
      for (const d of b.items ?? []) expect(ITEMS.get(d.id)).toBe(d);
      for (const d of b.projectiles ?? []) expect(PROJECTILES.get(d.id)).toBe(d);
      for (const d of b.areas ?? []) expect(AREAS.get(d.id)).toBe(d);
      for (const d of b.statuses ?? []) expect(STATUSES.get(d.id)).toBe(d);
      for (const d of b.actors ?? []) expect(ACTORS.get(d.id)).toBe(d);
      for (const d of b.damageTypes ?? []) expect(DAMAGE_TYPES.get(d.id)).toBe(d);
      for (const d of b.profiles ?? []) expect(PROFILES.get(d.id)).toBe(d);
    }
  });

  test("every item is complete: the tag, a name, a look with a model that exists and an icon of its own", () => {
    for (const d of ARCANA_ITEMS) {
      const look = lookOf(d.id);
      const facts = { id: d.id, tagged: d.tags.includes(ARCANA_TAG), named: d.name.length > 0, look: look !== undefined, model: look ? MODELS.has(look.model) : false, icon: look ? ICONS.has(look.icon) : false };
      expect(facts).toEqual({ id: d.id, tagged: true, named: true, look: true, model: true, icon: true });
    }
  });

  test("what a batch's looks dress exists: a look's item, a projectile look's projectile and model, an area look's area", () => {
    for (const b of ARCANA_LOOKS) {
      for (const l of b.looks ?? []) expect({ id: l.id, item: ITEMS.has(l.id) }).toEqual({ id: l.id, item: true });
      for (const l of b.projectileLooks ?? []) {
        expect({ id: l.id, projectile: PROJECTILES.has(l.id), model: MODELS.has(l.model) }).toEqual({ id: l.id, projectile: true, model: true });
        expect(PROJECTILE_LOOKS.get(l.id)).toBe(l);
      }
      for (const [id, look] of Object.entries(b.areaLooks ?? {})) {
        expect({ id, area: AREAS.has(id) }).toEqual({ id, area: true });
        expect(areaLookOf(id)).toEqual(look);
      }
      for (const l of b.statusLooks ?? []) expect({ id: l.id, status: STATUSES.has(l.id), icon: ICONS.has(l.icon) }).toEqual({ id: l.id, status: true, icon: true });
    }
  });
});

describe("Arcana in the sandbox's Give picker", () => {
  test("its items are listed under Arcana, last of the families, whatever their category or their other tags", () => {
    const base = ITEMS.get("sidearm");
    const odd: ItemDef = { ...base, id: "x-wand", name: "X", tags: ["pistol", ARCANA_TAG] };
    expect(familyOf(odd)).toBe("Arcana");
    expect(familyOf(base)).toBe("Pistols");
    const families = giveFamilies([base, odd]);
    expect(families.map((f) => f.label)).toEqual(["Pistols", "Arcana"]);
    for (const d of ARCANA_ITEMS) expect({ id: d.id, family: familyOf(d) }).toEqual({ id: d.id, family: "Arcana" });
    const listed = giveFamilies().find((f) => f.label === "Arcana")?.items.map((i) => i.id) ?? [];
    expect(listed).toEqual(ARCANA_ITEMS.map((d) => d.id));
  });
});

describe("nothing outside depends on Arcana", () => {
  test("only the registries' own files import the two indexes, and nothing imports a batch's file", async () => {
    const bad: string[] = [];
    for (const { path, code } of await sources()) {
      if (CONTENT_ROOTS.some((r) => path.startsWith(r))) continue;
      for (const m of code.matchAll(/from\s+"([^"]+)"/g)) {
        const target = new URL(m[1]!, `file:///${path}`).pathname.slice(1);
        for (const [folder, allowed] of Object.entries(IMPORTERS)) {
          const at = `src/${folder}`;
          if (target !== at && !target.startsWith(`${at}/`)) continue;
          // The index itself (".../arcana" or ".../arcana/index"), from a file that registers it.
          const index = target === at || target === `${at}/index`;
          if (!index || !allowed.includes(path)) bad.push(`${path} imports ${m[1]}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  test("no code outside its two folders names an Arcana id", async () => {
    const ids = new Set<string>();
    for (const b of ARCANA_BATCHES) for (const list of [b.ammo, b.items, b.projectiles, b.areas, b.statuses, b.damageTypes, b.profiles, b.actors]) for (const d of list ?? []) ids.add(d.id);
    const bad: string[] = [];
    for (const { path, code } of await sources()) {
      if (CONTENT_ROOTS.some((r) => path.startsWith(r))) continue;
      for (const m of code.matchAll(/(["'`])([a-z0-9-]+)\1/g)) if (ids.has(m[2]!)) bad.push(`${path} names "${m[2]}"`);
    }
    expect(bad).toEqual([]);
  });
});
