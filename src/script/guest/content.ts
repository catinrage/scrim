/** Data-only variants of shipped definitions; define at module top level and use the returned id. */
import { N } from "./_natives";
import type { ActorSpec } from "../../sim/script-content-spec";
export type { ActorSpec, ItemSpec } from "../../sim/script-content-spec";
export const actors = Object.freeze({
  define(name: string, spec: ActorSpec): string { return N.contentDefine("actor",name,JSON.stringify(spec)); },
  list(): string[] { return JSON.parse(N.contentQuery("actors","")); },
});
/** Read-only query API for custom 3D SDF models declared by the package (`data/models.json`). */
export const models = Object.freeze({
  list(): string[] { return JSON.parse(N.contentQuery("models","")); },
  exists(id: string): boolean { return JSON.parse(N.contentQuery("modelExists",String(id))); },
});
