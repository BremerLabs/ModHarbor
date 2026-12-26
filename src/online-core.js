'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { ensureNoSymlinks } = require('./safety');
const { writeAtomic } = require('./installer');
const { atomicJSON, readJSON } = require('./files');
const release = require('./transport-binary.json');
const execFileAsync = promisify(execFile);
const RELAYS = 'dynamic+https://relays.syncthing.net/endpoint';
const DEVICE = /^[A-Z2-7]{7}(?:-[A-Z2-7]{7}){7}$/;
const GROUP = /^mh-[a-f0-9]{32}$/;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const xmlEscape = value => String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const xmlUnescape = value => value.replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');

function prepareConfig(xml, { fresh, channels, network = {}, deviceId }) {
  if (typeof xml !== 'string' || xml.length > 4 * 1024 * 1024 || !xml.includes('<configuration ')) throw new Error('Ungültige interne Verbindungskonfiguration.');
  const position = xml.indexOf('<defaults>');
  if (position < 0) throw new Error('Interne Verbindungskonfiguration ist unvollständig.');
  let top = xml.slice(0, position), defaults = xml.slice(position);
  if (fresh) top = top.replace(/<folder\b[\s\S]*?<\/folder>/g,'');
  for (const match of top.matchAll(/<folder\b([^>]+)>/g)) {
    const id = match[1].match(/\bid="([^"]*)"/)?.[1], folder = match[1].match(/\bpath="([^"]*)"/)?.[1];
    if (!GROUP.test(id || '') || !folder || path.resolve(xmlUnescape(folder)) !== path.join(channels, id)) throw new Error('Interne Verbindung enthält einen fremden Ordner. Start wurde angehalten.');
  }
  // Do not broadcast the Windows account or machine name in peer discovery.
  if(deviceId!==undefined&&!DEVICE.test(deviceId))throw new Error('Ungültige eigene Verbindungsidentität.');
  const ownName=deviceId?new RegExp('(<device\\b(?=[^>]*\\bid="'+deviceId+'")[^>]*\\bname=")[^"]*(")'):/(<device\b[^>]*\bname=")[^"]*(")/;
  top = top.replace(ownName, '$1ModHarbor$2');
  const set = (name, value) => {
    const re = new RegExp(`<${name}>[\\s\\S]*?<\\/${name}>`);
    if (!re.test(top)) throw new Error('Die mitgelieferte Verbindungsversion hat ein unerwartetes Konfigurationsformat.');
    top = top.replace(re, `<${name}>${xmlEscape(value)}</${name}>`);
  };
  const listeners = network.listenAddresses || [RELAYS];
  top = top.replace(/<listenAddress>[\s\S]*?<\/listenAddress>/g,'');
  top = top.replace('<options>', '<options>' + listeners.map(value => `<listenAddress>${xmlEscape(value)}</listenAddress>`).join(''));
  for (const [name,value] of Object.entries({ globalAnnounceEnabled: network.globalAnnounceEnabled ?? true, localAnnounceEnabled:false, natEnabled:false, relaysEnabled:network.relaysEnabled ?? true, startBrowser:false, announceLANAddresses:false, urAccepted:-1, autoUpgradeIntervalH:0, upgradeToPreReleases:false, crashReportingEnabled:false, auditEnabled:false })) set(name,value);
  // Retain bounded Hello hints from peers already admitted by an older profile
  // share. Display names in the product still come from signed friend channels.
  if(top.includes('<overwriteRemoteDeviceNamesOnConnect>'))set('overwriteRemoteDeviceNamesOnConnect',true);
  else top=top.replace('<options>','<options><overwriteRemoteDeviceNamesOnConnect>true</overwriteRemoteDeviceNamesOnConnect>');
  return top + defaults;
}
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve,reject) => { server.once('error',reject); server.listen(0,'127.0.0.1',resolve); });
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve)); return port;
}

class OnlineCore {
  constructor({ dataDir, resourcesPath, packaged = false, binaryPath, expectedHash, network, onError = () => {} }) {
    if (!path.isAbsolute(dataDir || '')) throw new Error('Absoluter App-Datenordner fehlt.');
    this.dataDir = dataDir;
    this.home = path.join(dataDir,'online','core'); this.channels = path.join(dataDir,'online','channels');
    this.binary = binaryPath || (packaged ? path.join(resourcesPath,'sync-core',release.windows.file) : path.join(__dirname,'..','vendor','syncthing',release.windows.file));
    this.hash = expectedHash || release.windows.sha256;
    this.network = network; this.onError = onError; this.child = null; this.starting = null; this.queue = Promise.resolve(); this.stopping = false;
  }
  folder(id) { if (!GROUP.test(id || '')) throw new Error('Ungültige Online-Gruppenkennung.'); return path.join(this.channels,id); }
  change(fn) { const job = this.queue.catch(()=>{}).then(fn); this.queue = job.catch(()=>{}); return job; }
  async start() {
    if (this.stopping) throw new Error('Internetverbindung wird beendet.');
    if (this.starting) return this.starting;
    if (this.child && this.child.exitCode === null && this.deviceId) return this.deviceId;
    this.starting = this.startInternal();
    try { return await this.starting; } finally { this.starting = null; }
  }
  async startInternal() {
    const stat = await fs.lstat(this.binary).catch(()=>null);
    if (!stat?.isFile() || stat.isSymbolicLink() || stat.size > 128 * 1024 * 1024 || crypto.createHash('sha256').update(await fs.readFile(this.binary)).digest('hex') !== this.hash) throw new Error('Die mitgelieferte Internetkomponente fehlt oder ist beschädigt. Bitte die vollständige ModHarbor-EXE verwenden.');
    await ensureNoSymlinks(this.dataDir,'online/core'); await fs.mkdir(this.home,{recursive:true,mode:0o700});
    await ensureNoSymlinks(this.dataDir,'online/channels'); await fs.mkdir(this.channels,{recursive:true,mode:0o700});
    const configFile = path.join(this.home,'config.xml');
    const existing = await fs.lstat(configFile).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
    if (existing?.isSymbolicLink() || existing && !existing.isFile()) throw new Error('Unsichere interne Verbindungskonfiguration.');
    const fresh = !existing;
    if (fresh) {
      try { await execFileAsync(this.binary,['generate','--home='+this.home,'--no-port-probing'], { windowsHide:true, timeout:20000, maxBuffer:256*1024, env:{...process.env,STNODEFAULTFOLDER:'1'} }); }
      catch { throw new Error('Internetidentität konnte nicht angelegt werden. Bitte erneut versuchen.'); }
    }
    let source = await fs.readFile(configFile,'utf8');
    this.apiKey = source.match(/<apikey>([A-Za-z0-9_-]{20,128})<\/apikey>/)?.[1];
    if (!this.apiKey) throw new Error('Interner Verbindungsschlüssel fehlt. Die vorhandene Identität bleibt erhalten.');
    let expected;
    try { expected=(await execFileAsync(this.binary,['device-id','--home='+this.home],{windowsHide:true,timeout:10000,maxBuffer:64*1024})).stdout.trim(); }
    catch { throw new Error('Gespeicherte Internetidentität konnte nicht gelesen werden. Die vorhandenen Schlüssel bleiben erhalten.'); }
    if(!DEVICE.test(expected))throw new Error('Gespeicherte Internetidentität ist ungültig. Die vorhandenen Schlüssel bleiben erhalten.');
    // After an abnormal exit, request authenticated shutdown of the previous
    // private API and check its identity. Never kill an arbitrary stored PID.
    const runtimeFile=await ensureNoSymlinks(this.home,'launcher-runtime.json');
    const runtimeStat=await fs.lstat(runtimeFile).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
    if(runtimeStat&&(!runtimeStat.isFile()||runtimeStat.size>2048))throw new Error('Interner Verbindungsstatus ist beschädigt.');
    const previous=runtimeStat?await readJSON(runtimeFile,null):null;
    if(previous&&Number.isInteger(previous.port)&&previous.port>0&&previous.port<65536){
      this.port=previous.port;
      let old=null;try{old=await this.api('GET','/rest/system/status',undefined,1000);}catch{}
      if(old && old.myID!==expected)throw new Error('Eine fremde Instanz belegt den internen Anschluss.');
      const knownPid=Number.isInteger(previous.pid)&&previous.pid>0?previous.pid:null;
      const alive=()=>{if(!knownPid)return false;try{process.kill(knownPid,0);return true;}catch(e){return e.code!=='ESRCH';}};
      // A persisted PID is only a wait hint after the private API authenticated
      // the old identity. Following a reboot that PID may belong to another app.
      if(old){
        // Shutdown may close HTTP before sending its response. Still wait for
        // database cleanup. Signal 0 only probes existence; a stored PID is
        // never terminated. A reused PID can cause only a bounded wait/error.
        if(old)await this.api('POST','/rest/system/shutdown',undefined,1500).catch(()=>{});
        const until=Date.now()+15000;let closed=false;
        while(Date.now()<until){
          if(knownPid){if(!alive()){closed=true;break;}}
          else{try{await this.api('GET','/rest/system/status',undefined,500);}catch{closed=true;break;}}
          await pause(150);
        }
        if(!closed)throw new Error('Die vorherige Internetkomponente wird noch beendet. Bitte erneut versuchen.');
        if(!knownPid)await pause(2000);source=await fs.readFile(configFile,'utf8');
      }
    }
    const xml = prepareConfig(source,{fresh,channels:this.channels,network:this.network,deviceId:expected});
    await writeAtomic(configFile,xml);
    this.port = await freePort(); this.deviceId = null;
    await atomicJSON(runtimeFile,{port:this.port});
    const child = spawn(this.binary,['serve','--home='+this.home,'--gui-address=http://127.0.0.1:'+this.port,'--no-browser','--no-restart','--no-upgrade','--no-port-probing'], { windowsHide:true, shell:false, stdio:'ignore', env:{...process.env,STNODEFAULTFOLDER:'1'} });
    this.child = child; let spawnError = false;
    this.exited = new Promise(resolve => { child.once('error',()=>{spawnError=true;resolve();}); child.once('exit',()=>{ if (this.child===child) { this.deviceId=null; if (!this.stopping) this.onError('Die Internetverbindung wurde beendet. Sie wird beim nächsten Versuch erneut gestartet.'); } resolve(); }); });
    try {
      if(child.pid)await atomicJSON(runtimeFile,{port:this.port,pid:child.pid});
      const end = Date.now()+20000;
      while (Date.now()<end) {
        if (spawnError || child.exitCode !== null) throw new Error('Internetkomponente konnte nicht gestartet werden.');
        let status;try {status=await this.api('GET','/rest/system/status',undefined,1200);}catch{}
        if(status?.myID===expected){this.deviceId=status.myID;await this.recoverRequestConnection();return status.myID;}
        await pause(200);
      }
      throw new Error('Die interne Internetverbindung antwortet nicht rechtzeitig. Bitte erneut versuchen.');
    } catch (error) { child.kill(); await this.exited; if (this.child===child) this.child=null; throw error; }
  }
  async api(method, route, body, timeout=10000) {
    if (!this.port || !this.apiKey || !/^\/rest\/[A-Za-z0-9_/?=&.%-]+$/.test(route)) throw new Error('Interne Internetverbindung ist noch nicht bereit.');
    const bytes = body === undefined ? null : Buffer.from(JSON.stringify(body));
    return new Promise((resolve,reject)=>{
      const request = http.request({hostname:'127.0.0.1',port:this.port,path:route,method,headers:{'X-API-Key':this.apiKey,...(bytes?{'Content-Type':'application/json','Content-Length':bytes.length}:{})}},response=>{
        let count=0; const chunks=[];
        response.on('data',chunk=>{count+=chunk.length;if(count>8*1024*1024){response.destroy();reject(new Error('Interne Verbindungsantwort ist zu groß.'));}else chunks.push(chunk);});
        response.on('end',()=>{if(response.statusCode<200||response.statusCode>=300){reject(new Error(`Interne Verbindungsanfrage fehlgeschlagen (HTTP ${response.statusCode}).`));return;}const raw=Buffer.concat(chunks).toString();try{resolve(raw?JSON.parse(raw):null);}catch{reject(new Error('Interne Verbindung antwortet ungültig.'));}});
        response.on('error',()=>reject(new Error('Interne Verbindungsantwort unterbrochen.')));
      });
      request.setTimeout(timeout,()=>request.destroy()); request.on('error',()=>reject(new Error('Interne Internetverbindung nicht erreichbar.'))); request.end(bytes);
    });
  }
  async configureFolder({ id, role, peerIds=[], kind='profile' }) {
    this.folder(id); if (!['profile','friend'].includes(kind) || !['sendonly','receiveonly'].includes(role) || peerIds.length>20 || peerIds.some(id=>!DEVICE.test(id))) throw new Error('Ungültige Gruppenverbindung.');
    await this.start();
    return this.change(async()=>{
      const root = this.folder(id); await ensureNoSymlinks(this.channels,id); await fs.mkdir(root,{recursive:true,mode:0o700});
      // A whitelist, not a generic shared PC folder. Written before enabling peers.
       await writeAtomic(path.join(root,'.stignore'),kind==='friend'?'!/profile.modharbor.json\n!/receipt.modharbor.json\n**\n':'!/profile.modharbor.json\n**\n');
      const config = await this.api('GET','/rest/config');
      for (const peer of peerIds) if (!config.devices.some(d=>d.deviceID===peer)) config.devices.push({...config.defaults.device,deviceID:peer,name:'ModHarbor Freund',addresses:['dynamic'],introducer:false,autoAcceptFolders:false,paused:false});
      const old = config.folders.find(f=>f.id===id);
      const label = kind==='friend' ? 'ModHarbor Freundschaft' : 'ModHarbor Profil';
      if (old && old.label!==label) throw new Error('Die interne Ordnerkennung wird bereits für eine andere Verbindung verwendet.');
      if (old && path.resolve(old.path)!==root) throw new Error('Der Gruppenpfad wurde verändert. Verbindung angehalten.');
      const devices=[this.deviceId,...peerIds.filter(p=>p!==this.deviceId)].map(deviceID=>({deviceID}));
      const folder = {...config.defaults.folder,...old,id,label,path:root,type:role,devices,paused:false,rescanIntervalS:10,fsWatcherEnabled:true,fsWatcherDelayS:1,ignorePerms:true,ignoreDelete:false,maxConflicts:0,autoAcceptFolders:false};
      config.folders=config.folders.filter(f=>f.id!==id); config.folders.push(folder);
      const used=new Set(config.folders.flatMap(f=>f.devices.map(d=>d.deviceID)));config.devices=config.devices.filter(d=>d.deviceID===this.deviceId||used.has(d.deviceID));
      await this.api('PUT','/rest/config',config); return root;
    });
  }
  async allowArchives(id,names) {
    this.folder(id);
    if(!Array.isArray(names)||names.length>64||new Set(names).size!==names.length||names.some(n=>!/^mod-[a-f0-9]{64}\.(zip|jar|rar|7z)$/.test(n)))throw new Error('Ungültige interne Archivfreigabe.');
    await this.start();
    return this.change(async()=>{
      const config=await this.api('GET','/rest/config'),folder=config.folders.find(f=>f.id===id);
      if(!folder||folder.label!=='ModHarbor Profil'||!['sendonly','receiveonly'].includes(folder.type)||path.resolve(folder.path)!==this.folder(id))throw new Error('Kein verifizierter privater Profilkanal für Modarchive.');
      await ensureNoSymlinks(this.channels,id+'/.stignore');
      const file=path.join(folder.path,'.stignore'),text='!/profile.modharbor.json\n'+[...names].sort().map(n=>'!/'+n+'\n').join('')+'**\n';
      const previous=await fs.readFile(file,'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;});
      if(previous!==text){await writeAtomic(file,text);await this.api('POST','/rest/db/scan?folder='+encodeURIComponent(id));}
      return folder.path;
    });
  }
  async removeFolder(id, {kind='profile'}={}) {
    if(!['profile','friend'].includes(kind))throw new Error('Ungültige Verbindungsart.');
    this.folder(id); await this.start();
    return this.change(async()=>{const config=await this.api('GET','/rest/config'),old=config.folders.find(f=>f.id===id),label=kind==='friend'?'ModHarbor Freundschaft':'ModHarbor Profil';if(old&&old.label!==label)return false;config.folders=config.folders.filter(f=>f.id!==id);const used=new Set(config.folders.flatMap(f=>f.devices.map(d=>d.deviceID)));config.devices=config.devices.filter(d=>d.deviceID===this.deviceId||used.has(d.deviceID));await this.api('PUT','/rest/config',config);return true;});
  }
  async scan(id) { this.folder(id); if(this.child&&this.deviceId) await this.api('POST','/rest/db/scan?folder='+encodeURIComponent(id)); }
  async friendRequests() {
    if(!this.child||!this.deviceId)return{};
    const pending=await this.api('GET','/rest/cluster/pending/devices');
    if(!pending||typeof pending!=='object'||Array.isArray(pending))throw new Error('Ungültige interne Anfragenliste.');
    const config=await this.api('GET','/rest/config');
    for(const device of config.devices||[])if(device.deviceID!==this.deviceId&&typeof device.name==='string'&&device.name.startsWith('MHFR4.'))pending[device.deviceID]={name:device.name};
    return pending;
  }
  async announceFriendRequest(packet='',peerId=null,{reconnect=false}={}) {
    if(typeof packet!=='string'||packet.length>1024||(packet&&!/^MHFR4\.[a-f0-9]{32}\.[A-Za-z0-9_-]+$/.test(packet))||(peerId!==null&&!DEVICE.test(peerId)))throw new Error('Ungültige interne Freundschaftsanfrage.');
    await this.start();
    if(peerId===this.deviceId)throw new Error('Eine Anfrage darf die eigene Verbindung nicht unterbrechen.');
    return this.change(async()=>{
      await this.recoverRequestConnection();
      const config=await this.api('GET','/rest/config'),own=config.devices.find(d=>d.deviceID===this.deviceId);
      if(!own)throw new Error('Die eigene Verbindungsidentität fehlt.');
      const value=packet||'ModHarbor',peer=peerId&&config.devices.find(d=>d.deviceID===peerId);
      const reset=!!(reconnect&&peer);
      if(own.name===value&&!reset)return false;
      own.name=value;
      if(reset){
        const file=await ensureNoSymlinks(this.dataDir,'online/core/request-reconnect.json');
        await atomicJSON(file,{schema:1,deviceId:this.deviceId,peerId});peer.paused=true;
        try{await this.api('PUT','/rest/config',config);}finally{await this.recoverRequestConnection();}
      }else await this.api('PUT','/rest/config',config);
      return true;
    });
  }
  async recoverRequestConnection() {
    const file=await ensureNoSymlinks(this.dataDir,'online/core/request-reconnect.json');
    const st=await fs.lstat(file).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));if(!st)return;
    if(!st.isFile()||st.size>1024)throw new Error('Der gespeicherte Anfrage-Verbindungsstatus ist beschädigt.');
    const pending=await readJSON(file,null);
    if(pending?.schema!==1||pending.deviceId!==this.deviceId||!DEVICE.test(pending.peerId||'')||pending.peerId===this.deviceId)throw new Error('Der Anfrage-Verbindungsstatus passt nicht zur eigenen Identität.');
    const config=await this.api('GET','/rest/config'),peer=config.devices.find(d=>d.deviceID===pending.peerId);
    if(peer?.paused){peer.paused=false;await this.api('PUT','/rest/config',config);}
    await fs.rm(file);
  }
  async connections() { if(!this.child||!this.deviceId)return{};return (await this.api('GET','/rest/system/connections')).connections||{}; }
  async stop() {
    if(this.starting)await this.starting.catch(()=>{}); if(!this.child)return;
    this.stopping=true;const child=this.child;
    try{await this.api('POST','/rest/system/shutdown',undefined,1500).catch(()=>{});await Promise.race([this.exited,pause(15000)]);if(child.exitCode===null && child.signalCode===null){child.kill();await Promise.race([this.exited,pause(1500)]);}}
    finally{await fs.rm(path.join(this.home,'launcher-runtime.json'),{force:true}).catch(()=>{});this.child=null;this.deviceId=null;this.apiKey=null;this.port=null;this.stopping=false;}
  }
}
module.exports={OnlineCore,prepareConfig,RELAYS,DEVICE,GROUP};
