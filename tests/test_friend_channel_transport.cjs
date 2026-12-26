'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {OnlineCore}=require('../src/online-core');
(async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'mh-receipt-channel-'));
 try{
  const core=new OnlineCore({dataDir:root});core.deviceId=Array(8).fill('ABCDEFG').join('-');core.start=async()=>core.deviceId;
  const config={devices:[],folders:[],defaults:{device:{},folder:{}}};
  core.api=async(method)=>method==='GET'?config:null;
  const id='mh-'+'a'.repeat(32);
  await core.configureFolder({id,role:'sendonly',kind:'friend'});
  let ignore=await fs.readFile(path.join(core.folder(id),'.stignore'),'utf8');
  assert.match(ignore,/!\/receipt\.modharbor\.json/);
  await fs.writeFile(path.join(core.folder(id),'.stignore'),'!/profile.modharbor.json\n**\n');
  await core.configureFolder({id,role:'sendonly',kind:'friend'});
  ignore=await fs.readFile(path.join(core.folder(id),'.stignore'),'utf8');
  assert.match(ignore,/!\/receipt\.modharbor\.json/);
  console.log('friend channel receipts and existing-channel upgrade passed');
 }finally{await fs.rm(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
