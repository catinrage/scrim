/** Scripts declare data variants; a public match manifest brings exactly those to clients and snapshots. */
import { ACTORS } from "../../../sim/content";
import { hasCustomModelId, listCustomModelIds } from "../../../sim/custom-models";
import { contentEntries, contentEntry, installEntry } from "../../../sim/script-content";
import type { NativeFn } from "../../engine/quickjs";
import type { HostedScript } from "../script";
export function contentNatives(hs:HostedScript):Record<string,NativeFn>{return {
  contentDefine:(kind,name,json)=>{
    hs.must("Defining content");
    if(kind!=="item"&&kind!=="actor")throw Error("Unknown definition kind");
    const entry=contentEntry(hs.id,kind,String(name),JSON.parse(String(json)));
    const bag=hs.api.sim.state.scripts!.bags[hs.id]!;
    const own=contentEntries({scripts:{bags:{[hs.id]:bag}}});
    const old=own.find(e=>e.kind===kind&&e.name===name);
    if(old){if(old.id!==entry.id)throw Error("A definition cannot change after registration");return old.id;}
    if(own.length>=64)throw Error("At most 64 definitions per script");
    installEntry(entry);
    hs.api.env.show("$content","public");hs.api.env.set("$content",[...own,entry]);
    return entry.id;
  },
  contentQuery:(op,id)=>{
    if(op==="actors")return JSON.stringify([...ACTORS.all.map(a=>a.id),...contentEntries(hs.api.sim.state).filter(e=>e.kind==="actor").map(e=>e.id)]);
    if(op==="models")return JSON.stringify(listCustomModelIds());
    if(op==="modelExists")return JSON.stringify(hasCustomModelId(String(id)));
    return "[]";
  },
};}
