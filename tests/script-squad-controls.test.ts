import {resetLoadout} from '../src/sim/loadout';
import {afterEach,expect,test} from 'bun:test';
import {buildSim} from './build-fixtures';
import {addAt,arm,runTicks} from './sim-fixtures';
import {hostOn,source,type Hosted} from './script-host-fixtures';
import {transferItem} from '../src/sim/items/transfer';
import {give} from '../src/sim/pickup';
import {ITEMS} from '../src/sim/content';
const open:Hosted[]=[];afterEach(()=>{for(const h of open.splice(0))h.host.close();});
test('a handover swaps occupied weapon slots without losing ammo or either instance',()=>{
 const sim=buildSim(),a=addAt(sim,5,12,{team:0}),b=addAt(sim,7,12,{team:0});resetLoadout(sim.state,a,[]);resetLoadout(sim.state,b,[]);arm(sim,a,'ak47');arm(sim,b,'m4a4');
 const ak=a.items[0]!,m4=b.items[0]!;ak.mag=3;ak.reserve=17;ak.heat=.7;m4.mag=7;m4.reserve=2;
 expect(transferItem(sim,a,b,ak.uid)).toBe(true);expect(a.items).toEqual([m4]);expect(b.items).toEqual([ak]);expect(ak.mag).toBe(3);expect(ak.reserve).toBe(17);expect(ak.heat).toBe(.7);expect(m4.mag).toBe(7);
 expect(b.hand).toBe(ak.uid);expect(a.hand).toBe(m4.uid);
});
test('a stack handover moves only one and a full receiving stack changes neither inventory',()=>{
 const sim=buildSim(),a=addAt(sim,5,12,{team:0}),b=addAt(sim,7,12,{team:0});resetLoadout(sim.state,a,[]);resetLoadout(sim.state,b,[]);give(sim,a,'bandage');const he=a.items.find(i=>i.def==='bandage')!;he.count=2;
 expect(transferItem(sim,a,b,he.uid)).toBe(true);expect(he.count).toBe(1);const taken=b.items.find(i=>i.def==='bandage')!;expect(taken.count).toBe(1);expect(taken.uid).not.toBe(he.uid);
 taken.count=ITEMS.get('bandage').stack;const before=JSON.stringify([a.items,b.items]);expect(transferItem(sim,a,b,he.uid)).toBe(false);expect(JSON.stringify([a.items,b.items])).toBe(before);
});
test('a transfer across a wall, outside range, or to an enemy fails atomically',()=>{
 const sim=buildSim(),a=addAt(sim,5,12,{team:0}),b=addAt(sim,7,12,{team:1});resetLoadout(sim.state,a,[]);resetLoadout(sim.state,b,[]);arm(sim,a,'ak47');const uid=a.items[0]!.uid,before=JSON.stringify(a.items);
 expect(transferItem(sim,a,b,uid)).toBe(false);b.team=0;b.x=9;expect(transferItem(sim,a,b,uid)).toBe(false);b.x=7;
 sim.map.setTile({i:sim.map.index(6,12),solid:3,height:3,hp:0,wall:0,flags:0});expect(transferItem(sim,a,b,uid)).toBe(false);expect(JSON.stringify(a.items)).toBe(before);
});
async function scene(){
 const sim=buildSim({env:{hour:12},rules:{botsAi:true}}),human=addAt(sim,20,12,{team:0});
 const h=await hostOn(sim,[source('squad-test',`import {command,players,player,store,on} from 'scrim';
 command('!hire',p=>{const b=players.spawn(0,'deadwatch-operative','Rook',8,12);b.strip();b.give('p2000');b.order({kind:'follow',target:p.id,radius:6});store.set('bot',b.id);});
 command('!hold',p=>{const b=player(store.get('bot'));b.order({kind:'hold',x:b.x,y:b.y,radius:1.5});});
 command('!bad',p=>{store.set('bad',p.order({kind:'hold',x:p.x,y:p.y}));});
 on('shot',e=>{if(e.soldierId===store.get('bot'))store.set('shots',Number(store.get('shots')??0)+1);});`)]);open.push(h);
 const call=(name:string)=>sim.dispatch({type:'script',op:'call',id:'squad-test',name:`cmd:${name}`,args:[human.id]});call('hire');
 const bag=()=>sim.state.scripts!.bags['squad-test']!.data;return {sim,h,human,call,bag,bot:sim.soldier(Number(bag().bot))!};
}
test('a script-owned operative follows a moving commander using the real navigation, while human orders are refused',async()=>{
 const {sim,h,human,bot,call,bag}=await scene();call('bad');expect(bag().bad).toBe(false);const first=Math.abs(bot.x-human.x);runTicks(sim,64*4);
 expect(Math.abs(bot.x-human.x)).toBeLessThan(first-4);human.x=25;runTicks(sim,64*4);expect(Math.abs(bot.x-human.x)).toBeLessThan(4);
 expect(h.reports.filter(r=>r.level==='error')).toEqual([]);
});
test('hold orders constrain combat movement while preserving ordinary perception and gunfire',async()=>{
 const {sim,h,bot,call,bag}=await scene();runTicks(sim,64*2);call('hold');const at={x:bot.x,y:bot.y};
 const enemy=addAt(sim,at.x+6,at.y,{team:1});enemy.god=true;runTicks(sim,64*6);
 expect(Number(bag().shots??0)).toBeGreaterThan(0);expect(Math.hypot(bot.x-at.x,bot.y-at.y)).toBeLessThan(2.5);expect(h.reports.filter(r=>r.level==='error')).toEqual([]);
});
