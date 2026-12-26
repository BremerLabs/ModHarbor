'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const layers = require('../src/asset-layers');

const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
const oldData = Buffer.from('<aaf source="base"/>');
const newData = Buffer.from('<aaf source="uap"/>');
const relative = 'Data/AAF/AAF_equipmentSetData.xml';

(async () => {
  assert.equal(layers.isAafXml(relative), true);
  assert.equal(layers.isAsset(relative), true);
  assert.equal(layers.isAsset('Data/Other/config.xml'), false);
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'modharbor-aaf-'));
  try {
    const files = path.join(base, 'files');
    await fs.mkdir(path.dirname(path.join(files, relative)), {recursive: true});
    await fs.writeFile(path.join(files, relative), oldData);
    const oldId = 'mod-' + 'a'.repeat(24);
    const newId = 'mod-' + 'b'.repeat(24);
    const manifest = {schema: 5, assetLayers: 1, toolConfigLayers: 1,
      bodySlideResourceLayers: 1, f4seConfigLayers: 1,
      mods: {[oldId]: {id: oldId, name: 'AAF', enabled: true, assetPriority: 0,
        files: [{path: relative, sha256: sha256(oldData), size: oldData.length}]}}};
    const record = {id: newId, name: 'UAP', enabled: true, files: []};
    let reviewed = false;
    const result = await layers.install({paths: {base, files}, manifest, record,
      mapped: [{path: relative, data: newData}],
      review: async ({conflicts}) => { reviewed = true; assert.equal(conflicts[0].path, relative); return 'incoming'; },
      write: async (file, data) => { await fs.mkdir(path.dirname(file), {recursive: true}); await fs.writeFile(file, data); }});
    assert.equal(reviewed, true);
    assert.equal(result.mapped.length, 0);
    assert.equal(record.assetPriority > 0, true);
    assert.equal((await fs.readFile(path.join(base, 'asset-cache', sha256(oldData)))).equals(oldData), true);
    manifest.mods[newId] = record;
    const changes = await result.finish();
    assert.equal(manifest.schema, 8);
    assert.equal(manifest.scriptLayers, 1);
    assert.equal(manifest.aafXmlLayers, 1);
    assert.equal(changes.some(c => c.path === `files/${relative}` && c.data.equals(newData)), true);
    console.log('AAF XML migration and conflict priority passed');
  } finally { await fs.rm(base, {recursive: true, force: true}); }
})().catch(error => {console.error(error); process.exitCode = 1;});
