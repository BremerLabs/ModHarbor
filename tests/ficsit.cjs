'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Catalog}=require('../src/catalog');
const ficsit=require('../src/ficsit');
const profile={gameId:'satisfactory',loader:'sml',gameVersion:'588266',mods:[]};
const req=(mod_reference,condition,optional=false)=>({mod_reference,condition,optional});
function project(ref,versions,hidden=false){
 const id='id'+ref;
 const rows=versions.map(([version,deps=[],game_version='>=520140'],i)=>{
   const key='file'+ref+i;
   return {id:key,mod_id:id,version,approved:true,stability:'release',game_version,dependencies:deps,
     targets:['WindowsServer','Windows'].map(targetName=>({targetName,link:'/v1/version/'+key+'/'+targetName+'/download',size:500,hash:'a'.repeat(64)}))};
 });
 return {id,name:ref,mod_reference:ref,approved:true,hidden,compatibility:{EA:{state:'Works'}},versions:rows,latestVersions:{release:rows[0]}};
}
function fixture(){
 const mod=project('Demo',[['2.0.0',[req('SML','^3.12.0'),req('Shared','^1.0.0'),req('Optional','*',true)]]]);
 const sml=project('SML',[['3.12.1'],['3.12.0']]);
 const shared=project('Shared',[['1.1.0',[req('SML','^3.12.1')]],['1.0.0',[req('SML','3.12.0')]]],true);
 const all=[mod,sml,shared],calls=[];
 const c=new Catalog({fetch:async(url,options)=>{
   assert.equal(url,'https://api.ficsit.app/v2/query');assert.equal(options.method,'POST');assert.equal(options.redirect,'error');
   assert.match(options.headers['User-Agent'],/^ModHarbor\/[^ ]+ \(https:\/\/github\.com\/BremerLabs\/ModHarbor\)$/);
   assert.equal(options.headers.apikey,undefined);assert.equal(options.headers['x-api-key'],undefined);
   const {query,variables}=JSON.parse(options.body);calls.push({query,variables});
   let data;
   if(query.includes('getMods('))data={getMods:{mods:all}};
   else if(query.includes('getModByReference(modReference:"SML")'))data={getModByReference:sml};
   else if(query.includes('getModByReference('))data={getModByReference:all.find(m=>m.mod_reference===variables.ref)};
   else if(query.includes('getVersion(')){
     const mod=all.find(p=>p.versions.find(v=>v.id===variables.id));
     data={getVersion:mod?{...mod.versions.find(v=>v.id===variables.id),mod}:null};
   }else throw Error('Unexpected query');
   return new Response(JSON.stringify({data}));
 }});
 const item={id:'Demo',source:'ficsit',gameId:profile.gameId};
 const versions=async p=>(await c.versions({item,profile:p||profile})).versions;
 const plan=async p=>c.resolveInstallPlan({item,version:(await versions(p))[0],profile:p||profile});
 return {mod,sml,shared,c,calls,item,versions,plan};
}
test('Ordinary and smart searches use FICSIT only for Satisfactory',async()=>{
 const {c,calls}=fixture();
 const listed=await c.search({...profile,source:'ficsit'});
 assert.equal(listed.items.find(x=>x.id==='Demo').matchingVersion,'2.0.0');
 const smart=await c.smartSearch({...profile,query:'Demo'});
 assert.ok(smart.items.some(x=>x.id==='Demo'));
 assert.ok(smart.search.sources.length&&smart.search.sources.every(x=>x.source==='ficsit'));
 assert.ok(calls.length>=2);
 const count=calls.length;
 await assert.rejects(c.search({gameId:'minecraft',source:'ficsit'}));
 assert.equal(calls.length,count);
});
test('Upgrade invalidates the old FICSIT restriction without clearing unrelated warnings',async t=>{
 const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
 const {GameLibrary}=require('../src/game-library'),{GameRegistry}=require('../src/games');
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'mh-ficsit92-'));
 t.after(()=>fs.rm(dataDir,{recursive:true,force:true,maxRetries:4}));
 const {c,calls}=fixture();
 const library=new GameLibrary({dataDir,catalog:c,gameRegistry:new GameRegistry()});
 const saved={id:'satisfactory',name:'Satisfactory',added:true,sourceCheckedAt:new Date().toISOString(),
   sourceWarnings:['Other warning','FICSIT.app erlaubt seine API nur für quelloffene Anwendungen. Bitte die Website oder den offiziellen Manager verwenden. Vorhandene Profile bleiben nutzbar.']};
 await fs.writeFile(library.index,JSON.stringify([saved]));
 await library.load();
 const game=library.registry.get(saved.id);
 assert.deepEqual(game.sourceWarnings,['Other warning']);assert.equal(game.sourceCheckedAt,'');assert.equal(calls.length,0);
 const checked=await library.resolveSources(saved.id);
 assert.deepEqual(checked.sourceWarnings,[]);assert.ok(checked.sourceCheckedAt);assert.equal(calls.length,1);
 await library.resolveSources(saved.id);assert.equal(calls.length,1);
});
test('SMR build conditions and SemVer ranges reject unrecognised syntax',()=>{
 for(const [v,rule,ok] of [['588266','523335 || 588266',true],['588266','>=591020',false],['588266','*',true],
   ['3.12.1','^3.12.0',true],['3.12.1','>=3.12.0 <3.12.1',false],['3.12.1','~3.12.0',true],['3.13.1','~3.12.0',false],
   ['0.2.1','^0.1.0',false],['3.12.1','3.12.1 || invalid',false],['3.12.1','',false],['3.12.1','>= 3.11.0',true],['3.12.1-beta.1','*',false]])
   assert.equal(ficsit.satisfies(v,rule),ok,v+' '+rule);
});
test('Official endpoint, GraphQL variables, Windows hashes and hidden library resolution',async()=>{
 const {c,item,calls,plan}=fixture();
 const query='Demo" { bad }';
 const search=await c.search({gameId:'satisfactory',query,gameVersion:'588266'});
 assert.deepEqual(search.items.map(x=>x.id),['Demo','SML']);
 assert.equal(calls[0].variables.filter.search,query);assert.ok(!calls[0].query.includes(query));
 assert.equal((await c.details(item)).project.id,item.id);
 const result=await plan();
 assert.deepEqual(result.map(e=>e.item.id),['SML','Shared','Demo']);assert.ok(result[1].item.unlisted);
 for(const step of result){
   const file=await c.resolveDownload(step);
   assert.match(file.downloadUrl,/^https:\/\/api\.ficsit\.app\/v1\/version\/\w+\/Windows\/download$/);
   assert.equal(file.hashes.sha256,'a'.repeat(64));assert.equal(file.fileSize,500);
 }
 assert.equal(calls.some(r=>r.variables.ref==='Optional'),false);
 await assert.rejects(c.resolveDownload({...result[0],version:{...result[0].version,downloadUrl:'https://example.test/a'}}));
});
test('Satisfactory blocks bad hashes, server-only targets, broken projects, wrong builds and preview releases',async()=>{
 for(const change of [
   (m,r)=>r.targets.pop(),(m,r)=>r.targets[1].hash='invalid',(m,r)=>r.targets[1].link='https://invalid.test',
   (m,r)=>r.stability='beta',(m,r)=>r.version='2.0.0-alpha.1',(m,r)=>r.game_version='>=777777',
   m=>m.compatibility=null,m=>m.compatibility.EA.state='Broken',(m,r)=>r.dependencies[0].condition='unexpected',
   (m,r)=>r.mod_id='other'
 ]){
   const {mod,versions}=fixture();change(mod,mod.versions[0]);const a=await versions();
   assert.ok(!a.some(v=>v.compatible==='yes'||v.downloadUrl));
 }
});
test('Bounded resolution backtracks for shared dependencies, honours active reverse pins and rejects cycles',async()=>{
 const {mod,plan,shared}=fixture();
 const held={source:'ficsit',projectId:'Held',enabled:true,version:'1.0.0',dependencies:[{source:'ficsit',type:'required',id:'SML',condition:'3.12.0'}]};
 const p={...profile,mods:[held]};
 assert.deepEqual((await plan(p)).map(e=>e.version.version),['3.12.0','1.0.0','2.0.0']);
 held.dependencies[0].condition='2.0.1';await assert.rejects(plan(p),/Keine passende Version/);
 shared.versions[0].dependencies.push(req('Demo','*'));
 await assert.rejects(plan(),/Zyklische/);
});
test('Local SML is reused without web access and conflicting local copies remain untouched',async()=>{
 const {plan,c,calls}=fixture();
 const local={source:'local',projectId:'loc',version:'3.12.1',satisfactory:{reference:'SML',gameVersion:'>=520140',dependencies:[]}};
 assert.deepEqual(await ficsit.resolveLocalPlan(c,local,profile),[]);assert.equal(calls.length,0);
 const p={...profile,mods:[local]};
 assert.deepEqual((await plan(p)).map(e=>e.item.id),['Shared','Demo']);
 assert.equal(calls.some(r=>r.variables.ref==='SML'),false);
 await assert.rejects(plan({...profile,mods:[{...local,version:'3.8.0'}]}),/Keine passende Version/);
 const copy={...local,satisfactory:{reference:'LocalDemo',dependencies:[{source:'ficsit',type:'required',id:'SML',condition:'^3.12.0'}]}};
 assert.deepEqual((await ficsit.resolveLocalPlan(c,copy,profile)).map(e=>e.item.id),['SML']);
});
test('Rejected or reassigned projects and GraphQL failures cannot be used for installation',async()=>{
 const {c,item,shared,plan,versions}=fixture();
 shared.approved=false;
 await assert.rejects(plan(),/FICSIT-Projekt/);
 await assert.rejects(c.versions({item,profile:{gameId:'minecraft'}}));
 const version=(await versions())[0];
 await assert.rejects(c.resolveInstallPlan({item,profile,version:{...version,id:'fileSML0'}}));
 c.request=async()=>({data:{},errors:[{message:'Untrusted detail'}]});
 await assert.rejects(versions(),/vollständigen Daten/);
});
