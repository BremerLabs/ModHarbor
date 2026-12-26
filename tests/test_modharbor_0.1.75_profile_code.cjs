'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const source=path.join(__dirname,'..');
const Zip=require(path.join(source,'node_modules','adm-zip'));
const {ForeignProfiles,downloadThunderstoreCode}=require(path.join(source,'src','foreign-profiles'));

(async()=>{
 const zip=new Zip();
 zip.addFile('export.r2x',Buffer.from('profileName: Testprofil\nmods:\n  - name: Owner-Mod\n    version:\n      major: 1\n      minor: 2\n      patch: 3\n    enabled: true\n  - name: Unknown-Local-Mod-1\n    version:\n      major: 0\n      minor: 0\n      patch: 0\n    enabled: true\n'));
 const archive=zip.toBuffer(),key='00000000-0000-4000-8000-000000000001';
 const requests=[];
 const fetcher=async(url,options)=>{
  requests.push({url,redirect:options.redirect});
  if(requests.length===1)return new Response(null,{status:302,headers:{location:'https://ccdn.thunderstore.io/live/modpacks/legacyprofile/'+key}});
  return new Response('#r2modman\n'+archive.toString('base64'),{status:200});
 };
 const bytes=await downloadThunderstoreCode(key,fetcher);
 assert.deepEqual(bytes,archive);
 assert.deepEqual(requests.map(r=>r.redirect),['manual','error']);
 const importer=new ForeignProfiles({fetchProfileCode:async()=>bytes});
 const preview=await importer.prepareCode(key);
 assert.equal(preview.mods,1);
 assert.equal(preview.unsupported.length,1);
 assert.match(preview.unsupported[0],/Unknown-Local-Mod-1/);
 assert.equal(importer.pending.get(preview.token).pack.refs[0].version,'1.2.3');
 await assert.rejects(()=>downloadThunderstoreCode('../escape',fetcher),/Ungültiger Thunderstore-Profilcode/);
 await assert.rejects(()=>downloadThunderstoreCode(key,async()=>new Response(null,{status:302,headers:{location:'https://example.com/profile'}})),/unerwartetes Downloadziel/);
 await assert.rejects(()=>downloadThunderstoreCode(key,async()=>new Response('<html>error</html>')),/kein unterstütztes r2modman-Profil/);
 console.log('Thunderstore-Weiterleitung, Vorschau und sichere Auslassung geprüft.');
})().catch(error=>{console.error(error);process.exitCode=1;});
