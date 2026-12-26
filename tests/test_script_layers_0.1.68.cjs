'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const layers = require('../src/asset-layers');

const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
const relative = 'Data/Scripts/SAMFormer/SAMFormerMain.pex';
const oldData = Buffer.from('SAMFormer NG 2.1 script');
const newData = Buffer.from('EAP patch script');

(async () => {
  assert.equal(layers.isScript(relative), true);
  assert.equal(layers.isAsset(relative), true);
  assert.equal(layers.isScript('Data/Scripts/SAMFormer/SAMFormerMain.psc'), false);
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'modharbor-script-layer-'));
  try {
    const files = path.join(base, 'files');
    await fs.mkdir(path.dirname(path.join(files, relative)), {recursive: true});
    await fs.writeFile(path.join(files, relative), oldData);
    const oldId = 'mod-' + 'a'.repeat(24), newId = 'mod-' + 'b'.repeat(24);
    const manifest = {schema: 7, assetLayers: 1, toolConfigLayers: 1,
      bodySlideResourceLayers: 1, f4seConfigLayers: 1, aafXmlLayers: 1,
      pluginLayers: 1, mods: {[oldId]: {id: oldId, name: 'SAMFormer NG', enabled: true,
        assetPriority: 0, files: [{path: relative, sha256: sha256(oldData), size: oldData.length}]}}};
    const record = {id: newId, name: 'EAP', enabled: true, files: []};
    const paths = {base, files};
    const write = async (file, data) => {await fs.mkdir(path.dirname(file), {recursive: true}); await fs.writeFile(file, data);};
    const result = await layers.install({paths, manifest, record,
      mapped: [{path: relative, data: newData}],
      review: async ({conflicts}) => {assert.equal(conflicts[0].path, relative); return 'incoming';}, write});
    assert.equal(result.mapped.length, 0);
    assert.equal(record.assetPriority > 0, true);
    assert.deepEqual(await fs.readFile(path.join(base, 'asset-cache', sha256(oldData))), oldData);
    manifest.mods[newId] = record;
    const installChanges = await result.finish();
    assert.equal(manifest.schema, 8);
    assert.equal(manifest.scriptLayers, 1);
    assert.equal(installChanges.some(c => c.path === `files/${relative}` && c.data.equals(newData)), true);
    await fs.writeFile(path.join(files, relative), newData);
    const disableChanges = await layers.mutate({paths, manifest, id: newId, enabled: false, write});
    assert.equal(disableChanges.some(c => c.path === `files/${relative}` && c.data.equals(oldData)), true);
    console.log('Script migration, priority and restoration passed');
  } finally {
    assert.equal(path.dirname(base), os.tmpdir());
    await fs.rm(base, {recursive: true, force: true});
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
