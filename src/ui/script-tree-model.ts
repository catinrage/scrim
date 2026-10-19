/** Validate the optional graph before any links, commands or colors reach its view. */
export function validTree(value:unknown):boolean{
 const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
 const id=(v:unknown):v is string=>typeof v==="string"&&/^[a-z0-9_.-]{1,48}$/.test(v);
 const num=(v:unknown,max:number):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=max;
 const str=(v:unknown):v is string=>typeof v==="string"&&v.length<=600;
 if(!obj(value)||!num(value.points,1000000)||typeof value.command!=="string"||!/^![a-z0-9_.-]+(?: [a-z0-9_.-]+)*$/.test(value.command)||value.command.length>100)return false;
 if(!Array.isArray(value.branches)||value.branches.length<1||value.branches.length>8||value.branches.some(b=>!obj(b)||!id(b.id)||!str(b.name)||!str(b.detail)||typeof b.color!=="string"||!/^#[a-fA-F0-9]{6}$/.test(b.color)))return false;
 const branches=new Set(value.branches.map(b=>b.id));
 if(value.currency!==undefined&&!str(value.currency))return false;
 if(!Array.isArray(value.nodes)||value.nodes.length>96)return false;
 const ids=new Set<string>();
 for(const n of value.nodes){
  if(!obj(n)||!id(n.id)||ids.has(n.id)||!str(n.name)||!str(n.detail)||!str(n.locked)||!branches.has(n.branch)||!num(n.tier,12)||!num(n.lane,2)||!num(n.rank,10)||!num(n.max,10)||n.max<1||n.rank>n.max||!num(n.price,1000000000)||!Array.isArray(n.requires)||n.requires.length>4||n.requires.some(r=>!id(r))||(n.any!==undefined&&typeof n.any!=="boolean")||(n.talent!==undefined&&!id(n.talent)))return false;
  ids.add(n.id);
 }
 if(value.nodes.some(n=>n.requires.some((r:string)=>!ids.has(r)||r===n.id)))return false;
 if(!Array.isArray(value.stats)||value.stats.length>8||value.stats.some(s=>!obj(s)||!str(s.label)||!str(s.value)))return false;
 return true;
}
