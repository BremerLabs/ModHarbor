'use strict';
const fs=require('node:fs/promises');
const {constants}=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {createGunzip}=require('node:zlib');
const {setImmediate:yieldIO}=require('node:timers/promises');
const MiB=1024**2;
const limits={files:512,fileBytes:64*MiB,totalBytes:128*MiB,directoryEntries:30000,lineChars:1024*1024,lines:1000000,totalLines:2000000,groups:10000};
const hash=s=>crypto.createHash('sha256').update(s).digest('hex').slice(0,20);
const hidden='[privat entfernt]';
const secrets=/(?:password|passwd|passphrase|api[ _-]?key|api[ _-]?secret|auth(?:orization|entication|key)|access[ _-]?token|refresh[ _-]?token|id[ _-]?token|client[ _-]?secret|private[ _-]?key|credentials?|session(?:id|key)|secret|cookie|bearer\s|(?:^|[\s"',?&_.-])(?:token|secret|key|auth|session|pwd)["']?\s*[:=]|(?:--|[?&])(?:token|session|key)\b|-----BEGIN .*PRIVATE KEY|eyJ[a-zA-Z0-9_-]{10,}\.)/i;
const personal=/(?:\[CHAT\]|<[^<>]{1,32}> (?:joined|left)|(?:joined|left) the game|logged in with entity id|Setting user|(?:user[ _.-]?name|player[ _.-]?name|user\.home|profile name|real name|displayname|gamertag|xuid|account|clientid|session id|server address|server ip|server name|hostname|computername|level name|world name|player count|players?:|player list|uuid of player|user id|multiplayer server|server brand|server location|connecting to|connected to|game profile|gameprofile|serverboundchat|chat message|whispers to|sent command|playerentity\[|player\[|serverplayer\[|localplayer\[|--uuid|--user|--gameDir|--assetsDir|launch arguments|launchwrapper|running with args|program arguments|command line:|jvm_args:|java_command:|java_class_path|jvm flags:|java\.class\.path|sun\.java\.command|environment variables:|system properties:|VM Arguments:))/i;
function redact(value){
 const line=String(value).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'');
 if(/(?:\b(?:computer|machine|user)(?:\s*name)?\s*:|\b(?:join|login)\s+(?:request|succeeded|accepted|failed)\s*:|[?&](?:name|user(?:name|id)?|player(?:name|id)?)=|\b(?:userId|platformUserId|productUserId)\s*[:=])/i.test(line))return hidden;
 if(/(?:EpicAccountId|EpicUserId|LoginId|LogOnlineIdentity|SteamID|UniqueNetId|AuthTicket|LogEOS|LogOnlineSession|CommandLine:|LogChat:|PlayerName|\b7656119\d{10}\b)/i.test(line))return hidden;
 if(/(?:token|password|secret|apikey|sessionid)\s*[=:]|^#?\s*Host\s*:|loginWithXbox|XboxLive|XSTS|[\\/]saves[\\/]/i.test(line))return hidden;
 if(/(?:^|\]\s*:?\s*)(?:\[[^\]]{1,40}\]\s*)?<[^<>]{1,64}>\s|issued (?:server )?command|(?:^|\s)\/(?:login|register|msg|tell|w|changepassword)\b|(?:^|\s)\S{1,40} (?:lost connection|disconnected|joined the game|left the game)|\b(?:chat|whisper|private message)\s*[:>]/i.test(line))return hidden;
 if(secrets.test(line)||personal.test(line)||/^\s*(?:user|player|ip|hostName|server|owner|name)\s*[=:]/i.test(line))return hidden;
 if(/(?:^\s*|[\s"',{])(?:user|player|owner|name|email|profile|host|ip|address|login|server|uuid|xboxid|xboxuserid|path|proxy|session|token|key|passwd|password)["']?\s*[:=]\s*["']?[^:\s]/i.test(line)&&!/(?:Processor Name|Graphics card \d+ name|OS Name|GPU name):/i.test(line))return hidden;
 return line.replace(/(?:https?|ftp|wss?):\/\/[^\s"'<>]+/gi,'[URL]')
   .replace(/(\d\d:\d\d:\d\d\.\d+: )[a-z0-9+/]{8,}={0,2}:/gi,'$1Kennung:')
   .replace(/[a-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+[^\\/\r\n"<>]+/gi,'%USERPROFILE%')
   .replace(/(?:\/(?:home|Users|mnt\/[a-z]\/Users)\/|\\Users\\)[^\\/\r\n"<>]+/gi,'~')
   .replace(/\\\\[^\\\s]+\\[^\s]+/g,'[Netzpfad]')
   .replace(/[^\s@,;<>"]{1,100}@[a-z\d.-]+\.[a-z]{2,}/gi,'[E-Mail]')
   .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g,'[IP]')
   .replace(/(^|[\s/=(@])(?:[a-z\d-]{1,63}\.){1,16}(?!(?:java|kt|scala|groovy|cs|cpp|js|rs|py|c|h):)[a-z]{2,20}:\d{2,5}\b/gi,'$1[Host]')
   .replace(/(?:^|[\s[(])(?:[a-f\d]{0,4}:){2,7}[a-f\d]{0,4}(?=[\]\s)]|$)/gi,m=>/^\D?\d\d:\d\d:\d\d$/.test(m)?m:' [IP]')
   .replace(/\b[a-f\d]{8}-?[a-f\d]{4}-?[a-f\d]{4}-?[a-f\d]{4}-?[a-f\d]{12}\b/gi,'[Kennung]')
   .replace(/\b(?:MH1|MH2|MHF2|MHC3|MHF3)\.[a-z\d_-]+/gi,hidden)
   .replace(/\b(?:ghp_|github_pat_|sk-|AKIA|xox[baprs]-)[a-z\d_-]{12,}/gi,hidden);
}
async function sanitize(raw,launcher=false,maxLines=limits.lines){
 const chunks=[],rows=[],newline=/\r\n|\n|\r/g;
 let block='',masked=0,offset=0,partial=false,lineCount=0;
 for(let i=0;offset<=raw.length;i++){
   if(i>=maxLines){partial=true;break;}
   lineCount++;
   if(i&&i%4000===0)await yieldIO();
   const boundary=newline.exec(raw);
   const s=raw.slice(offset,boundary?.index??raw.length);
   offset=boundary?newline.lastIndex:raw.length+1;
   const long=s.length>limits.lineChars;
   if(long)partial=true;
   if(/-----BEGIN .*PRIVATE KEY/.test(s))block='key';
   if(!block&&/^\s*(?:Environment Variables|System Properties|VM Arguments)\s*:/i.test(s))block='env';
   if(!block&&/(?:^|[\s{"',])(?:--)?(?:username|user|access[ _-]?token|refresh[ _-]?token|uuid|clientId|xuid|session|password|token|key|passwd|secret|authorization|api[ _-]?key|cookie|client[ _-]?secret)["']?\s*[:=]?\s*$/i.test(s))block='argument';
   if(block==='env'&&(/^\s*-{5}/.test(s)||/^(?:OS|CPU|Memory|Time|Current thread|Native frames|Java frames|Dynamic libraries|Heap|VM state):/.test(s)))block='';
   let safe=block||long?hidden:redact(s);
   if(block==='value'&&s.trim())block='';
   else if(block==='argument')block='value';
   if(block==='key'&&/-----END .*PRIVATE KEY/.test(s))block='';
   // Launcher logs can contain account payloads, telemetry and multi-line options.
   if(launcher&&safe.trim()&&!/\b(?:error|exception|warning|warn|fatal|crash|failed|exit code|exited|starting minecraft|minecraft version|PID)\b|^\s*(?:at |Caused by:|Suppressed:)/i.test(s))safe=hidden;
   if(safe!==s)masked++;
   rows.push(safe);
   if(rows.length===4000){chunks.push(rows.join('\n'));rows.length=0;}
 }
 if(rows.length)chunks.push(rows.join('\n'));
 return {text:chunks.join('\n'),masked,partial,lineCount};
}
async function checked(file,allowMissing=false){
 if(!file||!path.isAbsolute(file)||/^\\\\/.test(file))throw Error('Unsicherer Dateipfad.');
 const absolute=path.resolve(file),root=path.parse(absolute).root;
 let current=root,st;
 for(const part of absolute.slice(root.length).split(path.sep).filter(Boolean)){
   current=path.join(current,part);
   try{st=await fs.lstat(current);}catch(e){if(allowMissing&&e.code==='ENOENT')return null;throw e;}
   if(st.isSymbolicLink())throw Error('Verknüpfungen werden ausgelassen.');
 }
 return st||await fs.lstat(root);
}
async function openRegular(file){
 const stat=await checked(file);
 if(!stat.isFile()||stat.nlink>1)throw Error('Keine eindeutige reguläre Datei.');
 const h=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
 try{
   const active=await h.stat();
   if(!active.isFile()||active.dev!==stat.dev||active.ino!==stat.ino||active.nlink>1)throw Error('Datei wurde gewechselt.');
   return h;
 }catch(e){await h.close();throw e;}
}
const rotated=/(?:\.(?:gz|old|bak|\d+)|[-_.]\d{4}[-_.]\d\d[-_.]\d\d(?:-\d+)?)$/i;
const recognized=/^(?:hs_err_pid\d+\.(?:log|txt)|replay_pid\d+\.log|(?:crash|error|fatal|fatalerror|output_log|player|latest|debug|console|stderr|stdout|launcher[_.-]?log|launcher_cef_log|logoutput|forge|neoforge|fabric|quilt|f4se|bepinex|aaf|anatomy_health|smapi|unity|mel onloader|melonloader|client|server|game|log|loader)[\w .-]*\.(?:log|txt)|.+[_. -](?:errors?|health|log|crash|debug)(?:\d+)?\.txt)$/i;
const allowedFolder=/^(?:logs?|crash-reports|crashes|crashlogs?|F4SE|AAF|BepInEx|MelonLoader|error-reports|loader-logs|fabric|quilt|forge|neoforge|\.fabric|\.quilt)$/i;
async function discover(game,docs,local,collection){
 const files=new Map(),dirs=new Set();
 let visited=0;
 async function visit(root,label,depth=0){
   if(!root||depth>5||dirs.has(path.resolve(root)))return;
   dirs.add(path.resolve(root));
   try{
    const st=await checked(root,true);if(!st)return;
    if(!st.isDirectory())throw Error();
    const dir=await fs.opendir(root);
    for await(const entry of dir){
      if(++visited>limits.directoryEntries){collection.warn('Suchgrenze für Verzeichnisse erreicht.');break;}
      const name=entry.name,file=path.join(root,name),publicName=label+'/'+redact(name);
      if(entry.isSymbolicLink()){if(allowedFolder.test(name)||/\.(?:gz|log|txt)$/i.test(name))collection.warn('Verknüpfung ausgelassen in '+label+'.');continue;}
      if(entry.isDirectory()&&(allowedFolder.test(name)||label==='FactoryGame/Saved/Crashes'&&/^UE(?:4|5)?CC-Windows-[a-z0-9_-]+$/i.test(name)))await visit(file,publicName,depth+1);
      if(!entry.isFile()||files.has(file))continue;
      const base=name.replace(/\.gz$/i,'').replace(/\.(?:old|bak|\d+)$/i,'');
      if(!/\.(?:log|txt)$/i.test(base))continue;
      const dedicated=/(?:^|\/)(?:logs?|F4SE|AAF|crash-reports|crashes|crashlogs?|error-reports|loader-logs)$/i.test(label);
      if(!dedicated&&!recognized.test(base)&&!/\.log$/i.test(base))continue;
      if(/^(?:chat|private|commands?|auth|access|login|account|tokens?|passwords?|users?)(?:[-_.]|$)/i.test(base))continue;
      const kind=/^hs_err_pid\d+\./i.test(base)?'jvm':/^replay_pid\d+\./i.test(base)?'replay':/\/(?:crash-reports|crashlogs?|crashes)\//i.test(publicName)||/^crash[-_.]/i.test(base)?'crash':'log';
      const historic=kind!=='log'||rotated.test(name)||/(?:\d{4}-\d\d-\d\d|(?:prev|old|backup)[-_.]|launcher_log\d+|replay_pid)/i.test(name);
      try{
        const stat=await fs.lstat(file);
        if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink>1)throw Error();
        files.set(file,{file,name:publicName,id:hash(label+'/'+name),kind,historic,gzip:/\.gz$/i.test(name),launcher:/^launcher/i.test(name),
          size:stat.size,modifiedAt:stat.mtime.toISOString(),stamp:[stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':')});
      }catch{collection.warn('Datei nicht zugänglich: '+publicName);}
    }
   }catch{collection.warn('Suchort nicht sicher lesbar: '+label);}
 }
 if(game.folder){
   await visit(game.folder,'Spielordner');
   if(game.id==='fallout4'||game.adapter!=='minecraft')await visit(path.join(game.folder,'Data','F4SE','Plugins'),'Data/F4SE/Plugins');
 }
 if(game.id==='fallout4'&&docs){
   for(const name of ['Fallout4','Fallout4VR']){
     const root=path.join(docs,'My Games',name);
     await visit(root,'Dokumente/My Games/'+name);
   }
 }
 const unity={repo:['semiwork','Repo'],supermarket:['DeadDevsTellNoLies','Supermarket Together'],'steam-892970':['IronGate','Valheim'],'steam-1966720':['ZeekerssRBLX','Lethal Company'],'steam-632360':['Hopoo Games, LLC','Risk of Rain 2']};
 if(local&&game.id==='satisfactory'){
   const saved=path.join(local,'FactoryGame','Saved');
   await visit(path.join(saved,'Logs'),'FactoryGame/Saved/Logs');
   await visit(path.join(saved,'Crashes'),'FactoryGame/Saved/Crashes');
 }
 if(local&&unity[game.id])await visit(path.join(path.dirname(local),'LocalLow',...unity[game.id]),'Unity');
 const rank=f=>f.kind==='replay'?3:f.kind!=='log'?0:f.historic?2:1;
 return [...files.values()].sort((a,b)=>rank(a)-rank(b)||b.modifiedAt.localeCompare(a.modifiedAt)||a.name.localeCompare(b.name));
}
async function readSource(source,maxBytes,maxLines=limits.lines){
 const handle=await openRegular(source.file);
 try{
   const stat=await handle.stat();
   if(stat.size!==source.size||stat.mtime.toISOString()!==source.modifiedAt)throw Error('Datei geändert');
   if(!stat.size)return {text:'',bytes:0,masked:0,partial:false,lineCount:0};
   const input=handle.createReadStream({start:0,end:Math.min(stat.size,limits.fileBytes)-1,autoClose:false});
   const stream=source.gzip?input.pipe(createGunzip()):input;
   if(stream!==input)input.on('error',e=>stream.destroy(e));
   const parts=[];let bytes=0,partial=stat.size>limits.fileBytes;
   try{
     for await(const block of stream){
       if(bytes+block.length>maxBytes){parts.push(block.subarray(0,maxBytes-bytes));bytes=maxBytes;partial=true;break;}
       parts.push(block);bytes+=block.length;
     }
   }finally{input.destroy();if(stream!==input)stream.destroy();}
   const data=Buffer.concat(parts,bytes);
   const encoding=data[0]===255&&data[1]===254?'utf-16le':data[0]===254&&data[1]===255?'utf-16be':'utf8';
   let text=new TextDecoder(encoding).decode(data);
   if(source.kind==='jvm'&&encoding==='utf8'&&text.includes('\uFFFD'))text=new TextDecoder('windows-1252').decode(data);
   if(text.includes('\0'))throw Error('Binärdatei');
   if(partial)text=text.slice(0,Math.max(0,text.lastIndexOf('\n')));
   const result=await sanitize(text,source.launcher,maxLines);
   return {...result,bytes,partial:partial||result.partial};
 }finally{await handle.close();}
}
module.exports={hash,redact,checked,openRegular,limits,discover,readSource,sanitize};
