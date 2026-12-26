'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { downloadHandler } = require('../src/browser-downloads');
const { Catalog } = require('../src/catalog');
const { bananaSearch, bananaVersions } = require('../src/community');
const profile = { id: 'test', name: 'Test', gameId: 'minecraft', loader: 'fabric', gameVersion: '1.21.1', mods: [] };
const origin = 'https://mods.example.org/file';
class Item extends EventEmitter {
  constructor(values = {}) {
    super();
    Object.assign(this, { filename: 'test.jar', chain: [origin], bytes: 4, cancelCount: 0, resumes: 0 }, values);
  }
  getFilename() { return this.filename; }
  getURLChain() { return this.chain; }
  getTotalBytes() { return this.bytes; }
  getReceivedBytes() { return this.received ?? this.bytes; }
  setSavePath(file) { this.file = file; fs.writeFileSync(file, 'data'); }
  pause() { this.paused = true; }
  resume() {
    this.resumes++;
    this.emit('updated');
    if (this.finalChain) this.chain = this.finalChain;
    this.emit('done', {}, this.result || 'completed');
  }
  cancel() { this.cancelCount++; this.emit('done', {}, 'cancelled'); }
}
function harness(t, opts = {}) {
  const directory = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'source-probe-'));
  t.after(() => { assert.deepEqual(fs.readdirSync(directory), []); fs.rmdirSync(directory); });
  const errors = [], imports = [], webContents = { getURL: () => 'https://mods.example.org/' };
  const handler = downloadHandler({
    profile, directory, webContents, maxConcurrent: 1, timeout: 500, maxBytes: 16,
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    confirm: () => true, onError: e => errors.push(e.message),
    importFile: x => { assert.equal(fs.readFileSync(x.filePath, 'utf8'), 'data'); imports.push(x); },
    ...opts
  });
  const start = (item, sender = webContents) => handler({ preventDefault() { item.blocked = true; } }, item, sender);
  return { start, errors, imports };
}

test('Browser behält die Originaldatei und übergibt die Autorisierung nach Bestätigung', async t => {
  const item = new Item(), order = [];
  const ctx = harness(t, {
    authorize({ chain }) { order.push('authorize'); assert.deepEqual(chain, [origin]); return 'checked'; },
    confirm() { order.push('confirm'); return true; }
  });
  const operation = ctx.start(item);
  assert.equal(item.paused, true);
  await operation;
  assert.deepEqual(order, ['authorize', 'confirm']);
  assert.deepEqual(ctx.errors, []);
  assert.equal(ctx.imports[0].authorization, 'checked');
  assert.equal(ctx.imports[0].filename, 'test.jar');
  assert.equal(ctx.imports[0].profile, profile);
  assert.equal(item.resumes, 1);
  assert.equal(item.cancelCount, 0);
  assert.equal(item.listenerCount('done') + item.listenerCount('updated'), 0);
});
for (const stage of ['authorize', 'confirm']) {
  test('Timeout während ' + stage + ' gibt den Downloadplatz frei und ignoriert verspätete Zusage', async t => {
    let release, first = true;
    const pending = new Promise(resolve => { release = resolve; });
    const ctx = harness(t, { timeout: 40, [stage]: () => first ? pending : true });
    const old = new Item();
    await ctx.start(old);
    assert.match(ctx.errors[0], /Zeitüberschreitung/);
    assert.equal(old.cancelCount, 1);
    first = false;
    await ctx.start(new Item());
    release(true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(old.resumes, 0);
    assert.equal(ctx.imports.length, 1);
    assert.equal(ctx.errors.length, 1);
  });
}
test('Unterbrechung während Bestätigung beendet Auftrag sofort', async t => {
  const item = new Item();
  const ctx = harness(t, { confirm() { item.emit('done', {}, 'interrupted'); return new Promise(() => {}); } });
  await ctx.start(item);
  assert.match(ctx.errors[0], /unterbrochen/);
  assert.equal(item.resumes, 0);
  assert.equal(ctx.imports.length, 0);
});
test('Ablehnung beendet Download ohne Übernahme', async t => {
  const ctx = harness(t, { confirm: () => false }), item = new Item();
  await ctx.start(item);
  assert.equal(item.cancelCount, 1);
  assert.equal(item.resumes, 0);
  assert.deepEqual(ctx.errors, []);
  assert.deepEqual(ctx.imports, []);
});
test('Fehler beim Pausieren blockiert weder Aufräumen noch den nächsten Download', async t => {
  const ctx = harness(t), item = new Item({ pause() { throw Error('pause failed'); } });
  await ctx.start(item);
  assert.equal(item.blocked, true);
  assert.deepEqual(ctx.errors, ['pause failed']);
  await ctx.start(new Item());
  assert.equal(ctx.imports.length, 1);
});
test('Kein Import bei privaten Weiterleitungen, Übergröße oder abgebrochenem Transfer', async t => {
  const ctx = harness(t);
  for (const fields of [
    { chain: ['https://localhost/mod'] }, { finalChain: [origin, 'https://127.0.0.1/mod'] },
    { received: 17 }, { result: 'interrupted' }, { result: 'cancelled' },
    { filename: '../test.jar' }, { filename: 'setup.exe' }, { bytes: 17 }
  ]) await ctx.start(new Item(fields));
  assert.deepEqual(ctx.imports, []);
  assert.equal(ctx.errors.length, 8);
  assert.match(ctx.errors[2], /limit/);
  assert.match(ctx.errors[3], /unterbrochen/);
  assert.match(ctx.errors[4], /abgebrochen/);
});
test('Andere Webansicht, fehlende Berechtigung und Importfehler', async t => {
  let authorized = false;
  const ctx = harness(t, {
    authorize() { if (!authorized) throw Error('denied'); },
    importFile() { throw Error('failed'); }
  });
  const other = new Item();
  await ctx.start(other, {});
  assert.equal(other.file, undefined);
  await ctx.start(new Item());
  authorized = true;
  await ctx.start(new Item());
  assert.deepEqual(ctx.errors, ['denied', 'failed']);
});

test('Ohne abschließendes Electron-Ereignis bleibt bei Abbruch kein Platz belegt', { timeout: 3500 }, async t => {
  const ctx = harness(t);
  const stalled = new Item({ resume() {}, cancel() { this.cancelCount++; } });
  await ctx.start(stalled);
  assert.equal(stalled.cancelCount, 1);
  assert.equal(stalled.listenerCount('done') + stalled.listenerCount('updated'), 0);
  assert.match(ctx.errors[0], /Zeitüberschreitung/);
  await ctx.start(new Item());
  assert.equal(ctx.imports.length, 1);
  assert.equal(ctx.errors.length, 1);
});
test('Nur ein Download pro geführter Anforderung, bereits fertige Datei braucht weiter Zustimmung', async t => {
  let release;
  const ctx = harness(t, { confirm: () => new Promise(resolve => { release = resolve; }) });
  const first = new Item(), second = new Item();
  const pending = ctx.start(first);
  first.emit('done', {}, 'completed');
  await ctx.start(second);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(second.blocked, true);
  assert.match(ctx.errors[0], /bereits/);
  assert.equal(ctx.imports.length, 0);
  release(true);
  await pending;
  assert.equal(first.resumes, 0);
  assert.equal(ctx.imports.length, 1);
});
test('Browser trennt Abonnements, Spiel und Kartenformat vor dem Dateizugriff', async t => {
  for (const [options, filename] of [
    [{ profile: { ...profile, subscription: true } }, 'mod.jar'],
    [{ profile: { ...profile, gameId: 'fallout4' } }, 'mod.jar'],
    [{ kind: 'maps' }, 'world.jar'],
    [{ kind: 'maps', profile: { ...profile, gameId: 'repo' } }, 'world.zip']
  ]) {
    const ctx = harness(t, options);
    const item = new Item({ filename });
    await ctx.start(item);
    assert.equal(item.file, undefined);
    assert.equal(item.blocked, true);
    assert.equal(ctx.errors.length, 1);
  }
  const ctx = harness(t, { kind: 'maps', profile: { ...profile, gameId: 'houseflipper2' } });
  await ctx.start(new Item({ filename: 'map.house' }));
  assert.equal(ctx.imports.length, 1);
});

test('Katalog begrenzt Ursprung, Antwortgröße und Lebensdauer der Anfrage', async () => {
  const requests = [];
  const catalog = new Catalog({ fetch: async (url, opts) => {
    requests.push(opts);
    if (url.endsWith('timeout')) return new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(opts.signal.reason)));
    if (url.endsWith('blocked')) return new Response('denied', { status: 403 });
    if (url.endsWith('large')) return new Response('{}', { headers: { 'content-length': '1200' } });
    return new Response('{"ok":true}');
  } });
  const base = 'https://api.modrinth.com/v2/';
  await assert.rejects(catalog.request(origin), /Katalogadresse/);
  assert.equal(requests.length, 0);
  await assert.rejects(catalog.request(base + 'blocked'), /Zugriff verweigert/);
  await assert.rejects(catalog.request(base + 'large', { maxBytes: 32 }), /Größenlimit/);
  await assert.rejects(catalog.request(base + 'timeout', { timeout: 10 }), /langsam/);
  assert.equal(requests.every(x => x.signal.aborted && x.redirect === 'error'), true);
  assert.deepEqual(await catalog.request(base + 'ok'), { ok: true });
  assert.equal(requests.at(-1).signal.aborted, false);
});

const item = { id: 'root', name: 'Root', source: 'modrinth', gameId: 'minecraft' };
const dependency = { id: 'core', source: 'modrinth', versionId: 'v1', type: 'required' };
function setup(overrides = {}) {
  const catalog = new Catalog(), calls = [];
  catalog.request = async url => {
    calls.push(url);
    if (url.endsWith('/project/core')) return { id: 'core', title: 'Core' };
    if (url.endsWith('/version/v1')) return {
      id: 'v1', version_number: '1', name: 'Core', project_id: 'core', version_type: 'release',
      game_versions: ['1.21.1'], loaders: ['fabric'], files: [{ primary: true, filename: 'core.jar', url: origin }],
      ...overrides
    };
    throw Error('Unexpected request: ' + url);
  };
  const plan = dep => catalog.resolveInstallPlan({ item, version: { id: 'v2', dependencies: [dep] }, profile });
  return { catalog, plan, calls };
}
test('Modrinth lädt festgelegte Zusatzversion direkt, auch ohne Projektkennung', async () => {
  for (const id of ['core', '']) {
    const { plan, calls } = setup();
    const result = await plan({ ...dependency, id });
    assert.deepEqual(result.map(x => x.version.id), ['v1', 'v2']);
    assert.equal(calls.length, 2);
  }
});
test('Modrinth lehnt vertauschte Projekt- oder Versionskennung und unpassende Loader ab', async () => {
  for (const fields of [{ id: 'other' }, { project_id: 'other' }, { loaders: ['forge'] }]) {
    const { plan } = setup(fields);
    await assert.rejects(plan(dependency), /Projekt|Loader|forge/i);
  }
});
test('Installationsplan bindet Mod ans gewählte Spiel und Projekt', async () => {
  const { catalog } = setup();
  await assert.rejects(catalog.resolveInstallPlan({ profile, item: { ...item, gameId: 'repo' }, version: {} }), /Spiel/);
  await assert.rejects(catalog.resolveInstallPlan({ profile, item, version: { projectId: 'other' } }), /Projekt/);
});
test('GameBanana filtert spielübergreifende, private und fremde Einträge einschließlich des Feeds', async () => {
  const row = { _idRow: 1, _sModelName: 'Mod', _aGame: { _idRow: 5518 } };
  const catalog = { request: async () => ({ _aRecords: [row, { ...row, _idRow: 2, _aGame: { _idRow: 4507 } },
    { ...row, _idRow: 3, _aGame: undefined }, { ...row, _bIsPrivate: true }, { ...row, _sModelName: 'Sound' }] }) };
  assert.deepEqual((await bananaSearch(catalog, 'fallout4', '')).map(x => x.id), ['1', '3']);
  assert.deepEqual((await bananaSearch(catalog, 'fallout4', 'test')).map(x => x.id), ['1']);
  await assert.rejects(bananaVersions({ request: async () => row }, { id: '2', gameId: 'fallout4' }), /Projekt/);
});
test('GameBanana, Nexus und GitHub bieten Archivformate für das passende Spiel an', async () => {
  const files = ['a.jar', 'b.zip', 'c.7z', 'd.rar', 'e.exe'];
  const catalog = new Catalog({ getNexusKey: () => 'offline-test' });
  catalog.request = async url => {
    if (url.includes('github')) return [{ assets: files.map((name, id) => ({ name, id })) }];
    if (url.includes('nexusmods')) return { files: files.map((file_name, file_id) => ({ file_name, file_id })) };
    return { _idRow: 1, _aGame: { _idRow: 5518 }, _aFiles: files.map((_sFile, _idRow) => ({ _sFile, _idRow })) };
  };
  for (const source of ['gamebanana', 'github', 'nexus']) {
    const { versions } = await catalog.versions({ item: { id: source === 'github' ? 'test/test' : '1', source, gameId: 'fallout4' } });
    assert.deepEqual(versions.filter(x => x.supported !== false).map(x => x.fileName).sort(), ['b.zip', 'c.7z', 'd.rar']);
  }
});
test('CurseForge holt ohne Profilfilter die erste Seite nur einmal und respektiert gesperrte Direktdownloads', async () => {
  const catalog = new Catalog(), calls = [];
  catalog.curseforge.request = async (endpoint, params) => {
    if (endpoint === '/v1/mods/3') return { data: { id: 3, gameId: 432, classId: 6, allowModDistribution: false } };
    calls.push(params);
    return { data: [{ id: 31, modId: 3, gameId: 432, fileName: 'mod.jar', isAvailable: true, downloadUrl: origin }] };
  };
  const { versions } = await catalog.versions({ item: { id: '3', gameId: 'minecraft', source: 'curseforge' } });
  assert.equal(calls.length, 1);
  assert.equal(versions[0].downloadUrl, '');
  assert.equal(versions[0].requiresWebsite, true);
  assert.equal(versions[0].supported, false);
});
