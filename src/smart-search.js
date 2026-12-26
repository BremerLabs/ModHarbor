'use strict';
// Local query interpretation and text evidence. No model, account or remote
// prompt transmission. Providers receive only bounded search terms.
const CONCEPTS=[
 ['safe-rooms','Sichere Räume',['safe room','safe rooms','saferoom','saferooms','safe zone','safe zones','saferooms','sicherer raum','sichere raume','sicheren raumen','sicherheitsraum','schutzraum','schutzraume']],
 ['saving','Speichern / Checkpoints',['checkpoint','checkpoints','save game','save progress','saving','speichern','spielstand','spielstande','zwischenspeichern']],
 ['backpack','Rucksack / Inventar',['backpack','backpacks','rucksack','rucksacke','inventory','inventar','inventory slots','inventarplatze','inventarplatz','inventarerweiterung','taschen']],
 ['players','Mehr Spieler',['more players','player limit','mehr spieler','spielerlimit','multiplayer','lobby','coop','co op']],
 ['revive','Wiederbeleben',['revive','revival','respawn','wiederbeleben','wiederbelebung','respawnen']],
 ['map','Karte / Minimap',['minimap','mini map','map','karte','weltkarte','landkarte']],
 ['performance','Leistung / FPS',['performance','optimization','optimisation','fps','leistung','optimierung','ruckeln','lag','lags']],
 ['lighting','Licht / Sicht',['flashlight','lighting','light','night vision','taschenlampe','beleuchtung','licht','nachtsicht','heller']],
 ['building','Bauen',['building','build','construction','bauen','bauwerk','bauwerke','gebaude']],
 ['farming','Anbau / Landwirtschaft',['farming','farm','crops','agriculture','anbau','landwirtschaft','pflanzen']],
 ['automation','Automatisierung',['automation','automate','automatisierung','automatisch','maschinen','machines']],
 ['language','Sprache / Übersetzung',['translation','german','deutsch','ubersetzung','sprache','language']],
 ['enemies','Gegner',['enemy','enemies','monster','monsters','gegner','feinde','mobs']],
 ['shaders','Shader',['shader','shaders','grafik','graphics']],
 ['hud','Oberfläche',['hud','interface','user interface','oberflache','benutzeroberflache']],
 ['storage','Lager / Stapel',['storage','stack','stacks','stack size','lager','stapeln','stapel','kisten','chests']],
 ['weapons','Waffen',['weapon','weapons','gun','guns','waffe','waffen']],
 ['cosmetic','Aussehen',['cosmetic','cosmetics','skin','skins','outfit','outfits','kostume','kleidung']],
 ['difficulty','Schwierigkeit',['difficulty','easier','harder','schwierigkeit','einfacher','schwerer']]
].map(([id,label,terms])=>({id,label,terms}));
const STOP=new Set(('ich mochte will suche hatte gern gerne bitte mir mich wir uns ein eine einen einer einem eines das dass der die den dem des ist sind wird gibt haben hat mod mods modification fur in im am zum zur zu mit von und oder wo damit welche welcher welches es so etwas mehr kann konnen soll sollte game spiel minecraft repo fallout supermarket together java edition i want would like find looking for a an the that which where with of to in my me please modding need can be have has it is are there').split(/\s+/));
function fold(value){return String(value||'').slice(0,50000).replace(/([a-z])([A-Z])/g,'$1 $2').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/ß/g,'ss').replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');}
function includesTerm(haystack,needle){return (' '+haystack+' ').includes(' '+fold(needle)+' ');}
function parseWish(query,gameName=''){
 if(typeof query!=='string'||query.length>600||/[\x00-\x1f]/.test(query))throw new Error('Bitte einen Suchwunsch mit höchstens 600 Zeichen eingeben.');
 let q=fold(query);const excludes=[];
 q=q.replace(/\b(?:ohne|keine|keinen|kein|keiner|without|no)\s+([a-z0-9]+(?:\s+(?:room|rooms|zone|zones|map|vision))?)/g,(_m,s)=>{excludes.push(s);return ' ';});
 const concepts=CONCEPTS.filter(c=>c.terms.some(t=>includesTerm(q,t)));
 let remaining=q;for(const c of concepts)for(const t of [...c.terms].sort((a,b)=>b.length-a.length)){const f=fold(t);remaining=(' '+remaining+' ').split(' '+f+' ').join(' ').trim();}
 const gameWords=new Set(fold(gameName).split(' '));const tokens=[...new Set(remaining.split(' ').filter(t=>t.length>=3&&!STOP.has(t)&&!gameWords.has(t)))].slice(0,8);
 const groups=[...concepts.map(c=>({label:c.label,terms:[...new Set(c.terms.map(fold))]})),...tokens.map(t=>({label:t,terms:[t]}))].slice(0,10);
 const excluded=[...new Set(excludes.flatMap(s=>{const c=CONCEPTS.find(c=>c.terms.some(t=>fold(t)===s));return c?c.terms.map(fold):[s];}))].slice(0,40);
 const queries=[...concepts.flatMap(c=>c.terms.filter(t=>/^[a-z ]+$/.test(t)).slice(0,1)),...tokens, ...concepts.flatMap(c=>c.terms.slice(1,2))];
 return {groups,excluded,queries:[...new Set(queries)].slice(0,4),terms:groups.map(g=>g.label),limit:4};
}
function plain(value){return String(value||'').slice(0,40000).replace(/<[^>]*>/g,' ').replace(/\[[^\]]*\]\([^)]*\)/g,m=>m.replace(/^\[|\]\(.*$/g,'')).replace(/\s+/g,' ').trim();}
function rankItems(items,parsed,gameId){
 const seen=new Set(),ranked=[];
 for(const item of items){if(item.gameId!==gameId||typeof item.id!=='string')continue;const key=item.source+':'+gameId+':'+item.id;if(seen.has(key))continue;seen.add(key);
  const name=fold(item.name),body=plain(item.description||item.summary),hay=fold(item.name+' '+body);
  if(parsed.excluded.some(t=>includesTerm(hay,t)))continue;
  const matched=parsed.groups.map(g=>({label:g.label,term:g.terms.find(t=>includesTerm(hay,t)),title:g.terms.some(t=>includesTerm(name,t))})).filter(g=>g.term);
  if(!matched.length)continue;
  const score=matched.reduce((n,m)=>n+(m.title?7:3),0)+(matched.length===parsed.groups.length?6:0);
  const term=matched.find(m=>includesTerm(fold(body),m.term))?.term;
  let snippet=body.slice(0,230);if(term){const words=body.split(/\s+/);let pos=words.findIndex((_w,i)=>includesTerm(fold(words.slice(i,i+Math.min(5,words.length-i)).join(' ')),term));if(pos>=0){const start=Math.max(0,pos-8);snippet=(start?'… ':'')+words.slice(start,start+34).join(' ');if(start+34<words.length)snippet+=' …';}}
  if(!snippet)snippet=item.name;
  ranked.push({...item,match:{terms:matched.map(m=>m.label),snippet,coverage:`${matched.length} von ${parsed.groups.length} Suchthemen im Anbietertext`,basis:'Anbietertext, Funktion nicht im Spiel geprüft'},_score:score});
 }
 ranked.sort((a,b)=>b._score-a._score||(Number(b.downloads)||0)-(Number(a.downloads)||0)||a.name.localeCompare(b.name));
 return ranked.slice(0,120).map(({_score,...item})=>item);
}
async function smartSearch(catalog,{gameId,source='all',query='',gameVersion='',loader='',loaderVersion='',profileFilter=false,minecraftSideFilter='all',minecraftContent='mod'}={}){
 const {requireGame,bindingFor}=require('./games');const game=requireGame(gameId);const parsed=parseWish(query,game.name);
 if(source==='github')throw new Error('GitHub benötigt ein konkretes Projekt. Dafür die Wortsuche mit owner/repository verwenden.');
 const supported=['thunderstore','modrinth','nexus','gamebanana','vintagestory','curseforge','ficsit'];if(source!=='all'&&!supported.includes(source))throw new Error('Diese Quelle hat keine direkte intelligente Suche.');
 if(!parsed.groups.length)return {items:[],warnings:['Beschreibe die gewünschte Funktion, z.B. „Rucksack mit mehr Inventarplätzen“.'],search:{terms:[],sources:[],limited:true}};
  const allowCf=gameId==='minecraft'&&!!(await catalog.curseforge?.getKey?.());
  const sources=(source==='all'&&gameId==='minecraft'&&(minecraftSideFilter!=='all'||minecraftContent!=='mod')?['modrinth']:source==='all'?supported:[source]).filter(s=>bindingFor(gameId,s)&&(s!=='curseforge'||allowCf));const items=[],warnings=[],coverage=[];const tasks=[];
  for(const provider of sources){if(provider==='thunderstore')tasks.push(async()=>{const d=await catalog.thunderPackages(gameId);items.push(...d.items.filter(p=>!p.is_removed).map(p=>catalog.thunderItem(p,gameId)));if(d.warning)warnings.push(d.warning);coverage.push({source:provider,count:d.items.length,scope:'vollständiger geladener Paketkatalog',stale:!!d.stale});});else for(const q of parsed.queries)tasks.push(async()=>{const d=await catalog.search({gameId,source:provider,query:q,gameVersion,loader,loaderVersion,profileFilter,descriptionSearch:true,minecraftSideFilter,minecraftContent});items.push(...d.items);warnings.push(...d.warnings);coverage.push({source:provider,query:q,count:d.items.length,scope:'begrenzte API-Suchergebnisse'});});}
 let cursor=0;await Promise.all(Array.from({length:Math.min(4,tasks.length)},async()=>{while(cursor<tasks.length){try{await tasks[cursor++]();}catch(e){warnings.push(e.message);}}}));
 if(!sources.length)warnings.push('Für dieses Spiel ist noch kein direkter Katalog zugeordnet. Quellen erneut prüfen oder die Webansicht verwenden.');
 return {items:rankItems(items,parsed,gameId),warnings:[...new Set(warnings)],search:{terms:parsed.terms,excluded:parsed.excluded,sources:coverage,limited:true,note:'Lokale Schlagwort- und Synonymsuche in echten Anbietertexten. Weitere API-Treffer und Webseiten können fehlen; keine Funktions- oder Kompatibilitätsgarantie.'}};
}
module.exports={CONCEPTS,fold,parseWish,rankItems,smartSearch};
