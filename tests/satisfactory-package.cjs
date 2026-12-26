'use strict';
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const test=require('node:test');
const local=require('node:module').createRequire(path.resolve(__dirname,'../main.js'));
const Zip=local('adm-zip');
const {Installer,validateZip}=local('./src/installer');
const {sha256}=local('./src/safety');
const {supported,limitsFor}=local('./src/archive-formats');
const {inspect,assertProfile,downloadGuard}=local('./src/satisfactory-package');
const gameId='satisfactory';
const profile={id:'fixture',gameId,gameVersion:'588266',loader:'sml',store:'steam',mods:[]};
function packageData(ref='SML',{prefix='',native=true,gameVersion='>=520140',extra,metadata={},omitDll,wrongDll,brokenPE,server=false}={}){
 const z=new Zip(),add=(p,v)=>z.addFile(prefix+p,Buffer.isBuffer(v)?v:Buffer.from(JSON.stringify(v)));
 const Plugins=ref==='SML'?[{Name:'EnhancedInput',Enabled:true,BasePlugin:true}]:[{Name:'SML',Enabled:true,SemVersion:'^3.12.0'}];
 add(ref+'.uplugin',{FileVersion:3,SemVersion:ref==='SML'?'3.12.1':'1.0.0',GameVersion:gameVersion,FriendlyName:ref+' Test',Modules:native?[{Name:ref,Type:'Runtime'}]:[],Plugins,...metadata});
 add('Resources/Icon128.png','fixture');
 if(native){
   const root='Binaries/Win64/FactoryGameSteam-',dll='FactoryGameSteam-'+ref+'-Win64-Shipping.dll';
   const header=Buffer.alloc(120);
   if(!brokenPE){header.write('MZ');header.writeUInt32LE(64,60);header.writeUInt32LE(0x4550,64);header.writeUInt16LE(0x8664,68);header.writeUInt16LE(0x2000,86);}
   add(root+'Win64-Shipping.modules',{BuildId:'SML',Modules:{[ref]:wrongDll?'../other.dll':dll}});
   if(!omitDll)add('Binaries/Win64/'+dll,header);
   add(root+ref+'-Win64-Shipping.pdb','optional');
 }else add('Content/Paks/'+(server?'WindowsServer':'Windows')+'/'+ref+'FactoryGame-Windows.pak','sample');
 if(extra)add(extra,'unexpected');
 return z.toBuffer();
}
function catalog(data){
 const item={id:'SML',source:'ficsit',gameId,name:'Satisfactory Mod Loader'};
 const version={id:'fixtureID',fileName:'SML.smod',version:'3.12.1',compatible:'yes',projectId:'SML',downloadUrl:'https://api.ficsit.app/v1/version/fixtureID/Windows/download',hashes:{sha256:sha256(data)},gameVersion:'>=520140',size:data.length};
 return {item,version};
}
async function harness(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'mh-sml-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const archive=packageData(),owner=catalog(archive);
 const installer=new Installer({dataDir:root,scanner:async()=>({status:'no-threat-detected'}),lookup:async()=>[{address:'8.8.8.8',family:4}],fetch:async()=>new Response(archive)});
 return {installer,root,archive,owner};
}
test('FICSIT .smod support stays scoped and archive records match Windows clients',()=>{
 assert.ok(supported(gameId,'SML.smod'));assert.equal(supported('repo','SML.smod'),false);
 const z=validateZip(packageData(),limitsFor(gameId)),{info,mapped}=inspect(z,profile,{}, {},'steam');
 assert.deepEqual(info.stores,['steam']);assert.equal(info.dependencies.length,0);
 assert.ok(mapped.every(f=>f.path.startsWith('FactoryGame/Mods/SML/')&&!f.path.endsWith('.pdb')));
 assert.ok(mapped.some(f=>f.path.endsWith('SML.uplugin')));
 assert.throws(()=>inspect(z,profile,{}, {},'epic'),/Epic/);
 const wrapped=inspect(validateZip(packageData('Camera',{prefix:'FactoryGame/Mods/Camera/',native:false})),profile);
 assert.deepEqual(wrapped.info.stores,['steam','epic']);assert.equal(wrapped.info.dependencies[0].condition,'^3.12.0');
});
test('Reject unsafe layout, wrong build, corrupt native module or mismatched identity',()=>{
 for(const bad of [{wrongDll:true},{omitDll:true},{brokenPE:true},{prefix:'wrong/'},{extra:'setup.exe'},{extra:'Binaries/Win64/rogue.dll'},{gameVersion:'>=600000'},{extra:'Different.uplugin'}])
   assert.throws(()=>inspect(validateZip(packageData('SML',bad)),profile));
 assert.throws(()=>inspect(validateZip(packageData('Other',{server:true,native:false})),profile));
 assert.throws(()=>inspect(validateZip(packageData('Other',{metadata:{SupportedTargetPlatforms:['LinuxServer']}})),profile),/Windows-Spielclient/);
 assert.throws(()=>inspect(validateZip(packageData('Other',{metadata:{PreBuildSteps:{Windows:['example']}}})),profile),/Build-Skripten/);
 const data=packageData(),{item,version}=catalog(data);
 assert.throws(()=>inspect(validateZip(data),profile,{...item,id:'Other'},version),/überein/);
 assert.throws(()=>inspect(validateZip(data),profile,item,{...version,version:'3.11.0'}),/überein/);
 assert.throws(()=>downloadGuard(item,{...version,hashes:{}}));
 assert.throws(()=>downloadGuard(item,{...version,downloadUrl:'https://example.org/mod.zip'}));
 const guard=downloadGuard(item,version);
 guard('https://storage.ficsit.app/file/smr-prod-s3/mods/Fixture.smod');
 for(const url of ['https://evil.example.com/file/smr-prod-s3/mods/Fixture.smod','https://storage.ficsit.app/other.zip','http://storage.ficsit.app/file/smr-prod-s3/mods/Fixture.smod'])assert.throws(()=>guard(url));
});
test('Catalog install, local import, disabled and missing dependencies, update identity, rollback and removal',async t=>{
 const {root,installer,owner}=await harness(t);
 const file=path.join(root,'local.zip');await fs.writeFile(file,packageData('Camera',{native:false}));
 const p=structuredClone(profile);
 await assert.rejects(installer.importArchive({profile:p,filePath:file}),/SML/);
 const receipt=await installer.prepareImport({profile:p,filePath:file});
 assert.equal(receipt.record.dependencies[0].id,'SML');
 const sml=await installer.install({profile:p,...owner});p.mods.push(sml);
 assert.equal(sml.integrityVerified,true);assert.equal(sml.satisfactory.reference,'SML');
 const mod=await installer.commitPrepared({profile:p,receipt});p.mods.push(mod);
 assert.equal(mod.projectId,'Camera');assert.equal(mod.version,'1.0.0');
 assert.equal(assertProfile(p,{store:'steam'}),true);
 assert.throws(()=>assertProfile({...p,mods:[sml,{...mod,satisfactory:{...mod.satisfactory,modules:['SML']}}]}),/dasselbe Windows-Modul/);
 assert.throws(()=>assertProfile({...p,loaderVersion:'3.11.0'}),/SML-Version/);
 assert.throws(()=>assertProfile({...p,mods:[{...sml,enabled:false},mod]}),/SML/);
 assert.throws(()=>assertProfile({...p,mods:[{...sml,version:'3.11.0'},mod]}),/SML/);
 assert.throws(()=>assertProfile(p,{build:'520000'}));
 const source=path.join(installer.paths(p).files,'FactoryGame','Mods','Camera','Camera.uplugin');
 assert.equal(JSON.parse(await fs.readFile(source,'utf8')).FriendlyName,'Camera Test');
 await installer.toggle({profile:p,mod,enabled:false});await assert.rejects(fs.stat(source),{code:'ENOENT'});
 await installer.toggle({profile:p,mod:{...mod,enabled:false},enabled:true});assert.ok((await fs.stat(source)).isFile());
 const renamed=path.join(root,'rename.smod');await fs.copyFile(file,renamed);
 assert.equal((await installer.importArchive({profile:p,filePath:renamed})).id,mod.id);
 await installer.remove({profile:p,mod});await assert.rejects(fs.stat(source),{code:'ENOENT'});
 await installer.remove({profile:p,mod:sml});
});
test('Hash and scan failures leave no installed files',async t=>{
 const {installer,owner}=await harness(t);
 await assert.rejects(installer.install({profile,...owner,version:{...owner.version,hashes:{sha256:'0'.repeat(64)}}}),/Prüfsumme/);
 installer.scanner=async()=>({status:'blocked'});
 await assert.rejects(installer.install({profile,...owner}),/Virenprüfung/);
 await assert.rejects(fs.stat(installer.paths(profile).manifest),{code:'ENOENT'});
});
