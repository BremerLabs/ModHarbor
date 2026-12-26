'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict'),test=require('node:test');
const os=require('node:os'),path=require('node:path');
const base='../src/';
const {GameRegistry,gameIdFor}=require(base+'games');
const {GameLibrary,discoverInstalled}=require(base+'game-library');
const {inspectGame,canonicalGameId}=require(base+'satisfactory-game');
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'mh-sat-game-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const steam=path.join(root,'steamapps','common','Satisfactory'),epic=path.join(root,'Epic Games & More','Satisfactory'),manifests=path.join(root,'manifests');
 const library=new GameLibrary({dataDir:root,gameRegistry:new GameRegistry(),catalog:{request:async()=>{throw new Error('offline');}}});
 async function write(folder,name,value){
   const file=path.join(folder,name);
   await fs.mkdir(path.dirname(file),{recursive:true});
   await fs.writeFile(file,typeof value==='string'?value:JSON.stringify(value));
 }
 async function install(store){
   const folder=store==='steam'?steam:epic;
   const launcher=store==='steam'?'FactoryGameSteam':'FactoryGameEGS';
   const binary=launcher+'-Win64-Shipping';
   await write(folder,launcher+'.exe','test');
   await write(folder,'Engine/Binaries/Win64/'+binary+'.exe','test');
   await write(folder,'Engine/Binaries/Win64/'+binary+'.version',{Changelist:588266,GameVersion:'1.2.5.3',BuildId:'588266'});
   await write(folder,'FactoryGame/Binaries/Win64/'+binary+'.modules',{BuildId:'588266'});
   if(store==='steam')await write(root,'steamapps/appmanifest_526870.acf','"AppState" { "appid" "526870" "name" "Satisfactory" "installdir" "Satisfactory" "buildid" "27395895" "StateFlags" "4" }');
   else await write(manifests,'a.item',{bIsApplication:true,DisplayName:'Satisfactory',InstallLocation:epic,AppName:'unsafe?x=1',LaunchCommand:'--unsafe'});
 }
 return {root,steam,epic,library,write,install,roots:{steamRoots:[root],epicRoots:[manifests]}};
}
test('Satisfactory Steam detection reads the game changelist, not the Steam build ID, and retains existing selections',async t=>{
 const f=await fixture(t);await f.install('steam');
 await f.library.load();
 const game=await f.library.autoDetectSatisfactory(f.roots);
 assert.equal(game.id,'satisfactory');assert.equal(game.platform,'steam');assert.equal(game.adapter,'satisfactory');
 assert.equal(game.build,'588266');assert.equal(game.gameVersion,'1.2.5.3');assert.equal(game.added,true);assert.equal(game.folder,f.steam);
 assert.deepEqual(game.bindings,{ficsit:'satisfactory'});
 const details=await inspectGame(game.folder);
 assert.equal(details.launchUrl,'steam://rungameid/526870');assert.equal(details.processName,'FactoryGameSteam-Win64-Shipping.exe');
 await f.install('epic');
 const several=await discoverInstalled(f.roots);
 assert.equal(several.games.length,0);assert.match(several.warnings[0],/Mehrere/);
 assert.equal((await f.library.autoDetectSatisfactory(f.roots)).folder,f.steam);
 const selected=await f.library.manual({name:'Satisfactory',folder:f.epic,platform:'epic'});
 assert.equal(selected.executable,'FactoryGameEGS.exe');
 assert.equal((await f.library.autoDetectSatisfactory(f.roots)).folder,f.epic);
});
test('Satisfactory Epic discovery uses only the validated installation path, handling URL characters and foreign launch arguments',async t=>{
 const f=await fixture(t);await f.install('epic');
 const result=await discoverInstalled(f.roots);assert.deepEqual(result.warnings,[]);
 assert.equal(result.games.length,1);assert.equal(result.games[0].platform,'epic');
 const game=await f.library.autoDetectSatisfactory(f.roots);
 assert.equal(game.executable,'FactoryGameEGS.exe');
 const details=await inspectGame(game.folder);
 assert.equal(details.store,'epic');
 assert.equal(details.launchUrl,'com.epicgames.launcher://apps/'+encodeURIComponent(f.epic.replaceAll('\\','/'))+'?action=launch&silent=true');
 assert.doesNotMatch(details.launchUrl,/unsafe/i);
 await assert.rejects(f.library.manual({name:'Satisfactory',folder:f.epic,platform:'steam'}),/passt nicht/);
});
test('Satisfactory rejects incomplete, contradictory and dedicated server installations',async t=>{
 const f=await fixture(t);
 await assert.rejects(inspectGame(f.root),/Spielordner/);
 await f.install('steam');
 await f.write(f.steam,'FactoryGame/Binaries/Win64/FactoryGameSteam-Win64-Shipping.modules',{BuildId:'123456'});
 await assert.rejects(inspectGame(f.steam),/widersprüchlich/);
 await f.write(f.steam,'FactoryGame/Binaries/Win64/FactoryGameSteam-Win64-Shipping.modules',{BuildId:'unknown'});
 await assert.rejects(inspectGame(f.steam),/Buildnummer/);
 await f.write(f.steam,'FactoryServer.exe','test');
 await assert.rejects(inspectGame(f.steam),/Server/);
 assert.equal((await discoverInstalled(f.roots)).games.length,0);
});
test('Satisfactory recognizes old Steam records and refreshes the correct repository only',async t=>{
 const f=await fixture(t);await f.install('steam');
 await f.write(f.root,'games.json',[{name:'Satisfactory',folder:f.steam,steamId:'526870',id:'steam-526870',added:true,bindings:{nexus:'satisfactory',thunderstore:'other'}}]);
 const list=await f.library.load({},['steam-526870']);assert.equal(list.filter(g=>g.steamId==='526870').length,1);
 const game=f.library.registry.get('steam-526870');assert.equal(game.id,'satisfactory');assert.equal(game.added,true);
 assert.deepEqual(game.bindings,{ficsit:'satisfactory'});
 assert.equal(gameIdFor({steamId:'526870',name:'Satisfactory'}),game.id);
 assert.notEqual(gameIdFor({steamId:'1234',name:'Satisfactory'}),game.id);
 assert.equal(canonicalGameId('steam-526870'),game.id);
 assert.equal(canonicalGameId('steam-1234'),'steam-1234');
 const offline=await f.library.resolveSources(game.id,{force:true});assert.match(offline.sourceWarnings[0],/FICSIT/);
 const calls=[];
 f.library.catalog.request=async(url,args)=>{calls.push([url,args]);return {data:{getModByReference:{mod_reference:'SML',latestVersions:{release:{id:'test',version:'3.0.0'}}}}};};
 const checked=await f.library.resolveSources(game.id,{force:true});
 assert.equal(calls.length,1);assert.equal(calls[0][0],'https://api.ficsit.app/v2/query');assert.equal(calls[0][1].method,'POST');
 assert.equal(checked.sourceWarnings.length,0);assert.ok(checked.sourceCheckedAt);
 assert.throws(()=>f.library.registry.register({name:'Other',id:'steam-1234',steamId:'1234',bindings:{ficsit:'satisfactory'}}),/vorbehalten/);
});
