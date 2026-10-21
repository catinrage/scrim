/** Bounded, inert guide data only. Unknown entries are strictly opaque. */
export function validBestiary(raw:unknown):boolean{
 const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
 const id=(v:unknown)=>typeof v==="string"&&/^[a-z0-9_.-]{1,48}$/.test(v);
 const text=(v:unknown)=>typeof v==="string"&&v.length<=600;
 const lines=(v:unknown)=>Array.isArray(v)&&v.length<=8&&v.every(text);
 if(!obj(raw)||!Number.isSafeInteger(raw.cleared)||Number(raw.cleared)<0||!Array.isArray(raw.entries)||raw.entries.length>64)return false;
 const seen=new Set<string>();
 for(const e of raw.entries){
  if(!obj(e)||!id(e.id)||seen.has(String(e.id))||typeof e.unlocked!=="boolean")return false;
  seen.add(String(e.id));
  if(!e.unlocked){if(Object.keys(e).some(k=>k!=="id"&&k!=="unlocked"))return false;continue;}
  if(!text(e.name)||!text(e.description)||!id(e.actor)||!Number.isSafeInteger(e.firstWave)||Number(e.firstWave)<1||Number(e.firstWave)>Number(raw.cleared)||!lines(e.traits)||!lines(e.strengths)||!lines(e.weaknesses)||!Array.isArray(e.kit)||e.kit.length>8||!e.kit.every(id))return false;
  if(!Array.isArray(e.stats)||e.stats.length>8||e.stats.some(s=>!obj(s)||!text(s.label)||!text(s.value)))return false;
 }
 return true;
}
