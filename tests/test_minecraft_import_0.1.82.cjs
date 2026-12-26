'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const zlib=require('node:zlib');
const AdmZip=require('../node_modules/adm-zip');
const {Installer,validateZip,classifyMinecraft}=require('../src/installer');
const {Maps,mapFiles}=require('../src/maps');
const root=require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(),'mh-mc-'));
function zip(files){const z=new AdmZip();for(const [name,data] of Object.entries(files))z.addFile(name,Buffer.isBuffer(data)?data:Buffer.from(data));return z.toBuffer();}
function kind(bytes,name){return classifyMinecraft(validateZip(bytes),name);}
async function imported(installer,profile,name,bytes,expectedKind,expectedPath){
  const file=path.join(root,name);await fs.writeFile(file,bytes);
  const record=await installer.importArchive({profile,filePath:file});
  assert.equal(record.contentType,expectedKind);
  assert.deepEqual(record.files.map(f=>f.path),[expectedPath]);
  assert.deepEqual(await fs.readFile(path.join(root,'data','profiles',profile.id,'files',...expectedPath.split('/'))),bytes);
  return record;
}
async function main(){
  
  try{
    const installer=new Installer({dataDir:path.join(root,'data'),scanner:async()=>({status:'no-threat-detected'}),scanRequired:true});
    const resource=zip({'pack.mcmeta':'{"pack":{"pack_format":34,"description":"Test"}}','assets/minecraft/textures/block/test.png':Buffer.from([137,80,78,71])});
    assert.equal(kind(resource,'texture.zip'),'resource-pack');
    await imported(installer,{id:'textures',gameId:'minecraft'},'texture.zip',resource,'resource-pack','resourcepacks/texture.zip');
    await assert.rejects(installer.importArchive({profile:{id:'wrong-type',gameId:'minecraft'},filePath:path.join(root,'texture.zip'),metadata:{item:{id:'example',name:'Example',source:'modrinth',gameId:'minecraft',projectType:'shader'}}}),/passt nicht/);
    const shader=zip({'shaders/shaders.properties':'screen=ON','shaders/composite.fsh':'void main() {}'});
    assert.equal(kind(shader,'lights.zip'),'shader');
    await imported(installer,{id:'shaders',gameId:'minecraft'},'lights.zip',shader,'shader','shaderpacks/lights.zip');
    const jar=zip({'fabric.mod.json':'{"schemaVersion":1,"id":"example","version":"1.0.0"}','example/Example.class':Buffer.from([202,254,186,190])});
    assert.equal(kind(jar,'example.jar'),'mod');
    await imported(installer,{id:'mods',gameId:'minecraft'},'example.jar',jar,'mod','mods/example.jar');
    const bundle=zip({'example.jar':jar,'README.txt':'Mod package'});
    assert.equal(kind(bundle,'bundle.zip'),'mod-bundle');
    const nbt=zlib.gzipSync(Buffer.from([10,0,0,10,0,4,68,97,116,97,0,0]));
    const world=zip({'Sample/level.dat':nbt,'Sample/region/r.0.0.mca':Buffer.from([1,2,3])});
    assert.equal(kind(world,'world.zip'),'world');
    assert.deepEqual(mapFiles(world,'world.zip','minecraft').map(f=>f.path),['level.dat','region/r.0.0.mca']);
    const instance=path.join(root,'minecraft-instance');await fs.mkdir(path.join(instance,'saves'),{recursive:true});
    const worldFile=path.join(root,'world.zip');await fs.writeFile(worldFile,world);
    const maps=new Maps({dataDir:path.join(root,'map-data'),gameRegistry:{get:()=>({folder:instance})},homeDir:root,appDataDir:root,scanner:async()=>({status:'no-threat-detected'})});
    await maps.init();const installedWorld=await maps.install({gameId:'minecraft',filePath:worldFile});
    assert.deepEqual(await fs.readFile(path.join(installedWorld.folder,'level.dat')),nbt);
    assert.equal(path.dirname(installedWorld.folder),path.join(instance,'saves'));
    const dataPack=zip({'pack.mcmeta':'{"pack":{"pack_format":34,"description":"Test"}}','data/example/functions/start.mcfunction':'say hi'});
    assert.equal(kind(dataPack,'data.zip'),'data-pack');
    const executable=zip({'pack.mcmeta':'{"pack":{}}','assets/a/a.png':'x','install.js':'x'});
    assert.throws(()=>kind(executable,'bad.zip'),/Programmdateien/);
    const ambiguous=zip({'pack.mcmeta':'{"pack":{}}','assets/a/a.png':'x','data/a/a.json':'{}'});
    assert.throws(()=>kind(ambiguous,'mixed.zip'),/mehrere Inhaltsarten/);
    assert.throws(()=>kind(zip({'plugin.yml':'name: server'}),'server.jar'),/keine erkennbare/);
    console.log('Minecraft import: resource pack, shader pack, mod JAR, mod bundle and world recognized; destinations and invalid packages verified.');
  }finally{await fs.rm(root,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
