/** Scripted planning interface: armory, authored build graph and authenticated commands. */
import {ITEMS} from "../sim/content";
import {iconOf} from "../client/looks";
import {glyphSvg} from "./glyphs";
import {el} from "./dom";
import {screenSeconds,type ScreenModel} from "./script-screen-model";
import type {ScreenOffer,ScreenTalent} from "../script/guest/screen";
import {ScriptBestiary,hashJson} from "./script-bestiary";
import {ScriptTalents} from "./script-talents";
import {ScriptSquad} from "./script-squad";
import type {GameMap} from "../sim/game-map";
type Page="armory"|"talents"|"upgrades"|"infected"|"squad";
const text=(node:HTMLElement,value:string):void=>{if(node.textContent!==value)node.textContent=value;};
const money=(n:number):string=>Math.floor(n).toLocaleString("en-US");
export class ScriptScreen{
 readonly root=el("section","script-screen kit");readonly shop=el("section","sg-shop");
 private readonly brand=el("strong","sg-brand");private readonly wave=el("strong","sg-wave");private readonly phase=el("span","sg-phase");private readonly count=el("strong","sg-count");private readonly progress=el("div","sg-progress-fill");
 private readonly wallet=el("strong","sg-wallet");private readonly cue=el("div","sg-notice");private readonly shopTitle=el("h2");private readonly shopClock=el("span","sg-shop-clock");
 private readonly shopWallet=el("strong","sg-shop-wallet");private readonly points=el("strong","sg-insight");private readonly tabs=el("nav","sg-tabs");
 private readonly search=el("input","sg-search");private readonly filters=el("div","sg-filters");private readonly pages=el("nav","sg-pages");
 private readonly rows=el("div","sg-offers");private readonly picture=el("div","sg-picture");private readonly name=el("h3");private readonly detail=el("p","sg-detail");
 private readonly requirements=el("div","sg-requirements");private readonly purchase=el("button","sg-purchase");private readonly feedback=el("div","sg-feedback");private readonly keyhelp=el("span","sg-keyhelp");
 private readonly shopFoot=el("footer","sg-shop-foot");private readonly actions=el("div","sg-actions");private readonly summary=el("div","sg-summary");private readonly summaryFacts=el("dl","sg-summary-facts");
 private readonly openButton=el("button","sg-uplink","B · Quartermaster");private readonly browser=el("div","sg-browser");private readonly inspector=el("aside","sg-inspect");private readonly bestiary=new ScriptBestiary();private readonly tree:ScriptTalents;private readonly upgradeTree:ScriptTalents;
 private model:ScreenModel|null=null;private group="";private selected="";private notice=-1;private left=-1;
 private readonly tmp:[number,number]=[0,0];
 private shopH:[number,number,boolean]=[0,0,false];private treeH:[number,number,boolean]=[0,0,false];private upgH:[number,number,boolean]=[0,0,false];
 private bestH:[number,number,boolean]=[0,0,false];private actH:[number,number,boolean]=[0,0,false];private sumH:[number,number,boolean]=[0,0,false];
 private pagesKey="";private lastWidth="";
 private rowButtons:HTMLButtonElement[]=[];private offers:readonly ScreenOffer[]=[];private page:Page="armory";
 private readonly squad:ScriptSquad;private readonly squadButton=el("button","sg-uplink","Operatives");
 open=false;
 get liveControls():boolean{return this.page==="squad"&&!!this.model?.squad;}
 constructor(mount:HTMLElement,private readonly send:(command:string)=>void,private readonly toggle:(open:boolean)=>void,map?:GameMap){
  this.squad=new ScriptSquad(send,map);
  this.tree=new ScriptTalents(node=>this.inspectTalent(node),()=>this.buy());this.upgradeTree=new ScriptTalents(node=>this.inspectTalent(node,"upgrades"),()=>this.buy());this.tree.root.dataset.graph="talents";this.upgradeTree.root.dataset.graph="upgrades";
  const hud=el("div","sg-hud"),mark=el("div","sg-mark"),status=el("div","sg-status"),progress=el("div","sg-progress");mark.append(this.brand,this.wave);status.append(this.phase,this.count);progress.append(this.progress);hud.append(mark,status,progress);
  const purse=el("div","sg-purse");purse.append(this.wallet,this.openButton,this.squadButton);this.openButton.onclick=()=>this.toggle(!this.open);this.squadButton.onclick=()=>{this.switchPage("squad");this.toggle(true);};this.purchase.onclick=()=>this.buy();
  const header=el("header","sg-shop-head"),close=el("button","sg-close","Close · B"),funds=el("div","sg-funds");funds.append(this.shopWallet,this.points);close.onclick=()=>this.toggle(false);header.append(this.shopTitle,this.shopClock,funds,close);
  this.search.type="search";this.search.placeholder="Find equipment…";this.search.setAttribute("aria-label","Search the armory");this.search.oninput=()=>this.renderRows();
  this.filters.append(this.tabs,this.search);const inspect=this.inspector;inspect.setAttribute("aria-label","Selection details");inspect.append(this.picture,this.name,this.detail,this.requirements,this.purchase);
  this.browser.append(this.rows,this.tree.root,this.upgradeTree.root,this.bestiary.root,this.squad.root);const body=el("div","sg-shop-body");body.append(this.browser,inspect);
  this.shopFoot.append(this.feedback,this.keyhelp);
  this.shop.append(header,this.pages,this.filters,body,this.shopFoot);this.shop.setAttribute("aria-label","Quartermaster and talent planner");
  this.summary.append(el("h2","","Run ended"),this.summaryFacts);this.cue.setAttribute("role","status");this.feedback.setAttribute("aria-live","polite");this.actions.setAttribute("aria-label","Run actions");
  this.root.append(hud,purse,this.cue,this.shop,this.summary,this.actions);mount.append(this.root);this.setOpen(false);
 }
 setOpen(open:boolean):void{
  if(open&&this.model?.phase==="active"&&this.model.squad)this.switchPage("squad");
  this.open=open&&(this.model?.phase==="prepare"||this.model?.phase==="active"&&this.liveControls);this.shop.hidden=!this.open;this.root.classList.toggle("sg-open",this.open);this.placeActions();this.bestiary.show(this.open&&this.page==="infected");this.squad.show(this.open&&this.page==="squad");
  if(this.open&&this.page==="armory")this.rowButtons.find(b=>b.dataset.id===this.selected)?.focus({preventScroll:true});
 }
 render(view:ScreenModel,tick:number):void{
  this.model=view;if(this.root.dataset.phase!==view.phase)this.root.dataset.phase=view.phase;text(this.brand,view.title);text(this.wave,`${view.stageLabel} ${String(view.stage).padStart(2,"0")}`);
  text(this.wallet,`${money(view.balance)} ${view.currency}`);text(this.shopWallet,`${money(view.balance)} ${view.currency}`);text(this.points,`${view.tree?.points??0} insight`);if(this.points.hidden!==!view.tree)this.points.hidden=!view.tree;
  text(this.phase,view.phase==="prepare"?"Next breach":view.phase==="over"?"Signal lost":"Breach active");text(this.count,view.phase==="active"?`${view.remaining} infected`:view.phase==="over"?"Run ended":`${screenSeconds(view,tick)}s`);
  const width=`${view.phase==="active"?Math.max(0,1-view.remaining/Math.max(1,view.total))*100:100}%`;if(width!==this.lastWidth){this.lastWidth=width;this.progress.style.width=width;}
  const openDis=view.phase!=="prepare"&&!(view.phase==="active"&&view.squad);if(this.openButton.disabled!==openDis)this.openButton.disabled=openDis;
  text(this.openButton,view.phase==="prepare"?"B · Quartermaster":view.squad&&view.phase==="active"?"B · Operatives":"Uplink offline");
  if(this.squadButton.hidden!==!view.squad)this.squadButton.hidden=!view.squad;const squadDis=view.phase==="over";if(this.squadButton.disabled!==squadDis)this.squadButton.disabled=squadDis;
  text(this.squadButton,`Operatives · ${view.squad?.used??0}/${view.squad?.limit??0}`);if(view.squad)this.squad.render(view.squad);
  if(this.summary.hidden!==(view.phase!=="over"))this.summary.hidden=view.phase!=="over";if(this.open&&view.phase!=="prepare"&&!(view.phase==="active"&&this.liveControls))this.setOpen(false);this.placeActions();
  if(view.notice&&view.notice.serial!==this.notice){this.notice=view.notice.serial;text(this.cue,view.notice.text);this.cue.dataset.tone=view.notice.tone;this.cue.classList.remove("sg-announce");void this.cue.offsetWidth;this.cue.classList.add("sg-announce");text(this.feedback,view.notice.text);}
  const dirty=(val:unknown,slot:[number,number,boolean]):boolean=>{hashJson(val,this.tmp);if(slot[2]&&slot[0]===this.tmp[0]&&slot[1]===this.tmp[1])return false;slot[0]=this.tmp[0];slot[1]=this.tmp[1];slot[2]=true;return true;};
  const shopChanged=dirty(view.shop,this.shopH),treeChanged=dirty(view.tree,this.treeH),upgChanged=dirty(view.upgrades,this.upgH);
  const bestChanged=dirty(view.bestiary,this.bestH),actChanged=dirty(view.actions,this.actH),sumChanged=dirty(view.summary,this.sumH);
  if(shopChanged){this.offers=view.shop?.offers??[];text(this.shopTitle,view.shop?.title??"Supplies");this.renderGroups();this.renderRows();}
  if(treeChanged&&view.tree)this.tree.render(view.tree);
  if(upgChanged&&view.upgrades)this.upgradeTree.render(view.upgrades);
  if(bestChanged&&view.bestiary)this.bestiary.render(view.bestiary);
  if(actChanged)this.renderActions();
  if(sumChanged)this.summaryFacts.replaceChildren(...(view.summary??[]).flatMap(f=>[el("dt","",f.label),el("dd","",f.value)]));
  const pagesKey=`${view.phase}|${this.offers.length}|${view.tree?view.tree.nodes.length:-1}|${view.upgrades?view.upgrades.nodes.length:-1}|${view.bestiary?1:0}|${view.squad?1:0}`;
  if(pagesKey!==this.pagesKey){this.pagesKey=pagesKey;this.renderPages();this.switchPage(this.page);}
  else if(shopChanged||treeChanged||upgChanged||bestChanged)this.switchPage(this.page);
  this.clock(tick);
 }
 clock(tick:number):void{if(!this.model)return;if(this.model.phase!=="prepare"){text(this.shopClock,this.model.phase==="active"?`Wave ${this.model.stage} · Live orders`:"Run ended");return;}const left=screenSeconds(this.model,tick);if(left===this.left)return;this.left=left;text(this.count,`${left}s`);text(this.shopClock,`Breach in ${left}s`);this.shopClock.classList.toggle("sg-urgent",left<=5);}
 private renderPages():void{
  const pages:Page[]=["armory"];if(this.model?.tree)pages.push("talents");if(this.model?.upgrades)pages.push("upgrades");if(this.model?.bestiary)pages.push("infected");
  if(this.model?.squad)pages.push("squad");
  this.pages.replaceChildren(...pages.map(page=>{const label=page==="squad"?"Operatives":page==="infected"?"Infected · Field guide":page==="armory"?`Armory · ${this.offers.length} offers`:page==="talents"?`Talents · ${this.model?.tree?.nodes.length??0} nodes`:`Upgrades · ${this.model?.upgrades?.nodes.length??0} modules`;const button=el("button","",label);button.dataset.page=page;button.disabled=this.model?.phase!=="prepare"&&page!=="squad";button.onclick=()=>this.switchPage(page);return button;}));
 }
 private switchPage(page:Page):void{
  if(this.model?.phase==="active"&&page!=="squad")return;
  this.page=page==="talents"&&!this.model?.tree||page==="upgrades"&&!this.model?.upgrades||page==="infected"&&!this.model?.bestiary?"armory":page;this.shop.dataset.page=this.page;
  this.rows.hidden=this.page!=="armory";this.tree.root.hidden=this.page!=="talents";this.upgradeTree.root.hidden=this.page!=="upgrades";this.filters.hidden=this.page!=="armory";this.inspector.hidden=this.page==="infected"||this.page==="squad";this.bestiary.show(this.open&&this.page==="infected");this.squad.show(this.open&&this.page==="squad");
  text(this.shopTitle,this.page==="squad"?"Squad command":this.model?.shop?.title??"Supplies");
  text(this.keyhelp,this.page==="squad"?"↑ ↓ Roster · Orders apply live · B Close":this.page==="infected"?"↑ ↓ Roster · Drag model to rotate · Scroll notes · B Close":"↑ ↓ Select · Enter Acquire · Scroll the tree · B Close");
  for(const button of this.pages.querySelectorAll("button")){const current=button.dataset.page===this.page;button.classList.toggle("sg-current",current);button.setAttribute("aria-pressed",String(current));}
  if(this.page==="armory")this.select(this.selected);else if(this.page==="talents"||this.page==="upgrades"){const node=(this.page==="upgrades"?this.upgradeTree:this.tree).current;if(node)this.inspectTalent(node,this.page);}
 }
 private renderGroups():void{
  const groups=["All",...new Set(this.offers.map(o=>o.group))];if(!groups.includes(this.group))this.group="All";
  this.tabs.replaceChildren(...groups.map(g=>{const button=el("button",g===this.group?"sg-current":"",g);button.setAttribute("aria-pressed",String(g===this.group));button.onclick=()=>{this.group=g;this.selected="";this.renderGroups();this.renderRows();};return button;}));
 }
 private renderRows():void{
  const focus=this.rows.contains(document.activeElement)?(document.activeElement as HTMLElement)?.dataset.id:undefined;
  const query=this.search.value.trim().toLowerCase(),offers=this.offers.filter(o=>(this.group==="All"||o.group===this.group)&&`${o.name} ${o.detail} ${o.group}`.toLowerCase().includes(query));
  if(!offers.some(o=>o.id===this.selected))this.selected=offers[0]?.id??"";
  this.rowButtons=offers.map(o=>{
   const button=el("button","sg-offer");button.dataset.id=o.id;const label=el("span","sg-offer-label");label.append(el("strong","sg-offer-name",o.name),el("span","sg-offer-lock",o.locked||o.group));
   button.append(label,el("span","sg-price",money(o.price)));button.classList.toggle("sg-unavailable",!!o.locked);button.onclick=()=>this.select(o.id);button.onfocus=()=>this.select(o.id);button.onkeydown=e=>{if(e.code==="Enter"){e.preventDefault();this.buy();}};button.setAttribute("aria-label",`${o.name}, ${o.price} salvage${o.locked?`, ${o.locked}`:""}`);return button;
  });
  this.rows.replaceChildren(...this.rowButtons);if(!offers.length)this.rows.append(el("p","sg-no-results","No equipment matches. Try another name or category."));if(this.page==="armory")this.select(this.selected);
  if(focus)this.rowButtons.find(b=>b.dataset.id===focus)?.focus({preventScroll:true});
 }
 private select(id:string):void{
  this.selected=id;const o=this.offers.find(o=>o.id===id);for(const b of this.rowButtons){b.classList.toggle("sg-selected",b.dataset.id===id);b.setAttribute("aria-pressed",String(b.dataset.id===id));}
  this.requirements.replaceChildren();
  if(!o){text(this.name,"No equipment selected");text(this.detail,"Select equipment to inspect its requirements.");this.purchase.disabled=true;this.picture.replaceChildren();return;}
  text(this.name,o.name);text(this.detail,o.detail);this.purchase.disabled=!!o.locked;text(this.purchase,o.locked||`Acquire · ${money(o.price)} salvage`);
  if(o.item&&ITEMS.find(o.item))this.picture.innerHTML=glyphSvg(iconOf(o.item),"sg-glyph");else this.picture.innerHTML='<svg viewBox="0 0 120 70" aria-hidden="true"><path d="M49 12h22v12h13v22H71v13H49V46H36V24h13z" fill="none" stroke="currentColor" stroke-width="3"/></svg>';
  if(o.talent){const node=this.model?.tree?.nodes.find(n=>n.id===o.talent);if(node){const button=el("button","sg-require-link",`${node.rank?"Trained":"Requires"}: ${node.name} →`);button.onclick=()=>{this.switchPage("talents");this.tree.jump(node.id);};this.requirements.append(button);}}
 }
 private inspectTalent(n:ScreenTalent,kind:"talents"|"upgrades"="talents"):void{
  if(this.page!==kind)return;const graph=kind==="upgrades"?this.model?.upgrades:this.model?.tree;text(this.name,`${n.name} · ${n.rank}/${n.max}`);text(this.detail,n.detail);this.purchase.disabled=!!n.locked;text(this.purchase,n.locked||`Train rank ${n.rank+1} · ${n.price} ${graph?.currency??"insight"}`);
  this.picture.innerHTML='<svg viewBox="0 0 120 70" aria-hidden="true"><path d="M60 6 86 21v28L60 64 34 49V21zM60 20v29M47 34h26" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  this.requirements.replaceChildren();if(n.requires.length)this.requirements.append(el("span","sg-prereq-title",n.any?"Train either prerequisite":"Prerequisites"));
  if(n.talent){const talent=this.model?.tree?.nodes.find(t=>t.id===n.talent);if(talent){const link=el("button","sg-require-link",`Talent: ${talent.name} →`);link.onclick=()=>{this.switchPage("talents");this.tree.jump(talent.id);};this.requirements.append(link);}}
  for(const id of n.requires){const parent=graph?.nodes.find(t=>t.id===id);if(parent){const link=el("button","sg-require-link",`${parent.rank?"Trained":"Needed"}: ${parent.name} →`);link.onclick=()=>(kind==="upgrades"?this.upgradeTree:this.tree).jump(id);this.requirements.append(link);}}
 }
 private renderActions():void{this.actions.replaceChildren(...(this.model?.actions??[]).map(a=>{const b=el("button","sg-action",a.label);b.onclick=()=>{if(!a.command.endsWith("extend"))this.toggle(false);this.send(a.command);};return b;}));}
 private placeActions():void{const target=this.open?this.shopFoot:this.model?.phase==="over"?this.summary:this.root;if(this.actions.parentElement!==target)target.append(this.actions);}
 move(step:number):void{if(this.page==="squad"){this.squad.move(step);return;}if(this.page==="infected"){this.bestiary.move(step);return;}if(this.page!=="armory"){(this.page==="upgrades"?this.upgradeTree:this.tree).move(step);return;}const i=this.rowButtons.findIndex(b=>b.dataset.id===this.selected),b=this.rowButtons[(i+step+this.rowButtons.length)%this.rowButtons.length];if(b){this.select(b.dataset.id!);b.focus({preventScroll:true});b.scrollIntoView({block:"nearest"});}}
 buy():void{
  if(this.model?.phase!=="prepare"||this.page==="infected"||this.page==="squad")return;
  if(this.page!=="armory"){const graph=this.page==="upgrades"?this.model.upgrades:this.model.tree,node=(this.page==="upgrades"?this.upgradeTree:this.tree).current;if(!node||node.locked||!graph)return;text(this.feedback,`Training ${node.name}…`);this.send(`${graph.command} ${node.id}`);return;}
  const offer=this.offers.find(o=>o.id===this.selected);if(!offer||offer.locked||!this.model.shop)return;text(this.feedback,`Requesting ${offer.name}…`);this.send(`${this.model.shop.command} ${offer.id}`);
 }
 dispose():void{this.bestiary.dispose();this.root.remove();}
}
