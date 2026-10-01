import { describe, expect, test } from "bun:test";
import { posix } from "node:path";
import { CARRIED_FILE, carryOverSettings, carryState, settingsPage, withSettingsPage, type SettingsPage } from "../desktop/settings-carry";

const OLD = "app://old-name";
const NEW = "app://new-name";

/** A window as the carry-over uses it: pages on origins, each origin with its own localStorage (the scripts really run). */
function fakeWindow(stored: Record<string, Record<string, string>>, slow: (step: string) => boolean = () => false) {
  const stores = new Map(Object.entries(stored).map(([origin, items]) => [origin, new Map(Object.entries(items))]));
  const steps: string[] = [];
  let origin = "";
  const storage = (items: Map<string, string>) => ({
    get length() {
      return items.size;
    },
    key: (i: number) => [...items.keys()][i] ?? null,
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, String(v)),
  });
  const step = <T>(name: string, work: () => T): Promise<T> => {
    steps.push(name);
    return slow(name) ? new Promise<T>(() => {}) : Promise.resolve().then(work);
  };
  const page: SettingsPage = {
    load: (url) =>
      step(`load ${url}`, () => {
        const u = new URL(url);
        origin = `${u.protocol}//${u.host}`;
      }),
    run: (code) =>
      step(`run on ${origin}`, () => {
        if (!stores.has(origin)) stores.set(origin, new Map());
        return new Function("localStorage", `return ${code};`)(storage(stores.get(origin)!)) as unknown;
      }),
  };
  return { page, steps, items: (o: string) => Object.fromEntries(stores.get(o) ?? []) };
}

describe("the game's settings follow the bundled build to a new origin (desktop/settings-carry.ts)", () => {
  test("what the old origin's localStorage holds is written to the new one; the old one keeps it", async () => {
    const w = fakeWindow({ [OLD]: { "scrim:settings:v1": '{"volumeMaster":0.35}', other: "it's \"quoted\"\n " } });
    expect(await carryOverSettings(w.page, OLD, NEW)).toEqual({ found: 2, written: 2 });
    expect(w.items(NEW)).toEqual(w.items(OLD));
    expect(w.items(OLD)["scrim:settings:v1"]).toBe('{"volumeMaster":0.35}');
    expect(w.steps).toEqual([`load ${settingsPage(OLD)}`, `run on ${OLD}`, `load ${settingsPage(NEW)}`, `run on ${NEW}`]);
  });

  test("what the new origin already holds is not overwritten", async () => {
    const w = fakeWindow({ [OLD]: { a: "old a", b: "old b" }, [NEW]: { a: "new a" } });
    expect(await carryOverSettings(w.page, OLD, NEW)).toEqual({ found: 2, written: 1 });
    expect(w.items(NEW)).toEqual({ a: "new a", b: "old b" });
  });

  test("nothing on the old origin: the new one's page is not even opened", async () => {
    const w = fakeWindow({ [NEW]: { a: "1" } });
    expect(await carryOverSettings(w.page, OLD, NEW)).toEqual({ found: 0, written: 0 });
    expect(w.steps).toEqual([`load ${settingsPage(OLD)}`, `run on ${OLD}`]);
  });

  test("a page that answers something else than key and value pairs holds nothing", async () => {
    const answers: unknown[] = [null, "text", [["k"]], [["k", 1]], [[1, "v"]], { k: "v" }];
    for (const answer of answers) {
      const page: SettingsPage = { load: async () => {}, run: async () => answer };
      expect(await carryOverSettings(page, OLD, NEW)).toEqual({ found: 0, written: 0 });
    }
  });

  test("a step that does not answer in time fails the carry-over, and nothing more is done in the window", async () => {
    for (const stuck of [`load ${settingsPage(OLD)}`, `run on ${OLD}`, `load ${settingsPage(NEW)}`, `run on ${NEW}`]) {
      const w = fakeWindow({ [OLD]: { a: "1" } }, (step) => step === stuck);
      await expect(carryOverSettings(w.page, OLD, NEW, 20)).rejects.toThrow("no answer in 20 ms");
      expect(w.steps.at(-1)).toBe(stuck);
    }
  });

  test("a step that fails fails the carry-over with its error", async () => {
    const page: SettingsPage = { load: () => Promise.reject(new Error("ERR_FAILED (-2)")), run: async () => [] };
    await expect(carryOverSettings(page, OLD, NEW)).rejects.toThrow("ERR_FAILED");
  });

  test("due once per profile, and only in a profile that held data before this start", () => {
    const profile = "/appdata/App";
    const state = (...files: string[]) => carryState(profile, (path) => files.includes(path), posix.join);
    expect(state()).toBe("none");
    expect(state(`${profile}/main.log`)).toBe("none");
    expect(state(`${profile}/Local Storage`)).toBe("due");
    expect(state(`${profile}/Local Storage`, `${profile}/${CARRIED_FILE}`)).toBe("done");
    expect(state(`${profile}/${CARRIED_FILE}`)).toBe("done");
  });

  test("the settings page: an empty page on any host, with no script, in the window's colour; every other URL is the game's", async () => {
    const handle = withSettingsPage("#120d08", async (req) => new Response(`game: ${req.url}`));
    for (const origin of [OLD, NEW]) {
      const res = await handle({ url: settingsPage(origin), method: "GET" });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toStartWith("text/html");
      const html = await res.text();
      expect(html).toContain("background:#120d08");
      expect(html).not.toContain("<script");
    }
    expect(await (await handle({ url: `${NEW}/`, method: "GET" })).text()).toBe(`game: ${NEW}/`);
    expect(await (await handle({ url: `${NEW}/index.html?x=${encodeURIComponent(settingsPage(NEW))}`, method: "GET" })).text()).toStartWith("game: ");
    expect(await (await handle({ url: "not a url", method: "GET" })).text()).toBe("game: not a url");
  });
});
