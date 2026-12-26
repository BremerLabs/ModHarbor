'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {ForeignProfiles,parsePack,uploadThunderstoreCode}=require(path.join(__dirname,'..','src','foreign-profiles'));

(async()=>{
 const profile={id:'test',name:'Supermarkt Together',gameId:'supermarket',mods:[
  {name:'BepInExPack',source:'thunderstore',projectId:'BepInEx-BepInExPack',version:'5.4.2305',enabled:true},
  {name:'EuroCurrency',source:'local',version:'1.0.0',enabled:true},
  {name:'Double Market Price',source:'thunderstore',projectId:'Moudiz-Double_Market_Price',version:'1.1.0',enabled:false},
 ]};
 let exported;
 const catalog={thunderPackages:async()=>({items:[
  {full_name:'BepInEx-BepInExPack',versions:[{version_number:'5.4.2305'},{version_number:'5.4.2306'}]},
  {full_name:'Moudiz-Double_Market_Price',versions:[{version_number:'1.1.0'}]},
 ]})};
 const importer=new ForeignProfiles({profiles:{get:async()=>profile},catalog,createProfileCode:async bytes=>{exported=bytes;return 'example-share-code';}});
 const preview=await importer.prepareShare(profile.id);
 assert.equal(preview.included.length,2);
 assert.equal(preview.excluded.length,1);
 assert.match(preview.excluded[0].reason,/Lokal importiert/);
 const result=await importer.createShare(preview.token);
 assert.equal(result.code,'example-share-code');
 const imported=parsePack(exported,'shared.r2z');
 assert.equal(imported.name,profile.name);
 assert.deepEqual(imported.refs.map(mod=>[mod.projectId,mod.version,mod.enabled]),[
  ['BepInEx-BepInExPack','5.4.2305',true],['Moudiz-Double_Market_Price','1.1.0',false],
 ]);
 const changed=await importer.prepareShare(profile.id);profile.mods[0].version='5.4.2306';
 await assert.rejects(()=>importer.createShare(changed.token),/seit der Vorschau geändert/);
 let url='',payload;
 const code=await uploadThunderstoreCode(exported,async(target,options)=>{url=target;payload=options.body;return new Response(JSON.stringify({key:'00000000-0000-4000-8000-000000000001'}),{status:201});});
 assert.equal(url,'https://thunderstore.io/api/experimental/legacyprofile/create/');
 assert.equal(code,'00000000-0000-4000-8000-000000000001');
 assert.deepEqual(Buffer.from(payload.toString().split('\n')[1],'base64'),exported);
 console.log('Thunderstore-Codeexport, Auslassung, Vorschauprüfung und Import-Rückprobe geprüft.');
})().catch(error=>{console.error(error);process.exitCode=1;});
