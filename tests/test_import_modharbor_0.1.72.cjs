'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const AdmZip = require('../node_modules/adm-zip');
const { Installer } = require('../src/installer');

(async () => {
  const base = await fs.mkdtemp(path.join(require('node:os').tmpdir(),'mh-import-'));
  await fs.mkdir(base, { recursive: true });
  try {
    const zip = new AdmZip();
    zip.addFile('Data/TestSpeed.esp', Buffer.from('test plugin'));
    const archive = path.join(base, 'speed.zip');
    await fs.writeFile(archive, zip.toBuffer());
    const profile = { id: 'test-profile', gameId: 'fallout4', name: 'Test', mods: [] };
    const installer = new Installer({ dataDir: base, scanner: async () => ({ status: 'no-threat-detected' }), scanRequired: true, getGame: () => ({ id: 'fallout4' }) });
    const record = await installer.importArchive({profile,filePath:archive});
    assert.equal(record.bytes, (await fs.stat(archive)).size);
    assert.equal(record.files.length, 1);
    assert.equal(record.files[0].path, 'Data/TestSpeed.esp');
    assert.equal(await fs.readFile(path.join(base,'profiles','test-profile','files','Data','TestSpeed.esp'),'utf8'),'test plugin');
    console.log('streamed local ZIP import passed');
  } finally { await fs.rm(base, { recursive: true, force: true }); }
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
