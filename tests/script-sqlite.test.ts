import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sqliteDatabases } from "../server/sqlite";
import { statementsOf } from "../server/sqlite-policy";
import { hostScripts } from "../server/scripts";
import { ScriptHost } from "../src/script/host/host";
import { mapById } from "../src/maps";
import { encodeReplay, parseReplay, playReplay, ReplayRecorder, type ReplayRecipe } from "../src/sim/replay";
import { example, hostedMatch, NONE, source } from "./script-host-fixtures";
const dirs: string[] = [];
const hosts: ScriptHost[] = [];
const dbs: ReturnType<typeof sqliteDatabases>[] = [];
afterEach(() => {
  for (const h of hosts.splice(0)) h.close();
  for (const d of dbs.splice(0)) d.close?.();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});
const openDb = (dir: string) => { const db = sqliteDatabases(dir); dbs.push(db); return db; };
const directory = () => { const d = mkdtempSync(join(tmpdir(), "scrim-sqlite-")); dirs.push(d); return d; };
const recipe: ReplayRecipe = { mode: "dm", map: "dust-yard", bots: [2], seed: 157 };
const SCHEMA = "CREATE TABLE IF NOT EXISTS players (name TEXT PRIMARY KEY, visits INTEGER NOT NULL)";
const code = `import { database, store, hook } from "scrim";
 database.execute(${JSON.stringify(SCHEMA)});
 hook("postStep", () => { const r = database.transaction([
 {sql:"INSERT INTO players VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET visits=visits+1",params:["Ada"]},
 {sql:"SELECT visits FROM players WHERE name = ?", params:["Ada"]}]); store.set("visits",r[1].rows[0].visits); });`;
const query = (db: ReturnType<typeof sqliteDatabases>, id: string, sql: string, params: unknown = []) => JSON.parse(db.execute(id, JSON.stringify([{ sql, params }])));

describe("built-in SQLite", () => {
 test("real hosts persist across close/restart, game ids isolate files, values bind without injection", async () => {
   const root = directory();
   const make = () => hostScripts([], () => {}, () => false, root, [source("visits", code)]);
   const first = await make(); hosts.push(first);
   // Use the same production factory/options and lifecycle (attachSet + close), with real QuickJS.
   const { createMatch } = await import("../src/sim/recipe");
   const a = createMatch({ ...recipe, map: mapById(recipe.map) });
   first.attachSet(a.sim, await first.prepare(), true); expect(a.sim.scripts.has("visits")).toBe(true); a.sim.step(NONE); first.close();
   const second = await make(); hosts.push(second);
   const b = createMatch({ ...recipe, map: mapById(recipe.map) });
   second.attachSet(b.sim, await second.prepare(), true); expect(b.sim.scripts.has("visits")).toBe(true); b.sim.step(NONE);
   expect(b.sim.state.scripts!.bags.visits!.data.visits).toBe(2);
   const db = openDb(join(root, "script-data/sqlite"));
   expect(query(db, "other", "SELECT * FROM players").error).toBeDefined();
   const tricky = "Robert'); DROP TABLE players; --";
   expect(query(db, "visits", "INSERT INTO players VALUES ($name, $count) RETURNING name, visits", { $name: tricky, $count: 9 }).results[0].rows).toEqual([{ name: tricky, visits: 9 }]);
   expect(query(db, "visits", "SELECT count(*) AS n FROM players").results[0].rows).toEqual([{ n: 2 }]);
 });
 test("atomic batches roll back SQL failures and result overflow, and connections close", () => {
   const db = openDb(directory());
   query(db, "game", SCHEMA);
   const result = JSON.parse(db.execute("game", JSON.stringify([{ sql: "INSERT INTO players VALUES (?,?)", params: ["a", 1] }, { sql: "INSERT INTO players VALUES (?,?)", params: ["a", 2] }])));
   expect(result.error).toBeDefined();
   expect(query(db, "game", "SELECT * FROM players").results[0].rows).toEqual([]);
   const large = JSON.parse(db.execute("game", JSON.stringify([{ sql: "INSERT INTO players VALUES ('a',1)" }, { sql: "WITH RECURSIVE x(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM x WHERE n<257) SELECT n FROM x" }])));
   expect(large.error).toBeDefined();
   expect(query(db, "game", "SELECT * FROM players").results[0].rows).toEqual([]);
 });
 test("rejects filesystem/extension capabilities, quoting/comment bypasses, extra statements and symlinks", () => {
   for (const sql of ["ATTACH DATABASE '/tmp/other' AS other", "VACUUM INTO '/tmp/other'", "PRAGMA writable_schema=1", "SELECT * FROM pragma_database_list", "SELECT * FROM 'pragma_database_list'", "SELECT [load_extension]('x')", 'SELECT "readfile"(\'x\')', "CREATE VIRTUAL TABLE v USING fts5(x)", "SELECT 1; /*skip*/ ATTACH 'x' AS x", "BEGIN", "SELECT 1\0; SELECT 2"]) {
     expect(() => statementsOf(JSON.stringify([{ sql }]))).toThrow();
   }
   const dir = directory(); const target = join(directory(), "untouched");
   symlinkSync(target, join(dir, "game.sqlite"));
   expect(query(openDb(dir), "game", "SELECT 1").error).toBeDefined();
   expect(query(openDb(dir), "../escape", "SELECT 1").error).toBeDefined();
 });
 test("expensive SQL is killed, heap allocation bounded, next operation works", () => {
   const db = openDb(directory());
   query(db, "game", SCHEMA);
   expect(JSON.parse(db.execute("game",JSON.stringify([{sql:"INSERT INTO players VALUES ('rolled-back',1)"},{sql:"WITH RECURSIVE x(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM x) SELECT sum(n) FROM x"}]))).error).toBeDefined();
   expect(query(db,"game","SELECT * FROM players").results[0].rows).toEqual([]);
   expect(query(db, "game", "SELECT hex(zeroblob(1000000000))").error).toBeDefined();
   expect(query(db, "game", "SELECT ? AS x", [null]).results[0].rows).toEqual([{ x: null }]);
 });
 test("recorded results replay after live database deletion, even with a hostile supplied executor; snapshots resume", async () => {
   const dir = directory(); const database = openDb(dir);
   const h = await hostedMatch(recipe, [source("visits", code)], { database }); hosts.push(h.host);
   expect(h.sim.scripts.has("visits")).toBe(true);
   const recorder = new ReplayRecorder(h.sim, recipe);
   for (let i=0;i<5;i++) { h.sim.step(NONE); recorder.record(NONE); }
   const early = recorder.replay();
   const frozen = encodeReplay(early);
   const here = new ReplayRecorder(h.sim, recipe, undefined, true);
   for (let i=0;i<5;i++) { h.sim.step(NONE); recorder.record(NONE); here.record(NONE); }
   expect(encodeReplay(early)).toBe(frozen);
   const tapes = [parseReplay(frozen), parseReplay(encodeReplay(recorder.replay())), parseReplay(encodeReplay(here.replay()))];
   rmSync(dir, { recursive:true, force:true });
   for (const tape of tapes) {
     let touched = 0;
     const resolver = await ScriptHost.resolver(tape.scripts!, { database: { execute: () => { touched++; throw Error("live access"); } } });
     expect(playReplay(tape, mapById, undefined, resolver)).toMatchObject({ ok: true, final: tape.final });
     expect(touched).toBe(0);
   }
 });
 test("completed batches survive subsequent script throws; SQL failures caught by script leave match running", async () => {
   const database = openDb(directory());
   const h = await hostedMatch(recipe, [source("failure", `import {database,hook,store} from "scrim";
    database.execute(${JSON.stringify(SCHEMA)});
    hook("postStep",()=>{ database.execute("INSERT INTO players VALUES ('a',1)"); throw Error("later script failure"); });`)], { database }); hosts.push(h.host);
   h.sim.step(NONE);
   expect(h.host.status()[0]!.errors).toBe(1);
   expect(query(database, "failure", "SELECT * FROM players").results[0].rows).toEqual([{ name: "a", visits: 1 }]);
   const caught = await hostedMatch(recipe, [source("caught", `import {database,store} from "scrim"; try { database.execute("SELECT * FROM missing"); } catch(e) {store.set("caught",true);}`)], {database}); hosts.push(caught.host);
   expect(caught.sim.state.scripts!.bags.caught!.data.caught).toBe(true);
   expect(caught.host.status()[0]!.running).toBe(true);
 });
 test("SQL wait time has its own deadline and does not disable otherwise healthy guest code", async () => {
   let now = 0;
   const h = await hostedMatch(recipe,[source("wait",`import {database,hook,store} from "scrim";
     hook("postStep",()=>{database.query("SELECT 1"); let sum=0; for(let i=0;i<20000;i++) sum+=i; store.set("sum",sum);});`)],{
     clock:()=>now, wallMs:100, budgets:{call:1000000,tick:1000000},
     database:{execute:()=>{now+=120;return JSON.stringify({results:[{rows:[{value:1}],changes:0,lastInsertRowid:0}]});}}
   }); hosts.push(h.host); h.sim.step(NONE);
   expect(h.sim.state.scripts!.bags.wait!.data.sum).toBe(199990000);
   expect(h.host.status()[0]).toMatchObject({running:true,errors:0});
 });
 test("the shipped example runs its command, persists rewards, and replays", async () => {
   const database = openDb(directory());
   const h = await hostedMatch(recipe, [example("sqlite-player-data.ts")], { database }); hosts.push(h.host);
   const recorder = new ReplayRecorder(h.sim, recipe);
   const id = h.sim.state.soldiers[0]!.id;
   h.sim.dispatch({type:"script",op:"call",id:"sqlite-player-data",name:"cmd:profile",args:[id]});
   h.sim.step(NONE); recorder.record(NONE);
   expect(h.sim.state.scripts!.bags["sqlite-player-data"]!.data.lastProfile).toMatchObject({visits:1,coins:10});
   const tape = parseReplay(encodeReplay(recorder.replay()));
   expect(playReplay(tape,mapById,undefined,await ScriptHost.resolver(tape.scripts!))).toMatchObject({ok:true});
 });
 test("query errors and deterministic call limits replay unchanged, missing results diverge", async () => {
   const database = openDb(directory());
   const h = await hostedMatch(recipe,[source("limits",`import {database,hook,store} from "scrim";
     hook("postStep",()=>{let errors=[]; for(let i=0;i<5;i++) try {database.query("SELECT * FROM missing");} catch(e){errors.push(e.message);} store.set("errors",errors);});`)],{database}); hosts.push(h.host);
   const recorder = new ReplayRecorder(h.sim,recipe); h.sim.step(NONE); recorder.record(NONE);
   const tape = parseReplay(encodeReplay(recorder.replay()));
   expect(h.sim.state.scripts!.bags.limits!.data.errors).toHaveLength(5);
   expect(playReplay(tape,mapById,undefined,await ScriptHost.resolver(tape.scripts!))).toMatchObject({ok:true});
   const broken = JSON.parse(encodeReplay(tape)); broken.scripts[0].input.database.entries=[];
   expect(playReplay(broken,mapById,undefined,await ScriptHost.resolver(broken.scripts))).toMatchObject({ok:false});
 });
 test("a snapshot between commands preserves the same-tick SQL budget", async () => {
   const h = await hostedMatch(recipe,[source("budget",`import {database,command,store} from "scrim";
     database.query("SELECT 1"); command("dbprobe",()=>{try {database.query("SELECT 1");} catch(e) {store.set("error",e.message);}});`)],{database:openDb(directory())}); hosts.push(h.host);
   for(let i=0;i<3;i++) h.host.runCommand("dbprobe",[]);
   const recorder = new ReplayRecorder(h.sim,recipe,undefined,true);
   h.host.runCommand("dbprobe",[]); h.sim.step(NONE); recorder.record(NONE);
   expect(h.sim.state.scripts!.bags.budget!.data.error).toContain("limit reached");
   const tape=parseReplay(encodeReplay(recorder.replay()));
   expect(playReplay(tape,mapById,undefined,await ScriptHost.resolver(tape.scripts!))).toMatchObject({ok:true});
 });
 test("browser single-player reports unavailable and replays that same error", async () => {
   const h = await hostedMatch(recipe, [source("browser", `import {database,store} from "scrim"; try {database.query("SELECT 1");} catch(e) {store.set("error",e.message);}`)]); hosts.push(h.host);
   expect(h.sim.state.scripts!.bags.browser!.data.error).toContain("unavailable");
   const recorder = new ReplayRecorder(h.sim, recipe); h.sim.step(NONE); recorder.record(NONE);
   const tape = parseReplay(encodeReplay(recorder.replay()));
   expect(playReplay(tape,mapById,undefined,await ScriptHost.resolver(tape.scripts!))).toMatchObject({ok:true});
 });
});
