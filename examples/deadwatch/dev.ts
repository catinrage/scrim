/// <reference path="../../types/scrim.d.ts" />
/** Opt-in server development mode. Chat can spend its privileges, never enable them. */
import {command,defineRule,hook} from 'scrim';
import {MAX_SALVAGE} from './balance';
import {applyBuild,get,member,notify} from './run-state';
import {publish} from './presentation';
import {TALENTS} from './talents';
import {UPGRADE_NODES} from './upgrades';

const MAX_INSIGHT=1_000_000;
const HELP='Dev cheats: !dwdev salvage <amount>, insight <amount>, god [on|off], talents, upgrades, build (both trees).';

export function developmentTools():void{
 const dev=defineRule('deadwatch.dev',{value:false,help:'Development-only Deadwatch cheats for testing. Off by default; only the server operator can enable it.'});
 dev.onChange(enabled=>{
  if(enabled)return;
  const r=get();if(!r)return;
  for(const s of Object.values(r.survivors))if(s.devGod){delete s.devGod;notify(s,'DEV · Invincibility off','neutral');}
  publish(r);
 });
 const invincible=(id:number)=>dev.value&&get()?.survivors[String(id)]?.devGod===true;
 hook('beforeDamage',e=>invincible(e.targetId)?null:undefined);
 hook('beforeDeath',e=>invincible(e.victimId)?null:undefined);
 command('!dwdev',(p,args)=>{
  if(!dev.value)return 'Deadwatch dev mode is off. Server operator: deadwatch.dev on.';
  const r=get(),s=p&&r&&member(r,p.id);
  if(!p||!r||!s)return 'Join the survivor team before using dev cheats.';
  if(!p.alive||s.waiting||r.phase==='over')return 'Dev cheats need a living survivor. Return next planning phase, or start a new run after a wipe.';
  if(['talents','upgrades','build'].includes(args[0]??'')){
   if(args.length!==1)return HELP;
   if(args[0]!=='upgrades')for(const t of TALENTS)s.talents[t.id]=t.max;
   if(args[0]!=='talents')for(const n of UPGRADE_NODES)s.levels[n.id]=5;
   applyBuild(s,p);
   const text=`DEV · ${args[0]==='build'?'Both trees':args[0]==='talents'?'Talent tree':'Upgrade tree'} maxed`;
   notify(s,text,'neutral');publish(r);return text;
  }
  if(args[0]==='god'&&args.length<=2){
   if(args[1]!==undefined&&!['on','off'].includes(args[1]))return HELP;
   s.devGod=args[1]===undefined?!s.devGod:args[1]==='on';
   if(s.devGod)p.heal(p.hpMax);
   const text=`DEV · Invincibility ${s.devGod?'on':'off'}`;notify(s,text,'neutral');publish(r);return text;
  }
  if(!['salvage','insight'].includes(args[0]??'')||args.length!==2)return HELP;
  const amount=Number(args[1]),cap=args[0]==='salvage'?MAX_SALVAGE:MAX_INSIGHT;
  if(!/^[1-9][0-9]*$/.test(args[1]!)||!Number.isSafeInteger(amount)||amount>cap)return `Use a whole amount from 1 to ${cap}.`;
  const before=args[0]==='salvage'?s.balance:s.points,after=Math.max(before,Math.min(cap,before+amount));
  if(args[0]==='salvage')s.balance=after;else s.points=after;
  const text=`DEV · +${after-before} ${args[0]} · ${after} available`;
  notify(s,text,'neutral');publish(r);return text;
 },HELP);
}
