'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const AdmZip = require('../node_modules/adm-zip');
const { Profiles } = require('../src/profiles');
const { Groups } = require('../src/groups');
const { Installer } = require('../src/installer');
const { downloadHandler } = require('../src/browser-downloads');
const { validateInstalled } = require('../src/compatibility');
const { adapterFor } = require('../src/games');
const { atomicJSON } = require('../src/files');

// Load the real non-exported functions without starting Electron or the renderer.
const main = require.resolve('../main.js');
const backend = readFileSync(main, 'utf8');
const frontend = readFileSync(require.resolve('../app.js'), 'utf8');
function section(src, start, end) {
  const offset = src.indexOf(start), limit = src.indexOf(end, offset + 1);
  assert.ok(offset >= 0 && limit > offset, 'Missing code boundary: ' + start);
  return src.slice(offset, limit);
}
const importCode = section(backend, 'async function finishProfileInstall(', 'async function syncAll(') +
  section(backend, 'async function importBrowserFile(', 'const requirementContinuations=') +
  section(backend, 'async function keepLocalEnabled(', 'async function importOwnArchive(');
const renderCode = section(frontend, '  function renderDownloads(', '  function updateAIStatus(');
function bind(source, deps, name) {
  return Function(...Object.keys(deps), '"use strict";\n' + source + '\nreturn ' + name)(...Object.values(deps));
}
function render(downloads, profiles, selectedId) {
  const el = (type, cls, label) => ({
    type, cls, label, dataset: {}, children: [], append(...args) { this.children.push(...args); }
  });
  const noop = () => {};
  const root = el('main');
  const state = { gameId: 'minecraft', profileIds: { minecraft: selectedId }, bootstrap: { downloads, profiles } };
  const renderDownloads = bind(renderCode, {
    state, allProfiles: () => profiles, sourceNames: {}, makeHeader: noop, notice: noop, btn: noop,
    renderNexusTasks: noop, renderRequirementTasks: noop, svgNode: noop, fmtDate: noop, el,
    tag: (text, tone) => el('span', tone, text)
  }, 'renderDownloads');
  renderDownloads(root);
  const describe = n => !n ? '' : [n.label, ...n.children.map(describe)].filter(Boolean).join(' ');
  return root.children.find(n => n?.cls === 'table-list').children.map(describe);
}
function jar(version) {
  const zip = new AdmZip();
  zip.addFile('fabric.mod.json', Buffer.from(JSON.stringify({schemaVersion: 1, id: 'example', version})));
  zip.addFile('example/Example.class', Buffer.from([202,254,186,190]));
  return zip.toBuffer();
}
async function fixture(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mh-ui-import-'));
  t.after(async () => {
    assert.equal(path.dirname(dataDir), path.resolve(os.tmpdir()));
    assert.match(path.basename(dataDir), /^mh-ui-import-[\w-]+$/);
    assert.equal((await fs.lstat(dataDir)).isSymbolicLink(), false);
    await fs.rm(dataDir, {recursive:true, force:true, maxRetries:4});
  });
  const profiles = new Profiles(dataDir);
  profiles.cleanupLater = () => {};
  const profile = await profiles.create({gameId:'minecraft', name:'Browser A', loader:'fabric', gameVersion:'1.21.1'});
  const selected = await profiles.create({gameId:'minecraft', name:'Auswahl B', loader:'fabric', gameVersion:'1.21.1'});
  const events = [], history = [], errors = [];
  const sendProgress = e => events.push(e);
  const installer = new Installer({dataDir, scanner:async () => ({status:'no-threat-detected'}), onProgress:sendProgress});
  const groups = new Groups({profiles, configs:{async restorePersonal(){}}});
  const deps = {profiles, groups, dataDir, installer, catalog:{}, downloadHistory:history, sendProgress, path, crypto,
    adapterFor, validateInstalled, atomicJSON, idle:async () => {}, exclusive:fn => fn(), require:createRequire(main),
    activeProfileId:selected.id};
  const importFile = bind(importCode, deps, 'importBrowserFile');
  const webContents = {getURL: () => 'https://example.org/mods/example'};
  const handler = downloadHandler({
    webContents, profile, directory:dataDir, lookup:async () => [{address:'93.184.216.34', family:4}],
    confirm:() => true, onError:e => errors.push(e),
    importFile:args => importFile({...args, sourceId:'local', sourceName:'Browser'})
  });
  async function receive(bytes) {
    const item = Object.assign(new EventEmitter(), {
      getFilename:() => 'test.jar', getTotalBytes:() => bytes.length, getReceivedBytes:() => bytes.length,
      getURLChain:() => ['https://example.org/test.jar'], setSavePath(file){ this.file = file; require('node:fs').writeFileSync(file, bytes, {flag:'wx'}); },
      pause(){}, resume(){ this.emit('done', {}, 'completed'); }, cancel(){ this.emit('done', {}, 'cancelled'); }
    });
    await handler({preventDefault(){}}, item, webContents);
    await assert.rejects(fs.stat(item.file), {code:'ENOENT'});
    if (errors.length) throw errors.shift();
  }
  return {dataDir, profile, selected, groups, profiles, installer, events, history, receive};
}
test('Browser A bleibt Ziel nach Wechsel zu B und ein deaktiviertes JAR bleibt beim Update deaktiviert', async t => {
  const {profile, selected, profiles, installer, receive, events, history, dataDir} = await fixture(t);
  const first = jar('1.0.0'), second = jar('2.0.0');
  await receive(first);
  const a = await profiles.get(profile.id);
  assert.equal(a.mods.length, 1);
  assert.equal(a.mods[0].enabled, true);
  assert.deepEqual(await fs.readFile(path.join(profiles.root(a.id),'mods','test.jar')), first);
  const disabled = await installer.toggle({profile:a, mod:a.mods[0], enabled:false});
  await profiles.update(a.id, {mods:[disabled]});
  await receive(second);
  const after = await profiles.get(profile.id);
  assert.equal(after.mods.length, 1);
  assert.equal(after.mods[0].enabled, false);
  assert.deepEqual(await profiles.get(selected.id), selected);
  assert.equal((await profiles.list()).length, 2);
  await assert.rejects(fs.stat(path.join(profiles.root(a.id),'mods','test.jar')), {code:'ENOENT'});
  assert.deepEqual(await fs.readFile(path.join(installer.paths(a).base,'disabled',disabled.id,'mods','test.jar')), second);
  assert.deepEqual(events.filter(e => e.phase === 'done').map(e => e.profileId), [a.id, a.id]);
  assert.match(events.at(-1).message, /Browser A.*deaktiviert/);
  const downloads = JSON.parse(await fs.readFile(path.join(dataDir, 'downloads.json'), 'utf8'));
  assert.equal(downloads.length, 2);
  assert.equal(downloads[0].modId, disabled.id);
  assert.equal(downloads[0].profileId, a.id);
  assert.equal(downloads[0].sha256, crypto.createHash('sha256').update(second).digest('hex'));
  const rows = render(downloads, await profiles.list(), selected.id);
  assert.match(rows[0], /Browser A.*deaktiviert/);
  assert.doesNotMatch(rows[0], /Auswahl B/);
  assert.match(rows[1], /durch eine andere Datei ersetzt/);
  assert.doesNotMatch(rows[1], /Im Profil deaktiviert/);
  assert.match(render([downloads[1]], [a, selected], selected.id)[0], /Ob das Spiel die Mod geladen hat, ist nicht geprüft/);
  assert.match(render([{...downloads[0], modId:undefined}], [after, selected], selected.id)[0], /Im Profil deaktiviert/);
  assert.match(render([downloads[0]], [selected], selected.id)[0], /Profil nicht mehr vorhanden/);
  assert.match(render([downloads[0]], [profile, selected], selected.id)[0], /Nicht mehr im Profil/);
});
test('Fehler bei der Übernahme erzeugt weder Erfolgsmeldung noch Verlauf und lässt beide Profile unverändert', async t => {
  const {profile, selected, profiles, groups, events, history, receive} = await fixture(t);
  groups.configs.restorePersonal = async () => { throw Error('simulierter Übernahmefehler'); };
  await assert.rejects(receive(jar('1.0.0')), /simulierter Übernahmefehler/);
  assert.deepEqual(await profiles.list(), [profile, selected]);
  assert.ok(events.some(e => e.phase === 'prepare'));
  assert.deepEqual(events.filter(e => e.phase === 'done'), []);
  assert.equal(history.length, 0);
});
test('Ein offenes Wiederherstellungsprotokoll blockiert den Browserimport vor dem Klonen', async t => {
  const {dataDir, profile, selected, profiles, events, receive} = await fixture(t);
  const journal = path.join(dataDir,'sync-journals',profile.id+'.json');
  await fs.mkdir(path.dirname(journal), {recursive:true});
  await fs.writeFile(journal, 'retain');
  const clone = t.mock.method(profiles, 'clone');
  await assert.rejects(receive(jar('1.0.0')), /Wiederherstellung/);
  assert.equal(clone.mock.callCount(), 0);
  assert.deepEqual(await profiles.list(), [profile, selected]);
  assert.equal(await fs.readFile(journal, 'utf8'), 'retain');
  assert.equal(events.length, 0);
});

for (const gameId of ['fallout4', 'steam-613100']) {
  test(gameId + ' meldet beim erneuten Browserimport die beibehaltene Deaktivierung', async t => {
    const {profiles, groups, dataDir, events} = await fixture(t);
    const original = await profiles.create({gameId,name:'Spiel A'});
    const receipt = {id:'download-1', gameId, profileId:original.id, fileName:'example.zip',
      source:'gamebanana', name:'Example', sha256:'b'.repeat(64), projectId:'100'};
    const mod = {id:'mod-example', name:receipt.name, source:receipt.source, projectId:receipt.projectId,
      hashes:{sha256:receipt.sha256}, enabled:false};
    await profiles.update(original.id, {mods:[mod]});
    const toggles = [];
    const installer = {
      importArchive:async () => ({...mod, enabled:true}),
      toggle:async args => {toggles.push(args);}
    };
    const downloadLibrary = {list:async () => [receipt], file:async () => 'synthetic',
      update:async (id, patch) => {assert.equal(id,receipt.id); Object.assign(receipt,patch);}};
    const stubs = {
      './src/native-conflict':{importWithNativeConflictReview:installer.importArchive},
      './src/houseflipper-install':{ensureLoader:async () => null}
    };
    const load = key => { assert.ok(Object.hasOwn(stubs,key), key); return stubs[key]; };
    const code = section(backend, 'async function installFalloutDownload(', 'async function importOwnArchive(');
    const run = bind(code, {profiles, groups, dataDir, downloadLibrary, installer, downloadHistory:[],
      catalog:{}, installOne:async () => {}, gameById:id => ({id}), require:load, path, atomicJSON,
      idle:async () => {}, validateInstalled, sendProgress:e => events.push(e)},
      gameId === 'fallout4' ? 'installFalloutDownload' : 'installHouseDownload');
    const result = await run(receipt.id, original.id);
    assert.equal(toggles.length, 1);
    assert.notEqual(toggles[0].profile.id, original.id);
    assert.equal(toggles[0].enabled, false);
    assert.equal((await profiles.get(original.id)).mods[0].enabled, false);
    assert.match(result.message, /deaktiviert/);
    assert.equal(events.at(-1).profileId, original.id);
    assert.match(events.at(-1).message, /deaktiviert/);
    assert.equal(receipt.status, 'installed');
    assert.doesNotMatch(receipt.message, /Beim Spielen wird die Mod bereitgestellt/);
    assert.match(render([receipt], await profiles.list(), original.id)[0], /Im Profil deaktiviert/);
  });
}

