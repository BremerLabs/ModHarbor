'use strict';
const safe=v=>typeof v==='string'&&/^[A-Za-z0-9_.+-]{1,60}$/.test(v);
class MinecraftVersions {
 constructor(catalog){this.catalog=catalog;this.cache=new Map();}
 async get({gameId='minecraft',gameVersion='',loader=''}={}){
  if(gameId!=='minecraft')return{games:[],loaders:[],warnings:[]};
  if((gameVersion&&!safe(gameVersion))||!['','neoforge','forge','fabric','quilt'].includes(loader))throw Error('Ungültige Minecraft-Versionsauswahl.');
  const key=gameVersion+'|'+loader,old=this.cache.get(key);if(old&&Date.now()-old.at<3600000)return structuredClone(old.value);
  const result={games:[],loaders:[],warnings:[]};
  const request=url=>this.catalog.request(url,{maxBytes:3*1024*1024,timeout:12000});
  await Promise.allSettled([
   (async()=>{try{const m=await request('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');if(!Array.isArray(m.versions))throw Error('Ungültige Minecraft-Versionsliste.');result.games=m.versions.filter(v=>safe(v.id)&&['release','snapshot','old_beta','old_alpha'].includes(v.type)).slice(0,3000).map(v=>({version:v.id,type:v.type}));}catch(e){result.warnings.push('Minecraft-Versionen nicht erreichbar: '+e.message);}})(),
   (async()=>{if(!loader||!gameVersion)return;try{
    let versions=[];
    if(loader==='fabric'||loader==='quilt'){
     const host=loader==='fabric'?'https://meta.fabricmc.net/v2':'https://meta.quiltmc.org/v3';const data=await request(host+'/versions/loader/'+encodeURIComponent(gameVersion));if(!Array.isArray(data))throw Error('Ungültige Loader-Liste.');versions=data.map(v=>v.loader?.version);
    }else if(loader==='forge'){
     const xml=await this.catalog.request('https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml',{format:'text',maxBytes:3*1024*1024,timeout:12000});if(typeof xml!=='string')throw Error('Ungültige Forge-Versionsliste.');versions=[...xml.matchAll(/<version>([^<]{1,120})<\/version>/g)].map(m=>m[1]).filter(v=>v.startsWith(gameVersion+'-')).map(v=>v.slice(gameVersion.length+1));
    }else{
     const data=await request('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge');const match=gameVersion.match(/^1\.(\d+)\.(\d+)$/);const prefix=match?`${match[1]}.${match[2]}.`:gameVersion==='1.21'?'21.0.':null;
     if(!prefix){result.warnings.push('Für diese Minecraft-Ausgabe ist die NeoForge-Versionszuordnung noch nicht bestätigt. Bitte den Build manuell prüfen.');return;}
     if(!Array.isArray(data.versions))throw Error('Ungültige NeoForge-Liste.');versions=data.versions.filter(v=>v.startsWith(prefix));
    }
    result.loaders=[...new Set(versions.filter(safe))].sort((a,b)=>b.localeCompare(a,undefined,{numeric:true})).slice(0,2000);
    if(!result.loaders.length)result.warnings.push('Keine Loader-Versionen für diese Spielversion gemeldet. Manuelle Angaben bleiben möglich.');
   }catch(e){result.warnings.push('Loader-Versionen nicht erreichbar: '+e.message);}})()
  ]);
  if(!result.warnings.length){while(this.cache.size>=64)this.cache.delete(this.cache.keys().next().value);this.cache.set(key,{at:Date.now(),value:structuredClone(result)});}return result;
 }
}
module.exports={MinecraftVersions};
