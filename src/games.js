'use strict';
const crypto=require('node:crypto');
const path=require('node:path');
const {canonicalGameId}=require('./satisfactory-game');

const DEFAULT_GAMES=[
 {id:'repo',name:'R.E.P.O.',subtitle:'Gemeinsam auf Beutezug',accent:'#b9f16d',steamId:'3241660',executable:'REPO.exe',adapter:'bepinex',bindings:{thunderstore:'repo',nexus:'repo',gamebanana:23373}},
 {id:'minecraft',name:'Minecraft',subtitle:'Java Edition · Deine eigene Welt',accent:'#58cfa1',steamId:null,executable:'',adapter:'minecraft',bindings:{modrinth:'minecraft',nexus:'minecraft',gamebanana:4507,curseforge:'minecraft'}},
 {id:'fallout4',name:'Fallout 4',subtitle:'Ein anderes Commonwealth',accent:'#e9bf70',steamId:'377160',executable:'Fallout4.exe',adapter:'fallout4',bindings:{nexus:'fallout4',gamebanana:5518}},
 {id:'supermarket',name:'Supermarket Together',subtitle:'Euer Laden. Eure Regeln.',accent:'#a9b8ff',steamId:'2709570',executable:'Supermarket Together.exe',adapter:'bepinex',bindings:{thunderstore:'supermarket-together',nexus:'supermarkettogether'}},
 {id:'satisfactory',name:'Satisfactory',subtitle:'Fabriken bauen · Satisfactory Mod Loader',accent:'#f2a549',steamId:'526870',executable:'FactoryGameSteam.exe',adapter:'satisfactory',bindings:{ficsit:'satisfactory'},cover:'assets/covers/satisfactory.svg'},
 {id:'houseflipper2',name:'House Flipper 2',subtitle:'Häuser, Aufträge und eigene Karten',accent:'#4388ff',steamId:'1190970',executable:'HouseFlipper2.exe',adapter:'browse',bindings:{nexus:'houseflipper2'},maps:'houseflipper2'}
].map(g=>({...g,maps:g.id==='minecraft'?'minecraft':g.maps||'',folder:'',configured:false,added:false,detected:false,cover:g.cover||`assets/covers/default.svg`,builtin:true}));

// Installation capabilities are maintained code, never instructions received
// from a mod page, discovered API, archive or shared profile.
const SUPPORTED_STEAM={
 '613100':{name:'House Flipper',executable:'HouseFlipper.exe',adapter:'bepinex',cover:'assets/covers/default.svg',bindings:{nexus:'houseflipper'}},
 '892970':{name:'Valheim',executable:'valheim.exe',adapter:'bepinex',cover:'assets/covers/default.svg',bindings:{thunderstore:'valheim'},packRoots:['BepInExPack_Valheim']},
 '1966720':{name:'Lethal Company',executable:'Lethal Company.exe',adapter:'bepinex',cover:'assets/covers/default.svg',bindings:{thunderstore:'lethal-company'}},
 '632360':{name:'Risk of Rain 2',executable:'Risk of Rain 2.exe',adapter:'bepinex',cover:'assets/covers/default.svg',bindings:{thunderstore:'riskofrain2'}}
};
function normalizeName(value){return String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'');}
function isGameId(id){return typeof id==='string'&&(DEFAULT_GAMES.some(g=>g.id===id)||/^(?:steam-[1-9][0-9]{0,10}|game-[a-f0-9]{24})$/.test(id));}
function gameIdFor({steamId,name}) {
 if(String(steamId)==='526870')return 'satisfactory';
 if(steamId&&String(steamId)!=='526870'&&normalizeName(name)==='satisfactory')return 'steam-'+steamId;
 const builtin=DEFAULT_GAMES.find(g=>(steamId&&g.steamId===String(steamId))||normalizeName(g.name)===normalizeName(name));
 return builtin?.id||(steamId?'steam-'+steamId:'game-'+crypto.createHash('sha256').update(normalizeName(name)).digest('hex').slice(0,24));
}
function cleanName(value){if(typeof value!=='string'||!value.trim()||value.length>200||/[\x00-\x1f\x7f]/.test(value))throw new Error('Ungültiger Spielname.');return value.trim();}
function validBindings(raw={}) {
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Ungültige Spielquellen.');
 const value={};
 for(const [key,binding] of Object.entries(raw)) {
  if(['thunderstore','nexus','curseforge'].includes(key)){if(typeof binding!=='string'||!/^[a-z0-9][a-z0-9-]{0,100}$/.test(binding))throw new Error('Ungültige Quellenkennung.');value[key]=binding;}
  else if(['gamebanana','modworkshop'].includes(key)){if(!Number.isSafeInteger(binding)||binding<1||binding>1e12)throw new Error('Ungültige Quellenkennung.');value[key]=binding;}
  else if(key==='vintagestory'&&binding==='vintagestory')value[key]=binding;
  else if(key==='modrinth'&&binding==='minecraft')value[key]=binding;
  else if(key==='ficsit'&&binding==='satisfactory')value[key]=binding;
  else throw new Error('Unbekannte Spielquelle.');
 }
 return value;
}
function validExtraSources(raw=[]){
 if(!Array.isArray(raw)||raw.length>30)throw new Error('Höchstens 30 zusätzliche Webseiten pro Spiel.');
 const seen=new Set();return raw.map(s=>{if(!s||typeof s.name!=='string'||!s.name.trim()||s.name.length>80||/[\x00-\x1f]/.test(s.name))throw new Error('Ungültiger Quellenname.');let url=require('./community').publicUrl(s.url);if(!url)throw new Error('Bitte eine öffentliche HTTPS-Projektseite verwenden.');const original=new URL(s.url);if(original.search.length>1000||[...original.searchParams.keys()].some(k=>/(?:key|token|secret|password|session|authorization|signature|expires|auth)/i.test(k)))throw new Error('Bitte eine dauerhafte Projektseite ohne Anmeldungs- oder Downloadschlüssel verwenden.');url+=original.search;const id='custom-'+crypto.createHash('sha256').update(url).digest('hex').slice(0,24);if(seen.has(id))throw new Error('Diese Webseite ist bereits hinzugefügt.');seen.add(id);return{id,name:s.name.trim(),url};});
}
function steamCover(id){return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/header.jpg`;}
class GameRegistry {
 constructor(){this.entries=new Map(DEFAULT_GAMES.map(g=>[g.id,structuredClone(g)]));for(const [steamId,g]of Object.entries(SUPPORTED_STEAM))this.register({...g,id:'steam-'+steamId,steamId,folder:'',added:false});}
 get(id){return this.entries.get(canonicalGameId(id));}
 list(){return [...this.entries.values()].map(g=>structuredClone(g));}
 register(raw,persist=true) {
  if(!raw||!isGameId(raw.id))throw new Error('Ungültige Spielkennung.');
  if(canonicalGameId(raw.id)==='satisfactory'){
    if(raw.steamId!=null&&String(raw.steamId)!=='526870')throw new Error('Spiel und Steam-Kennung widersprechen sich.');
    raw={...raw,id:'satisfactory',steamId:'526870',bindings:{ficsit:'satisfactory'}};
  }else if(raw.bindings?.ficsit||String(raw.steamId)==='526870')throw new Error('Diese Quelle oder Steam-Kennung ist Satisfactory vorbehalten.');
  const name=cleanName(raw.name),base=DEFAULT_GAMES.find(g=>g.id===raw.id);
  const steamId=raw.steamId==null?null:String(raw.steamId);
  if(steamId&&!/^[1-9][0-9]{0,10}$/.test(steamId))throw new Error('Ungültige Steam-Spielkennung.');
  if((raw.id.startsWith('steam-')&&raw.id!=='steam-'+steamId)||(base&&base.steamId!==steamId))throw new Error('Spiel und Steam-Kennung widersprechen sich.');
  const supported=base||SUPPORTED_STEAM[steamId]||{},prior=this.get(raw.id);
  if(raw.folder!==undefined&&(typeof raw.folder!=='string'||(raw.folder&&!path.isAbsolute(raw.folder))||raw.folder.includes('\0')))throw new Error('Ungültiger Spielordner.');
  const game={id:raw.id,name:base?.name||supported.name||name,subtitle:base?.subtitle||'Deine Mods · Deine Spielwelt',accent:base?.accent||'#8de3c5',steamId,
   adapter:supported.adapter||'browse',executable:supported.executable||'',packRoots:supported.packRoots||[],
   bindings:{...validBindings(prior?.bindings||{}),...validBindings(raw.bindings||{}),...(supported.bindings||{}),...(!steamId&&raw.id===gameIdFor({name:'Vintage Story'})?{vintagestory:'vintagestory'}:{})},
   extraSources:validExtraSources(raw.extraSources??prior?.extraSources??[]),
   extraMapSources:validExtraSources(raw.extraMapSources??prior?.extraMapSources??[]),
   folder:raw.folder??prior?.folder??'',configured:!!(raw.folder??prior?.folder),cover:base?.cover||supported.cover||(steamId?steamCover(steamId):''),builtin:!!base,
   added:typeof raw.added==='boolean'?raw.added:prior?.added??Boolean(raw.folder),
   detected:typeof raw.detected==='boolean'?raw.detected:prior?.detected||false,
   platform:['steam','epic','gog','xbox','other','manual'].includes(raw.platform)?raw.platform:prior?.platform||'',
   maps:base?.maps||(raw.id==='minecraft'?'minecraft':''),
   stores:[...new Set([...(prior?.stores||[]),...(Array.isArray(raw.stores)?raw.stores.filter(s=>['steam','epic','gog','xbox','other','manual'].includes(s)):[])])],
   sourceCheckedAt:typeof raw.sourceCheckedAt==='string'?raw.sourceCheckedAt:prior?.sourceCheckedAt||'',sourceWarnings:Array.isArray(raw.sourceWarnings)?raw.sourceWarnings.filter(s=>typeof s==='string').slice(0,20).map(s=>s.slice(0,300)):prior?.sourceWarnings||[]};
  if(game.id==='satisfactory'){
   game.build=/^[1-9]\d{3,8}$/.test(String(raw.build||''))?String(raw.build):'';
   game.gameVersion=typeof raw.gameVersion==='string'&&/^\d+(?:\.\d+){1,4}$/.test(raw.gameVersion)?raw.gameVersion:'';
   game.configured=Boolean(game.folder&&game.build);
   game.stores=game.configured&&['steam','epic'].includes(game.platform)?[game.platform]:[];
   game.executable=game.platform==='epic'?'FactoryGameEGS.exe':'FactoryGameSteam.exe';
  }
  if(persist)this.entries.set(game.id,game);return structuredClone(game);
 }
}
const registry=new GameRegistry();
function requireGame(id){let g=registry.get(id);if(!g){const known=supportedDefinition(id);if(known)g=registry.register(known);}if(!g)throw new Error('Dieses Spiel zuerst über „Spiele erkennen“ oder „Spiel hinzufügen“ in ModHarbor aufnehmen.');return g;}
function adapterFor(id){return registry.get(id)?.adapter||'browse';}
function assertInstallable(id){requireGame(id);if(adapterFor(id)==='browse')throw new Error('Für dieses Spiel ist die automatische Einrichtung noch nicht unterstützt. Geprüfte Downloads bleiben im ModHarbor-Downloadbereich; das Spiel wird nicht verändert.');}
function bindingFor(id,source){return registry.get(id)?.bindings?.[source];}
function supportedDefinition(id){const b=DEFAULT_GAMES.find(g=>g.id===id);if(b)return structuredClone(b);const sid=/^steam-([1-9][0-9]{0,10})$/.exec(id)?.[1],s=SUPPORTED_STEAM[sid];return s?{...structuredClone(s),id,steamId:sid}:null;}
module.exports={DEFAULT_GAMES,SUPPORTED_STEAM,GameRegistry,registry,isGameId,gameIdFor,normalizeName,validBindings,requireGame,adapterFor,assertInstallable,bindingFor,steamCover,supportedDefinition,validExtraSources};
