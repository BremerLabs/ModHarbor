'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {createRequire}=require('node:module');
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const main=path.resolve(__dirname,'../main.js'), fromMain=createRequire(main);
const Zip=fromMain('adm-zip');
const {Installer}=fromMain('./src/installer'),{Groups}=fromMain('./src/groups'),{Profiles}=fromMain('./src/profiles');
async function setup(t) {
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mh-route-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:4}));
 const profiles=new Profiles(dir); profiles.cleanupLater=()=>{};
 const profile=await profiles.create({gameId:'minecraft',name:'Test',gameVersion:'1.21.1',loader:'fabric'});
 const zip=new Zip();
 zip.addFile('fabric.mod.json',Buffer.from(JSON.stringify({schemaVersion:1,id:'example',version:'1.0.0',depends:{minecraft:'1.21.x'}})));
 zip.addFile('example/Example.class',Buffer.from([202,254,186,190]));
 const bytes=zip.toBuffer();
 const item={id:'example',name:'Example',source:'modrinth',gameId:profile.gameId,projectType:'mod'};
 const version={id:'v1',version:'1.0.0',projectId:item.id,fileName:'example.jar',compatible:'yes',downloadUrl:'https://example.org/example.jar',hashes:{sha256:crypto.createHash('sha256').update(bytes).digest('hex')}};
 const catalog={versions:async()=>({versions:[version]}),refreshProfileDependencies:async p=>p,resolveInstallPlan:async()=>[{item,version}],resolveDownload:async e=>e.version};
 let requests=0;
 const installer=new Installer({dataDir:dir,scanner:async()=>({status:'no-threat-detected'}),lookup:async()=>[{address:'93.184.216.34',family:4}],fetch:async()=>{requests++;return new Response(bytes);}});
 const groups=new Groups({profiles,configs:{async restorePersonal(){}}});
 const fakeElectron={app:{on(){},requestSingleInstanceLock:()=>false,quit(){}},ipcMain:{handle(){},on(){}}};
 const code=await fs.readFile(main,'utf8');
 // Exercise the real entry point and action queue. Do not initialize Electron or native game detection.
 const mount=new Function('require','__dirname','env',code+'\n;({profiles,groups,installer,catalog,dataDir}=env);idle=async()=>{};return {handlers,assertNexusVersion,saveInstallStatus,history:()=>downloadHistory};');
 const api=mount(id=>id==='electron'?fakeElectron:fromMain(id),path.dirname(main),{profiles,groups,installer,catalog,dataDir:dir});
 const call=(name,params={})=>api.handlers[name]({profileId:profile.id,item,version,...params});
 return {call,api,version,profile,profiles,bytes,requests:()=>requests};
}
test('Real main handlers: checked download to profile, duplicate, disable, enable and remove',async t=>{
 const {call,api,profile,profiles,requests,bytes}=await setup(t);
 const result=await call('mod.install');
 assert.equal(result.profile.mods.length,1);
 const modId=result.profile.mods[0].id;
 const file=path.join(profiles.root(profile.id),'mods','example.jar');
 assert.deepEqual(await fs.readFile(file),bytes);
 assert.equal(api.history()[0].status,'installed');
 assert.equal(api.history()[0].profileId,profile.id);
 assert.equal(api.history()[0].modId,modId);
 assert.match((await call('mod.install')).message,/bereits/);
 await call('mod.toggle',{modId,enabled:false});
 await assert.rejects(fs.stat(file),{code:'ENOENT'});
 assert.match((await call('mod.install')).message,/deaktiviert/);
 assert.equal(requests(),1);
 await call('mod.toggle',{modId,enabled:true});
 assert.deepEqual(await fs.readFile(file),bytes);
 await call('mod.remove',{modId});
 assert.equal((await profiles.get(profile.id)).mods.length,0);
 await assert.rejects(fs.stat(file),{code:'ENOENT'});
});
test('Corrupt catalogue download never changes the profile and retires the stage',async t=>{
 const {call,version,profiles,profile,api}=await setup(t);
 version.hashes.sha256='0'.repeat(64);
 await assert.rejects(call('mod.install'),/hash|Prüfsumme|SHA-?256/i);
 assert.deepEqual(await profiles.list(),[profile]);
 assert.equal(api.history().length,0);
});
test('Nexus incompatible or unsupported files stop before requesting a link',async t=>{
 const {api}=await setup(t);
 assert.throws(()=>api.assertNexusVersion({compatible:'no'}),/passt nicht/);
 assert.throws(()=>api.assertNexusVersion({supported:false}),/nicht unterstützt/);
 api.assertNexusVersion({supported:true,compatible:'unknown'});
 assert.match(await api.saveInstallStatus('missing','ok'),/nicht gespeichert/);
});
