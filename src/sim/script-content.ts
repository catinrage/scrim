/** Match manifests, shared immutable registry variants. No match changes the built-in catalogues or another manifest. */
import { ACTORS, ITEMS } from "./content";
import { hasCustomModelId } from "./custom-models";
import { contentHash, DERIVED_CAP } from "./registry";
import type { ActorSpec, ItemSpec } from "./script-content-spec";
import type { ItemDef } from "./items/types";
export interface ContentEntry { readonly kind:"item"|"actor";readonly name:string;readonly spec:ItemSpec|ActorSpec;readonly id:string; }
type Data = Record<string,unknown>;
type Mutable<T> = T extends object ? { -readonly [K in keyof T]: Mutable<T[K]> } : T;
const installed = new Map<string,string>();
const validated = new WeakMap<object,{script:string;signature:string;entry:ContentEntry}>();
interface HostPin {
  readonly ref: WeakRef<object>;
  readonly read: (owner: object) => ContentState | null;
}
const activeHosts = new Set<HostPin>();
const hostPins = new WeakMap<object, HostPin>();
const DERIVED_EVICT_TARGET = 3072;
const record=(v:unknown):v is Data=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const idPattern=/^[a-z][a-z0-9._-]{0,31}$/;
const limits:Record<string,readonly[number,number]>={damage:[0,5000],rpm:[1,3000],magazine:[1,1000],reserve:[0,10000],reloadTime:[.1,30],drawTime:[0,10],weight:[0,100],runSpeed:[.1,30],hp:[1,100000],speed:[.1,5],radius:[.15,2],crowdRadius:[.15,3],darkSight:[0,256]};
const itemKeys=["extends","name","look","damage","rpm","magazine","reserve","reloadTime","drawTime","weight","runSpeed"];
const actorKeys=["extends","name","look","hp","speed","radius","crowdRadius","darkSight"];

/** Canonical field order makes the id independent of the script object's property order. */
function checked(kind:ContentEntry["kind"],raw:unknown):Data{
  if(!record(raw)||typeof raw.extends!=="string"||raw.extends.startsWith("mod-")||typeof raw.name!=="string"||!raw.name.trim()||raw.name.length>64)throw Error("A definition needs a shipped base and a name (64 characters max)");
  const fields=kind==="item"?itemKeys:actorKeys, result:Data={};
  if(Object.keys(raw).some(k=>!fields.includes(k)))throw Error("Unknown definition property");
  for(const key of fields){const value=raw[key];if(value===undefined)continue;
    if(limits[key]){const [lo,hi]=limits[key];if(typeof value!=="number"||!Number.isFinite(value)||value<lo||value>hi||["magazine","reserve","hp"].includes(key)&&!Number.isInteger(value))throw Error(`Invalid definition ${key}`);}
    else if(typeof value!=="string")throw Error(`Invalid definition ${key}`);
    result[key]=value;
  }
  const registry=kind==="item"?ITEMS:ACTORS;
  const lookId=String(raw.look??raw.extends);
  if(!registry.has(raw.extends)||(!registry.has(lookId)&&!hasCustomModelId(lookId))||String(raw.look??"").startsWith("mod-"))throw Error("Unknown shipped definition/look");
  return result;
}
export function contentEntry(script:string,kind:ContentEntry["kind"],name:string,raw:unknown):ContentEntry{
  if(!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(script)||!idPattern.test(name))throw Error("Definition names use lower case letters, digits, dots, underscores or hyphens (32 max)");
  const spec=checked(kind,raw) as unknown as ItemSpec|ActorSpec;
  const entry={id:name,script,spec};
  const hash=contentHash([{what:kind,all:[entry]}]).toString(16).padStart(8,"0");
  return {kind,name,spec,id:`mod-${script}.${name}-${hash}`};
}
function itemDefinition(e:ContentEntry):ItemDef{
  const p=e.spec as ItemSpec, base=ITEMS.get(p.extends);
  const d=JSON.parse(JSON.stringify(base)) as Mutable<ItemDef>;
  d.id=e.id;d.name=p.name;d.look=p.look??p.extends;
  for(const key of ["weight","runSpeed","drawTime"] as const)if(p[key]!==undefined)d[key]=p[key];
  if(p.damage!==undefined){if(!d.fire||(d.fire.kind!=="hitscan"&&d.fire.kind!=="melee"))throw Error("damage requires a hitscan or melee base");d.fire.damage=p.damage;}
  if(p.rpm!==undefined){if(!d.fire||!("trigger" in d.fire))throw Error("rpm requires a triggered base");d.fire.trigger.rpm=p.rpm;}
  for(const mode of d.modes??[]){if(p.damage!==undefined&&mode.fire?.damage!==undefined)mode.fire.damage=p.damage;if(p.rpm!==undefined&&mode.fire?.trigger)mode.fire.trigger.rpm=p.rpm;}
  if(p.magazine!==undefined||p.reserve!==undefined||p.reloadTime!==undefined){
    if(!d.ammo)throw Error("Ammo overrides require a base with ammunition");
    if(p.magazine!==undefined)d.ammo.magazine=p.magazine;if(p.reserve!==undefined)d.ammo.reserve=p.reserve;
    if(p.reloadTime!==undefined){if(d.ammo.reload.kind==='mag')d.ammo.reload.time=p.reloadTime;else if(d.ammo.reload.kind==='shell')d.ammo.reload.perShell=p.reloadTime;else throw Error("Base cannot reload");}
  }
  return d as unknown as ItemDef;
}
function activeContentIds(extra?: ContentState): Set<string> {
  const keep = new Set<string>();
  for (const pin of [...activeHosts]) {
    const owner = pin.ref.deref();
    if (!owner) {
      activeHosts.delete(pin);
      continue;
    }
    const st = pin.read(owner);
    if (st) for (const e of contentEntries(st)) keep.add(e.id);
  }
  if (extra) for (const e of contentEntries(extra)) keep.add(e.id);
  return keep;
}

/** Evict stale script-derived definitions not declared by any active match (`keep`), down to `limit` per registry. */
export function pruneScriptContent(keep: ReadonlySet<string> = activeContentIds(), limit = 0): number {
  const removed = ITEMS.evictDerived(keep, limit) + ACTORS.evictDerived(keep, limit);
  if (removed > 0) {
    for (const id of [...installed.keys()]) if (!ITEMS.has(id) && !ACTORS.has(id)) installed.delete(id);
  }
  return removed;
}

/** Pin a live match/host's declared script content so eviction never drops active definitions (weakly held to avoid leaks). */
export function registerContentHost<T extends object>(owner: T, read: (owner: T) => ContentState | null): void {
  const existing = hostPins.get(owner);
  if (existing) activeHosts.delete(existing);
  const pin: HostPin = { ref: new WeakRef(owner), read: read as (owner: object) => ContentState | null };
  hostPins.set(owner, pin);
  activeHosts.add(pin);
}

/** Release a match/host when it ends or closes, removing derived definitions no other active match still declares. */
export function releaseContentHost(owner: object, ended?: ContentState | null): number {
  const existing = hostPins.get(owner);
  if (existing) {
    activeHosts.delete(existing);
    hostPins.delete(owner);
  }
  const keep = activeContentIds();
  if (!ended) return pruneScriptContent(keep, DERIVED_EVICT_TARGET);
  let removed = 0;
  for (const e of contentEntries(ended)) {
    if (keep.has(e.id)) continue;
    const reg = e.kind === "item" ? ITEMS : ACTORS;
    if (reg.removeDerived(e.id)) removed++;
    installed.delete(e.id);
  }
  return removed;
}

export function installEntry(e:ContentEntry, keep?: ReadonlySet<string>):void{
  const reg = e.kind === "item" ? ITEMS : ACTORS;
  const signature=JSON.stringify(e);
  if(installed.get(e.id)===signature && reg.has(e.id))return;
  if(reg.derivedCount >= DERIVED_CAP && !reg.has(e.id)) pruneScriptContent(keep ?? activeContentIds(), DERIVED_EVICT_TARGET);
  if(e.kind==="item")ITEMS.installDerived(itemDefinition(e));
  else {const p=e.spec as ActorSpec,base=ACTORS.get(p.extends),d={...base,id:e.id,name:p.name,look:p.look??p.extends};
    for(const key of ["hp","speed","radius","crowdRadius","darkSight"] as const)if(p[key]!==undefined)(d as unknown as Data)[key]=p[key];
    if(d.crowdRadius<d.radius)throw Error("crowdRadius must be at least radius");
    ACTORS.installDerived(d);
  }
  installed.set(e.id,signature);
}
type ContentState={readonly scripts?:{readonly bags:Readonly<Record<string,{readonly data:Readonly<Record<string,unknown>>}>>}};
export function contentEntries(state:ContentState):ContentEntry[]{
  const out:ContentEntry[]=[];
  for(const [script,bag]of Object.entries(state.scripts?.bags??{})){
    const raw=bag.data.$content;
    if(!Array.isArray(raw)||raw.length>64)continue;
    for(const entry of raw){
      if(!record(entry)||!['item','actor'].includes(String(entry.kind))||typeof entry.name!=="string")continue;
      try{
        const signature=JSON.stringify(entry),cached=validated.get(entry);
        if(cached?.script===script&&cached.signature===signature){out.push(cached.entry);continue;}
        const e=contentEntry(script,entry.kind as ContentEntry['kind'],entry.name,entry.spec);
        if(e.id===entry.id){out.push(e);validated.set(entry,{script,signature,entry:e});}
      }catch{/* Invalid remote data never enters a registry. */}
    }
  }
  return out;
}
/** Called before rebuilding a snapshot/replica's world, including a late join and replay seek. */
export function installScriptContent(state:ContentState):void{
  const entries = contentEntries(state);
  if (entries.length === 0) return;
  const needKeep = ITEMS.derivedCount + entries.length >= DERIVED_CAP || ACTORS.derivedCount + entries.length >= DERIVED_CAP;
  const keep = needKeep ? activeContentIds(state) : undefined;
  for (const e of entries) installEntry(e, keep);
}
/** A cached variant is usable only where this match's manifest declares it. */
export function contentAllowed(state:ContentState,id:string,kind:ContentEntry['kind']):boolean{
  return !id.startsWith('mod-')||contentEntries(state).some(e=>e.id===id&&e.kind===kind);
}
