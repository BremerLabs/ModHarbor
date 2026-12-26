'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const os=require('node:os');
const {safeArchivePath}=require('./safety');
const {safeFile,validId}=require('./files');
const {dependencyMatches}=require('./dependencies');
const {hash,redact,checked,openRegular,limits,discover,readSource}=require('./diagnostic-sources');
const {analyze}=require('./diagnostic-analysis');
const {probeProcess}=require('./diagnostic-process');
const categories=['confirmed','probable','configuration','compatibility','info'];
const statusKeys=['bereitgestellt','deaktiviert','fehlt','plugin_inaktiv','log_fehler','nicht_bereitgestellt','ungewiss'];
const now=()=>new Date().toISOString();
const field=value=>redact(value??'').slice(0,512);
const filename=f=>typeof f==='string'?f:f?.path;
const lower=s=>String(s||'').trim().toLowerCase();
const pluginsOf=m=>(m.files||[]).map(filename).filter(f=>/\.(esp|esm|esl)$/i.test(f)).map(f=>lower(path.basename(f)));
function evidenceFor(mod,missing,deployed,plugins,confirmed=[]){
 if(mod.enabled===false)return {status:'deaktiviert',reason:'Im Profil ausgeschaltet.'};
 if(!mod.files?.length)return {status:'ungewiss',reason:'Es sind keine einzelnen Dateien verzeichnet.'};
 if(missing.length)return {status:'fehlt',reason:missing.length+' Profildatei(en) fehlen oder sind nicht sicher lesbar.'};
 if(!deployed)return {status:'nicht_bereitgestellt',reason:'Dieses Profil ist derzeit nicht im Spielordner bereitgestellt.'};
 const inactive=pluginsOf(mod).filter(name=>plugins&&!plugins.has(name));
 if(inactive.length)return {status:'plugin_inaktiv',reason:'In der Pluginliste nicht aktiv: '+inactive.map(field).join(', ')};
 const failure=confirmed.find(f=>f.category==='confirmed'&&f.modId===mod.id);
 if(failure)return {status:'log_fehler',reason:'Ein eindeutiger Ladefehler wurde protokolliert. '+failure.detail,issueId:failure.id};
 return {status:'bereitgestellt',reason:'Profildateien vorhanden. Eine Bereitstellung allein belegt noch keinen erfolgreichen Ladevorgang.'};
}
function sourceCollection(){
 const warnings=new Set();
 return {warnings,partial:false,warn(message,partial=true){warnings.add(message);if(partial)this.partial=true;}};
}
function groupFindings(list,collection){
 const grouped=new Map();
 for(const f of list){
   const key=hash(JSON.stringify([f.category,f.code,f.modId,f.culprit,f.signature||[f.title,f.detail]]));
   const previous=grouped.get(key);
   if(!previous){grouped.set(key,{...f,id:key,count:f.count||1,evidence:[...(f.evidence||[])]});continue;}
   previous.count+=f.count||1;
   previous.historical=previous.historical&&f.historical;
   for(const e of f.evidence||[]){
     if(previous.evidence.length<100)previous.evidence.push(e);
     else{previous.evidence[99]=e;collection.warn('Bei häufigen Wiederholungen sind die Fundstellen in der Übersicht begrenzt. Das Paket enthält die bereinigten Quellen.',false);}
   }
 }
 return [...grouped.values()].sort((a,b)=>categories.indexOf(a.category)-categories.indexOf(b.category)||
   Number(!!b.crash)-Number(!!a.crash)||Number(!!a.historical)-Number(!!b.historical)||b.count-a.count);
}
function profileFinding(category,title,detail,action,modId){
 return {category,level:category==='confirmed'?'error':category==='info'?'notice':'warning',title,detail,action,modId,evidence:[],count:1};
}
function assignRuns(log,analysis,process,session,journal){
 const crash=analysis.crashes?.[0],pid=Number(crash?.pid||analysis.runtime?.pid||log.name.match(/hs_err_pid(\d+)/i)?.[1])||null;
 const modified=Date.parse(log.modifiedAt),deployedAt=Date.parse(journal?.createdAt);
 const reportTime=Date.parse((crash?.time||'').replace(/(\d{4})\s+Mitteleurop.*Zeit$/i,'$1'));
 const elapsed=Number.isFinite(crash?.elapsedSeconds)?crash.elapsedSeconds*1000:null;
 const starts=analysis.runtime?.starts||[];
 const candidates=[process,...(session?.processes||[]).slice().reverse()].filter(p=>journal&&p?.pid&&p.profileMatch&&
   (!Number.isFinite(reportTime)||(reportTime>=Date.parse(p.startedAt)-2000&&reportTime<=modified+60000&&
    (elapsed===null||Math.abs(reportTime-elapsed-Date.parse(p.startedAt))<60000)))&&
   (pid?p.pid===pid:(!log.historic||log.kind==='crash')&&!log.launcher)&&modified>=Date.parse(p.startedAt)-2000&&
   (!p.observedUntil||modified<=Date.parse(p.observedUntil))&&(!p.endedAt||modified<=Date.parse(p.endedAt)+30000));
 const observed=new Set(candidates.map(p=>p.startedAt+'|'+p.pid)).size===1&&
   (pid||!['ambiguous','unknown'].includes(process.status))?candidates[0]:null;
 const runs=(starts.length?starts:[{}]).map((s,i)=>{
   const last=i===Math.max(0,starts.length-1);
   const p=last?observed:null;
   const historical=!last||log.historic&&!p||Number.isFinite(deployedAt)&&modified<deployedAt-2000;
   const id=p?'pid-'+p.pid+'-'+hash(p.startedAt):log.id+'-'+hash([s.marker,s.time,s.line,i,log.historic?log.modifiedAt:''].join('|'));
   const stamp=p?.startedAt||s.time||crash?.time;
   return {id,label:(historical?'Historisch · ':'')+(p?'Prozess '+p.pid:pid?'Bericht zu PID '+pid:starts.length?'Spielstart '+(i+1):'Start nicht eindeutig')+
     ' · '+(stamp||'Dateistand '+log.modifiedAt),pid:p?.pid||pid,startedAt:p?.startedAt||null,reportedTime:s.time||crash?.time||null,
     confidence:p&&pid?'verified':p||starts.length?'likely':'unknown',historical,sourceIds:[log.id],line:s.line||1};
 });
 const last=runs.at(-1);
 log.runId=last.id;log.runIds=runs.map(r=>r.id);log.historical=last.historical;
 const findings=analysis.findings.map(f=>{
   const evidence=f.evidence.map(e=>{
     const run=runs[(e.runIndex||0)-1]||runs.findLast(r=>r.line<=e.line)||last;
     return {...e,sourceId:log.id,runId:run.id};
   });
   const historical=evidence.every(e=>e.runId!==last.id||last.historical);
   return {...f,evidence,historical,crash:!!crash};
 });
 return {runs,findings,crashes:analysis.crashes.map(c=>({...c,sourceId:log.id,runId:last.id}))};
}
function explicitOwners(profile){
 const owners=new Map();
 for(const m of profile.mods.filter(m=>m.enabled!==false)){
   const names=[m.name,m.modId,m.fabricId,m.satisfactory?.reference,...pluginsOf(m),...(m.files||[]).map(filename).filter(n=>/\.(jar|dll)$/i.test(n)).map(n=>path.basename(n))];
   for(const value of names){
     const key=lower(value);if(!key)continue;
     if(!owners.has(key))owners.set(key,new Set());
     owners.get(key).add(m.id);
   }
 }
 return owners;
}
function metadata(mod){
 return {id:field(mod.id),name:field(mod.name),version:field(mod.version),enabled:mod.enabled!==false,
   source:field(mod.source),projectId:field(mod.projectId),versionId:field(mod.versionId),contentType:field(mod.contentType),
   installedAt:field(mod.installedAt),files:mod.files?.length||0,compatible:field(mod.compatible),
   packages:(mod.files||[]).map(filename).filter(n=>/\.(jar|dll|esp|esl|esm)$/i.test(n)).map(field),
   dependencies:(mod.dependencies||[]).map(d=>({source:field(d.source),id:field(d.id),type:field(d.type),version:field(d.version),versionId:field(d.versionId),...(d.condition?{condition:field(d.condition)}:{})}))};
}
async function inspectMods(diag,profile,plugins,deployed,findings,collection){
 const mods=[];
 for(const m of profile.mods){
   const missing=[];
   if(m.enabled!==false&&m.files?.length){
     const root=diag.profiles.root(profile.id);
     try{await checked(root,true);}catch{collection.warn('Profilordner nicht sicher lesbar.');mods.push({...metadata(m),missingFiles:[],status:'ungewiss',reason:'Profilordner nicht sicher lesbar.'});continue;}
     for(let i=0;i<m.files.length;i+=24){
       const results=await Promise.all(m.files.slice(i,i+24).map(async f=>{
         const name=filename(f);
         try{
           const relative=safeArchivePath(name);
           if(!relative||!(await fs.lstat(await safeFile(root,relative))).isFile())throw Error();
           return null;
         }catch{return field(name||'Unbekannte Datei');}
       }));
       missing.push(...results.filter(Boolean));
     }
   }
   const result=evidenceFor(m,missing,deployed,plugins,findings);
   const info={...metadata(m),...result,missingFiles:missing};mods.push(info);
   if(['fehlt','plugin_inaktiv'].includes(result.status))findings.push(profileFinding('confirmed',info.name,info.reason,
     missing.length?'Prüfe die fehlenden Dateien und richte die betroffene Version erneut ein.':'Prüfe die Aktivierung und die Ladereihenfolge des Plugins.',info.id));
   if(!info.enabled)continue;
   for(const d of m.dependencies||[]){
     if(!['required','incompatible'].includes(d.type)||!d.source||(!d.id&&!d.versionId))continue;
     const found=profile.mods.find(x=>x.enabled!==false&&dependencyMatches(x,d));
     if((d.type==='required')!==!!found) findDependency(info,d,found);
   }
 }
 function findDependency(info,d,found){
   findings.push(profileFinding('compatibility',info.name+' · Abhängigkeit prüfen',found?'Als inkompatibel gemeldet mit '+field(found.name)+'.':'Benötigtes Projekt oder passende Version fehlt laut Profil: '+field(d.id||d.versionId)+'.',
     'Prüfe die passenden Versionen und die Pflichtdateien in der Modsuche.',info.id));
 }
 return mods;
}
class Diagnostics{
 constructor(options){
   Object.assign(this,options);this.live=null;this.cache=new Map();this.inflight=new Map();
   this.probe=options.probeProcess||probeProcess;this.interval=options.interval||5000;
 }
 async pluginList(game){
   if(game.id!=='fallout4'||!this.localAppData)return null;
   const h=await openRegular(path.join(this.localAppData,'Fallout4','plugins.txt'));
   try{
     if((await h.stat()).size>1024**2)throw Error();
     return new Set((await h.readFile('utf8')).split(/\r?\n/).map(line=>line.trim()).filter(line=>line.startsWith('*')).map(line=>lower(line.slice(1))));
   }finally{await h.close();}
 }
 async logs(game,collection,context){
   const {sources}=context;
   const logs=[],findings=[],crashes=[],runs=new Map(),texts=new Map();
   let total=0,lines=0,groups=0;
   const nextCache=new Map();
   for(const [index,s] of sources.entries()){
     const log={id:s.id,name:s.name,modifiedAt:s.modifiedAt,size:s.size,kind:s.kind,historic:s.historic,launcher:s.launcher,
       compressed:s.gzip,status:'ok',errors:[],recentLines:[],runId:null};
     logs.push(log);
     if(index>=limits.files||total>=limits.totalBytes||lines>=limits.totalLines||groups>=limits.groups){
       log.status='skipped';collection.warn('Schutzgrenze für Anzahl oder Gesamtgröße erreicht. Ausgelassene Quellen sind markiert.');continue;
     }
     try{
       const max=Math.min(limits.fileBytes,limits.totalBytes-total);
       let row=this.cache.get(s.file);
       const maxLines=Math.min(limits.lines,limits.totalLines-lines);
       if(!row||row.stamp!==s.stamp||row.bytes>max||row.lineCount>maxLines||row.partial){
         const data=await readSource(s,max,maxLines);
         const analysis=analyze(log,data.text);
         row={...data,stamp:s.stamp,analysis};
       }
       if(groups+row.analysis.findings.length>limits.groups){
         const keep=limits.groups-groups;
         const findings=row.analysis.findings.slice().sort((a,b)=>categories.indexOf(a.category)-categories.indexOf(b.category)).slice(0,keep);
         row={...row,partial:true,analysis:{...row.analysis,findings}};
       }
       lines+=row.lineCount;groups+=row.analysis.findings.length;
       total+=row.bytes;
       nextCache.set(s.file,row);
       const {analysis,text,masked,partial}=row;
       log.readBytes=row.bytes;log.redactedLines=masked;log.lineCount=row.lineCount;
       if(partial){log.status='partial';collection.warn('Datei-, Zeilen- oder Befundgrenze erreicht bei '+s.name+'.');}
       if(analysis.runtime?.omittedFindings||analysis.runtime?.omittedStarts)collection.warn('Start- oder Befundgrenze erreicht bei '+s.name+'. Die eingelesenen Zeilen stehen im Diagnosepaket.');
       if(analysis.runtime?.omittedEvidence)collection.warn('Bei häufigen Wiederholungen sind die Fundstellen in der Übersicht begrenzt. Das Paket enthält die bereinigten Quellen.',false);
       log.runtime=analysis.runtime;
       const result=assignRuns(log,analysis,context.process,context.session,context.journal);
       for(const run of result.runs){
         if(!runs.has(run.id))runs.set(run.id,run);
         else runs.get(run.id).sourceIds.push(s.id);
       }
       for(const f of result.findings){
         const owners=context.owners.get(lower(f.culprit));
         if(context.deployed&&!s.launcher&&!partial&&!analysis.runtime?.omittedStarts&&f.category==='confirmed'&&!f.historical&&owners?.size===1&&
           (!s.historic||result.runs.at(-1).confidence==='verified')&&(!s.name.includes('Fallout4VR')||game.id!=='fallout4'))f.modId=[...owners][0];
         findings.push(f);
       }
       crashes.push(...result.crashes);
       log.errors=result.findings.filter(f=>f.level==='error').map(f=>f.detail);
       log.recentLines=text.slice(-10000).split('\n').slice(-40);
       if(context.pack)texts.set(log.id,text);
     }catch{
       log.status='error';collection.warn('Quelle beschädigt, verknüpft oder nicht lesbar: '+s.name+'.');
     }
   }
   this.cache=nextCache;
   return {logs,findings,crashes,runs:[...runs.values()],texts,total};
 }

 async snapshot(profileId,pack=false){
   const profile=await this.profiles.get(validId(profileId)),game=this.gameById(profile.gameId);
   const collection=sourceCollection(), extra=[];
   const session=this.live?.profileId===profileId?this.live:null;
   let journal=null;
   try{journal=await this.deployment.state(game);}
   catch{collection.warn('Bereitstellungsübersicht nicht lesbar. Die Profilzuordnung bleibt offen.');}
   const deployed=!!game.folder&&journal?.profileId===profile.id&&journal.folder===game.folder;
   const probing=Promise.resolve().then(()=>this.probe(game)).catch(()=>({status:'unknown'}));
   const sources=await discover(game,this.documentsDir,this.localAppData,collection);
   const proc=await probing;
   const running=proc.status==='running'?true:proc.status==='stopped'?false:null;
   const processInfo={status:proc.status,pid:proc.pid||null,startedAt:proc.startedAt||null,
     profileMatch:!!(deployed&&running&&proc.pid&&proc.startedAt&&(!journal.createdAt||Date.parse(journal.createdAt)<=Date.parse(proc.startedAt)+2000))};
   if(!game.folder)extra.push(profileFinding('confirmed','Spielordner fehlt','Der Installationsordner ist noch nicht eingerichtet.','Verbinde den Spielordner in den Spieleinstellungen.'));
   if(!deployed)extra.push(profileFinding('info','Profil nicht aktiv bereitgestellt','Protokolle aus dem Spielordner können zu einem anderen Profil gehören.','Starte das gewählte Profil über ModHarbor und prüfe erneut.'));
   const plugins=await this.pluginList(game).catch(()=>{collection.warn('Fallout-Pluginliste nicht lesbar. Die Aktivierung bleibt ungeprüft.');return null;});
   const data=await this.logs(game,collection,{sources,process:processInfo,session,journal:deployed?journal:null,owners:explicitOwners(profile),deployed,pack});
   if(!data.logs.length)collection.warn('An den bekannten Speicherorten wurden keine Protokolle gefunden.',false);
   const groups=groupFindings(data.findings,collection);
   const mods=await inspectMods(this,profile,plugins,deployed,groups,collection);
   const findings=groupFindings([...groups,...extra],collection);
   const counts=Object.fromEntries(statusKeys.map(k=>[k,mods.filter(m=>m.status===k).length]));
   const errors=findings.filter(f=>f.category==='confirmed'),historical=errors.filter(f=>f.historical).length;
   const report={schema:'modharbor-diagnostics/1',schemaVersion:'1.1',generatedAt:now(),modHarborVersion:this.version,
     profile:{id:profile.id,name:'Profil '+hash(profile.id).slice(0,8),gameId:game.id,gameName:field(game.name),gameVersion:field(profile.gameVersion),
       loader:field(profile.loader),loaderVersion:field(profile.loaderVersion),modCount:mods.length},
     summary:errors.length?errors.length+' bestätigte Fehlergruppe(n), davon '+historical+' ausschließlich aus älteren Berichten. Sieh dir die Belege und empfohlenen Schritte an.':
       'Keine bestätigten Fehler in den geprüften Daten. '+findings.length+' weitere Hinweise.',
     coverage:'Bekannte lokale Spiel- und Loader-Protokolle sowie Profildateien wurden geprüft. Nur eindeutig zugeordnete Ladefehler beeinflussen den Modstatus. Bereitstellung allein beweist keinen erfolgreichen Spielstart.',
     game:{folderConfigured:!!game.folder,running,activeDeployment:deployed,activeProfileId:journal?.profileId||null},
     process:processInfo,system:{platform:os.platform(),release:os.release(),arch:os.arch(),logicalCpus:os.cpus().length,ramBytes:os.totalmem(),
       freeBytes:os.freemem(),node:process.versions.node,electron:process.versions.electron||null},
     collection:{partial:collection.partial,warnings:[...collection.warnings],limits,readBytes:data.total,redacted:true},
     counts,findings,mods,logs:data.logs,crashes:data.crashes,runs:data.runs,
     live:session?{...this.sessionStatus(session),events:session.events.slice(),processes:session.processes.map(p=>({...p}))}:null};
   return {report,texts:data.texts};
 }
 async report(profileId){
   const session=this.live;
   const current=this.inflight.get(profileId);
   if(current&&session===current.session)return current.promise;
   const item={session,promise:this.snapshot(profileId).then(r=>r.report)};
   this.inflight.set(profileId,item);
   try{return await item.promise;}
   finally{if(this.inflight.get(profileId)===item)this.inflight.delete(profileId);}
 }
 async export(profileId,destination,format='json'){
   if(!['json','zip'].includes(format))throw Error('Unbekanntes Diagnoseformat.');
   const file=destination||path.join(this.dataDir,'diagnostics',now().replace(/[:.]/g,'-')+'-'+crypto.randomUUID().slice(0,8)+'.'+format);
   if(!path.isAbsolute(file)||path.extname(file).toLowerCase()!=='.'+format||file.slice(path.parse(file).root.length).includes(':'))throw Error('Bitte eine neue Datei mit der richtigen Endung wählen.');
   const {report,texts}=await this.snapshot(profileId,format==='zip');
   const json=JSON.stringify(report,null,2)+'\n';
   let payload=json;
   if(format==='zip'){
     const Zip=require('adm-zip'), zip=new Zip();
     zip.addFile('report.json',Buffer.from(json));
     for(const [id,text] of texts)zip.addFile('logs/'+id+'.txt',Buffer.from(text));
     payload=await zip.toBufferPromise();
   }
   try{
     const dir=path.dirname(file);
     await checked(dir,true);
     await fs.mkdir(dir,{recursive:true});
     await checked(dir);
     await fs.writeFile(file,payload,{flag:'wx',mode:0o600});
   }catch(e){throw Error(e.code==='EEXIST'?'Die Datei existiert bereits. Bitte einen neuen Namen wählen.':'Speichern fehlgeschlagen. Prüfe Zielordner und freien Speicher.');}
   return {path:file,report};
 }
 record(s,event){
   s.events.push({at:now(),...event});
   if(s.events.length>250){s.events.shift();s.dropped++;}
 }
 async poll(s=this.live){
   if(!s?.active||s!==this.live||s.busy)return;
   s.busy=true;
   try{
     const report=await this.report(s.profileId);
     if(!s.active||s!==this.live)return;
     const proc=report.process,previous=s.processes.at(-1),running=report.game.running;
     if(previous&&!previous.endedAt&&(proc.status==='stopped'||proc.status==='running'&&
        (proc.pid!==previous.pid||proc.startedAt!==previous.startedAt))){
       previous.endedAt=now();
       this.record(s,{type:'exit',pid:previous.pid,running:false,summary:'Spielprozess beendet. Nachträgliche Absturzberichte werden weiter geprüft.'});
     }
     if(proc.profileMatch&&(!previous||previous.endedAt)){
       s.processes.push({...proc});
       if(s.processes.length>50)s.processes.shift();
       this.record(s,{type:'start',pid:proc.pid,running,summary:'Passender Spielprozess erkannt.'});
     }
     const files=new Map(report.logs.map(l=>[l.id,[l.status,l.size,l.modifiedAt].join('|')]));
     const current=new Map(report.findings.map(f=>[f.id,f.count]));
     const changed=report.logs.filter(l=>files.get(l.id)!==s.files?.get(l.id));
     const changedRuns=new Set(changed.filter(l=>l.runId!==s.runs?.get(l.id)).map(l=>l.id));
     const delta=report.findings.filter(f=>!s.counts||s.counts.get(f.id)!==f.count||
       f.evidence.some(e=>changedRuns.has(e.sourceId)));
     const crash=report.crashes.find(c=>changed.some(l=>l.id===c.sourceId));
     const run=report.runs.find(r=>r.id===crash?.runId);
     const type=!s.files?'baseline':crash?'crash':delta.length?'findings':changed.length||s.files.size!==files.size?'logs':s.status!==proc.status?'status':null;
     if(type){
       const event={type,running,summary:type==='baseline'?'Ausgangsstand. '+report.summary:type==='crash'?'Absturzbericht erfasst. '+report.summary:
         type==='findings'?delta.length+' neue oder geänderte Hinweise. '+delta[0].title:type==='logs'?'Protokolle aktualisiert.':'Prozessstatus geändert. Zuordnung wird geprüft.',
         sourceIds:changed.map(l=>l.id),findingIds:delta.map(f=>f.id),findings:delta.slice(0,15).map(f=>({id:f.id,title:f.title,level:f.level,detail:f.detail.slice(0,500)}))};
       if(type==='crash'){event.runId=run?.id;event.runIds=[...new Set(report.crashes.filter(c=>changed.some(l=>l.id===c.sourceId)).map(c=>c.runId))];if(event.runIds.length===1&&run?.confidence==='verified')event.pid=run.pid;}
       else if(proc.profileMatch&&type!=='baseline'&&delta.length&&delta.every(f=>f.evidence.length&&f.evidence.every(e=>e.runId==='pid-'+proc.pid+'-'+hash(proc.startedAt))))event.pid=proc.pid;
       this.record(s,event);
     }
     s.files=files;s.counts=current;s.runs=new Map(report.logs.map(l=>[l.id,l.runId]));s.status=proc.status;
   }catch{
     if(s.active&&this.live===s&&s.events.at(-1)?.type!=='error')this.record(s,{type:'error',error:'Prüfung fehlgeschlagen. Die Live-Diagnose versucht es erneut.'});
   }finally{s.busy=false;}
 }
 async start(profileId){
   await this.profiles.get(validId(profileId));this.stop();
   const s=this.live={profileId,startedAt:now(),active:true,events:[],processes:[],dropped:0};
   s.timer=setInterval(()=>this.poll(s),this.interval);s.timer.unref?.();
   await this.poll(s);return this.status();
 }
 stop(profileId){
   if(this.live&&(!profileId||profileId===this.live.profileId)){
     clearInterval(this.live.timer);this.live.active=false;
     const last=this.live.processes.at(-1);
     if(last&&!last.endedAt)last.observedUntil??=now();
   }
   return this.status();
 }
 sessionStatus(s){return {profileId:s.profileId,active:s.active,startedAt:s.startedAt,eventCount:s.events.length,dropped:s.dropped};}
 status(){return this.live?this.sessionStatus(this.live):{active:false};}
}
module.exports={Diagnostics,redact,evidenceFor};
