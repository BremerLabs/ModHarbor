'use strict';
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
const main=path.resolve(__dirname,'../main.js'),local=require('node:module').createRequire(main);
const policy=local('./src/source-policy'),{Catalog,sourcesForGames}=local('./src/catalog');
const {NexusRequirements}=local('./src/nexus-requirements'),{DownloadLibrary}=local('./src/download-library');
const {Profiles}=local('./src/profiles'),{Installer}=local('./src/installer'),{Groups}=local('./src/groups');
const version={id:'88',fileName:'Chosen.zip',source:'nexus',projectId:'12',supported:true},item={gameId:'repo',source:'nexus',id:'12'};
const uri='https://sample.nexus-cdn.com/mods/12/Chosen.zip?sig=private-signature';
test('Project links respect content type, domain, community and site-only sources',async()=>{
 const catalog=new Catalog({fetch:async(url)=>{assert.equal(url,'https://api.modrinth.com/v2/project/test');return Response.json({project_type:'shader',id:'abc',slug:'test',title:'Example'});}});
 assert.equal((await policy.resolveProject(catalog,'minecraft','https://modrinth.com/shader/test')).id,'abc');
 await assert.rejects(policy.resolveProject(catalog,'minecraft','https://modrinth.com/mod/test'));
 for(const value of ['https://modrinth.com/mod/test?secret=1','https://modrinth.com.evil.test/mod/test','https://abc@modrinth.com/mod/test','http://modrinth.com/mod/test','https://www.nexusmods.com/repo/mods/12','https://ficsit.app/mod/example'])assert.equal(policy.projectLink(value,'minecraft'),null);
 assert.equal(policy.projectLink('https://thunderstore.io/c/repo/p/One/Two/','repo').id,'One-Two');
 assert.equal(policy.projectLink('https://thunderstore.io/c/repo/p/One/Two/','supermarket'),null);
 assert.equal(policy.projectLink('https://www.nexusmods.com/repo/mods/12','repo').id,'12');
});
test('FICSIT is available for Satisfactory without unlocking unrelated authenticated providers',async()=>{
 const list=policy.sources(sourcesForGames(),{});
 assert.equal(list.find(x=>x.id==='curseforge').mode,'browser');
 const source=list.find(x=>x.id==='ficsit');
 assert.equal(source.mode,'api');assert.deepEqual(source.games,['satisfactory']);
 const c=new Catalog();c.fetch=()=>assert.fail('unexpected request');
 await assert.rejects(c.request('https://api.ficsit.app.example.org/v2/query'),/nicht erlaubte/i);
 await assert.rejects(c.curseforge.project('123'),/CurseForge/);
});
test('Nexus rights and restrictions are resolved per file',async()=>{
 for(const status of [200,401,403,429,500]){
  const c=new Catalog({getNexusKey:()=> 'temporary-test',fetch:async(url,options)=>{
   assert.equal(options.headers['Application-Name'],'ModHarbor');assert.equal(options.headers.apikey,'temporary-test');
   assert.match(url,/repo\/mods\/12\/files\/88\/download_link.json$/);return Response.json([{URI:uri}],{status});
  }});
  const result=c.resolveDownload({item,version});
  if(status===429||status===500)await assert.rejects(result,status===429?/Zugriffslimit/:/später/);
  else assert.equal((await result).downloadUrl,status===200?uri:'');
 }
 assert.equal((await new Catalog().resolveDownload({item,version})).requiresWebsite,true);
 for(const u of ['https://nexusmods.com.bad.test/a','https://abc@www.nexusmods.com/a','http://www.nexusmods.com/a','https://nexusmods.com:80/a'])assert.throws(()=>policy.nexusUrl(u));
 assert.throws(()=>policy.checkNexusFile(version,'repo',uri.replace('Chosen','Other'),5));
 assert.throws(()=>policy.checkNexusFile({...version,fileSize:4},'repo',uri,5));
});
async function fixture(t,opts={}){
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'mh-direct91-'));t.after(()=>fs.rm(dataDir,{recursive:true,force:true,maxRetries:5}));
 const profiles=new Profiles(dataDir);profiles.cleanupLater=()=>{};
 const gameId=opts.gameId||'repo',profile=await profiles.create({gameId,name:'Isolated',loader:'bepinex'}),profileId=profile.id;
 const zip=new (local('adm-zip'))();zip.addFile('BepInEx/plugins/Example.dll',Buffer.from('test only'));const bytes=zip.toBuffer();
 const events=[],counts={links:0,files:0,opens:0};
 const catalog=new Catalog({getNexusKey:()=> 'test',fetch:async(url,args)=>{
  if(url.endsWith('/graphql'))return Response.json({data:{game:{domainName:gameId,id:1},mod:{legacyModRequirementsEnabled:true,name:'Ex',modId:'12',game:{domainName:gameId},modRequirements:{nexusRequirements:{nodes:[],totalCount:0},dlcRequirements:[]}}}});
  if(url.endsWith('/files.json'))return Response.json({files:[{file_id:88,file_name:version.fileName,size_in_bytes:bytes.length,mod_id:12,version:'1.0.0',name:'Example'}]});
  assert.ok(url.endsWith('/download_link.json'));counts.links++;return Response.json([{URI:uri}],{status:opts.status||200});
 }});
 let token;
 const config={dataDir,lookup:async()=>[{address:'93.184.216.34',family:4}],scanner:async()=>({status:'no-threat-detected'}),fetch:async()=>{
  counts.files++;if(opts.cancel)nexusRequirements.cancel(token);const response=new Response(bytes);
  if(opts.redirect)Object.defineProperty(response,'url',{value:'https://example.com/Chosen.zip'});return response;
 }};
 const downloadLibrary=new DownloadLibrary(config),installer=new Installer(config),groups=new Groups({profiles,configs:{async restorePersonal(){}}});
 const nexusRequirements=new NexusRequirements({catalog,profiles,downloads:downloadLibrary});
 const electron={app:{on(){},requestSingleInstanceLock:()=>false,quit(){}},ipcMain:{handle(){},on(){}}};
 const code=await fs.readFile(main,'utf8');
 const mount=new Function('require','__dirname','env',code+'\n;({profiles,installer,catalog,groups,dataDir,nexusRequirements,downloadLibrary}=env);state={games:{},nexusKeyEncrypted:"test"};idle=async()=>{};openSource=async()=>{env.counts.opens++;return {message:"Originalseite"}};return handlers;');
 const h=mount(id=>id==='electron'?electron:local(id),path.dirname(main),{profiles,installer,groups,catalog,dataDir,nexusRequirements,downloadLibrary,events,counts});
 const preview=await h['requirements.preview']({profileId,projectId:'12',versionId:'88'});token=preview.token;
 const choices=[{rowId:'12',versionId:'88'}];await assert.rejects(h['requirements.start']({token,choices,confirmed:false}));
 await h['requirements.start']({token,choices,confirmed:true});
 return {h,profileId,counts,profiles,downloadLibrary,open:()=>h['requirements.open']({token})};
}
test('Real Nexus list handler downloads once, scans, commits a BepInEx mod, never persists signed URLs',async t=>{
 const x=await fixture(t);const [r]=await Promise.all([x.open(),x.open()]);assert.equal(r.pending,undefined,r.message);
 assert.deepEqual(x.counts,{links:1,files:1,opens:0});const entries=await x.downloadLibrary.list();
 assert.equal(entries.length,1);assert.ok(!JSON.stringify(entries).includes('private-signature'));
 const p=await x.profiles.get(x.profileId);assert.equal(p.mods.length,1);assert.equal(p.mods[0].hashes.sha256,entries[0].sha256);
 assert.equal(p.mods[0].source,'nexus');assert.equal(p.mods[0].versionId,'88');assert.deepEqual(await x.h['requirements.list'](),[]);
});
test('Download-only gets an accurate receipt and no stale queue',async t=>{
 const x=await fixture(t,{gameId:'houseflipper2'});
 const r=await x.open();assert.match(r.message,/manuell/);
 assert.equal((await x.profiles.get(x.profileId)).mods.length,0);
 assert.match((await x.downloadLibrary.list())[0].message,/manuell/);assert.deepEqual(await x.h['requirements.list'](),[]);
});
test('Browser fallback on refusal, no redirect, no commit after cancellation',async t=>{
 for(const opts of [{status:403},{redirect:true},{cancel:true}]){
  const x=await fixture(t,opts);const result=await x.open();
  if(opts.status)assert.deepEqual(x.counts,{links:1,files:0,opens:1});else assert.equal(result.pending,true);
  assert.deepEqual((await x.profiles.get(x.profileId)).mods,[]);
  if(opts.redirect)assert.equal((await x.downloadLibrary.list()).length,0);
 }
});
test('No accidental verification with existing or new credentials',async t=>{
 const x=await fixture(t);
 for(const field of [{curseforgeCheck:true},{curseforgeKey:'test'},{modioApiPath:'test'}])await assert.rejects(x.h['settings.save'](field),/bestätig|genehmigt/);
});
