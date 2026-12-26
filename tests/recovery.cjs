'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {Groups}=require('../src/groups');
const {Profiles}=require('../src/profiles');
async function fixture(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mh-recovery-'));
 t.after(async()=>{await fs.rm(dir,{recursive:true,force:true,maxRetries:4});});
 const profiles=new Profiles(dir);
 profiles.cleanupLater=()=>{};
 const original=await profiles.create({gameId:'minecraft',name:'A'});
 const marker=id=>path.join(profiles.root(id),'example.txt');
 await fs.writeFile(marker(original.id),'original');
 const stage=await profiles.clone(original.id,'stage');
 await fs.writeFile(marker(stage.id),'replacement');
 const groups=new Groups({profiles,configs:{async restorePersonal(){}}});
 const journal=path.join(dir,'sync-journals',original.id+'.json');
 return {original,stage,profiles,groups,journal,marker};
}
test('Only remove a matching temporary clone when the journal is absent',async t=>{
 const {original:a,stage:b,groups,profiles,marker}=await fixture(t);
 await assert.rejects(groups.discardUncommitted(a.id,a.id),/Originalprofil/);
 const other=await profiles.create({gameId:'minecraft',name:'other'});
 assert.equal(await groups.discardUncommitted(a.id,other.id),false);
 assert.equal(await groups.discardUncommitted(a.id,b.id),true);
 assert.equal((await profiles.list()).length,2);
 assert.equal(await fs.readFile(marker(a.id),'utf8'),'original');
});
test('Do not overwrite a pending journal or retire its recovery copy',async t=>{
 const {original:a,stage:b,groups,profiles,journal,marker}=await fixture(t);
 await fs.mkdir(path.dirname(journal),{recursive:true});
 await fs.writeFile(journal,'retain');
 await assert.rejects(groups.commitLocal(a,b),/Wiederherstellung/);
 assert.equal(await groups.discardUncommitted(a.id,b.id),false);
 assert.equal(await fs.readFile(journal,'utf8'),'retain');
 assert.equal(await fs.readFile(marker(b.id),'utf8'),'replacement');
 assert.equal((await profiles.list()).length,2);
});
test('A locked journal is not a missing journal',async t=>{
 const {original:a,stage:b,groups,profiles,journal}=await fixture(t);
 const real=fs.lstat;
 const failure=Object.assign(new Error('locked'),{code:'EACCES'});
 t.mock.method(fs,'lstat',async(file,...args)=>{if(file===journal)throw failure;return real(file,...args);});
 await assert.rejects(groups.commitLocal(a,b),{code:'EACCES'});
 const error=new Error('original problem');
 assert.equal(await groups.discardUncommitted(a.id,b.id,error),false);
 assert.match(error.message,/original problem.*Profilkopie/);
 assert.equal((await profiles.list()).length,2);
});
test('Failed index update and interrupted rollback recover on retry without losing original files',async t=>{
 const {original:a,stage:b,profiles,groups,journal,marker}=await fixture(t);
 const mutate=profiles.mutate.bind(profiles);
 let count=0;
 profiles.mutate=async fn=>{if(++count===2)throw Error('index unavailable');return mutate(fn);};
 const rename=fs.rename;
 const fail=t.mock.method(fs,'rename',async(from,to)=>{if(String(from).includes('.sync-backup-'))throw Error('locked');return rename(from,to);});
 await assert.rejects(groups.commitLocal(a,b),/zurückgerollt/);
 assert.equal(await groups.discardUncommitted(a.id,b.id),false);
 fail.mock.restore();
 profiles.mutate=mutate;
 await groups.recover();
 await groups.recover();
 assert.equal(await fs.readFile(marker(a.id),'utf8'),'original');
 assert.equal((await profiles.list()).length,1);
 await assert.rejects(fs.stat(journal),{code:'ENOENT'});
});
test('Successful profile swap is durable and never retires the active identity',async t=>{
 const {original:a,stage:b,profiles,groups,marker}=await fixture(t);
 const result=await groups.commitLocal(a,b);
 assert.equal(result.id,a.id);
 assert.equal(result.name,'A');
 assert.equal(await fs.readFile(marker(a.id),'utf8'),'replacement');
 assert.equal((await profiles.list()).length,1);
});
