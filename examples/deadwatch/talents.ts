/** Authored, ranked build graph. All effects are consumed by progression/combat; no decorative unlocks. */
export type Stat = "damage"|"accuracy"|"crit"|"critPower"|"headshot"|"execute"|"ricochet"|"pierce"|"reload"|"fireRate"|"stun"|"stunHold"|"chill"|"ignite"|"shockwave"|"hp"|"taken"|"speed"|"regen"|"leech"|"killHeal"|"dodge"|"resistance"|"revive"|"blast"|"blastResist"|"bleed"|"mine"|"fire"|"chain"|"salvage"|"discount"|"resupply"|"armourRegen"|"ammoSave"|"drone"|"healAura"|"arcane"|"hex"|"thorns"|"fortune";
export type CommandStat="squadHp"|"squadDamage"|"squadTaken"|"squadReload"|"squadRegen"|"squadAccuracy"|"squadArmour"|"squadSpeed"|"squadResupply";
export type Bonuses = Partial<Record<Stat|CommandStat,number>>;
export const BRANCHES = [
 {id:"precision",name:"Precision",color:"#e3ba68",detail:"Critical hits, headshots and precision weapons."},
 {id:"suppression",name:"Suppression",color:"#78c3d6",detail:"Rate of fire, stun and crowd control."},
 {id:"survival",name:"Survival",color:"#8ec6a1",detail:"Movement, recovery and another chance."},
 {id:"demolition",name:"Demolition",color:"#e9916c",detail:"Blast chains, traps and burning lanes."},
 {id:"engineering",name:"Engineering",color:"#b5c0d5",detail:"Drones, ammunition and salvage efficiency."},
 {id:"occult",name:"Occult",color:"#bc9cdd",detail:"Curses, life stealing and forbidden equipment."},
 {id:"command",name:"Command",color:"#80c7bc",detail:"Train your Operatives: weapons, survival, mobility and field supply."},
] as const;
export type Branch = typeof BRANCHES[number]["id"];
export interface Talent {
 id:string; name:string; detail:string; branch:Branch; tier:number; lane:number;
 max:number; cost:number; requires:readonly string[]; any?:boolean; effects:Bonuses;
}
type Seed = readonly [string,string,string,number,Bonuses];
const nodes=(branch:Branch,seeds:readonly Seed[]):Talent[]=>seeds.map(([id,name,detail,max,effects],i)=>({id,name,detail,branch,max,effects,
 tier:[0,1,1,2,2,3,3,4,4,5][i]!,lane:[1,0,2,0,2,0,2,0,2,1][i]!,cost:i<3?1:i<7?2:3,
 requires:i===0?[]:i<3?[seeds[0]![0]]:i===9?[seeds[7]![0],seeds[8]![0]]:[seeds[i-2]![0]],...(i===9?{any:true}:{})}));
export const TALENTS:readonly Talent[]=[
 ...nodes("precision",[
  ["steady","Steady hand","−8% weapon spread per rank.",3,{accuracy:.08}],
  ["critical","Killer instinct","+5% critical-hit chance per rank. Critical hits deal 1.5× damage.",3,{crit:.05}],
  ["deadeye","Deadeye","+15% headshot damage per rank. Unlocks scoped rifles.",3,{headshot:.15}],
  ["lethal","Lethal geometry","Critical hits gain +25% damage per rank.",3,{critPower:.25}],
  ["penetrator","Penetrator","Bullet hits deal 8% extra health damage after armour per rank.",3,{pierce:.08}],
  ["execution","Executioner","+30% damage against enemies below 15% health per rank.",2,{execute:.3}],
  ["ricochet","Ricochet","Bullets arc 12% of their damage to one nearby infected per rank.",3,{ricochet:.12}],
  ["eagle","Eagle eye","+10% critical chance and tighter spread. Unlocks the AWP.",1,{crit:.1,accuracy:.1}],
  ["headhunter","Headhunter","+30% headshot damage and heal 3 on each kill.",1,{headshot:.3,killHeal:3}],
  ["deadshot","Deadshot","+15% critical chance and +50% critical damage.",1,{crit:.15,critPower:.5}],
 ]),
 ...nodes("suppression",[
  ["quickhands","Quick hands","+10% reload speed per rank.",3,{reload:.1}],
  ["rapid","Rapid cycling","+6% fire rate per rank.",3,{fireRate:.06}],
  ["stagger","Concussion","+5% chance to stun a living infected on a direct hit per rank.",3,{stun:.05}],
  ["heavy-feed","Heavy feed","+12% fire rate; unlocks belt-fed machine guns.",1,{fireRate:.12}],
  ["aftershock","Aftershock","Stuns last 0.2 seconds longer per rank.",3,{stunHold:.2}],
  ["frostbite","Frostbite rounds","+6% chance to chill a target per rank.",3,{chill:.06}],
  ["shockwave","Shock propagation","A successful stun also stuns one other infected within 3 m.",1,{shockwave:1}],
  ["overdrive","Overdrive","+20% fire rate and +15% reload speed.",1,{fireRate:.2,reload:.15}],
  ["permafrost","Permafrost","+15% chill chance and +10% stun chance.",1,{chill:.15,stun:.1}],
  ["lockdown","Lockdown","+20% stun chance; stuns last another 0.5 seconds.",1,{stun:.2,stunHold:.5}],
 ]),
 ...nodes("survival",[
  ["constitution","Constitution","+15 maximum health per rank. Heals the added capacity.",4,{hp:15}],
  ["fleet","Fleet footed","+4% movement speed per rank.",3,{speed:.04}],
  ["guard","Hardened","Take 4% less damage per rank.",3,{taken:.04}],
  ["recovery","Cell repair","Regenerate 0.5 health per second per rank.",3,{regen:.5}],
  ["sidestep","Sidestep","+4% chance to evade an incoming direct hit per rank.",3,{dodge:.04}],
  ["bloodbank","Blood bank","Restore 2 health on each kill per rank.",3,{killHeal:2}],
  ["resilient","Resilient","Harmful status durations fall by 15% per rank.",3,{resistance:.15}],
  ["secondwind","Second wind","Survive one fatal blow per run; recover 60 health.",1,{revive:1}],
  ["ironhide","Ironhide","Take another 15% less damage; unlocks heavy plate armour.",1,{taken:.15}],
  ["undying","Undying","An additional fatal-blow recovery, +40 health and regeneration.",1,{revive:1,hp:40,regen:1}],
 ]),
 ...nodes("demolition",[
  ["ordnance","Ordnance training","+10% explosive damage per rank. Unlocks specialist explosives.",3,{blast:.1}],
  ["flak","Flak lining","Take 15% less explosive damage per rank.",3,{blastResist:.15}],
  ["incendiary","Incendiary chemistry","+15% fire damage per rank. Unlocks the flamethrower.",3,{fire:.15}],
  ["trapper","Trap specialist","+20% mine and satchel damage per rank.",3,{mine:.2}],
  ["shrapnel","Shrapnel","Explosive hits have +15% chance to cause bleeding per rank.",3,{bleed:.15}],
  ["volatile","Volatile remains","+8% chance for your kills to explode per rank. Blasts can chain.",3,{chain:.08}],
  ["dragon","Dragon breath","Direct hits have +5% chance to ignite per rank.",3,{ignite:.05}],
  ["rocketry","Rocketry","+25% explosive damage. Unlocks RPG-7 and M32.",1,{blast:.25}],
  ["inferno","Inferno","+35% fire damage and +10% ignition chance.",1,{fire:.35,ignite:.1}],
  ["chain-reaction","Chain reaction","+25% corpse-blast chance; take 30% less explosive damage.",1,{chain:.25,blastResist:.3}],
 ]),
 ...nodes("engineering",[
  ["salvager","Salvager","Earn 6% more salvage per rank.",3,{salvage:.06}],
  ["barter","Quartermaster's favor","Armory prices fall by 4% per rank.",3,{discount:.04}],
  ["robotics","Field robotics","Companion attacks deal 10% more damage per rank. Unlocks support drones.",3,{drone:.1}],
  ["reclaimer","Reclaimer","+5% chance per rank for a fired round to be recovered into reserves.",3,{ammoSave:.05}],
  ["field-medic","Field medic","Heal 0.4 health per second per rank. Unlocks the medic drone.",3,{healAura:.4}],
  ["fabricator","Ammunition fabricator","Recover one reserve round every 12 / rank seconds for the held firearm.",3,{resupply:1}],
  ["armorer","Armorer","Regenerate 1 kevlar per second per rank, up to 50.",3,{armourRegen:1}],
  ["war-machine","War machine","+35% companion attack damage. Unlocks the heavy drone.",1,{drone:.35}],
  ["aegis","Aegis program","Take 10% less damage. Unlocks the shield drone.",1,{taken:.1}],
  ["masterwork","Masterwork","Another 15% price reduction and 20% bonus salvage. Unlocks the builder's kit.",1,{discount:.15,salvage:.2}],
 ]),
 ...nodes("occult",[
  ["attunement","Arcane attunement","+10% arcane-item damage per rank. Unlocks ritual equipment.",3,{arcane:.1}],
  ["siphon","Siphon","Direct damage heals you for 2% of health damage per rank.",3,{leech:.02}],
  ["hex","Withering hex","+7% chance to slow an infected per rank.",3,{hex:.07}],
  ["blood-price","Blood price","+10% bonus salvage and +1 health on kills per rank.",2,{salvage:.1,killHeal:1}],
  ["storm-rite","Storm rite","+15% arcane damage. Unlocks the Stormcaller staff.",1,{arcane:.15}],
  ["thornskin","Thornskin","Reflect 10% of direct damage back to the attacker per rank.",3,{thorns:.1}],
  ["void-rite","Void rite","+10% arcane damage. Unlocks Void Pearls and Starfall scrolls.",1,{arcane:.1}],
  ["harvest","Soul harvest","+8% life steal and +15% kill salvage.",1,{leech:.08,salvage:.15}],
  ["entropy","Entropy","+20% chance to slow and +10% to ignite direct-hit targets.",1,{hex:.2,ignite:.1}],
  ["lich","Lich pact","+30% arcane damage and +6% life steal; take 15% more damage.",1,{arcane:.3,leech:.06,taken:-.15}],
 ]),
 ...nodes("command",[
  ["cadre","Cadre training","Operatives gain +20 maximum health per rank.",3,{squadHp:20}],
  ["drills","Fire-team drills","Operatives deal +10% damage per rank.",3,{squadDamage:.1}],
  ["conditioning","Combat conditioning","Operatives take 5% less damage per rank.",3,{squadTaken:.05}],
  ["magazine-drill","Magazine drills","Operatives reload 15% faster per rank.",3,{squadReload:.15}],
  ["combat-aid","Combat first aid","Operatives regenerate 0.4 health per second per rank.",3,{squadRegen:.4}],
  ["range-school","Range school","Operatives' weapon spread falls by 10% per rank.",3,{squadAccuracy:.1}],
  ["lining","Ballistic lining","Operatives regenerate 1 kevlar per second per rank, up to 75.",3,{squadArmour:1}],
  ["mobile-doctrine","Mobile doctrine","Operatives move 8% faster and deal 15% more damage.",1,{squadSpeed:.08,squadDamage:.15}],
  ["supply-runners","Supply runners","Operatives recover one reserve round every eight seconds.",1,{squadResupply:1}],
  ["veteran-cadre","Veteran cadre","Operatives gain 40 health, deal 20% more damage and take 10% less.",1,{squadHp:40,squadDamage:.2,squadTaken:.1}],
 ]),
 ...([
  ["precision","stormshot","Stormshot",["lethal","stagger"],"Precision × Suppression: +8% critical and stun chance.",{crit:.08,stun:.08}],
  ["suppression","cold-blood","Cold blood",["frostbite","siphon"],"Suppression × Occult: +15% chill chance and +4% life steal.",{chill:.15,leech:.04}],
  ["survival","bastion","Living bastion",["guard","aegis"],"Survival × Engineering: −12% damage taken and +30 health.",{taken:.12,hp:30}],
  ["demolition","pyromancy","Pyromancy",["dragon","storm-rite"],"Demolition × Occult: +30% fire and arcane damage.",{fire:.3,arcane:.3}],
  ["engineering","efficient-killer","Efficient killer",["reclaimer","critical"],"Engineering × Precision: +12% ammo recovery and +6% critical chance.",{ammoSave:.12,crit:.06}],
  ["occult","blood-engine","Blood engine",["siphon","recovery"],"Occult × Survival: +5% life steal and +1 health per second.",{leech:.05,regen:1}],
 ] as const).map(([branch,id,name,requires,detail,effects])=>({branch,id,name,requires,detail,effects,tier:6,lane:1,max:1,cost:4})),
];
export const talentById=(id:string):Talent|undefined=>TALENTS.find(t=>t.id===id);
export function bonuses(ranks:Readonly<Record<string,number>>):Bonuses{
 const out:Bonuses={};
 for(const t of TALENTS)for(const [key,n]of Object.entries(t.effects))out[key as Stat|CommandStat]=(out[key as Stat|CommandStat]??0)+n*(ranks[t.id]??0);
 return out;
}
export function talentLock(t:Talent,ranks:Readonly<Record<string,number>>,points:number):string{
 if((ranks[t.id]??0)>=t.max)return "Maximum rank";
 const missing=t.requires.filter(id=>!ranks[id]);
 if(missing.length&&(!t.any||missing.length===t.requires.length))return `Requires ${missing.map(id=>talentById(id)?.name??id).join(t.any?" or ":" + ")}`;
 const spent=TALENTS.filter(n=>n.branch===t.branch&&n.tier<6).reduce((sum,n)=>sum+(ranks[n.id]??0)*n.cost,0);
 if(t.tier<6&&spent<t.tier*2)return `Invest ${t.tier*2} insight in ${BRANCHES.find(b=>b.id===t.branch)!.name} (${spent}/${t.tier*2})`;
 return points<t.cost?`Need ${t.cost} insight`:"";
}
