import {afterEach,expect,test} from "bun:test";
import {customGameScripts} from "../src/custom-games/catalog";
import {hostedMatch,run,type Hosted} from "./script-host-fixtures";
import type {Run} from "../examples/deadwatch/run-state";
import {DEATH_DROP_CHANCE,DEATH_DROPS,infectedKind} from "../examples/deadwatch/balance";
import {INFECTED} from "../src/sim/content/deadwatch-roster";
import {INFECTED_GUIDE} from "../src/sim/content/deadwatch-guide";
import {screenFor,parseScreen} from "../src/ui/script-screen-model";
import {killSoldier} from "../src/sim/death";
import {BUILDINGS,ITEMS} from "../src/sim/content";
import {buildRows} from "../src/ui/build-menu-model";
import {planRefusal} from "../src/sim/build/place";
import {buildSim,putUp} from "./build-fixtures";
import {addAt,arm,runTicks} from "./sim-fixtures";
import {siegeTarget} from "../src/sim/bot-siege";
import {RadarContacts,radarLineClear} from "../src/ui/radar-contacts";
import {sightingOf} from "../src/sim/team-sight";
import {friendly} from "../src/sim/teams/teams";
import {OFFERS} from "../examples/deadwatch/catalogue";
const open:Hosted[]=[];
afterEach(()=>{for(const h of open.splice(0))h.host.close();});
const state=(h:Hosted)=>h.sim.state.scripts!.bags.deadwatch!.data.run as unknown as Run;
const act=(h:Hosted,...args:string[])=>h.sim.dispatch({type:"script",op:"call",id:"deadwatch",name:"cmd:deadwatch",args:[state(h).owner,...args]});
const clean=(h:Hosted)=>expect(h.reports.filter(r=>r.level==="error")).toEqual([]);
async function make(){const h=await hostedMatch({map:"quarantine",mode:"deadwatch",seed:42,bots:[0,0],options:{players:[{name:"Ada",team:0}]}},customGameScripts("deadwatch"));open.push(h);run(h.sim,16);return h;}
function kill(h:Hosted,id:number){const s=h.sim.soldier(id)!;killSoldier(h.sim,s,{attackerId:state(h).owner,source:"p2000",damage:100000,type:"bullet",x:s.x,y:s.y,z:1,angle:0,penetration:1,byId:-1,fromAbove:false});}
test("each survivor is fully healed to their own upgraded capacity on wave clear",async()=>{
 const h=await make(),first=state(h).owner;
 const second=h.sim.dispatch({type:"addSoldier",init:{name:"Bo",team:0,isBot:false}})!;run(h.sim,16);
 act(h,"talent","constitution");for(const id of [first,second]){state(h).survivors[String(id)]!.ready=true;h.sim.soldier(id)!.god=true;}
 run(h.sim,16);const r=state(h);r.spawned=r.total;
 h.sim.soldier(first)!.hp=7;h.sim.soldier(second)!.hp=19;
 for(const m of r.mobs)if(h.sim.soldier(m.id)?.alive)kill(h,m.id);run(h.sim,16);
 expect(state(h).phase).toBe("prepare");expect(h.sim.soldier(first)!.hp).toBe(115);expect(h.sim.soldier(second)!.hp).toBe(100);
 expect(state(h).deadline-h.sim.state.tick).toBeGreaterThanOrEqual(45*64-16);expect(state(h).deadline-h.sim.state.tick).toBeLessThanOrEqual(45*64);clean(h);
});
test("planning is always 45 seconds, cannot be extended, and can start early",async()=>{
 const h=await make(),r=state(h),view=screenFor(h.sim.state,r.owner)!;
 expect(r.deadline-r.started).toBe(45*64);expect(view.actions).toHaveLength(1);expect(view.actions![0]!.command).toBe("!deadwatch ready");
 const deadline=r.deadline;act(h,"extend");run(h.sim,16);expect(state(h).deadline).toBe(deadline);
 act(h,"ready");expect(state(h).phase).toBe("active");expect(h.sim.state.tick).toBeLessThan(deadline);clean(h);
});
test("the builder kit requires the deep Masterwork talent, keeps its 20000 base price and enforces its palette",async()=>{
 const h=await make(),r=state(h),s=r.survivors[String(r.owner)]!,p=h.sim.soldier(r.owner)!;
 s.balance=20000;s.points=14;
 expect(OFFERS.find(o=>o.id==="builder-kit")!.price).toBe(20000);
 act(h,"buy","builder-kit");expect(p.items.some(i=>i.def==="builder-kit")).toBe(false);expect(state(h).survivors[String(r.owner)]!.balance).toBe(20000);
 run(h.sim,16);let offer=screenFor(h.sim.state,r.owner)!.shop!.offers.find(o=>o.id==="builder-kit")!;
 expect(offer.talent).toBe("masterwork");expect(offer.locked).toBe("Requires Masterwork");
 // Enough insight alone cannot skip the Engineering prerequisites.
 act(h,"talent","masterwork");expect(state(h).survivors[String(r.owner)]!.talents.masterwork).toBeUndefined();
 for(const id of ["salvager","salvager","salvager","barter","reclaimer","fabricator","war-machine","masterwork"])act(h,"talent",id);
 expect(state(h).survivors[String(r.owner)]!.talents.masterwork).toBe(1);expect(state(h).survivors[String(r.owner)]!.points).toBe(0);
 run(h.sim,16);offer=screenFor(h.sim.state,r.owner)!.shop!.offers.find(o=>o.id==="builder-kit")!;
 expect(offer.locked).toBe("");expect(offer.price).toBe(16200); // Existing Barter + Masterwork discounts.
 state(h).survivors[String(r.owner)]!.balance=offer.price-1;act(h,"buy","builder-kit");expect(p.items.some(i=>i.def==="builder-kit")).toBe(false);
 state(h).survivors[String(r.owner)]!.balance=offer.price;act(h,"buy","builder-kit");expect(p.items.some(i=>i.def==="builder-kit")).toBe(true);expect(state(h).survivors[String(r.owner)]!.balance).toBe(0);
 const rows=buildRows(h.sim,p.id);expect(rows.map(r=>r.id)).toContain("sentry-turret");expect(rows.map(r=>r.id)).toContain("med-tent");expect(rows).toHaveLength(8);
 for(const row of rows)expect(BUILDINGS.get(row.id).geometry.kind).toBe("object");
 expect(rows.some(r=>["sandbags","blast-wall","team-gate","barbed-wire","watchtower"].includes(r.id))).toBe(false);
 expect(planRefusal(h.sim,p,BUILDINGS.get("blast-wall"),{x:p.x+3,y:p.y,angle:0})).toBe("off");clean(h);
});
test("the 5% death loot pool contains valid varied equipment and excludes elite gear",()=>{
 expect(DEATH_DROP_CHANCE).toBe(.05);expect(DEATH_DROPS.length).toBeGreaterThan(25);
 for(const id of DEATH_DROPS){expect(ITEMS.find(id),id).toBeDefined();expect(["laser-rifle","juggernaut","juggernaut-suit","m134","rpg7","stormcaller","builder-kit","shield-drone"]).not.toContain(id);}
});
test("field guide entries reveal actual models and complete tactics only after their wave is cleared",async()=>{
 const h=await make();let view=screenFor(h.sim.state,state(h).owner)!;
 expect(view.bestiary!.entries).toHaveLength(19);for(const e of view.bestiary!.entries)expect(Object.keys(e).sort()).toEqual(["id","unlocked"]);
 state(h).cleared=7;run(h.sim,16);view=screenFor(h.sim.state,state(h).owner)!;
 const known=view.bestiary!.entries.filter(e=>e.unlocked);expect(known).toHaveLength(INFECTED.filter(d=>d.wave<=7).length);
 for(const e of known){if(!e.unlocked)continue;expect(e.actor).toBe(INFECTED.find(d=>d.name===e.name)!.id);expect(e.strengths.length).toBeGreaterThan(0);expect(e.weaknesses.length).toBeGreaterThan(0);}
 for(const d of INFECTED)expect(INFECTED_GUIDE[d.id]).toBeDefined();clean(h);
});
test("unsafe or prematurely revealed guide data is rejected",async()=>{
 const h=await make(),view=screenFor(h.sim.state,state(h).owner)!;
 expect(parseScreen({...view,bestiary:{cleared:0,entries:[{id:"hidden",unlocked:false,name:"Spoiler"}]}})).toBeNull();
 expect(parseScreen({...view,bestiary:{cleared:0,entries:[{id:"model",unlocked:true,name:"X",actor:"<script>"}]}})).toBeNull();clean(h);
});
test("a living mother repeatedly raises red runners, then death stops further births",async()=>{
 const h=await make(),r=state(h);r.wave=21;act(h,"ready");run(h.sim,16);
 const mother=state(h).mobs[0]!;expect(infectedKind(22,0,.5)).toBe("infected-mother");expect(mother.kind).toBe("infected-mother");
 state(h).spawned=state(h).total;h.sim.soldier(state(h).owner)!.god=true;h.sim.soldier(mother.id)!.tune={speed:0};
 run(h.sim,64*17);let children=state(h).mobs.filter(m=>m.parent===mother.id);expect(children.length).toBe(4);for(const child of children)expect(child.kind).toBe("infected-runner");
 kill(h,mother.id);run(h.sim,16);const count=state(h).spawned;run(h.sim,64*9);expect(state(h).spawned).toBe(count);clean(h);
});
test("a mother's births obey the shared wave population cap",async()=>{
 const h=await make();state(h).wave=21;act(h,"ready");run(h.sim,16);const r=state(h);r.total=159;r.spawned=159;
 h.sim.soldier(r.owner)!.god=true;r.mobs[0]!.ability=h.sim.state.tick+16;run(h.sim,128);
 expect(state(h).total).toBe(160);expect(state(h).spawned).toBe(160);expect(state(h).mobs.filter(m=>m.parent!==undefined)).toHaveLength(1);clean(h);
});
test("hunter infected strike a hostile structure blocking pursuit using actual melee attacks",()=>{
 const sim=buildSim({mode:"deadwatch",env:{hour:12},rules:{botsAi:true}}),owner=addAt(sim,19,12,{team:0});owner.god=true;
 const enemy=addAt(sim,8,12,{team:1,isBot:true});enemy.actor="infected-shambler";arm(sim,enemy,"hollow-claws");
 const depot=putUp(sim,"supply-depot",owner,10,12);expect(siegeTarget(sim,enemy,owner)?.entity.id).toBe(depot.id);
 const hp=depot.hp;runTicks(sim,64*8);expect(depot.hp).toBeLessThan(hp);expect(owner.hp).toBe(100);
});
test("ranged infected shoot a nearby hostile sentry, while ordinary soldiers keep their own target rules",()=>{
 const sim=buildSim({mode:"deadwatch",env:{hour:12},rules:{botsAi:true}}),owner=addAt(sim,23,20,{team:0});owner.god=true;
 const gunner=addAt(sim,8,12,{team:1,isBot:true});gunner.actor="infected-gunner";arm(sim,gunner,"cz75-auto");
 const sentry=putUp(sim,"sentry-turret",owner,12,12);const hp=sentry.hp;runTicks(sim,64*5);expect(sentry.hp).toBeLessThan(hp);
 gunner.actor="soldier";expect(siegeTarget(sim,gunner,null)).toBeNull();
});
test("infected visible to an ally appear on the radar; unseen infected do not",()=>{
 const sim=buildSim({mode:"deadwatch",env:{hour:12},rules:{botsAi:false}}),local=addAt(sim,3,12,{team:0}),ally=addAt(sim,15,12,{team:0}),enemy=addAt(sim,19,12,{team:1});enemy.actor="infected-shambler";
 runTicks(sim,1);expect(sightingOf(sim.state,0,enemy.id)?.by).toBe(ally.id);
 const contacts=new RadarContacts().update({soldiers:sim.state.soldiers,localId:local.id,friendly:s=>friendly(sim.state,local,s),now:sim.state.time,sighting:id=>sightingOf(sim.state,0,id),mine:()=>false});
 expect(contacts.enemies.some(e=>e.x===enemy.x)).toBe(true);enemy.x=30;enemy.y=23;runTicks(sim,1);
 enemy.x=local.x;enemy.y=local.y-8;expect(radarLineClear(sim.map,[],local,enemy)).toBe(true);
 // A solid wall still hides a contact when the mode disables fog shading.
 sim.map.setTile({i:sim.map.index(Math.floor(local.x),Math.floor(local.y-4)),solid:3,height:3,hp:0,wall:0,flags:0});expect(radarLineClear(sim.map,[],local,enemy)).toBe(false);
 const unseen=new RadarContacts().update({soldiers:sim.state.soldiers,localId:local.id,friendly:s=>friendly(sim.state,local,s),now:sim.state.time,sighting:()=>undefined,mine:()=>false});expect(unseen.enemies).toHaveLength(0);
});
