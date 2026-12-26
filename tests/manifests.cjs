'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const Zip=require('../node_modules/adm-zip');
const {Installer,validateZip,classifyMinecraft,mapZipFiles}=require('../src/installer');

const profile={id:'isolated',gameId:'minecraft',gameVersion:'1.21.4',loader:'fabric',loaderVersion:'0.16.9'};
const descriptor={schemaVersion:1,id:'demo',version:'1.0.0'};
function zip(files) {
  const z=new Zip();
  for(const [name,bytes] of Object.entries(files))z.addFile(name,Buffer.from(bytes));
  return z.toBuffer();
}
function jar(extra={},files={}) {
  return zip({'fabric.mod.json':JSON.stringify({...descriptor,...extra}),'test/A.class':'A','test/a.class':'a',...files});
}
function classify(bytes,p=profile){
  return classifyMinecraft(validateZip(bytes,undefined,{caseSensitivePaths:true}),'demo.jar',p);
}
test('Fabric metadata must be usable and decode safely',()=>{
  for(const raw of ['','{}','[]','null','{','{"id":"demo"}',Buffer.from([255]),' '.repeat(1024*1024+1)]) {
    assert.throws(()=>classify(zip({'fabric.mod.json':raw})),/fabric.mod.json/);
  }
  for(const extra of [{id:'BAD ID'},{version:''},{id:'a'},{version:1},{schemaVersion:-1},{depends:{minecraft:{}}}]) {
    assert.throws(()=>classify(jar(extra)),/fabric/i);
  }
  assert.throws(()=>classify(zip({'FABRIC.MOD.JSON':JSON.stringify(descriptor)})),/keine erkennbare/);
  assert.throws(()=>classify(zip({'plugin.yml':'name: example'})),/keine erkennbare/);
  assert.equal(classify(jar()),'mod');
  assert.throws(()=>validateZip(jar()),/doppelte/);
});
test('Fabric constraints distinguish incompatible versions from unverified values',()=>{
  const mod=minecraft=>jar({depends:{minecraft}});
  for(const range of ['1.21.4','1.21.x','1.21.*','>=1.21 <1.22','~1.21','^1.20.2',['1.20.1','1.21.4'],'*']) {
    assert.equal(classify(mod(range)),'mod');
  }
  for(const range of ['1.21.3','1.20.*','>=1.21 <1.21.4','~1.20','^0.20.2',['<1.20','>=1.22']]) {
    assert.throws(()=>classify(mod(range)),/benötigt Minecraft/);
  }
  assert.throws(()=>classify(jar({depends:{fabricloader:'>=0.17'}})),/benötigt Fabric Loader/);
  assert.equal(classify(mod('>=26.1'),{...profile,gameVersion:'26w02a'}),'mod');
  assert.equal(classify(mod(['1.20.4','26w02a'])),'mod');
  assert.equal(classify(mod('1.21.3'),{}),'mod');
});
test('Loader selection respects multi-loader packages, Quilt and pre-1.20.5 NeoForge',()=>{
  const forge={'META-INF/mods.toml':'modLoader="javafml"\n[[mods]]\nmodId="demo"'};
  const neo={'META-INF/neoforge.mods.toml':'modLoader="javafml"\n[[mods]]\nmodId="demo"'};
  const withLoader=loader=>({...profile,loader});
  assert.throws(()=>classify(jar(),withLoader('forge')),/Mod-Loader/);
  assert.throws(()=>classify(zip(forge)),/Mod-Loader/);
  assert.equal(classify(jar({depends:{minecraft:'1.20'}},forge),withLoader('forge')),'mod');
  assert.equal(classify(jar({depends:{fabricloader:'>=0.20'}}),withLoader('quilt')),'mod');
  assert.equal(classify(zip(neo),withLoader('neoforge')),'mod');
  assert.equal(classify(zip(forge),{...withLoader('neoforge'),gameVersion:'1.20.4'}),'mod');
  assert.throws(()=>classify(zip(forge),withLoader('neoforge')),/Mod-Loader/);
  const quilt=zip({'quilt.mod.json':JSON.stringify({quilt_loader:{id:'demo',version:'1.0.0'}})});
  assert.equal(classify(quilt,withLoader('quilt')),'mod');
  assert.throws(()=>classify(quilt),/Mod-Loader/);
});
test('Every member of a bundle must match even if kind was supplied externally',()=>{
  const members=validateZip(zip({'ok.jar':jar(),'mods/old.jar':jar({depends:{minecraft:'1.20'}})}));
  assert.throws(()=>classifyMinecraft(members,'bundle.zip',profile),/old.jar benötigt Minecraft/);
  assert.throws(()=>mapZipFiles(members,profile,{fileName:'bundle.zip'},{minecraftContent:'mod-bundle'}),/old.jar benötigt Minecraft/);
  const collision=validateZip(zip({'x/Mod.jar':jar(),'y/mod.jar':jar()}));
  assert.throws(()=>mapZipFiles(collision,profile,{fileName:'bundle.zip'}),/Doppelte Minecraft-JAR/);
});
test('Import rejects incompatible replacement before scan or commit and leaves active files untouched',async()=>{
  const parent=await fs.realpath(require('node:os').tmpdir());
  const root=await fs.mkdtemp(path.join(parent,'manifest-sandbox-'));
  let scanned=0;
  try {
    const installer=new Installer({dataDir:root,scanner:async()=>{scanned++;return {status:'no-threat-detected'};}});
    const filePath=path.join(root,'demo.jar'), original=jar();
    await fs.writeFile(filePath,original);
    const record=await installer.importArchive({profile,filePath});
    assert.equal(record.compatible,'unknown');
    const paths=installer.paths(profile), prior=await fs.readFile(paths.manifest);
    await fs.writeFile(filePath,jar({depends:{minecraft:'1.18'}}));
    await assert.rejects(installer.importArchive({profile,filePath}),/benötigt Minecraft/);
    const bundle=path.join(root,'bad.zip');
    await fs.writeFile(bundle,zip({'good.jar':original,'empty.jar':zip({'fabric.mod.json':'{}'})}));
    await assert.rejects(installer.prepareImport({profile,filePath:bundle}),/fabric.mod.json/);
    assert.deepEqual(await fs.readFile(paths.manifest),prior);
    assert.deepEqual(await fs.readFile(path.join(paths.files,'mods','demo.jar')),original);
    assert.deepEqual(await fs.readdir(path.join(paths.base,'staging')),[]);
    assert.equal(scanned,1);
  } finally {
    assert.equal(await fs.realpath(root),root);
    assert.equal(path.dirname(root),parent);
    await fs.rm(root,{recursive:true});
  }
});
