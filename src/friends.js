'use strict';
const {isGameId,assertInstallable,registry,supportedDefinition}=require('./games');

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { atomicJSON, validId } = require('./files');
const { ensureNoSymlinks } = require('./safety');
const { canonicalManifest } = require('./signing');
const { boundedManifest } = require('./groups');
const { DEVICE, GROUP } = require('./online-core');
const {sealRequest,openRequest,requestId}=require('./friend-request');

const IDENTITY = 'friends-identity';
const MAX_CHANNEL = 256 * 1024;
const MAX_RECEIPT = 64 * 1024;

const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const encode = (prefix, value) => prefix + Buffer.from(JSON.stringify(value)).toString('base64url');
function name(value) {
  if(typeof value!=='string'||!value.trim()||value.length>80||/[\x00-\x1f\x7f]/.test(value))throw new Error('Bitte einen Anzeigenamen mit höchstens 80 Zeichen eingeben.');
  return value.trim();
}
function key(value) {
  try {
    if(typeof value!=='string'||value.length>180)throw Error();
    const k=crypto.createPublicKey({key:Buffer.from(value,'base64'),type:'spki',format:'der'});
    if(k.asymmetricKeyType==='ed25519'&&k.export({type:'spki',format:'der'}).toString('base64')===value)return value;
  } catch {}
  throw new Error('Ungültige Freundesidentität.');
}
function fields(value, allowed) {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))throw new Error('Ungültige Angaben in der Freundesverbindung.');
}
function parseCode(value, prefix) {
  if(typeof value!=='string'||value.length>4000||!value.trim().startsWith(prefix))throw new Error('Bitte den passenden Freundescode verwenden.');
  const bytes=value.trim().slice(prefix.length);
  if(!/^[A-Za-z0-9_-]+$/.test(bytes))throw new Error('Ungültiger Freundescode.');
  let d;try{const raw=Buffer.from(bytes,'base64url');if(raw.toString('base64url')!==bytes)throw Error();d=JSON.parse(raw.toString('utf8'));}catch{throw new Error('Freundescode konnte nicht gelesen werden.');}
  if(d?.schema!==3||!GROUP.test(d.friendshipId||'')||!DEVICE.test(d.ownerDeviceId||''))throw new Error('Ungültige Freundesverbindung.');
  key(d.ownerKey);d.ownerName=name(d.ownerName);
  if(prefix==='MHC3.') {
    fields(d,['schema','friendshipId','ownerDeviceId','ownerKey','ownerName','secret']);
    if(!/^[a-f0-9]{64}$/.test(d.secret||''))throw new Error('Einladungsschlüssel fehlt.');
  } else {
    fields(d,['schema','friendshipId','ownerDeviceId','ownerKey','ownerName','friendDeviceId','friendKey','friendName','mac']);
    if(!DEVICE.test(d.friendDeviceId||'')||d.friendDeviceId===d.ownerDeviceId||!/^[a-f0-9]{64}$/.test(d.mac||''))throw new Error('Ungültiger Rückcode.');
    key(d.friendKey);d.friendName=name(d.friendName);
  }
  return d;
}
function approvalMac(secret, data) {
  const {mac,...body}=data;
  if(!/^[a-f0-9]{64}$/.test(secret||''))throw new Error('Einladungsschlüssel fehlt.');
  return crypto.createHmac('sha256',Buffer.from(secret,'hex')).update('ModHarbor permanent friendship v3\n'+canonicalManifest(body)).digest('hex');
}
function channelIds(c) {
  const reply='mh-'+hash('ModHarbor friend reply v3\n'+c.id).slice(0,32);
  if(reply===c.id)throw new Error('Die Kanalidentitäten sind nicht eindeutig.');
  return c.role==='owner'?{out:c.id,in:reply}:{out:reply,in:c.id};
}
function offer(raw) {
  fields(raw,['id','groupId','publisherKey','gameId','name','gameVersion','loader','modCount','revision']);
  validId(raw.id);key(raw.publisherKey);
  if(!GROUP.test(raw.groupId||'')||!isGameId(raw.gameId)||typeof raw.name!=='string'||!raw.name.trim()||raw.name.length>120||/[\x00-\x1f]/.test(raw.name)||!Number.isInteger(raw.modCount)||raw.modCount<0||raw.modCount>500)throw new Error('Ungültiges Profilangebot.');
  for(const field of ['gameVersion','loader','revision'])if(typeof raw[field]!=='string'||raw[field].length>120||/[\x00-\x1f]/.test(raw[field]))throw new Error('Ungültige Profilangaben.');
  return {...raw};
}
function validateChannel(raw,c,localDevice,localKey,signing) {
  fields(raw,['format','schema','friendshipId','channelId','fromDeviceId','toDeviceId','toPublisherKey','sequence','displayName','confirmed','offers','publisherKey','signature',...(c.autoRequest?['decision']:[])]);
  if(raw.format!=='modharbor-friend-channel'||raw.schema!==3||raw.friendshipId!==c.id||raw.channelId!==channelIds(c).in||raw.fromDeviceId!==c.peerDeviceId||raw.toDeviceId!==localDevice||raw.toPublisherKey!==localKey||!Number.isSafeInteger(raw.sequence)||raw.sequence<1||typeof raw.confirmed!=='boolean'||!Array.isArray(raw.offers)||raw.offers.length>100)throw new Error('Der Freundeskanal passt nicht zu dieser Verbindung.');
  signing.verify(raw,c.peerKey);name(raw.displayName);
  if(c.autoRequest){
    const decisions=c.role==='owner'?['pending','accepted','declined-ack']:['accepted','declined'];
    if(!decisions.includes(raw.decision)||raw.confirmed!==(raw.decision==='accepted'))throw new Error('Ungültige Entscheidung zur Freundschaftsanfrage.');
    if(c.status==='confirmed'&&raw.decision!=='accepted'||c.status==='declining'&&raw.decision==='accepted'||c.status==='rejected'&&raw.decision!=='declined')throw new Error('Die Nachricht widerspricht der gespeicherten Freundschaftsentscheidung.');
  }
  const ids=new Set(),groups=new Set();
  for(const value of raw.offers){offer(value);if(ids.has(value.id)||groups.has(value.groupId))throw new Error('Doppeltes Profilangebot.');ids.add(value.id);groups.add(value.groupId);}
  if(!raw.confirmed&&raw.offers.length)throw new Error('Unbestätigter Kontakt hat Profile angeboten.');
  return hash(canonicalManifest(raw));
}
function validateReceipt(raw,c,direction,signing){
  fields(raw,['format','schema','friendshipId','channelId','fromDeviceId','toDeviceId','toPublisherKey','profiles','publisherKey','signature']);
  const outbound=direction==='out',ids=channelIds(c);
  if(raw.format!=='modharbor-friend-receipt'||raw.schema!==1||raw.friendshipId!==c.id||raw.channelId!==ids[direction]||raw.fromDeviceId!==(outbound?c.localDeviceId:c.peerDeviceId)||raw.toDeviceId!==(outbound?c.peerDeviceId:c.localDeviceId)||raw.toPublisherKey!==(outbound?c.peerKey:c.localKey)||!Array.isArray(raw.profiles)||raw.profiles.length>100)throw new Error('Profilquittung passt nicht zu diesem Freund.');
  signing.verify(raw,outbound?c.localKey:c.peerKey);
  const seen=new Set();for(const row of raw.profiles){fields(row,['groupId','revision']);if(!GROUP.test(row.groupId||'')||typeof row.revision!=='string'||row.revision.length>120||/[\x00-\x1f]/.test(row.revision)||seen.has(row.groupId))throw new Error('Ungültiger Profilstand in der Quittung.');seen.add(row.groupId);}
  return raw;
}

class Friends {
  constructor({profiles,online,signing,core,encrypt,decrypt}) {
    Object.assign(this,{profiles,online,signing,core,encrypt,decrypt});
    this.file=path.join(profiles.dataDir,'online','friends.json');this.operations=Promise.resolve();this.connections={};this.errors=new Map();
  }
  operation(fn){const job=this.operations.catch(()=>{}).then(fn);this.operations=job.catch(()=>{});return job;}
  async state() {
    await ensureNoSymlinks(this.profiles.dataDir,'online/friends.json');
    const st=await fs.lstat(this.file).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
    if(!st)return{schema:3,name:'Spieler',contacts:{},retired:[]};
    if(!st.isFile()||st.size>2*1024*1024)throw new Error('Die gespeicherte Freundesliste ist beschädigt.');
    try {
      const envelope=JSON.parse(await fs.readFile(this.file,'utf8'));
      if(envelope.schema!==3||typeof envelope.encrypted!=='string')throw Error();
      const s=JSON.parse(await this.decrypt(Buffer.from(envelope.encrypted,'base64')));
      if(s.schema!==3||!s.contacts||Array.isArray(s.contacts)||Object.keys(s.contacts).length>20||!Array.isArray(s.retired)||s.retired.length>1000||s.retired.some(id=>!GROUP.test(id)))throw Error();
      name(s.name);
      for(const [id,c] of Object.entries(s.contacts)) {
        if(!GROUP.test(id)||c.id!==id||!['owner','receiver'].includes(c.role)||!DEVICE.test(c.localDeviceId||'')||!/^[a-f0-9]{64}$/.test(c.secret||'')||!Array.isArray(c.offered)||c.offered.length>100||!Array.isArray(c.offers)||c.offers.length>100||!['pending','confirmed','removing','declining','rejected'].includes(c.status))throw Error();
        if(c.autoRequest!==undefined&&c.autoRequest!==true)throw Error();
        if(['declining','rejected'].includes(c.status)&&!c.autoRequest)throw Error();
        if(c.autoRequest){
          if(c.role==='receiver'&&requestId(c.announcement)!==c.id)throw Error();
          if(c.role==='owner'&&(typeof c.requestProof!=='string'||c.requestProof.length>4000||!c.requestProof.startsWith('MHF3.')))throw Error();
          if(c.status==='declining'&&c.role!=='owner'||c.status==='rejected'&&c.role!=='receiver')throw Error();
        }
        key(c.localKey);name(c.inviteName);for(const pid of c.offered)validId(pid);for(const o of c.offers)offer(o);
        if(c.peerDeviceId){if(!DEVICE.test(c.peerDeviceId)||c.peerDeviceId===c.localDeviceId)throw Error();key(c.peerKey);name(c.peerName);}
        else if(c.role!=='owner'||c.status!=='pending')throw Error();
        for(const field of ['outSequence','inSequence'])if(!Number.isSafeInteger(c[field])||c[field]<0)throw Error();
      }
      return s;
    } catch {throw new Error('Die Freundesliste kann mit diesem Windows-Konto nicht entschlüsselt werden. Die vorhandenen Identitäten bleiben erhalten.');}
  }
  async save(s) {
    const plain=JSON.stringify(s),encrypted=await this.encrypt(plain);
    if(!Buffer.isBuffer(encrypted)||!encrypted.length||encrypted.equals(Buffer.from(plain)))throw new Error('Freundesliste konnte nicht sicher gespeichert werden.');
    await atomicJSON(this.file,{schema:3,encrypted:encrypted.toString('base64')});
  }
  async identity(s) {
    const device=await this.core.start(),identity=(await this.signing.key(IDENTITY)).publisherKey;
    for(const c of Object.values(s.contacts))if(c.localDeviceId!==device||c.localKey!==identity)throw new Error('Die eigene Freundesidentität hat sich verändert. Verbindung angehalten.');
    return{device,key:identity};
  }
  async configure(c) {
    const ids=channelIds(c),peers=c.peerDeviceId&&!(c.role==='owner'&&c.status==='pending')?[c.peerDeviceId]:[];
    await this.core.configureFolder({id:ids.out,role:'sendonly',peerIds:peers,kind:'friend'});
    await this.core.configureFolder({id:ids.in,role:'receiveonly',peerIds:peers,kind:'friend'});
  }
  invitation(c) {
    if(c.role!=='owner'||c.status!=='pending')throw new Error('Diese Einladung wurde bereits bestätigt.');
    return encode('MHC3.',{schema:3,friendshipId:c.id,ownerDeviceId:c.localDeviceId,ownerKey:c.localKey,ownerName:c.inviteName,secret:c.secret});
  }
  returnCode(c) {
    if(c.role!=='receiver')throw new Error('Für diese Einladung gibt es keinen Rückcode.');
    const data={schema:3,friendshipId:c.id,ownerDeviceId:c.peerDeviceId,ownerKey:c.peerKey,ownerName:c.inviteName,friendDeviceId:c.localDeviceId,friendKey:c.localKey,friendName:c.returnName};
    return encode('MHF3.',{...data,mac:approvalMac(c.secret,data)});
  }
  invite(displayName) {return this.operation(async()=>{
    const s=await this.state();if(displayName!==undefined)s.name=name(displayName);
    if(Object.keys(s.contacts).length>=20)throw new Error('Die private Freundesliste ist voll. Alte Einladungen zuerst entfernen.');
    const own=await this.identity(s),id='mh-'+crypto.randomBytes(16).toString('hex');
    const c={id,role:'owner',localDeviceId:own.device,localKey:own.key,inviteName:s.name,secret:crypto.randomBytes(32).toString('hex'),status:'pending',offered:[],offers:[],inSequence:0,outSequence:0};
    // Persist before enabling transport so recovery can finish interrupted setup.
    c.needsConfigure=true;s.contacts[id]=c;await this.save(s);await this.configure(c);c.needsConfigure=false;await this.save(s);
    return{friendId:id,code:this.invitation(c),message:'Freundescode bereit. Dein Freund gibt ihn ein; seine Anfrage erscheint hier zum Annehmen oder Ablehnen.'};
  });}
  join(code,displayName) {return this.operation(()=>this.joinInternal(code,displayName,false));}
  request(code,displayName) {return this.operation(()=>this.joinInternal(code,displayName,true));}
  async joinInternal(code,displayName,automatic) {
    const d=parseCode(code,'MHC3.'),s=await this.state();if(displayName!==undefined)s.name=name(displayName);
    if(s.retired.includes(d.friendshipId))throw new Error('Diese frühere Freundschaft wurde entfernt. Bitte eine neue Einladung verwenden.');
    const own=await this.identity(s);if(own.device===d.ownerDeviceId||own.key===d.ownerKey)throw new Error('Dies ist deine eigene Einladung.');
    const existing=s.contacts[d.friendshipId];
    if(existing) {
      if(existing.role!=='receiver'||existing.peerDeviceId!==d.ownerDeviceId||existing.peerKey!==d.ownerKey||existing.secret!==d.secret||existing.inviteName!==d.ownerName||existing.status==='removing')throw new Error('Diese Freundschaftskennung ist bereits anders belegt.');
      if(automatic){
        if(existing.status==='confirmed')return{friendId:existing.id,message:'Dieser Freund ist bereits verbunden.'};
        if(existing.status!=='pending')throw new Error('Diese Anfrage wurde bereits abgelehnt. Bitte einen neuen Code verwenden.');
        if(!existing.autoRequest)throw new Error('Diese alte Verbindung wartet noch auf einen Rückcode. Bitte die alte Einladung entfernen und einen neuen Code erstellen.');
        await this.synchronizeAnnouncement(s,existing.id);
        return{friendId:existing.id,message:'Deine Freundschaftsanfrage wartet bereits auf die Entscheidung deines Freundes.'};
      }
      return{friendId:existing.id,code:this.returnCode(existing),message:'Verbindung ist bereits vorbereitet.'};
    }
    if(Object.keys(s.contacts).length>=20)throw new Error('Die private Freundesliste ist voll.');
    if(Object.values(s.contacts).some(c=>c.peerDeviceId===d.ownerDeviceId||c.peerKey===d.ownerKey))throw new Error('Dieser Freund ist bereits in deiner Liste.');
    const c={id:d.friendshipId,role:'receiver',localDeviceId:own.device,localKey:own.key,peerDeviceId:d.ownerDeviceId,peerKey:d.ownerKey,peerName:d.ownerName,inviteName:d.ownerName,returnName:s.name,secret:d.secret,status:'pending',offered:[],offers:[],inSequence:0,outSequence:0};
    if(automatic){c.autoRequest=true;c.announcement=sealRequest(c.id,c.secret,parseCode(this.returnCode(c),'MHF3.'));}
    c.needsConfigure=true;s.contacts[c.id]=c;await this.save(s);
    if(automatic)await this.synchronizeAnnouncement(s,c.id);
    await this.configure(c);c.needsConfigure=false;await this.save(s);await this.publish(s,c);
    if(automatic)return{friendId:c.id,message:'Freundschaftsanfrage wird übermittelt. Dein Freund kann sie direkt im Launcher annehmen oder ablehnen.'};
    return{friendId:c.id,code:this.returnCode(c),message:'Rückcode einmal an deinen Freund senden. Danach bleibt ihr verbunden.'};
  }
  approval(s,code) {
    const d=parseCode(code,'MHF3.'),c=s.contacts[d.friendshipId];
    if(!c||c.role!=='owner'||c.status==='removing'||d.ownerDeviceId!==c.localDeviceId||d.ownerKey!==c.localKey||d.ownerName!==c.inviteName)throw new Error('Der Rückcode gehört nicht zu deiner Einladung.');
    if(!crypto.timingSafeEqual(Buffer.from(d.mac,'hex'),Buffer.from(approvalMac(c.secret,d),'hex')))throw new Error('Der Rückcode wurde verändert oder gehört zu einer anderen Einladung.');
    if(c.peerDeviceId&&(c.peerDeviceId!==d.friendDeviceId||c.peerKey!==d.friendKey))throw new Error('Diese Einladung wurde bereits für einen anderen Freund bestätigt.');
    if(Object.values(s.contacts).some(other=>other.id!==c.id&&(other.peerDeviceId===d.friendDeviceId||other.peerKey===d.friendKey)))throw new Error('Dieser Freund ist bereits in deiner Liste.');
    return{d,c};
  }
  approve(code) {return this.operation(async()=>{const s=await this.state();return this.approveInternal(s,code);});}
  async approveInternal(s,code) {
    const {d,c}=this.approval(s,code);
    if(c.status==='declining')throw new Error('Diese Anfrage wurde bereits abgelehnt.');
    await this.identity(s);Object.assign(c,{peerDeviceId:d.friendDeviceId,peerKey:d.friendKey,peerName:d.friendName,status:'confirmed'});
    c.needsConfigure=true;await this.save(s);await this.configure(c);c.needsConfigure=false;await this.save(s);await this.publish(s,c);
    return{friendId:c.id,message:`${c.peerName} ist jetzt dauerhaft in deiner Freundesliste.`};
  }
  approveRequest(id) {return this.operation(async()=>{
    const s=await this.state(),c=s.contacts[id];
    if(!c?.autoRequest||c.role!=='owner'||!c.requestProof||!['pending','confirmed'].includes(c.status))throw new Error('Diese Freundschaftsanfrage ist nicht mehr offen.');
    return this.approveInternal(s,c.requestProof);
  });}
  rejectRequest(id) {return this.operation(async()=>{
    const s=await this.state(),c=s.contacts[id];
    if(!c?.autoRequest||c.role!=='owner'||!c.requestProof||!['pending','declining'].includes(c.status))throw new Error('Diese Freundschaftsanfrage ist nicht mehr offen.');
    this.approval(s,c.requestProof);await this.identity(s);c.status='declining';c.offered=[];c.offers=[];
    c.needsConfigure=true;await this.save(s);await this.configure(c);c.needsConfigure=false;await this.save(s);await this.publish(s,c);
    return{friendId:id,message:'Anfrage abgelehnt. Die Ablehnung wird deinem Freund zugestellt.'};
  });}
  async synchronizeAnnouncement(s,prefer) {
    const outgoing=Object.values(s.contacts).filter(c=>c.autoRequest&&c.role==='receiver'&&c.status==='pending');
    if(!outgoing.length){
      if(this.announcedFriend){await this.core.announceFriendRequest();this.announcedFriend=null;}
      return;
    }
    if(!prefer&&this.announcedFriend&&outgoing.some(c=>c.id===this.announcedFriend)&&Date.now()<this.nextAnnouncementAt)return;
    const index=outgoing.findIndex(c=>c.id===this.announcedFriend),next=outgoing.find(c=>c.id===prefer)||outgoing[(index+1)%outgoing.length];
    const changed=next.id!==this.announcedFriend;
    await this.core.announceFriendRequest(next.announcement,next.peerDeviceId,{reconnect:changed});
    this.announcedFriend=next.id;this.nextAnnouncementAt=Date.now()+15000;
  }
  async discoverRequests(s) {
    if(!Object.values(s.contacts).some(c=>c.role==='owner'&&c.status==='pending'))return;
    const pending=await this.core.friendRequests();let examined=0;
    for(const [device,entry] of Object.entries(pending)){
      const id=requestId(entry?.name),c=id&&s.contacts[id];
      if(!c||c.role!=='owner'||c.status!=='pending'||!DEVICE.test(device)||++examined>256)continue;
      let data;
      try{
        const {reply}=openRequest(entry.name,c.secret);
        const proof=encode('MHF3.',{schema:3,friendshipId:c.id,ownerDeviceId:c.localDeviceId,ownerKey:c.localKey,ownerName:c.inviteName,...reply});
        const {d}=this.approval(s,proof);if(d.friendDeviceId!==device)continue;
        if(c.requestProof&&c.requestProof!==proof)continue;
        if(!c.requestProof)data={autoRequest:true,requestProof:proof,peerDeviceId:d.friendDeviceId,peerKey:d.friendKey,peerName:d.friendName};
      }catch{/* Unauthenticated transport hints never authorize or replace a contact. */}
      if(data){Object.assign(c,data);await this.save(s);}
    }
  }
  code(id) {return this.operation(async()=>{const c=(await this.state()).contacts[id];if(!c||c.status!=='pending')throw new Error('Für diesen Kontakt ist kein Code mehr nötig.');return{code:c.role==='owner'?this.invitation(c):this.returnCode(c)};});}
  rename(displayName) {return this.operation(async()=>{const s=await this.state();s.name=name(displayName);await this.save(s);for(const c of Object.values(s.contacts))if(c.peerDeviceId&&c.status!=='removing')await this.publish(s,c);return{message:'Anzeigename gespeichert.'};});}
  async publish(s,c) {
    if(!c.peerDeviceId||c.status==='removing'||c.role==='owner'&&c.status==='pending')return;
    const all=await this.profiles.list(),offers=[];
    if(c.status==='confirmed')for(const id of c.offered) {
      const p=all.find(p=>p.id===id);if(!p?.shared||p.shared.transport!=='online'||p.subscription)continue;
      const published=await boundedManifest(p.shared.file,{verifyPublication:(raw,k)=>this.signing.verify(raw,k),expectedPublisherKey:p.shared.publisherKey});
      if(published.revision!==p.shared.revision)throw new Error('Das Profilangebot passt nicht zum gespeicherten Freigabestand.');
      offers.push(offer({id:p.id,groupId:p.shared.groupId,publisherKey:p.shared.publisherKey,gameId:published.gameId,name:published.name,gameVersion:published.gameVersion||'',loader:published.loader||'',modCount:published.mods.length,revision:published.revision}));
    }
    offers.sort((a,b)=>a.id.localeCompare(b.id));
    const base={format:'modharbor-friend-channel',schema:3,friendshipId:c.id,channelId:channelIds(c).out,fromDeviceId:c.localDeviceId,toDeviceId:c.peerDeviceId,toPublisherKey:c.peerKey,displayName:s.name,confirmed:c.status==='confirmed',offers};
    if(c.autoRequest)base.decision=c.status==='confirmed'?'accepted':c.status==='declining'?'declined':c.status==='rejected'?'declined-ack':'pending';
    const nextHash=hash(canonicalManifest(base));
    if(c.outHash===nextHash) {
      try {const local=await this.readChannel(base.channelId);this.signing.verify(local,c.localKey);if(local.sequence===c.outSequence&&hash(canonicalManifest({...base,sequence:local.sequence}))===hash(canonicalManifest(local)))return;}catch{}
    }
    if(c.outSequence>=Number.MAX_SAFE_INTEGER)throw new Error('Die Kanalfolge ist ausgeschöpft.');
    // Reserve the sequence on disk before writing a different signed body.
    c.outSequence++;await this.save(s);
    const signed=await this.signing.sign(IDENTITY,{...base,sequence:c.outSequence});
    const root=this.core.folder(base.channelId);await ensureNoSymlinks(root,'profile.modharbor.json');
    await atomicJSON(path.join(root,'profile.modharbor.json'),signed);c.outHash=nextHash;await this.save(s);await this.core.scan(base.channelId);
  }
  async readChannel(id) {
    const root=this.core.folder(id),file=await ensureNoSymlinks(root,'profile.modharbor.json');
    const handle=await fs.open(file,'r');
    try {
      const st=await handle.stat();if(!st.isFile()||st.size>MAX_CHANNEL)throw new Error('Der Freundeskanal ist ungültig oder zu groß.');
      const bytes=Buffer.alloc(MAX_CHANNEL+1);let offset=0;
      while(offset<bytes.length){const r=await handle.read(bytes,offset,bytes.length-offset,null);if(!r.bytesRead)break;offset+=r.bytesRead;}
      if(offset>MAX_CHANNEL)throw new Error('Der Freundeskanal ist zu groß.');
      return JSON.parse(bytes.subarray(0,offset).toString('utf8'));
    } finally {await handle.close();}
  }
  async readReceipt(c,direction='in'){
    const root=this.core.folder(channelIds(c)[direction]),file=await ensureNoSymlinks(root,'receipt.modharbor.json');
    const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_RECEIPT)throw new Error('Profilquittung ist ungültig oder zu groß.');
    return validateReceipt(JSON.parse(await fs.readFile(file,'utf8')),c,direction,this.signing);
  }
  async publishReceipt(c){
    if(c.role!=='receiver'||c.status!=='confirmed'||!c.peerDeviceId)return;
    const profiles=(await this.profiles.list()).filter(p=>p.subscription?.friendId===c.id&&p.subscription.groupId).slice(0,100).map(p=>({groupId:p.subscription.groupId,revision:String(p.subscription.revision||'')})).sort((a,b)=>a.groupId.localeCompare(b.groupId));
    const base={format:'modharbor-friend-receipt',schema:1,friendshipId:c.id,channelId:channelIds(c).out,fromDeviceId:c.localDeviceId,toDeviceId:c.peerDeviceId,toPublisherKey:c.peerKey,profiles};
    try{const prior=await this.readReceipt(c,'out'),{publisherKey,signature,...body}=prior;if(hash(canonicalManifest(body))===hash(canonicalManifest(base)))return;}catch{}
    const signed=await this.signing.sign(IDENTITY,base),root=this.core.folder(base.channelId);await ensureNoSymlinks(root,'receipt.modharbor.json');await atomicJSON(path.join(root,'receipt.modharbor.json'),signed);await this.core.scan(base.channelId);
  }
  tick() {return this.operation(()=>this.tickInternal());}
  async tickInternal() {
    const s=await this.state();if(!Object.keys(s.contacts).length){await this.synchronizeAnnouncement(s);return;}
    await this.identity(s);await this.synchronizeAnnouncement(s);await this.discoverRequests(s);this.connections=await this.core.connections();
    for(const c of Object.values(s.contacts)) {
      if(c.status==='removing'){try{await this.removeInternal(s,c);}catch(e){this.errors.set(c.id,e.message);}continue;}
      if(c.needsConfigure){try{await this.configure(c);c.needsConfigure=false;await this.save(s);}catch(e){this.errors.set(c.id,e.message);continue;}}
      if(c.role==='owner'&&c.status==='pending')continue;
      if(!c.peerDeviceId)continue;
      try {
        const raw=await this.readChannel(channelIds(c).in),digest=validateChannel(raw,c,c.localDeviceId,c.localKey,this.signing);
        if(raw.sequence<c.inSequence||(raw.sequence===c.inSequence&&c.inHash!==digest))throw new Error('Ein älterer oder widersprüchlicher Freundesstand wurde abgewiesen.');
        if(raw.sequence>c.inSequence) {
          c.inSequence=raw.sequence;c.inHash=digest;c.peerName=raw.displayName;
          if(c.autoRequest&&c.role==='receiver'&&c.status==='pending'&&raw.decision==='declined')c.status='rejected';
          if(c.autoRequest&&c.role==='owner'&&c.status==='declining'&&raw.decision==='declined-ack'){await this.removeInternal(s,c);continue;}
          if(raw.confirmed&&c.status==='pending'&&c.role==='receiver')c.status='confirmed';
          c.offers=raw.confirmed?raw.offers.map(offer):[];await this.save(s);
        }
        this.errors.delete(c.id);
      } catch(e) {if(e.code!=='ENOENT')this.errors.set(c.id,e.message);}
      try{await this.publish(s,c);await this.publishReceipt(c);}catch(e){this.errors.set(c.id,e.message);}
    }
    await this.synchronizeAnnouncement(s);
  }
  restore() {return this.operation(async()=>{const s=await this.state();if(!Object.keys(s.contacts).length)return;await this.identity(s);await this.synchronizeAnnouncement(s);for(const c of Object.values(s.contacts))if(c.status!=='removing'){await this.configure(c);c.needsConfigure=false;}await this.save(s);await this.tickInternal();});}
  share(profileId,friendIds) {return this.operation(async()=>{
    const s=await this.state();validId(profileId);
    if(!Array.isArray(friendIds)||!friendIds.length||friendIds.length>20||new Set(friendIds).size!==friendIds.length)throw new Error('Bitte mindestens einen bestätigten Freund auswählen.');
    const contacts=friendIds.map(id=>{const c=s.contacts[id];if(!c||c.status!=='confirmed')throw new Error('Dieser Freund wurde noch nicht bestätigt.');if(c.offered.length>=100&&!c.offered.includes(profileId))throw new Error('Zu viele Profilangebote für diesen Freund.');return c;});
    await this.identity(s);await this.online.share(profileId);
    for(const c of contacts) {
      await this.online.grantVerifiedPeer(profileId,c.peerDeviceId);
      if(!c.offered.includes(profileId))c.offered.push(profileId);
      await this.save(s);await this.publish(s,c);
    }
    return{message:`Profil an ${contacts.length} Freund${contacts.length===1?'':'e'} gesendet. Es erscheint dort zur Annahme.`};
  });}
  accept(friendId,offerId) {return this.operation(async()=>{
    const s=await this.state(),c=s.contacts[friendId];
    if(!c||c.status!=='confirmed')throw new Error('Die Freundschaft wurde noch nicht bestätigt.');
    const selected=c.offers.find(o=>o.id===offerId);if(!selected)throw new Error('Dieses Profil wird von deinem Freund nicht mehr angeboten.');
    offer(selected);assertInstallable(selected.gameId);await this.identity(s);
    return this.online.joinVerifiedOffer(selected,c.id,c.peerDeviceId);
  });}
  remove(id) {return this.operation(async()=>{const s=await this.state(),c=s.contacts[id];if(!c)throw new Error('Freund nicht gefunden.');c.status='removing';await this.save(s);await this.removeInternal(s,c);await this.synchronizeAnnouncement(s);return{message:'Freund entfernt. Bereits erhaltene Mods bleiben bestehen; weitere Updates sind beendet.'};});}
  async removeInternal(s,c) {
    for(const p of await this.profiles.list()) {
      if(c.peerDeviceId&&p.shared?.transport==='online')await this.online.removeFriend(p.id,c.peerDeviceId);
      if(p.subscription?.friendId===c.id) {
        await this.online.detach(p.id);
        await this.profiles.update(p.id,{autoSync:false,subscription:{...p.subscription,friendRemoved:true}});
      }
    }
    for(const id of Object.values(channelIds(c)))await this.core.removeFolder(id,{kind:'friend'});
    delete s.contacts[c.id];s.retired=[...new Set([...s.retired,c.id])].slice(-1000);await this.save(s);this.errors.delete(c.id);
  }
  async status() {
    const s=await this.state(),profiles=await this.profiles.list();
    const contacts=await Promise.all(Object.values(s.contacts).map(async c=>{
      const receipt=c.role==='owner'&&c.status==='confirmed'?await this.readReceipt(c).catch(()=>null):null;
      const profileStates=c.role==='owner'?c.offered.map(id=>profiles.find(p=>p.id===id)).filter(p=>p?.shared?.transport==='online').map(p=>{const installed=receipt?.profiles.find(row=>row.groupId===p.shared.groupId)?.revision||'';return{profileId:p.id,name:p.name,currentRevision:p.shared.revision||'',installedRevision:installed,status:!installed?'unknown':installed===p.shared.revision?'current':'behind'};}):[];
      return{id:c.id,name:c.peerName||'Freundescode bereit',role:c.role,status:c.status,requestType:c.autoRequest?(c.status==='pending'?(c.role==='owner'?'incoming':'outgoing'):c.status==='declining'?'declining':c.status==='rejected'?'rejected':null):null,connected:!!this.connections[c.peerDeviceId]?.connected,error:this.errors.get(c.id)||'',offeredProfileIds:[...c.offered],profileStates,offers:c.offers.map(o=>({...o,gameName:registry.get(o.gameId)?.name||supportedDefinition(o.gameId)?.name||o.gameId,profileId:profiles.find(p=>!p.subscription?.friendRemoved&&p.subscription?.groupId===o.groupId&&p.subscription?.publisherKey===o.publisherKey&&p.subscription?.ownerDeviceId===c.peerDeviceId)?.id||null}))};}));
    return{name:s.name,contacts};
  }
}

module.exports={Friends,parseCode,approvalMac,channelIds,validateChannel,offer,IDENTITY};
