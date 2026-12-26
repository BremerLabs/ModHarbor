'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {probeProcess}=require('../src/diagnostic-process');
const mc={id:'minecraft',folder:'C:\\Games\\Test Instance'};
const game={id:'repo',folder:'C:\\Games\\Repo',executable:'REPO.exe'};
const start='2026-03-04T19:11:12.1234567Z';
const java={name:'javaw.exe',pid:12345,startedAt:start,exe:'C:\\runtime\\javaw.exe'};
const native={name:'REPO.exe',pid:789,startedAt:start,exe:'c:\\games\\REPO\\repo.exe'};
const fabric='net.fabricmc.loader.impl.launch.knot.KnotClient';
const args='javaw.exe -Xmx4G -cp "C:\\Games\\Test Instance\\libs\\a.jar" '+fabric+
  ' --gameDir "C:\\Games\\Test Instance" --accessToken TEST-CREDENTIAL';
const run=(game,...rows)=>probeProcess(game,{platform:'win32',execute:async()=>({stdout:JSON.stringify(rows)})});
test('Client + exact instance path + PID + creation time, no secrets',async()=>{
  const expected={status:'running',pid:12345,startedAt:'2026-03-04T19:11:12.123Z'};
  for(const client of [fabric,'net.minecraft.client.main.Main','org.quiltmc.loader.impl.launch.knot.KnotClient',
    'cpw.mods.bootstraplauncher.BootstrapLauncher --launchTarget forgeclient',
    'cpw.mods.modlauncher.Launcher --launchTarget neoforgeclient']){
    assert.deepEqual(await run(mc,{...java,args:args.replace(fabric,client)}),expected);
  }
  assert.deepEqual(await run(mc,{...java,name:'java.exe',args:'java.exe '+fabric+' "--gameDir=c:/GAMES/Test Instance/"'}),expected);
  assert.equal((await run(mc,{...java,args},{...java,args,pid:124})).status,'ambiguous');
  assert.equal((await run(mc,{...java,args,pid:12345,startedAt:null})).status,'unknown');
});
test('No accidental attribution to servers, other Java programs or a similarly named directory',async()=>{
  for(const line of [args.replace('Instance" --accessToken','Instance2" --accessToken'),
    args.replace(fabric,'net.minecraft.server.Main'),args.replace(fabric,'cpw.mods.modlauncher.Launcher --launchTarget forgeserver'),
    'java.exe other.Application '+fabric+' --gameDir "C:\\Games\\Test Instance"',args.replace(fabric,'com.example.Service')]){
    assert.equal((await run(mc,{...java,args:line})).status,'stopped');
  }
  for(const line of [null,'java.exe @args.txt','java.exe '+fabric,args+' --gameDir D:\\Other','java.exe '+fabric+' --gameDir .']){
    assert.equal((await run(mc,{...java,args:line})).status,'unknown');
  }
});
test('Native games require exact image path and distinguish unavailable data from a stopped process',async()=>{
  assert.equal((await run(game,native)).pid,789);
  assert.equal((await run(game,{...native,exe:'C:\\Games\\Repo2\\repo.exe'})).status,'stopped');
  assert.equal((await run(game,{...native,exe:null})).status,'unknown');
  assert.equal((await run(game)).status,'stopped');
  assert.equal((await run({...game,executable:'../REPO.exe'},native)).status,'unknown');
  assert.equal((await probeProcess(game,{platform:'linux'})).status,'unknown');
});
test('Fixed command, bounded execution, safe error surface',async()=>{
  const seen=[];
  const execute=async (bin,argv,o)=>{
    seen.push({bin,argv,hidden:o.windowsHide,shell:o.shell,timeout:o.timeout,limit:o.maxBuffer});
    throw Error('TEST-CREDENTIAL C:\\Private\\Account');
  };
  for(const g of [mc,{...game,executable:'Name $abc;.exe'}]){
    assert.deepEqual(await probeProcess(g,{platform:'win32',execute}),{status:'unknown',pid:null,startedAt:null});
  }
  assert.equal(seen.length,2);
  assert.deepEqual(seen[0],seen[1]);
  assert.doesNotMatch(JSON.stringify(seen),/Name \$abc|Test Instance|TEST-CREDENTIAL/);
  assert.equal(seen[0].hidden,true);
  assert.equal(seen[0].shell,false);
  assert.ok(seen[0].timeout>0&&seen[0].limit<=1024*1024);
});
