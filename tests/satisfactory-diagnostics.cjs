'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const local=require('node:module').createRequire(path.resolve(__dirname,'../main.js'));
const {discover,readSource}=local('./src/diagnostic-sources');
const {analyze}=local('./src/diagnostic-analysis');
const {localRoot}=local('./src/game-library');
test('Satisfactory detection never accepts remote, device or relative library paths',()=>{
 for(const bad of ['\\\\fixture\\games','//fixture/share','\\\\?\\UNC\\fixture\\games','\\\\.\\C:\\Steam','relative','C:games','x\0y',null])assert.equal(localRoot(bad),false);
 assert.equal(localRoot(os.tmpdir()),true);
});
test('Satisfactory UE logs, crash directories, SML version, explicit owner and redaction',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'mh-sat-log-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const base=path.join(root,'FactoryGame/Saved');
 const file=async(name,value)=>{const p=path.join(base,name);await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,value);};
 const log=['LogInit: Computer: FixturePC','LogNet: Login request: ?Name=FixturePlayer userId: Foo','LogNet: Join succeeded: FixturePlayer',
   'LogNet: Join request: /Game/FactoryGame?Name=FixturePlayer','LogEOS: EpicAccountId=FixtureAccount','LogChat: FixtureMessage',
   '[2026.12.24-09.35.45:001][  0]LogSatisfactoryModLoader: Display: Satisfactory Mod Loader v3.12.1',
   '[2026.12.24-09.35.46:101][  1]LogPluginManager: Error: Failed to load plugin PipeTransit because DLL is missing'].join('\n');
 await file('Logs/FactoryGame.log',log);
 await file('Logs/FactoryGame-backup-2026.12.20-10.00.00.log','LogSML: Warning: Optional feature disabled');
 await file('Crashes/UECC-Windows-ABC123/FactoryGame.log','LogWindows: Fatal: Out of memory');
 await file('SaveGames/Ignore.log','Should not be read');
 const files=await discover({id:'satisfactory'},null,root,{warn:m=>assert.fail(m)});
 assert.equal(files.length,3);assert.equal(files.filter(f=>f.historic).length,2);
 const current=files.find(f=>!f.historic);
 const clean=await readSource(current,1024*1024);
 assert.doesNotMatch(clean.text,/Fixture/);assert.equal(clean.masked,6);
 const result=analyze(current,clean.text);
 assert.equal(result.runtime.loaderVersion,'3.12.1');assert.equal(result.findings[0].culprit,'PipeTransit');assert.equal(result.findings[0].category,'confirmed');
 assert.equal(await fs.readFile(current.file,'utf8'),log);
});
