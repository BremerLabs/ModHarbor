'use strict';
// node --test tests/deployment.cjs. Synthetic profile/game trees only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const AdmZip = require('../node_modules/adm-zip');
const { Installer } = require('../src/installer');
const { Profiles } = require('../src/profiles');
const { Deployment } = require('../src/deployment');
const { Groups } = require('../src/groups');
const { Maps } = require('../src/maps');
const scanner = async () => ({ status: 'no-threat-detected' });
const plugin = 'BepInEx/plugins/Example.dll';
const config = 'BepInEx/config/qa.cfg';
const accept = async () => true;
const read = file => fs.readFile(file, 'utf8');
const missing = file => assert.rejects(fs.lstat(file), { code: 'ENOENT' });
const put = async (file, bytes) => {
  await fs.mkdir(path.dirname(file), {recursive:true});
  await fs.writeFile(file, bytes);
};
async function setup(t, gameId='repo') {
  const parent = await fs.realpath(require('node:os').tmpdir());
  const base = await fs.mkdtemp(path.join(parent,'qa-'));
  t.after(async () => {
    assert.equal(await fs.realpath(base),base);
    assert.equal(path.dirname(base),parent);
    assert.match(path.basename(base),/^qa-[a-zA-Z0-9]{6}$/);
    await fs.rm(base,{recursive:true,force:true,maxRetries:3});
  });
  const dataDir = path.join(base,'data');
  const game = {id:gameId,folder:path.join(base,'game')};
  await fs.mkdir(game.folder);
  const profiles = new Profiles(dataDir);
  const installer = new Installer({dataDir,scanRequired:true,scanner,getGame:()=>game});
  const deployment = new Deployment({dataDir,profiles});
  const profile = await profiles.create({gameId,name:'QA'});
  const src = file => path.join(profiles.root(profile.id),file);
  const dst = file => path.join(game.folder,file);
  async function archive(name, files) {
    const zip = new AdmZip();
    for (const [file,bytes] of Object.entries(files)) zip.addFile(file,Buffer.from(bytes));
    const filePath = path.join(base,name);
    await fs.writeFile(filePath, zip.toBuffer());
    return filePath;
  }
  async function install(name,files,metadata={},target=profile) {
    return installer.importArchive({profile:target,filePath:await archive(name,files),metadata});
  }
  return {base,dataDir,profile,profiles,game,installer,deployment,src,dst,install,archive};
}

for (const incremental of [false,true]) test('Concurrent config at publication stays external through restore, incremental='+incremental,async t=>{
  const {install,profile,deployment,game,src,dst} = await setup(t);
  await install('example.zip',{'plugins/Example.dll':'A'});
  if(incremental) await deployment.prepare(profile,game);
  await put(src(config),'profile=1');
  let injected=false;
  for (const operation of ['rename','link']) {
    const original=fs[operation];
    t.mock.method(fs,operation,async (from,to,...args)=>{
      if(to===dst(config)&&!injected){injected=true;await put(to,'external=2');}
      return original(from,to,...args);
    });
  }
  await assert.rejects(deployment.prepare(profile,game),/zwischenzeitlich|inzwischen|EEXIST/);
  assert.ok(injected);
  await deployment.restore(game);
  assert.equal(await read(dst(config)),'external=2');
  assert.equal(await read(src(config)),'profile=1');
});

test('incremental deployment rolls back every new file after an interrupted copy',async t=>{
  const {install,profile,deployment,game,dst} = await setup(t);
  await install('example.zip',{'plugins/Example.dll':'A'});
  await deployment.prepare(profile,game);
  const initial = await deployment.state(game);
  await install('extras.zip',{'plugins/Extra1.dll':'1','plugins/Extra2.dll':'2'});
  const original = fs.copyFile;
  let count=0;
  try {
    fs.copyFile = async (src,target,...args)=>{
      if (target.startsWith(game.folder+path.sep) && target.endsWith('.tmp') && ++count===2) throw new Error('simulated-copy-interruption');
      return original(src,target,...args);
    };
    await assert.rejects(deployment.prepare(profile,game),/simulated-copy-interruption/);
  } finally { fs.copyFile = original; }
  assert.equal(count,2);
  assert.equal(await read(dst(plugin)),'A');
  assert.deepEqual((await fs.readdir(dst('BepInEx/plugins'))).sort(),['Example.dll']);
  const contents = state => state.files.map(({path,hash,applied})=>({path,hash,applied}));
  assert.deepEqual(contents(await deployment.state(game)),contents(initial));
  await deployment.prepare(profile,game);
  assert.equal(await read(dst('BepInEx/plugins/Extra2.dll')),'2');
  await deployment.restore(game);
});

for (const gameId of ['repo','supermarket','steam-892970','steam-1966720','steam-632360']) {
  test(gameId+' install, restart, deploy, reuse, restore, disable, enable, remove',async t=>{
    const {install,profile,profiles,dataDir,game,installer,src,dst} = await setup(t,gameId);
    const mod = await install('example.zip',{'plugins/Example.dll':'A','config/qa.cfg':'value=1'});
    await profiles.update(profile.id,{mods:[mod]});
    const saved = await new Profiles(dataDir).get(profile.id);
    assert.equal(saved.mods[0].id,mod.id);
    assert.equal(await read(src(plugin)),'A');
    assert.equal(await read(src(config)),'value=1');
    const deployment = new Deployment({dataDir,profiles:new Profiles(dataDir)});
    await put(dst('untouched.dat'),'keep');
    await deployment.prepare(saved,game);
    assert.equal(await read(dst(plugin)),'A');
    assert.equal((await deployment.prepare(saved,game)).reused,true);
    await deployment.restore(game);
    assert.equal(await deployment.state(game),null);
    await missing(dst(plugin));
    await missing(dst(config));
    assert.equal(await read(dst('untouched.dat')),'keep');
    const disabled = await installer.toggle({profile:saved,mod,enabled:false});
    assert.equal(disabled.enabled,false);
    await missing(src(plugin));
    const enabled = await installer.toggle({profile:saved,mod:disabled,enabled:true});
    assert.equal(enabled.enabled,true);
    assert.equal(await read(src(plugin)),'A');
    await installer.remove({profile:saved,mod:enabled});
    await missing(src(plugin));
  });
}

test('incremental rollback preserves edited files and a concurrent destination',async t=>{
  const {install,profile,deployment,game,dst} = await setup(t);
  await install('example.zip',{'plugins/Example.dll':'A'});
  await deployment.prepare(profile,game);
  const added = ['BepInEx/plugins/Extra1.dll','BepInEx/plugins/Extra2.dll'];
  await install('extras.zip',{'plugins/Extra1.dll':'1','plugins/Extra2.dll':'2'});
  const original = fs.copyFile;
  let count=0;
  try {
    fs.copyFile = async (src,target,...args)=>{
      if (target.startsWith(game.folder+path.sep) && target.endsWith('.tmp') && ++count===2) {
        await put(dst(added[0]),'manual edit');
        await put(dst(added[1]),'external file');
      }
      return original(src,target,...args);
    };
    await assert.rejects(deployment.prepare(profile,game),/geänderte Datei/);
  } finally { fs.copyFile = original; }
  assert.equal(await read(dst(added[0])),'manual edit');
  assert.equal(await read(dst(added[1])),'external file');
  assert.equal(await read(dst(plugin)),'A');
  assert.deepEqual((await deployment.state(game)).files.map(f=>f.path),[plugin,added[0]]);
  await assert.rejects(deployment.restore(game),/geänderte Datei/);
  await put(dst(added[0]),'1');
  await deployment.restore(game);
  await missing(dst(added[0]));
  assert.equal(await read(dst(added[1])),'external file');
});

test('original backups, cancelled switch, damaged backup and external edits',async t=>{
  const {install,profile,profiles,game,deployment,dst} = await setup(t);
  await install('a.zip',{'plugins/Example.dll':'A'});
  const other = await profiles.create({gameId:game.id,name:'B'});
  const extra = 'BepInEx/plugins/Extra.dll';
  await install('b.zip',{'plugins/Example.dll':'B','plugins/Extra.dll':'extra'},{},other);
  await put(dst(plugin),'original');
  await put(dst(extra),'other-original');
  await assert.rejects(deployment.prepare(profile,game),/abgebrochen/);
  assert.equal(await read(dst(plugin)),'original');
  assert.equal(await deployment.state(game),null);
  await deployment.prepare(profile,game,accept);
  await assert.rejects(deployment.prepare(other,game),/abgebrochen/);
  assert.equal(await read(dst(plugin)),'A');
  const backup = path.join(deployment.paths(game).backup,plugin);
  await put(backup,'corrupt');
  await assert.rejects(deployment.prepare(other,game,accept),/Sicherung/);
  assert.equal(await read(dst(plugin)),'A');
  await put(backup,'original');
  await deployment.prepare(other,game,accept);
  assert.equal(await read(dst(plugin)),'B');
  await put(dst(plugin),'edited');
  await assert.rejects(deployment.restore(game),/geänderte Datei/);
  assert.equal(await read(dst(plugin)),'edited');
  assert.equal(await read(backup),'original');
  assert.equal(await read(dst(extra)),'other-original');
  await put(dst(plugin),'B');
  await deployment.restore(game);
  assert.equal(await read(dst(plugin)),'original');
  assert.equal(await deployment.state(game),null);
});

test('config capture isolates generated settings and persists edits after reinstall',async t=>{
  const {install,profile,installer,game,deployment,dst,src} = await setup(t);
  const files = {'plugins/Example.dll':'A','config/qa.cfg':'value=1'};
  const mod = await install('config.zip',files);
  const generated = 'BepInEx/config/generated.cfg', unrelated='BepInEx/config/unrelated.cfg';
  await put(dst(unrelated),'unrelated');
  await deployment.prepare(profile,game);
  await put(dst(config),'value=2');
  await put(dst(generated),'new=1');
  assert.equal((await deployment.captureConfigs(game)).captured,2);
  await deployment.restore(game);
  assert.equal(await read(src(config)),'value=2');
  assert.equal(await read(src(generated)),'new=1');
  await missing(src(unrelated));
  await missing(dst(generated));
  assert.equal(await read(dst(unrelated)),'unrelated');
  await installer.remove({profile,mod});
  await install('config.zip',files);
  assert.equal(await read(src(config)),'value=2');
});

test('cross-profile receipt, duplicate commit and overlapping plugins are rejected',async t=>{
  const {profile,profiles,game,installer,archive,install,src} = await setup(t);
  const other = await profiles.create({gameId:game.id,name:'other'});
  const filePath = await archive('A.zip',{'plugins/Example.dll':'A'});
  const receipt = await installer.prepareImport({profile,filePath});
  await missing(src(plugin));
  await assert.rejects(installer.commitPrepared({profile:other,receipt}),/Paketvorbereitung/);
  await installer.commitPrepared({profile,receipt});
  await assert.rejects(installer.commitPrepared({profile,receipt}),/Paketvorbereitung/);
  await assert.rejects(install('B.zip',{'plugins/Example.dll':'B'}));
  assert.equal(await read(src(plugin)),'A');
  await missing(path.join(profiles.root(other.id),plugin));
  await install('A.zip',{'plugins/Example.dll':'updated'});
  assert.equal(await read(src(plugin)),'updated');
});

test('Fallout 4 texture layers restore the lower priority after disable and removal',async t=>{
  const {install,profile,installer,src,deployment,game,dst} = await setup(t,'fallout4');
  const texture='Data/Textures/demo.dds';
  const low=await install('low.zip',{[texture]:'low','Data/Test.esp':'test'},{assetPriority:1});
  const high=await install('high.zip',{[texture]:'high'},{assetPriority:2});
  assert.equal(await read(src(texture)),'high');
  await deployment.prepare(profile,game);
  assert.equal(await read(dst(texture)),'high');
  await deployment.restore(game);
  const disabled = await installer.toggle({profile,mod:high,enabled:false});
  assert.equal(await read(src(texture)),'low');
  const enabled = await installer.toggle({profile,mod:disabled,enabled:true});
  assert.equal(await read(src(texture)),'high');
  await installer.remove({profile,mod:enabled});
  assert.equal(await read(src(texture)),'low');
  await installer.remove({profile,mod:low});
  await missing(src(texture));
});

test('a newly generated config is present on the very next launch',async t=>{
  const {install,profile,game,deployment,dst,src} = await setup(t);
  await install('example.zip',{'plugins/Example.dll':'A'});
  await deployment.prepare(profile,game);
  await put(dst(config),'resolution=1440');
  await deployment.prepare(profile,game);
  assert.equal(await read(src(config)),'resolution=1440');
  assert.equal(await read(dst(config)),'resolution=1440');
  await deployment.restore(game);
  await missing(dst(config));
});

test('Minecraft mod, resourcepack, shaderpack and world stay in separate locations',async t=>{
  const {base,dataDir,archive,installer,profile,game,deployment,src,dst} = await setup(t,'minecraft');
  const pack = JSON.stringify({pack:{pack_format:34,description:'QA'}});
  for (const [name,folder,entries] of [
    ['example.jar','mods',{'fabric.mod.json':JSON.stringify({schemaVersion:1,id:'qa_test',version:'1.0.0',name:'QA'}),'m/A.class':'A','m/a.class':'a'}],
    ['icons.zip','resourcepacks',{'pack.mcmeta':pack,'assets/a/icon.png':'test'}],
    ['shade.zip','shaderpacks',{'shaders/shaders.properties':'screen=ON'}]
  ]) {
    const filePath = await archive(name,entries);
    await installer.importArchive({profile,filePath});
    assert.deepEqual(await fs.readFile(src(folder+'/'+name)),await fs.readFile(filePath));
  }
  const nbt = require('node:zlib').gzipSync(Buffer.from([10,0,0,10,0,4,68,97,116,97,0,0]));
  const filePath = await archive('map.zip',{'Sample/level.dat':nbt,'Sample/region/r.0.0.mca':Buffer.from([1,2,3])});
  await assert.rejects(installer.importArchive({profile,filePath}));
  await fs.mkdir(dst('saves'),{recursive:true});
  const maps = new Maps({dataDir,gameRegistry:{get:()=>game},homeDir:base,appDataDir:base,scanner});
  await maps.init();
  const world = await maps.install({gameId:'minecraft',filePath});
  assert.equal(path.dirname(world.folder),dst('saves'));
  await deployment.prepare(profile,game);
  assert.deepEqual(await fs.readFile(dst('mods/example.jar')),await fs.readFile(src('mods/example.jar')));
  await deployment.restore(game);
  await missing(dst('mods/example.jar'));
  assert.deepEqual(await fs.readFile(path.join(world.folder,'level.dat')),nbt);
});

test('required scanner blocks unavailable, failed and flagged packages before profile writes',async t=>{
  const {archive,profile,dataDir,src} = await setup(t);
  const filePath = await archive('sample.zip',{'plugins/Example.dll':'hello'});
  for(const status of ['unavailable','error','blocked']) {
    const installer = new Installer({dataDir,scanRequired:true,scanner:async()=>({status})});
    await assert.rejects(installer.importArchive({profile,filePath}),/Virenprüfung/);
    await missing(src(plugin));
    await missing(installer.paths(profile).manifest);
  }
});

test('interrupted installer journal preserves subsequent edits then recovers files and manifest',async t=>{
  const {install,installer,profile,src,dataDir} = await setup(t);
  await install('example.zip',{'plugins/Example.dll':'before'});
  const paths=installer.paths(profile), dir=path.join(paths.base,'recovery',crypto.randomUUID());
  const hash = data=>crypto.createHash('sha256').update(data).digest('hex');
  const manifest=await read(paths.manifest);
  await put(path.join(dir,'before',plugin),'before');
  await put(path.join(dir,'manifest-before.json'),manifest);
  await put(path.join(dir,'journal.json'),JSON.stringify({
    schema:1,root:'files',hadManifest:true,
    files:[{path:plugin,hadBefore:true,before:hash('before'),after:hash('after')}]
  }));
  await put(src(plugin),'personal');
  await put(paths.manifest,'{}');
  const restarted=new Installer({dataDir,scanner,scanRequired:true});
  await assert.rejects(restarted.locked(profile,async()=>{}),/Wiederherstellung angehalten/);
  assert.equal(await read(src(plugin)),'personal');
  await put(src(plugin),'after');
  await restarted.locked(profile,async()=>{});
  assert.equal(await read(src(plugin)),'before');
  assert.equal(await read(paths.manifest),manifest);
  await missing(dir);
});

test('interrupted local profile swap recovers last committed state on startup',async t=>{
  const {install,profiles,profile,src,dataDir} = await setup(t);
  const mod=await install('example.zip',{'plugins/Example.dll':'old'});
  await profiles.update(profile.id,{mods:[mod]});
  const stage=await profiles.clone(profile.id,'stage');
  await install('example.zip',{'plugins/Example.dll':'new'},{},stage);
  assert.equal(await read(src(plugin)),'old');
  await profiles.mutate(all=>{all.find(p=>p.id===stage.id).syncStagingFor=profile.id;});
  const original=path.dirname(profiles.root(profile.id)), staged=path.dirname(profiles.root(stage.id));
  const backup=original+'.sync-backup-'+crypto.randomUUID();
  const journal=path.join(dataDir,'sync-journals',profile.id+'.json');
  await put(journal,JSON.stringify({format:'modharbor-sync',schema:1,kind:'local',profileId:profile.id,
    stagingId:stage.id,backupName:path.basename(backup),newRevision:crypto.randomUUID()}));
  for (const file of [original,backup,staged]) assert.equal(path.dirname(file),path.join(dataDir,'profiles'));
  await fs.rename(original,backup);
  await fs.rename(staged,original);
  assert.equal(await read(src(plugin)),'new');
  const restarted = new Profiles(dataDir);
  await new Groups({profiles:restarted}).recover();
  assert.equal(await read(src(plugin)),'old');
  assert.deepEqual((await restarted.list()).map(p=>p.id),[profile.id]);
  await missing(journal);
});

test('small deployment timing and file reuse without rewriting unchanged files',async t=>{
  const {install,profile,game,deployment,dst} = await setup(t);
  const files = Object.fromEntries(Array.from({length:12},(_,i)=>['plugins/QA'+i+'.dll',Buffer.alloc(4096,i)]));
  const start = performance.now();
  await install('batch.zip',files);
  const installed = performance.now();
  await deployment.prepare(profile,game);
  const deployed = performance.now();
  const statAll = () => Promise.all(Object.keys(files).map(async name=>{
    const file=dst('BepInEx/'+name), stat=await fs.stat(file,{bigint:true});
    assert.deepEqual(await fs.readFile(file),files[name]);
    return [stat.ino,stat.mtimeNs,stat.ctimeNs];
  }));
  const stamps = await statAll(), repeat=[];
  for(let i=0;i<3;i++) {
    const before = performance.now();
    const result = await deployment.prepare(profile,game);
    repeat.push(Math.round(performance.now()-before));
    assert.equal(result.reused,true);
    assert.deepEqual(await statAll(),stamps);
  }
  await deployment.restore(game);
  for (const name of Object.keys(files)) await missing(dst('BepInEx/'+name));
  t.diagnostic(JSON.stringify({os:process.platform,node:process.version,files:12,bytes:49152,
    installMs:Math.round(installed-start),deployMs:Math.round(deployed-installed),reuseMs:repeat}));
});

test('Valheim BepInExPack maps core into the actual game folder',async t=>{
  const {install,profile,game,deployment,dst} = await setup(t,'steam-892970');
  const core = 'BepInEx/core/BepInEx.dll';
  await install('loader.zip',{['BepInExPack_Valheim/'+core]:'dummy'});
  await deployment.prepare(profile,game);
  assert.equal(await read(dst(core)),'dummy');
  await deployment.restore(game);
  await missing(dst(core));
});

test('House Flipper save content cannot become an automatically installed mod',async t=>{
  const {install,game,profile,src,dst,deployment} = await setup(t,'steam-613100');
  const save='UserSaves/Test.sav';
  await put(dst(save),'my-save');
  await assert.rejects(install('house.zip',{[save]:'other-save'}));
  await missing(src(save));
  await deployment.prepare(profile,game);
  assert.equal(await read(dst(save)),'my-save');
});
