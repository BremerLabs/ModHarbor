'use strict';
const {requireGame,bindingFor}=require('./games');
const {publicUrl,nexusSearch,bananaProject,bananaItem}=require('./community');
const text=v=>typeof v==='string'?v.slice(0,100000).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'').replace(/<(?:br|\/p|\/div|\/li|\/h[1-6])\s*\/?\s*>/gi,'\n').replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>'):'';
async function details(catalog,item){
 requireGame(item?.gameId);if(typeof item.id!=='string'||item.id.length>150)throw Error('Ungültige Projektkennung.');
 let project,description='',images=[],dependencies=[],license='',website='',warnings=[];
 if(item.source==='modrinth'){
  if(item.gameId!=='minecraft'||!/^[-A-Za-z0-9_]+$/.test(item.id))throw Error('Ungültige Modrinth-Mod.');
   const type=item.projectType||'mod';if(!['mod','shader','resourcepack'].includes(type))throw Error('Ungültige Minecraft-Inhaltsart.');
   const p=await catalog.request('https://api.modrinth.com/v2/project/'+encodeURIComponent(item.id));if(p.project_type!==type||(!p.id))throw Error('Das Modrinth-Projekt passt nicht zur gewählten Minecraft-Inhaltsart.');
   project={id:p.id,gameId:item.gameId,source:item.source,projectType:type,name:p.title,author:item.author,icon:publicUrl(p.icon_url),summary:text(p.description),downloads:Number(p.downloads)||0,updated:p.updated||'',url:'https://modrinth.com/'+type+'/'+encodeURIComponent(p.slug||p.id)};description=text(p.body);images=(p.gallery||[]).map(g=>({url:publicUrl(g.url),title:text(g.title)}));license=text(p.license?.name||p.license?.id);website=publicUrl(p.source_url);
 }else if(item.source==='curseforge'){
  const p=await catalog.curseforge.project(item.id);project=catalog.curseforge.item(p);description=text((await catalog.curseforge.request('/v1/mods/'+p.id+'/description')).data);images=(p.screenshots||[]).map(g=>({url:publicUrl(g.url||g.thumbnailUrl),title:text(g.title)}));website=publicUrl(p.links?.sourceUrl);
 }else if(item.source==='thunderstore'){
  const p=(await catalog.thunderPackages(item.gameId)).items.find(p=>p.full_name===item.id||p.owner+'-'+p.name===item.id);if(!p)throw Error('Mod nicht im Spielkatalog gefunden.');project=catalog.thunderItem(p,item.gameId);const v=p.versions?.[0];description=text(v?.description);dependencies=v?.dependencies||[];website=publicUrl(v?.website_url);
  if(/^[A-Za-z0-9_]+$/.test(p.owner)&&/^[A-Za-z0-9_]+$/.test(p.name)&&/^\d+\.\d+\.\d+$/.test(v?.version_number||''))try{const readme=await catalog.request(`https://thunderstore.io/api/experimental/package/${p.owner}/${p.name}/${v.version_number}/readme/`,{maxBytes:512*1024,timeout:12000});if(typeof readme.markdown==='string'){description=text(readme.markdown);images=[...readme.markdown.matchAll(/!\[([^\]]*)\]\((https:\/\/[^\s)]+)(?:\s+[^)]*)?\)/g)].slice(0,15).map(m=>({url:publicUrl(m[2]),title:text(m[1])}));}}catch{warnings.push('Das vollständige README ist momentan nicht erreichbar. Kurzbeschreibung und Originalquelle bleiben verfügbar.');}
 }else if(item.source==='nexus'){
  const domain=bindingFor(item.gameId,'nexus');if(!domain||!/^\d+$/.test(item.id))throw Error('Ungültige Nexus-Mod.');project=(await nexusSearch(catalog,item.gameId,`https://www.nexusmods.com/${domain}/mods/${item.id}`)).find(p=>p.id===item.id);if(!project)throw Error('Nexus-Projekt nicht gefunden.');description=text(project.description);
 }else if(item.source==='gamebanana'){
  const p=await bananaProject(catalog,item.gameId,item.id);project=bananaItem(p,item.gameId);description=text(p._sText||p._sDescription);images=(p._aPreviewMedia?._aImages||[]).map(g=>({url:publicUrl(g._sUrl||(g._sBaseUrl+'/'+g._sFile)),title:''}));
 }else if(item.source==='local'){
  project={...item,url:''};description='Diese Mod wurde manuell importiert. Es ist keine verlässlich zugeordnete Projektseite hinterlegt.';warnings.push('Versionen müssen über eine bekannte Originalquelle oder einen neuen Archivimport gewählt werden.');
 }else{
  const r=await catalog.versions({item,checkProfile:false});project=r.project||item;description=text(r.versions?.[0]?.description||project.description||project.summary);warnings.push('Zusätzliche Informationen stehen auf der Originalseite.');
 }
 images=[{url:publicUrl(project.icon),title:project.name},...images].filter(x=>x.url).filter((x,i,a)=>a.findIndex(y=>y.url===x.url)===i).slice(0,16);
 return{project,description:description||text(project.summary)||'Keine zusätzliche Beschreibung vom Anbieter geliefert.',images,dependencies:dependencies.slice(0,100).map(text),license,website,warnings};
}
module.exports={details,text};
