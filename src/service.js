'use strict';
const path = require('node:path');
const { Catalog } = require('./catalog');
function createService({ dataDir, getNexusKey, onProgress = () => {} } = {}) {
  const catalog = new Catalog({ cacheDir: path.join(dataDir, 'cache'), getNexusKey });
  return {
    catalog,
    async search(opts) { onProgress({ phase: 'catalog', message: 'Mod-Quellen werden abgefragt …' }); return catalog.search(opts); },
    async versions(opts) { return catalog.versions(opts); },
  };
}
module.exports = { createService };
