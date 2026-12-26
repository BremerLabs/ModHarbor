'use strict';

// Called only with the collector's sanitised text. Keep offsets in that text:
// line numbers are one-based, inclusive, and shared with the package export.
const {createHash}=require('node:crypto');
const MAX_GROUPS=5000, MAX_EVIDENCE=50, MAX_STARTS=1000;
const priority={confirmed:0,probable:1,configuration:2,compatibility:3,info:4};
const levels={confirmed:'error',probable:'warning',configuration:'warning',compatibility:'warning',info:'notice'};
const exception=/^(?:Exception in thread "[^"]{1,160}"\s+)?(?:[\w$.-]{1,240}\.)?[\w$]{0,130}(?:Exception|Error|Throwable)(?::|$)/;
const frame=/^(?:at\s+\S|Caused by:|Suppressed:|Wrapped by:|\.{3}\s+\d+\s+(?:more|common frames)|--->|--- End of|Stacktrace:|Stack trace:|InnerException:)/i;
const nativeMemory=/insufficient memory for the java runtime|native memory allocation|os::commit_memory.{0,180}failed|failed to map memory|unable to create native thread|out of swap space/i;
const heap=/\bOutOfMemory(?:Error|Exception)\b|Java heap space|GC overhead limit exceeded|direct buffer memory|\bout of memory\b/i;
const graphics=/\b(?:GLFW error|OpenGL error|GL_INVALID_\w+|GL_OUT_OF_MEMORY|DXGI_ERROR_\w+|VK_ERROR_\w+|Failed to (?:initialize|create) (?:GLFW|OpenGL|window|renderer)|pixel format not accelerated|shader compilation failed|shader.{0,90}failed to compile)\b/i;
const graphicsDll=/^(?:nvoglv|nvwgf|nvd3d|atio|amdvlk|amdxx|ig(?:9|11|12|c|d|xel)|opengl32|vulkan-1|d3d\d+|dxgi)/i;
const dependency=/\b(?:incompatible mod(?:s| set)|mod resolution (?:failed|exception)|missing (?:mandatory |required )?(?:dependenc(?:y|ies)|mod(?:s)?\b)|unsatisfied dependenc|requires (?:version |any version |a version |the mod |mod |[a-z][\w.-]{1,80}\b)|depends on|incompatible with|dependency resolution|mandatory dependencies|unsupportedclassversionerror|NoClassDefFoundError|ClassNotFoundException|NoSuchMethodError|MissingMethodException|FileNotFoundException|ModResolutionException|missing or unsupported dependencies)\b/i;
const refmap=/\breference map\b.{0,360}(?:could not be read|not found|missing|cannot be read)|\brefmap\b.{0,240}(?:not found|missing|could not be read)/i;
const bareFault=/\b(?:fatal error|failed (?:to |loading\b)|could not (?:load|initialize|start)|cannot (?:load|start)|unhandled exception|uncaught exception|exception in thread|segmentation fault|crashed|fehler beim|nicht geladen|failed to load)\b|\bLLFP\s*:\s*0\b/i;

function* lines(text) {
  let start=0,line=0;
  while(start<text.length) {
    let end=text.indexOf('\n',start);
    if(end<0)end=text.length;
    const stop=end>start&&text[end-1]==='\r'?end-1:end;
    yield {line:++line,start,end:stop,value:text.slice(start,stop)};
    start=end+1;
  }
}
function signature(value) {
  return value.length<=500 ? value : createHash('sha256').update(value).digest('hex');
}
function collector(runtime) {
  const groups=new Map(), buckets=Object.values(priority).map(()=>new Set());
  return {
    add(finding) {
      const {category,code,evidence:[ev]}=finding;
      const key=JSON.stringify([ev.runIndex,category,code,finding.culprit,finding.signature]);
      const old=groups.get(key);
      if(old){
        old.count++;
        if(old.evidence.length<MAX_EVIDENCE)old.evidence.push(ev);
        else {old.evidence[MAX_EVIDENCE-1]=ev;runtime.omittedEvidence++;}
        return;
      }
      if(groups.size>=MAX_GROUPS){
        const worst=buckets.findLastIndex(set=>set.size);
        if(worst<priority[category]){runtime.omittedFindings++;return;}
        // Keep later equally severe events, e.g. a fatal event at EOF.
        const drop=buckets[worst].values().next().value;
        runtime.omittedFindings+=groups.get(drop).count;
        buckets[worst].delete(drop);groups.delete(drop);
      }
      buckets[priority[category]].add(key);
      groups.set(key,{...finding,count:1,level:levels[category]});
    },
    values(){return [...groups.values()];}
  };
}
function evidence(log,line,endLine,text,runIndex) {
  return {sourceId:log.id,runId:log.runId,runIndex,line,endLine,text};
}

// Never infer ownership from a name in a class, dependency list, resource
// path, compatibility file or trace. Matching to the profile happens later.
function failedSubject(message) {
  const direct=/^(?:(?:failed to load|could not load|unable to load|cannot load|failed to initialize|error loading)\s+(?:the\s+)?(?:mod|plugin)\s+|(?:mod|plugin)\s+)(?:"([^"]{1,150})"|'([^']{1,150})'|([\w.+-]{1,150}))(\s+\([\w.-]{1,120}\))?(.*)$/i.exec(message);
  if(direct) {
    const suffix=direct[5].trim();
    if(!/^(?:mod|plugin)\b/i.test(message)&&suffix&&!/^(?:[!:]|[.]$|because\b|due to\b|with error\b)/i.test(suffix))return;
    if(/^(?:mod|plugin)\b/i.test(message)&&!/^(?:failed to (?:load|initialize)|could not be loaded|failed loading|was not loaded|failed during (?:initialization|loading))\b/i.test(suffix))return;
    if(/^(?:and |or |,|;|\+ )/i.test(suffix))return;
    const name=direct[4]?direct[4].trim().slice(1,-1):direct[1]||direct[2]||direct[3];
    if(!/^(?:a|an|the|class|file|configuration|metadata|list|dependency|dependencies|loader|from|data|resource)$/i.test(name))return name;
  }
  const file=/^(?:plugin\s+)?["']?([\w .+-]{1,180}\.(?:esp|esl|esm|dll|jar))["']?\s+(?:failed(?:\s+to load)?|could not be loaded|was not loaded)(?:[.!:]|$|\s+because\b)/i.exec(message)
    || /^(?:failed to load|could not load|error loading)\s+["']?([\w.+-]{1,180}\.(?:esp|esl|esm|dll|jar))["']?(?:[.!:]|$|\s+because\b)/i.exec(message)
    || /^could not execute entrypoint stage\b.{0,220}\bprovided by ['"]([\w.-]{1,120})['"]/i.exec(message);
  return file?.[1];
}

function describe(code,category,title,detail,action){return {code,category,title,detail,action};}
function memoryAdvice(native) {
  return native
    ? describe('native-memory','confirmed','Nativer Speicher reicht nicht aus','Die Laufzeit konnte außerhalb des Java-Heaps keinen weiteren Speicher reservieren.','Andere speicherintensive Programme schließen und Auslagerungsdatei prüfen. Ein zu großer Java-Heap kann den verfügbaren Platz verringern.')
    : describe('memory','confirmed','Speicheranforderung fehlgeschlagen','Die Laufzeit meldet, dass eine Speicheranforderung nicht erfüllt wurde.','Freien Arbeitsspeicher und das Speicherlimit der Instanz prüfen. Bei wiederholten Fehlern die Speichernutzung während des Spiels beobachten.');
}
function classify(message,block,severity,trace) {
  const warning=severity==='WARN', hard=severity==='ERROR'||severity==='FATAL';
  if(warning&&/^(?:Missing texture references in model|Unresolved texture references in|Invalid frame index on sprite)\b/i.test(message))
    return describe('texture-reference','configuration','Texturen oder Bildfolgen fehlen','Ressourcen konnten nicht vollständig zugeordnet werden. Das kann einzelne Modelle oder Texturen betreffen.','Prüfe bei sichtbaren Darstellungsfehlern die Version und Reihenfolge der Ressourcenpakete.');
  if(!hard&&/This version doesn't have an update index, skipping/i.test(message))return describe('update-index','info','Versionsprüfung übersprungen','Für diese Version fehlt der Update-Index. Das sagt nichts über den Ladestatus aus.','Bei Bedarf auf der jeweiligen Projektseite nach einer neueren Version suchen.');
  if(/^Missing block model:/i.test(message))return describe('block-model',hard?'confirmed':'configuration','Blockmodelle fehlen','Ein oder mehrere Blockmodelle wurden beim Laden der Ressourcen nicht gefunden.','Bei fehlerhaften Texturen die Paketversion und die Reihenfolge der Ressourcenpakete prüfen.');
  if(/^Detected duplicate libraries in version file:/i.test(message))return describe('library-duplicates',hard?'confirmed':'compatibility','Bibliotheken mehrfach eingetragen','Die Versionsdatei enthält mehrere Einträge für dieselbe Bibliothek. Ein Abbruch ist damit nicht belegt.','Bei Startproblemen die Spiel- und Loader-Version der Installation prüfen.');
  if(refmap.test(message)&&!hard)return describe('refmap','info','Mixin-Referenzdatei nicht gelesen','Der Loader meldet eine fehlende Zuordnungstabelle. Das allein belegt keinen Ausfall einer Mod.','Wenn das Spiel normal läuft, ist meist keine Änderung nötig. Bei einem Abbruch nach einem konkreten Mixin-Fehler suchen.');
  if(!warning&&nativeMemory.test(block))return memoryAdvice(true);
  if(!warning&&heap.test(block)&&!/out of memory (?:handler|prevention)/i.test(message))return memoryAdvice(false);
  if(/\bLLFP\s*:\s*0\b/i.test(message))return describe('llfp','compatibility','AAF erkennt LLFP nicht','AAF meldet für die benötigte Erweiterung die Version 0.','Versionen von Fallout, F4SE und der LLFP-Bibliothek vergleichen und das F4SE-Protokoll prüfen.');
  if(graphics.test(block))return describe('graphics',warning?'compatibility':hard||trace?'confirmed':'probable','Hinweis auf ein Grafikproblem','Die Meldung betrifft das Grafiksystem oder die Shader. Die genaue Ursache ist noch offen.','Grafiktreiber und Spielversion vergleichen. Bei Bedarf in einer Profilkopie ohne Shader gegenprüfen.');
  if(dependency.test(block))return describe('dependency',warning?'compatibility':hard||trace||/^incompatible mods|^missing mandatory/i.test(message)?'confirmed':'compatibility','Versions- oder Abhängigkeitsproblem','Der Loader nennt eine fehlende Komponente oder eine nicht passende Version.','Die geforderte Version im Beleg mit Spiel, Loader und Bibliotheken des Profils vergleichen.');
  if(/\bmixin(?:applyerror|transformererror|injectionerror| apply failed|.{0,180}injection failed)|\binjectionerror\b/i.test(message))return describe('mixin',warning?'compatibility':hard||trace?'confirmed':'probable','Mixin konnte nicht angewendet werden','Ein Eingriff in Spielcode ist fehlgeschlagen. Die Zielklasse allein verrät nicht die verantwortliche Mod.','Spiel- und Loader-Version prüfen und die im Beleg genannten Modversionen miteinander vergleichen.');
  if(/\b(?:config(?:uration)?|settings|option|konfiguration|einstellung|invalid value)\b/i.test(message)&&!hard&&!trace)return describe('settings','configuration','Einstellungen prüfen','Der Loader meldet ein Problem mit einer Einstellung oder verwendet einen Ersatzwert.','Die genannte Einstellung und das Format der Datei prüfen. Vor Änderungen eine Kopie sichern.');
  if(warning&&/\b(?:incompatible|unsupported|conflicts?|unavailable|missing|requires|deprecated|version|compatibility)\b/i.test(message))return describe('compatibility','compatibility','Kompatibilität prüfen','Der Loader weist auf eine mögliche Einschränkung hin. Ein Ladefehler ist nicht belegt.','Versionsangaben und optionale Erweiterungen prüfen, falls eine Funktion fehlt.');
  if(warning)return describe('warning','info','Hinweis aus dem Spielprotokoll','Diese Warnung belegt für sich genommen keinen Modfehler.','Nur bei passenden Symptomen die benachbarten Fehler desselben Spielstarts prüfen.');
  if(hard||trace||bareFault.test(message))return describe('runtime',hard||trace?'confirmed':'probable',severity==='FATAL'?'Schwerer Laufzeitfehler':'Fehlermeldung im Spielprotokoll','Eine Operation ist fehlgeschlagen. Ob das Spiel deswegen beendet wurde, lässt sich aus dieser Meldung allein nicht ableiten.','Die genaue Meldung und die letzte Ursache im Stacktrace lesen. Mit weiteren Belegen dieses Starts vergleichen.');
  return describe('notice','info','Hinweis im Protokoll','Der Eintrag allein weist keine bestimmte Mod als Ursache aus.','Bei einem Abbruch die zugehörigen Fehler und den Absturzbericht prüfen.');
}

const timePrefix=/^\s*\[?((?:\d{4}[-/]\d\d[-/]\d\d[ T])?\d\d:\d\d:\d\d(?:[.,]\d{1,9})?)\]?\s*/;
const logger=/^\s*\[(?:[^\]\r\n]{1,140}\/)?\s*(ERROR|FATAL|WARN(?:ING)?|INFO|DEBUG|TRACE|SEVERE|MESSAGE)(?:\s*:[^\]\r\n]{0,150})?\s*\](?:\s*\[[^\]\r\n]{1,160}\])?\s*:?\s*/i;
const rawLevel=/^\s*(ERROR|FATAL|WARN(?:ING)?|INFO|DEBUG|TRACE|SEVERE|FEHLER|WARNUNG)\b\s*[:|-]?\s*/i;
const launcher=/^\[(Warning|Error|Info|Fatal|Debug):\s+(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d{1,9})?):[^\]]{0,500}\]\s*/i;
function prefix(value) {
  const ue=/^(?:\[(\d{4}\.\d\d\.\d\d-[\d.:]{8,18})\]\[\s*\d+\])?Log[\w]+:\s*(?:(Fatal|Error|Warning|Display|Log|Verbose):\s*)?/i.exec(value);
  if(ue)return {stamp:ue[1],severity:({warning:'WARN',fatal:'FATAL',error:'ERROR'})[ue[2]?.toLowerCase()]||'INFO',message:value.slice(ue[0].length)};
  const launch=launcher.exec(value);
  if(launch)return {severity:launch[1].toUpperCase().replace(/^WARNING$/,'WARN'),stamp:launch[2],message:value.slice(launch[0].length)};
  const stamp=timePrefix.exec(value);
  const body=stamp?value.slice(stamp[0].length):value;
  const level=logger.exec(body)||rawLevel.exec(body);
  const severity=level?.[1].toUpperCase().replace(/^WARN.*$/,'WARN').replace(/^(?:SEVERE|FEHLER)$/,'ERROR');
  return {severity,stamp:stamp?.[1],message:level?body.slice(level[0].length):body};
}
function technicalContext(finding,block,line) {
  if(finding.category==='info'||finding.category==='configuration')return;
  const thread=/^(?:\[[^\]]{1,60}\]\s+)?\[([^\]]{1,120})\/(?:ERROR|FATAL|WARN)\]/i.exec(block);
  if(thread)finding.thread=thread[1];
  let stackStart,depth=Infinity;
  for(const entry of lines(block)){
    const raw=prefix(entry.value).message, message=raw.trim();
    if(finding.code==='dependency'&&dependency.test(message)){
      finding.dependencies??=[];
      if(finding.dependencies.length<40)finding.dependencies.push({line:line+entry.line-1,message});
    }
    if(!exception.test(message)&&!frame.test(message))continue;
    stackStart??=entry.start;
    const cause=/^Caused by:\s*(.+)$/i.exec(message);
    if(cause&&raw.indexOf(message)<=depth){depth=raw.indexOf(message);finding.rootCause=cause[1];}
    if(!finding.exception&&exception.test(message)){
      finding.exception=message;
      const thrown=/^Exception in thread "([^"]{1,160})"/.exec(message);
      if(thrown)finding.thread=thrown[1];
    }
  }
  if(stackStart!==undefined)finding.stackTrace=block.slice(stackStart);
  if(finding.exception&&!finding.rootCause)finding.rootCause=finding.exception;
}
function observeStart(runtime,line,head) {
  const s=head.message.slice(0,800);
  const loader=/^Loading Minecraft ([\w.+-]+) with (Fabric|Quilt)(?: Loader)? ([\w.+-]+)/i.exec(s)
    || /^Minecraft(?: Forge)? ([\w.+-]+) (?:running|using) (NeoForge|Forge|Quilt|Fabric) ([\w.+-]+)/i.exec(s);
  const framework=/^((?:BepInEx|F4SE|Script Extender|NeoForge|MinecraftForge|Forge Mod Loader|Satisfactory Mod Loader|SML|ModLauncher))(?:\s+version)?(?:\s*[:=]\s*|\s+)v?([\d.][\w.+-]*)/i.exec(s);
  if(loader||framework||/^(?:ModLauncher running:|Starting minecraft server version |Starting Minecraft [0-9]|Initializing F4SE|Starting game process)/i.test(s)){
    const marker=loader?.[0]||framework?.[0]||s.split(':')[0].slice(0,100);
    const start={line,marker,time:head.stamp||null};
    if(loader)Object.assign(start,{gameVersion:loader[1],loader:loader[2],loaderVersion:loader[3]});
    if(framework)Object.assign(start,{loader:framework[1],loaderVersion:framework[2]});
    if(runtime.starts.length<MAX_STARTS)runtime.starts.push(start);
    else runtime.omittedStarts=(runtime.omittedStarts||0)+1;
    for(const key of ['gameVersion','loader','loaderVersion'])if(start[key])runtime[key]=start[key];
    return true;
  }
  const java=/^(?:Java Version|Java is|Running Java|JRE version)\s*:?\s*(.{1,140})/i.exec(s);
  if(java)runtime.javaVersion=java[1];
  return false;
}

function logEvents(log,text,runtime,groups) {
  let pending=null;
  function finish(){
    if(!pending)return;
    const {head,line,start,end,endLine,runIndex}=pending;
    const block=text.slice(start,end), continuation=text.slice(pending.firstEnd,end);
    const trace=pending.trace;
    const finding=classify(head.message,block,head.severity,trace);
    if(log.launcher&&!trace&&/^No translation found\b/i.test(head.message))
      Object.assign(finding,describe('launcher-language','info','Übersetzung im Launcher fehlt','Ein Text im Launcher fehlt in der gewählten Sprache. Das Laden der Mods ist davon unabhängig.','Nur bei fehlenden Menütexten die Sprache und Launcher-Version prüfen.'));
    else if(log.launcher&&!trace&&/^(?:Failed (?:parsing|to read) (?:update )?pref|Error reading cached SHA)/i.test(head.message))
      Object.assign(finding,describe('launcher-settings','configuration','Launcher-Einstellung oder Cache nicht lesbar','Der Launcher konnte eine Einstellung oder einen Cacheeintrag nicht lesen.','Bei wiederholten Startproblemen die Launcher-Einstellungen und Zugriffsrechte prüfen.'));
    const culprit=head.severity!=='WARN'&&failedSubject(head.message.trim());
    if(culprit){
      finding.culprit=culprit;
      if(finding.code==='runtime'||finding.code==='notice'){
        Object.assign(finding,describe('load','confirmed','Laden fehlgeschlagen: '+culprit,'Der Loader benennt die nicht geladene Komponente ausdrücklich.','Datei, Spielversion und Pflichtbibliotheken dieser Komponente prüfen.'));
      }
    }
    const byType=!trace&&['block-model','library-duplicates','update-index','texture-reference','launcher-language'].includes(finding.code);
    if(!byType)technicalContext(finding,block,line);
    finding.signature=byType?finding.code:signature(head.message+continuation);
    finding.evidence=[evidence(log,line,endLine,block,runIndex)];
    groups.add(finding);
    pending=null;
  }
  for(const entry of lines(text)){
    const value=entry.value,trimmed=value.trim();
    if(!trimmed)continue;
    const head=prefix(value), starts=observeStart(runtime,entry.line,head);
    const continuation=frame.test(head.message.trim());
    const trace=exception.test(head.message.trim())||continuation;
    const marked=Boolean(head.severity||head.stamp||starts);
    if(pending&&((continuation&&head.severity===pending.head.severity)||!marked&&(trace||/^\s/.test(value)||/^(?:[-*]\s|A potential solution|More details:|Reason:|Details:|Failure message:|Exception message:|Mod File:)/i.test(trimmed)))){
      pending.end=entry.end;pending.endLine=entry.line;
      if(trace)pending.trace=true;
      continue;
    }
    finish();
    if(starts||/^(?:INFO|TRACE|DEBUG|MESSAGE)$/.test(head.severity)&&!bareFault.test(head.message))continue;
    if(!head.severity&&!trace&&!bareFault.test(head.message)&&!heap.test(head.message)&&!nativeMemory.test(head.message)&&!graphics.test(head.message)&&!dependency.test(head.message)&&!refmap.test(head.message)&&!failedSubject(head.message.trim())&&!/^(?:Missing block model:|Detected duplicate libraries in version file:)/i.test(head.message))continue;
    // A standalone frame or final error counter is not a failure.
    if(!head.severity&&/^(?:at\s+|\.{3}\s+\d+\s+more|(?:no|0)\s+(?:errors?|warnings?))/i.test(trimmed))continue;
    pending={line:entry.line,start:entry.start,end:entry.end,endLine:entry.line,firstEnd:entry.end,head,trace,runIndex:runtime.starts.length||1};
  }
  finish();
}

function crashReport(log,text,runtime,groups,jvm) {
  const crash={
    sourceId:log.id,runId:log.runId,kind:jvm?'jvm':'minecraft',text,
    pid:null,time:null,thread:null,threadId:null,signal:null,frame:null,exception:null,nativeLibrary:null,
    exceptions:[],stackTrace:[],nativeFrames:[],nativeLibraries:[],memory:[],graphics:[],dependencies:[],system:{}
  };
  const libs=new Set(),proof=[];
  let nextFrame=false,section='',nativeFailure='',headline='',desc='',topCause='',primary='',faultLine,causeDepth=Infinity;
  for(const entry of lines(text)){
    const raw=entry.value.trim(), value=raw.replace(/^#\s*/,'');
    let m,important=false;
    if(!value){section='';continue;}
    if(!headline&&/^(?:A fatal error|.*?Minecraft Crash Report|There is insufficient memory|An unexpected error)/i.test(value.slice(0,200)))headline=value;
    if(!crash.pid&&(m=/\bpid\s*[=:]\s*(\d{1,12})\b/i.exec(value)))crash.pid=Number(m[1]);
    if(!crash.threadId&&(m=/\btid\s*[=:]\s*(\d{1,12})\b/i.exec(value)))crash.threadId=Number(m[1]);
    if(!crash.time&&(m=/^Time:\s*(.+)$/i.exec(value))) {
      crash.time=m[1].split(/\s+elapsed time:/i)[0].trim();
      const duration=/elapsed time:\s*([\d.]+)\s+seconds/i.exec(value);
      if(duration&&Number.isFinite(Number(duration[1])))crash.elapsedSeconds=Number(duration[1]);
    }
    if(!crash.signal&&(!jvm||entry.line<=80&&raw.startsWith('#'))&&(m=/\b(EXCEPTION_[A-Z_]+|SIG[A-Z]{3,15}|0x[cC]0000005)\b/.exec(value))) {
      crash.signal=m[1];crash.signalDetail=value;important=true;faultLine=entry.line;
    }
    if(!crash.thread&&(m=/^(?:Current thread\b.*?\b(?:JavaThread|Thread)\s+"([^"]+)"|Current thread\b[^"]{0,180}"([^"]+)"|Thread:\s*(.+))/.exec(value))){
      crash.thread=m[1]||m[2]||m[3];important=true;
      const id=/\bid=(\d{1,12})\b/.exec(value);
      if(!crash.threadId&&id)crash.threadId=Number(id[1]);
    }
    if(nextFrame){crash.frame=value;nextFrame=false;important=true;}
    if(/^Problematic frame:/i.test(value)){
      const inline=value.slice(value.indexOf(':')+1).trim();
      if(inline)crash.frame=inline;else nextFrame=true;
      important=true;
    }
    if((m=/^(?:JRE version|Java Version):\s*(.+)/i.exec(value)))runtime.javaVersion=m[1];
    if((m=/^(?:Java VM|Java VM Version):\s*(.+)/i.exec(value)))runtime.javaVm=m[1];
    if((m=/^Minecraft Version:\s*(.+)/i.exec(value)))runtime.gameVersion=m[1];
    if((m=/^(Fabric Loader|Quilt Loader|NeoForge|Forge|fabricloader):\s*(?:Fabric Loader )?([\d.][\w.+-]*)/i.exec(value))){
      runtime.loader=m[1];runtime.loaderVersion=m[2];
    }
    if((m=/^(OS|Operating System|CPU|CPUs|Processor Name|Host|Backend library|Launched Version):\s*(.+)/i.exec(value))&&m[1].toLowerCase()!=='host')
      crash.system[m[1]]=m[2];
    if(/^Description:\s*/i.test(value)){desc=value.slice(value.indexOf(':')+1).trim();important=true;}
    // Historical exceptions in the JVM event ring are not the reason for
    // this crash. Only use the fatal header to select a JVM failure type.
    const fatalHeader=!jvm||entry.line<=80&&raw.startsWith('#');
    if(fatalHeader&&nativeMemory.test(value)&&(!nativeFailure||/^Native memory allocation/i.test(value))){nativeFailure=value;important=true;}
    if(fatalHeader&&!primary&&heap.test(value)){primary=value;important=true;}
    if(nativeMemory.test(value)||heap.test(value)||/^(?:Memory:|Memory limit:|Heap:|Max Heap Size:|Native memory|[A-Za-z ]{0,60}(?:physical memory|swap memory|virtual memory)\b)/i.test(value))crash.memory.push(value);
    if(graphics.test(value)||/^(?:GPU:|Graphics card|GL Caps:|Backend API:|OpenGL:|Renderer:|Display size:|Driver version:)/i.test(value))crash.graphics.push(value);
    if(dependency.test(value)||/^(?:Mod File:|Failure message:|Missing or unsupported)/i.test(value))crash.dependencies.push(value);
    if((m=/^(?:Caused by:|Suppressed:|Wrapped by:|Exception message:)\s*(.+)$/.exec(value))||exception.test(value)){
      const cause=m?.[1]||value;
      crash.exceptions.push({line:entry.line,message:cause,relation:m?value.slice(0,value.indexOf(':')):'exception'});
      const depth=entry.value.indexOf(raw);
      if(/^Caused by:/.test(value)&&depth<=causeDepth){topCause=cause;causeDepth=depth;}
      if(!crash.exception)crash.exception=cause;
      important=true;
    }
    if(/^Native frames:/.test(value)){section='native';continue;}
    if(/^Java frames:|^Stacktrace:|^Stack trace:/.test(value)){section='java';continue;}
    if(section==='native'&&/^[VCJjvA]\s/.test(value))crash.nativeFrames.push(value);
    else if(section==='java'&&/^[VCJjvA]\s/.test(value)||frame.test(value)||exception.test(value))crash.stackTrace.push(value);
    if(/^(?:[VCJjvA]\s|0x[\da-f]+\s*-|\[?0x[\da-f]+\]? )/i.test(value)){
      const lib=libraryName(value);
      if(lib)libs.add(lib);
    }
    if(important&&proof.length<10)proof.push(evidence(log,entry.line,entry.line,entry.value,1));
  }
  if(jvm&&!crash.pid){
    const filenamePid=/hs_err_pid(\d{1,12})\.log/i.exec(log.name||'');
    if(filenamePid)crash.pid=Number(filenamePid[1]);
  }
  if(crash.pid)runtime.pid=crash.pid;
  if(crash.time)runtime.time=crash.time;
  if(crash.elapsedSeconds!=null)runtime.elapsedSeconds=crash.elapsedSeconds;
  if(crash.frame)crash.nativeLibrary=libraryName(crash.frame);
  if(crash.nativeLibrary)libs.add(crash.nativeLibrary);
  crash.nativeLibraries=[...libs];
  crash.description=desc||headline||null;
  const requested=/failed to (?:allocate|map|commit) (\d{1,15}) bytes/i.exec(nativeFailure);
  if(requested)crash.requestedBytes=Number(requested[1]);
  crash.rootCause=(jvm&&(nativeFailure||primary||crash.signalDetail))||topCause||nativeFailure||primary||crash.exception||crash.signalDetail||desc||null;
  crash.faultLine=faultLine||crash.exceptions[0]?.line||proof[0]?.line||1;
  if(!proof.length&&text)proof.push(evidence(log,1,1,text.split('\n',1)[0],1));
  const cause=crash.rootCause||crash.frame||headline;
  const detail=cause?cause.slice(0,320):'Der Bericht ist unvollständig. Die Ursache bleibt offen.';
  let problem;
  if(nativeFailure||primary)problem=memoryAdvice(!!nativeFailure);
  else if(crash.dependencies.length&&!jvm&&dependency.test(cause+' '+desc))problem=describe('crash-dependency','confirmed','Start wegen einer Abhängigkeit abgebrochen',detail,'Angegebene Mindestversionen, installierte Bibliotheken und den Loader miteinander vergleichen.');
  else problem=describe(jvm?'jvm-crash':'minecraft-crash','confirmed',
    jvm?'Java-Absturz'+(crash.signal?' · '+crash.signal:''):'Minecraft-Absturz'+(desc?' · '+desc.slice(0,130):''),
    detail,'Die erste Ausnahme und die letzte Ursache im Bericht prüfen. Den Spielstart mit den zugehörigen Loader-Meldungen vergleichen.');
  groups.add({...problem,crash:true,signature:signature([log.id,crash.pid,cause].join('|')),evidence:proof});
  if(crash.nativeLibrary||graphics.test(cause)){
    const gpu=graphicsDll.test(crash.nativeLibrary||'')||graphics.test(cause);
    groups.add({...describe(gpu?'crash-graphics':'crash-native','probable',
      gpu?'Grafiksystem als mögliche Ursache':'Native Bibliothek am Absturz beteiligt',
      (crash.nativeLibrary?'Die fehlerhafte Ausführung lag in '+crash.nativeLibrary+'. ':'Die Fehlermeldung betrifft das Grafiksystem. ')+'Das belegt noch keinen Fehler einer bestimmten Mod.',
      gpu?'Grafiktreiber und Shader-Kompatibilität prüfen. Einen Vergleich in einer Profilkopie ohne Shader durchführen.':'Die zugehörige Bibliotheksversion prüfen und den nativen Stack mit anderen Abstürzen vergleichen.'),
      signature:signature(log.id+'|'+(crash.frame||cause)),evidence:proof});
  }
  return crash;
}
function libraryName(value) {
  return /(?:^|[\s\\/\[])([a-z0-9_+.-]{1,200}\.(?:dll|dylib|so(?:\.\d+)*))(?=$|[\s+\]])/i.exec(value)?.[1]||null;
}

function analyze(log,text) {
  const runtime={starts:[],omittedEvidence:0,omittedFindings:0};
  // HotSpot compiler replay files contain class dictionaries, not emitted errors.
  if(log.kind==='replay')return {findings:[],crashes:[],runtime:{...runtime,compilerReplay:true}};
  const groups=collector(runtime),crashes=[];
  const header=text.slice(0,4096);
  const jvm=/^#\s*(?:A fatal error has been detected by the Java Runtime|There is insufficient memory for the Java Runtime)/im.test(header)||
    log.kind==='jvm'&&/^(?:#\s*)?(?:EXCEPTION_[A-Z_]+|SIG[A-Z]{3,15}\b|Problematic frame:|Native memory allocation .*failed|Internal Error\b)/im.test(header);
  if(jvm||/^---+ Minecraft Crash Report/im.test(header)){
    if(text.trim())crashes.push(crashReport(log,text,runtime,groups,jvm));
  }else logEvents(log,text,runtime,groups);
  return {findings:groups.values(),crashes,runtime};
}
module.exports={analyze};
