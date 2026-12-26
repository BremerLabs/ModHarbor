'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {Friends}=require('../src/friends');
(async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'modharbor-receipts-'));
 try{
  const friendId='mh-'+'a'.repeat(32),groupId='mh-'+'b'.repeat(32),profileId='p1';
  const owner={id:friendId,role:'owner',status:'confirmed',localDeviceId:'owner',peerDeviceId:'receiver',localKey:'owner-key',peerKey:'receiver-key',offered:[profileId],offers:[]};
  const receiver={id:friendId,role:'receiver',status:'confirmed',localDeviceId:'receiver',peerDeviceId:'owner',localKey:'receiver-key',peerKey:'owner-key',offered:[],offers:[]};
  const profile={id:profileId,name:'Pack',gameId:'fallout4',shared:{transport:'online',groupId,revision:'revision-2'}};
  const received={id:'p2',name:'Pack',gameId:'fallout4',subscription:{friendId,groupId,revision:'revision-1'}};
  const core={folder:id=>path.join(root,id),scan:async()=>{}};
  await fs.mkdir(core.folder('mh-'+require('node:crypto').createHash('sha256').update('ModHarbor friend reply v3\n'+friendId).digest('hex').slice(0,32)),{recursive:true});
  const signing={sign:async(_id,value)=>({...value,publisherKey:'receiver-key',signature:'signed'}),verify:()=>{}};
  const make=(contact,mods)=>{const item=new Friends({profiles:{dataDir:root,list:async()=>mods},online:{},signing,core,encrypt:async()=>Buffer.from('x'),decrypt:async()=>''});item.state=async()=>({name:'Tester',contacts:{[friendId]:contact}});return item;};
  const r=make(receiver,[received]),o=make(owner,[profile]);await r.publishReceipt(receiver);
  assert.equal((await o.status()).contacts[0].profileStates[0].status,'behind');
  received.subscription.revision='revision-2';await r.publishReceipt(receiver);
  assert.equal((await o.status()).contacts[0].profileStates[0].status,'current');
  process.stdout.write('friend receipt status tests passed\n');
 }finally{await fs.rm(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
