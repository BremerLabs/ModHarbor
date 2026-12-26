'use strict';
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
const main=path.resolve(__dirname,'../main.js');
const local=require('node:module').createRequire(main);
const {Diagnostics}=local('./src/diagnostics'),Zip=local('adm-zip');
const {AITools}=local('./src/ai-tools');
const {sanitize,limits}=local('./src/diagnostic-sources');
test('Mask private messages and multiline credentials, preserve stack line numbers and report protection limits',async()=>{
 const values=['[Server thread/INFO]: <FixtureAlex> hi fixture','[Server thread/INFO]: [Not Secure] <FixtureAlex> samplepass','FixtureAlex issued server command: /login samplepass','--token\nsamplepass','password:\n  samplepass','-DmyToken=samplepass','FixtureAlex lost connection: Timed out','  at foo.Bar(Main.java:123)'];
 const clean=await sanitize(values.join('\n'));
 assert.doesNotMatch(clean.text,/FixtureAlex|samplepass/);
 assert.ok(clean.text.includes('at foo.Bar(Main.java:123)'));
 assert.equal((await sanitize('ok\nok\nextra',false,2)).partial,true);
 const large=await sanitize('X'.repeat(limits.lineChars+1)+'\nkept');
 assert.equal(large.partial,true);assert.match(large.text,/kept$/);
});
test('Copied stale PID, generic crash.log, ambiguous mod subject and configuration failure',async t=>{
 const e=await fixture(t);
 e.proc={status:'running',pid:71,startedAt:new Date(Date.now()-10000).toISOString()};
 await e.write('hs_err_pid71.log',fault+'Time: Mon Jan  1 00:00:00 2018 UTC elapsed time: 23.3 seconds\n');
 await e.write('crash.log','[Info] No crashes found');
 await e.write('logs/latest.log','[main/ERROR]: Failed to load mod Sodium Extra\n[main/ERROR]: Failed to load mod Sodium config file');
 const r=await e.diagnostics.report('p1');
 assert.equal(r.crashes.length,1);
 const run=r.runs.find(x=>x.id===r.crashes[0].runId);
 assert.equal(run.historical,true);assert.notEqual(run.confidence,'verified');
 assert.equal(r.mods[0].status,'bereitgestellt');
 assert.ok(!r.findings.some(f=>f.culprit==='Sodium'));
 e.game.id='repo';
 assert.ok(!(await e.diagnostics.report('p1')).findings.some(f=>f.code==='minecraft-crash'));
});
const {gzipSync}=require('node:zlib');
test('JVM class dictionaries, launcher text and repeated missing textures are not confirmed failures',async t=>{
 const e=await fixture(t);
 await e.write('replay_pid123.log','ciInstanceKlass java/lang/OutOfMemoryError 1 1 26\ninstanceKlass java/lang/OutOfMemoryError');
 await e.write('launcher_log.txt','[Error: 2026-12-18 16:32:45.6097275: 2G8BsgTRZAs=: localization.cpp(110)] No translation found');
 await e.write('logs/latest.log',Array.from({length:200},(_,i)=>'[main/WARN]: Missing texture references in model furniture:'+i).join('\n'));
 const r=await e.diagnostics.report('p1');
 assert.equal(r.findings.filter(f=>f.category==='confirmed').length,0);
 assert.equal(r.findings.find(f=>f.code==='texture-reference').count,200);
 assert.equal(r.findings.find(f=>f.code==='launcher-language').category,'info');
 assert.doesNotMatch(JSON.stringify(r),/2G8BsgTRZAs/);
});
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'mh-diag89-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:3}));
 const folder=path.join(root,'game'),files=path.join(root,'mods');
 const write=async(f,body)=>{const file=path.join(folder,f);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,body);return file;};
 await fs.mkdir(files);await fs.writeFile(path.join(files,'sodium.jar'),'fixture');
 const profile={id:'p1',name:'PrivateName',gameId:'minecraft',gameVersion:'26.4',loader:'fabric',mods:[{id:'m1',name:'Sodium',files:['sodium.jar']}]};
 const profiles={get:async id=>({...profile,id}),root:()=>files};
 const journal={profileId:'p1',folder,createdAt:new Date(Date.now()-120000).toISOString()};
 const game={id:'minecraft',name:'Minecraft',folder,adapter:'minecraft'};
 const env={root,profile,journal,profiles,game,write,proc:{status:'stopped'},save:{canceled:true}};
 const diag=env.diagnostics=new Diagnostics({profiles,gameById:()=>game,version:'0.1.89',dataDir:root,
   deployment:{state:async()=>journal},interval:90000,probeProcess:async()=>env.proc});
 t.after(()=>diag.stop());
 const fake={app:{on(){},getPath:()=>root,requestSingleInstanceLock:()=>false,quit(){}},ipcMain:{handle(){},on(){}},
   dialog:{showSaveDialog:async(_w,options)=>{env.options=options;return env.save;}}};
 const code=await fs.readFile(main,'utf8');
 const mount=new Function('require','__dirname','env',code+'\n;({profiles,diagnostics}=env);return handlers;');
 const handlers=mount(id=>id==='electron'?fake:local(id),path.dirname(main),env);
 env.invoke=(name,p={})=>handlers[name]({profileId:'p1',...p});
 return env;
}
const refmap="[11:30:55] [main/WARN]: Reference map 'iris.refmap.json' for mixins.iris.compat.sodium.json could not be read. If this is a development environment you can ignore this message";
const fault='# A fatal error has been detected by the Java Runtime Environment:\n# EXCEPTION_ACCESS_VIOLATION (0xc0000005), pid=71, tid=2\n# Problematic frame:\n# C  [nvoglv64.dll+0x184]\nCurrent thread (0x0): JavaThread "Render thread"\nNative frames:\nC  [nvoglv64.dll+0x184]\n';
test('Real handlers: old gzip, multiple runs, repeated refmaps, exact ownership and inactive profile',async t=>{
 const e=await fixture(t),{write,invoke}=e;
 const start='[11:11:11] [main/INFO]: Loading Minecraft 26.4 with Fabric Loader 0.18.0\n';
 for(let i=1;i<=35;i++)await write('logs/2026-04-04-'+i+'.log.gz',gzipSync(start+'[main/ERROR]: Failed to load mod sodium'));
 const prev=start+'[main/ERROR]: Failed to load mod sodium\n';
 await write('logs/latest.log',prev+start+refmap+'\n'+refmap);
 const a=await invoke('diagnostics.report');
 assert.equal(a.logs.length,36);assert.equal(a.mods[0].status,'bereitgestellt');
 assert.equal(a.findings.find(f=>f.code==='refmap').count,2);
 assert.equal(a.runs.length,37);
 assert.ok(a.findings.filter(f=>f.culprit).every(f=>f.historical&&!f.modId));
 await write('logs/latest.log',start+'[main/ERROR]: Failed to load mod sodium');
 const b=await invoke('diagnostics.report');
 assert.equal(b.mods[0].status,'log_fehler');
 assert.ok(b.findings.some(f=>f.id===b.mods[0].issueId));
 assert.equal((await invoke('diagnostics.report',{profileId:'p2'})).mods[0].status,'nicht_bereitgestellt');
 e.profile.mods.push({...e.profile.mods[0],id:'m2'});
 assert.equal((await invoke('diagnostics.report')).counts.log_fehler,0);
});
test('Real export: canceled, JSON, ZIP, no overwritten originals, no secret or linked source',async t=>{
 const e=await fixture(t),{write,invoke,root}=e;
 const raw=fault+'VM Arguments:\n--accessToken SECRET1\nEnvironment Variables:\nX=SECRET2\n-------\n'+
   'C:\\Users\\SECRET3\\path\n[CHAT] SECRET4\n{"username":"SECRET5"}\n--accessToken\nSECRET6\nhttps://SECRET7.com\n192.168.10.11:8888\n'+
   'email=SECRET8@site.de\nAuthorization: Bearer SECRET9\n'+('nonfatal entry\n'.repeat(24000))+'TAIL\n';
 const original=await write('hs_err_pid71.log',raw);
 await write('crash-reports/crash-2026.txt','---- Minecraft Crash Report ----\nDescription: broken\njava.lang.RuntimeException: bad\n   at Foo.bar(Main.java:7)\nCaused by: java.lang.IllegalStateException: failure\n   at Bar.x(App.java:4)');
 await write('logs/debug.log','[main/ERROR]: Failed to launch\njava.lang.Exception: failure\n\tat App.main(App.java:30)\nCaused by: java.io.IOException: footer\n\tat Foo.bar(file.java:7)\n[main/INFO]: done\n'+'no issue here\n'.repeat(15000));
 await write('logs/broken.log.gz','broken');
 const privateLog=await write('private.txt','SECRET10');
 await fs.link(privateLog,path.join(e.game.folder,'logs','linked.log'));
 assert.equal((await invoke('diagnostics.export')).cancelled,true);
 for(const format of ['json','zip']){
   e.save={filePath:path.join(root,'out.'+format)};
   const out=await invoke('diagnostics.export',{format});
   assert.equal(e.options.filters[0].extensions[0],format);
   const archive=format==='zip'?new Zip(out.path):null;
   const body=archive?archive.readAsText('report.json'):await fs.readFile(out.path,'utf8');
   const report=JSON.parse(body);
   assert.equal(report.schemaVersion,'1.1');assert.equal(report.collection.partial,true);
   assert.equal(report.crashes.length,2);
   const crash=report.crashes.find(c=>c.pid===71);
   assert.equal(crash.nativeLibrary,'nvoglv64.dll');assert.match(crash.text,/TAIL/);
   assert.ok(report.findings.some(f=>f.evidence.some(x=>x.text.includes('App.main')&&x.text.includes('Foo.bar'))));
   assert.ok(report.crashes.some(c=>c.rootCause?.includes('IllegalStateException')));
   assert.doesNotMatch(body,/SECRET|PrivateName|192\.168\.10/);
   if(archive){
     assert.equal(archive.readAsText('logs/'+crash.sourceId+'.txt'),crash.text);
     for(const a of archive.getEntries())assert.doesNotMatch(archive.readAsText(a),/SECRET|PrivateName|192\.168\.10/);
   }
   await assert.rejects(invoke('diagnostics.export',{format}),/existiert bereits/);
 }
 assert.equal(await fs.readFile(original,'utf8'),raw);
 await assert.rejects(e.diagnostics.export('p1',original),/Endung/);
});
test('Live start, rotation, exit, delayed JVM report, wrong PID, session isolation and stop',async t=>{
 const e=await fixture(t),{write,diagnostics:d,invoke}=e;
 await write('logs/latest.log',refmap);
 await invoke('diagnostics.liveStart');
 assert.equal(d.status().eventCount,1);
 e.proc={status:'running',pid:71,startedAt:new Date(Date.now()-10000).toISOString()};
 await write('logs/latest.log','[main/ERROR]: Failed to load mod sodium');
 await d.poll();const count=d.status().eventCount;await d.poll();assert.equal(d.status().eventCount,count);
 const a=await d.report('p1'),id=a.logs[0].runId;assert.match(id,/^pid-71-/);
 assert.ok(a.live.events.some(x=>x.type==='start'&&x.pid===71));
 await write('logs/old.log.gz',gzipSync(refmap));
 e.proc={status:'stopped'};await d.poll();
 await write('hs_err_pid71.log',fault);await d.poll();
 const r=await d.report('p1');
 assert.equal(r.crashes[0].runId,id);assert.ok(r.live.events.some(x=>x.type==='exit'));
 assert.equal(r.live.events.at(-1).pid,71);
 await write('hs_err_pid81.log',fault.replace('pid=71','pid=81'));await d.poll();
 const next=await d.report('p1');assert.equal(next.live.events.at(-1).pid,undefined);
 await invoke('diagnostics.liveStop');assert.equal(d.status().active,false);
 assert.equal((await d.report('p1')).crashes.find(c=>c.pid===71).runId,id);
 await invoke('diagnostics.liveStart',{profileId:'p2'});await invoke('diagnostics.liveStop');
 assert.equal(d.status().active,true);assert.equal((await d.report('p1')).live,null);
 await invoke('diagnostics.liveStop',{profileId:'p2'});
});
test('Oversized report via existing AI route returns an explicit preview and saves complete JSON',async t=>{
 const e=await fixture(t);
 await e.write('hs_err_pid71.log',fault+'diagnostic text\n'.repeat(85000)+'ENDOFREPORT');
 const tools=new AITools({snapshot:()=>({profiles:[e.profile]}),mode:()=> 'edit',invoke:e.invoke});
 const result=await tools.call('modharbor_diagnostics_export',{profileId:'p1'});
 assert.equal(result.report.preview,true);
 assert.match(JSON.parse(await fs.readFile(result.path,'utf8')).crashes[0].text,/ENDOFREPORT/);
});
