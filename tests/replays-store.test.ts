/**
 * Where a player's replays are kept (docs/plan D23): the store's one face
 * (src/client/replays/store.ts) over its backs — memory, a browser's
 * origin-private storage (browser.ts), the desktop app's bridge (desktop.ts)
 * — and the app's side of that bridge: the folder in its profile
 * (desktop/replays.ts, on a file system that only keeps what it is given, and
 * on Node's own in a temporary folder) and the channels that reach it
 * (desktop/bridge.ts). The page never names a path; what a back hands over is
 * read as untrusted data.
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHANNEL, PICK_GAP_MS, serveBridge, type BridgeIpc, type BridgeSender, type ReplayKeeper } from "../desktop/bridge";
import { NODE_REPLAY_FS } from "../desktop/replay-fs";
import { FOLDER_BYTES, FOLDER_FILES, ReplayFolder, type ReplayFs } from "../desktop/replays";
import { isReplayName, REPLAY_BYTES_MOST, REPLAY_NAME, type ReplayBridge } from "../src/client/desktop-api";
import { browserTapes, FOLDER_MOST, StoredTapes, type StoredFile, type StoredFolder } from "../src/client/replays/browser";
import { BridgeTapes, replayBridge } from "../src/client/replays/desktop";
import { MemoryTapes, ReplayStore, type TapeFiles } from "../src/client/replays/store";
import { mapById } from "../src/maps";
import { headerOf, headText, isTapeName, TAPE_FILE_MOST, TAPE_NAME } from "../src/replay/header";
import { TapeRecorder } from "../src/replay/recorder";
import { encodeTape, reheadTape, type TapeMeta } from "../src/replay/tape";
import { createMatch } from "../src/sim/recipe";
import type { ReplayRecipe } from "../src/sim/replay";
import type { CommandSet } from "../src/sim/sim";

const NONE: CommandSet = new Map();
const META: TapeMeta = { build: "test", modeName: "Team Deathmatch", mapName: "Dust Yard", teams: ["Raiders", "Task Force"], players: [], date: "2026-10-02T20:00:00Z", ended: "time", winner: 0, result: "Raiders won", kept: false };

/** A short bot match as a replay file: `minute` of the hour 20:00 it began at, `more`: what else its header says. */
function file(minute: number, more: Partial<TapeMeta> = {}, mode = "tdm"): Uint8Array {
  const recipe: ReplayRecipe = { mode, map: "dust-yard", bots: mode === "dm" ? [2] : [1, 1], seed: 100 + minute, options: { spawnProtection: 0 } };
  const { sim } = createMatch({ ...recipe, map: mapById(recipe.map) });
  const recorder = new TapeRecorder(sim, recipe);
  for (let step = 0; step < 64; step++) {
    sim.step(NONE);
    recorder.record(NONE);
  }
  return encodeTape(recorder.tape()!, { ...META, date: `2026-10-02T20:${String(minute).padStart(2, "0")}:00Z`, ...more });
}

const store = (files: TapeFiles, bound = 3, more: Partial<ConstructorParameters<typeof ReplayStore>[1]> = {}): ReplayStore => new ReplayStore(files, { bound: () => bound, ...more });
const names = async (s: ReplayStore): Promise<string[]> => (await s.list()).map((e) => e.name);

describe("the store's face", () => {
  test("tapes are listed newest first, each by its header; one is opened to be watched, kept by hand, removed", async () => {
    const files = new MemoryTapes();
    const s = store(files, 10);
    for (const minute of [5, 1, 9]) expect((await s.save(file(minute), false)).refused).toBeUndefined();
    const list = await s.list();
    expect(list.map((e) => [e.name, e.header.date, e.header.kept, e.problem])).toEqual([
      ["20261002-200900-tdm-dust-yard.scrim-replay", "2026-10-02T20:09:00Z", false, null],
      ["20261002-200500-tdm-dust-yard.scrim-replay", "2026-10-02T20:05:00Z", false, null],
      ["20261002-200100-tdm-dust-yard.scrim-replay", "2026-10-02T20:01:00Z", false, null],
    ]);
    expect(list[0]!.header).toMatchObject({ modeName: "Team Deathmatch", mapName: "Dust Yard", result: "Raiders won", steps: 64 });
    expect(s.known).toEqual(list);
    const opened = await s.open(list[1]!.name);
    expect(opened.refused).toBeUndefined();
    expect([opened.replay?.steps, opened.replay?.recipe.seed]).toEqual([64, 105]);
    // Kept by hand: its header says so, under a name of the store's making; and back again.
    const kept = await s.keep(list[1]!.name, true);
    expect([kept?.header.kept, kept?.name, (await s.list()).find((e) => e.header.date === "2026-10-02T20:05:00Z")?.header.kept]).toEqual([true, "20261002-200500-tdm-dust-yard-2.scrim-replay", true]);
    expect((await s.keep(kept!.name, false))?.name).toBe("20261002-200500-tdm-dust-yard.scrim-replay");
    expect(files.names.length).toBe(3);
    expect(await s.remove(list[0]!.name)).toBe(true);
    expect(await s.remove(list[0]!.name)).toBe(false);
    expect(await names(s)).toEqual(["20261002-200500-tdm-dust-yard.scrim-replay", "20261002-200100-tdm-dust-yard.scrim-replay"]);
    // Two tapes of the same second, mode and map: each has a name.
    await s.save(file(1), false);
    expect((await names(s)).slice(1)).toEqual(["20261002-200100-tdm-dust-yard.scrim-replay", "20261002-200100-tdm-dust-yard-2.scrim-replay"]);
  });

  test("of the tapes kept by themselves only the newest stay — as many as the setting says; one kept by hand stays", async () => {
    let bound = 3;
    const s = new ReplayStore(new MemoryTapes(), { bound: () => bound });
    expect((await s.save(file(0), true)).name).toBe("20261002-200000-tdm-dust-yard.scrim-replay");
    for (let minute = 1; minute <= 6; minute++) await s.save(file(minute), false);
    expect((await s.list()).map((e) => [e.header.date.slice(14, 16), e.header.kept])).toEqual([["06", false], ["05", false], ["04", false], ["00", true]]);
    // An older one kept by itself now is at once past the bound: it does not stay.
    expect((await s.save(file(2), false)).refused).toBeUndefined();
    expect((await names(s)).length).toBe(4);
    // The setting lowered: the next one kept by itself takes the oldest with it.
    bound = 1;
    await s.save(file(7), false);
    expect((await s.list()).map((e) => e.header.date.slice(14, 16))).toEqual(["07", "00"]);
    // None kept by themselves: said, and nothing is kept — by hand still is.
    bound = 0;
    expect((await s.save(file(8), false)).refused).toBe("No replays are kept by themselves (Settings › Game › Replays kept).");
    expect((await s.save(file(9), true)).refused).toBeUndefined();
    expect((await s.list()).map((e) => e.header.date.slice(14, 16))).toEqual(["09", "07", "00"]);
  });

  test("what is no replay is not kept, and what another build's content made is listed and not played — each said in a sentence", async () => {
    const files = new MemoryTapes();
    const s = store(files);
    expect((await s.save(new Uint8Array([1, 2, 3]), true)).refused).toBe("This is not a replay file: it does not begin with a replay's header.");
    const whole = file(1);
    expect((await s.save(whole.subarray(0, whole.length - 20), true)).refused).toContain("cut short");
    expect(files.names).toEqual([]);
    // Another build's: its header is changed by hand, as an older file's would read.
    const bytes = file(2);
    const start = bytes.indexOf(0x0a) + 1;
    const header = { ...headerOf(headText(bytes))!, content: "0badf00d", build: "0.0.1 (old)" };
    const line = new TextEncoder().encode(`${JSON.stringify(header)}\n`);
    const other = new Uint8Array(line.length + bytes.length - start);
    other.set(line);
    other.set(bytes.subarray(start), line.length);
    const kept = await s.save(other, true);
    expect(kept.refused).toBeUndefined();
    const [entry] = await s.list();
    expect(entry!.problem).toContain("It was recorded by build 0.0.1 (old) with other content (0badf00d;");
    const opened = await s.open(entry!.name);
    expect(opened.refused).toContain("with other content (0badf00d;");
    expect(opened.refused).toEndWith("It would not play as it was recorded.");
    // A name that is none, a tape that is gone.
    expect((await s.open("../../etc/passwd")).refused).toBe("There is no such replay.");
    expect((await s.open("20200101-000000-tdm-nowhere.scrim-replay")).refused).toBe("This replay is no longer there.");
    expect([await s.remove("x"), await s.reveal("x"), await s.export("x"), await s.keep("x", true)]).toEqual([false, false, false, null]);
  });

  test("a back that hands over rubbish lists nothing of it: a name that is none, a head that is none, no list at all", async () => {
    const good = file(3);
    const rubbish: TapeFiles = {
      list: async () => [{ name: "../x.scrim-replay", size: 1, head: headText(good) }, { name: "20261002-200300-tdm-dust-yard.scrim-replay", size: Number.NaN, head: headText(good) }, { name: "20261002-200400-tdm-dust-yard.scrim-replay", size: 5, head: "{}" }, null, 7, { name: 3 }] as never,
      read: async () => "not bytes" as never,
      save: async () => "C:\\Windows\\x" as never,
      remove: async () => "yes" as never,
    };
    const s = store(rubbish);
    expect((await s.list()).map((e) => [e.name, e.size])).toEqual([["20261002-200300-tdm-dust-yard.scrim-replay", 0]]);
    expect((await s.open("20261002-200300-tdm-dust-yard.scrim-replay")).refused).toBe("This replay is no longer there.");
    expect((await s.save(good, true)).refused).toContain("could not be kept");
    expect(await s.remove("20261002-200300-tdm-dust-yard.scrim-replay")).toBe(false);
    const broken: TapeFiles = { list: () => Promise.reject(new Error("gone")), read: () => Promise.reject(new Error("gone")), save: () => Promise.reject(new Error("gone")), remove: () => Promise.reject(new Error("gone")) };
    const b = store(broken);
    expect([await b.list(), (await b.open("20261002-200300-tdm-dust-yard.scrim-replay")).refused, (await b.save(good, true)).refused !== undefined, await b.remove("20261002-200300-tdm-dust-yard.scrim-replay")]).toEqual([[], "This replay is no longer there.", true, false]);
  });

  test("a tape is handed out as a file and one is brought in, by whichever way the page has: a download and an upload, or the app's own dialog", async () => {
    const out: [string, number][] = [];
    let offered: Uint8Array | null = file(4);
    const web = store(new MemoryTapes(), 3, { download: (name, bytes) => (out.push([name, bytes.length]), true), upload: async () => offered });
    expect(web.can).toEqual({ reveal: false, export: true, import: true });
    const brought = await web.import();
    expect([brought?.refused, brought?.name, (await web.list())[0]?.header.kept]).toEqual([undefined, "20261002-200400-tdm-dust-yard.scrim-replay", true]);
    expect(await web.export(brought!.name!)).toBe(true);
    // (What is handed out is the file as it is kept: by hand, as its header says.)
    expect(out).toEqual([["20261002-200400-tdm-dust-yard.scrim-replay", reheadTape(offered, { kept: true })!.length]]);
    offered = new TextEncoder().encode("a text file");
    expect((await web.import())?.refused).toContain("not a replay file");
    offered = null;
    expect(await web.import()).toBeNull();
    // The app's dialog: what it copied in is read as any file is, and kept by hand — or does not stay.
    const files = new MemoryTapes();
    let next: Uint8Array | "none" | "refused" = file(6);
    const app = store({ list: () => files.list(), read: (n) => files.read(n), save: (b) => files.save(b), remove: (n) => files.remove(n), reveal: async (n) => files.names.includes(n), pick: async () => (next === "none" ? null : next === "refused" ? { refused: "That file could not be read." } : { name: (await files.save(next))! }) });
    expect(app.can).toEqual({ reveal: true, export: false, import: true });
    const picked = await app.import();
    expect([picked?.refused, (await app.list())[0]?.header.kept, await app.reveal(picked!.name!), await app.export(picked!.name!)]).toEqual([undefined, true, true, false]);
    next = "refused";
    expect((await app.import())?.refused).toBe("That file could not be read.");
    next = "none";
    expect(await app.import()).toBeNull();
    // A file with a replay's header and a body that is none: the app copied it, the page reads it — and it does not stay.
    const bad = file(7);
    bad[bad.length - 1] = bad[bad.length - 1]! ^ 0xff;
    next = bad;
    expect((await app.import())?.refused).toBe("This replay file is damaged: its bytes are not the ones that were written.");
    expect(files.names.length).toBe(1);
  });
});

/** The origin's private storage, as a test keeps it: folders of files in memory. */
function fakeStorage(): { folder: StoredFolder; files: Map<string, Uint8Array>; fail: { write: boolean } } {
  const files = new Map<string, Uint8Array>();
  const fail = { write: false };
  const handle = (name: string): StoredFile => ({
    getFile: async () => {
      const bytes = files.get(name);
      if (!bytes) throw new Error("NotFoundError");
      return { size: bytes.length, slice: (a, b) => ({ text: async () => new TextDecoder().decode(bytes.subarray(a, b)) }), arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer };
    },
    createWritable: async () => ({
      write: async (data) => {
        if (fail.write) throw new Error("QuotaExceededError");
        files.set(name, data.slice());
      },
      close: async () => {},
    }),
  });
  const folder: StoredFolder = {
    keys: async function* () {
      yield* [...files.keys()];
    },
    getFileHandle: async (name, options) => {
      if (!files.has(name) && !options?.create) throw new Error("NotFoundError");
      if (!files.has(name)) files.set(name, new Uint8Array(0));
      return handle(name);
    },
    removeEntry: async (name) => {
      if (!files.delete(name)) throw new Error("NotFoundError");
    },
    getDirectoryHandle: async () => folder,
  };
  return { folder, files, fail };
}

describe("a browser's page: the origin's private storage", () => {
  test("tapes are files of a folder there, under names made of their headers; a file of another name is not a tape", async () => {
    const { folder, files, fail } = fakeStorage();
    const tapes = new StoredTapes(folder);
    const s = store(tapes, 5);
    for (const minute of [2, 4]) await s.save(file(minute), false);
    files.set("notes.txt", new Uint8Array([1]));
    files.set("20261002-209900-tdm-dust-yard.scrim-replay", new TextEncoder().encode("not a header\n"));
    expect(await names(s)).toEqual(["20261002-200400-tdm-dust-yard.scrim-replay", "20261002-200200-tdm-dust-yard.scrim-replay"]);
    expect((await s.open("20261002-200200-tdm-dust-yard.scrim-replay")).replay?.steps).toBe(64);
    expect(await tapes.read("notes.txt")).toBeNull();
    expect(await s.remove("20261002-200200-tdm-dust-yard.scrim-replay")).toBe(true);
    expect([...files.keys()].sort()).toEqual(["20261002-200400-tdm-dust-yard.scrim-replay", "20261002-209900-tdm-dust-yard.scrim-replay", "notes.txt"]);
    // A storage that is full: nothing half written stays, and the store says it was not kept.
    fail.write = true;
    expect((await s.save(file(8), true)).refused).toContain("could not be kept");
    expect([...files.keys()].some((n) => n.startsWith("20261002-2008"))).toBe(false);
    // A folder that holds as many as it may takes no more.
    fail.write = false;
    for (let i = 0; i < FOLDER_MOST; i++) files.set(`20200101-${String(i).padStart(6, "0")}-tdm-x.scrim-replay`, new Uint8Array(1));
    expect(await tapes.save(file(9))).toBeNull();
  });

  test("a page given no storage keeps its tapes for as long as it lives, and says so", async () => {
    for (const storage of [undefined, {}, { getDirectory: () => Promise.reject(new Error("SecurityError")) }]) {
      const tapes = await browserTapes(storage);
      expect(tapes.fleeting).toBe(true);
      const s = store(tapes);
      await s.save(file(1), true);
      expect([s.fleeting, (await s.list()).length]).toEqual([true, 1]);
    }
    const { folder } = fakeStorage();
    const kept = await browserTapes({ getDirectory: async () => folder });
    expect([kept instanceof StoredTapes, kept.fleeting]).toEqual([true, undefined]);
  });
});

/** A file system that only keeps what it is given: paths to bytes. */
function fakeFs(): { fs: ReplayFs; files: Map<string, Uint8Array>; writes: string[] } {
  const files = new Map<string, Uint8Array>();
  const writes: string[] = [];
  const fs: ReplayFs = {
    names: (dir) => [...files.keys()].filter((p) => p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes("/")).map((p) => p.slice(dir.length + 1)),
    size: (path) => files.get(path)?.length ?? null,
    head: (path, most) => files.get(path)?.subarray(0, most) ?? null,
    read: (path) => files.get(path)?.slice() ?? null,
    write: (path, bytes) => {
      writes.push(path);
      if (files.has(path)) return false;
      files.set(path, bytes.slice());
      return true;
    },
    remove: (path) => files.delete(path),
  };
  return { fs, files, writes };
}

const DIR = "/profile/replays";
const folderOf = (fs: ReplayFs): ReplayFolder => new ReplayFolder(DIR, fs, (dir, name) => `${dir}/${name}`);

describe("the app's folder of replays (desktop/replays.ts)", () => {
  test("a file is named by the app, from its header; only such a name is ever a path, and nothing outside the folder is touched", () => {
    const { fs, files, writes } = fakeFs();
    const folder = folderOf(fs);
    const bytes = file(12);
    const name = folder.save(bytes)!;
    expect(name).toBe("20261002-201200-tdm-dust-yard.scrim-replay");
    expect(writes).toEqual([`${DIR}/${name}`]);
    expect(folder.list()).toEqual([{ name, size: bytes.length, head: headText(bytes) }]);
    expect(folder.read(name)).toEqual(bytes);
    expect(folder.save(bytes)).toBe("20261002-201200-tdm-dust-yard-2.scrim-replay");
    // What is in the folder beside the tapes — and what lies outside it — is never listed, read or removed.
    files.set(`${DIR}/notes.txt`, new Uint8Array([1]));
    files.set("/profile/settings.json", new Uint8Array([2]));
    files.set("/etc/passwd", new Uint8Array([3]));
    for (const bad of ["notes.txt", "../settings.json", "..\\settings.json", "/etc/passwd", `${DIR}/${name}`, `./${name}`, `${name}/..`, `${name}\0`, "", "con", 7, null, undefined, { name }]) {
      expect([bad, folder.path(bad), folder.read(bad), folder.remove(bad), folder.has(bad)]).toEqual([bad, null, null, false, false]);
    }
    expect(folder.list().map((f) => f.name).sort()).toEqual(["20261002-201200-tdm-dust-yard-2.scrim-replay", "20261002-201200-tdm-dust-yard.scrim-replay"]);
    expect([...files.keys()].sort()).toEqual(["/etc/passwd", "/profile/replays/20261002-201200-tdm-dust-yard-2.scrim-replay", "/profile/replays/20261002-201200-tdm-dust-yard.scrim-replay", "/profile/replays/notes.txt", "/profile/settings.json"]);
    expect(folder.remove(name)).toBe(true);
    expect([folder.has(name), folder.remove(name)]).toEqual([false, false]);
  });

  test("only a replay file is kept, of a replay's size, in a folder that has room", () => {
    const { fs, files } = fakeFs();
    const folder = folderOf(fs);
    const bytes = file(13);
    for (const bad of [null, "text", [1, 2], new Uint8Array(0), new TextEncoder().encode("{}\n"), bytes.subarray(0, bytes.length - 1), new Uint8Array([...bytes, 0]), new Uint8Array(TAPE_FILE_MOST + 1)]) expect(folder.save(bad)).toBeNull();
    expect(files.size).toBe(0);
    // A header whose words would be a path are no header: the mode and the map are ids.
    const start = bytes.indexOf(0x0a) + 1;
    const header = headerOf(headText(bytes))!;
    for (const change of [{ mode: "../../x" }, { map: "a/b" }, { map: "a\\b" }, { date: "2026-10-02T20:13:45Z/../x" }, { mode: "TDM" }]) {
      const line = new TextEncoder().encode(`${JSON.stringify({ ...header, ...change })}\n`);
      const changed = new Uint8Array(line.length + bytes.length - start);
      changed.set(line);
      changed.set(bytes.subarray(start), line.length);
      expect(folder.save(changed)).toBeNull();
    }
    expect(files.size).toBe(0);
    // Full: by its files, and by its bytes.
    for (let i = 0; i < FOLDER_FILES; i++) files.set(`${DIR}/20200101-${String(i).padStart(6, "0")}-tdm-x.scrim-replay`, new Uint8Array(1));
    expect(folder.save(bytes)).toBeNull();
    expect(folder.list().length).toBe(0);
    files.clear();
    const big = fakeFs();
    big.files.set(`${DIR}/20200101-000000-tdm-x.scrim-replay`, { length: FOLDER_BYTES } as Uint8Array);
    expect(folderOf(big.fs).save(bytes)).toBeNull();
  });

  test("a file the player picked is copied in when it is a replay file, and refused with a sentence when it is not", () => {
    const { fs, files } = fakeFs();
    const folder = folderOf(fs);
    const bytes = file(14);
    files.set("/downloads/a.scrim-replay", bytes);
    files.set("/downloads/b.txt", new TextEncoder().encode("hello\n"));
    files.set("/downloads/cut.scrim-replay", bytes.subarray(0, bytes.length - 10));
    files.set("/downloads/huge.bin", { length: TAPE_FILE_MOST + 1 } as Uint8Array);
    expect(folder.take("/downloads/a.scrim-replay")).toEqual({ name: "20261002-201400-tdm-dust-yard.scrim-replay" });
    expect(folder.take("/downloads/b.txt")).toEqual({ refused: "That is not a replay file: it does not begin with a replay's header." });
    expect(folder.take("/downloads/cut.scrim-replay")).toEqual({ refused: "That replay file is cut short, or not the file that was written." });
    expect(folder.take("/downloads/huge.bin")).toEqual({ refused: "That file is 32 MB: a replay is 32 MB at most." });
    expect(folder.take("/downloads/none")).toEqual({ refused: "That file could not be read." });
    // (The file picked is left where it was.)
    expect(files.has("/downloads/a.scrim-replay")).toBe(true);
  });

  test("on Node's file system: a folder made when it is first written to, files never written over, nothing thrown", () => {
    const dir = mkdtempSync(join(tmpdir(), "scrim-replays-"));
    try {
      const folder = new ReplayFolder(join(dir, "replays"), NODE_REPLAY_FS, join);
      expect([folder.list(), folder.read("20261002-201500-tdm-dust-yard.scrim-replay"), folder.remove("20261002-201500-tdm-dust-yard.scrim-replay")]).toEqual([[], null, false]);
      const bytes = file(15);
      const name = folder.save(bytes)!;
      expect(readdirSync(join(dir, "replays"))).toEqual([name]);
      expect(folder.list()).toEqual([{ name, size: bytes.length, head: headText(bytes) }]);
      expect(folder.read(name)).toEqual(bytes);
      expect(NODE_REPLAY_FS.write(join(dir, "replays", name), new Uint8Array([1]))).toBe(false);
      expect(folder.read(name)).toEqual(bytes);
      // A folder named like a tape is no file.
      writeFileSync(join(dir, "elsewhere.scrim-replay"), bytes);
      expect(folder.take(join(dir, "elsewhere.scrim-replay"))).toEqual({ name: name.replace(".scrim-replay", "-2.scrim-replay") });
      expect([folder.remove(name), folder.has(name), readdirSync(join(dir, "replays")).length]).toEqual([true, false, 1]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

class FakeIpc implements BridgeIpc {
  readonly handlers = new Map<string, (sender: BridgeSender, ...args: unknown[]) => unknown>();
  on(): void {}
  handle(channel: string, handler: (sender: BridgeSender, ...args: unknown[]) => unknown): void {
    this.handlers.set(channel, handler);
  }
  remove(channel: string): void {
    this.handlers.delete(channel);
  }
  invoke(channel: string, sender: BridgeSender, ...args: unknown[]): unknown {
    return this.handlers.get(channel)!(sender, ...args);
  }
}

const PAGE: BridgeSender = { url: "app://scrim/index.html", main: true };

/** The app's side of the bridge over a folder on the fake file system; `asked`: what reached the folder. */
function served(): { ipc: FakeIpc; folder: ReplayFolder; files: Map<string, Uint8Array>; asked: string[]; log: string[]; clock: { at: number }; picks: { next: string | null; opened: number }; release(): void } {
  const { fs, files } = fakeFs();
  const folder = folderOf(fs);
  const asked: string[] = [];
  const log: string[] = [];
  const clock = { at: 10_000 };
  const picks = { next: null as string | null, opened: 0 };
  const keeper: ReplayKeeper = {
    list: () => (asked.push("list"), folder.list()),
    read: (name) => (asked.push(`read ${name}`), folder.read(name)),
    save: (bytes) => (asked.push(`save ${bytes.length}`), folder.save(bytes)),
    remove: (name) => (asked.push(`remove ${name}`), folder.remove(name)),
    reveal: (name) => (asked.push(`reveal ${name}`), folder.has(name)),
    pick: async () => {
      picks.opened++;
      return picks.next === null ? null : folder.take(picks.next);
    },
  };
  const ipc = new FakeIpc();
  const release = serveBridge(ipc, { origin: "app://scrim/", mode: () => "windowed", setMode: (m) => m, quit: () => {}, log: (line) => void log.push(line), now: () => clock.at, replays: keeper });
  return { ipc, folder, files, asked, log, clock, picks, release };
}

describe("the bridge's replays (desktop/bridge.ts)", () => {
  test("the game's own page lists, keeps, reads, shows and removes its replays, by the names the app made", async () => {
    const s = served();
    const bytes = file(20);
    expect(s.ipc.invoke(CHANNEL.replays, PAGE)).toEqual([]);
    const name = s.ipc.invoke(CHANNEL.replaySave, PAGE, bytes) as string;
    expect(name).toBe("20261002-202000-tdm-dust-yard.scrim-replay");
    expect(s.ipc.invoke(CHANNEL.replays, PAGE)).toEqual([{ name, size: bytes.length, head: headText(bytes) }]);
    expect(s.ipc.invoke(CHANNEL.replayRead, PAGE, name)).toEqual(bytes);
    expect(s.ipc.invoke(CHANNEL.replayReveal, PAGE, name)).toBe(true);
    expect(s.ipc.invoke(CHANNEL.replayRemove, PAGE, name)).toBe(true);
    expect(s.ipc.invoke(CHANNEL.replayReveal, PAGE, name)).toBe(false);
    expect(s.log.filter((l) => l.includes("replay"))).toEqual([`bridge: a replay kept: ${name} (${bytes.length} bytes)`]);
  });

  test("a name that is not the app's own never reaches the folder, nor bytes that are no replay's size; another page is answered nothing", async () => {
    const s = served();
    const name = s.ipc.invoke(CHANNEL.replaySave, PAGE, file(21)) as string;
    s.asked.length = 0;
    for (const bad of ["../main.log", "..\\..\\Windows\\win.ini", "C:\\Users\\x\\a.scrim-replay", "/etc/passwd", `replays/${name}`, `${name}\\..\\x`, "20261002-202100-tdm-dust-yard.scrim-replay.lnk", "", null, 5, { toString: () => name }, [name]]) {
      expect([s.ipc.invoke(CHANNEL.replayRead, PAGE, bad), s.ipc.invoke(CHANNEL.replayRemove, PAGE, bad), s.ipc.invoke(CHANNEL.replayReveal, PAGE, bad)]).toEqual([null, false, false]);
    }
    for (const bad of [null, "bytes", [1, 2, 3], { length: 3 }, new ArrayBuffer(8), new Uint8Array(TAPE_FILE_MOST + 1)]) expect(s.ipc.invoke(CHANNEL.replaySave, PAGE, bad)).toBeNull();
    expect(s.asked).toEqual([]);
    expect(s.files.size).toBe(1);
    // A frame inside the page, another page in the window: nothing is listed, read or kept for them.
    for (const other of [{ url: "app://scrim/index.html", main: false }, { url: "https://evil.example/", main: true }, { url: "", main: true }]) {
      expect([s.ipc.invoke(CHANNEL.replays, other), s.ipc.invoke(CHANNEL.replayRead, other, name), s.ipc.invoke(CHANNEL.replaySave, other, file(22)), s.ipc.invoke(CHANNEL.replayRemove, other, name), s.ipc.invoke(CHANNEL.replayReveal, other, name), await s.ipc.invoke(CHANNEL.replayPick, other)]).toEqual([[], null, null, false, false, null]);
    }
    expect([s.asked, s.files.size, s.picks.opened]).toEqual([[], 1, 0]);
    expect(s.log.filter((l) => l.includes("refused")).length).toBeGreaterThan(0);
    // Its lines in the log are few, however often it asks.
    for (let i = 0; i < 200; i++) s.ipc.invoke(CHANNEL.replaySave, PAGE, "junk");
    expect(s.log.length).toBeLessThan(80);
  });

  test("what the preload lets cross is what the app takes: the contract's name and size are the file format's own", async () => {
    expect([REPLAY_NAME.source, REPLAY_NAME.flags, REPLAY_BYTES_MOST]).toEqual([TAPE_NAME.source, TAPE_NAME.flags, TAPE_FILE_MOST]);
    const names = ["20261002-202100-tdm-dust-yard.scrim-replay", "20261002-202100-tdm-dust-yard-2.scrim-replay", "../x.scrim-replay", "a/20261002-202100-tdm-dust-yard.scrim-replay", "20261002-202100-TDM-dust-yard.scrim-replay", `20261002-202100-${"a".repeat(80)}.scrim-replay`, "", null, 7, ["20261002-202100-tdm-dust-yard.scrim-replay"]];
    expect(names.map(isReplayName)).toEqual(names.map(isTapeName));
    expect(names.map(isReplayName)).toEqual([true, true, false, false, false, false, false, false, false, false]);
    // The preload checks with the contract's words alone (tests/desktop-bridge.test.ts holds its imports to three).
    const src = await Bun.file(new URL("../desktop/preload.ts", import.meta.url)).text();
    expect([src.match(/isReplayName\(name\) \?/g)?.length, src.includes("bytes instanceof Uint8Array && bytes.length <= REPLAY_BYTES_MOST ?")]).toEqual([3, true]);
  });

  test("the dialog that picks a file is the app's: one at a time, not in a stream, its answer a name of the app's making", async () => {
    const s = served();
    s.files.set("/downloads/a.scrim-replay", file(23));
    s.picks.next = "/downloads/a.scrim-replay";
    const first = s.ipc.invoke(CHANNEL.replayPick, PAGE) as Promise<unknown>;
    expect(await s.ipc.invoke(CHANNEL.replayPick, PAGE)).toBeNull();
    expect(await first).toEqual({ name: "20261002-202300-tdm-dust-yard.scrim-replay" });
    expect(await s.ipc.invoke(CHANNEL.replayPick, PAGE)).toBeNull();
    expect(s.picks.opened).toBe(1);
    s.clock.at += PICK_GAP_MS;
    s.picks.next = null;
    expect([await s.ipc.invoke(CHANNEL.replayPick, PAGE), s.picks.opened]).toEqual([null, 2]);
    // A folder that fails answers nothing, and throws nothing at the page.
    const broken = new FakeIpc();
    const boom = (): never => {
      throw new Error("EIO");
    };
    serveBridge(broken, { origin: "app://scrim/", mode: () => "windowed", setMode: (m) => m, quit: () => {}, log: () => {}, replays: { list: boom, read: boom, save: boom, remove: boom, reveal: boom, pick: () => Promise.reject(new Error("EIO")) } });
    expect([broken.invoke(CHANNEL.replays, PAGE), broken.invoke(CHANNEL.replayRead, PAGE, "20261002-202300-tdm-dust-yard.scrim-replay"), broken.invoke(CHANNEL.replaySave, PAGE, file(24)), broken.invoke(CHANNEL.replayRemove, PAGE, "20261002-202300-tdm-dust-yard.scrim-replay"), await broken.invoke(CHANNEL.replayPick, PAGE)]).toEqual([[], null, null, false, null]);
    // The window closed: nothing is answered any more.
    s.release();
    expect(s.ipc.handlers.size).toBe(0);
  });

  test("the page's back over the bridge holds what comes back to its shape", async () => {
    const s = served();
    const bridge: ReplayBridge = {
      list: async () => s.ipc.invoke(CHANNEL.replays, PAGE) as never,
      read: async (name) => s.ipc.invoke(CHANNEL.replayRead, PAGE, name) as never,
      save: async (bytes) => s.ipc.invoke(CHANNEL.replaySave, PAGE, bytes) as never,
      remove: async (name) => s.ipc.invoke(CHANNEL.replayRemove, PAGE, name) as never,
      reveal: async (name) => s.ipc.invoke(CHANNEL.replayReveal, PAGE, name) as never,
      pick: async () => (await s.ipc.invoke(CHANNEL.replayPick, PAGE)) as never,
    };
    expect(replayBridge({ replays: bridge })).toBe(bridge);
    expect([replayBridge(null), replayBridge({}), replayBridge({ replays: { list: () => [] } })]).toEqual([null, null, null]);
    const st = store(new BridgeTapes(bridge), 2);
    for (const minute of [30, 31, 32]) await st.save(file(minute), false);
    expect((await st.list()).map((e) => e.header.date.slice(14, 16))).toEqual(["32", "31"]);
    expect(st.can).toEqual({ reveal: true, export: false, import: true });
    expect(await st.reveal((await st.list())[0]!.name)).toBe(true);
    s.files.set("/downloads/a.scrim-replay", reheadTape(file(40), { kept: false })!);
    s.picks.next = "/downloads/a.scrim-replay";
    const brought = await st.import();
    expect([brought?.refused, (await st.list()).map((e) => [e.header.date.slice(14, 16), e.header.kept])]).toEqual([undefined, [["40", true], ["32", false], ["31", false]]]);
    // A bridge that answers rubbish: no list, no bytes, no name.
    const junk = new BridgeTapes({ list: async () => "x" as never, read: async () => [1, 2] as never, save: async () => "../x" as never, remove: async () => 1 as never, reveal: async () => "yes" as never, pick: async () => ({ name: "C:\\x" }) as never });
    expect([await junk.list(), await junk.read("20261002-203000-tdm-dust-yard.scrim-replay"), await junk.save(file(1)), await junk.remove("20261002-203000-tdm-dust-yard.scrim-replay"), await junk.reveal("20261002-203000-tdm-dust-yard.scrim-replay"), await junk.pick()]).toEqual([[], null, null, false, false, null]);
  });
});
