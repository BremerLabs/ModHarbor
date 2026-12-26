'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path');
const {setup,req}=require('./helpers/minecraft.cjs');
const Zip=req('adm-zip'),{sha256}=req('./src/safety'),{Catalog}=req('./src/catalog');
function zip(rows){const z=new Zip();for(const [file,data]of Object.entries(rows))z.addFile(file,Buffer.from(data));return z.toBuffer();}
function jar(id,version,depends={},extra={},data={}){
 return zip({'fabric.mod.json':JSON.stringify({id,version,depends,schemaVersion:1,...extra}),...data});
}
async function fixture(t){
 const c=new Catalog(),data={},byId={},downloads=[];
 function add(project,id,number,bytes,requirements=[],ext='jar'){
  data[id]=bytes;
  const version={project_id:project,id,version_number:number,name:id,game_versions:['26.4'],loaders:['fabric'],version_type:'release',date_published:'2026-01-01',
   dependencies:requirements.map(([p,v])=>({dependency_type:'required',project_id:p,version_id:v})),
   files:[{primary:true,url:'https://cdn.modrinth.com/test/'+id,filename:id+'.'+ext,hashes:{sha256:sha256(bytes)}}]};
  (byId[project]||=[]).unshift(version);
  return version;
 }
 c.request=async uri=>{
  const [,v2,type,id,last]=new URL(uri).pathname.split('/');assert.equal(v2,'v2');
  if(type==='version')return Object.values(byId).flat().find(v=>v.id===id);
  assert(byId[id],'unexpected project '+id);
  return last==='version'?byId[id]:{id,project_type:'mod',title:id};
 };
 const env=await setup({catalog:c,network:{lookup:async()=>[{address:'93.184.216.34',family:4}],fetch:async url=>{
   const id=new URL(url).pathname.split('/').pop();downloads.push(id);return new Response(data[id]);},scanner:async()=>({status:'no-threat-detected'})}});
 t.after(env.cleanup);
 const install=(id,v)=>env.call('mod.install',{item:{id,source:'modrinth',name:id,gameId:'minecraft',projectType:'mod'},version:{id:v},repair:true});
 return {...env,add,downloads,install,root:env.profiles.root(env.profile.id)};
}
test('Real catalog and launch handlers: update a too-old Fabric library, stage defaults, keep edits, repair a missing dependency',async t=>{
 const e=await fixture(t);
 e.add('lib','old','1.0',jar('lib','1.0'));await e.install('lib','old');
 e.add('lib','new','2.0',jar('lib','2.0'));
 e.add('main','bundle','1',zip({'mods/main.jar':jar('main','1',{lib:'>=2.0'}),'overrides/config/gui/a.json':'{"a":1}','client-overrides/config/gui/a.json':'{"a":2}','config/b.json5':'{ b: 5 }'}),[['lib']],'zip');
 const {profile}=await e.install('main','bundle');
 assert.equal(profile.mods.find(m=>m.projectId==='lib').versionId,'new');
 assert.deepEqual(e.downloads,['old','bundle','new']);
 const config=path.join(e.root,'config/gui/a.json');
 assert.equal(await fs.readFile(config,'utf8'),'{"a":2}');
 await fs.writeFile(config,'{"a":9}');
 await fs.unlink(path.join(e.root,'mods/main.jar'));
 await e.install('main','bundle');
 assert.equal(await fs.readFile(config,'utf8'),'{"a":9}');
 assert.match(await e.call('game.launch'),/Fabric-Test/);
 assert.equal(await fs.readFile(path.join(e.folder,'config/gui/a.json'),'utf8'),'{"a":9}');
 assert.deepEqual(e.launches,['test-only']);
 assert.deepEqual((await fs.readdir(path.join(e.folder,'mods'))).sort(),['main.jar','new.jar']);
});
test('Keep explicit pins, refuse unsatisfied constraints and restore the previous profile',async t=>{
 const e=await fixture(t);
 e.add('lib','old','1.0',jar('lib','1.0'));e.add('lib','new','2.0',jar('lib','2.0'));
 e.add('main','pin','1',jar('main','1',{lib:'>=2.0'}),[['lib','old']]);
 await assert.rejects(e.install('main','pin'),/lib/);
 assert.deepEqual(await e.profiles.list(),[e.profile]);assert(!e.downloads.includes('new'));
});
test('Fabric metadata-only dependency gets repaired, embedded library not downloaded, missing unknown stops',async t=>{
 const e=await fixture(t);
 e.add('onSQdWhM','libfile','6',jar('libipn','6'));
 e.add('main','root','1',jar('main','1',{libipn:'>=6',nested:'*'},{jars:[{file:'nested.jar'}]},{'nested.jar':jar('sub','1',{}, {provides:['nested']})}));
 await e.install('main','root');
 await fs.unlink(path.join(e.root,'mods/libfile.jar'));
 await e.install('main','root');assert.deepEqual(e.downloads,['root','libfile','libfile']);
 const saved=await e.profiles.list();
 e.add('invalid','invalid','1',jar('broken','1',{unknown_id:'*'}));
 await assert.rejects(e.install('invalid','invalid'),/unknown_id/);
 assert.deepEqual(await e.profiles.list(),saved);
});
test('Same-version repair must match the previously installed bytes even if the source hash changed',async t=>{
 const e=await fixture(t);
 e.add('demo','same','1',jar('demo','1'));
 await e.install('demo','same');
 const before=await e.profiles.list();
 const file=path.join(e.root,'mods/same.jar');
 await fs.unlink(file);
 e.add('demo','same','1',jar('demo','1',{}, {name:'repackaged'}));
 await assert.rejects(e.install('demo','same'),/unveränderte Originaldatei/);
 assert.deepEqual(await e.profiles.list(),before);
 await assert.rejects(fs.stat(file),{code:'ENOENT'});
});
test('No direct download without provider hash or with invalid name, no server-only JAR, scripts or invalid config',async t=>{
 const e=await fixture(t),bytes=jar('good','1');
 e.add('plain','plain','1',bytes).files[0].hashes={};
 await assert.rejects(e.install('plain','plain'),/Prüfsumme/);
 e.add('dev','dev','1',bytes).files[0].filename='CON.jar';
 await assert.rejects(e.install('dev','dev'),/Dateipfad|Dateiname/);
 assert.equal(e.downloads.length,0);
 e.add('server','server','1',jar('server','1',{}, {environment:'server'}));
 await assert.rejects(e.install('server','server'),/Server/);
 for(const [id,file] of [['badjson','config/test.json'],['badscript','config/evil.bat'],['badjar','config/evil.jar']]){
   e.add(id,id,'1',zip({'mods/main.jar':bytes,[file]:'bad'}),[],'zip');
   await assert.rejects(e.install(id,id),/Konfiguration|Inhalt/);
 }
 assert.deepEqual(await e.profiles.list(),[e.profile]);
});
