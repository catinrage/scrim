/**
 * The host's natives as the guest library sees them (src/script/host/natives/: their side). INTERNAL: not part of the
 * API (scrim.d.ts leaves this file out). Plain values only cross: numbers, strings, booleans; records go as JSON text.
 * A soldier, an entity, a team is its number (a handle): the library's classes wrap them.
 */
/** What crosses. */
export type Plain = number | string | boolean | null | undefined;

export interface Natives {
  contentDefine(kind:string,name:string,json:string):string;
  contentQuery(op:string,id:string):string;
  widget(who:number,id:string,kind:string,json:string):void;
  actionDef(name:string,json:string):string;
  actionUse(name:string,who:number):boolean;
  media(kind:string,id:string,json:string):boolean;
  gfx(op: string, who: number, team: number, json: string): void;
  gfxEvent(id: string, to: number, team: number, json: string): boolean;
  vfxDo(op:string,id:string,json:string):boolean;
  wQuery(op: string, json: string): string;
  wDo(op: string, json: string): string;
  sql(request: string): string;
  http(request: string): number;
  httpCancel(id: number): boolean;
  // ---- the script itself, time and dice
  id(): string;
  log(level: string, text: string): void;
  tick(): number;
  time(): number;
  rand(): number;
  /** It listens to events of `type` / it has a hook at `point` (the host subscribes once). */
  listen(type: string): void;
  hookOn(point: string): void;
  // ---- data (scope: "match", "player", "entity", "saved"; `rid` the record's id, -1 for none)
  dGet(scope: string, rid: number, key: string): string | undefined;
  dSet(scope: string, rid: number, key: string, json: string | undefined): void;
  dKeys(scope: string, rid: number): string;
  show(key: string, who: string): void;
  // ---- timers (ticks); a named one is found by its name again after a snapshot
  tAdd(name: string, delay: number, every: number): number;
  tDel(id: number): void;
  // ---- commands and rules of its own
  cmd(name: string, help: string): void;
  ruleDef(name: string, json: string): string;
  ruleOwn(name: string): string;
  ruleOwnSet(name: string, json: string): boolean;
  // ---- the match's rules, items
  rGet(name: string): string;
  rSet(name: string, json: string): boolean;
  rAll(): string;
  iDef(id: string): string | undefined;
  iList(): string;
  iTune(soldier: number, item: string, json: string): void;
  iTuned(soldier: number, item: string): string;
  // ---- soldiers
  sIds(filter: string): string;
  sNear(x: number, y: number, r: number, filter: string): string;
  sGet(id: number, field: string): Plain;
  sSet(id: number, field: string, value: Plain): boolean;
  sDo(id: number, op: string, a?: Plain, b?: Plain, c?: Plain, d?: Plain): Plain;
  sTune(id: number, json: string): boolean;
  sSpawn(team: number, actor: string, name: string, x: number, y: number): number;
  sRemove(id: number): boolean;
  sees(a: number, b: number): boolean;
  // ---- the world
  los(ax: number, ay: number, bx: number, by: number): boolean;
  eIds(kind: string): string;
  eNear(x: number, y: number, r: number, kind: string): string;
  eGet(id: number, field: string): Plain;
  eDo(id: number, op: string, a?: Plain, b?: Plain): Plain;
  spawn(what: string, def: string, x: number, y: number, json: string): number;
  zone(op: string, json: string): boolean;
  map(): string;
  blast(x:number,y:number,radius:number,damage:number,owner:number):boolean;
  // ---- the match
  mGet(field: string): Plain;
  mDo(op: string, a?: Plain, b?: Plain, c?: Plain): Plain;
  // ---- bot AI orders (M11)
  botDo(op: string, soldierId: number, json: string): boolean;
  botGet(op: string, soldierId: number): string;
  // ---- words to players
  say(kind: string, to: number, team: number, text: string): void;
  // ---- Surface SyncTables & custom UI events
  stSet(scope: string, target: number, table: string, key: string, json: string): void;
  stGet(scope: string, target: number, table: string, key: string): string | undefined;
  stDel(scope: string, target: number, table: string, key: string): void;
  stKeys(scope: string, target: number, table: string): string;
  stClear(scope: string, target: number, table: string): void;
  uiSend(scope: string, target: number, event: string, json: string): void;
  uiOn(event: string): void;
}

declare const __n: Natives;

/** The host's natives, captured privately before removing `globalThis.__n` from user script scope. */
export const N: Natives = Object.freeze(Object.assign(Object.create(null), __n)) as Natives;
delete (globalThis as Record<string, unknown>).__n;

/** `text` as JSON, or `fallback` where there is none. */
export function parsed<T>(text: string | undefined, fallback: T): T {
  return text === undefined || text === "" ? fallback : (JSON.parse(text) as T);
}
