const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require('node:path').join(__dirname,'../main.js'), 'utf8');
const start = source.indexOf("'clipboard.copyCode':");
const end = source.indexOf("\n 'settings.save':", start);
assert(start >= 0 && end > start, 'clipboard handler not found');
const expression = source.slice(start + "'clipboard.copyCode':".length, end).trim().replace(/,$/, '');
let saved = '';
const clipboard = {
  writeText(value) { saved = value; },
  readText() { return 'temporary clipboard readback error'; },
};
const copyCode = vm.runInNewContext(`(${expression})`, { clipboard, Error });

(async () => {
  const thunderstore = '00000000-0000-4000-8000-000000000001';
  await copyCode({ text: thunderstore });
  assert.equal(saved, thunderstore);
  await copyCode({ text: 'MHC3.test-code_123' });
  assert.equal(saved, 'MHC3.test-code_123');
  await assert.rejects(copyCode({ text: 'not-a-code' }), /Ungültiger Code/);
  clipboard.writeText = () => { throw new Error('clipboard busy'); };
  await assert.rejects(copyCode({ text: thunderstore }), /clipboard busy/);
  console.log('Clipboard: gültige Codes kopiert; falscher Rücklesewert erzeugt keinen Fehler; Schreibfehler bleibt sichtbar.');
})().catch(error => { console.error(error); process.exitCode = 1; });
