'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const source = readFileSync(require.resolve('../app.js'), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));
function section(start, end) {
  const i = source.indexOf(start), j = source.indexOf(end, i + 1);
  assert.ok(i >= 0 && j > i, start);
  return source.slice(i, j);
}
// Real page entry, render functions, actions and DOM helpers. Only DOM, unrelated
// navigation and the preload bridge are simulated. No game/profile data is used.
const script = section('  const $ = ', '  const fmtNumber') +
  section('  function go(', '  function artwork(') +
  section('  function makeHeader(', '  function renderNexusTasks(') +
  section('  function empty(', '  function textField(') +
  section('  function render() {', '  function renderLibrary(');

function harness(api, profiles = [{id:'a', name:'Eins'}, {id:'b', name:'Zwei'}]) {
  class Node {
    constructor(tag) {
      this.tag = tag; this.children = []; this.dataset = {}; this.events = {};
      this.attrs = {}; this.className = ''; this.isConnected = true;
    }
    setAttribute(k,v) { this.attrs[k] = v; }
    set innerHTML(markup) { assert.match(markup,/^<svg [^]*<\/svg>$/); }
    set textContent(value) { this.children = [String(value)]; }
    get textContent() { return this.children.map(n=>typeof n === 'string'?n:n.textContent).join(' '); }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    addEventListener(name,fn) { this.events[name] = fn; }
    fire(name = 'click') { assert.ok(this.events[name], name); return this.events[name](); }
    disclose() { this.open = true; this.fire('toggle'); return this; }
    focus() { document.activeElement = this; }
    get nodes() { return this.children.flatMap(n=>typeof n === 'string'?[]:[n,...n.nodes]); }
    querySelectorAll(selector) {
      if(selector === '[data-diag-key]')return this.nodes.filter(n=>n.dataset.diagKey);
      if(selector === '[data-icon]')return [];
      if(selector === '.diagnostic-controls')return this.nodes.filter(n=>n.className.includes('diagnostic-controls'));
      if(selector === '.diagnostic-controls select')return this.nodes.filter(n=>n.tag === 'select');
      throw Error(selector);
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0]; }
  }
  const document = new Node('document'), host = new Node('main');
  document.createElement = tag => new Node(tag);
  document.querySelector = s => s==='#content'?host:host.querySelector(s);
  document.append(host);
  const messages = [], state = {bootstrap:{profiles}}, noop = () => {};
  const env = {document,state,api,toast:(...args)=>messages.push(args),guide:null,renderNav:noop,
    renderPageTools:noop,allProfiles:()=>profiles,gameLabel:()=>'Minecraft'};
  const app = Function(...Object.keys(env), '"use strict";let searchSequence=0;'+script+
    '\nreturn {go,render,loadDiagnostics};')(...Object.values(env));
  const key = name => host.nodes.find(n=>n.dataset.diagKey===name);
  app.go('diagnostics');
  return {host,key,app,messages,state,document};
}

function report(id) {
  return {profile:{id,modCount:1},counts:{bereitgestellt:1},summary:'Bericht '+id,coverage:'Keine Ladegarantie',
    process:{status:'running',profileMatch:false},mods:[{name:'Sodium',version:'1',status:'bereitgestellt',reason:'Installiert'}],
    findings:[],runs:[],crashes:[],logs:[]};
}

test('Diagnose → Profilwechsel ignoriert verspätete Antworten und zeigt Fehler mit Wiederholen',async()=>{
  let release,fail = false;
  const {host,key,state} = harness(async (name,p)=>{
    if(name==='diagnostics.liveStatus')return {active:false};
    assert.equal(name,'diagnostics.report');
    if(p.profileId==='a')return new Promise(resolve=>{release=resolve;});
    if(fail)throw Error('Lesefehler');
    return report(p.profileId);
  });
  assert.match(host.textContent,/Bericht wird erstellt/);
  await settle();
  key('profile').value='b'; key('profile').fire('change');
  await settle();
  release(report('a')); await settle();
  assert.equal(state.diagnosticReport.profile.id,'b');
  assert.match(host.textContent,/Bericht b/);
  assert.match(host.textContent,/Keine bekannten Logdateien/);
  assert.match(host.textContent,/Profilzuordnung ungeklärt/);
  fail=true; await key('check').fire();
  assert.match(host.textContent,/Lesefehler/); assert.match(host.textContent,/Bericht b/);
  assert.ok(host.nodes.some(n=>n.attrs.role==='alert'));
  fail=false; await key('check').fire();
  assert.doesNotMatch(host.textContent,/Lesefehler/);
});

test('Absturz vor Warnung, alle Gruppen, Quellen und Details als Text, Live behält Fokus und Leseposition',async()=>{
  const data = report('a'), stack='<img onerror=alert()>\n'+ 'x'.repeat(8000)+'\nCaused by: Test';
  data.collection={partial:true,warnings:['Dateigrenze erreicht']};
  data.findings=Array.from({length:85},(_,i)=>({id:i+1,category:'info',title:'Hinweis '+i,detail:'Info'}));
  for(const category of ['compatibility','configuration','probable','confirmed'])data.findings.push({id:category,category,title:category,detail:'Erklärung'});
  data.findings.push({id:'jvm',category:'confirmed',title:'JVM-Fehler',detail:'Absturz',action:'Treiber prüfen',count:3,
    evidence:[{sourceId:'src',runId:'historic',line:9,endLine:11,text:stack}]});
  data.logs=[{id:'src',name:'hs_err_pid81.log',status:'partial',runId:'historic',recentLines:['Testende']}];
  data.crashes=[{sourceId:'src',nativeLibrary:'test.dll',text:'Vollständiger Bericht'}];
  data.runs=[{id:'historic',confidence:'likely',label:'Historisch',pid:81}];
  const {host,key,app,document}=harness(async name=>name==='diagnostics.report'?data:{active:true,profileId:'a'});
  await settle();
  assert.match(host.textContent,/JVM-Fehler.*3 Mal.*Bestätigter Fehler.*Wahrscheinliche Ursache.*Konfigurationswarnung.*Kompatibilität.*Information.*Hinweis 84/);
  assert.match(host.textContent,/Dateigrenze erreicht/);
  assert.doesNotMatch(host.textContent,/Caused by/);
  key('finding-jvm').disclose();
  assert.match(host.textContent,/Treiber prüfen.*hs_err_pid81.log.*Zeile 9–11.*Historisch.*PID 81.*wahrscheinlich/);
  assert.equal(key('finding-jvm-0').textContent,stack);
  assert.match(host.textContent,/1 von 3 Fundstellen.*Bibliothek · test\.dll/s);
  key('finding-jvm-0-crash').disclose();
  assert.match(host.textContent,/Vollständiger Bericht/);
  key('log-src').disclose(); assert.match(host.textContent,/Testende/);
  key('finding-jvm-0').scrollTop=196; key('finding-jvm-0').focus();
  await app.loadDiagnostics(true);
  assert.equal(key('finding-jvm-0').scrollTop,196);
  assert.equal(document.activeElement,key('finding-jvm-0'));
  assert.equal(key('finding-jvm-0-crash').open,true);
});

test('Live-Start, Profilhinweis, Stop, JSON, ZIP, Speicherabbruch und Fehler',async()=>{
  let live={active:true,profileId:'b'},cancel=true,fail=false;
  const calls=[];
  const {host,key,messages}=harness(async (name,p)=>{
    calls.push([name,p]);
    if(name==='diagnostics.report')return {...report(p.profileId),live:{events:[{pid:42,summary:'Prozess gestartet'}]}};
    if(name==='diagnostics.liveStart')live={active:true,profileId:p.profileId};
    if(name==='diagnostics.liveStop')live={active:false};
    if(name==='diagnostics.export'){
      if(fail)throw Error('Kein Zugriff');
      return cancel?{cancelled:true}:{path:'test.'+p.format,report:report(p.profileId)};
    }
    return live;
  });
  await settle();
  assert.match(host.textContent,/anderes Profil/);
  await key('json').fire(); assert.equal(messages.length,0);
  cancel=false;
  for(const format of ['json','zip']){
    await key(format).fire();
    assert.deepEqual(calls.at(-1),['diagnostics.export',{profileId:'a',format}]);
    assert.ok(messages.at(-1)[0].endsWith('test.'+format));
  }
  fail=true;await key('zip').fire();assert.deepEqual(messages.at(-1),['Kein Zugriff',true]);
  await key('live').fire();
  assert.match(host.textContent,/Live-Diagnose beenden.*Live-Diagnose aktiv.*PID 42.*Prozess gestartet/);
  await key('live').fire();
  assert.match(host.textContent,/Live-Diagnose starten/);
  assert.deepEqual(calls.filter(([n])=>/live(Start|Stop)/.test(n)),[
    ['diagnostics.liveStart',{profileId:'a'}],['diagnostics.liveStop',{profileId:'a'}]]);
});

test('Leeres Profilverzeichnis und Fehler beim ersten Aufruf lösen keine Wiederholungsschleife aus',async()=>{
  let calls=0;
  const api=async name=>{if(name==='diagnostics.liveStatus')return {};calls++;throw Error('Datei gesperrt');};
  assert.match(harness(api,[]).host.textContent,/Erstelle zuerst ein Profil/);
  const {host}=harness(api);await settle();
  assert.equal(calls,1);
  assert.match(host.textContent,/Datei gesperrt/);
  assert.doesNotMatch(host.textContent,/Bericht wird erstellt/);
});

test('Stop bleibt bei Lesefehler erreichbar, fehlender Live-Status verdeckt keinen Bericht',async()=>{
  let live=true;
  const {key,host}=harness(async name=>{
    if(name==='diagnostics.liveStop'){live=false;return {active:false};}
    if(name==='diagnostics.liveStatus'&&live)return {active:true,profileId:'a'};
    if(name==='diagnostics.report'&&!live)return report('a');
    throw Error('Lesefehler');
  });
  await settle();
  assert.match(host.textContent,/Live-Diagnose beenden.*Lesefehler/);
  await key('live').fire();
  assert.match(host.textContent,/Live-Diagnose starten.*Live-Status.*Bericht a/);
});
