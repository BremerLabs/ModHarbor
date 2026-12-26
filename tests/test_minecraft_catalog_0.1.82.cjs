'use strict';
const assert=require('node:assert/strict');
const {Catalog}=require('../src/catalog');
const {details}=require('../src/mod-details');
const catalog=new Catalog();
const seen=[];
const versions={
  mixed:[
    {id:'both',project_id:'mixed',name:'new',version_number:'2',version_type:'release',environment:'client_and_server',game_versions:['1.21.1'],loaders:['fabric'],date_published:'2026-02-01',files:[{primary:true,filename:'both.jar',url:'https://cdn.modrinth.com/both.jar',hashes:{}}]},
    {id:'client',project_id:'mixed',name:'old',version_number:'1',version_type:'release',environment:'client_only',game_versions:['1.21.1'],loaders:['fabric'],date_published:'2026-01-01',files:[{primary:true,filename:'client.jar',url:'https://cdn.modrinth.com/client.jar',hashes:{}}]}
  ],
  shader:[{id:'shaderfile',project_id:'shader',name:'lights',version_number:'1',version_type:'release',environment:'client_only',game_versions:['1.21.1'],loaders:['iris'],date_published:'2026-01-01',files:[{primary:true,filename:'lights.zip',url:'https://cdn.modrinth.com/lights.zip',hashes:{}}]}],
  resource:[{id:'resourcefile',project_id:'resource',name:'textures',version_number:'1',version_type:'release',environment:'client_only',game_versions:['1.21.1'],loaders:['minecraft'],date_published:'2026-01-01',files:[{primary:true,filename:'textures.zip',url:'https://cdn.modrinth.com/textures.zip',hashes:{}}]}]
};
catalog.request=async url=>{
  seen.push(url);
  if(url.includes('/v2/search?')){
    const facets=JSON.parse(new URL(url).searchParams.get('facets'));
    const type=facets.flat().find(x=>x.startsWith('project_type:')).split(':')[1];
    const id=type==='mod'?'mixed':type==='shader'?'shader':'resource';
    return{hits:[{project_id:id,project_type:type,slug:id,title:id,author:'example',description:'test',downloads:10}]};
  }
  const id=url.match(/\/project\/(mixed|shader|resource)\/version$/)?.[1];
  if(id)return versions[id];
  const project=url.match(/\/project\/(mixed|shader|resource)$/)?.[1];
  if(project)return{id:project,slug:project,title:project,project_type:project==='resource'?'resourcepack':project==='shader'?'shader':'mod',description:'test',body:'test',gallery:[]};
  throw Error('Unexpected request: '+url);
};
async function main(){
  const profile={gameId:'minecraft',gameVersion:'1.21.1',loader:'fabric',loaderVersion:''};
  const client=await catalog.search({...profile,source:'modrinth',profileFilter:true,minecraftSideFilter:'client'});
  assert.equal(client.items.length,1);assert.equal(client.items[0].matchingVersionId,'client');
  assert.equal(client.items[0].minecraftSide,'client');
  assert(seen[0].includes('environment%3Aclient_only'));
  const shader=await catalog.search({...profile,source:'modrinth',profileFilter:true,minecraftContent:'shader'});
  assert.equal(shader.items.length,1);assert.equal(shader.items[0].matchingVersionId,'shaderfile');
  const shaderVersions=await catalog.versions({item:shader.items[0],profile,checkProfile:false});
  assert.equal(shaderVersions.versions[0].compatible,'unknown');
  assert.equal((await details(catalog,shader.items[0])).project.url,'https://modrinth.com/shader/shader');
  const resource=await catalog.search({...profile,source:'modrinth',profileFilter:true,minecraftContent:'resourcepack'});
  assert.equal(resource.items.length,1);assert.equal(resource.items[0].matchingVersionId,'resourcefile');
  const resourceVersions=await catalog.versions({item:resource.items[0],profile,checkProfile:false});
  assert.equal(resourceVersions.versions[0].compatible,'yes');
  assert.equal((await details(catalog,resource.items[0])).project.url,'https://modrinth.com/resourcepack/resource');
  const other=await catalog.search({...profile,source:'curseforge',profileFilter:true,minecraftSideFilter:'client'});
  assert.equal(other.items.length,0);assert.match(other.warnings[0],/keine verlässliche/);
  await assert.rejects(catalog.search({...profile,source:'modrinth',minecraftSideFilter:'invalid'}),/Ungültige/);
  console.log('Minecraft catalog: exact client-side version, shader and resource-pack search, source uncertainty and invalid filters verified.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
