/** Validate the data-only squad widget before commands, item ids or coordinates reach the panel. */
export function validSquad(raw:unknown):boolean{
 const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const num=(v:unknown,max=1e8):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max;
 const integer=(v:unknown,max=1e8):v is number=>num(v,max)&&Number.isSafeInteger(v);
 const str=(v:unknown,max=200):v is string=>typeof v==='string'&&v.length<=max;
 const inventory=(v:unknown)=>Array.isArray(v)&&v.length<=96&&v.every(i=>object(i)&&integer(i.uid)&&typeof i.item==='string'&&/^[a-z0-9_.-]{1,48}$/.test(i.item)&&str(i.name)&&integer(i.mag,10000)&&integer(i.reserve,10000)&&integer(i.count,1000)&&typeof i.held==='boolean');
 if(!object(raw)||!str(raw.title)||typeof raw.command!=='string'||!/^![a-z0-9_.-]+(?: [a-z0-9_.-]+)*$/.test(raw.command)||raw.command.length>100||!integer(raw.cost)||!integer(raw.limit,20)||raw.limit<1||!integer(raw.used,20)||raw.used>raw.limit||!integer(raw.losses)||!str(raw.hireLocked)||!str(raw.commandLocked)||!integer(raw.owner)||!num(raw.x,2048)||!num(raw.y,2048)||!inventory(raw.inventory))return false;
 if(!Array.isArray(raw.units)||raw.units.length>20||raw.units.length!==raw.used)return false;
 const ids=new Set<number>();
 for(const u of raw.units){
  if(!object(u)||!integer(u.id)||ids.has(u.id)||!str(u.name)||!str(u.commander)||typeof u.owned!=='boolean'||!num(u.hp)||!num(u.hpMax)||u.hpMax<1||u.hp>u.hpMax||!num(u.x,2048)||!num(u.y,2048)||!num(u.targetX,2048)||!num(u.targetY,2048)||typeof u.order!=='string'||!['follow','regroup','hold','defend'].includes(u.order)||!inventory(u.items))return false;
  ids.add(u.id);
 }
 return true;
}
