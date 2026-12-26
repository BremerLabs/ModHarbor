'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {analyze}=require('../src/diagnostic-analysis');
const parse=(text,kind='log',name='latest.log')=>analyze({id:'s1',name,kind,runId:'r1'},text);
test('Iris reference map mentioning Sodium is informational and not ownership evidence',()=>{
  const {findings}=parse([
    "[17:33:45] [main/WARN]: Reference map 'iris.refmap.json' for mixins.iris.compat.sodium.json could not be read. If this is a development environment you can ignore this message",
    '[main/WARN]: Failed to load mod sodium',
    '[main/WARN]: Invalid value in config graphics.json, using default',
    '[main/WARN]: Unsupported version of Sodium',
    '[Render thread/ERROR]: Error rendering optional integration with Sodium',
    '    at net.caffeinemc.mods.sodium.Example.run(Example.java:100)',
    '[main/INFO]: Loaded 5 mods and 0 errors'
  ].join('\n'));
  assert.deepEqual(findings.map(f=>f.category),['info','info','configuration','compatibility','confirmed']);
  assert(findings.every(f=>!f.culprit));assert.equal(findings[0].code,'refmap');
});
test('A direct plugin load failure is distinct from an incidental file name and LLFP',()=>{
  const {findings}=parse('Error: Active.esp failed\nError: Active.esp referenced Another.esp\nLLFP: 0 (7 benötigt)\n[Error  :    BepInEx] Could not load plugin "Demo Plugin" because of missing dependencies\n');
  assert.deepEqual(findings.map(f=>f.culprit),['Active.esp',undefined,undefined,'Demo Plugin']);
  assert.equal(findings[2].code,'llfp');assert.equal(findings[3].code,'dependency');
});
test('Stacktrace with causes, suppressed exceptions and a long line stays intact, repeated launches separate',()=>{
  const start='[13:12:34] [main/INFO]: Loading Minecraft 26.4 with Fabric Loader 0.20.1';
  const event=['[main/ERROR]: Failed to load mod "example"','java.lang.IllegalArgumentException: bad version','\tat a.b.C.foo(C.java:23)','\tSuppressed: java.lang.Exception: one','\t\tat x.y.z.Test.run(Test.java:100)','Caused by: java.lang.ClassNotFoundException: '+('x'.repeat(1600)),'    ... 38 more'].join('\r\n');
  const {runtime,findings}=parse([start,event,'[main/INFO]: Closing',start,event].join('\r\n'));
  assert.equal(runtime.starts.length,2);assert.equal(runtime.loader,'Fabric');assert.equal(runtime.loaderVersion,'0.20.1');assert.equal(runtime.gameVersion,'26.4');
  assert.equal(findings.length,2);
  for(const [index,f] of findings.entries()){
    assert.equal(f.code,'dependency');assert.equal(f.culprit,'example');assert.equal(f.evidence[0].text,event);assert.equal(f.evidence[0].runIndex,index+1);
    assert.equal(f.thread,'main');assert.equal(f.exception,'java.lang.IllegalArgumentException: bad version');
    assert.match(f.rootCause,/ClassNotFoundException/);assert.equal(f.dependencies[0].line,f.evidence[0].line+5);assert.equal(f.stackTrace,event.slice(event.indexOf('java.lang.')));
    assert.equal(f.evidence[0].endLine-f.evidence[0].line,6);assert.equal(f.evidence[0].runId,'r1');assert.equal(f.evidence[0].sourceId,'s1');
  }
});
test('Early JVM fault and native library survive the end of a large report without log noise',()=>{
  const text=[
    '# A fatal error has been detected by the Java Runtime Environment:',
    '#  EXCEPTION_ACCESS_VIOLATION (0xc0000005) at pc=0x22, pid=4567, tid=789',
    '# JRE version: OpenJDK Runtime Environment 25.0.1',
    '# Java VM: OpenJDK 64-Bit Server VM',
    '# Problematic frame:','# C  [nvoglv64.dll+0xecefc6]',
    'Time: Fri Dec 18 17:11:52 2026 UTC elapsed time: 5281.744751 seconds (1h)',
    'Current thread (0x123): JavaThread "Render thread" [_thread_in_native, id=789]',
    'Native frames: (J=compiled Java code, j=interpreted, Vv=VM code)','C  [nvoglv64.dll+0xecefc6]','V  [jvm.dll+0x44]','',
    'Java frames:','j  org.lwjgl.opengl.GL11C.nglDrawArrays(III)V+0','',
    'Dynamic libraries:','0x1234 - 0x5678    C:\\Windows\\System32\\d3d12.dll',
    'Memory: 32 GB RAM','WARN irrelevant thread dump\n'.repeat(10000),'END.'
  ].join('\n');
  const {crashes:[crash],findings,runtime}=parse(text,'jvm','hs_err_pid4567.log');
  assert.equal(crash.text,text);assert.equal(crash.pid,4567);assert.equal(crash.thread,'Render thread');assert.equal(crash.threadId,789);assert.equal(crash.signal,'EXCEPTION_ACCESS_VIOLATION');assert.equal(crash.nativeLibrary,'nvoglv64.dll');
  assert(crash.nativeLibraries.includes('d3d12.dll'));assert.equal(crash.nativeFrames.length,2);assert.equal(crash.stackTrace.length,1);assert.equal(crash.elapsedSeconds,5281.744751);assert(crash.memory.includes('Memory: 32 GB RAM'));
  assert.equal(runtime.javaVersion,'OpenJDK Runtime Environment 25.0.1');assert.deepEqual(findings.map(f=>f.code),['jvm-crash','crash-graphics']);assert.equal(findings[1].category,'probable');
});
test('Native allocation failure and heap exhaustion get different explanations',()=>{
  const native=parse('# There is insufficient memory for the Java Runtime Environment to continue.\n# Native memory allocation (malloc) failed to allocate 11735384 bytes.\nCurrent thread (0x1): JavaThread "C2 CompilerThread4"\n','jvm','logs/hs_err_pid1234.log');
  assert.equal(native.findings[0].code,'native-memory');assert.equal(native.crashes[0].pid,1234);assert.match(native.crashes[0].rootCause,/11735384/);
  assert.equal(native.crashes[0].requestedBytes,11735384);
  const java=parse('[main/ERROR]: Crash\njava.lang.OutOfMemoryError: Java heap space');
  assert.equal(java.findings[0].code,'memory');
});
test('Different missing models, duplicate libraries and harmless update index warnings are grouped by type',()=>{
  const launcher='[Warning: 2026-12-18 16:33:32.7240823: abc=: JavaLaunchConfiguration.cpp(463)] Detected duplicate libraries in version file: ';
  const {findings}=parse([...Array.from({length:1200},(_,i)=>'[Render thread/WARN]: Missing block model: minecraft:builtin/entity'+i),launcher+'lib1',launcher+'lib2',"[Iris Update Check/WARN]: This version doesn't have an update index, skipping."].join('\n'));
  assert.deepEqual(findings.map(f=>[f.code,f.count]),[['block-model',1200],['library-duplicates',2],['update-index',1]]);
  assert.equal(findings[2].category,'info');assert.match(findings[0].evidence.at(-1).text,/entity1199$/);
});
test('Timestamped stack frames stay attached to the original exception',()=>{
  const event='[main/ERROR]: java.lang.RuntimeException: test\n[main/ERROR]: at App.main(App.java:20)\n[main/ERROR]: Caused by: java.lang.Exception: cause';
  const {findings}=parse(event);
  assert.equal(findings.length,1);assert.equal(findings[0].rootCause,'java.lang.Exception: cause');assert.equal(findings[0].stackTrace,event);
});
test('Minecraft crash has nested root cause and technical system data',()=>{
  const text=['---- Minecraft Crash Report ----','Time: 2026-12-10 15:43:01','Description: Initializing game','','java.lang.RuntimeException: Something failed',' at a.b.Start.run(Start.java:5)','Caused by: java.lang.IllegalStateException: underlying',' Suppressed: java.lang.Exception: auxiliary','Caused by: java.lang.NoClassDefFoundError: example/Absent',' ... 2 more','','-- Head --','Thread: Render thread','-- System Details --','  Minecraft Version: 1.21.1','  Operating System: Windows 11','  Java Version: 21.0.3','  Backend API: NVIDIA GeForce','  fabricloader: Fabric Loader 0.17.1'].join('\n');
  const {findings,runtime,crashes:[crash]}=parse(text,'crash');
  assert.equal(crash.text,text);assert.equal(crash.thread,'Render thread');assert.equal(crash.description,'Initializing game');
  assert.equal(crash.rootCause,'java.lang.NoClassDefFoundError: example/Absent');assert.equal(crash.exceptions.length,4);assert.equal(crash.stackTrace.length,6);
  assert.equal(crash.system['Operating System'],'Windows 11');assert.equal(runtime.gameVersion,'1.21.1');assert.equal(runtime.loaderVersion,'0.17.1');
  assert.equal(findings[0].code,'crash-dependency');assert(!findings[0].culprit);
});
test('Repeated messages include first and last proof. Late serious errors survive high cardinality',()=>{
  const repeats=parse('[00:11:22] [main/WARN]: duplicate\n'.repeat(120));
  assert.equal(repeats.findings[0].count,120);assert.equal(repeats.runtime.omittedEvidence,70);
  assert.equal(repeats.findings[0].evidence.at(-1).line,120);
  const burst=parse(Array.from({length:5050},(_,i)=>'[main/WARN]: hint '+i).join('\n')+'\n[Render thread/ERROR]: GLFW error 65542: OpenGL failed');
  assert.equal(burst.findings.length,5000);assert.equal(burst.runtime.omittedFindings,51);assert.equal(burst.findings.at(-1).code,'graphics');
});
