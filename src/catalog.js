'use strict';

const {CurseForge}=require('./curseforge');
const { supported } = require('./archive-formats');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { NEXUS_DOMAINS, GAMEBANANA_GAMES, publicUrl, nexusSearch, nexusVersions, bananaSearch, bananaProject, bananaItem, bananaVersions } = require('./community');
const { resolveThunderPlan } = require('./thunder-plan');
const { thunderVersionRule, refreshThunderDependencies, dependencyNotices, branchChanges } = require('./dependencies');
const { candidateConflict, validatePlan } = require('./compatibility');

const {DEFAULT_GAMES:GAMES,registry,requireGame,bindingFor}=require('./games');
const THUNDER_COMMUNITIES = { repo: 'repo', supermarket: 'supermarket-together' };
for (const game of GAMES) if(!['houseflipper2','satisfactory'].includes(game.id))game.cover = `assets/covers/default.svg`;
const ALL = GAMES.filter(g=>g.id!=='satisfactory').map(g => g.id);
const SOURCES = [
  {id:'ficsit',name:'FICSIT.app',mode:'api',games:['satisfactory'],urls:{satisfactory:'https://ficsit.app/mods'},note:'Satisfactory Mod Repository mit Windows-Dateien, Versionsprüfung und automatischer Einrichtung von SML und Pflichtmods.'},
  {id:'satisfactory-nexus',name:'Nexus Mods · Satisfactory',mode:'browser',games:['satisfactory'],urls:{satisfactory:'https://www.nexusmods.com/games/satisfactory/mods'},note:'Zusätzliche Projekte. Nur passende SML-Pakete lassen sich übernehmen. Spielstände, Tools und Grafik-Presets sind keine SML-Mods.'},
  {id:'satisfactory-docs',name:'Satisfactory Modding · Anleitung',mode:'browser',games:['satisfactory'],urls:{satisfactory:'https://docs.ficsit.app/satisfactory-modding/latest/ForUsers/SatisfactoryModManager.html'},note:'Dokumentation der Modding-Community. Verwende pro Installation immer nur einen Mod-Manager gleichzeitig.'},
  { id: 'thunderstore', name: 'Thunderstore', mode: 'api', games: ['repo', 'supermarket'], urls: { repo: 'https://thunderstore.io/c/repo/', supermarket: 'https://thunderstore.io/c/supermarket-together/' }, note: 'Katalog, Versionen und Downloads direkt im Launcher.' },
  { id: 'modrinth', name: 'Modrinth', mode: 'api', games: ['minecraft'], urls: { minecraft: 'https://modrinth.com/mods' }, note: 'Minecraft-Suche, Versionsprüfung, Abhängigkeiten und Downloads.' },
  { id: 'nexus', name: 'Nexus Mods', mode: 'api', games: ALL, urls: Object.fromEntries(ALL.map(id => [id, `https://www.nexusmods.com/games/${NEXUS_DOMAINS[id]||'houseflipper2'}/mods`])), note: 'Öffentliche Suche mit Bildern und Beschreibungen, auch ohne Schlüssel. Datei-API mit persönlichem Schlüssel; Downloads nach Nexus-Kontorechten oder aus der Webansicht.' },
  { id: 'github', name: 'GitHub Releases', mode: 'api', games: ALL, urls: Object.fromEntries(ALL.map(id => [id, 'https://github.com/'])), note: 'Offizielle Projekte über owner/repository hinzufügen; keine vollständige Spiele-Modsuche.' },
  { id: 'curseforge', name: 'CurseForge', mode: 'api', games: ['minecraft'], urls: { minecraft: 'https://www.curseforge.com/minecraft/search?class=mc-mods' }, note: 'Minecraft-Modsuche, Versionen und Downloads über deinen eigenen API-Schlüssel. Gesperrte Direktdownloads bleiben im Browser.' },
  { id: 'planetminecraft', name: 'Planet Minecraft', mode: 'browser', games: ['minecraft'], urls: { minecraft: 'https://www.planetminecraft.com/mods/' }, note: 'Keine öffentliche Mod-Datei-API bestätigt. Webseite mit Projektinfos; unterstützte Downloads werden nach Bestätigung ins gewählte Profil übernommen.' },
  { id: 'minecraftforum', name: 'Minecraft Forum', mode: 'browser', games: ['minecraft'], urls: { minecraft: 'https://www.minecraftforum.net/forums/mapping-and-modding-java-edition/minecraft-mods' }, note: 'Keine öffentliche Mod-Katalog-API bestätigt. Webansicht mit Mod-Projekten und externen Downloadverweisen; ZIP/JAR-Übernahme möglich.' },
  { id: 'gamebanana', name: 'GameBanana', mode: 'api', games: ['repo', 'minecraft', 'fallout4'], urls: { repo: 'https://gamebanana.com/mods/games/23373', minecraft: 'https://gamebanana.com/mods/games/4507', fallout4: 'https://gamebanana.com/mods/games/5518' }, note: 'Öffentliche Schnittstelle: Suche, Bilder, Projekttexte und Dateien direkt. ZIP/JAR bei eindeutigem Installationspfad; Version/Loader und Abhängigkeiten meist nicht angegeben. Nicht jedes Spiel führt dort eigene Mod-Einträge.' },
  { id: 'moddb', name: 'ModDB', mode: 'browser', games: ['fallout4','steam-613100'], urls: { fallout4: 'https://www.moddb.com/games/fallout-4/downloads', 'steam-613100':'https://www.moddb.com/games/house-flipper/downloads' }, note: 'Keine öffentliche vollständige Datei-/Versions-API bestätigt. Webansicht; unterstützte Originaldownloads werden geprüft übernommen.', gameNotes:{'steam-613100':'Spielebereich vorhanden, bei der Prüfung am 25.10.2026 jedoch ohne Mod-Dateien. Kein gefüllter Katalog. Künftige unterstützte ZIP-Downloads bleiben in der ModHarbor-Ablage.'} },
  { id: 'steamworkshop', name: 'Steam Workshop', mode: 'external', games: ['steam-613100'], urls: {'steam-613100':'https://steamcommunity.com/app/613100/workshop/'}, note:'Offizielle Quelle für House-Flipper-Möbel, Deko und Sammlungen. Öffnet die Workshop-Seite im Standardbrowser: Inhalt abonnieren, Steam übernimmt Download, Einrichtung und Updates. Steam-Abos gelten spielweit, nicht pro ModHarbor-Profil; sie erscheinen hier nicht als installierte Mods.' },
  { id: 'gamepressure', name: 'Gamepressure · Zusatzwerkzeuge', mode: 'browser', games: ['steam-613100'], urls: {'steam-613100':'https://www.gamepressure.com/games/house-flipper/mods-trainers/ze4bd4'}, note:'Zusätzliche Fundstelle für Trainer und Cheat-Tabellen, kein Kartenkatalog. ModHarbor installiert oder startet diese Werkzeuge nicht. EXE- und CT-Dateien werden nicht übernommen; auch ZIP-Dateien mit ausführbaren Installern können abgewiesen werden.' },
  { id: 'afkmods', name: 'AFK Mods', mode: 'browser', games: ['fallout4'], urls: { fallout4: 'https://www.afkmods.com/index.php?/files/category/108-fallout-4/' }, note: 'Invision-API benötigt einen Schlüssel der Community; öffentlicher AFK-Zugang nicht bestätigt. Webansicht mit Anmeldung und ZIP/JAR-Übernahme.' },
  { id: 'schakenmods', name: 'Schaken Mods', mode: 'browser', games: ['fallout4'], urls: { fallout4: 'https://schaken-mods.com/files/category/24-fallout-4/' }, note: 'Webansicht. Die Quelle bietet Downloads über Singularity oder für bestimmte Mitgliedschaften direkt im Browser. Eine öffentliche Download-API mit Schlüssel ist nicht dokumentiert; heruntergeladene Originalarchive können geprüft importiert werden.' },
  { id: 'bethesda', name: 'Bethesda Creations', mode: 'browser', games: ['fallout4'], urls: { fallout4: 'https://creations.bethesda.net/en/fallout4/all' }, note: 'Webansicht. Herunterladen und Aktivieren erfolgen über das Spiel.' },
];

const APP_VERSION = require('../package.json').version;
const USER_AGENT = `ModHarbor/${APP_VERSION} (https://github.com/BremerLabs/ModHarbor)`;
const CACHE_TTL = 15 * 60 * 1000;
const ALLOWED_API_HOSTS = new Set(['api.ficsit.app','thunderstore.io', 'api.modrinth.com', 'api.nexusmods.com', 'api.github.com', 'gamebanana.com', 'mods.vintagestory.at', 'piston-meta.mojang.com', 'meta.fabricmc.net', 'meta.quiltmc.org', 'maven.neoforged.net', 'files.minecraftforge.net', 'maven.minecraftforge.net']);

function clean(value, max = 10000) { return typeof value === 'string' ? value.slice(0, max) : ''; }
function assertGame(gameId) { requireGame(gameId); }
function compatibleVersion(gameVersions, loaders, profile = {}) {
  if (profile.gameVersion && gameVersions?.length && !gameVersions.includes(profile.gameVersion)) return { compatible: 'no', reason: `Für Minecraft ${gameVersions.join(', ')}, nicht ${profile.gameVersion}.` };
  if (profile.loader && loaders?.length && !loaders.map(s => s.toLowerCase()).includes(profile.loader.toLowerCase())) return { compatible: 'no', reason: `Benötigt ${loaders.join(', ')}, nicht ${profile.loader}.` };
  if (profile.gameVersion && profile.loader && gameVersions?.length && loaders?.length) return { compatible: 'yes', reason: 'Spielversion und Mod-Loader stimmen mit den Herstellerangaben überein. Das ist keine Garantie für Konfliktfreiheit.' };
  return { compatible: 'unknown', reason: 'Kompatibilität nicht verifiziert: Spielversion, Loader oder verlässliche Angaben fehlen.' };
}
const MINECRAFT_SIDE_FACETS=Object.freeze({
  client:['client_only','client_only_server_optional','client_or_server'],
  both:['client_and_server'],
  server:['server_only','server_only_client_optional','dedicated_server_only']
});
function minecraftEnvironment(version){
  if(typeof version?.environment==='string')return version.environment;
  const c=version?.client_side,s=version?.server_side;
  if(c==='required'&&s==='unsupported')return 'client_only';
  if(c==='required'&&s==='optional')return 'client_only_server_optional';
  if(c==='required'&&s==='required')return 'client_and_server';
  if(c==='unsupported'&&s==='required')return 'server_only';
  return 'unknown';
}
function minecraftSide(version){
  const env=minecraftEnvironment(version);
  if(MINECRAFT_SIDE_FACETS.client.includes(env))return 'client';
  if(MINECRAFT_SIDE_FACETS.both.includes(env))return 'both';
  if(MINECRAFT_SIDE_FACETS.server.includes(env))return 'server';
  return 'unknown';
}
function compatibleMinecraftContent(gameVersions,profile,type){
  if(profile.gameVersion&&gameVersions?.length&&!gameVersions.includes(profile.gameVersion))return{compatible:'no',reason:`Für Minecraft ${gameVersions.join(', ')}, nicht ${profile.gameVersion}.`};
  if(profile.gameVersion&&gameVersions?.includes(profile.gameVersion))return type==='resourcepack'
    ?{compatible:'yes',reason:'Minecraft-Version stimmt laut Anbieterangabe. Das Ressourcenpaket muss im Spiel aktiviert werden.'}
    :{compatible:'unknown',reason:'Minecraft-Version stimmt laut Anbieterangabe. Ein passender Shader-Loader wie Iris oder OptiFine muss zusätzlich vorhanden sein.'};
  return{compatible:'unknown',reason:'Minecraft-Version oder Anbieterangaben fehlen; Kompatibilität ungeprüft.'};
}
function parseRepository(value) {
  const text = clean(value, 300).trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '');
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(text) || text.includes('..')) throw new Error('GitHub-Projekt als owner/repository oder https://github.com/owner/repository eingeben.');
  return text;
}

class Catalog {
  constructor({ getNexusKey = () => '', getCurseForgeKey = () => '', cacheDir, fetch: fetchImpl = globalThis.fetch } = {}) {
    this.getNexusKey = getNexusKey;
    this.curseforge=new CurseForge(this,getCurseForgeKey);
    this.cacheDir = cacheDir;
    this.fetch = fetchImpl;
    this.memory = new Map();
    this.inflight = new Map();
  }

  async request(url, { headers = {}, method = 'GET', body: requestBody, maxBytes = 24 * 1024 * 1024, timeout = 35000, format = 'json' } = {}) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || (!ALLOWED_API_HOSTS.has(u.hostname)&&u.hostname!=='api.curseforge.com'&&!/^[ug]-[1-9][0-9]{0,11}\.modapi\.io$/.test(u.hostname)) || (u.port&&u.port!=='443') || u.username || u.password) throw new Error('Nicht erlaubte Katalogadresse.');
    if(u.hostname==='api.nexusmods.com')headers={...headers,'Application-Name':'ModHarbor','Application-Version':APP_VERSION};
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await this.fetch(u.toString(), { method, ...(requestBody ? { body: JSON.stringify(requestBody) } : {}), headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...(requestBody ? { 'Content-Type': 'application/json' } : {}), ...headers }, signal: controller.signal, redirect: 'error' });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) throw Object.assign(new Error('Zugriff verweigert. Anmeldung, API-Schlüssel, Kontorechte oder Zugriffslimit prüfen.'),{status:response.status});
        if (response.status === 429) throw Object.assign(new Error('Die Quelle hat ihr Zugriffslimit erreicht. Bitte später erneut versuchen.'),{status:response.status});
        if (response.status === 404) throw new Error('Projekt oder Version wurde bei der Quelle nicht gefunden.');
        throw new Error(`Die Mod-Quelle antwortet mit HTTP ${response.status}.`);
      }
      const length = Number(response.headers?.get?.('content-length') || 0);
      if (length > maxBytes) throw new Error('Der Katalog überschreitet das Größenlimit.');
      let body;
      if (response.body?.getReader) {
        const reader = response.body.getReader(); let count = 0; const parts = [];
        try {
          for (;;) { const { done, value } = await reader.read(); if (done) break; count += value.length; if (count > maxBytes) { await reader.cancel(); throw new Error('Der Katalog überschreitet das Größenlimit.'); } parts.push(Buffer.from(value)); }
        } finally { reader.releaseLock(); }
        body = Buffer.concat(parts).toString('utf8');
      } else {
        body = await response.text();
        if (Buffer.byteLength(body, 'utf8') > maxBytes) throw new Error('Der Katalog überschreitet das Größenlimit.');
      }
      return format==='text'?body:JSON.parse(body);
    } catch (error) {
      // Stop an unread response on HTTP errors or an oversized Content-Length.
      controller.abort();
      if (error.name === 'AbortError') throw new Error('Die Mod-Quelle antwortet zu langsam. Bitte erneut versuchen.');
      if (error instanceof SyntaxError) throw new Error('Die Mod-Quelle hat keine gültigen Katalogdaten geliefert.');
      throw error;
    } finally { clearTimeout(timer); }
  }

  async thunderPackages(gameId, { refresh = false } = {}) {
    const community = bindingFor(gameId,'thunderstore');
    if (!community) throw new Error('Thunderstore wird für dieses Spiel nicht angeboten.');
    const key = `thunder-${community}`;
    const remembered = this.memory.get(key);
    if (!refresh && remembered && Date.now() - remembered.at < CACHE_TTL) return remembered;
    if (this.inflight.has(key)) return this.inflight.get(key);
    const promise = (async () => {
      let previous = remembered;
      const cacheFile = this.cacheDir ? path.join(this.cacheDir, `${key}.json`) : null;
      if (!previous && cacheFile) {
        try { const stat = await fs.stat(cacheFile); if (stat.size < 128 * 1024 * 1024) { const stored = JSON.parse(await fs.readFile(cacheFile, 'utf8')); if (Array.isArray(stored.items) && Number.isFinite(stored.at)) previous = stored; } } catch {}
      }
      if (!refresh && previous && Date.now() - previous.at < CACHE_TTL) { this.memory.set(key, previous); return previous; }
      try {
        const items = await this.request(`https://thunderstore.io/c/${community}/api/v1/package/`, { maxBytes: 128 * 1024 * 1024, timeout: 65000 });
        if (!Array.isArray(items)) throw new Error('Unerwartetes Thunderstore-Katalogformat.');
        const result = { at: Date.now(), items, stale: false };
        this.memory.set(key, result);
        if (cacheFile) { try { await fs.mkdir(this.cacheDir, { recursive: true }); await fs.writeFile(`${cacheFile}.tmp`, JSON.stringify(result)); await fs.rename(`${cacheFile}.tmp`, cacheFile); } catch {} }
        return result;
      } catch (error) {
        if (previous) return { ...previous, stale: true, warning: `Thunderstore ist momentan nicht erreichbar; zwischengespeicherte Daten vom ${new Date(previous.at).toLocaleDateString('de-DE')} werden angezeigt.` };
        throw error;
      }
    })();
    this.inflight.set(key, promise);
    try { return await promise; } finally { this.inflight.delete(key); }
  }

  thunderItem(pkg, gameId) {
    const latest = pkg.versions?.[0] || {};
    return { id: clean(pkg.full_name || `${pkg.owner}-${pkg.name}`, 200), source: 'thunderstore', gameId, name: clean(pkg.name, 200).replace(/_/g, ' '), author: clean(pkg.owner, 200), summary: clean(latest.description, 2000), description: clean(latest.description), icon: clean(latest.icon, 2000), url: clean(pkg.package_url, 2000), downloads: (pkg.versions || []).reduce((n, v) => n + (Number(v.downloads) || 0), 0), updated: clean(pkg.date_updated, 100), deprecated: !!pkg.is_deprecated, pinned: !!pkg.is_pinned };
  }

  async search({ gameId, source = 'all', query = '', gameVersion = '', loader = '', loaderVersion = '', profileFilter = false, repository = '', descriptionSearch = false, minecraftSideFilter = 'all', minecraftContent = 'mod' } = {}) {
    assertGame(gameId);
    if(gameId==='satisfactory'){
      if(!['all','ficsit'].includes(source))throw Error('Nutze FICSIT.app für die direkte Satisfactory-Suche.');
      const items=await require('./ficsit').search(this,{gameId,query,gameVersion,loader,descriptionSearch});
      return {items,warnings:gameVersion?[]:['Spielordner verbinden, um die lokale Buildnummer zu prüfen.']};
    }
    if (!['all', 'thunderstore', 'modrinth', 'nexus', 'github', 'gamebanana', 'vintagestory', 'curseforge'].includes(source)) throw new Error('Diese Quelle bietet hier nur die Webansicht an.');
    if(!['all','client','both','server'].includes(minecraftSideFilter)||gameId!=='minecraft'&&minecraftSideFilter!=='all')throw Error('Ungültige Minecraft-Seitenauswahl.');
    if(!['mod','shader','resourcepack'].includes(minecraftContent)||gameId!=='minecraft'&&minecraftContent!=='mod'||minecraftContent!=='mod'&&minecraftSideFilter!=='all')throw Error('Ungültige Minecraft-Inhaltsauswahl.');
    const sources = source === 'all' && gameId==='minecraft' && profileFilter ? ['modrinth', ...(await this.curseforge.getKey()?['curseforge']:[])] : source === 'all' ? ['thunderstore', 'modrinth', 'nexus', 'gamebanana', 'vintagestory', ...(gameId==='minecraft'&&await this.curseforge.getKey()?['curseforge']:[])] : [source];
    const items = []; const warnings = [];
    if(minecraftContent!=='mod'&&source!=='all'&&source!=='modrinth')return {items:[],warnings:['Shader und Ressourcenpakete sind über diese Quelle noch nicht direkt durchsuchbar. Bitte Modrinth wählen.']};
    if(minecraftContent!=='mod'&&source==='all'){
      sources.splice(0,sources.length,'modrinth');
      warnings.push('Shader und Ressourcenpakete werden hier über Modrinth gesucht. Weitere Webseiten findest du unter Mod-Quellen.');
    }
    if(minecraftSideFilter!=='all'){
      if(source!=='all'&&source!=='modrinth')return {items:[],warnings:['Diese Quelle liefert keine verlässliche Client-/Server-Angabe pro Minecraft-Mod-Version. Für diese Auswahl bitte Modrinth wählen.']};
      sources.splice(0,sources.length,'modrinth');
      warnings.push('Nur Modrinth nennt hier eine prüfbare Client-/Server-Angabe pro Version. Treffer aus anderen Quellen sind bei dieser Auswahl ausgeblendet.');
    }
    const results = await Promise.allSettled(sources.map(async current => {
      if (current === 'thunderstore') {
        if (!bindingFor(gameId,'thunderstore')) return [];
        const data = await this.thunderPackages(gameId);
        if (data.warning) warnings.push(data.warning);
        const q = clean(query, 300).toLowerCase();
        return data.items.filter(p => !p.is_removed && (!q || `${p.name} ${p.owner} ${p.versions?.[0]?.description || ''}`.toLowerCase().includes(q)))
          .sort((a, b) => Number(!!b.is_pinned) - Number(!!a.is_pinned) || (Number(b.versions?.[0]?.downloads) || 0) - (Number(a.versions?.[0]?.downloads) || 0)).slice(0, 60).map(p => this.thunderItem(p, gameId));
      }
      if (current === 'modrinth') {
        if (gameId !== 'minecraft') return [];
        const facets = [[`project_type:${minecraftContent}`]];
        if (gameVersion) facets.push([`versions:${clean(gameVersion, 50)}`]);
        if (loader&&minecraftContent==='mod') facets.push([`categories:${clean(loader, 50).toLowerCase()}`]);
        if(minecraftSideFilter!=='all')facets.push(MINECRAFT_SIDE_FACETS[minecraftSideFilter].map(env=>`environment:${env}`));
        const params = new URLSearchParams({ query: clean(query, 300), limit: '50', facets: JSON.stringify(facets), index: 'relevance' });
        const data = await this.request(`https://api.modrinth.com/v2/search?${params}`);
        return (data.hits || []).filter(p=>p.project_type===minecraftContent).map(p => ({ id: clean(p.project_id, 100), source: 'modrinth', gameId, projectType:minecraftContent, name: clean(p.title, 200), author: clean(p.author, 200), summary: clean(p.description, 2000), icon: clean(p.icon_url, 2000), url: `https://modrinth.com/${minecraftContent==='resourcepack'?'resourcepack':minecraftContent}/${encodeURIComponent(p.slug || p.project_id)}`, downloads: Number(p.downloads) || 0, updated: clean(p.date_modified, 100) }));
      }
      if (current === 'curseforge') return this.curseforge.search({gameId,query,gameVersion,loader});
      if (current === 'nexus') return bindingFor(gameId,'nexus') ? nexusSearch(this, gameId, query, {descriptionSearch}) : [];
      if (current === 'gamebanana') return bananaSearch(this, gameId, query);
      if (current === 'vintagestory') return bindingFor(gameId,'vintagestory')?require('./vintage-story').search(this,gameId,query):[];
      if (current === 'github') {
        const repo = parseRepository(repository || query);
        const data = await this.request(`https://api.github.com/repos/${repo}`);
        return [{ id: repo, source: 'github', gameId, name: clean(data.name, 200), author: clean(data.owner?.login, 200), summary: clean(data.description, 2000), icon: clean(data.owner?.avatar_url, 2000), url: `https://github.com/${repo}`, updated: clean(data.updated_at, 100), repository: repo }];
      }
      return [];
    }));
    results.forEach((r, index) => { if (r.status === 'fulfilled') items.push(...r.value); else warnings.push(`${sources[index]}: ${r.reason.message || 'Quelle momentan nicht verfügbar.'}`); });
    if (gameId === 'minecraft' && ['all','modrinth','curseforge'].includes(source) && (profileFilter||minecraftSideFilter!=='all')) {
      if (!gameVersion || minecraftContent==='mod'&&!loader) warnings.push(minecraftContent==='mod'?'Für eine vollständige Minecraft-Mod-Filterung Spielversion und Loader im Profil angeben.':'Für eine vollständige Minecraft-Filterung die Spielversion im Profil angeben.');
      const candidates=items.slice(0,150), checked=new Array(candidates.length);let cursor=0,unverified=0;
      await Promise.all(Array.from({length:Math.min(4,candidates.length)},async()=>{while(cursor<candidates.length){const at=cursor++,item=candidates[at];
        if(!['modrinth','curseforge'].includes(item.source)){unverified++;continue;}
        try{const result=await this.versions({item,profile:{gameId,gameVersion,loader,loaderVersion},checkProfile:false});
          const matches=result.versions.filter(v=>(!gameVersion||v.gameVersions?.includes(gameVersion))&&(!loader||item.projectType!=='mod'&&item.source==='modrinth'||v.loaders?.some(x=>x.toLowerCase()===loader.toLowerCase()))&&(minecraftSideFilter==='all'||v.minecraftSide===minecraftSideFilter));
          if(matches.length)checked[at]={...item,matchingVersion:matches[0].version,matchingVersionId:matches[0].id,minecraftSide:matches[0].minecraftSide,minecraftEnvironment:matches[0].minecraftEnvironment,loaderVersionStatus:loaderVersion?'unknown':undefined};
        }catch{unverified++;}
      }}));
      if(unverified)warnings.push(`${unverified} Treffer ohne zuverlässig prüfbare Versionsdaten ausgeblendet. Quellen bleiben über die Webansicht erreichbar.`);
      if(loaderVersion&&minecraftContent==='mod')warnings.push(`Die genaue ${loader}-Version ${loaderVersion} ist hinterlegt. Die APIs bestätigen keine Kompatibilität mit diesem Loader-Build.`);
      return {items:checked.filter(Boolean),warnings};
    }
    return { items: items.slice(0, 150), warnings };
  }

  async details(item) {if(item?.source==='ficsit'&&item.gameId==='satisfactory')return require('./ficsit').details(this,item);return require('./mod-details').details(this,item);}

  async smartSearch(options) { return require('./smart-search').smartSearch(this,options); }

  async modrinthFiles(item, profile, versionId, exactVersion, filtered = false) {
    if (item.gameId !== 'minecraft' || !/^[A-Za-z0-9_-]{1,100}$/.test(item.id)) throw new Error('Ungültige Modrinth-Projekt-ID.');
    if(versionId&&!/^[A-Za-z0-9_-]{1,100}$/.test(versionId))throw Error('Ungültige Modrinth-Versionskennung.');
    const params = new URLSearchParams();
    if (filtered && profile.gameVersion) params.set('game_versions', JSON.stringify([profile.gameVersion]));
    if (filtered && profile.loader && (!item.projectType || item.projectType === 'mod')) params.set('loaders', JSON.stringify([profile.loader.toLowerCase()]));
    const data = versionId ? [exactVersion || await this.request(`https://api.modrinth.com/v2/version/${encodeURIComponent(versionId)}`)] : await this.request(`https://api.modrinth.com/v2/project/${encodeURIComponent(item.id)}/version${params.size ? '?' + params : ''}`);
    if(versionId&&(data[0]?.id!==versionId||data[0]?.project_id!==item.id))throw Error('Die Modrinth-Datei gehört zu einem anderen Projekt.');
    if (!Array.isArray(data)) throw new Error('Unerwartetes Modrinth-Versionsformat.');
    const versions = data.filter(v => ['release', 'beta'].includes(v.version_type)).flatMap(v => {
      if (v.project_id !== item.id || !/^[A-Za-z0-9_-]{1,100}$/.test(v.id || '')) throw Error('Modrinth hat eine ungültige oder fremde Dateiversion geliefert.');
      const files = Array.isArray(v.files) ? v.files : [];
      const primary = files.filter(f => f.primary === true);
      const file = primary.length === 1 ? primary[0] : files.length === 1 && files[0].primary == null ? files[0] : null;
      if (!file || !publicUrl(file.url) || !/^[^\\/\x00-\x1f]+\.(?:jar|zip)$/i.test(file.filename || '')) return [];
      const type=item.projectType||'mod',format=/\.jar$/i.test(file.filename||'')?'jar':/\.zip$/i.test(file.filename||'')?'zip':'';
      if(type==='mod'&&!['jar','zip'].includes(format)||type!=='mod'&&format!=='zip')return [];
      return [{ id: clean(v.id, 100), name: `${clean(v.name, 200)}${v.version_type === 'beta' ? ' · Beta' : ''}`, version: clean(v.version_number, 100), releaseType: v.version_type, source: item.source, projectId: item.id, projectType:type, downloadUrl: clean(file.url, 3000), fileName: clean(file.filename, 200), hashes: file.hashes || {}, dependencies: (v.dependencies || []).map(d => ({ id: d.project_id || '', versionId: d.version_id || '', source: 'modrinth', type: d.dependency_type, fileName: d.file_name || '' })), gameVersions: v.game_versions || [], loaders: v.loaders || [], minecraftEnvironment:minecraftEnvironment(v),minecraftSide:minecraftSide(v),date: v.date_published, ...(type==='mod'?compatibleVersion(v.game_versions,v.loaders,profile):compatibleMinecraftContent(v.game_versions,profile,type)), url: item.url, fileSize: Number(file.size) || undefined }];
    });
    versions.sort((a, b) => ({ yes: 0, unknown: 1, no: 2 })[a.compatible] - ({ yes: 0, unknown: 1, no: 2 })[b.compatible] || Number(a.releaseType === 'beta') - Number(b.releaseType === 'beta') || new Date(b.date) - new Date(a.date));
    return versions.slice(0, 350);
  }

  async versions({ item, profile = {}, publicOnly=false, checkProfile = true, versionId } = {}) {
    if (!item || typeof item.id !== 'string') throw new Error('Ungültiger Mod-Eintrag.');
    assertGame(item.gameId);
    if (profile.gameId && profile.gameId !== item.gameId) throw new Error('Diese Mod gehört zu einem anderen Spiel.');
    const warnings = []; let versions = [], project;
    if(item.gameId==='satisfactory'||item.source==='ficsit'){
      if(item.gameId!=='satisfactory'||item.source!=='ficsit')throw Error('Falsche Satisfactory-Quelle.');
      const choices=await require('./ficsit').versions(this,item,profile,versionId);
      return {versions:choices.map(v=>v.compatible==='yes'?v:{...v,supported:false}),warnings};
    }
    if (item.source === 'thunderstore') {
      const data = await this.thunderPackages(item.gameId);
      profile = refreshThunderDependencies(profile, data.items);
      const pkg = data.items.find(p => p.full_name === item.id || `${p.owner}-${p.name}` === item.id);
      if (!pkg) throw new Error('Diese Mod ist im Thunderstore-Katalog nicht mehr verfügbar.');
      if (data.warning) warnings.push(data.warning);
      versions = (pkg.versions || []).filter(v => v.is_active !== false).map(v => ({ id: clean(v.full_name || `${item.id}-${v.version_number}`, 300), name: clean(v.version_number, 100), version: clean(v.version_number, 100), source: item.source, projectId: item.id, downloadUrl: clean(v.download_url, 3000), fileName: `${clean(pkg.name, 100)}-${clean(v.version_number, 100)}.zip`, dependencies: (v.dependencies || []).map(dep => { const parts = dep.split('-'); return { id: parts.slice(0, -1).join('-'), version: parts.at(-1), source: 'thunderstore', type: 'required', versionRule: thunderVersionRule(pkg), raw: dep }; }), compatible: 'unknown', reason: 'Thunderstore deklariert Abhängigkeiten, aber in dieser Schnittstelle keine verlässliche Spielversions-Kompatibilität.', fileSize: Number(v.file_size) || undefined, url: item.url }));
    } else if (item.source === 'modrinth') {
      versions = await this.modrinthFiles(item, profile, versionId);
      if (versions[0]?.compatible === 'yes') warnings.push('Die neueste laut Metadaten passende Version steht zuerst. Ältere kompatible Ausgaben werden ausdrücklich angezeigt; Spiel und Loader werden nicht verändert.');
    } else if (item.source === 'curseforge') {
      const cf=await this.curseforge.versions(item,profile,compatibleVersion,versionId);versions=cf.versions;project=cf.project;warnings.push(...cf.warnings);
      warnings.push('Benötigte Zusatzmods werden vor der Installation anhand des Minecraft-Profils geprüft.');
    } else if (item.source === 'nexus') {
      const key = publicOnly?'':await this.getNexusKey();
      if (!key) { versions = await nexusVersions(this, item); warnings.push('Nexus-Dateien können ohne API-Schlüssel angesehen werden. Bestätige den Download in der Webansicht; für API-Downloads ist dein persönlicher Schlüssel erforderlich.'); }
      else {
      if (!/^\d{1,12}$/.test(item.id)) throw new Error('Ungültige Nexus-Mod-ID.');
      const headers = { apikey: key, 'Application-Name': 'ModHarbor', 'Application-Version': APP_VERSION };
      try {
      const data = await this.request(`https://api.nexusmods.com/v1/games/${bindingFor(item.gameId,'nexus')}/mods/${item.id}/files.json`, { headers });
      warnings.push('Nexus liefert hier keine vollständigen Spielversions-, F4SE- oder Mod-Konfliktregeln. Beschreibung und Dateihinweise prüfen.');
      versions = (data.files || []).sort((a,b) => (Number(b.uploaded_timestamp)||Number(b.file_id)) - (Number(a.uploaded_timestamp)||Number(a.file_id))).filter(f => !['6','7'].includes(String(f.category_id)) && f.is_deleted!==true && f.is_hidden!==true && f.is_available!==false && (!f.mod_id||String(f.mod_id)===String(item.id))).slice(0, 100).map(f => ({ id: String(f.file_id), name: clean(f.name, 200), version: clean(f.version, 100), source: 'nexus', projectId: item.id, downloadUrl: '', fileName: clean(f.file_name, 200), supported: supported(item.gameId, f.file_name), compatible: 'unknown', reason: 'Kompatibilität nicht verifiziert. ModHarbor fragt den Direktdownload bei Nexus an. Je nach Kontorechten ist eine Bestätigung auf der Webseite nötig.', nexusApiFile:true, requiresWebsite: true, url: `https://www.nexusmods.com/${bindingFor(item.gameId,'nexus')}/mods/${item.id}?tab=files&file_id=${Number(f.file_id)}`, nexusFileId: Number(f.file_id), fileSize: Number(f.size_in_bytes) || undefined, description: clean(f.description, 6000) }));
      } catch(error) {
        if(error.status===429)throw error;
        versions = await nexusVersions(this, item);
        warnings.push('Der gespeicherte Nexus-API-Zugang ist momentan nicht nutzbar. Öffentliche Dateiangaben werden verwendet; bestätige den Download im eingebauten Browser.');
      }
      }
    } else if (item.source === 'gamebanana') {
      ({ versions, project } = await bananaVersions(this, item));
      warnings.push('GameBanana: Dateien können Skins, Datenpakete oder andere Inhalte enthalten. Nur eindeutig unterstützte Mod-Dateien werden eingerichtet; keine automatische Auswahl von Zusatzmods.');
    } else if (item.source === 'vintagestory') {
      const result=await require('./vintage-story').versions(this,item,profile);versions=result.versions;project=result.project;
    } else if (item.source === 'github') {
      const repo = parseRepository(item.repository || item.id);
      const releases = await this.request(`https://api.github.com/repos/${repo}/releases?per_page=20`);
      versions = (Array.isArray(releases) ? releases : []).filter(r => !r.draft).flatMap(r => (r.assets || []).filter(a => supported(item.gameId, a.name)).map(a => ({ id: String(a.id), name: `${clean(r.name || r.tag_name, 100)} · ${clean(a.name, 150)}`, version: clean(r.tag_name, 100), source: 'github', projectId: repo, downloadUrl: clean(a.browser_download_url, 3000), fileName: clean(a.name, 200), hashes: a.digest?.startsWith('sha256:') ? { sha256: a.digest.slice(7) } : {}, dependencies: [], compatible: 'unknown', reason: 'GitHub liefert keine einheitlichen Spielversions- oder Abhängigkeitsangaben. Release-Hinweise und Dateiauswahl prüfen.', url: clean(r.html_url, 2000), description: clean(r.body, 20000), fileSize: Number(a.size) || undefined })));
      warnings.push('GitHub: Nur veröffentlichte Dateien in unterstützten Archivformaten werden angeboten. Projektidentität und passende Datei selbst prüfen.');
    } else throw new Error('Diese Quelle unterstützt noch keine direkte Versionsabfrage. Bitte Webansicht verwenden.');
    if (checkProfile) {
      if (item.source !== 'thunderstore') versions = versions.map(version => {
        if (version.compatible === 'no') return version;
        const reason = candidateConflict(profile, item, version);
        return reason ? { ...version, compatible: 'no', reason, profileConflict: true } : version;
      });
      if (item.source === 'thunderstore') {
        const checked = [];
        for (const version of versions) {
          if (version.compatible === 'no') { checked.push(version); continue; }
          try {
            const plan = await resolveThunderPlan(this, { item, version, profile });
            const review = branchChanges(profile, plan);
            checked.push({ ...version, installWarnings: dependencyNotices(profile, plan), requiresReview: review.length > 0, branchChanges: review });
          } catch (error) {
            checked.push({ ...version, compatible: 'no', profileConflict: true, conflict: error.conflict,
              reason: error.conflict?.summary || candidateConflict(profile, item, version) || error.message || 'Die Abhängigkeiten lassen sich nicht auflösen.' });
          }
        }
        versions = checked;
      }
      if (versions.some(version => version.profileConflict)) warnings.push('Abhängigkeiten schließen einzelne Versionen aus. Die Versionsliste zeigt die jeweilige Ursache.');
      if (item.gameId === 'minecraft') versions.sort((a,b) => ({yes:0,unknown:1,no:2}[a.compatible] - {yes:0,unknown:1,no:2}[b.compatible]));
    }
    if(profile.loaderVersion&&item.gameId==='minecraft'&&(!item.projectType||item.projectType==='mod'))versions=versions.map(v=>({...v,loaderVersionStatus:'unknown',reason:v.reason+' Genaue Loader-Version '+profile.loaderVersion+' mangels Anbieterangabe ungeprüft.'}));
    return { versions, warnings, ...(project ? { project } : {}) };
  }

  async artwork({ profile }) {
    const items = []; const warnings = [];
    const mods = (profile.mods || []).filter(m => !m.icon && m.source !== 'local').slice(0, 500);
    const thunder = mods.filter(m => m.source === 'thunderstore');
    if (thunder.length) {
      try { const data = await this.thunderPackages(profile.gameId); for (const mod of thunder) { const p = data.items.find(p => (p.full_name || `${p.owner}-${p.name}`) === (mod.projectId || mod.id)); if (p) items.push({ modId: mod.id, ...this.thunderItem(p, profile.gameId) }); } } catch (e) { warnings.push(e.message); }
    }
    // Bound concurrency/rate load for older profiles; cache art by project, not profile.
    const rest = mods.filter(m => m.source !== 'thunderstore');
    for (let i = 0; i < rest.length; i += 4) await Promise.all(rest.slice(i, i + 4).map(async mod => {
      const id = mod.projectId || mod.id, key = `art:${mod.source}:${profile.gameId}:${id}`;
      try {
        let item = this.memory.get(key)?.item;
        if (!item) {
          if (mod.source === 'modrinth' && /^[A-Za-z0-9_-]{1,100}$/.test(id)) { const p = await this.request(`https://api.modrinth.com/v2/project/${encodeURIComponent(id)}`); item = { icon: publicUrl(p.icon_url), url: `https://modrinth.com/${mod.projectType==='shader'?'shader':mod.projectType==='resourcepack'?'resourcepack':'mod'}/${encodeURIComponent(p.slug || id)}` }; }
          else if(mod.source==='curseforge')item=this.curseforge.item(await this.curseforge.project(id));
          else if (mod.source === 'nexus') item = (await nexusSearch(this, profile.gameId, id))[0];
          else if (mod.source === 'gamebanana') item = bananaItem(await bananaProject(this, profile.gameId, id), profile.gameId);
          else if (mod.source === 'github') { const repo = parseRepository(mod.repository || id); const p = await this.request(`https://api.github.com/repos/${repo}`); item = { icon: publicUrl(p.owner?.avatar_url), url: `https://github.com/${repo}` }; }
          if (item) this.memory.set(key, { item });
        }
        if (item) items.push({ modId: mod.id, icon: item.icon, url: item.url });
      } catch (e) { warnings.push(`${mod.name}: ${e.message}`); }
    }));
    return { items, warnings };
  }

  async resolveDownload({ item, version }) {
    if(item.source==='ficsit'&&item.gameId==='satisfactory')return require('./ficsit').resolveDownload(this,item,version);
    if(item.source==='curseforge')return this.curseforge.resolve(item,version,compatibleVersion);
    if(item.source==='vintagestory')return require('./vintage-story').resolve(this,item,version);
    if (item.source !== 'nexus') return version;
    const domain=bindingFor(item.gameId,'nexus');
    if(!/^[a-z0-9-]+$/.test(domain||'')||!/^\d{1,12}$/.test(item.id)||!/^\d{1,12}$/.test(String(version.id))||
       version.source!=='nexus'||String(version.projectId)!==String(item.id)||version.supported===false||version.compatible==='no')
      throw Error('Ungültige oder nicht unterstützte Nexus-Datei.');
    const key=await this.getNexusKey();
    if(!key)return {...version,downloadUrl:'',requiresWebsite:true};
    let data;
    try{
      data=await this.request(`https://api.nexusmods.com/v1/games/${domain}/mods/${item.id}/files/${version.id}/download_link.json`,
        {headers:{apikey:key,'Application-Name':'ModHarbor','Application-Version':APP_VERSION}});
    }catch(error){
      if([401,403].includes(error.status))return {...version,downloadUrl:'',requiresWebsite:true};
      if(error.status===429)throw Object.assign(Error('Nexus hat das Zugriffslimit erreicht. Bitte die Liste später fortsetzen.'),{status:429});
      throw Error('Nexus konnte den Direktdownload nicht bestätigen. Bitte später erneut versuchen.');
    }
    if(!Array.isArray(data)||!data.length)return {...version,downloadUrl:'',requiresWebsite:true};
    require('./source-policy').nexusUrl(data[0]?.URI);
    return {...version,downloadUrl:data[0].URI,requiresWebsite:false};
  }

  async refreshProfileDependencies(profile) {
    if (!bindingFor(profile.gameId,'thunderstore') || !(profile.mods || []).some(mod => mod.source === 'thunderstore' && (mod.dependencies || []).some(dep => dep.source === 'thunderstore' && dep.type === 'required' && !dep.versionRule))) return profile;
    const packages = await this.thunderPackages(profile.gameId);
    return refreshThunderDependencies(profile, packages.items);
  }

  async resolveInstallPlan({ item, version, profile = {} }) {
    if (profile.gameId && profile.gameId !== item.gameId) throw new Error('Diese Mod gehört zu einem anderen Spiel.');
    if ((version.source && version.source !== item.source) || (version.projectId && version.projectId !== item.id)) throw new Error('Die Datei gehört zu einem anderen Projekt oder Anbieter.');
    if(item.gameId==='satisfactory'&&item.source==='ficsit')return require('./ficsit').resolveInstallPlan(this,item,version,profile);
    if (item.source === 'thunderstore') return resolveThunderPlan(this, { item, version, profile });
    if (item.gameId === 'minecraft' && ['modrinth','curseforge'].includes(item.source)) {
      if(version.minecraftSide==='server')throw Error('Diese Minecraft-Datei ist nur für Server bestimmt. Bitte eine Client-Version auswählen.');
      return minecraftInstallPlan(this, item, version, profile);
    }
    const ordered = []; const visiting = new Set(); const resolved = new Set(); let count = 0;
    const visit = async (currentItem, currentVersion) => {
      if (++count > 100) throw new Error('Zu viele Mod-Abhängigkeiten. Installation wurde angehalten.');
      if (currentVersion.compatible === 'no') throw new Error(`${currentItem.name}: ${currentVersion.reason}`);
      const marker = `${currentItem.source}:${currentItem.id}`;
      const exact = `${marker}:${currentVersion.id}`;
      const installed = (profile.mods || []).find(m => m.source === currentItem.source && (m.projectId === currentItem.id || m.id === currentItem.id) && (m.versionId ? m.versionId === currentVersion.id : m.version === currentVersion.version) && m.enabled !== false);
      if (installed || resolved.has(exact)) return;
      if (visiting.has(marker)) throw new Error('Zyklische Mod-Abhängigkeit erkannt. Installation wurde angehalten.');
      const conflicting = ordered.find(x => x.item.source === currentItem.source && x.item.id === currentItem.id && x.version.id !== currentVersion.id);
      if (conflicting) throw new Error(`Widersprüchliche Versionen für ${currentItem.name} werden benötigt.`);
      visiting.add(marker);
      for (const dep of currentVersion.dependencies || []) {
        if (dep.type !== 'required') continue;
        let depItem; let depVersion;
        if (dep.source === 'thunderstore') {
          const packages = await this.thunderPackages(item.gameId);
          const pkg = packages.items.find(p => p.full_name === dep.id || `${p.owner}-${p.name}` === dep.id);
          if (!pkg) throw new Error(`Benötigte Zusatzmod ${dep.id} wurde nicht gefunden.`);
          depItem = this.thunderItem(pkg, item.gameId);
          depVersion = (await this.versions({ item: depItem, profile, checkProfile: false })).versions.find(v => v.version === dep.version);
        } else throw new Error('Eine benötigte Zusatzmod hat eine nicht unterstützte Quelle.');
        if (!depVersion) throw new Error(`Keine passende benötigte Version von ${depItem?.name || dep.id} verfügbar.`);
        await visit(depItem, depVersion);
      }
      visiting.delete(marker); resolved.add(exact); ordered.push({ item: currentItem, version: currentVersion });
    };
    await visit(item, version);
    const replaced = new Set(ordered.map(x => `${x.item.source}:${x.item.id}`));
    const activeInstalled = (profile.mods || []).filter(m => m.enabled !== false && !replaced.has(`${m.source}:${m.projectId || m.id}`));
    const incompatible = [
      ...ordered.flatMap(x => (x.version.dependencies || []).filter(d => d.type === 'incompatible').map(d => ({ mod: x.item, dep: d }))),
      ...activeInstalled.flatMap(m => (m.dependencies || []).filter(d => d.type === 'incompatible').map(d => ({ mod: m, dep: d }))),
    ];
    for (const { mod, dep } of incompatible) {
      const conflict = [...activeInstalled, ...ordered.map(x => ({ source: x.item.source, projectId: x.item.id, versionId: x.version.id }))].some(m => m.source === dep.source && (!dep.id || m.projectId === dep.id) && (!dep.versionId || m.versionId === dep.versionId));
      if (conflict) throw new Error(`${mod.name} meldet eine Unverträglichkeit mit einer ausgewählten oder installierten Mod.`);
    }
    validatePlan(profile, ordered);
    return ordered;
  }
}

// Build one canonical graph per operation. Installed libraries also participate:
// their own requirements may need repair, even if their version is unchanged.
async function minecraftInstallPlan(catalog, item, version, profile) {
  const source = item.source;
  const installed = new Map((profile.mods || []).filter(m => m.source === source).map(m => [String(m.projectId || m.id), m]));
  const validId = source === 'curseforge' ? /^[1-9][0-9]{0,11}$/ : /^[A-Za-z0-9_-]{1,100}$/;
  const cache = new Map();
  async function once(key, load) {
    if (!cache.has(key)) {
      if (cache.size >= 420) throw Error('Zu viele Anfragen für die Minecraft-Abhängigkeiten.');
      cache.set(key, load());
    }
    return cache.get(key);
  }
  async function exactFile(id) {
    return once('exact:'+id, () => catalog.request('https://api.modrinth.com/v2/version/'+encodeURIComponent(id)));
  }
  async function lookup(id, pin) {
    return once('files:'+id+':'+pin, async () => {
      if (source === 'curseforge') {
        const result = await catalog.curseforge.versions({id,source,gameId:'minecraft'}, profile, compatibleVersion, pin);
        return {project:result.project, files:result.versions};
      }
      const metadata = await once('project:'+id, () => catalog.request('https://api.modrinth.com/v2/project/'+encodeURIComponent(id)));
      if (metadata?.id !== id) throw Error('Modrinth hat ein anderes Projekt geliefert.');
      if (metadata.client_side === 'unsupported') throw Error('„'+(clean(metadata.title,200)||id)+'“ unterstützt laut Modrinth keinen Minecraft-Client.');
      const projectType = metadata.project_type || 'mod';
      if (!['mod','resourcepack','shader'].includes(projectType)) throw Error('Diese Minecraft-Zusatzdatei kann nicht automatisch eingerichtet werden: '+id);
      const project = {id, source, gameId:'minecraft', projectType, name:clean(metadata.title,200)||id, author:'',
        summary:clean(metadata.description,2000), icon:publicUrl(metadata.icon_url)||'', url:'https://modrinth.com/'+projectType+'/'+encodeURIComponent(metadata.slug || id)};
      const files = await catalog.modrinthFiles(project,profile,pin,pin ? await exactFile(pin) : undefined,true);
      return {project,files};
    });
  }
  const fixed = new Map([[item.id, version.id]]);
  for (const [id, mod] of installed) {
    if (mod.enabled === false || id === item.id) continue;
    for (const dep of mod.dependencies || []) {
      if (dep.source !== source || dep.type !== 'required' || !dep.versionId) continue;
      const target = dep.id || [...installed].find(([,m]) => m.versionId === dep.versionId)?.[0];
      if (target && !fixed.has(target)) fixed.set(target,dep.versionId);
    }
  }
  const active = [...installed].filter(([id,mod])=>id!==item.id && mod.enabled!==false).map(([,mod])=>mod);
  const constraints = {mods:[...active,{...version,source,projectId:item.id,versionId:version.id,name:item.name}]};
  const matches = (file,project) => file.compatible === 'yes' && file.supported !== false && file.minecraftSide !== 'server'
    && !file.secondary && file.releaseType !== 'alpha' && !candidateConflict(constraints,project,file);
  let hints = new Map();
  // A later branch may require an exact file of a library already visited.
  // Rebuild from the root, dropping stale children of the superseded release.
  for (let round=0; round<12; round++) {
    const pins = new Map(fixed), graph = new Map(), queue = new Set([item.id]);
    let retry = false, edges = 0;
    for (const id of queue) {
      const existing = installed.get(id);
      let project = item, file = version;
      if (id !== item.id) {
        const pin = pins.get(id) || hints.get(id) || '';
        if (pin && !validId.test(pin)) throw Error('Ungültige Versionskennung einer Minecraft-Abhängigkeit.');
        const result = await lookup(id,pin);
        project = result.project;
        const candidates = result.files.filter(f => (!pin || f.id === pin) && matches(f,project));
        file = candidates.find(f => f.id === existing?.versionId) || candidates[0];
        if (!file) {
          const reason = result.files.map(f => candidateConflict(constraints,project,f)).find(Boolean);
          throw Error(reason || 'Für „'+project.name+'“'+(pin?' (Datei '+pin+')':'')+' gibt es keine freigegebene passende Version für Minecraft '+profile.gameVersion+' mit Loader '+profile.loader+'.');
        }
      }
      if (file.compatible === 'no' || file.supported === false) throw Error(project.name+': '+(file.reason || 'Datei nicht unterstützt.'));
      const step = {item:project,version:file};
      if (existing && String(existing.versionId) === String(file.id) && existing.enabled !== false) step.alreadyInstalled = true;
      const children = new Set();
      graph.set(id,{step,children});
      for (const dep of file.dependencies || []) {
        if (dep.type !== 'required') continue;
        if (++edges > 1000) throw Error('Zu viele Minecraft-Abhängigkeiten.');
        if (dep.source !== source) throw Error('Eine Zusatzmod stammt aus einer unerwarteten Quelle.');
        if (!profile.gameVersion || !profile.loader) throw Error('Für Minecraft-Abhängigkeiten zuerst Spielversion und Loader im Profil einstellen.');
        if (dep.versionId && !validId.test(dep.versionId)) throw Error('Ungültige Versionskennung einer Minecraft-Abhängigkeit.');
        let target = dep.id;
        if (!target && source === 'modrinth' && dep.versionId) target = (await exactFile(dep.versionId))?.project_id;
        if (!target || !validId.test(target)) throw Error('„'+project.name+'“ benötigt eine Zusatzmod ohne gültige Projekt-ID ('+(dep.fileName||'unbekannt')+').');
        if (dep.versionId) {
          const old = pins.get(target);
          if (old && old !== dep.versionId) throw Error('Widersprüchliche Versionen für „'+target+'“: '+old+' und '+dep.versionId+'.');
          pins.set(target,dep.versionId);
          if (graph.has(target) && graph.get(target).step.version.id !== dep.versionId) retry = true;
        }
        queue.add(target);
        children.add(target);
        if (queue.size > 100) throw Error('Zu viele Mod-Abhängigkeiten. Installation wurde angehalten.');
      }
      if (retry) break;
    }
    if (retry) { hints = pins; continue; }
    const ordered = [], visiting = new Set(), done = new Set();
    function visit(id) {
      if (done.has(id)) return;
      const {step,children} = graph.get(id);
      if (visiting.has(id)) throw Error('Zyklische Mod-Abhängigkeit bei „'+step.item.name+'“.');
      visiting.add(id);
      children.forEach(visit);
      visiting.delete(id);
      done.add(id);
      ordered.push(step);
    }
    visit(item.id);
    validatePlan(profile,ordered);
    return ordered;
  }
  throw Error('Die Versionsvorgaben der Minecraft-Mods lassen sich nicht eindeutig auflösen.');
}

function sourcesForGames(games=registry.list()) {
 const sources=SOURCES.map(s=>({...s,games:[],urls:{}}));
 sources.push({id:'vintagestory',name:'Vintage Story Mod DB',mode:'api',games:[],urls:{},note:'Öffentliche Suche, Projekttexte und ZIP-Dateien direkt ohne Schlüssel. Zurückgezogene Dateien werden abgefangen; Einrichtung derzeit aus der geprüften Downloadablage manuell.'});
 sources.push({id:'modworkshop',name:'ModWorkshop',mode:'browser',games:[],urls:{},note:'API vorhanden; vollständige Integration verlangt ein quelloffenes Community-Projekt. Hier Webansicht mit Übernahme unterstützter Downloads.'});
 for(const game of games)for(const source of game.extraSources||[])if(!sources.some(s=>s.id===source.id))sources.push({id:source.id,name:source.name,mode:'browser',games:[],urls:{},note:'Von dir hinzugefügte Webseite. Unterstützte Originaldownloads werden in ModHarbor geprüft; automatische Updates sind bei manuellen Quellen nicht verifiziert.'});
 for(const game of games)for(const source of sources){const id=game.id,b=game.bindings||{},v=b[source.id];let url='';
  if(id==='satisfactory'&&['github','thunderstore','gamebanana','modworkshop','nexus'].includes(source.id))continue;
  if(source.id==='thunderstore'&&v)url=`https://thunderstore.io/c/${v}/`;
  else if(source.id==='nexus'&&v)url=`https://www.nexusmods.com/games/${v}/mods`;
  else if(source.id==='gamebanana'&&v)url=`https://gamebanana.com/mods/games/${v}`;
  else if(source.id==='modworkshop'&&v)url=`https://modworkshop.net/games/${v}`;
  else if(source.id==='vintagestory'&&v)url='https://mods.vintagestory.at/';
  else if(source.id==='github')url='https://github.com/';
  else if(source.id==='curseforge'&&v)url=`https://www.curseforge.com/${v}/search?class=mc-mods`;
  else url=game.extraSources?.find(s=>s.id===source.id)?.url||SOURCES.find(s=>s.id===source.id)?.urls[id]||'';
  if(url){source.games.push(id);source.urls[id]=url;}
 }
 return sources.filter(s=>s.games.length);
}
module.exports = { Catalog, GAMES, SOURCES, sourcesForGames, compatibleVersion, parseRepository };
