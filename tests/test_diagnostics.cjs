'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {Diagnostics}=require('../src/diagnostics');
const {AITools}=require('../src/ai-tools');
(async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'modharbor-diagnostics-'));
 try{
  const gameFolder=path.join(root,'game'),profileRoot=path.join(root,'profiles','p1','files'),docs=path.join(root,'docs'),local=path.join(root,'local');
  await fs.mkdir(path.join(profileRoot,'Data'),{recursive:true});await fs.mkdir(path.join(gameFolder,'Data'),{recursive:true});
  await fs.mkdir(path.join(local,'Fallout4'),{recursive:true});await fs.writeFile(path.join(local,'Fallout4','plugins.txt'),'*Active.esp\n');
  await fs.writeFile(path.join(profileRoot,'Data','Active.esp'),'ok');
  await fs.writeFile(path.join(gameFolder,'F4SE.log'),'Error: Active.esp failed\npassword=do-not-export\n');
  const profile={id:'p1',name:'Test',gameId:'fallout4',mods:[
   {id:'m1',name:'Active',version:'1',files:[{path:'Data/Active.esp'}]},
   {id:'m2',name:'Missing',version:'1',files:[{path:'Data/Missing.esp'}]},
   {id:'m3',name:'Inactive',version:'1',files:[{path:'Data/Inactive.esp'}]},
   {id:'m4',name:'Off',version:'1',enabled:false,files:[]}
  ]};
  await fs.writeFile(path.join(profileRoot,'Data','Inactive.esp'),'ok');
  const diag=new Diagnostics({profiles:{get:async()=>profile,root:()=>profileRoot},deployment:{state:async()=>({profileId:'p1',folder:gameFolder})},gameById:()=>({id:'fallout4',name:'Fallout 4',folder:gameFolder}),isRunning:async()=>false,dataDir:root,documentsDir:docs,localAppData:local,version:'0.1.62'});
  const report=await diag.report('p1');
  assert.equal(report.mods[0].status,'log_fehler');assert.equal(report.mods[1].status,'fehlt');assert.equal(report.mods[2].status,'plugin_inaktiv');assert.equal(report.mods[3].status,'deaktiviert');
  assert.ok(!JSON.stringify(report).includes('do-not-export'));
  const exported=await diag.export('p1');assert.equal(JSON.parse(await fs.readFile(exported.path,'utf8')).schema,'modharbor-diagnostics/1');
  await diag.start('p1');assert.equal(diag.status().active,true);assert.ok((await diag.report('p1')).live.events.length);diag.stop();
  const state={profiles:[profile],games:[]};let clone=0;let lastAction='';
  const tools=new AITools({snapshot:()=>state,mode:()=> 'edit',invoke:async(action,payload)=>{lastAction=action;if(action==='diagnostics.aiCopy'){clone++;const copied={...profile,id:'copy',name:'Test – KI'};state.profiles.push(copied);return {profile:copied};}return {profileId:payload.profileId,name:payload.name};}});
  const first=await tools.call('modharbor_mod_toggle',{profileId:'p1',modId:'m4',enabled:true});
  assert.equal(first.profileId,'copy');assert.equal(clone,1);assert.equal(lastAction,'mod.toggle');
  const second=await tools.call('modharbor_mod_toggle',{profileId:'p1',modId:'m4',enabled:false});assert.equal(second.profileId,'copy');assert.equal(clone,1);
  const renamed=await tools.call('modharbor_profile_update',{profileId:'copy',name:'Neue Variante'});assert.equal(renamed.name,'Neue Variante – KI');
  await assert.rejects(tools.call('modharbor_profile_delete',{profileId:'p1'}),/Originalprofil/);
  process.stdout.write('diagnostics and AI clone tests passed\n');
 }finally{await fs.rm(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
