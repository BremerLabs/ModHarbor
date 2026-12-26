'use strict';
const { supported } = require('./archive-formats');

const {bindingFor}=require('./games');
const NEXUS_DOMAINS = { repo: 'repo', minecraft: 'minecraft', fallout4: 'fallout4', supermarket: 'supermarkettogether', houseflipper2:'houseflipper2' };
const GAMEBANANA_GAMES = { repo: 23373, minecraft: 4507, fallout4: 5518 };
const clean = (value, max = 2000) => typeof value === 'string' ? value.slice(0, max) : '';
const text = value => clean(value, 40000).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

function publicUrl(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')
      || !u.hostname.includes('.') || /^(?:localhost|[\d.]+)$|:|\.(?:local|localhost|internal|lan|home)$/i.test(u.hostname)) return '';
    // Public artwork/project metadata must never persist transient credentials.
    u.search = ''; u.hash = '';
    return u.href.slice(0, 2000);
  } catch { return ''; }
}

function nexusFilter(gameId, query) {
  const domain = bindingFor(gameId,'nexus');
  if (!domain) throw new Error('Unbekanntes Nexus-Spiel.');
  const q = clean(query, 300).trim();
  const match = q.match(/^(?:https:\/\/)?(?:www\.)?nexusmods\.com\/(?:games\/)?([a-z0-9-]+)\/mods\/(\d+)(?:[/?#].*)?$/i);
  if (/nexusmods\.com/i.test(q) && !match) throw new Error('Bitte eine vollständige Nexus-Mod-Adresse oder eine numerische Mod-ID eingeben.');
  if (match && match[1].toLowerCase() !== domain) throw new Error('Die Nexus-Adresse gehört zu einem anderen Spiel.');
  const id = match?.[2] || (/^\d{1,12}$/.test(q) ? q : '');
  const filter = { gameDomainName: [{ value: domain, op: 'EQUALS' }] };
  if (id) filter.modId = [{ value: id, op: 'EQUALS' }];
  else if (q) filter.name = [{ value: q, op: 'WILDCARD' }];
  return { filter, domain, id, query: q };
}

async function nexusGame(catalog, gameId) {
  const domain = bindingFor(gameId,'nexus'), key = `nexus-game:${domain}`;
  if (catalog.memory.get(key)) return catalog.memory.get(key);
  const result = await catalog.request('https://api.nexusmods.com/v2/graphql', { method: 'POST', body: { query: 'query($domain: String!) { game(domainName: $domain) { id domainName } }', variables: { domain } } });
  const game = result.data?.game;
  if (result.errors?.length || !game || game.domainName !== domain || !/^\d{1,12}$/.test(String(game.id))) throw new Error('Nexus-Spielkennung konnte nicht aufgelöst werden.');
  catalog.memory.set(key, game); return game;
}
async function nexusSearch(catalog, gameId, query, {descriptionSearch=false}={}) {
  const { filter, domain, id, query: q } = nexusFilter(gameId, query);
  if(descriptionSearch && q && !id) { delete filter.name; filter.op='AND'; filter.filter=[{op:'OR',name:[{value:q,op:'WILDCARD'}],description:[{value:q,op:'MATCHES'}]}]; }
  // Nexus requires the numeric game ID specifically for per-game modId filters.
  if (id) filter.gameId = [{ value: String((await nexusGame(catalog, gameId)).id), op: 'EQUALS' }];
  const data = await catalog.request('https://api.nexusmods.com/v2/graphql', { method: 'POST',
    body: { query: 'query ModHarborSearch($filter: ModsFilter, $sort: [ModsSort!]) { mods(filter: $filter, sort: $sort, count: 50, offset: 0) { totalCount nodes { modId name author summary description pictureUrl downloads updatedAt game { domainName } } } }',
      variables: { filter, sort: q ? [{ relevance: { direction: 'DESC' } }] : [{ downloads: { direction: 'DESC' } }] } }, maxBytes: 5 * 1024 * 1024 });
  if (data.errors?.length || !Array.isArray(data.data?.mods?.nodes)) throw new Error('Nexus-Suche momentan nicht verfügbar. Bitte Webansicht öffnen oder später erneut versuchen.');
  return data.data.mods.nodes.filter(p => p.game?.domainName === domain && Number.isSafeInteger(p.modId) && p.modId > 0).map(p => ({
    id: String(p.modId), source: 'nexus', gameId, name: clean(p.name, 200), author: clean(p.author, 200), summary: text(p.summary),
    description: text(p.description), icon: publicUrl(p.pictureUrl), url: `https://www.nexusmods.com/${domain}/mods/${p.modId}`,
    downloads: Number(p.downloads) || 0, updated: clean(p.updatedAt, 100)
  }));
}

async function nexusVersions(catalog, item) {
  if (!/^\d{1,12}$/.test(item.id)) throw new Error('Ungültige Nexus-Mod-ID.');
  const game = await nexusGame(catalog, item.gameId);
  const result = await catalog.request('https://api.nexusmods.com/v2/graphql', { method: 'POST', body: {
    query: 'query($modId: ID!, $gameId: ID!) { modFiles(modId: $modId, gameId: $gameId) { fileId modId name version uri categoryId date sizeInBytes description detectedFileExtension game { domainName } } }',
    variables: { modId: item.id, gameId: String(game.id) } } });
  if (result.errors?.length || !Array.isArray(result.data?.modFiles)) throw new Error('Nexus-Dateiliste momentan nicht verfügbar. Bitte die Originalquelle öffnen.');
  return result.data.modFiles.sort((a,b) => (Number(b.date)||b.fileId) - (Number(a.date)||a.fileId)).filter(f => f.modId === Number(item.id) && f.game?.domainName === game.domainName && f.categoryId !== 6 && f.categoryId !== 7).slice(0, 100).map(f => {
    const identity=require('./nexus-file-identity').fileIdentity(f,item.gameId),filename=clean(identity.fileName,200);
    return { id: String(f.fileId), source: 'nexus', projectId: item.id, name: clean(f.name, 200), version: clean(f.version, 100), fileName: filename,...identity,
      fileSize: Number(f.sizeInBytes) || undefined, description: text(f.description), compatible: 'unknown', downloadUrl: '', requiresWebsite: true,
      supported:identity.supported, reason: 'Kompatibilität nicht verifiziert. Download auf Nexus bestätigen oder die Datei-API mit persönlichem Schlüssel und passenden Kontorechten verwenden.',
      url: `https://www.nexusmods.com/${game.domainName}/mods/${item.id}?tab=files&file_id=${f.fileId}` };
  });
}

function bananaIcon(p) {
  const image = p._aPreviewMedia?._aImages?.[0];
  return publicUrl(image?._sUrl || (image?._sBaseUrl && image?._sFile ? `${image._sBaseUrl}/${image._sFile220 || image._sFile}` : ''));
}
function bananaItem(p, gameId) {
  return { id: String(p._idRow), source: 'gamebanana', gameId, name: clean(p._sName, 200), author: clean(p._aSubmitter?._sName, 200),
    summary: text(p._sDescription || p._aRootCategory?._sName || 'Projekt und Dateien auf GameBanana'), description: text(p._sText || p._sDescription),
    icon: bananaIcon(p), url: `https://gamebanana.com/mods/${p._idRow}`, downloads: Number(p._nDownloadCount) || undefined,
    updated: p._tsDateModified ? new Date(p._tsDateModified * 1000).toISOString() : '' };
}
async function bananaProject(catalog, gameId, id) {
  if (!bindingFor(gameId,'gamebanana') || !/^\d{1,12}$/.test(String(id))) throw new Error('GameBanana-Projekt für dieses Spiel nicht verfügbar.');
  const p = await catalog.request(`https://gamebanana.com/apiv11/Mod/${id}/ProfilePage`, { maxBytes: 3 * 1024 * 1024 });
  if (String(p?._idRow) !== String(id)) throw new Error('GameBanana hat ein anderes Projekt geliefert.');
  if (Number(p._aGame?._idRow) !== bindingFor(gameId,'gamebanana')) throw new Error('Das GameBanana-Projekt gehört zu einem anderen Spiel.');
  if (p._bIsTrashed || p._bIsWithheld || p._bIsPrivate) throw new Error('Dieses GameBanana-Projekt ist nicht öffentlich verfügbar.');
  return p;
}
async function bananaSearch(catalog, gameId, query) {
  const game = bindingFor(gameId,'gamebanana');
  if (!game) return [];
  const q = clean(query, 300).trim();
  const match = q.match(/^(?:https:\/\/)?gamebanana\.com\/mods\/(\d+)\/?$/i);
  if (match || /^\d{1,12}$/.test(q)) return [bananaItem(await bananaProject(catalog, gameId, match?.[1] || q), gameId)];
  if (q && q.length < 2) throw new Error('GameBanana benötigt mindestens zwei Zeichen für die Suche.');
  const params = new URLSearchParams(q ? { _sSearchString: q, _sModelName: 'Mod', _idGameRow: String(game) } : { _sSort: 'default' });
  const url = q ? `https://gamebanana.com/apiv11/Util/Search/Results?${params}` : `https://gamebanana.com/apiv11/Game/${game}/Subfeed?${params}`;
  const data = await catalog.request(url, { maxBytes: 3 * 1024 * 1024 });
  if (!Array.isArray(data._aRecords)) throw new Error('GameBanana hat keine gültige Mod-Liste geliefert.');
  // The game feed includes sounds/tools/threads. Search results contain game IDs;
  // never trust a supposedly game-filtered record that declares another game.
  return data._aRecords.filter(p => p?._sModelName === 'Mod' && /^\d{1,12}$/.test(String(p._idRow))
    && !p._bIsTrashed && !p._bIsWithheld && !p._bIsPrivate
    && (p._aGame?._idRow == null ? !q : Number(p._aGame._idRow) === game)).map(p => bananaItem(p, gameId));
}
async function bananaVersions(catalog, item) {
  const p = await bananaProject(catalog, item.gameId, item.id);
  const versions = (p._aFiles || []).filter(f => !f._bIsArchived).slice(0, 100).map(f => ({
    id: String(f._idRow), name: clean(f._sFile, 200), version: clean(f._sVersion || p._sVersion || `Datei ${f._idRow}`, 100), source: 'gamebanana', projectId: item.id,
    downloadUrl: clean(f._sDownloadUrl, 3000), fileName: clean(f._sFile, 200), fileSize: Number(f._nFilesize) || undefined, dependencies: [], compatible: 'unknown',
    reason: 'GameBanana liefert hier keine verlässlichen Spielversions-, Loader- oder Abhängigkeitsregeln. Projektanleitung und Dateiauswahl prüfen.',
    url: `https://gamebanana.com/mods/${item.id}`, description: text(f._sDescription), supported: supported(item.gameId, f._sFile)
  }));
  return { versions, project: bananaItem(p, item.gameId) };
}

module.exports = { NEXUS_DOMAINS, GAMEBANANA_GAMES, publicUrl, nexusFilter, nexusGame, nexusSearch, nexusVersions, bananaSearch, bananaProject, bananaItem, bananaVersions };
