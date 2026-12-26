'use strict';

(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const icons = {
    library: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m16 8-2.4 5.6L8 16l2.4-5.6Z"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9M15 3.1a4 4 0 0 1 0 7.8"/><circle cx="9" cy="7" r="4"/>',
    sliders: '<path d="M4 5h16M4 12h16M4 19h16"/><circle cx="8" cy="5" r="2" fill="currentColor"/><circle cx="16" cy="12" r="2" fill="currentColor"/><circle cx="10" cy="19" r="2" fill="currentColor"/>',
    download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a16 16 0 0 1 0 18 16 16 0 0 1 0-18"/>',
    settings: '<path d="m9 3-1 3-3 1-2 5 2 5 3 1 1 3h6l1-3 3-1 2-5-2-5-3-1-1-3Z"/><circle cx="12" cy="12" r="3"/>',
    refresh: '<path d="M20 7v5h-5M4 17v-5h5M5.5 7a7 7 0 0 1 12-2l2.5 3M4 16l2.5 3a7 7 0 0 0 12-2"/>',
    arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
    plus: '<path d="M12 4v16M4 12h16"/>',
    play: '<path d="m8 4 12 8-12 8Z" fill="currentColor" stroke="none"/>',
    folder: '<path d="M3 6h7l2 2h9v12H3Z"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8 12 3 3 5-6"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',
    external: '<path d="M14 3h7v7m0-7-11 11M10 3H4v17h17v-6"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
    trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
    file: '<path d="M5 3h9l5 5v13H5Zm9 0v6h5M8 13h8m-8 4h6"/>',
    upload: '<path d="M12 17V3m-4 4 4-4 4 4M4 16v5h16v-5"/>',
    link: '<path d="m10 14 4-4m-6 6-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m4 2 2-2a4 4 0 0 0-6-6l-4 4" transform="translate(3 1) scale(.9)"/>',
    box: '<path d="m12 3 9 5-9 5-9-5Zm-9 5v10l9 4 9-4V8M12 13v9m-5-17 10 5"/>',
    chevron: '<path d="m9 5 7 7-7 7"/>'
  };
  const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.info}</svg>`;
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = String(text);
    return node;
  };
  const svgNode = name => {
    const node = el('span'); node.innerHTML = icon(name); return node;
  };
  const btn = (label, fn, cls = 'secondary', ico) => {
    const b = el('button', `button ${cls}`); b.type = 'button';
    if (ico) b.append(svgNode(ico)); b.append(el('span', '', label));
    if (fn) b.addEventListener('click', fn); return b;
  };
  const tag = (text, cls = '') => el('span', `tag ${cls}`, text);
  const fmtNumber = x => Number.isFinite(Number(x)) ? Intl.NumberFormat('de-DE', { notation: Number(x) > 99999 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(Number(x)) : '–';
  const fmtDate = x => x && !Number.isNaN(new Date(x).getTime()) ? new Date(x).toLocaleDateString('de-DE') : 'Datum unbekannt';
  const gameLabels = { satisfactory:'Satisfactory', repo: 'R.E.P.O.', minecraft: 'Minecraft Java', fallout4: 'Fallout 4', supermarket: 'Supermarket Together' };
  const gameLabel=id=>state.bootstrap?.games?.find(g=>g.id===id)?.name||gameLabels[id]||id;
  const gameCover=id=>{const src=state.bootstrap?.games?.find(g=>g.id===id)?.cover;return src&&!/^assets\/covers\/.*\.jpg$/i.test(src)?src:'assets/covers/default.svg';};
  const downloadOnly=id=>state.bootstrap?.games?.find(g=>g.id===id)?.adapter==='browse';
  const glyphs = { repo: 'R.E.P.O.', minecraft: 'MC', fallout4: '4', supermarket: 'ST' };
  const sourceNames = { ficsit:'FICSIT.app', all: 'Alle direkten Quellen', thunderstore: 'Thunderstore', modrinth: 'Modrinth', nexus: 'Nexus Mods', github: 'GitHub Releases', gamebanana: 'GameBanana', vintagestory: 'Vintage Story Mod DB', modworkshop: 'ModWorkshop', local: 'Eigene / importierte Mod' };
  let guide;const mapSearches=new Map();
  const state = { bootstrap: null, view: 'library', gameId: null, tab: 'discover', profileIds: {}, query: '', source: 'all', minecraftContent:'mod', minecraftSideFilter:'all', smart: false, searchInfo: null, repository: '', items: [], warnings: [], searched: false, searching: false, configFiles: [], config: null, online: { enabled: false, groups: [] }, configMode: 'form', installed: [], modalVersions: [], selectedVersion: null, busy: false, diagnosticProfileId: null, diagnosticReport: null, diagnosticLoading: false, diagnosticLive: null };
  const bridge = window.harbor;
  const discoveryCache = new Map(), artCache = new Map(), artRequests = new Set(), updateChecks = new Map(), updateFeedback = new Map();
  let searchSequence = 0, configReadSequence = 0;
  let progressTimer;
  let unsubscribe, unsubscribeState, onlineTimer, onlinePoll, refreshSequence = 0, liveRefresh, liveAgain = false;
  let selectedFriendId = null;
  const seenFriendRequests = new Set();
  function updateFriendRequests() {
    const requests = (state.bootstrap?.friends?.contacts || []).filter(f => f.requestType === 'incoming');
    const button = $('[data-friends-nav]');
    if (button) {
      button.querySelector('.friend-request-badge')?.remove();
      if (requests.length) { const badge = el('span', 'friend-request-badge', requests.length); badge.setAttribute('aria-hidden', 'true'); button.append(badge); }
      button.title = requests.length ? `${requests.length} offene Freundschaftsanfrage${requests.length === 1 ? '' : 'n'}` : 'Profile & Freunde';
    }
    for (const friend of requests) if (!seenFriendRequests.has(friend.id)) { seenFriendRequests.add(friend.id); toast(`${friend.name} möchte dich als Freund hinzufügen. Unter „Profile & Freunde“ kannst du annehmen oder ablehnen.`); }
  }
  async function pollOnline(renderAfter = false) {
    if (onlinePoll) return onlinePoll;
    onlinePoll = (async () => { try { state.online = await api('online.status');
      for (const node of $$('[data-online-profile]')) node.textContent = state.online.groups?.find(g => g.profileId === node.dataset.onlineProfile)?.message || 'Verbindung wird vorbereitet';
      const error = $('#online-error'); if (error) { error.textContent = state.online.error || ''; error.hidden = !state.online.error; }
      if (renderAfter && state.view === 'profiles') render();
    } catch {} finally { onlinePoll = null; } })();
    return onlinePoll;
  }

  async function api(action, payload = {}) {
    if (!bridge || typeof bridge.invoke !== 'function') throw new Error('Desktop-Verbindung nicht verfügbar. Bitte die ModHarbor-Anwendung starten.');
    try { return await bridge.invoke(action, payload); } catch (error) { throw new Error(String(error.message||error).replace(/^Error invoking remote method 'harbor:invoke': (?:Error: )?/,'')); }
  }
  const currentGame = () => (state.bootstrap?.games || []).find(g => g.id === state.gameId);
  const allProfiles = () => state.bootstrap?.profiles || [];
  const profilesFor = id => allProfiles().filter(p => p.gameId === id);
  const currentProfile = () => {
    const profiles = profilesFor(state.gameId);
    return profiles.find(p => p.id === state.profileIds[state.gameId]) || profiles[0];
  };
  function selectProfile(id) {
    state.profileIds[state.gameId] = id; state.config = null; state.configFiles = []; state.searched = false; searchSequence++; render();
  }
  function messageOf(value, fallback = 'Erledigt.') {
    if (typeof value === 'string') return value;
    return value?.message || fallback;
  }
  function toast(message, error = false) {
    if (!message) return;
    const box = el('div', `toast${error ? ' error' : ''}`);
    box.append(svgNode(error ? 'info' : 'check'), el('span', '', String(message)));
    const close = el('button'); close.innerHTML = icon('close'); close.setAttribute('aria-label', 'Meldung schließen'); close.addEventListener('click', () => box.remove()); box.append(close);
    const region=$('#toast-region');
    while(region.children.length>=5){const transient=[...region.children].find(item=>!item.classList.contains('error'));(transient||region.firstElementChild).remove();}
    region.append(box);if(!error)setTimeout(() => box.remove(), 8500);
  }
  function progress(event) {
    if (!event) return;
    if(event.phase==='project'){
      const profile=allProfiles().find(p=>p.id===event.profileId&&p.gameId===event.item?.gameId&&!p.subscription);
      if(profile&&$('#modal').open&&$('#modal .mod-description')&&$('#modal .version-row'))closeModal();
      if(!profile||$('#modal').open)return toast('Bitte den offenen Dialog abschließen und das Projekt im Browser erneut öffnen.',true);
      state.profileIds[profile.gameId]=profile.id;go('game',profile.gameId,'installed');modDialog(event.item);return;
    }
    if(['fomod','layout','requirements'].includes(event.phase)&&event.downloadId)requestFomod(event);
    if (event.phase === 'error' && event.message) toast(event.message, true);
    if (event.phase === 'done' && state.bootstrap && !bridge.onStateChanged) requestLiveRefresh();
    clearTimeout(progressTimer);
    $('#progress-panel').hidden = false;
    $('#progress-message').textContent = event.message || 'Wird verarbeitet …';
    $('#footer-status').textContent = event.message || 'Wird verarbeitet …';
    const value = $('#progress-value');
    if (Number.isFinite(event.percent)) { value.value = Math.min(100, Math.max(0, event.percent)); $('#progress-percent').textContent = `${Math.round(event.percent)} %`; }
    else { value.removeAttribute('value'); $('#progress-percent').textContent = ''; }
    progressTimer = setTimeout(() => { $('#progress-panel').hidden = true; $('#footer-status').textContent = 'Bereit für deine nächste Runde'; }, event.phase === 'error' ? 15000 : ['done', 'complete'].includes(event.phase) ? 5500 : 12000);
  }
  async function run(action, payload, { refresh = true, notice = true } = {}) {
    try {
      const result = await api(action, payload);
      if(result?.needsSelection)requestFomod(result);
      if (refresh) await refreshData(false);
      if (notice) toast(messageOf(result));
      return result;
    } catch (error) { toast(error.message || String(error), true); return null; }
  }
  async function refreshData(renderNow = true) {
    if (state.bootstrap && !renderNow && await api('bootstrap.revision') === state.bootstrap.stateRevision) return false;
    const sequence = ++refreshSequence, data = await api('bootstrap');
    if (!data || sequence !== refreshSequence || (data.stateRevision || 0) < (state.bootstrap?.stateRevision || 0)) return false;
    const changed = !state.bootstrap || data.stateRevision !== state.bootstrap.stateRevision;
    state.bootstrap = data; if (data.online) state.online = data.online;
    $('#app-version').textContent = state.bootstrap.version || '0.1.17';
    guide?.setEnabled(state.bootstrap.settings?.guidedMode===true);
    updateFriendRequests();
    if (renderNow) render();
    return changed;
  }
  function renderLive() {
    // The editor owns its unsaved buffer and DOM. Incoming profile changes must
    // not reset it, partially entered settings, an open dialog, or keyboard focus.
    if(state.view==='settings'){updateAIStatus();return;}
    if (state.view === 'configs' || (state.view === 'game' && state.tab === 'configuration')) return;
    const host = $('#content'), scroll = host.scrollTop, pageScroll = window.scrollY;
    const active = document.activeElement, inside = host.contains(active);
    const inputs = $$('input,textarea,select', host), index = inside ? inputs.indexOf(active) : -1;
    const typed = inputs.map(n => ({ label: n.getAttribute('aria-label'), value: n.value, type: n.type }));
    const buttonLabel = active?.tagName === 'BUTTON' ? active.getAttribute('aria-label') || active.textContent : null;
    const label = active?.getAttribute('aria-label'), start = active?.selectionStart, end = active?.selectionEnd;
    render(); host.scrollTop = scroll; window.scrollTo(0, pageScroll);
    for (const [i,n] of $$('input,textarea,select', host).entries()) if (typed[i]?.label === n.getAttribute('aria-label') && ['text','search'].includes(n.type) && typed[i].type === n.type) n.value = typed[i].value;
    if (inside && index >= 0) {
      const next = $$('input,textarea,select', host)[index];
      if (next && next.getAttribute('aria-label') === label) { next.focus({ preventScroll: true }); if (typeof start === 'number' && next.setSelectionRange) try { next.setSelectionRange(start, end); } catch {} }
    }
    else if (buttonLabel) { const buttons = $$('button').filter(b => (b.getAttribute('aria-label') || b.textContent) === buttonLabel); if (buttons.length === 1) buttons[0].focus({ preventScroll: true }); }
  }
  function requestLiveRefresh() {
    if (liveRefresh) { liveAgain = true; return liveRefresh; }
    liveRefresh = (async () => {
      do { liveAgain = false; if (await refreshData(false)) renderLive(); } while (liveAgain);
    })().catch(() => {}).finally(() => { liveRefresh = null; });
    return liveRefresh;
  }
  function go(view, gameId = null, tab = 'discover') {
    searchSequence++;
    if (state.gameId !== gameId) { state.items = []; state.warnings = []; state.searched = false; state.query = ''; state.source = 'all'; state.config = null; }
    state.view = view; state.gameId = gameId; state.tab = tab; state.searching = false;
    if (view === 'game' && tab === 'discover') { state.searched = false; state.items = []; state.warnings = []; }
    render(); $('#content').focus({ preventScroll: true });
  }
  function artwork(url, name, cls = 'mod-icon', gameId) {
    const box = el('div', cls, (name || '?').slice(0, 1));
    const fallback = gameId ? gameCover(gameId) : '';
    let src = fallback;
    try { const u = new URL(url); if (u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.') && !/^(?:localhost|[\d.]+)$|:|\.(?:local|localhost|internal|lan|home)$/i.test(u.hostname)) src = u.href; } catch {}
    if (src) {
      const image = el('img'); image.alt = name || ''; image.src = src; image.loading = 'lazy'; image.referrerPolicy = 'no-referrer';
      image.addEventListener('error', () => { if (fallback && image.getAttribute('src') !== fallback) image.src = fallback; else { image.remove(); box.textContent = (name || '?').slice(0, 1); } }); box.replaceChildren(image);
    }
    return box;
  }
  function discoverKey() { const p = currentProfile(); return JSON.stringify([state.gameId, state.source, state.minecraftContent, state.minecraftSideFilter, state.smart, state.query, state.repository, p?.id || '', p?.gameVersion || '', p?.loader || '', p?.loaderVersion || '']); }
  function ensureArtwork(profile) {
    const missing = (profile.mods || []).filter(m => !m.icon && !artCache.has(m.id));
    const key = profile.id + ':' + missing.map(m => m.id).join(',');
    if (!missing.length || artRequests.has(key)) return;
    artRequests.add(key);
    api('catalog.artwork', { profileId: profile.id }).then(result => {
      for (const item of result.items || []) if (item.icon) artCache.set(item.modId, item);
      if (state.view === 'game' && state.tab === 'installed' && currentProfile()?.id === profile.id) render();
    }).catch(() => {});
  }
  function makeHeader(title, subtitle, actions = []) {
    const header = el('div', 'page-header'); const copy = el('div');
    copy.append(el('h1', '', title));
    if (subtitle) copy.append(el('p', '', subtitle)); header.append(copy);
    if (actions.length) { const wrap = el('div', 'header-actions'); wrap.append(...actions); header.append(wrap); }
    return header;
  }
  function sectionHeading(title, extra) {
    const h = el('div', 'section-heading'); h.append(el('h2', '', title)); if (extra) h.append(extra); return h;
  }
  function notice(text, kind = '') {
    const n = el('div', `notice ${kind}`); n.append(svgNode(kind === 'warning' ? 'info' : 'shield'), el('p', '', text)); return n;
  }
  function renderNexusTasks(host, profileId) {
    for(const task of state.bootstrap.sharedDownloads||[]){
      if(profileId&&task.profileId!==profileId)continue;
      const panel=el('section','panel archive-task');panel.dataset.archiveProfile=task.profileId;
      panel.append(el('h3','',task.status==='blocked'?'Einrichtung der Moddateien angehalten':'Moddateien von deinem Freund empfangen'),el('p','',task.message),el('p','inline-note','Für diese vom Autor freigegebenen Originaldateien ist kein Nexus-Login erforderlich. Prüfung und vollständige Einrichtung folgen nach dem Empfang.'));host.append(panel);
      if(task.status==='blocked')panel.append(btn('Erneut prüfen',()=>syncProfile(task.profileId),'secondary compact','refresh'));
    }
    for (const queue of state.bootstrap.nexusDownloads || []) {
      if (profileId && queue.profileId !== profileId) continue;
      const profile = allProfiles().find(p => p.id === queue.profileId);
      if (!profile) continue;
      const panel = el('section', 'panel nexus-task'); panel.dataset.nexusProfile = profile.id;
      panel.append(el('h3', '', 'Nexus-Downloads bestätigen'), el('p', '', `${profile.name} · ${queue.message}`));
      panel.append(el('p', 'nexus-instruction', queue.instruction));
      const actions = el('div', 'header-actions');
      if (queue.remaining) actions.append(btn('Nexus-Downloads fortsetzen', () => run('nexus.openDownload', { profileId: profile.id }, { notice: false }), 'primary compact', 'external'));
      actions.append(btn('Erneut prüfen', () => syncProfile(profile.id), 'secondary compact', 'refresh')); panel.append(actions);
      const details = el('details'); details.append(el('summary', '', `${queue.total} benötigte Nexus-Datei${queue.total === 1 ? '' : 'en'}`));
      for (const item of queue.items) {
        const row = el('div', 'nexus-file');
        row.append(el('strong', '', `${item.name} · ${item.version}`), el('p', 'text-break', item.fileName || 'Dateiname fehlt'), tag(({ waiting: 'Bestätigung nötig', downloaded: 'Empfangen · Prüfung bei Einrichtung', automatic: 'Eigener Direktzugang verfügbar', unsupported: 'Einrichtung angehalten' })[item.status] || item.status, item.status === 'unsupported' ? 'bad' : 'warn'));
        if (item.reason) row.append(el('p', 'form-error', item.reason));
        if (item.alternative) row.append(el('p', 'inline-note', `${item.alternative.name}: ${item.alternative.note}`));
        if (item.status === 'waiting') row.append(btn('Diese Datei auf Nexus öffnen', () => run('nexus.openDownload', { profileId: profile.id, requestId: item.requestId }, { notice: false }), 'text compact', 'external'));
        details.append(row);
      }
      panel.append(details, el('p', 'inline-note', 'Das Profil wird vollständig eingerichtet, sobald alle benötigten Dateien vorhanden sind und ihre Prüfung bestanden haben.')); host.append(panel);
    }
  }
  function rightsLabel(rights){return rights?.status==='allowed'?'Dateiversand freigegeben · Beleg hinterlegt':rights?.status==='denied'?'Dateiversand laut Beleg nicht freigegeben':'Dateifreigabe ungeklärt';}
  function rightsDetails(rights){
    const box=el('section','mod-rights');box.append(tag(rightsLabel(rights),rights?.status==='allowed'?'good':'warn'));
    box.append(el('p','',rights?.reason||'Es liegt noch kein geprüfter Freigabebeleg vor.'));
    if(rights?.author)box.append(el('p','',`Autor: ${rights.author}`));
    if(rights?.checkedAt)box.append(el('p','inline-note',`Vom Herausgeber geprüft am ${new Date(rights.checkedAt).toLocaleString('de-DE')}`));
    if(rights?.versionId)box.append(el('p','inline-note',`Nur für ${rights.version||'diese Version'} · Datei ${rights.versionId}${rights.sha256?' · SHA256 '+rights.sha256.slice(0,12)+'…':''}. Andere Dateien und Updates benötigen einen eigenen Beleg.`));
    if(rights?.quote){const original=el('details');original.append(el('summary','','Originalangaben und Bedingungen'),el('p','text-break',rights.quote));if(rights.notes)original.append(el('p','text-break',rights.notes));if(rights.credits)original.append(el('p','text-break',rights.credits));box.append(original);}
    if(rights?.url)box.append(btn('Freigabe auf der Originalseite',()=>run('source.open',{sourceId:rights.source,gameId:rights.gameId,itemId:rights.projectId,url:rights.url,profileId:currentProfile()?.gameId===rights.gameId?currentProfile().id:undefined},{refresh:false,notice:false}),'text compact','external'));
    box.append(el('p','inline-note','Diese Anzeige dokumentiert die Prüfung des Herausgebers. ModHarbor prüft die Rechtslage nicht automatisch. Ungeklärt bedeutet keine hinterlegte Freigabe für den Dateiversand; private Nutzung allein ist keine pauschale Erlaubnis.'));
    return box;
  }
  async function installedRights(profile,mod){
    const body=el('div');body.append(rightsDetails(mod.redistribution));
    body.append(el('p','',mod.originalArchiveAvailable?'Beim Einrichten wurde das unveränderte Originalarchiv gespeichert. Vor direktem Versand wird es erneut geprüft.':'Für direkten Versand muss das passende Originalarchiv verfügbar sein. Alte Downloads werden nur bei exakt passender Prüfsumme wiederverwendet.'));
    const actions=[btn('Schließen',closeModal)];
    if(!profile.subscription&&['nexus','local'].includes(mod.source))actions.push(btn(mod.redistribution?.basis==='user-reviewed'?'Beleg bearbeiten':'Freigabebeleg hinterlegen',()=>rightsForm(profile,mod),'primary','shield'));
    openModal(`Dateifreigabe · ${mod.name}`,body,actions,'shield');
  }
  function rightsForm(profile,mod){
    const body=el('div','rights-form'),old=mod.redistribution||{};
    body.append(el('p','',`Beleg für ${mod.name} ${mod.version} · Datei ${mod.versionId}. Dieser Beleg wird mit deinen Freunden geteilt. Ein Import allein belegt keine Urheberschaft oder Erlaubnis zur Weitergabe.`));
    if(mod.source==='nexus')body.append(btn('Freigabe auf Nexus ansehen',()=>run('source.open',{sourceId:'nexus',gameId:profile.gameId,profileId:profile.id,itemId:mod.projectId,url:mod.url},{refresh:false,notice:false}),'text compact','external'));
    const controls={};
    for(const [id,label,value,multiline,max] of [['author','Autor',old.author||mod.author||'',false,200],['quote','Freigabetext oder Begründung',old.quote||'',true,1500],['notes','Bedingungen des Autors',old.notes||'',true,5000],['credits','Zusätzliche Credits',old.credits||'',true,5000]]){
      const wrap=el('div','field'),l=el('label','',label),input=el(multiline?'textarea':'input','input');input.id='rights-'+id;l.htmlFor=input.id;input.value=value;input.maxLength=max;if(multiline)input.rows=id==='quote'?4:2;else input.type='text';wrap.append(l,input);body.append(wrap);controls[id]=input;
    }
    const status=select([{value:'unknown',label:'Ungeklärt'},{value:'allowed',label:'Weitergabe laut Beleg erlaubt'},{value:'denied',label:'Nicht für Dateiversand freigegeben'}],old.status||'unknown','Freigabestatus');const field=el('div','field'),label=el('label','','Freigabestatus');status.id='rights-status';label.htmlFor=status.id;field.append(label,status);body.append(field);
    const confirmLabel=el('label','rights-confirm'),confirmed=el('input');confirmed.type='checkbox';confirmed.checked=false;confirmLabel.append(confirmed,el('span','','Ich habe geprüft, dass die Weitergabe dieser unveränderten Originaldatei erlaubt ist und alle Bedingungen erfüllt werden.'));body.append(confirmLabel);
    const save=btn('Beleg speichern',async()=>{
      const claim={status:status.value,confirmed:confirmed.checked};for(const [key,input] of Object.entries(controls))claim[key]=input.value;
      const r=await run('mod.rights.set',{profileId:profile.id,modId:mod.id,expectedVersionId:mod.versionId,expectedSha256:mod.hashes?.sha256,claim},{notice:false});if(r){closeModal();render();toast('Dateigebundener Freigabebeleg gespeichert. Die Online-Freigabe folgt deiner Auswahl.');}
    },'primary','check');
    const update=()=>{confirmed.disabled=status.value!=='allowed';save.disabled=!controls.author.value.trim()||!controls.quote.value.trim()||(status.value==='allowed'&&!confirmed.checked);};
    status.addEventListener('change',update);confirmed.addEventListener('change',update);for(const input of Object.values(controls))input.addEventListener('input',update);update();
    openModal(`Freigabebeleg · ${mod.name}`,body,[btn('Abbrechen',closeModal),save],'shield');
  }
  function empty(title, text, action, ico = 'box') {
    const node = el('div', 'empty-state'); node.append(svgNode(ico), el('h2', '', title), el('p', '', text)); if (action) node.append(action); return node;
  }
  function loading(text = 'Wird geladen …') {
    const n = el('div', 'loading-inline'); n.append(el('span', 'loading-spinner small'), el('span', '', text)); return n;
  }
  function toggle(checked, label, onChange, disabled = false, accessibleLabel = label) {
    const node = el('label', 'toggle'); const input = el('input'); input.type = 'checkbox'; input.checked = Boolean(checked); input.disabled = disabled; input.setAttribute('aria-label', accessibleLabel || 'Einstellung aktivieren');
    input.addEventListener('change', () => onChange(input.checked)); node.append(input, el('span', 'toggle-track')); if (label) node.append(el('span', '', label)); return node;
  }
  function select(options, value, label, onChange, cls = '') {
    const s = el('select', `select ${cls}`); s.setAttribute('aria-label', label);
    for (const option of options) { const o = el('option', '', option.label); o.value = option.value; s.append(o); } s.value = value || '';
    if (onChange) s.addEventListener('change', () => onChange(s.value)); return s;
  }
  function textField(label, value = '', placeholder = '', type = 'text') {
    const f = el('div', 'field'); const input = el('input', 'input'); input.type = type; input.value = value; input.placeholder = placeholder; input.setAttribute('aria-label', label); input.autocomplete = type === 'password' ? 'new-password' : 'off'; f.append(el('label', '', label), input); return { node: f, input };
  }
  function renderNav() {
    const nav = $('#nav-main'); nav.replaceChildren();
    const links = [['library', 'Spielbibliothek', 'library'], ['profiles', 'Profile & Freunde', 'users'], ['diagnostics', 'Diagnose', 'shield'], ['configs', 'Konfiguration', 'sliders'], ['sources', 'Mod-Quellen', 'globe'], ['downloads', 'Downloads', 'download']];
    for (const [view, label, ico] of links) {
      const b = el('button', `nav-button${state.view === view ? ' active' : ''}`); b.dataset.view=view; b.append(svgNode(ico), el('span', '', label)); b.addEventListener('click', () => go(view)); nav.append(b);
      if (view === 'profiles') b.dataset.friendsNav = '';
    }
    updateFriendRequests();
    const gameNav = $('#nav-games'); gameNav.replaceChildren();
    for (const g of (state.bootstrap?.games || []).filter(g=>g.added!==false)) {
      const b = el('button', `nav-button game-nav ${g.id}${state.view === 'game' && state.gameId === g.id ? ' active' : ''}`);
      const art=artwork('', g.name, 'game-nav-icon', g.id);art.setAttribute('aria-hidden','true');b.dataset.game=g.id;b.dataset.guide='game-nav';b.append(art, el('span', '', g.name || gameLabel(g.id))); b.addEventListener('click', () => go('game', g.id,g.id==='houseflipper2'?'maps':'discover')); gameNav.append(b);
    }
    if(!gameNav.children.length)gameNav.append(el('p','sidebar-empty','Füge Spiele in der Bibliothek hinzu.'));
    for (const view of ['settings','legal']) $$('[data-view="'+view+'"]').forEach(b => { b.classList.toggle('active', state.view === view); if(state.view===view)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current'); });
    $('#breadcrumb').replaceChildren(el('span', '', 'Dein Spielraum'));
    $('#breadcrumb').append(el('span', 'muted', '/'), el('b', '', state.view === 'game' ? currentGame()?.name || 'Spiel' : ({ library: 'Spielbibliothek', profiles: 'Profile & Freunde', diagnostics:'Diagnose', configs: 'Konfiguration', sources: 'Mod-Quellen', downloads: 'Downloads', settings: 'Einstellungen', legal: 'Quellen & Rechtliches' }[state.view] || 'ModHarbor')));
  }
  function pageTargets() {
    const nodes=$$('#content [data-tool-label], #content .mod-card, #content .file-button, #content .source-card, #content h2, #content h3');
    return nodes.filter(node=>node.getClientRects().length&&(!node.closest('[data-tool-label]')||node.hasAttribute('data-tool-label')))
      .map(node=>({node,label:(node.dataset.toolLabel||node.querySelector('h3')?.textContent||node.textContent||'').trim(),title:(node.dataset.toolTitle||node.querySelector('h3')?.textContent||node.textContent||'').trim().slice(0,120)}))
      .filter(x=>x.label&&x.title);
  }
  function showPageFinder() {
    const targets=pageTargets();if(!targets.length)return;
    const body=el('div','page-finder'),field=textField('Auf dieser Seite finden','','Mod, Datei oder Einstellung eingeben');field.input.type='search';field.input.autocomplete='off';
    const status=el('p','inline-note','Die Seite bleibt vollständig sichtbar. Ein Treffer führt dich direkt zur Stelle.');
    const results=el('div','page-finder-results');body.append(field.node,status,results);
    function draw(){const query=field.input.value.trim().toLocaleLowerCase('de-DE');const matches=query?targets.filter(x=>x.label.toLocaleLowerCase('de-DE').includes(query)):targets;results.replaceChildren();status.textContent=query?`${matches.length} Treffer auf dieser Seite. Die übrigen Inhalte bleiben sichtbar.`:'Die Seite bleibt vollständig sichtbar. Ein Treffer führt dich direkt zur Stelle.';
      for(const target of matches.slice(0,30)){const jump=btn(target.title,()=>{closeModal();requestAnimationFrame(()=>{target.node.scrollIntoView({behavior:'smooth',block:'center'});target.node.classList.add('tool-found');target.node.setAttribute('tabindex',target.node.getAttribute('tabindex')||'-1');target.node.focus({preventScroll:true});setTimeout(()=>target.node.classList.remove('tool-found'),2200);});},'secondary compact','arrow');results.append(jump);}
      if(!matches.length)results.append(el('p','inline-note','Hier gibt es keinen passenden Treffer.'));
      if(matches.length>30)results.append(el('p','inline-note',`Weitere ${matches.length-30} Treffer: Suche genauer.`));}
    field.input.addEventListener('input',draw);draw();openModal('Auf dieser Seite finden',body,[btn('Schließen',closeModal)],'search');field.input.focus({preventScroll:true});
  }
  function renderPageTools() {
    const host=$('#page-tools');if(!host)return;host.replaceChildren();
    const profile=currentProfile(),configPage=state.view==='configs'||state.view==='game'&&state.tab==='configuration',installedPage=state.view==='game'&&state.tab==='installed';
    const actions=[];
    if(pageTargets().length)actions.push(['Auf dieser Seite finden',showPageFinder,'search']);
    if(installedPage&&profile&&!profile.subscription)actions.push(['Mod-Updates prüfen',manualCheckModUpdates,'refresh']);
    if(installedPage&&profile&&!profile.subscription)actions.push(['Eigene Mod hinzufügen',()=>importArchive(),'download']);
    if(configPage&&profile)actions.push(['Konfigurationen neu laden',()=>loadConfigFiles(true),'refresh'],['Profilordner öffnen',()=>run('config.openFolder',{profileId:profile.id},{refresh:false,notice:false}),'folder']);
    if(!actions.length){host.hidden=true;return;}
    host.hidden=false;const trigger=btn('Werkzeuge',null,'secondary compact','sliders'),menu=el('div','page-tools-menu');trigger.setAttribute('aria-expanded','false');trigger.setAttribute('aria-haspopup','menu');menu.hidden=true;menu.setAttribute('role','menu');
    trigger.addEventListener('click',()=>{menu.hidden=!menu.hidden;trigger.setAttribute('aria-expanded',String(!menu.hidden));});
    for(const [label,action,ico] of actions){const button=btn(label,()=>{menu.hidden=true;trigger.setAttribute('aria-expanded','false');action();},'text compact',ico);button.setAttribute('role','menuitem');menu.append(button);}
    host.append(trigger,menu);
  }
  function render() {
    renderNav(); const c = $('#content');
    const snapshot=state.view==='diagnostics'?diagnosticSnapshot(c):null;
    c.replaceChildren();
    if (!state.bootstrap) { c.append(empty('ModHarbor ist bereit', 'Starte die Desktop-Anwendung, um Spiele, Profile und echte Mod-Kataloge zu verbinden.', null, 'library')); return; }
    if (state.view === 'library') renderLibrary(c);
    else if (state.view === 'game') renderGame(c);
    else if (state.view === 'profiles') renderProfiles(c);
    else if (state.view === 'diagnostics') {
      renderDiagnostics(c,snapshot);
      if(snapshot?.profileId===state.diagnosticProfileId) {
        c.scrollTop=snapshot.scrollTop;
        if(snapshot.focus)$$('[data-diag-key]',c).find(n=>n.dataset.diagKey===snapshot.focus)?.focus({preventScroll:true});
      }
    }
    else if (state.view === 'configs') renderConfigsPage(c);
    else if (state.view === 'sources') renderSources(c);
    else if (state.view === 'downloads') renderDownloads(c);
    else if (state.view === 'legal') renderLegal(c);
    else renderSettings(c);
    renderPageTools();
    $$('[data-icon]').forEach(n => n.innerHTML = icon(n.dataset.icon));
    guide?.update();
    if (state.view === 'game' && state.tab === 'discover' && !state.searched && !state.searching) queueMicrotask(() => { if (state.view === 'game' && state.tab === 'discover' && !state.searched && !state.searching) searchCatalog(true); });
  }

  // Keep the selected profile, open evidence and keyboard position across live updates.
  let diagnosticRequest=0;
  function diagnosticSnapshot(host){
    const panel=$('.diagnostic-controls',host);
    if(!panel)return null;
    const keyed=$$('[data-diag-key]',host);
    return {profileId:panel.dataset.profileId,scrollTop:host.scrollTop,focus:document.activeElement?.dataset?.diagKey,
      open:new Set(keyed.filter(n=>n.open).map(n=>n.dataset.diagKey)),
      scroll:new Map(keyed.filter(n=>n.scrollTop).map(n=>[n.dataset.diagKey,n.scrollTop]))};
  }
  function diagnosticDate(value){
    const d=new Date(value);
    return value&&!Number.isNaN(d.getTime())?d.toLocaleString('de-DE'):'Zeit unbekannt';
  }
  async function loadDiagnostics(silent=false){
    const profileId=state.diagnosticProfileId;
    if(!profileId||state.diagnosticLoading===profileId)return;
    const request=++diagnosticRequest;
    state.diagnosticLoading=profileId;
    state.diagnosticError=null;
    if(!silent&&state.view==='diagnostics')render();
    try{
      const [checked,live]=await Promise.allSettled([api('diagnostics.report',{profileId}),api('diagnostics.liveStatus')]);
      if(request!==diagnosticRequest||state.diagnosticProfileId!==profileId)return;
      // Keep the stop control available even if reading this profile fails.
      if(live.status==='fulfilled')state.diagnosticLive=live.value;
      if(checked.status==='rejected')throw checked.reason;
      const report=checked.value;
      if(report?.profile?.id!==profileId)throw Error('Der Bericht gehört zu einem anderen Profil.');
      state.diagnosticReport=report;
      if(live.status==='rejected')state.diagnosticError='Der Live-Status konnte nicht aktualisiert werden.';
    }catch(error){
      if(request===diagnosticRequest&&state.diagnosticProfileId===profileId)state.diagnosticError=error.message||String(error);
    }finally{
      if(request===diagnosticRequest){
        state.diagnosticLoading=false;
        if(state.view==='diagnostics')render();
      }
    }
  }
  async function exportDiagnostics(profileId,format){
    if(state.diagnosticExport)return;
    state.diagnosticExport=format;
    if(state.view==='diagnostics')render();
    try{
      const result=await api('diagnostics.export',{profileId,format});
      if(!result.cancelled){
        if(state.diagnosticProfileId===profileId&&result.report?.profile?.id===profileId)state.diagnosticReport=result.report;
        toast((format==='zip'?'Diagnosepaket':'Bericht')+' gespeichert in '+result.path);
      }
    }catch(error){toast(error.message||String(error),true);}
    finally{state.diagnosticExport=null;if(state.view==='diagnostics')render();}
  }
  async function toggleDiagnostics(profileId,active){
    if(state.diagnosticSwitching)return;
    state.diagnosticSwitching=true;
    if(state.view==='diagnostics')render();
    try{
      state.diagnosticLive=await api(active?'diagnostics.liveStop':'diagnostics.liveStart',{profileId});
      // A scheduled report may predate the change. Request a fresh snapshot.
      diagnosticRequest++;state.diagnosticLoading=false;
      await loadDiagnostics(true);
      toast(active?'Live-Diagnose beendet.':'Live-Diagnose läuft. Du kannst jetzt das Spiel starten.');
    }catch(error){toast(error.message||String(error),true);}
    finally{state.diagnosticSwitching=false;if(state.view==='diagnostics')render();}
  }
  function renderDiagnostics(c,snapshot){
    const profiles=allProfiles();
    if(!profiles.some(p=>p.id===state.diagnosticProfileId)){
      state.diagnosticProfileId=profiles[0]?.id||null;
      state.diagnosticReport=null;state.diagnosticError=null;
    }
    const profileId=state.diagnosticProfileId;
    const view=snapshot?.profileId===profileId?snapshot:null;
    const keyed=(node,key)=>{node.dataset.diagKey=key;return node;};
    const logText=(text,key)=>{
      const pre=keyed(el('pre','diagnostic-log',text),key);
      pre.tabIndex=0;
      if(view?.scroll.has(key))queueMicrotask(()=>{if(pre.isConnected)pre.scrollTop=view.scroll.get(key);});
      return pre;
    };
    // Heavy stack traces and histories enter the DOM only on demand.
    const disclosure=(key,caption,fill,cls='')=>{
      const node=keyed(el('details','diagnostic-row '+cls),key);
      const summary=keyed(el('summary'),'summary-'+key);
      summary.append(caption);node.append(summary);
      let ready=false;
      const reveal=()=>{if(node.open&&!ready){ready=true;fill(node);}};
      node.addEventListener('toggle',reveal);
      if(view?.open.has(key)){node.open=true;reveal();}
      return node;
    };
    c.append(makeHeader('Diagnose','Prüfe dein Profil und die Spielprotokolle. Klappe einen Hinweis auf, um die Quelle und die nächsten Schritte zu sehen.'));
    if(!profiles.length){c.append(notice('Erstelle zuerst ein Profil, um eine Diagnose zu starten.'));return;}
    const controls=el('section','panel diagnostic-controls');
    controls.dataset.profileId=profileId;
    controls.append(el('h2','','Profil auswählen'));
    controls.append(keyed(select(profiles.map(p=>({value:p.id,label:p.name+' · '+gameLabel(p.gameId)})),profileId,'Diagnoseprofil',value=>{
      if(value===state.diagnosticProfileId)return;
      state.diagnosticProfileId=value;state.diagnosticReport=null;state.diagnosticError=null;
      loadDiagnostics();
      $('.diagnostic-controls select')?.focus({preventScroll:true});
    }),'profile'));
    const actions=el('div','header-actions');
    const active=state.diagnosticLive?.active&&state.diagnosticLive.profileId===profileId;
    const other=state.diagnosticLive?.active&&!active;
    const busy=state.diagnosticLoading===profileId;
    const action=(key,label,fn,style,icon,disabled=false)=>{
      const button=keyed(btn(label,()=>{if(!disabled)return fn();},style,icon),key);
      if(disabled)button.setAttribute('aria-disabled','true');
      actions.append(button);
    };
    action('check','Jetzt prüfen',()=>loadDiagnostics(),'primary','refresh',busy);
    action('live',active?'Live-Diagnose beenden':'Live-Diagnose starten',()=>toggleDiagnostics(profileId,active),'secondary',active?'close':'play',state.diagnosticSwitching);
    action('json','JSON exportieren',()=>exportDiagnostics(profileId,'json'),'secondary','download',state.diagnosticExport);
    action('zip','Diagnosepaket (ZIP)',()=>exportDiagnostics(profileId,'zip'),'secondary','download',state.diagnosticExport);
    const report=state.diagnosticReport?.profile?.id===profileId?state.diagnosticReport:null;
    const status=el('p','diagnostic-note');
    status.setAttribute('role','status');
    if(state.diagnosticExport)status.textContent='Export wird vorbereitet …';
    else if(state.diagnosticSwitching)status.textContent='Live-Diagnose wird umgeschaltet …';
    else if(busy)status.textContent='Profildateien und Spielprotokolle werden geprüft …';
    else if(active)status.textContent='Live-Diagnose aktiv. Neue Meldungen werden automatisch erfasst.';
    else if(other)status.textContent='Live-Diagnose läuft für ein anderes Profil. Ein neuer Start beendet diese Aufzeichnung.';
    else status.textContent='Du kannst die Live-Diagnose schon vor dem Spielstart einschalten.';
    controls.append(actions,status,el('p','diagnostic-note','Das ZIP enthält zusätzlich bereinigte Protokolle. Prüfe den Inhalt vor der Weitergabe.'));
    c.append(controls);
    if(state.diagnosticError){
      const error=notice('Die Prüfung ist unvollständig. '+state.diagnosticError+' Versuche es mit „Jetzt prüfen“ erneut.'+(report?' Der letzte Bericht bleibt sichtbar.':''),'warning');
      error.setAttribute('role','alert');c.append(error);
    }
    if(!report){
      if(!state.diagnosticError){
        if(!busy)queueMicrotask(()=>{if(state.view==='diagnostics'&&state.diagnosticProfileId===profileId&&!state.diagnosticReport)loadDiagnostics(true);});
        c.append(loading('Bericht wird erstellt …'));
      }
      return;
    }
    const logs=new Map(report.logs.map(log=>[log.id,log]));
    const runs=new Map((report.runs||[]).map(run=>[run.id,run]));
    const crashes=new Map((report.crashes||[]).map(crash=>[crash.sourceId,crash]));
    const runLabel=id=>{
      const run=runs.get(id);
      if(!run)return 'Spielstart nicht eindeutig zugeordnet';
      const confidence={verified:'bestätigt',likely:'wahrscheinlich',unknown:'ungeklärt'}[run.confidence]||'ungeklärt';
      const label=run.label||'Spielstart',when=run.startedAt&&diagnosticDate(run.startedAt);
      return [label,when&&!label.includes(when)&&when,run.pid&&!label.includes('PID '+run.pid)&&'PID '+run.pid,'Zuordnung '+confidence].filter(Boolean).join(' · ');
    };
    const categories={confirmed:['Bestätigter Fehler','bad'],probable:['Wahrscheinliche Ursache','warn'],configuration:['Konfigurationswarnung','warn'],compatibility:['Kompatibilität',''],info:['Information','']};
    const category=f=>Object.hasOwn(categories,f.category)?f.category:f.level==='error'?'confirmed':f.level==='warning'?'configuration':'info';
    const order=Object.keys(categories);
    const rank=f=>category(f)==='confirmed'&&f.evidence?.some(e=>crashes.has(e.sourceId))?-1:order.indexOf(category(f));
    const sorted=[...report.findings].sort((a,b)=>rank(a)-rank(b));
    const confirmed=sorted.filter(f=>category(f)==='confirmed').length;
    const panel=title=>{const section=el('section','panel diagnostic-panel');section.append(sectionHeading(title));c.append(section);return section;};
    const summary=panel('Zusammenfassung');
    const proc=report.process||{};
    const statusLabel=proc.status==='running'?(proc.profileMatch?'Spiel läuft mit diesem Profil':'Spiel läuft, Profilzuordnung ungeklärt'):proc.status==='stopped'?'Spiel läuft nicht':proc.status==='ambiguous'?'Mehrere mögliche Spielprozesse':'Spielprozess nicht eindeutig erkannt';
    summary.append(el('p','diagnostic-note',[diagnosticDate(report.generatedAt),statusLabel,proc.pid&&'PID '+proc.pid].filter(Boolean).join(' · ')));
    const overview=el('div','library-overview diagnostic-overview');
    for(const [value,label] of [[confirmed,'Fehlergruppen'],[report.profile.modCount,'Mods'],[report.counts.bereitgestellt,'Bereitgestellt'],[report.logs.length,'Logdateien']]){
      const cell=el('div');cell.append(el('strong','',String(value||0)),el('span','',label));overview.append(cell);
    }
    summary.append(overview,el('p','',report.summary),el('p','diagnostic-note',report.coverage));
    if(report.collection?.partial)summary.append(notice('Einige Quellen konnten nur teilweise ausgewertet werden. Beachte die folgenden Hinweise.','warning'));
    for(const warning of report.collection?.warnings||[])summary.append(el('p','diagnostic-note',warning));
    const findings=panel('Erkannte Hinweise');
    if(!sorted.length)findings.append(el('p','muted','Keine eindeutigen Fehler gefunden.'));
    const appendCrash=(host,crash,key)=>{
      if(!crash)return;
      const parts=[['Signal',crash.signal],['Ausnahme',crash.exception],['Thread',crash.thread],['Bibliothek',crash.nativeLibrary],['Frame',crash.frame]];
      for(const [label,value] of parts)if(value)host.append(el('p','diagnostic-note',label+' · '+value));
      if(crash.text)host.append(disclosure(key+'-crash','Bereinigter Absturzbericht',node=>node.append(logText(crash.text,key+'-full'))));
    };
    sorted.forEach((finding,index)=>{
      const name=category(finding),[label,tone]=categories[name],key='finding-'+(finding.id||index);
      const caption=el('span','diagnostic-caption');
      caption.append(tag(label,tone),el('strong','',finding.title));
      const proofRuns=(finding.evidence||[]).map(proof=>runs.get(proof.runId||logs.get(proof.sourceId)?.runId));
      if(proofRuns.length&&proofRuns.every(run=>/historisch/i.test(run?.label||'')))caption.append(tag('Historisch'));
      if(finding.count>1)caption.append(el('span','diagnostic-count',finding.count+' Mal'));
      const item=disclosure(key,caption,node=>{
        node.append(el('p','',finding.detail));
        if(finding.action)node.append(el('p','diagnostic-action',finding.action));
        if(finding.count>proofRuns.length&&proofRuns.length)node.append(el('p','diagnostic-note',proofRuns.length+' von '+finding.count+' Fundstellen im Bericht enthalten.'));
        const seen=new Set();
        for(const [i,proof] of (finding.evidence||[]).entries()){
          const log=logs.get(proof.sourceId);
          const location=proof.line?' · Zeile '+proof.line+(proof.endLine>proof.line?'–'+proof.endLine:''):'';
          node.append(el('p','diagnostic-source',(log?.name||proof.sourceId||'Profilprüfung')+location),el('p','diagnostic-note',runLabel(proof.runId||log?.runId)));
          if(proof.text)node.append(logText(proof.text,key+'-'+i));
          if(!seen.has(proof.sourceId))appendCrash(node,crashes.get(proof.sourceId),key+'-'+i);
          seen.add(proof.sourceId);
        }
      },'diagnostic-'+name);
      item.dataset.toolLabel=[finding.title,finding.detail,label].join(' ');item.dataset.toolTitle=finding.title;
      findings.append(item);
    });
    const modPanel=panel('Mods und Ladestatus');
    const labels={bereitgestellt:'Bereitgestellt',deaktiviert:'Deaktiviert',fehlt:'Datei fehlt',plugin_inaktiv:'Plugin inaktiv',log_fehler:'Ladefehler',nicht_bereitgestellt:'Nicht bereitgestellt',ungewiss:'Ungewiss'};
    if(!report.mods.length)modPanel.append(el('p','muted','Für dieses Profil sind keine Mods verzeichnet.'));
    for(const mod of report.mods){
      const row=el('div','diagnostic-row');
      row.dataset.toolLabel=mod.name+' '+mod.version;row.dataset.toolTitle=mod.name;
      row.append(tag(labels[mod.status]||mod.status,['fehlt','plugin_inaktiv','log_fehler'].includes(mod.status)?'bad':mod.status==='bereitgestellt'?'good':''),el('strong','',mod.name+' · '+(mod.version||'Version unbekannt')),el('p','diagnostic-note',mod.reason));
      if(mod.missingFiles?.length)row.append(el('p','muted','Fehlende Dateien · '+mod.missingFiles.join(', ')));
      modPanel.append(row);
    }
    const logPanel=panel('Ausgewertete Logs');
    if(!report.logs.length)logPanel.append(el('p','muted','Keine bekannten Logdateien gefunden. Starte das Spiel und prüfe das Profil danach erneut.'));
    const statuses={ok:'Ausgewertet',partial:'Teilweise ausgewertet',error:'Lesefehler',skipped:'Übersprungen'};
    for(const log of report.logs){
      const key='log-'+(log.id||log.name);
      const item=disclosure(key,log.name+' · '+(statuses[log.status]||'Ausgewertet'),node=>{
        node.append(el('p','diagnostic-note',diagnosticDate(log.modifiedAt)+' · '+runLabel(log.runId)));
        appendCrash(node,crashes.get(log.id),key);
        if(log.errors?.length)node.append(logText(log.errors.join('\n\n'),key+'-errors'));
        if(log.recentLines?.length)node.append(el('p','diagnostic-note','Letzte Zeilen als Vorschau'),logText(log.recentLines.join('\n'),key+'-tail'));
      });
      item.dataset.toolLabel=log.name;logPanel.append(item);
    }
    if(report.live){
      const history=panel('Live-Verlauf');
      if(!report.live.events.length)history.append(el('p','muted','Noch keine Ereignisse erfasst.'));
      for(const event of [...report.live.events].reverse()){
        const row=el('div','diagnostic-row');
        row.append(el('strong','',diagnosticDate(event.at)+(event.pid?' · PID '+event.pid:'')),el('p','',event.error||event.summary||'Status geändert'));history.append(row);
      }
    }
  }

  function renderLibrary(c) {
    const games=state.bootstrap.games,added=games.filter(g=>g.added!==false),detected=games.filter(g=>g.added===false&&g.detected),available=games.filter(g=>g.added===false&&!g.detected);
    c.append(makeHeader('Spielbibliothek', 'Deine Spiele, Mods und Karten.', [btn('Spiel hinzufügen', () => addGameDialog(), 'secondary', 'plus'), btn('Spiele erkennen', () => detectGames(), 'primary', 'refresh')]));
    const overview=el('div','library-overview');for(const [n,label]of [[added.length,'Hinzugefügt'],[detected.length,'Erkannt'],[allProfiles().length,'Profile']]){const v=el('div');v.append(el('strong','',String(n)),el('span','',label));overview.append(v);}c.append(overview);
    if(state.bootstrap.nexusDownloads?.length){const note=el('div','notice');note.append(el('p','','Für geteilte Profile fehlen noch bestätigte Nexus-Downloads.'),btn('Downloads öffnen',()=>go('downloads'),'secondary compact','download'));c.append(note);}
    const section=(title,list,description)=>{
      c.append(sectionHeading(title,el('small','',String(list.length))));if(description)c.append(el('p','section-description',description));
      if(!list.length){if(title==='Deine Spiele')c.append(el('div','library-empty','Noch kein Spiel hinzugefügt. Wähle unten ein Spiel oder erkenne deine installierten Spiele.'));return;}
      const grid=el('section','game-grid '+(title==='Deine Spiele'?'games-added':'games-available'));
      for(const g of list){const card=el('article','game-card '+g.id+(g.added===false?' is-available':' is-added'));card.dataset.game=g.id;
        const open=el('button','game-card-open');open.setAttribute('aria-label',g.name+' ansehen');
        const art=el('div','game-art'),cover=el('img','game-cover');cover.src=gameCover(g.id);cover.alt='';cover.loading='lazy';cover.referrerPolicy='no-referrer';cover.addEventListener('error',()=>{cover.remove();art.append(el('span','game-monogram',g.name.slice(0,1)));},{once:true});art.append(cover);
        const info=el('div','game-card-info');info.append(el('h3','',g.name),el('p','',g.maps?'Mods & Karten':g.adapter==='browse'?'Modquellen & geprüfte Downloads':'Mods, Profile & Configs'));
        const meta=el('div','game-card-meta');meta.append(el('span','',g.folder?'Installation verbunden':g.added!==false?'Spielordner noch verbinden':'Bereit zum Hinzufügen'));info.append(meta);open.append(art,info);open.addEventListener('click',()=>go('game',g.id,g.id==='houseflipper2'?'maps':'discover'));
        const actions=el('div','game-card-actions');
        if(g.added===false){const add=btn('Hinzufügen',async()=>{add.disabled=true;const r=await run('game.select',{gameId:g.id,added:true},{notice:false});if(r){render();toast(g.name+' hinzugefügt.');}else add.disabled=false;},'primary compact','plus');add.dataset.guide='game-add';add.dataset.game=g.id;add.setAttribute('aria-label',g.name+' hinzufügen');actions.append(add,tag(g.detected?'Installiert':g.steamId?'Steam':'Manuell','outline'));}
        else{actions.append(btn('Öffnen',()=>go('game',g.id,g.id==='houseflipper2'?'maps':'discover'),'secondary compact','arrow'));const hide=btn('Ausblenden',async()=>{const r=await run('game.select',{gameId:g.id,added:false},{notice:false});if(r){render();toast('Spiel ausgeblendet. Profile und Dateien bleiben erhalten.');}},'text compact');hide.setAttribute('aria-label',g.name+' aus Deine Spiele ausblenden');actions.append(hide);}
        card.append(open,actions);grid.append(card);
      }c.append(grid);
    };
    section('Deine Spiele',added);
    if(detected.length)section('Auf diesem PC erkannt',detected,'Mit einem Klick hinzufügen. Die Erkennung allein nimmt noch kein Spiel in deine Liste auf.');
    section('Weitere Spiele hinzufügen',available,'Bekannte Spiele sind vorbereitet. Weitere installierte Spiele findest du über „Spiele erkennen“ oder „Spiel hinzufügen“.');
    if(allProfiles().length){const recent=el('section','panel recent-profiles');recent.append(sectionHeading('Zuletzt verwendete Profile',btn('Alle ansehen',()=>go('profiles'),'text compact','arrow')));for(const p of allProfiles().slice(0,4)){const row=el('div','profile-summary'),copy=el('div');copy.append(el('h4','',p.name),el('p','',gameLabel(p.gameId)+' · '+(p.mods||[]).length+' Mods'));row.append(copy,btn('Öffnen',()=>{state.profileIds[p.gameId]=p.id;go('game',p.gameId,'installed');},'secondary compact','arrow'));recent.append(row);}c.append(recent);}
  }
  async function detectGames() {
    toast('Spiele und passende Quellen werden gesucht …');
    const r = await run('game.detect', {}, { notice: false });
    if(r){const body=el('div');body.append(notice(`${r.found??0} installierte Spiele gefunden. Vorhandene Profile bleiben erhalten.`),el('p','','Neue Spiele erhalten Quellen, sobald die Zuordnung eindeutig ist. Spiele ohne Installationsadapter nutzen die geprüfte Downloadablage.'));
      if(r.warnings?.length){const list=el('ul','warning-list');for(const w of r.warnings)list.append(el('li','',w));body.append(list);}render();openModal('Spiele erkannt',body,[btn('Fertig',closeModal,'primary')],'library');}
  }
  function addGameDialog(){
    const body=el('form'),name=textField('Spielname','','Vollständiger Name, z. B. House Flipper 2'),error=el('div','form-error');name.input.maxLength=200;
    const platform=select([{value:'steam',label:'Steam'},{value:'epic',label:'Epic Games'},{value:'gog',label:'GOG'},{value:'xbox',label:'Xbox / Microsoft Store'},{value:'other',label:'Anderer Spiele-Client'},{value:'manual',label:'Ordner selbst auswählen'}],'steam','Spiele-Client');
    body.append(name.node,el('label','field-label','Wo ist das Spiel installiert?'),platform,el('p','modal-note','Bei Steam und Epic wird zuerst nach einer passenden Installation gesucht. Sonst wählst du den Ordner selbst. Ob und welche Mods funktionieren, hängt vom Spiel und seiner Ausgabe ab.'),error);
    const add=btn('Spiel hinzufügen',async()=>{if(!name.input.value.trim()){error.textContent='Bitte einen Spielnamen eingeben.';return;}add.disabled=true;try{const game=await api('game.add',{name:name.input.value.trim(),platform:platform.value});await refreshData(false);if(game){closeModal();go('game',game.id,game.id==='houseflipper2'?'maps':'discover');toast('Spiel hinzugefügt.');}else add.disabled=false;}catch(e){error.textContent=e.message;add.disabled=false;}},'primary','plus');
    body.addEventListener('submit',e=>{e.preventDefault();add.click();});openModal('Spiel hinzufügen',body,[btn('Abbrechen',closeModal),add],'plus');name.input.focus();
  }
  async function recheckSources(gameId){toast('Quellen werden erneut geprüft …');const r=await run('game.sources',{gameId},{notice:false});if(r){discoveryCache.clear();searchSequence++;state.searched=false;state.searchInfo=null;render();toast(r.sourceWarnings?.length?'Quellen geprüft. Hinweise stehen beim Spiel.':'Quellen geprüft und aktualisiert.');}}
  function profilePicker(onSelect = selectProfile, gameId = state.gameId) {
    const options = profilesFor(gameId).map(p => ({ value: p.id, label: p.name }));
    if (!options.length) options.push({ value: '', label: 'Noch kein Profil' });
    const picker = select(options, currentProfile()?.id, 'Aktives Profil', onSelect, 'profile-picker'); picker.disabled = !profilesFor(gameId).length; return picker;
  }
  function bannerProfilePicker(gameId) {
    const profiles=profilesFor(gameId), active=currentProfile(), wrap=el('div','banner-profile-picker');
    const picture=()=>{const img=el('img','profile-cover');img.src=gameCover(gameId);img.alt='';img.referrerPolicy='no-referrer';img.addEventListener('error',()=>{img.hidden=true;},{once:true});return img;};
    const details=p=>[p.gameVersion,[p.loader,p.loaderVersion].filter(Boolean).join(' '),`${p.mods?.length||0} Mods`].filter(Boolean).join(' · ');
    const trigger=el('button','profile-trigger');trigger.type='button';trigger.setAttribute('aria-label','Aktives Profil');trigger.dataset.profileId=active?.id||'';trigger.setAttribute('aria-haspopup','menu');trigger.setAttribute('aria-expanded','false');
    const copy=el('span','profile-trigger-copy');copy.append(el('small','','PROFIL'),el('strong','',active?.name||'Noch kein Profil'),el('span','profile-meta',active?details(active):'Erstelle deine Zusammenstellung'));
    trigger.append(picture(),copy,svgNode('chevron'));trigger.disabled=!profiles.length;
    const menu=el('div','profile-menu');menu.id='banner-profile-menu';menu.setAttribute('popover','auto');menu.setAttribute('role','menu');menu.setAttribute('aria-label','Spielprofile');trigger.setAttribute('aria-controls',menu.id);
    menu.append(el('div','profile-menu-heading','DEINE PROFILE'));
    for(const p of profiles){const item=el('button','profile-menu-item'+(p.id===active?.id?' is-active':''));item.type='button';item.setAttribute('role','menuitemradio');item.setAttribute('aria-checked',String(p.id===active?.id));item.dataset.profileId=p.id;
      const text=el('span','profile-menu-copy');text.append(el('strong','',p.name),el('span','profile-meta',details(p)),el('small','profile-kind',p.subscription?'Abonniertes Profil':p.shared?'Geteiltes Profil':'Lokales Profil'));item.append(picture(),text);if(p.id===active?.id)item.append(svgNode('check'));
      item.addEventListener('click',()=>{menu.hidePopover();selectProfile(p.id);$('.profile-trigger')?.focus();});menu.append(item);
    }
    const create=btn('Profil erstellen',()=>{menu.hidePopover();profileDialog(null,gameId,state.tab);},'profile-menu-create','plus');create.setAttribute('role','menuitem');menu.append(create);
    const entries=()=>$$('[role="menuitemradio"],[role="menuitem"]',menu);
    const open=(last=false)=>{menu.showPopover();trigger.setAttribute('aria-expanded','true');const rect=trigger.getBoundingClientRect(),width=Math.min(390,innerWidth-32);menu.style.width=width+'px';menu.style.left=Math.max(16,Math.min(rect.left,innerWidth-width-16))+'px';menu.style.top=Math.min(rect.bottom+8,innerHeight-120)+'px';menu.style.maxHeight=Math.max(100,innerHeight-rect.bottom-24)+'px';const list=entries();(last?list.at(-1):list.find(x=>x.getAttribute('aria-checked')==='true')||list[0])?.focus();};
    trigger.addEventListener('click',()=>menu.matches(':popover-open')?menu.hidePopover():open());
    trigger.addEventListener('keydown',e=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();open(e.key==='ArrowUp');}});
    menu.addEventListener('toggle',()=>trigger.setAttribute('aria-expanded',String(menu.matches(':popover-open'))));
    menu.addEventListener('keydown',e=>{const list=entries(),at=list.indexOf(document.activeElement);if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?list.length-1:(at+(e.key==='ArrowDown'?1:-1)+list.length)%list.length;list[next]?.focus();}if(e.key==='Escape'){e.preventDefault();menu.hidePopover();trigger.setAttribute('aria-expanded','false');trigger.focus();}if(e.key==='Tab')menu.hidePopover();});
    wrap.append(trigger,menu);return wrap;
  }
  function renderGame(c) {
    const g = currentGame(); if (!g) { go('library'); return; }
    const banner = el('section', `game-banner ${g.id}`); const left = el('div'); left.append(el('div', 'eyebrow', 'DEINE SPIELWELT'), el('h1', '', g.name), el('p', '', g.id==='satisfactory'?(g.build?[g.platform==='epic'?'Epic Games':'Steam',g.gameVersion,'Build '+g.build].filter(Boolean).join(' · '):'Bitte unter Installation den Satisfactory-Spielordner verbinden.'):g.id==='steam-613100'?'Workshop-Inhalte und geprüfte Downloads · Spielstände bleiben geschützt':state.tab==='maps'?'Karten getrennt verwalten und als neue Spielwelt einrichten.':g.folder ? 'Spielordner verbunden · Profile werden getrennt verwaltet' : 'Verbinde deinen Spielordner, um dein Profil zu verwenden.'));
    const actions = el('div', 'game-banner-actions'); actions.append(bannerProfilePicker(g.id)); const active=currentProfile(); actions.append(btn(active?'Anpassen':'Profil erstellen',()=>profileDialog(active||null,g.id,state.tab),'secondary compact',active?'sliders':'plus')); if((g.id==='houseflipper2'&&state.tab==='maps')||(g.id==='steam-613100'&&!active))actions.append(btn('Spiel öffnen',()=>run('game.open',{gameId:g.id},{refresh:false}),'primary','play'));else{const play=btn(g.id==='minecraft'?'Launcher öffnen':'Spielen',()=>launchGame(),'primary','play');play.disabled=!active;actions.append(play);} const vanilla=btn(g.id==='minecraft'?'Vanilla vorbereiten':'Vanilla starten',()=>launchVanillaGame(vanilla),'secondary compact','play');vanilla.title='Nimmt von ModHarbor bereitgestellte Mods zurück. Mods anderer Launcher und Steam-Workshop-Inhalte bitte separat deaktivieren.';vanilla.disabled=g.added===false;actions.append(vanilla); const cover = el('img', 'banner-cover'); cover.src = gameCover(g.id); cover.alt = ''; cover.referrerPolicy='no-referrer'; cover.addEventListener('error',()=>cover.remove(),{once:true}); banner.append(cover, left, actions); c.append(banner);
    if(g.id==='minecraft'&&!g.folder){
      const candidates=state.bootstrap.maps?.minecraft?.candidates||[];
      const panel=el('section','minecraft-instance-picker');
      panel.append(el('h2','',candidates.length>1?`${candidates.length} Minecraft-Instanzen gefunden`:'Minecraft-Instanz verbinden'));
      panel.append(el('p','',candidates.length>1?'Wähle die Instanz, in die ModHarbor Mods und Karten einrichten soll.':candidates.length===1?'Eine Instanz wurde gefunden. Wähle sie für dieses Profil.':'Keine Instanz in den bekannten Minecraft-, CurseForge- oder Prism-Ordnern gefunden. Du kannst den Instanzordner selbst wählen.'));
      if(candidates.length){const picker=select([{value:'',label:'Instanz auswählen'},...candidates.map(x=>({value:x.id,label:x.name+' · '+x.instanceFolder}))],'','Minecraft-Instanz',async id=>{if(!id)return;const connected=await run('game.selectMinecraftInstance',{candidateId:id},{notice:false});if(connected){toast('Minecraft-Instanz verbunden.');render();}});panel.append(picker);}
      panel.append(btn('Ordner selbst wählen',async()=>{const connected=await run('game.chooseFolder',{gameId:'minecraft'},{notice:false});if(connected)render();},'secondary compact','folder'));
      c.append(panel);
    }
    const tabs = el('div', 'tabs'); tabs.setAttribute('role', 'tablist');
    for (const [id, label] of [['discover', 'Mods entdecken'], ...(g.id==='steam-613100'?[['houseflipper','Quellen & Häuser']]:[]), ['installed', 'Installierte Mods'], ['configuration', 'Einstellungen'], ['installation', 'Installation'],...(g.maps?[['maps','Karten']]:[])]) {
      const b = el('button', `tab${state.tab === id ? ' active' : ''}`, label); b.dataset.tab=id;b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(state.tab === id)); b.addEventListener('click', () => { state.tab = id; render(); }); tabs.append(b);
    }
    c.append(tabs);
    c.append(el('p','inline-note','Vanilla nimmt ModHarbor-Mods zurück. Mods anderer Launcher und Steam-Workshop-Inhalte bitte separat deaktivieren.'));
    if (currentProfile()) renderNexusTasks(c, currentProfile().id);
    if(g.adapter==='browse'&&state.tab!=='maps')c.append(notice('Für dieses Spiel kannst du Mods suchen und geprüft herunterladen. Die automatische Einrichtung ist noch nicht unterstützt; Dateien bleiben unter Downloads.','warning'));
    if(g.sourceWarnings?.length){const d=el('details','source-warnings');d.append(el('summary','','Hinweise zur Quellenprüfung'));for(const w of g.sourceWarnings)d.append(el('p','',w));c.append(d);}
    if (!currentProfile()&&state.tab!=='maps') c.append(notice('Lege ein Profil an, bevor du Mods installierst. Du kannst die verfügbaren Mods bereits durchsuchen.'));
    if (state.tab === 'discover') renderDiscover(c);
    else if (state.tab === 'houseflipper'&&g.id==='steam-613100') renderHouseFlipper(c);
    else if (state.tab === 'installed') renderInstalled(c);
    else if (state.tab === 'maps') renderMaps(c);
    else if (state.tab === 'configuration') renderConfigPanel(c);
    else renderInstallation(c);
  }
  function renderHouseFlipper(c){
    c.append(sectionHeading('Möbel, Häuser & Spielstände'));
    c.append(notice('Möbel und Deko findest du im Steam Workshop. Nach dem Abonnieren lädt Steam die Inhalte und hält sie aktuell. Diese Abos gelten für das gesamte Spiel und werden nicht durch ModHarbor-Profile getrennt.'));
    c.append(notice('Bei Nexus gibt es auch fertige Spielstände mit gestalteten Häusern. Das sind keine einzeln importierbaren HF2-Karten. BepInEx-Mods als ZIP oder RAR werden nach deinem Webdownload direkt im Profil eingerichtet. BepInEx wird bei Bedarf mitgeladen. Spielstände, Cheat-Engine-Tabellen und ReShade brauchen eine eigene Einrichtung; dein bestehender Spielstand wird nicht automatisch ersetzt.','warning'));
    const grid=el('div','source-grid');
    for(const source of (state.bootstrap.sources||[]).filter(s=>s.games.includes('steam-613100')&&s.id!=='github')){
      const card=el('article','source-card'),header=el('div','source-header');header.append(el('h3','',source.name),tag(source.mode==='api'?'Direkter Katalog':source.mode==='external'?'Steam verwaltet':'Webseite',source.mode==='api'?'api':'browser'));card.append(header,el('p','',source.gameNotes?.['steam-613100']||source.note));
      const actions=el('div','header-actions');actions.append(btn(source.id==='steamworkshop'?'Workshop öffnen':'Öffnen',()=>run('source.open',{sourceId:source.id,gameId:'steam-613100',profileId:currentProfile()?.id},{refresh:false}),'secondary compact','external'));
      if(source.id==='nexus')actions.append(btn('Mods & Spielstände suchen',()=>{state.source='nexus';state.tab='discover';state.searched=false;render();},'primary compact','search'));
      card.append(actions);grid.append(card);
    }
    c.append(grid);
  }
  function mapSearchState(){let v=mapSearches.get(state.gameId);if(!v){v={query:'',source:'all',items:[],warnings:[],loading:false,searched:false,sequence:0};mapSearches.set(state.gameId,v);}return v;}
  async function searchMaps(){
    const id=state.gameId,m=mapSearchState(),sequence=++m.sequence;m.loading=true;m.searched=true;render();
    try{const r=await api('maps.search',{gameId:id,query:m.query,source:m.source});if(sequence===m.sequence){m.items=r.items||[];m.warnings=r.warnings||[];}}
    catch(e){if(sequence===m.sequence){m.items=[];m.warnings=[e.message];}}
    finally{if(sequence===m.sequence)m.loading=false;if(state.view==='game'&&state.gameId===id&&state.tab==='maps')render();}
  }
  function mapSourceDialog(){
    const gameId=state.gameId,body=el('form'),name=textField('Name der Kartenquelle','','Karten-Webseite'),url=textField('HTTPS-Kartenseite','','https://…'),error=el('p','form-error');body.append(name.node,url.node,error);
    const save=btn('Kartenquelle hinzufügen',async()=>{save.disabled=true;try{await api('maps.addSource',{gameId,name:name.input.value.trim(),url:url.input.value.trim()});await refreshData(false);closeModal();render();}catch(e){error.textContent=e.message;save.disabled=false;}},'primary','plus');body.addEventListener('submit',e=>{e.preventDefault();save.click();});openModal('Eigene Kartenquelle',body,[btn('Abbrechen',closeModal),save],'globe');
  }
  function renderMaps(c){
    const g=currentGame(),status=state.bootstrap.maps?.[g.id]||{candidates:[],entries:[]},m=mapSearchState(),sources=state.bootstrap.mapSources?.[g.id]||[];
    c.append(sectionHeading(g.id==='houseflipper2'?'Häuser & Aufträge':'Minecraft-Karten',btn('Karte importieren',async()=>{const r=await run('maps.import',{gameId:g.id},{notice:false});if(r&&!r.cancelled){render();toast('Karte eingerichtet.');}},'primary compact','download')));
    c.append(el('p','section-description',g.id==='minecraft'?'Java-Welten als ZIP herunterladen. ModHarbor erkennt den Weltordner und richtet eine neue Welt in deiner Instanz ein.':'Häuser und Aufträge als .house oder ZIP herunterladen und im Sandbox-Bereich einrichten.'));
    const target=el('section','panel map-target');target.append(el('h3','','Kartenordner'),el('code','path-box',status.folder||'Noch kein eindeutiger Zielordner'),el('p','inline-note',status.error||'Neue Karten erhalten einen eigenen Ordner. Vorhandene Welten werden nicht überschrieben.'));
    const actions=el('div','header-actions');
    if((status.candidates||[]).length>1||(!status.folder&&(status.candidates||[]).length)){const choose=select([{value:'',label:g.id==='minecraft'?'Minecraft-Instanz auswählen':'Spielstand auswählen'},...status.candidates.map(x=>({value:x.id,label:x.name+' · '+x.folder}))],status.candidates.find(x=>x.folder===status.folder)?.id||'','Karten-Spielstand',async id=>{if(id){const r=await run('maps.selectTarget',{gameId:g.id,candidateId:id},{notice:false});if(r)render();}});actions.append(choose);}
    if(g.id==='minecraft'&&status.folder&&!g.folder)target.append(el('p','inline-note','Weltenordner automatisch erkannt. Diese Auswahl gilt für Karten; Modprofile und ihre Spielinstallation verwaltest du getrennt.'));
    if(g.id==='minecraft')actions.append(btn(g.folder?'Minecraft-Instanz ändern':'Minecraft-Instanz verbinden',async()=>{const r=await run('game.chooseFolder',{gameId:g.id},{notice:false});if(r)render();},'secondary compact','folder'));
    actions.append(btn('Kartenordner prüfen',async()=>{const r=await run('maps.refresh',{gameId:g.id},{notice:false});if(r)render();},'text compact','refresh'));
    actions.append(btn('Zielordner auswählen',async()=>{const r=await run('maps.chooseTarget',{gameId:g.id},{notice:false});if(r)render();},'secondary compact','folder'));
    if(status.folder)actions.append(btn('Kartenordner öffnen',()=>run('maps.openFolder',{gameId:g.id},{refresh:false}),'text compact','external'));target.append(actions);c.append(target);
    for(const w of status.warnings||[])c.append(notice(w,'warning'));
    c.append(sectionHeading('Kartenquellen',btn('Kartenquelle hinzufügen',mapSourceDialog,'text compact','plus')));
    const grid=el('div','source-grid map-sources');
    for(const source of sources){const card=el('article','source-card'),h=el('div','source-header');h.append(el('h3','',source.name),tag(source.mode==='api'?'Direkter Katalog':'Webseite',source.mode==='api'?'api':'browser'));card.append(h,el('p','',source.note));const buttons=el('div','header-actions');buttons.append(btn('Öffnen',()=>run('source.open',{sourceId:source.id,gameId:g.id,kind:'maps'},{refresh:false,notice:false}),'secondary compact','external'));if(source.mode==='api')buttons.append(btn('Durchsuchen',()=>{m.source=source.id;searchMaps();},'primary compact','search'));card.append(buttons);grid.append(card);}c.append(grid);
    const direct=sources.filter(s=>s.mode==='api');
    if(direct.length){const form=el('form','filterbar'),input=el('input','input');input.type='search';input.placeholder='Karten suchen …';input.setAttribute('aria-label','Karten durchsuchen');input.maxLength=300;input.value=m.query;input.addEventListener('input',()=>m.query=input.value);const source=select([{value:'all',label:'Alle direkten Kartenquellen'},...direct.map(s=>({value:s.id,label:s.name}))],m.source,'Direkte Kartenquelle',value=>m.source=value);form.append(input,source,btn('Karten suchen',null,'primary','search'));$('button',form).type='submit';form.addEventListener('submit',e=>{e.preventDefault();searchMaps();});c.append(form);}
    else c.append(el('p','inline-note','Die Quellen öffnen sich direkt in ModHarbor. Optionalen API-Zugang kannst du unter Einstellungen einrichten.'));
    for(const w of m.warnings)c.append(notice(w,'warning'));
    if(m.loading)c.append(el('p','loading-inline','Kartenkatalog wird geladen …'));
    else if(m.searched&&!m.items.length)c.append(el('div','library-empty','Keine direkten Kartentreffer. Nutze eine der Webseiten oder passe deine Suche an.'));
    if(m.items.length){const results=el('div','mod-grid');for(const item of m.items){const card=el('article','mod-card'),title=el('div','mod-title');title.append(artwork(item.icon,item.name,'mod-icon',g.id),el('h3','',item.name));card.append(title,el('p','',item.description),el('small','',item.version||'Version nicht angegeben'),el('p','inline-note',item.gameVersions?.length?'Angegebene Spielversionen: '+item.gameVersions.join(', '):item.warning));const install=btn('Karte installieren',async()=>{if(!await ask('Karte installieren?',item.name+' wird als neue Karte eingerichtet. Benötigte Spielversion und Mods bitte beachten; die Funktion im Spiel ist nicht verifiziert.','Karte installieren'))return;const r=await run('maps.install',{gameId:g.id,resultId:item.resultId,fileId:item.fileId},{notice:false});if(r){render();toast('Karte eingerichtet.');}},'primary compact','download');install.disabled=!item.downloadable||!status.folder;card.append(install);if(!item.downloadable)card.append(btn('Originalquelle öffnen',()=>run('source.open',{gameId:g.id,kind:'maps',sourceId:item.source,url:item.url},{refresh:false,notice:false}),'secondary compact','external'));results.append(card);}c.append(results);}
    c.append(sectionHeading('Eingerichtete Karten',el('small','',String(status.entries?.length||0))));
    if(!status.entries?.length)c.append(el('div','library-empty','Hier erscheinen Karten, die du mit ModHarbor eingerichtet hast. Bereits vorhandene Spielstände bleiben unverändert.'));
    else{const list=el('div','table-list');for(const map of status.entries){const row=el('div','list-row'),copy=el('div','row-main');row.append(artwork('',map.name,'installed-cover',g.id));copy.append(el('h3','',map.name),el('p','',map.format+' · '+fmtDate(map.installedAt)),el('code','text-break',map.targetFolder||map.folder));if(map.installedFiles?.length)copy.append(el('p','inline-note',map.installedFiles.map(p=>p.split(/[\\/]/).at(-1)).join(' · ')));copy.append(el('p','inline-note',map.scan?.status==='no-threat-detected'?'Keine Bedrohung erkannt; keine Sicherheitsgarantie.':'Virenscan nicht verfügbar; nicht als sauber bestätigt.'));row.append(copy);list.append(row);}c.append(list);}
  }
  async function launchVanillaGame(button) {
    button.disabled=true;
    try{
      const result=await run('game.launchVanilla',{gameId:state.gameId},{refresh:true});
      if(result)$('#footer-status').textContent=messageOf(result,'Vanilla-Start angefordert.');
    }finally{if(button.isConnected)button.disabled=false;}
  }
  async function launchGame() {
    if (!currentProfile()) return;
    const b = $('.game-banner .primary'); if (b) b.disabled = true;
    const r = await run('game.launch', { profileId: currentProfile().id }, { refresh: true }); if (b?.isConnected) b.disabled = false;
    if (r) $('#footer-status').textContent = messageOf(r, 'Spielstart angefordert.');
  }
  function renderDiscover(c) {
    if(state.gameId==='steam-613100'){const info=notice('Möbel und Deko werden über Steam abonniert. Weitere Fundstellen sowie Hinweise zu Häusern und Spielständen findest du unter Quellen & Häuser.');info.append(btn('Workshop öffnen',()=>run('source.open',{sourceId:'steamworkshop',gameId:state.gameId},{refresh:false}),'secondary compact','external'));c.append(info);}
    const profile = currentProfile();
    if(state.gameId==='satisfactory'){
      const hint=notice('Suche hier direkt auf FICSIT.app nach Windows-Mods. ModHarbor prüft deine Spielversion und ergänzt beim Installieren den passenden Satisfactory Mod Loader (SML) und benötigte Bibliotheken. Eigene Pakete kannst du als .smod oder .zip hinzufügen.');
      if(!currentGame().folder)hint.append(btn('Spielordner verbinden',()=>run('game.chooseFolder',{gameId:'satisfactory'},{refresh:true}),'secondary compact','folder'));
      hint.append(btn('Anleitung',()=>run('source.open',{sourceId:'satisfactory-docs',gameId:'satisfactory'},{refresh:false}),'secondary compact','external'));
      hint.append(btn('FICSIT.app öffnen',()=>run('source.open',{sourceId:'ficsit',gameId:'satisfactory',profileId:profile?.id},{refresh:false,notice:false}),'secondary compact','external'));
      if(profile&&!profile.subscription)hint.append(btn('Eigene Mod hinzufügen',()=>importArchive(),'secondary compact','download'));
      c.append(hint);
    }
    if(profile?.gameId==='minecraft') c.append(notice(state.minecraftContent==='mod'?'Die Suche prüft Minecraft-Version, Mod-Loader und auf Wunsch die Client-/Server-Angabe der passenden Mod-Version. Beim Einrichten ergänzt ModHarbor Pflichtbibliotheken und mitgelieferte Einstellungen. Manche Mods erzeugen ihre Konfiguration erst beim ersten Start.':'Shader und Ressourcenpakete werden nach Minecraft-Version gesucht. Shader benötigen zusätzlich einen passenden Shader-Loader; Ressourcenpakete musst du im Spiel aktivieren.','warning'));
    const form = el('form', 'filterbar'); const search = el('div', 'input-wrap'); search.append(svgNode('search'));
    const input = el('input', 'input'); input.type = 'search'; input.placeholder = state.source === 'nexus' ? 'Nexus durchsuchen · Name, Mod-ID oder Mod-URL' : state.gameId==='minecraft'&&state.minecraftContent!=='mod'?(state.minecraftContent==='shader'?'Shader suchen …':'Ressourcenpakete suchen …'):`Mods für ${currentGame().name} suchen …`; input.value = state.query; input.maxLength=state.smart?600:300; if(state.smart)input.placeholder='Beschreibe deinen Wunsch, z. B. sichere Räume oder mehr Inventarplätze'; input.setAttribute('aria-label', 'Mods durchsuchen'); search.append(input);
    const providers = [{ value: 'all', label: 'Alle direkten Quellen' }];
    for(const source of state.bootstrap.sources||[])if(source.mode==='api'&&source.games.includes(state.gameId)&&(state.gameId!=='minecraft'||state.minecraftContent==='mod'||source.id==='modrinth'))providers.push({value:source.id,label:source.name});
    const source = select(providers, state.source, 'Mod-Quelle', value => { state.source = value; state.query = input.value; state.searched = false; searchSequence++; render(); });
    const mode=select([{value:'words',label:'Wortsuche'},{value:'smart',label:'Intelligente Suche'}],state.smart?'smart':'words','Suchmodus',value=>{state.smart=value==='smart';state.query=input.value;state.searchInfo=null;state.searched=false;searchSequence++;render();});
    form.append(search, mode, source);
    if(state.gameId==='minecraft'){
      const content=select([{value:'mod',label:'Mods'},{value:'shader',label:'Shader'},{value:'resourcepack',label:'Ressourcenpakete'}],state.minecraftContent,'Minecraft-Inhalt',value=>{state.minecraftContent=value;state.minecraftSideFilter='all';if(value!=='mod'&&!['all','modrinth'].includes(state.source))state.source='all';state.query=input.value;state.searched=false;searchSequence++;render();});
      form.append(content);
      if(state.minecraftContent==='mod')form.append(select([{value:'all',label:'Client & Server: alle'},{value:'client',label:'Nur Client – kein Server-Mod nötig'},{value:'both',label:'Client und Server nötig'},{value:'server',label:'Nur Server'}],state.minecraftSideFilter,'Minecraft-Client- oder Server-Mod',value=>{state.minecraftSideFilter=value;state.query=input.value;state.searched=false;searchSequence++;render();}));
    }
    form.append(btn('Suchen', null, 'primary', 'search')); $('button', form).type = 'submit';
    if (state.source === 'github') {
      const repo = el('input', 'input'); repo.value = state.repository; repo.placeholder = 'GitHub: autor/projekt'; repo.setAttribute('aria-label', 'GitHub Repository'); repo.addEventListener('input', () => state.repository = repo.value); form.insertBefore(repo, form.lastChild);
    }
    form.addEventListener('submit', event => { event.preventDefault(); state.query = input.value; searchCatalog(); }); c.append(form);
    if(state.smart)c.append(el('p','smart-note','Dein Wunsch wird lokal in Schlagwörter und Synonyme übersetzt. Es wird kein zusätzlicher KI-Dienst benötigt. Treffer zeigen Belege aus Anbietertexten.'));
    const extra = el('div', 'section-heading'); const s = el('small', '', state.gameId==='satisfactory'?'Suche nach dem Namen der Mod. Weitere Hinweise findest du auf der Projektseite.':'Du kannst auch einen Projektlink ohne zusätzliche Parameter einfügen. Im Mod-Browser öffnet Strg+Umschalt+M unterstützte Projekte hier.'); extra.append(s, btn('Quellen prüfen',()=>recheckSources(state.gameId),'text compact','refresh'), btn('Alle Quellen', () => go('sources', state.gameId), 'text compact', 'globe')); c.append(extra);
    if (state.warnings.length) { const n = el('div', 'notice warning'); const ul = el('ul', 'warning-list'); for (const w of state.warnings) ul.append(el('li', '', typeof w === 'string' ? w : w.message || JSON.stringify(w))); n.append(svgNode('info'), ul); c.append(n); }
    if (state.searching) { c.append(loading('Echte Mod-Kataloge werden durchsucht …')); return; }
    if (!state.searched) { c.append(loading('Mods werden automatisch geladen …')); return; }
    if(state.smart&&state.searchInfo){const info=el('details','smart-coverage');info.append(el('summary','',`Gesucht nach: ${(state.searchInfo.terms||[]).join(' · ')||'Funktion eingeben'}`),el('p','',state.searchInfo.note||''));if(state.searchInfo.excluded?.length)info.append(el('p','',`Ausgeschlossene Textbegriffe: ${state.searchInfo.excluded.join(', ')}`));for(const row of state.searchInfo.sources||[])info.append(el('p','',`${sourceNames[row.source]||row.source}${row.query?' · '+row.query:''}: ${row.count} Datensätze · ${row.scope}${row.stale?' · Zwischenspeicher':''}`));c.append(info);}
    const summary = el('div', 'search-summary'); summary.append(el('span', '', `${state.items.length} Ergebnisse`), el('span', '', state.gameId==='minecraft'&&state.minecraftSideFilter!=='all'?'Client-/Server-Angabe der passenden Version geprüft':'Quelle und Versionsprüfung bleiben sichtbar')); c.append(summary);
    if (!state.items.length) { c.append(empty('Keine passenden Ergebnisse', 'Probiere einen anderen Suchbegriff oder eine andere Quelle. Nexus lässt sich auch ohne Schlüssel durchsuchen; mögliche Quellenfehler stehen oberhalb.', btn('Quellen ansehen', () => go('sources', state.gameId), 'secondary', 'globe'), 'search')); return; }
    const grid = el('div', 'mod-grid');
    for (const item of state.items) {
      const card = el('button', 'mod-card'); card.type='button';card.dataset.toolLabel=[item.name,item.author,item.summary,sourceNames[item.source]||item.source].filter(Boolean).join(' ');card.dataset.toolTitle=item.name;const installed=installedFor(item);if(installed){card.classList.add('is-installed');const badge=el('span','mod-installed-badge',installed.enabled===false?'Installiert · aus':'Installiert');badge.title=`In diesem Profil: ${installed.version}`;card.append(badge);} const top = el('div', 'mod-card-top'); const image = artwork(item.icon, item.name);
      const title = el('div', 'mod-title'); title.append(el('h3', '', item.name), el('small', '', `von ${item.author || 'Unbekannt'}`)); top.append(image, title);
      const footer = el('div', 'mod-card-footer'); footer.append(tag(sourceNames[item.source] || item.source));if(item.projectType==='shader'||item.projectType==='resourcepack')footer.append(tag(item.projectType==='shader'?'Shader':'Ressourcenpaket'));if(item.minecraftSide&&item.minecraftSide!=='unknown')footer.append(tag(item.minecraftSide==='client'?'Ohne Server-Mod':item.minecraftSide==='both'?'Client + Server':'Nur Server'));footer.append(el('span', '', item.downloads == null ? 'Details & Versionen →' : `${fmtNumber(item.downloads)} Downloads →`));
      card.append(top, el('p', '', item.summary || 'Beschreibung in den Details ansehen.')); if(item.match){const match=el('div','smart-match');match.append(el('strong','',item.match.terms.join(' · ')),el('p','',item.match.snippet),el('small','',item.match.coverage+' · Anbietertext'));card.append(match);}card.append(footer); card.addEventListener('click', () => modDialog(item)); grid.append(card);
    }
    c.append(grid);
  }
  async function searchCatalog(reuse = false) {
    const key = discoverKey(), cached = discoveryCache.get(key);
    if (reuse && cached && Date.now() - cached.at < 15 * 60 * 1000) { state.items = cached.items; state.warnings = cached.warnings; state.searchInfo=cached.searchInfo; state.searched = true; state.searching = false; render(); return; }
    const seq = ++searchSequence;
    state.searching = true; state.searched = true; state.warnings = []; render();
    try {
      const p = currentProfile(); const r = await api('catalog.search', { profileId:p?.id, gameId: state.gameId, source: state.source, query: state.query, mode:state.smart&&state.query.trim()?'smart':'words', gameVersion: p?.gameVersion, loader: p?.loader, repository: state.repository, minecraftContent:state.gameId==='minecraft'?state.minecraftContent:'mod',minecraftSideFilter:state.gameId==='minecraft'?state.minecraftSideFilter:'all' });
      if (seq !== searchSequence) return;
      state.items = Array.isArray(r.items) ? r.items : []; state.warnings = r.warnings || []; state.searchInfo=r.search||null;
      discoveryCache.set(key, { items: state.items, warnings: state.warnings, searchInfo:state.searchInfo, at: Date.now() });
      if(!reuse&&r.projectLink&&state.items.length===1&&p&&!$('#modal').open){state.searching=false;render();return modDialog(state.items[0]);}
    } catch (error) { if (seq !== searchSequence) return; state.items = []; state.warnings = [error.message || String(error)]; }
    if (seq === searchSequence) { state.searching = false; render(); }
  }
  function openModal(title, body, footer, ico) {
    const dialog = $('#modal'); const content = $('#modal-content'); content.replaceChildren();
    dialog.classList.toggle('mod-detail-dialog',body.classList.contains('mod-overview'));
    const header = el('div', 'modal-header'); if (ico) header.append(svgNode(ico)); header.append(el('h2', '', title));
    const close = el('button', 'icon-button'); close.innerHTML = icon('close'); close.setAttribute('aria-label', 'Dialog schließen'); close.addEventListener('click', closeModal); header.append(close);
    const b = el('div', 'modal-body'); b.append(body); const f = el('div', 'modal-footer'); f.append(...(footer || [btn('Schließen', closeModal)])); content.append(header, b, f);
    dialog.append($('#toast-region'));
    if (!dialog.open) dialog.showModal();
  }
  function closeModal() { $('#modal').close(); }
  $('#modal').addEventListener('close',()=>document.body.append($('#toast-region')));
  async function ask(title, text, label = 'Bestätigen', danger = false) {
    return new Promise(resolve => {
      let accepted = false;
      const body = el('p', '', text); const no = btn('Abbrechen', closeModal); const yes = btn(label, () => { accepted = true; closeModal(); }, danger ? 'danger' : 'primary');
      openModal(title, body, [no, yes], 'info');
      $('#modal').addEventListener('close', () => resolve(accepted), { once: true });
    });
  }
  function versionTable(headings, rows) {
    const wrap = el('div', 'version-table-wrap'), table = el('table', 'version-table'), head = el('thead'), header = el('tr');
    for (const heading of headings) { const cell = el('th', '', heading); cell.scope = 'col'; header.append(cell); }
    head.append(header); table.append(head); const body = el('tbody');
    for (const row of rows) { const tr = el('tr'); for (const value of row) tr.append(el('td', '', String(value ?? ''))); body.append(tr); }
    table.append(body); wrap.append(table); return wrap;
  }
  function conflictDetails(conflict, previous = false) {
    const box = el('section', 'version-conflict');
    box.append(el('h3', '', `${previous ? 'Bisheriger Versionskonflikt' : 'Versionskonflikt'} bei ${conflict.dependency}`));
    if (conflict.installedVersion) box.append(el('p', '', `Derzeit installiert: ${conflict.dependency} ${conflict.installedVersion}`));
    if (conflict.selectedVersion) box.append(el('p', '', `Gewählte Ausgabe: ${conflict.selectedVersion}`));
    box.append(versionTable(['Mod', 'Mod-Version', `Verweis auf ${conflict.dependency}`], (conflict.requirements || []).map(r => [r.name, r.version, `${r.reference}${r.exact ? ' (exakt)' : ''}`])));
    box.append(el('p', 'modal-note', previous ? 'Diese Angaben erklären, warum die direkte Installation blockiert war. Die Tabelle oben enthält die vorgeschlagenen Änderungen.' : 'Diese Vorgaben lassen sich nach den aktuellen Versionsregeln nicht gemeinsam erfüllen. Die tatsächliche Funktion im Spiel ist damit nicht geprüft.'));
    return box;
  }
  async function arrangementDialog(item, version, profileId) {
    const body = el('div'); body.append(loading('Alle aktiven Mods und verfügbare ältere Versionen werden geprüft …'));
    openModal('Gemeinsame Versionskombination', body, [btn('Abbrechen', closeModal)], 'box');
    try {
      const result = await api('mod.plan', { profileId, item, version });
      if (!body.isConnected || !$('#modal').open) return;
      body.replaceChildren(notice(result.summary, result.status === 'ready' ? '' : 'warning'));
      if (result.status === 'ready') {
        const labels = { downgrade: 'Downgrade', upgrade: 'Upgrade', change: 'Versionswechsel', install: 'Neu installieren', enable: 'Aktivieren' };
        body.append(el('p', '', `Gewünschte Version: ${version.version || version.name}. Der Vorschlag kann eine ältere Ausgabe enthalten.`));
        if (result.changes?.length) body.append(versionTable(['Mod', 'Bisher', 'Vorschlag', 'Änderung'], result.changes.map(c => [c.name, c.from || '—', c.to, labels[c.kind] || c.kind])));
        body.append(el('p', 'modal-note', `${result.preserved || 0} bisher aktive Mods behalten ihre Version. Keine aktive Mod wird aus der Auswahl entfernt.`));
      }
      for (const conflict of result.conflicts || []) {
        if (result.status === 'ready') {
          const details = el('details', 'previous-conflict'); details.append(el('summary', '', 'Warum die direkte Installation blockiert war'), conflictDetails(conflict, true)); body.append(details);
        } else body.append(conflictDetails(conflict));
      }
      if (result.status !== 'ready' && result.detail && !result.conflicts?.length) body.append(el('p', 'text-break', result.detail));
      for (const note of result.notes || []) body.append(el('p', 'modal-note', note));
      if (result.stats?.limits) {
        const l = result.stats.limits;
        body.append(el('p', 'modal-note', `Suchgrenzen: ${l.maxProjects} Projekte, ${l.maxStates.toLocaleString('de-DE')} Suchschritte, ${Math.round(l.timeoutMs / 1000)} Sekunden ab geladenem Katalog. Es wird eine passende Kombination gesucht; die geringste Zahl an Änderungen ist nicht garantiert.`));
      }
      const footer = [btn('Schließen', closeModal)];
      if (result.status === 'ready' && result.changes?.length && result.token) footer.push(btn('Sichern und Änderungen anwenden', async () => {
        closeModal(); progress({ phase: 'start', profileId, message: 'Sicherung und Versionswechsel werden vorbereitet …' });
        const applied = await run('mod.applyPlan', { profileId, token: result.token }, { notice: false });
        progress({ phase: applied ? 'done' : 'error', percent: 100, message: applied ? 'Versionskombination angewendet.' : 'Versionswechsel angehalten.' }); render();
        if (applied) {
          const receipt = el('div'); receipt.append(notice(applied.message), el('p', '', 'Zum bisherigen Stand zurückkehren: Wähle das Sicherungsprofil in deiner Profilliste. Bei aktivierter automatischer Freigabe folgt die neue Zusammenstellung auch bei deinen Freunden.'));
          openModal('Versionswechsel abgeschlossen', receipt, [btn('Schließen', closeModal)], 'check');
        }
      }, 'primary', 'check'));
      openModal('Gemeinsame Versionskombination', body, footer, 'box');
    } catch (error) { if (body.isConnected) body.replaceChildren(notice(error.message || String(error), 'warning')); }
  }
  function installedFor(item) {return currentProfile()?.mods?.find(m=>m.source===item.source&&String(m.projectId||m.id)===String(item.id));}
  function installedItem(mod,gameId) {return {id:String(mod.projectId||mod.id),source:mod.source,gameId,name:mod.name,author:mod.author||'',summary:mod.description||'',icon:mod.icon||artCache.get(mod.id)?.icon,url:mod.url||artCache.get(mod.id)?.url,repository:mod.repository,projectType:mod.projectType};}
  async function requirementsDialog(item,versionId,selections={},profileOverride,downloadId){
    const profile=profileOverride||currentProfile();if(!profile){await ask('Profil erforderlich','Bitte zuerst ein persönliches Profil erstellen.','Verstanden');return;}
    const body=el('div','requirements-review'),persistStatus=el('p','inline-note');body.append(loading('Nexus-Abhängigkeiten werden geprüft …'));
    let review,closed=false,startError='',busy=false,sequence=0,remembered={...selections},captureChoices=()=>({...remembered}),currentControls={},scrollTimer,lastPosition=null;
    const privateInputs=[],viewportSpacer=el('div');viewportSpacer.setAttribute('aria-hidden','true');
    openModal('Nexus-Abhängigkeiten prüfen',body,[btn('Schließen',closeModal)],'download');
    const scrollHost=$('.modal-body'),dialog=$('#modal');
    function capturePosition(preferred){if(!dialog.open&&lastPosition)return lastPosition;const bounds=scrollHost.getBoundingClientRect(),nodes=[...body.querySelectorAll('[data-review-anchor]')];const anchor=nodes.find(n=>n.dataset.reviewAnchor===preferred)||nodes.find(n=>n===document.activeElement)||nodes.find(n=>{const r=n.getBoundingClientRect();return r.top>=bounds.top&&r.top<bounds.bottom;});lastPosition={scrollTop:scrollHost.scrollTop,dialogTop:dialog.scrollTop,anchor:anchor?.dataset.reviewAnchor||'',offset:anchor?anchor.getBoundingClientRect().top-bounds.top:0};return lastPosition;}
    function restorePosition(position){if(!position||closed)return;dialog.scrollTop=position.dialogTop;scrollHost.scrollTop=position.scrollTop;const anchor=[...body.querySelectorAll('[data-review-anchor]')].find(n=>n.dataset.reviewAnchor===position.anchor);const desired=anchor?scrollHost.scrollTop+anchor.getBoundingClientRect().top-scrollHost.getBoundingClientRect().top-position.offset:position.scrollTop;const missing=desired-(scrollHost.scrollHeight-scrollHost.clientHeight);if(missing>0){if(!viewportSpacer.isConnected){viewportSpacer.style.height='0px';body.append(viewportSpacer);}viewportSpacer.style.height=(parseFloat(viewportSpacer.style.height||'0')+missing)+'px';}scrollHost.scrollTop=Math.max(0,desired);if(anchor)anchor.focus({preventScroll:true});}
    function showSaveError(e){persistStatus.textContent='Auswahl konnte nicht gespeichert oder geprüft werden: '+e.message;toast(e.message,true);}
    async function saveDraft(position){remembered=captureChoices();await api('requirements.draft.save',{profileId:profile.id,projectId:String(item.id),selections:remembered,position});persistStatus.textContent='Auswahl gespeichert.';}
    function onReviewScroll(){if(closed)return;const viewport=capturePosition();clearTimeout(scrollTimer);scrollTimer=setTimeout(()=>{if(!closed)saveDraft(viewport).catch(showSaveError);},250);}scrollHost.addEventListener('scroll',onReviewScroll);
    dialog.addEventListener('close',()=>{scrollHost.removeEventListener('scroll',onReviewScroll);clearTimeout(scrollTimer);if(!review?.started)saveDraft(capturePosition()).catch(()=>{});closed=true;sequence++;privateInputs.forEach(input=>{input.value='';});if(review&&!review.started)api('requirements.cancel',{token:review.token}).catch(()=>{});},{once:true});
    async function refreshReview(anchor='',changed=false,position){if(closed||busy)return;const viewport=position||capturePosition(anchor);remembered=captureChoices();await saveDraft(viewport);return loadReview(viewport,changed);}
    async function loadReview(viewport,changed=false){if(closed||busy)return;busy=true;const request=++sequence,previous=review,retainConsent=!changed&&currentControls.consent?.checked,retainExcluded=!changed&&currentControls.excluded?.checked;currentControls.selectors?.forEach(n=>n.disabled=true);if(currentControls.start)currentControls.start.disabled=true;if(currentControls.browserStart)currentControls.browserStart.disabled=true;if(currentControls.status)currentControls.status.textContent='Voraussetzungen werden neu geprüft. Deine Auswahl und Listenposition bleiben erhalten …';restorePosition(viewport);
      try{const wire=Object.fromEntries(Object.entries(remembered).map(([k,v])=>[k,v.startsWith('keep:')?v.slice(5):v]));const next=await api('requirements.preview',{profileId:profile.id,projectId:String(item.id),versionId,selections:wire,downloadId});if(closed||request!==sequence){await api('requirements.cancel',{token:next.token});return;}review=next;startError='';if(previous)await api('requirements.cancel',{token:previous.token});draw(Boolean(retainConsent&&previous?.reviewHash===review.reviewHash),Boolean(retainExcluded&&previous?.reviewHash===review.reviewHash&&JSON.stringify(previous?.omitted)===JSON.stringify(review.omitted)));restorePosition(viewport);await saveDraft(capturePosition(viewport?.anchor));
      }catch(e){if(!closed){startError=e.message;showSaveError(e);if(previous){review=previous;draw(false,false);restorePosition(viewport);}else body.replaceChildren(notice(e.message,'warning'),persistStatus);}}finally{busy=false;}
    }
    function draw(retainConsent=false,retainExcluded=false){const opened=new Set([...body.querySelectorAll('details[data-review-disclosure]')].filter(n=>n.open).map(n=>n.dataset.reviewDisclosure));privateInputs.forEach(input=>{input.value='';});
      body.replaceChildren(notice('Wähle die Dateien anhand der Autorenhinweise. Diese Angaben bestätigen keine Kompatibilität. Nach deiner Bestätigung lädt ModHarbor freigegebene Dateien automatisch. Falls Nexus einen Klick verlangt, öffnet sich die Dateiseite. Die Hauptmod kommt zuletzt.','warning'));
      const accessIssues=(review.issues||[]).filter(i=>i.kind==='access'),accessMessages=new Set(accessIssues.map(i=>i.message));const sourceIssues=el('section','requirements-source-issues');sourceIssues.tabIndex=-1;for(const error of review.errors)if(!accessMessages.has(error))sourceIssues.append(notice(error,'warning'));if(accessIssues.length){const details=el('details');details.dataset.reviewDisclosure='access';details.append(el('summary','',accessIssues.length+' technische Zugangsmeldungen'));for(const issue of accessIssues)details.append(el('p','text-break',issue.message));sourceIssues.append(details);}body.append(sourceIssues);if(accessIssues.length)body.prepend(notice('API-Schlüssel ist optional. Ohne API öffnet der Browser die bekannten ausgewählten Dateien nacheinander. Du bestätigst die Downloads bei Nexus; ModHarbor prüft und richtet sie ein. Weitere Abhängigkeiten sind dabei nicht vollständig geprüft.','warning'));
      const choices=new Map(Object.entries(remembered)),selectors=[],rowControls=new Map(),rowInfos=new Map();
      for(const row of review.rows){const box=el('section','card requirement-compact');box.dataset.reviewRow=row.id;box.append(el('h3','',row.name+(row.id===review.root?' · Hauptmod':'')));
        if(row.cachedVersionId)box.append(notice('Hauptdatei bereits heruntergeladen. Bei dieser Dateiauswahl wird das geprüfte Original wiederverwendet.'));else if(row.cachedVersionIds?.length)box.append(notice('Für diese Mod sind bereits Downloads gespeichert. Passende Originale werden vor der Wiederverwendung geprüft.'));
        if(row.installed)box.append(notice(`Im Profil: ${row.installed.version}${row.installed.enabled?' · aktiv':' · deaktiviert'}. Erfüllung der Versionsvorgaben nicht verifiziert.`));
        if(row.notes.length){const notes=el('details','requirement-notes');notes.dataset.reviewDisclosure='row:'+row.id;notes.append(el('summary','','Autorenhinweise ('+row.notes.length+')'));for(const note of row.notes)notes.append(el('p','text-break',`${note.owner}: ${note.text}`));box.append(notes);}
        const opts=[{value:'',label:'Bitte passende Datei wählen'}];if(row.installed?.enabled)opts.push({value:'keep',label:`Vorhandene Version ${row.installed.version} beibehalten`});
        if(row.id!==review.root)opts.push({value:'omit',label:'Nach eigener Prüfung nicht benötigt – auslassen'});
        for(const v of row.versions)opts.push({value:v.id,label:`${v.name} · ${v.version} · ${v.fileName||'Dateiname wird beim Nexus-Download geprüft'}${v.supported?'':' · nicht unterstützt'}`});
        const saved=remembered[row.id];let selected=saved?.startsWith('keep:')&&row.installed?.enabled&&String(row.installed.versionId)===saved.slice(5)?'keep':saved|| (row.installed?.enabled?'keep':row.id===review.root&&row.versions.some(v=>v.id===String(versionId))?String(versionId):row.suggestedVersionId||'');
        if(selected!=='keep'&&selected&&!opts.some(o=>o.value===selected))opts.push({value:selected,label:'Gespeicherte Auswahl nicht mehr verfügbar – bitte neu wählen ('+selected+')'});
        choices.set(row.id,selected);const info=el('p','text-break');const sel=select(opts,selected,'Datei für '+row.name,value=>{const viewport=capturePosition(value==='omit'?nextRowAnchor(row.id):'row:'+row.id);choices.set(row.id,value);consent.checked=false;update();restorePosition(viewport);remembered=collect();saveDraft(viewport).catch(showSaveError);if(window.ModHarborRequirements.needsRefresh(review,row,value))refreshReview('',true,viewport).catch(showSaveError);});selectors.push(sel);rowControls.set(row.id,sel);sel.dataset.reviewAnchor='row:'+row.id;rowInfos.set(row.id,info);info.id='requirement-choice-'+selectors.length;info.setAttribute('aria-live','polite');sel.setAttribute('aria-describedby',info.id);box.append(sel,info);box.append(btn('Mod-Anleitung öffnen',()=>run('source.open',{sourceId:'nexus',gameId:profile.gameId,profileId:profile.id,url:row.url},{refresh:false,notice:false}),'text compact','external'));body.append(box);
      }
      if(review.manual.length){const manualDetails=el('details','requirement-notes');manualDetails.dataset.reviewDisclosure='manual';manualDetails.append(el('summary','','Weitere Autorenhinweise ('+review.manual.length+')'));body.append(manualDetails);manualDetails.append(el('h3','','Zusätzlich selbst prüfen'),el('p','inline-note','Externe Autorenhinweise und optionale Ergänzungen sind keine bestätigten Installationsaufträge. Lies die Hinweise für deine gewählte Variante. Diese Links allein sperren den Download nicht; offene Dateiauswahlen und Prüfmeldungen stehen unten.'));review.manual.forEach((m,i)=>{const box=el('section','card');box.append(el('strong','',m.name),el('p','text-break',`${m.owner}: ${m.notes||'Keine genaue Versionsvorgabe.'}`));if(m.url)box.append(btn('Externe Voraussetzung öffnen',()=>run('requirements.external',{token:review.token,index:i},{refresh:false}),'secondary compact','external'));manualDetails.append(box);});}
      const excluded=el('input');excluded.type='checkbox';excluded.setAttribute('aria-label','Ausgelassene Anforderungen selbst geprüft');
      if(review.omitted?.length){const omittedDetails=el('details','requirement-notes');omittedDetails.dataset.reviewDisclosure='omitted';omittedDetails.append(el('summary','','Ausgelassene Anforderungen ('+review.omitted.length+')'));body.append(omittedDetails);for(const row of review.omitted){const box=el('section','card');box.append(el('strong','',row.name));for(const note of row.notes)box.append(el('p','text-break',note.owner+': '+note.text));const restore=btn('Wieder berücksichtigen',async()=>{remembered=collect();delete remembered[row.id];await saveDraft(capturePosition());await refreshReview('row:'+review.root,true);},'secondary compact','plus');restore.dataset.reviewAnchor='omitted:'+row.id;box.append(restore);omittedDetails.append(box);}const label=el('label','check-row');label.append(excluded,el('span','','Ich habe geprüft, dass die ausgelassenen Anforderungen für meine gewählte Variante nicht benötigt werden. Sie werden nicht als installiert gezählt.'));body.append(label);}
      const consent=el('input');consent.type='checkbox';consent.setAttribute('aria-label','Dateiauswahl und Voraussetzungen geprüft');const label=el('label','check-row');label.append(consent,el('span','','Ich habe die gewählten Dateien, Autorenhinweise und gegebenenfalls externe/DLC-Voraussetzungen geprüft. Beibehaltene Versionen habe ich selbst geprüft.'));body.append(label);
      function collect(){const next={...remembered};for(const r of review.rows){const value=choices.get(r.id);if(value==='keep'&&r.installed)next[r.id]='keep:'+r.installed.versionId;else if(value)next[r.id]=value;else delete next[r.id];}return next;}
      captureChoices=collect;
      function nextRowAnchor(id){const rows=[...rowControls.keys()],i=rows.indexOf(id);return rows[i+1]?'row:'+rows[i+1]:rows[i-1]?'row:'+rows[i-1]:'';}
      const browserStart=btn('Ohne API im Browser fortfahren',async()=>{browserStart.disabled=true;try{remembered=collect();await saveDraft(capturePosition());await api('requirements.startBrowser',{token:review.token,confirmed:consent.checked,acknowledgeExcluded:excluded.checked,acknowledgeUnverified:true,choices:[...choices].filter(([rowId])=>review.rows.some(r=>r.id===rowId)).map(([rowId,value])=>value==='keep'?{rowId,keep:true}:{rowId,versionId:value})});review.started=true;closeModal();await run('requirements.open',{token:review.token},{refresh:true,notice:true});}catch(e){startError=e.message;toast(e.message,true);update();}},'primary','download');browserStart.hidden=!accessIssues.length;
      const start=btn('Fehlende Mods herunterladen',async()=>{start.disabled=true;selectors.forEach(x=>x.disabled=true);try{await api('requirements.start',{token:review.token,confirmed:consent.checked,acknowledgeExcluded:excluded.checked,choices:[...choices].filter(([rowId])=>review.rows.some(r=>r.id===rowId)).map(([rowId,value])=>value==='keep'?{rowId,keep:true}:{rowId,versionId:value})});review.started=true;closeModal();await run('requirements.open',{token:review.token},{refresh:true,notice:true});}catch(e){startError=e.message+' Bitte „Angaben aktualisieren“ wählen.';toast(e.message,true);selectors.forEach(x=>x.disabled=false);update();}},'primary','download');
      let readiness,browserReadiness;const status=el('div','requirements-readiness');status.tabIndex=-1;status.setAttribute('role','status');status.setAttribute('aria-live','polite');
      const nextPoint=btn('Nächsten offenen Punkt zeigen',()=>{const blocker=(accessIssues.length?browserReadiness:readiness)?.blockers[0];if(!blocker)return;if(blocker.code==='nexus-access'){const input=privateInputs[privateInputs.length-1];if(input){input.closest('.requirements-access').hidden=false;input.focus({preventScroll:true});}return;}const target=(blocker.rowId?rowControls.get(blocker.rowId):blocker.kind==='consent'?consent:blocker.kind==='excluded'?excluded:null)||(sourceIssues.children.length?sourceIssues:status);if(target){target.scrollIntoView({block:'center',behavior:'auto'});target.focus({preventScroll:true});}},'secondary compact','arrow');
      function update(){readiness=window.ModHarborRequirements.assess(review,choices,{confirmed:consent.checked,excludedReviewed:excluded.checked,startError});start.disabled=!readiness.ready;browserReadiness=window.ModHarborRequirements.assess(review,choices,{confirmed:consent.checked,excludedReviewed:excluded.checked,startError,allowUnverified:true});browserStart.disabled=!browserReadiness.ready;nextPoint.hidden=readiness.ready||Boolean(accessIssues.length&&browserReadiness.ready);status.replaceChildren(el('strong','',accessIssues.length&&browserReadiness.ready?'Bereit: Im Browser ohne API fortfahren. Abhängigkeiten bleiben ungeprüft.':readiness.ready?'Bereit: Alle gewählten Dateien können angefordert werden.':`Noch offen: ${readiness.selectionCount} Dateiauswahlen · ${readiness.sourceCount} Prüfmeldungen · ${readiness.confirmationCount} Bestätigungen`));
        if(!readiness.ready){const list=el('ul');for(const blocker of readiness.blockers.slice(0,3))list.append(el('li','',blocker.message));status.append(list);if(readiness.blockers.length>3)status.append(el('p','inline-note',`Weitere ${readiness.blockers.length-3} Punkte werden nacheinander angezeigt.`));}
        for(const [id,info]of rowInfos){const message=readiness.rowState.get(id)||'';info.textContent=message;info.hidden=!message;}
      }
      consent.checked=retainConsent;excluded.checked=retainExcluded;consent.addEventListener('change',update);excluded.addEventListener('change',update);update();const footer=$('.modal-footer');footer.classList.add('requirements-footer');const actions=el('div','requirements-footer-actions');actions.append(btn('Abbrechen',async()=>{await api('requirements.cancel',{token:review.token});closeModal();}),nextPoint,btn('Angaben aktualisieren',()=>refreshReview(),'secondary','refresh'),start,browserStart);footer.replaceChildren(status,actions);
      currentControls={consent,excluded,selectors,start,browserStart,status};
      if(accessIssues.length||review.errors.some(e=>/Nexus-API-Schlüssel|Zugriff verweigert/.test(e))){
        const access=el('section','requirements-access');access.hidden=true;const key=textField('Nexus-API-Schlüssel','','Persönlichen Schlüssel hier einfügen','password');key.input.maxLength=1000;privateInputs.push(key.input);access.append(el('p','inline-note','Einmal verbinden – gilt für alle Mods. Schlüssel bleibt verschlüsselt auf diesem PC; deine Auswahl bleibt erhalten.'),key.node);
        access.append(btn('Speichern und Voraussetzungen prüfen',async()=>{const secret=key.input.value.trim();if(!secret)return toast('Bitte deinen persönlichen Nexus-API-Schlüssel eingeben.',true);try{remembered=collect();await saveDraft(capturePosition());await api('settings.save',{nexusKey:secret});key.input.value='';await refreshReview();}catch(e){key.input.value='';showSaveError(e);}},'primary compact','check'));
        const connect=btn('Optional: Nexus-Zugang verbinden',()=>{access.hidden=false;key.input.focus({preventScroll:true});},'secondary compact','settings');actions.prepend(connect);footer.insertBefore(access,actions);
      }
      for(const node of body.querySelectorAll('details[data-review-disclosure]'))node.open=opened.has(node.dataset.reviewDisclosure);persistStatus.textContent='Auswahl wird automatisch gespeichert.';body.prepend(persistStatus);

    }
    try{const draft=await api('requirements.draft.get',{profileId:profile.id,projectId:String(item.id)});if(closed)return;remembered={...draft.selections,...selections};if(versionId&&!selections[String(item.id)])remembered[String(item.id)]=String(versionId);await loadReview(draft.position);}catch(e){if(!closed){body.replaceChildren(notice(e.message,'warning'),persistStatus);showSaveError(e);}}
  }
  function renderRequirementTasks(c){const box=el('div');c.append(box);api('requirements.list').then(queues=>{if(!box.isConnected)return;for(const q of queues){const row=el('section','card');row.append(el('h3','',q.name+' · Nexus-Downloadliste'),el('p','',q.restorable?'Gespeicherte Dateiauswahl öffnen, korrigieren und neu prüfen. Passende vorhandene Downloads werden wiederverwendet.':`${q.pending} von ${q.total} Schritten offen.${q.dependencyCoverage==='unverified'?' Weitere Abhängigkeiten nicht vollständig geprüft.':''}${q.excluded?' '+q.excluded+' Anforderungen nach eigener Prüfung ausgelassen.':''} Vorhandene Downloads bleiben erhalten; die Dateiauswahl kann geändert werden.`));
      const edit=async()=>{try{const saved=q.restorable?{profileId:q.profileId,item:{id:q.projectId,source:'nexus',gameId:allProfiles().find(p=>p.id===q.profileId)?.gameId,name:q.name},versionId:q.versionId}:await api('requirements.edit',{token:q.token});const profile=allProfiles().find(p=>p.id===saved.profileId);if(!profile)throw Error('Zielprofil fehlt.');await requirementsDialog(saved.item,saved.versionId,saved.selections||{},profile);}catch(e){toast(e.message,true);}};
      if(q.restorable)row.append(btn('Auswahl öffnen und fortsetzen',edit,'primary compact','download'),btn('Gespeicherte Auswahl verwerfen',async()=>{await run('requirements.draft.remove',{profileId:q.profileId,projectId:q.projectId});render();},'secondary compact','close'));
      else row.append(btn('Downloadliste fortsetzen',()=>run('requirements.open',{token:q.token},{refresh:true}),'primary compact','download'),btn('Auswahl ändern',edit,'secondary compact','settings'),btn('Downloadliste pausieren',async()=>{await run('requirements.cancel',{token:q.token});render();},'secondary compact','close'));box.append(row);}}).catch(e=>{if(box.isConnected)box.append(notice(e.message,'warning'));});}


  function readableDescription(value){
    const text=String(value||'');if(!/<\/?[a-z][^>]*>/i.test(text))return text.trim();
    const doc=new DOMParser().parseFromString(text,'text/html'),blocked=new Set(['SCRIPT','STYLE','NOSCRIPT','SVG','FORM','IFRAME','OBJECT']);
    function extract(node){if(node.nodeType===Node.TEXT_NODE)return node.textContent||'';if(node.nodeType!==Node.ELEMENT_NODE||blocked.has(node.nodeName))return '';if(node.nodeName==='BR')return '\n';const inner=[...node.childNodes].map(extract).join('');return ['P','DIV','SECTION','ARTICLE','H1','H2','H3','H4','UL','OL','LI','BLOCKQUOTE','TR'].includes(node.nodeName)?'\n'+(node.nodeName==='LI'?'• ':'')+inner+'\n':inner;}
    return extract(doc.body).split('\n').map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean).join('\n').slice(0,30000);
  }
  async function modDetails(item) {
    const installed=installedFor(item),body=el('div','mod-overview');
    const heading=el('div','mod-overview-header'),copy=el('div');heading.append(artwork(item.icon,item.name,'detail-cover',item.gameId));copy.append(el('h3','',item.name),el('p','',`von ${item.author||'Unbekannt'} · ${sourceNames[item.source]||item.source}`));heading.append(copy);body.append(heading);
    if(installed){const panel=el('section','mod-detail-status'),facts=el('dl','mod-detail-facts');const fact=(label,value)=>{facts.append(el('dt','',label),el('dd','',value));};fact('Installierte Version',installed.version||'Unbekannt');fact('Im Profil',installed.enabled===false?'Deaktiviert':'Aktiv');fact('Quelle',sourceNames[installed.source]||installed.source);if(installed.installedAt)fact('Installiert',fmtDate(installed.installedAt));if(installed.scan?.status)fact('Dateiprüfung',installed.scan.status==='no-threat-detected'?'Keine Bedrohung erkannt':installed.scan.status==='unavailable'?'Virenscan nicht verfügbar':installed.scan.status);panel.append(el('h3','','Dein Profilstand'),facts);body.append(panel);}
    const projectPanel=el('section','mod-detail-project');projectPanel.append(el('h3','','Beschreibung und Bilder'),item.source==='local'?el('p','inline-note','Für einen manuellen Dateiimport liegen keine verlässlichen Projektinformationen vor.'):loading('Projektinformationen werden geladen …'));body.append(projectPanel);
    const footer=[btn('Schließen',closeModal)];if(item.source!=='local')footer.push(btn('Versionen ansehen',()=>modDialog(item),'primary','download'));openModal(item.name,body,footer,'info');
    if(item.source==='local')return;
    try{const d=await api('catalog.details',{item});if(!projectPanel.isConnected)return;const project=d.project||item;projectPanel.replaceChildren(el('h3','','Beschreibung und Bilder'));
      const facts=el('div','tag-group');if(project.downloads!=null)facts.append(tag(fmtNumber(project.downloads)+' Downloads'));if(project.updated)facts.append(tag('Quelle aktualisiert: '+fmtDate(project.updated)));if(facts.children.length)projectPanel.append(facts);
      const description=readableDescription(d.description||project.description||item.summary);projectPanel.append(el('div','mod-description full-description',description||'Keine Beschreibung verfügbar.'));
      const gallery=el('div','mod-gallery');for(const image of d.images||[]){if(!/^https:\/\//i.test(image.url||''))continue;const figure=el('figure'),img=el('img');img.src=image.url;img.alt=image.title||item.name;img.loading='lazy';img.referrerPolicy='no-referrer';img.addEventListener('error',()=>figure.remove(),{once:true});figure.append(img);if(image.title)figure.append(el('figcaption','',image.title));gallery.append(figure);}if(gallery.children.length)projectPanel.append(gallery);
      if(d.license)projectPanel.append(el('p','',`Angegebene Lizenz: ${d.license}`));if(d.dependencies?.length)projectPanel.append(el('h3','','Abhängigkeiten laut Quelle'),el('p','text-break',d.dependencies.join(' · ')));
      for(const warning of d.warnings||[])projectPanel.append(notice(warning,'warning'));
      if(project.url||item.url)projectPanel.append(btn('Originalquelle öffnen',()=>run('source.open',{sourceId:item.source,gameId:item.gameId,profileId:currentProfile()?.id,url:project.url||item.url},{refresh:false,notice:false}),'secondary compact','external'));
    }catch(error){if(projectPanel.isConnected)projectPanel.replaceChildren(el('h3','','Beschreibung und Bilder'),notice('Projektinformationen konnten gerade nicht geladen werden: '+error.message,'warning'));}
  }
  async function modDialog(item) {
    const body = el('div'); const meta = el('div', 'tag-group'); meta.append(tag(sourceNames[item.source] || item.source), tag(`von ${item.author || 'Unbekannt'}`)); body.append(meta);
    body.append(btn('Details & Bilder',()=>modDetails(item),'secondary compact','info'));const installed=installedFor(item);if(installed)body.append(notice(`Bereits installiert: ${installed.version}${installed.enabled===false?' · deaktiviert':''}. Für ein Update oder Downgrade unten eine andere Version auswählen. Abhängigkeiten werden erneut geprüft.`));body.append(el('div', 'mod-description', item.description || item.summary || 'Keine Beschreibung verfügbar.'));
    const permissions=el('div');permissions.append(loading('Dateifreigabe wird geprüft …'));body.append(permissions);
    api('catalog.rights',{item}).then(rights=>{if(permissions.isConnected)permissions.replaceChildren(rightsDetails(rights));}).catch(()=>{if(permissions.isConnected)permissions.replaceChildren(rightsDetails(null));});
    body.append(btn('Originalquelle öffnen', () => run('source.open', { sourceId: item.source, gameId: item.gameId, profileId: currentProfile()?.id, itemId: item.id, url: item.url }, { refresh: false, notice: false }), 'text compact', 'external'));
    if (item.source === 'nexus' && !state.bootstrap.settings?.nexusConnected) body.append(notice('Nexus-Suche und Bilder funktionieren ohne Schlüssel. Für die Datei-API hinterlege deinen persönlichen Schlüssel unter Einstellungen, oder lade die Mod über „Originalquelle öffnen“ in dieses Profil.', 'warning'));
    if (!currentProfile()) { body.append(notice('Erstelle zuerst ein Profil für dieses Spiel, um Versionen zu prüfen und Mods zu installieren.', 'warning')); openModal(item.name, body, [btn('Schließen', closeModal), btn('Profil erstellen', () => { closeModal(); profileDialog(); }, 'primary', 'plus')], 'box'); return; }
    const minecraft=item.gameId==='minecraft'&&['modrinth','curseforge'].includes(item.source);
    const openAfter=el('input');openAfter.type='checkbox';
    if(minecraft){
      const line=el('label','checkbox-line');
      line.append(openAfter,el('span','','Nach erfolgreicher Einrichtung den Minecraft Launcher öffnen'));
      body.append(line,notice('Pflichtdateien werden automatisch eingerichtet. Benötigte deaktivierte Bibliotheken werden dabei aktiviert. Eigene Einstellungen bleiben erhalten.'));
    }
    body.append(el('h3', 'versions-heading', `Versionen für ${currentProfile().name}`)); const versionsBox = el('div'); versionsBox.append(loading('Versionen werden geprüft …')); body.append(versionsBox);
    const install = btn('Version auswählen', () => {}, 'primary', 'download'); install.disabled = true;
    openModal(item.name, body, [btn('Schließen', closeModal), install], 'box');
    const profileId = currentProfile().id;
    try {
      const r = await api('catalog.versions', { item, profileId }); if (!$('#modal').open || !versionsBox.isConnected) return;
      if (r.project?.description) $('.mod-description', body).textContent = r.project.description;
      versionsBox.replaceChildren();
      for (const w of r.warnings || []) versionsBox.append(notice(typeof w === 'string' ? w : w.message, 'warning'));
      const versions = r.versions || [];
      if(item.source==='ficsit')versionsBox.append(notice('Satisfactory-Mods und SML können Programmcode ausführen. Installiere nur vertrauenswürdige Projekte. ModHarbor prüft vor der Übernahme die Prüfsumme, Abhängigkeiten und Dateien für deinen Store.','warning'));
      if (!versions.length) { versionsBox.append(el('p', '', 'Keine direkt installierbaren Versionen verfügbar. Öffne die Originalquelle für weitere Informationen.')); return; }
      const automatic=v=>v.compatible==='yes'&&v.supported!==false&&!v.secondary&&v.releaseType!=='alpha'&&v.minecraftSide!=='server';
      let selected=minecraft ? versions.find(v=>v.id===item.matchingVersionId&&automatic(v))||versions.find(automatic) : versions.find(v=>v.id===item.matchingVersionId&&v.compatible!=='no'&&v.supported!==false) || versions.find(v => v.compatible === 'yes' && v.supported !== false) || versions.find(v => v.compatible !== 'no' && v.supported !== false);
      const latest = versions[0];
      if (latest && selected && latest.id !== selected.id && latest.compatible === 'no') versionsBox.append(notice(`Die neueste Version passt laut verfügbaren Angaben nicht zu deinem Profil. Vorgeschlagen wird ${selected.version || selected.name}.`, 'warning'));
      if (!selected&&minecraft) versionsBox.append(notice('Keine eindeutig passende Hauptdatei gefunden. Prüfe Spielversion und Loader. Andere verfügbare Dateien kannst du unten einzeln prüfen.', 'warning'));
      if (!selected&&!minecraft) versionsBox.append(notice('Die direkte Installation ist für alle verfügbaren Versionen blockiert. Unten stehen die Gründe; mit dem gemeinsamen Abgleich kannst du mögliche Versionswechsel prüfen.', 'warning'));
      if (latest?.conflict) versionsBox.append(conflictDetails(latest.conflict));
      if (item.source === 'thunderstore' && !downloadOnly(item.gameId)) {
        const search = el('section', 'arrangement-search'); search.append(el('h3', '', 'Alle Mods gemeinsam prüfen'), el('p', '', 'Prüft deine aktiven Mods und bei Bedarf ältere Ausgaben. Änderungen werden dir zuerst als Vorschlag gezeigt.'));
        const field = el('div', 'field'), label = el('label', '', 'Gewünschte Mod-Version'), choice = select(versions.map(v => ({ value: v.id, label: v.version || v.name })), latest.id, 'Gewünschte Mod-Version');
        choice.id = 'arrangement-requested-version'; label.htmlFor = choice.id; field.append(label, choice); search.append(field);
        search.append(btn('Versionskombination suchen', () => arrangementDialog(item, versions.find(v => v.id === choice.value), profileId), 'secondary', 'search')); versionsBox.append(search);
      }
      const displayedVersions = versions.slice(0, 35);
      if (selected && !displayedVersions.includes(selected)) displayedVersions.push(selected);
      for (const v of displayedVersions) {
        const row = el('label', `version-row${v === selected ? ' selected' : ''}`); const radio = el('input'); radio.type = 'radio'; radio.name = 'mod-version'; radio.checked = v === selected; radio.disabled = v.compatible === 'no' || v.supported === false || (minecraft&&v.minecraftSide==='server');if(installed&&String(v.id)===String(installed.versionId))v.alreadyInstalled=true;
        const info = el('div', 'version-info'); if(v.alreadyInstalled)info.append(tag('Bereits installiert','good'));if(v.minecraftSide&&v.minecraftSide!=='unknown')info.append(tag(v.minecraftSide==='client'?'Kein Server-Mod nötig':v.minecraftSide==='both'?'Client + Server':'Nur Server'));if(v.secondary)info.append(tag('Zusatzdatei','warn'));info.append(el('strong', '', v.name || v.version), el('small', '', v.reason || (v.compatible === 'yes' ? 'Passt laut Versionsangaben zum Profil.' : v.compatible === 'no' ? 'Passt nicht zu diesem Profil.' : 'Kompatibilität nicht verifiziert.')));
        for (const warning of v.installWarnings || []) info.append(el('small', '', warning));
        if(item.source==='ficsit'&&v.dependencies?.length)info.append(el('small','','Abhängigkeiten · '+v.dependencies.map(d=>d.id+' '+d.condition+(d.type==='optional'?' (optional)':'')).join(', ')));
        if (v.supported === false&&item.source!=='ficsit') info.append(el('small', '', v.requiresWebsite?'Diese Datei bitte über „Originalquelle öffnen“ herunterladen.':'Dateiformat noch nicht automatisch unterstützt. Bitte die Originalquelle und Installationsanleitung öffnen.'));
        if (v.requiresReview) info.append(el('small', '', 'Dieser Versionswechsel wird zuerst als Vorschlag mit Sicherung geprüft.'));
        row.append(radio, info, minecraft&&v.minecraftSide==='server'?tag('Nicht für den Client','bad'):tag(v.compatible === 'yes' ? (v.loaderVersionStatus==='unknown'?'Build ungeprüft':'Passend laut Angaben') : v.compatible === 'no' ? 'Nicht passend' : 'Nicht verifiziert', v.compatible === 'yes' && v.loaderVersionStatus!=='unknown' ? 'good' : v.compatible === 'no' ? 'bad' : 'warn'));
        radio.addEventListener('change', () => { selected = v; $$('.version-row', versionsBox).forEach(n => n.classList.remove('selected')); row.classList.add('selected'); updateButton(); }); versionsBox.append(row);
      }
      function updateButton() { install.disabled = !selected || (selected.alreadyInstalled&&!minecraft) || selected.compatible === 'no' || Boolean(currentProfile()?.subscription) || (!selected.downloadUrl && item.source !== 'nexus'); $('span:last-child', install).textContent = selected?.alreadyInstalled ? (minecraft?(installed?.enabled===false?'Aktivieren und prüfen':'Einrichtung prüfen'):'Bereits installiert') : item.source==='nexus'&&selected?'Dateien und Voraussetzungen prüfen': selected&&minecraft&&!selected.requiresReview?'Automatisch einrichten':selected ? `${selected.version || selected.name} ${selected.requiresReview ? 'prüfen' : downloadOnly(item.gameId) ? 'geprüft herunterladen' : 'installieren'}` : 'Keine passende Version'; }
      updateButton();
      const realInstall = install;
      realInstall.addEventListener('click', async () => {
        if (!selected) return;
        const version = selected;
        if(version.alreadyInstalled&&!minecraft)return;
        if(item.source==='nexus'){await requirementsDialog(item,version.id);return;}
        if (version.requiresReview) { await arrangementDialog(item, version, profileId); return; }
        if (downloadOnly(item.gameId)) {closeModal();progress({phase:'start',profileId,message:'Geprüfter Download wird vorbereitet …'});const r=await run('mod.install',{profileId,item,version});progress({phase:r?'done':'error',percent:100,message:r?messageOf(r):'Download angehalten.'});render();return;}
        if (version.compatible !== 'yes') {
          const accepted = await ask('Kompatibilität nicht verifiziert', [...(version.installWarnings || []), 'Für diese Version fehlen vollständige Kompatibilitätsangaben. Möchtest du die Installation trotzdem prüfen lassen?'].join('\n\n'), 'Installation prüfen');
          if (!accepted) return;
        } else closeModal();
        progress({ message: `${item.name} wird vorbereitet …`, phase: 'start', profileId });
        const result = await run('mod.install', { profileId, item, version, ...(minecraft?{repair:true}:{}) });
        progress({ message: result ? messageOf(result, 'Installation abgeschlossen.') : 'Installation angehalten.', phase: result ? 'done' : 'error', percent: 100 }); render();
        if(minecraft&&openAfter.checked&&result?.profile?.id===profileId){
          const launched=await run('game.launch',{profileId});
          if(launched)$('#footer-status').textContent=messageOf(launched);
        }
      });
    } catch (error) { if (versionsBox.isConnected) versionsBox.replaceChildren(notice(error.message || String(error), 'warning')); }
  }

  function profileDialog(profile = null, gameId = state.gameId, returnTab = null) {
    const body = el('form'); const games = state.bootstrap.games.map(g => ({ value: g.id, label: g.name }));
    const chosen = gameId || profile?.gameId || games[0]?.value;
    const gfield = el('div', 'field'); gfield.append(el('label', '', 'Spiel')); const gameInput = select(games, chosen, 'Spiel'); gameInput.disabled = Boolean(profile); gfield.append(gameInput);
    const name = textField('Profilname', profile?.name || '', 'z. B. Unsere gemeinsame Runde'); name.input.maxLength = 80; name.input.required = true;
    const version = textField('Spielversion', profile?.gameVersion || '', 'Leer lassen, wenn unbekannt'); version.input.maxLength = 50;
    const loaderField = el('div', 'field'); loaderField.append(el('label', '', 'Mod-Loader'));
    const loader = select([{ value: '', label: 'Unbekannt / automatisch' }, { value: 'bepinex', label: 'BepInEx' }, { value: 'fabric', label: 'Fabric' }, { value: 'forge', label: 'Forge' }, { value: 'neoforge', label: 'NeoForge' }, { value: 'quilt', label: 'Quilt' }, { value: 'f4se', label: 'F4SE' }], profile?.loader || '', 'Mod-Loader'); loaderField.append(loader);
    const loaderVersion = textField('Loader-Version', profile?.loaderVersion || '', 'z. B. NeoForge 21.1.200 → 21.1.200'); loaderVersion.input.maxLength=60;
    const versionsHint=el('p','modal-note','Minecraft-Versionen werden geladen …'),gameChoices=select([{value:'',label:'Verfügbare Version auswählen …'}],'','Verfügbare Minecraft-Versionen'),loaderChoices=select([{value:'',label:'Zuerst Spielversion und Loader wählen'}],'','Verfügbare Loader-Versionen');version.node.append(gameChoices);loaderVersion.node.append(loaderChoices);let choicesSequence=0;
    const refreshChoices=async()=>{const seq=++choicesSequence;
      const sat=gameInput.value==='satisfactory';
      version.input.readOnly=sat;
      versionsHint.nextElementSibling.hidden=sat;
      loaderVersion.node.hidden=sat;
      if(sat){
        if(!loader.querySelector('option[value="sml"]'))loader.add(new Option('Satisfactory Mod Loader','sml'));
        loader.value='sml';loader.disabled=true;loaderVersion.input.value='';
        gameChoices.hidden=true;loaderChoices.hidden=true;
        version.input.value=state.bootstrap.games.find(g=>g.id==='satisfactory')?.build||'';
        versionsHint.textContent=version.input.value?'Die Buildnummer kommt aus deiner Installation. ModHarbor ergänzt SML beim Einrichten deiner Mods automatisch.':'Verbinde zuerst den Spielordner unter Installation.';
        return;
      }
      const sml=loader.querySelector('option[value="sml"]');
      if(sml){sml.remove();loader.disabled=false;loader.value='';version.input.value='';}
      if(gameInput.value!=='minecraft'){gameChoices.hidden=true;loaderChoices.hidden=true;versionsHint.textContent='Versionslisten sind für Minecraft Java verfügbar. Andere Spiele behalten die manuelle Eingabe.';return;}gameChoices.hidden=false;loaderChoices.hidden=false;versionsHint.textContent='Offizielle Versionslisten werden geladen …';try{const d=await api('minecraft.versions',{gameId:'minecraft',gameVersion:version.input.value.trim(),loader:['fabric','forge','neoforge','quilt'].includes(loader.value)?loader.value:''});if(seq!==choicesSequence||!body.isConnected)return;gameChoices.replaceChildren(new Option('Verfügbare Version auswählen …',''),...(d.games||[]).map(v=>new Option(v.version+(v.type==='release'?'':' · '+v.type),v.version)));loaderChoices.replaceChildren(new Option('Verfügbaren Loader-Build auswählen …',''),...(d.loaders||[]).map(v=>new Option(v,v)));versionsHint.textContent=d.warnings?.length?d.warnings.join(' '):'Listen aus offiziellen Quellen. Eigene Angaben bleiben möglich; der Launcher installiert den Loader nicht.';}catch(e){if(seq===choicesSequence)versionsHint.textContent=e.message+' Manuelle Eingaben bleiben möglich.';}};
    gameChoices.addEventListener('change',()=>{if(gameChoices.value){version.input.value=gameChoices.value;loaderVersion.input.value='';refreshChoices();}});loaderChoices.addEventListener('change',()=>{if(loaderChoices.value)loaderVersion.input.value=loaderChoices.value;});version.input.addEventListener('change',refreshChoices);loader.addEventListener('change',()=>{loaderVersion.input.value='';refreshChoices();});gameInput.addEventListener('change',refreshChoices);
    const row = el('div', 'field-row'); row.append(version.node, loaderField, loaderVersion.node); body.append(gfield, name.node, row, versionsHint, el('p', 'modal-note', 'Eine bekannte Spielversion und der richtige Loader helfen bei der Kompatibilitätsprüfung. Die Modsuche prüft Dateien auf Spielversion und Loader-Typ. Exakte Loader-Builds werden von den Quellen meist nicht angegeben und bleiben ungeprüft. Der Launcher installiert oder ändert den Loader nicht automatisch.'));
    const error = el('div', 'form-error'); body.append(error);
    const save = btn(profile ? 'Speichern' : 'Profil erstellen', async () => {
      if (!name.input.value.trim()) { error.textContent = 'Bitte gib deinem Profil einen Namen.'; name.input.focus(); return; }
      save.disabled = true;
      try {
        const payload = { name: name.input.value.trim(), gameVersion: version.input.value.trim(), loader: loader.value, loaderVersion: loaderVersion.input.value.trim() };
        const result = await api(profile ? 'profile.update' : 'profile.create', profile ? { profileId: profile.id, ...payload } : { gameId: gameInput.value, ...payload });
        await refreshData(false); state.profileIds[result.gameId] = result.id; closeModal();
        state.searched=false;searchSequence++;discoveryCache.clear();if (!profile) go('game', result.gameId, result.gameId===gameId&&returnTab?returnTab:'discover'); else render(); toast(profile ? 'Profil gespeichert.' : 'Dein Profil wurde erstellt.');
      } catch (e) { error.textContent = e.message; save.disabled = false; }
    }, 'primary', 'check');
    body.addEventListener('submit', e => { e.preventDefault(); save.click(); }); openModal(profile ? 'Profil anpassen' : 'Neues Profil', body, [btn('Abbrechen', closeModal), save], 'users');refreshChoices();
  }
  function renderFriends(c) {
    const friends = state.bootstrap.friends || { name: 'Spieler', contacts: [] }, contacts = friends.contacts || [];
    const panel = el('section', 'panel friends-panel');
    const actions = el('div', 'header-actions'); actions.append(btn('Freund hinzufügen', () => enterFriendCode(), 'primary compact', 'plus'), btn('Freundescode erstellen', () => createFriendInvitation(), 'secondary compact', 'copy'));
    panel.append(sectionHeading(`Freunde · ${contacts.filter(f => f.status === 'confirmed').length}`, actions));
    const own = el('div', 'sharing-status'); own.append(el('span', '', `Dein Anzeigename: ${friends.name}`), btn('Ändern', () => renameSelf(), 'text compact', 'sliders')); panel.append(own);
    if (friends.error) panel.append(notice(friends.error, 'warning'));
    if (!contacts.length) panel.append(el('p', 'small-empty', 'Verbinde dich einmal mit deinen Freunden. Eure Kontakte bleiben für alle weiteren Modpacks erhalten. Bestehende Profilfreigaben funktionieren weiterhin.'));
    const incoming = contacts.filter(f => f.requestType === 'incoming');
    if (incoming.length) {
      const requests = el('section', 'friend-requests'); requests.append(el('h3', '', `Freundschaftsanfragen · ${incoming.length}`));
      for (const f of incoming) {
        const row = el('div', 'friend-row incoming-request'), copy = el('div', 'row-main'), tools = el('div', 'row-actions'); row.dataset.friendRequest = f.id;
        copy.append(el('h3', '', f.name), el('p', '', 'Möchte dich als Freund hinzufügen. Profile werden erst geteilt, wenn du sie ausdrücklich freigibst.'));
        const decide = async action => { for (const b of tools.querySelectorAll('button')) b.disabled = true; const r = await run(action, { friendId: f.id }); if (r) render(); else for (const b of tools.querySelectorAll('button')) b.disabled = false; };
        tools.append(btn('Annehmen', () => decide('friends.approveRequest'), 'primary compact', 'check'), btn('Ablehnen', () => decide('friends.rejectRequest'), 'secondary compact', 'close'));
        row.append(svgNode('users'), copy, tools); requests.append(row); if (f.error) requests.append(notice(f.error, 'warning'));
      }
      panel.append(requests);
    }
    const list = el('div', 'friends-list');
    for (const f of contacts.filter(f => f.requestType !== 'incoming')) {
      const row = el('div', `friend-row${selectedFriendId === f.id ? ' selected' : ''}`), copy = el('div', 'row-main');
      copy.append(el('h3', '', f.name), el('p', '', f.status === 'confirmed' ? `${f.connected ? 'Online' : 'Zurzeit offline'} · ${f.offers.length} Profilangebot${f.offers.length === 1 ? '' : 'e'}` : f.status === 'removing' ? 'Zugriff wird beendet' : f.status === 'declining' ? 'Anfrage abgelehnt · Zustellung der Ablehnung wird abgeschlossen' : f.status === 'rejected' ? 'Dein Freund hat die Anfrage abgelehnt' : f.role === 'owner' ? 'Code bereit · Warte auf eine Freundschaftsanfrage' : 'Anfrage wird übermittelt · Warte auf die Entscheidung deines Freundes'));
      const tools = el('div', 'row-actions');
      if (f.status === 'confirmed') tools.append(btn('Profil ansehen', () => { selectedFriendId = f.id; render(); }, 'secondary compact', 'users'));
      else if (f.status === 'pending' && (f.role === 'owner' || !f.requestType)) tools.append(btn(f.role === 'owner' ? 'Code anzeigen' : 'Alten Rückcode anzeigen', async () => { const r = await run('friends.code', { friendId: f.id }, { refresh: false, notice: false }); if (r) showContactCode(r.code); }, 'secondary compact', 'copy'));
      tools.append(btn('Entfernen', async () => {
        if (!await ask('Freund entfernen?', `Weitere Freigaben mit „${f.name}“ beenden? Bereits erhaltene Mods bleiben auf beiden PCs erhalten.`, 'Freund entfernen', true)) return;
        const r = await run('friends.remove', { friendId: f.id }); if (r) { if (selectedFriendId === f.id) selectedFriendId = null; render(); }
      }, 'text compact', 'trash'));
      row.append(svgNode('users'), copy, tools); list.append(row); if (f.error) list.append(notice(f.error, 'warning'));
    }
    panel.append(list); c.append(panel);
    const friend = contacts.find(f => f.id === selectedFriendId && f.status === 'confirmed');
    if (!friend) return;
    const detail = el('section', 'panel friend-profile'); detail.dataset.friendProfile = friend.id;
    detail.append(sectionHeading(`Profile von ${friend.name}`, tag(friend.connected ? 'Online' : 'Offline', friend.connected ? 'good' : '')));
    if (!friend.offers.length) detail.append(el('p', 'small-empty', 'Noch keine Profile für dich geteilt. Dein Freund wählt an seinem Profil „Online teilen“ und deinen Namen.'));
    for (const o of friend.offers) {
      const p = allProfiles().find(p => p.id === o.profileId), row = el('div', 'list-row'), text = el('div', 'row-main');
      row.dataset.offerId = o.id; row.append(artwork('', o.gameName||gameLabel(o.gameId), 'installed-cover', o.gameId));
      text.append(el('h3', '', o.name), el('p', '', `${o.gameName||gameLabel(o.gameId)} · ${o.modCount} Mods${o.gameVersion ? ` · ${o.gameVersion}` : ''}${o.loader ? ` · ${o.loader}` : ''}`));
      if (p) text.append(el('p', 'online-profile-status', p.subscription?.revision ? `${p.mods.length} Mods installiert · Updates ${p.autoSync && state.bootstrap.settings.autoSync !== false ? 'automatisch' : 'pausiert'}` : 'Angenommen · Profilstand und geprüfte Installation werden vorbereitet'));
      const button = p ? btn('Profil öffnen', () => { state.profileIds[p.gameId] = p.id; go('game', p.gameId, 'installed'); }, 'primary compact', 'arrow') : btn('Annehmen', async () => {
        button.disabled = true; progress({ phase: 'start', message: 'Profil wird verbunden …' });
        const r = await run('friends.accept', { friendId: friend.id, offerId: o.id }, { notice: false });
        if (r) { state.profileIds[r.profile.gameId] = r.profile.id; render(); toast(r.message); } else button.disabled = false;
      }, 'primary compact', 'download');
      row.append(text, button); detail.append(row);
    }
    detail.append(el('p', 'inline-note', 'Nur angenommene Profile laden Mods. Für spätere Updates beide Launcher geöffnet lassen und das Spiel beenden.')); c.append(detail);
  }
  function showContactCode(value) {
    const isReturn = value.startsWith('MHF3.'), body = el('div'), code = codeBox(value, isReturn ? 'Dein Freundes-Rückcode' : 'Deine Freundeseinladung');
    body.append(notice(isReturn ? 'Dies ist ein Rückcode aus dem alten Ablauf. Dein Freund kann ihn unter „Freund hinzufügen“ bestätigen.' : 'Diesen Code einmal an einen Freund senden. Er wählt „Freund hinzufügen“ und sendet dir damit eine Anfrage. Hier im Launcher kannst du annehmen oder ablehnen; kein Rückcode nötig.'), code, el('p', '', 'Für Anfragen brauchen beide Version 0.1.13 oder neuer und einen geöffneten Launcher. Danach bleibt ihr in der Freundesliste und teilt Modpacks direkt miteinander.'));
    openModal(isReturn ? 'Alter Rückcode' : 'Dein Freundescode', body, [btn('Schließen', closeModal), btn('Code kopieren', copyCode(code), 'primary', 'copy')], 'users');
  }
  function createFriendInvitation() {
    const body = el('div'), field = textField('Dein Anzeigename', state.bootstrap.friends?.name || 'Spieler');
    body.append(el('p', '', 'Wähle deinen Anzeigenamen und erstelle einen Code für einen Freund. Seine Anfrage erscheint anschließend direkt im Launcher.'), field.node);
    const create = btn('Code erstellen', async () => { create.disabled = true; const r = await run('friends.invite', { name: field.input.value }, { notice: false }); if (r) { render(); showContactCode(r.code); } else create.disabled = false; }, 'primary', 'plus');
    openModal('Freundescode erstellen', body, [btn('Abbrechen', closeModal), create], 'users');
  }
  function enterFriendCode() {
    const body = el('div'), field = textField('Dein Anzeigename', state.bootstrap.friends?.name || 'Spieler'), code = el('textarea', 'input invitation-code'), error = el('p', 'form-error');
    code.placeholder = 'Freundescode hier einfügen …'; code.setAttribute('aria-label', 'Freundescode');
    body.append(el('p', '', 'Code deines Freundes einfügen und Anfrage senden. Dein Freund nimmt direkt im Launcher an oder lehnt ab. Beide Launcher geöffnet lassen; für diesen Ablauf brauchen beide Version 0.1.13 oder neuer.'), field.node, code, error);
    const accept = btn('Anfrage senden', async () => {
      const value = code.value.trim(); if (!value.startsWith('MHC3.') && !value.startsWith('MHF3.')) { error.textContent = 'Bitte einen neuen MHC3- oder MHF3-Freundescode einfügen. Alte MH2-Profilcodes findest du unter „Vorhandenen Profilcode verwenden (alt)“.'; return; }
      accept.disabled = true;
      try { const isReturn = value.startsWith('MHF3.'), r = await api(isReturn ? 'friends.approve' : 'friends.request', { code: value, name: field.input.value }); selectedFriendId = r.friendId; await refreshData(false); render(); closeModal(); toast(r.message); }
      catch (e) { error.textContent = e.message; accept.disabled = false; }
    }, 'primary', 'check');
    code.addEventListener('input', () => { accept.lastElementChild.textContent = code.value.trim().startsWith('MHF3.') ? 'Alten Rückcode bestätigen' : 'Anfrage senden'; });
    openModal('Freund hinzufügen', body, [btn('Abbrechen', closeModal), accept], 'users');
  }
  function renameSelf() {
    const body = el('div'), field = textField('Dein Anzeigename', state.bootstrap.friends?.name || 'Spieler'); body.append(field.node);
    openModal('Anzeigename ändern', body, [btn('Abbrechen', closeModal), btn('Speichern', async () => { const r = await run('friends.rename', { name: field.input.value }); if (r) { closeModal(); render(); } }, 'primary', 'check')], 'users');
  }
  function shareWithFriends(p) {
    const friends = state.bootstrap.friends?.contacts.filter(f => f.status === 'confirmed') || [], body = el('div'), selected = new Set(friends.map(f => f.id));
    if (!friends.length) { body.append(el('p', '', 'Verbinde dich zuerst einmal mit deinen Freunden unter „Profile & Freunde“. Danach kannst du jedes Profil direkt an sie senden.')); openModal('Zuerst Freunde verbinden', body, [btn('Schließen', closeModal), btn('Zu den Freunden', () => { closeModal(); go('profiles'); }, 'primary', 'users')], 'users'); return; }
    body.append(el('p', '', `„${p.name}“ an diese Freunde senden. Bei ihnen erscheint ein Angebot, das sie einmal annehmen. Bereits angenommene Profile bleiben automatisch aktuell.`));
    for (const f of friends) {
      const row = el('div', 'settings-line'), copy = el('div'); copy.append(el('h4', '', f.name), el('p', '', f.offeredProfileIds.includes(p.id) ? 'Bereits angeboten · erneutes Senden erzeugt kein zweites Profil' : f.connected ? 'Online · Angebot erscheint direkt' : 'Offline · Angebot kommt beim nächsten gemeinsamen Start'));
      row.append(copy, toggle(true, '', value => value ? selected.add(f.id) : selected.delete(f.id), false, `${f.name}: Profil senden`)); body.append(row);
    }
    body.append(el('p', 'modal-note', 'Die Auswahl ergänzt Freigaben. Bereits erteilte Freigaben bleiben bestehen. Persönliche Konfigurationen und Zugangsdaten bleiben lokal.'));
    const send = btn('Profil senden', async () => {
      send.disabled = true; progress({ phase: 'start', message: 'Profilangebot wird vorbereitet …' });
      const r = await run('friends.share', { profileId: p.id, friendIds: [...selected] });
      if (r) { closeModal(); render(); } else send.disabled = false;
    }, 'primary', 'upload'); openModal('Online mit Freunden teilen', body, [btn('Abbrechen', closeModal), send], 'users');
  }
  function renderProfiles(c) {
    c.append(makeHeader('Profile für eure Spielrunde.', 'Mods, Versionen und freigegebene Einstellungen gemeinsam verwalten.', [btn('Profildatei importieren', () => importProfile(), 'secondary', 'download'), btn('Thunderstore-Code', () => importThunderstoreCode(), 'secondary', 'link'), btn('CurseForge-Code', () => importCurseForgeCode(), 'secondary', 'link'), btn('Neues Profil', () => profileDialog(), 'primary', 'plus')]));
    c.append(notice('Einmal per Freundescode verbinden. Danach „Online teilen“ wählen, Freunde auswählen und das Profil im Launcher annehmen. Weitere Updates kommen automatisch, solange beide Launcher geöffnet sind und die automatische Aktualisierung aktiv ist.'));
    if (state.bootstrap.nexusDownloads?.length) {
      const pending = el('div', 'notice nexus-library-notice'); pending.append(el('span', '', 'Für geteilte Modpacks fehlen noch Nexus-Downloads.'), btn('Downloads bestätigen', () => go('downloads'), 'primary compact', 'download')); c.append(pending);
    }
    renderFriends(c);
    const status = el('div', 'sharing-status'); status.append(tag(state.online.running ? 'Internetkomponente läuft' : 'Internetverbindung bei Bedarf', state.online.running ? 'good' : ''), btn('Verbindung erneut starten', async () => { const r = await run('online.retry', {}, { notice: false }); if (r) { await pollOnline(); render(); toast(r); } }, 'secondary compact', 'refresh')); c.append(status);
    const error = el('p', 'notice warning', state.online.error || ''); error.id = 'online-error'; error.hidden = !state.online.error; c.append(error);
    const join = el('div', 'section-heading'); join.append(el('h2', '', 'Deine Zusammenstellungen')); const legacy = el('details', 'legacy-sharing'); legacy.append(el('summary', '', 'Vorhandenen Profilcode verwenden (alt)'), btn('Altem Profil beitreten', () => subscribeProfile(), 'text compact', 'link')); join.append(legacy); c.append(join);
    if (!allProfiles().length) { c.append(empty('Eure nächste Runde beginnt hier', 'Erstelle ein Profil oder tritt mit dem Online-Code deiner Freunde bei.', (() => { const a = el('div', 'empty-actions'); a.append(btn('Profil erstellen', () => profileDialog(), 'primary', 'plus'), btn('Profil abonnieren', () => subscribeProfile(), 'secondary', 'link')); return a; })(), 'users')); return; }
    const grid = el('div', 'profile-grid');
    for (const p of allProfiles()) {
      const card = el('article', `profile-card ${p.gameId}`);card.dataset.toolLabel=[p.name,gameLabel(p.gameId)].join(' ');card.dataset.toolTitle=p.name; const top = el('div', 'profile-card-top'); top.append(tag(gameLabel(p.gameId), 'outline'), el('h3', '', p.name), el('p', '', `${(p.mods || []).length} Mods · Aktualisiert ${fmtDate(p.updatedAt)}`));
      const body = el('div', 'profile-card-body');if(p.importWarning)body.append(notice(p.importWarning,'warning')); const tags = el('div', 'tag-group'); if (p.gameVersion) tags.append(tag(p.gameVersion)); if (p.loader) tags.append(tag([p.loader,p.loaderVersion].filter(Boolean).join(' '))); tags.append(tag(p.subscription?.transport === 'online' ? 'Online abonniert' : p.shared?.transport === 'online' ? 'Online geteilt' : p.subscription ? 'Ordner abonniert' : p.shared ? 'Ordnerfreigabe (alt)' : 'Lokales Profil', p.subscription || p.shared ? 'good' : '')); body.append(tags);
      const actions = el('div', 'profile-card-actions'); actions.append(btn('Profil öffnen', () => { state.profileIds[p.gameId] = p.id; go('game', p.gameId, 'installed'); }, 'primary compact', 'arrow'), btn('Anpassen', () => profileDialog(p, p.gameId), 'secondary compact', 'sliders'), btn('Kopieren', () => cloneProfile(p), 'secondary compact', 'copy')); body.append(actions);
      const detail = el('div', 'profile-detail-actions'); detail.append(btn('Exportieren', () => run('profile.export', { profileId: p.id }, { notice: true }), 'text compact', 'upload'));
      if(!p.subscription&&['repo','supermarket'].includes(p.gameId))detail.append(btn('Thunderstore-Code teilen',()=>shareThunderstore(p),'text compact','link'));
      if(!p.subscription&&p.gameId==='minecraft')detail.append(btn('Für CurseForge exportieren',()=>shareCurseForge(p),'text compact','upload'));
      if (!p.subscription&&!downloadOnly(p.gameId)) detail.append(btn('Online teilen', () => shareWithFriends(p), 'text compact', 'users'));
      if (p.shared?.transport === 'online') { const advanced = el('details', 'legacy-sharing'); advanced.append(el('summary', '', 'Alte Profilverbindung'), btn('Einladungscode', () => showInvitation(p), 'text compact', 'copy'), btn('Freund zulassen', () => allowFriendDialog(p), 'text compact', 'plus'), btn('Geräte verwalten', () => manageFriends(p), 'text compact', 'users')); detail.append(advanced); }
      if (p.subscription?.transport === 'online' && !p.subscription.friendId) detail.append(btn('Freundscode anzeigen', () => showFriendCode(p), 'text compact', 'copy'));
      if (p.subscription) detail.append(btn('Jetzt synchronisieren', () => syncProfile(p.id), 'text compact', 'refresh'));
      if(!p.subscription&&!p.shared&&(p.cloneOf||/\bKopie\b|[–-]\s*KI$/i.test(p.name))&&allProfiles().some(other=>other.id!==p.id&&other.gameId===p.gameId&&!other.subscription))detail.append(btn('Fusionieren',()=>mergeProfile(p),'text compact','check'));
      detail.append(btn('Löschen', () => deleteProfile(p), 'text compact', 'trash')); body.append(detail);
      if (p.shared?.transport === 'online' || p.subscription?.transport === 'online') { const status = el('p', 'online-profile-status', state.online.groups?.find(g => g.profileId === p.id)?.message || 'Verbindung wird vorbereitet'); status.dataset.onlineProfile = p.id; body.append(status); }
      if(p.shared?.transport==='online'){
        const peers=(state.bootstrap.friends?.contacts||[]).filter(friend=>friend.profileStates?.some(row=>row.profileId===p.id));
        if(peers.length){const details=el('details','profile-peer-status');details.append(el('summary','',`Zuletzt gemeldeter Stand bei Freunden · ${peers.filter(friend=>friend.profileStates.find(row=>row.profileId===p.id)?.status==='current').length} von ${peers.length} aktuell`));
          for(const friend of peers){const row=friend.profileStates.find(row=>row.profileId===p.id),label=row.status==='current'?'Aktueller Stand zuletzt bestätigt':row.status==='behind'?'Älterer Stand zuletzt bestätigt':'Noch keine Installationsbestätigung';details.append(el('p','',`${friend.name}: ${label}${friend.connected?' · online':' · offline'}`));}body.append(details);}
      }
      renderNexusTasks(body, p.id);
      const syncError = state.bootstrap.syncMessages?.find(m => m.profileId === p.id); if (syncError) body.append(el('p', 'form-error', syncError.message));
      if (p.subscription?.friendRemoved) body.append(notice('Die Freundschaft wurde entfernt. Weitere Updates sind beendet; deine installierten Dateien bleiben erhalten.', 'warning'));
      if (p.subscription) {
        const line = el('div', 'settings-line'); const d = el('div'); d.append(el('h4', '', 'Automatisch aktuell halten'), el('p', '', `Veröffentlichte Revision: ${p.subscription.revision || 'unbekannt'}`));
        line.append(d, toggle(p.autoSync, '', value => updateProfileSync(p.id, value), Boolean(p.subscription?.friendRemoved), `${p.name}: automatisch aktuell halten`)); body.append(line);
      }
      if (p.shared) { const line = el('div', 'settings-line'), copy = el('div'); copy.append(el('h4', '', 'Änderungen automatisch freigeben'), el('p', '', 'Mods und freigegebene Konfigurationen folgen bei deinen Freunden. Beide Launcher müssen laufen; Spiele vorher beenden.')); line.append(copy, toggle(p.shared.autoPublish !== false, '', async value => { const r = await run('profile.sharing', { profileId: p.id, autoPublish: value }, { notice: false }); if (r) render(); }, false, `${p.name}: automatisch freigeben`)); body.append(line, el('p', 'inline-note', p.shared.publishedAt ? `Zuletzt freigegeben: ${new Date(p.shared.publishedAt).toLocaleString('de-DE')}` : 'Freigabe eingerichtet'), btn('Jetzt freigeben', () => p.shared.transport === 'online' ? run('online.share', { profileId: p.id }) : run('profile.publish', { profileId: p.id }), 'text compact', 'upload')); }
      card.append(top, body); grid.append(card);
    }
    c.append(grid);
  }
  async function importProfile() {
    const pack=await run('profile.import.prepare',{}, {notice:false,refresh:false});if(!pack)return;
    showImportPreview(pack);
  }
  async function shareThunderstore(profile){
    let preview;try{preview=await api('profile.thunderstore.preview',{profileId:profile.id});}catch(error){toast(error.message,true);return;}
    const body=el('div');body.append(el('p','',`„${preview.name}“: ${preview.included.length} Thunderstore-Mods können als Code geteilt werden.`));
    const included=el('details');included.open=true;included.append(el('summary','','Enthaltene Mods und Versionen'),el('pre','import-file-list',preview.included.map(mod=>`${mod.projectId} ${mod.version}${mod.enabled?'':' · deaktiviert'}`).join('\n')));body.append(included);
    let acknowledge=null;
    if(preview.excluded.length){body.append(notice(`${preview.excluded.length} Mods können über einen Thunderstore-Code nicht mitgegeben werden. Empfänger erhalten sie dadurch nicht.`,'warning'));const omitted=el('details');omitted.append(el('summary','','Nicht enthaltene Mods ansehen'),el('pre','import-file-list',preview.excluded.map(mod=>`${mod.name} — ${mod.reason}`).join('\n')));body.append(omitted);const line=el('label','checkbox-line');acknowledge=el('input');acknowledge.type='checkbox';line.append(acknowledge,el('span','','Ich habe die fehlenden Mods geprüft und möchte nur die angezeigten Thunderstore-Mods teilen.'));body.append(line);}
    body.append(el('p','modal-note','Beim Erzeugen werden Profilname, Mod-Kennungen, Versionen und Aktivierungsstatus an Thunderstore übertragen. Lokale Moddateien und Konfigurationen werden nicht hochgeladen. Der Code ist eine Momentaufnahme; spätere Änderungen benötigen einen neuen Code.'));
    const error=el('div','form-error');body.append(error);
    const publish=btn('Code bei Thunderstore erzeugen',async()=>{if(acknowledge&&!acknowledge.checked){error.textContent='Bitte die ausgelassenen Mods zuerst bestätigen.';return;}publish.disabled=true;error.textContent='';try{const result=await api('profile.thunderstore.createCode',{token:preview.token});const code=codeBox(result.code,'Thunderstore-Profilcode');const resultBody=el('div');resultBody.append(el('p','',`${result.mods} Mods sind im Code enthalten. Gib ihn an Freunde weiter; sie können ihn in Thunderstore oder r2modman importieren.`),code,el('p','modal-note','Dieser Code enthält keine lokal importierten Mods.'));openModal('Dein Thunderstore-Profilcode',resultBody,[btn('Schließen',closeModal),btn('Code kopieren',copyCode(code),'primary','copy')],'link');}catch(e){error.textContent=e.message;publish.disabled=false;}},'primary','upload');
    openModal('Thunderstore-Code vorbereiten',body,[btn('Abbrechen',closeModal),publish],'link');
  }
  function importThunderstoreCode() {
    const body=el('div'),field=textField('Thunderstore/r2modman-Profilcode','', 'Code einfügen');field.input.maxLength=128;body.append(field.node,el('p','modal-note','Der Code lädt die freigegebene Profildatei von Thunderstore. ModHarbor zeigt Mods, Versionen und Konfigurationen vor der Übernahme an.'));
    const error=el('div','form-error');body.append(error);
    const load=btn('Profil prüfen',async()=>{load.disabled=true;error.textContent='';try{const pack=await api('profile.import.code.prepare',{code:field.input.value.trim()});showImportPreview(pack);}catch(e){error.textContent=e.message;load.disabled=false;}},'primary','search');
    openModal('Thunderstore-Profilcode importieren',body,[btn('Abbrechen',closeModal),load],'link');field.input.focus();
  }
  function importCurseForgeCode() {
    const body=el('div'),field=textField('CurseForge-Profilcode oder Freigabelink','', 'Code einfügen');field.input.maxLength=300;body.append(field.node,el('p','modal-note','Minecraft-Profilcodes von CurseForge sind sieben Tage gültig. ModHarbor lädt die Profildatei und zeigt vor dem Import Mods, Einstellungen und ausgelassene Inhalte an. Für Moddownloads kann dein CurseForge-Zugangsschlüssel nötig sein.'));
    const error=el('div','form-error');body.append(error);
    const load=btn('Profil prüfen',async()=>{load.disabled=true;error.textContent='';try{const pack=await api('profile.import.curseforge-code.prepare',{code:field.input.value.trim()});showImportPreview(pack);}catch(e){error.textContent=e.message;load.disabled=false;}},'primary','search');
    openModal('CurseForge-Profilcode importieren',body,[btn('Abbrechen',closeModal),load],'link');field.input.focus();
  }
  async function shareCurseForge(profile){
    let preview;try{preview=await api('profile.curseforge.preview',{profileId:profile.id});}catch(error){toast(error.message,true);return;}
    const body=el('div');body.append(el('p','',`„${preview.name}“: ${preview.included.length} aktive CurseForge-Mods und ${preview.configs} freigegebene Konfigurationen können als ZIP exportiert werden.`));
    const included=el('details');included.open=true;included.append(el('summary','','Enthaltene Mods und Dateikennungen'),el('pre','import-file-list',preview.included.map(mod=>`${mod.name} · ${mod.projectId}/${mod.fileId}`).join('\n')));body.append(included);
    let acknowledge=null;if(preview.excluded.length){body.append(notice(`${preview.excluded.length} Mods sind nicht enthalten. Sie werden in CurseForge nicht automatisch installiert.`,'warning'));const omitted=el('details');omitted.append(el('summary','','Ausgelassene Mods ansehen'),el('pre','import-file-list',preview.excluded.map(mod=>`${mod.name} — ${mod.reason}`).join('\n')));body.append(omitted);const line=el('label','checkbox-line');acknowledge=el('input');acknowledge.type='checkbox';line.append(acknowledge,el('span','','Ich habe die ausgelassenen Mods geprüft.'));body.append(line);}
    body.append(el('p','modal-note','CurseForge stellt keine dokumentierte Schnittstelle zum Erzeugen seiner siebentägigen Codes bereit. Importiere die ZIP in der CurseForge-App und wähle dort „Profil teilen“ → „Code“, wenn du einen CurseForge-Code brauchst. Die ZIP enthält keine lokal importierten Moddateien.'));
    const error=el('div','form-error');body.append(error);
    const save=btn('CurseForge-ZIP speichern',async()=>{if(acknowledge&&!acknowledge.checked){error.textContent='Bitte die ausgelassenen Mods zuerst bestätigen.';return;}save.disabled=true;error.textContent='';try{const result=await api('profile.curseforge.export',{token:preview.token});if(result){closeModal();toast(`CurseForge-ZIP mit ${result.mods} Mods gespeichert.`);}else save.disabled=false;}catch(e){error.textContent=e.message;save.disabled=false;}},'primary','download');
    openModal('Für CurseForge exportieren',body,[btn('Abbrechen',closeModal),save],'upload');
  }
  function showImportPreview(pack) {
    const body=el('div');body.append(el('h3','',pack.name),el('p','',`${pack.format} · ${pack.mods} Mods · ${pack.configs} Konfigurationen`),el('p','',[pack.gameVersion,pack.loader,pack.loaderVersion].filter(Boolean).join(' · ')));
    const game=select(state.bootstrap.games.filter(g=>g.adapter!=='browse').map(g=>({value:g.id,label:g.name})),pack.gameId||state.gameId||'repo','Spiel für den Import');game.disabled=!!pack.gameId;body.append(el('label','','Spiel für den Import'),game);
    const optional=el('input');optional.type='checkbox';optional.checked=true;if(pack.optional){const line=el('label','checkbox-line');line.append(optional,el('span','',`${pack.optional} optionale Dateien ebenfalls übernehmen`));body.append(line);}
    const partial=el('input');partial.type='checkbox';if(pack.unsupported?.length){body.append(notice(`${pack.unsupported.length} Einträge oder Dateien werden nicht übernommen. Dazu können lokal hinzugefügte Mods, Ressourcenpakete, Welten oder Launcher-Einstellungen gehören.`,'warning'));const more=el('details');more.append(el('summary','','Ausgelassene Inhalte ansehen'),el('pre','import-file-list',pack.unsupported.join('\n')));body.append(more);const line=el('label','checkbox-line');line.append(partial,el('span','','Nur unterstützte Inhalte importieren und die genannten Einträge auslassen'));body.append(line);}
    for(const warning of pack.warnings||[])body.append(el('p','modal-note',warning));const error=el('div','form-error');body.append(error);
    const commit=btn('In neues Profil importieren',async()=>{if(pack.unsupported?.length&&!partial.checked){error.textContent='Bitte die ausgelassenen Dateien prüfen und bestätigen.';return;}commit.disabled=true;try{const profile=await api('profile.import.commit',{token:pack.token,gameId:game.value,includeOptional:optional.checked,allowPartial:partial.checked});await refreshData(false);state.profileIds[profile.gameId]=profile.id;closeModal();go('game',profile.gameId,'installed');toast('Profil mit Mods und unterstützten Einstellungen importiert.');}catch(e){error.textContent=e.message+' Zum erneuten Versuch die Datei neu auswählen.';commit.disabled=true;}},'primary','download');
    openModal('Modpack importieren',body,[btn('Abbrechen',closeModal),commit],'download');
  }
  function subscribeProfile() {
    const body = el('div'); body.append(el('p', '', 'Online-Einladungscode einfügen. Danach gibst du deinen Freundscode einmal an den Herausgeber zurück. Sobald er dich im Launcher zulässt, folgen freigegebene Mods und Einstellungen automatisch.'));
    const field = el('div', 'field'), label = el('label', '', 'Online-Einladungscode'), code = el('textarea', 'input invitation-code'); code.placeholder = 'MH2.…'; code.setAttribute('aria-label', 'Online-Einladungscode'); field.append(label, code); body.append(field);
    body.append(el('p', 'modal-note', 'Keine Ordnerwahl nötig. Beide Launcher müssen für die verschlüsselte Übertragung gleichzeitig geöffnet sein. Internet-Relays vermitteln die Verbindung; ein dauerhaft gespeicherter Cloud-Profilstand ist nicht enthalten.'));
    const legacy = el('details'); legacy.append(el('summary', '', 'Ältere Ordnerfreigabe importieren (erweitert)'), el('p', 'modal-note', 'MH1-Codes und Profildateien benötigen weiterhin den zuvor eingerichteten gemeinsamen Ordner. Für Internetfreigaben den neuen MH2-Code verwenden.'), btn('Alte Profildatei auswählen', async () => { closeModal(); const p = await run('profile.subscribe', {}, { notice: false }); if (p) { state.profileIds[p.gameId] = p.id; render(); } }, 'secondary compact', 'folder')); body.append(legacy);
    const join = btn('Online beitreten', async () => {
      const value = code.value.trim(); if (!value) { code.focus(); return; } join.disabled = true;
      if (!value.startsWith('MH2.')) { toast('Dies ist kein Online-Code. Bitte beim Herausgeber einen neuen MH2-Code anfordern.', true); join.disabled = false; return; }
      const result = await run('online.join', { invitation: value }, { notice: false });
      if (result) { state.profileIds[result.profile.gameId] = result.profile.id; closeModal(); await pollOnline(); render(); await showFriendCode(result.profile, result.friendCode); } else join.disabled = false;
    }, 'primary', 'link');
    openModal('Freunden online beitreten', body, [btn('Abbrechen', closeModal), join], 'users');
  }
  function codeBox(value, label) { const code = el('textarea', 'input invitation-code'); code.readOnly = true; code.value = value; code.setAttribute('aria-label', label); return code; }
  function copyCode(code) { return async () => { try { await api('clipboard.copyCode', { text: code.value }); toast('Code kopiert.'); } catch { code.focus(); code.select(); toast('Kopieren fehlgeschlagen. Der Code ist markiert; mit Strg+C kopieren.', true); } }; }
  async function showFriendCode(profile, supplied) {
    const result = supplied || (await run('online.friendCode', { profileId: profile.id }, { refresh: false, notice: false }))?.friendCode; if (!result) return;
    const body = el('div'); body.append(notice('Beitritt vorbereitet. Diesen Freundscode an den Herausgeber zurückgeben. Er fügt ihn bei diesem Profil unter „Freund zulassen“ ein.'));
    const code = codeBox(result, 'Dein Freundscode'); body.append(code, el('p', '', 'Danach sind keine weiteren Codes für Updates nötig. Beide Launcher geöffnet lassen; Spiele vor Änderungen beenden. Den Code findest du später wieder am Profil.'));
    openModal('Dein Freundscode', body, [btn('Schließen', closeModal), btn('Freundscode kopieren', copyCode(code), 'primary', 'copy')], 'users');
  }
  async function showInvitation(p, supplied) {
    const result = supplied || await run('online.invitation', { profileId: p.id }, { refresh: false, notice: false }); if (!result?.invitation) return;
    const body = el('div'); body.append(notice('Einladungscode an deinen Freund geben. Er wählt „Freunden beitreten“ und erhält einen persönlichen Rückcode. Diesen lässt du einmal hier im Launcher zu.'));
    const code = codeBox(result.invitation, 'Online-Einladungscode zum Kopieren'); body.append(code);
    body.append(el('p', '', 'Updates laufen anschließend über eine verschlüsselte Internetverbindung. Kein Ordner und kein zusätzliches Programm müssen ausgewählt oder freigegeben werden. Beide Launcher müssen zur Übertragung laufen.'));
    body.append(el('p', 'modal-note', 'Teile Einladungen nur mit deinen Freunden. Persönliche Konfigurationen und Plattform-Schlüssel bleiben lokal. Mods lädt jeder von der Originalquelle; Plattform-Logins und Download-Bestätigungen können weiterhin nötig sein.'));
    openModal('Freunde online einladen', body, [btn('Schließen', closeModal), btn('Freund zulassen', () => allowFriendDialog(p), 'secondary', 'plus'), btn('Einladung kopieren', copyCode(code), 'primary', 'copy')], 'users');
  }
  function allowFriendDialog(p) {
    const body = el('div'); body.append(el('p', '', `Den persönlichen Rückcode deines Freundes für „${p.name}“ einfügen. Nur dieses Gerät erhält Zugriff auf diese Freigabe.`));
    const code = el('textarea', 'input invitation-code'); code.placeholder = 'MHF2.…'; code.setAttribute('aria-label', 'Freundscode'); body.append(code); const error = el('p', 'form-error'); body.append(error);
    const allow = btn('Diesen Freund zulassen', async () => { if (!code.value.trim()) { code.focus(); return; } allow.disabled = true; try { const r = await api('online.allowFriend', { profileId: p.id, code: code.value.trim() }); closeModal(); await refreshData(false); await pollOnline(); render(); toast(r.message); } catch (e) { error.textContent = e.message; allow.disabled = false; } }, 'primary', 'check');
    openModal('Freund für Online-Profil zulassen', body, [btn('Abbrechen', closeModal), allow], 'users');
  }
  async function manageFriends(p) {
    await pollOnline(); const group = state.online.groups?.find(g => g.profileId === p.id); const body = el('div');
    if (!group?.peers.length) body.append(el('p', '', 'Noch kein Freund zugelassen. Einladungscode weitergeben und den Rückcode einmal zulassen.'));
    for (const peer of group?.peers || []) { const row = el('div', 'list-row'), text = el('div', 'row-main'); text.append(el('h3', '', `Freund · ${peer.id.split('-').slice(-2).join('-')}`), el('p', '', peer.connected ? 'Verbunden' : 'Zurzeit offline')); row.append(text, btn('Entfernen', async () => { if (!await ask('Freund entfernen?', 'Zugriff dieses Geräts auf diese Gruppe beenden? Bereits erhaltene Dateien bleiben auf dem anderen PC.', 'Zugriff beenden', true)) return; const r = await run('online.removeFriend', { profileId: p.id, deviceId: peer.id }, { notice: false }); if (r) { await pollOnline(); render(); toast(r.message); } }, 'secondary compact', 'trash')); body.append(row); }
    openModal('Zugelassene Freunde', body, [btn('Schließen', closeModal), btn('Freund zulassen', () => allowFriendDialog(p), 'primary', 'plus')], 'users');
  }
  async function publishProfileLegacy(p) {
    if (p.shared && p.shared.transport !== 'online' && !await ask('Auf Online-Freigabe wechseln?', 'Die bisherige Ordnerdatei bleibt beim letzten Stand erhalten. Deine Freunde müssen einmal dem neuen Online-Code beitreten. Danach ist keine gemeinsame Ordnerfreigabe mehr nötig.', 'Online einrichten')) return;
    progress({ phase: 'start', message: 'Verschlüsselte Online-Freigabe wird vorbereitet …' });
    const r = await run('online.share', { profileId: p.id }, { notice: false });
    progress({ phase: r ? 'done' : 'error', message: r ? 'Online-Freigabe bereit.' : 'Online-Freigabe angehalten.' });
    if (r) { await pollOnline(); render(); await showInvitation(r.profile, r); }
  }
  async function cloneProfile(p) { const r = await run('profile.clone', { profileId: p.id, name: `${p.name} – Kopie` }, { notice: false }); if (r) { render(); toast('Unabhängige Profilkopie erstellt.'); } }
  async function mergeProfile(copy){
    let sourceId=copy.cloneOf?.profileId;
    if(!sourceId){const candidates=allProfiles().filter(p=>p.id!==copy.id&&p.gameId===copy.gameId&&!p.subscription);if(!candidates.length)return toast('Kein geeignetes Ursprungsprofil gefunden.',true);
      sourceId=await new Promise(resolve=>{const body=el('div');body.append(el('p','','Bei älteren Kopien ist die Herkunft nicht gespeichert. Wähle das Profil, das vollständig durch diese Kopie ersetzt werden soll.'));const choice=select(candidates.map(p=>({value:p.id,label:p.name})),candidates[0].id,'Ursprungsprofil');body.append(choice);openModal('Ursprungsprofil wählen',body,[btn('Abbrechen',()=>{closeModal();resolve(null);}),btn('Weiter',()=>{const id=choice.value;closeModal();resolve(id);},'primary')],'copy');});if(!sourceId)return;}
    try{const preview=await api('profile.mergePreview',{copyId:copy.id,sourceId});if(preview.sourceChanged)return toast(preview.warning,true);
      const accepted=await ask('Profile fusionieren?',`„${preview.sourceName}“ (${preview.sourceMods} Mods) erhält den Stand von „${preview.copyName}“ (${preview.copyMods} Mods). Danach wird die Kopie entfernt. ${preview.warning}`,'Fusionieren',true);
      if(!accepted)return;progress({phase:'start',message:'Profilfusion wird vorbereitet …'});const result=await run('profile.merge',{copyId:copy.id,sourceId},{notice:false});if(result){state.profileIds[copy.gameId]=sourceId;toast(`„${result.name}“ wurde aktualisiert; die Kopie ist entfernt.`);render();}}
    catch(error){toast(error.message,true);}
  }
  async function deleteProfile(p) { if (await ask('Profil löschen?', `Das lokale Profil „${p.name}“ samt seinen verwalteten Mod-Dateien löschen? Deine Spielstände und die veröffentlichte Profildatei werden dadurch nicht entfernt.`, 'Profil löschen', true)) { const r = await run('profile.delete', { profileId: p.id }, { notice: false }); if (r) { render(); toast('Profil gelöscht.'); } } }
  async function syncProfile(profileId) {
    progress({ phase: 'start', message: 'Geteilte Profile werden geprüft …' });
    const r = await run('profile.sync', { profileId }, { notice: false });
    const pending = state.bootstrap.nexusDownloads?.find(q => !profileId || q.profileId === profileId), failed = r?.messages?.some(m => m.error);
    progress({ phase: !r || failed ? 'error' : pending ? 'waiting' : 'done', percent: pending ? undefined : 100, message: !r || failed ? 'Synchronisierung angehalten.' : pending ? pending.message : 'Profilprüfung abgeschlossen.' });
    if (r) { render(); for (const m of r.messages || []) toast(typeof m === 'string' ? m : m.message); if (!r.messages?.length) toast('Keine neuen veröffentlichten Änderungen.'); }
  }
  async function updateProfileSync(profileId, autoSync) { const r = await run('profile.update', { profileId, autoSync }, { notice: false }); if (r) { render(); toast(autoSync ? 'Automatische Profilaktualisierung aktiviert.' : 'Automatische Profilaktualisierung pausiert.'); } }

  function updateCheckKey(profile){return JSON.stringify([profile.id,profile.gameVersion,profile.loader,profile.loaderVersion,(profile.mods||[]).map(mod=>[mod.id,mod.versionId,mod.enabled])]);}
  function loadInstalledUpdates(profile,force=false){
    const key=updateCheckKey(profile),previous=updateChecks.get(profile.id);
    if(previous?.key===key){if(previous.status==='loading')return previous.promise;if(!force&&previous.status==='ready'&&Date.now()-previous.at<15*60*1000)return Promise.resolve(previous.result);}
    const entry={key,status:'loading',at:Date.now(),result:null,promise:null};updateChecks.set(profile.id,entry);
    entry.promise=api('mod.checkUpdates',{profileId:profile.id}).then(result=>{if(updateChecks.get(profile.id)!==entry)return result;entry.result=result;entry.status='ready';entry.at=Date.now();return result;}).catch(error=>{if(updateChecks.get(profile.id)===entry){entry.status='error';entry.error=error.message||String(error);}throw error;}).finally(()=>{if(updateChecks.get(profile.id)===entry&&state.view==='game'&&state.tab==='installed'&&currentProfile()?.id===profile.id)render();});
    return entry.promise;
  }
  function renderInstalled(c) {
    const p = currentProfile();
    const controls = el('div', 'header-actions');
    const check = btn('Nach Updates suchen', manualCheckModUpdates, 'secondary compact', 'refresh'); check.disabled = !p || Boolean(p.subscription);
    controls.append(check, btn('Eigene Mod hinzufügen', () => importArchive(), 'secondary compact', 'download'));
    const heading = sectionHeading('Deine installierten Mods', controls); c.append(heading);
    if (!p) { c.append(empty('Noch kein Profil angelegt', 'Erstelle ein Profil, um Mods getrennt für dieses Spiel zu verwalten.', btn('Profil erstellen', () => profileDialog(), 'primary', 'plus'))); return; }
    ensureArtwork(p);if(p.importWarning)c.append(notice(p.importWarning,'warning'));
    if (p.subscription) c.append(notice('Dieses Profil folgt einer veröffentlichten Zusammenstellung. Für eigene Experimente erstelle eine unabhängige Kopie.'));
    const mods = p.mods || [];
    if (!mods.length && state.bootstrap.nexusDownloads?.some(q => q.profileId === p.id)) { c.append(el('p', 'inline-note', 'Die Mods erscheinen hier nach der vollständigen Einrichtung des geteilten Profils.')); return; }
    if (!mods.length) { c.append(empty('Dein Profil ist noch unbestückt', 'Entdecke Mods in den Katalogen oder importiere ein heruntergeladenes Archiv. Dateien werden vor der Installation geprüft.', btn('Mods entdecken', () => { state.tab = 'discover'; render(); }, 'primary', 'compass'))); return; }
    const checkState=updateChecks.get(p.id),checked=checkState?.key===updateCheckKey(p)?checkState:null;
    const foundUpdates=checked?.status==='ready'&&Boolean(checked.result.items?.length),feedback=updateFeedback.get(p.id);
    if(!p.subscription&&(foundUpdates||feedback?.until>Date.now())){
      const summary=el('section','installed-update-summary');
      if(!checked||checked.status==='loading')summary.append(el('strong','','Mod-Updates werden geprüft …'),el('p','','Die installierten Mods bleiben währenddessen sichtbar und bedienbar.'));
      else if(checked.status==='error')summary.append(el('strong','','Updateprüfung nicht abgeschlossen'),el('p','',checked.error||'Bitte erneut versuchen.'),btn('Prüfdetails',showUpdateDetails,'secondary compact','info'));
      else{const count=checked.result.items?.length||0,unknown=checked.result.warnings?.length||0;const allUnknown=unknown>=mods.length&&!count;summary.append(el('strong','',count?`${count} Mod-Update${count===1?'':'s'} gefunden`:allUnknown?'Automatische Updateprüfung für diese Mods nicht möglich':'Keine neuere passende Version gefunden'),el('p','',`${mods.length} installierte Mods · zuletzt geprüft ${new Date(checked.at).toLocaleTimeString('de-DE')}${unknown?` · ${unknown} Quelle${unknown===1?'':'n'} nicht vollständig prüfbar`:''}.`));if(count||unknown)summary.append(btn(count?'Updates ansehen':'Prüfdetails',showUpdateDetails,'primary compact','arrow'));}
      c.append(summary);
    }
    const list = el('div', 'table-list');
    for (const mod of mods) {
      const row = el('div', 'list-row installed-mod-row');row.dataset.toolLabel=[mod.name,mod.version,sourceNames[mod.source]||mod.source].join(' ');row.dataset.toolTitle=mod.name;const item=installedItem(mod,p.gameId),coverButton=el('button','installed-detail-cover');coverButton.type='button';coverButton.setAttribute('aria-label',`${mod.name}: Details und Bilder`);coverButton.append(artwork(mod.icon || artCache.get(mod.id)?.icon, mod.name, 'installed-cover', p.gameId));coverButton.addEventListener('click',()=>modDetails(item));row.append(coverButton);
      const main = el('div', 'row-main');const modTitle=el('h3');modTitle.append(btn(mod.name,()=>modDialog(item),'installed-name'));main.append(modTitle, el('p', '', `${mod.source==='local'?'Datei '+(mod.hashes?.sha256?.slice(0,8)||mod.versionId||'unbekannt'):mod.version || 'Version unbekannt'} · ${sourceNames[mod.source] || mod.source || 'Manueller Import'}`));
      const scan = mod.scan; let scanLabel = 'Prüfstatus nicht verifiziert'; let scanClass = 'warn';
      const status = typeof scan === 'string' ? scan : scan?.status;
      if (['clean', 'passed', 'no-threats', 'no-threat-detected', 'ok'].includes(status)) { scanLabel = 'Keine Bedrohung erkannt'; scanClass = 'good'; }
      else if (['infected', 'threat', 'malicious', 'blocked'].includes(status)) { scanLabel = 'Verdacht erkannt'; scanClass = 'bad'; }
      else if (['unavailable', 'unsupported', 'skipped', 'not-scanned'].includes(status)) scanLabel = 'Virenscan nicht verfügbar';
      main.append(el('div', 'tag-group')); $('.tag-group', main).append(tag(scanLabel, scanClass));
      if(p.gameId==='minecraft'&&mod.contentType){const kinds={'mod':'Mod-JAR','mod-bundle':'Mod-Paket','shader':'Shaderpack','resource-pack':'Ressourcenpaket'};if(kinds[mod.contentType])$('.tag-group',main).append(tag(kinds[mod.contentType]));}
      if(mod.dependencyCoverage==='unverified')$('.tag-group',main).append(tag('Abhängigkeiten nicht vollständig geprüft','warn'));$('.tag-group',main).append(tag(rightsLabel(mod.redistribution),mod.redistribution?.status==='allowed'?'good':'warn'));
      const layeredAssets=p.gameId==='fallout4'&&mod.hasLayeredAssets===true;
      if(layeredAssets)$('.tag-group',main).append(tag('Dateivorrang '+(mod.assetPriority??0)));
      const candidate=checked?.status==='ready'?checked.result.items?.find(row=>row.item.source===mod.source&&String(row.item.id)===String(mod.projectId||mod.id)):null;
      if(candidate){$('.tag-group',main).append(tag('Update: '+(candidate.version.version||candidate.version.name),'update-available'));main.append(btn('Neue Version ansehen',()=>modDialog(candidate.item),'secondary compact','arrow'));}
      const actions = el('div', 'row-actions'); actions.append(toggle(mod.enabled !== false, 'Aktiv', async enabled => { const r = await run('mod.toggle', { profileId: p.id, modId: mod.id, enabled }, { notice: false }); if (r) render(); else render(); }, Boolean(p.subscription)), btn('Entfernen', async () => {
        if (await ask('Mod entfernen?', `„${mod.name}“ aus diesem Profil entfernen? Es werden nur die von ModHarbor verwalteten Dateien dieser Mod entfernt.`, 'Entfernen', true)) { const r = await run('mod.remove', { profileId: p.id, modId: mod.id }, { notice: false }); if (r) { render(); toast('Mod aus dem Profil entfernt.'); } }
      }, 'secondary compact', 'trash')); $('button', actions).disabled = Boolean(p.subscription);actions.append(btn('Details',()=>modDetails(item),'text compact','info'));actions.append(btn('Dateifreigabe',()=>installedRights(p,mod),'text compact','shield'));if(mod.source==='local'&&!p.subscription)actions.append(btn('Neue Datei',()=>importArchive(mod.id),'text compact','refresh'));if(p.gameId==='fallout4'&&mod.fomodSelection&&!p.subscription)actions.append(btn('Installationsauswahl',()=>requestFomod({mode:'reconfigure',modId:mod.id,profileId:p.id}),'text compact','sliders')); if(layeredAssets&&!p.subscription)actions.append(btn('Dateivorrang',async()=>{const r=await run('mod.priority',{profileId:p.id,modId:mod.id});if(r)render();},'text compact','sliders'));row.append(main, actions); list.append(row);
    }
    c.append(list, el('p', 'inline-note', 'Das Prüfergebnis ist keine Sicherheitsgarantie. Änderungen an diesem Profil werden beim nächsten unterstützten Spielstart übernommen.'));
    if(!p.subscription&&(!checked||checked.status==='ready'&&Date.now()-checked.at>=15*60*1000))queueMicrotask(()=>{if(state.view==='game'&&state.tab==='installed'&&currentProfile()?.id===p.id)loadInstalledUpdates(p).catch(()=>{});});
  }
  async function manualCheckModUpdates() {
    const profile=currentProfile();if(!profile||profile.subscription)return;
    const previous=updateFeedback.get(profile.id);if(previous?.timer)clearTimeout(previous.timer);
    const entry={until:Infinity,timer:null};updateFeedback.set(profile.id,entry);
    const request=loadInstalledUpdates(profile,true);render();
    try{const result=await request;if(updateFeedback.get(profile.id)!==entry)return;if(result.items?.length){updateFeedback.delete(profile.id);if(state.view==='game'&&state.tab==='installed'&&currentProfile()?.id===profile.id)render();return;}}
    catch{if(updateFeedback.get(profile.id)!==entry)return;}
    entry.until=Date.now()+10000;
    entry.timer=setTimeout(()=>{if(updateFeedback.get(profile.id)!==entry)return;updateFeedback.delete(profile.id);if(state.view==='game'&&state.tab==='installed'&&currentProfile()?.id===profile.id)render();},10000);
    if(state.view==='game'&&state.tab==='installed'&&currentProfile()?.id===profile.id)render();
  }
  async function showUpdateDetails() {
    const profile = currentProfile(); if (!profile) return;
    const body = el('div'); body.append(loading('Neuere passende Versionen werden gesucht …')); openModal('Mod-Updates prüfen', body, [btn('Schließen', closeModal)], 'refresh');
    try {
      const result = await loadInstalledUpdates(profile);
      if (!body.isConnected) return;
      body.replaceChildren();
      if(result.warnings?.length){const issues=el('details','update-warnings');issues.append(el('summary','',`${result.warnings.length} nicht vollständig prüfbare Mods`));for(const warning of result.warnings)issues.append(el('p','',typeof warning==='string'?warning:warning.message));body.append(issues);}
      if (!result.items?.length) body.append(el('p', '', result.warnings?.length >= (profile.mods?.length||0) ? 'Für diese Mods war kein automatischer Versionsvergleich möglich. Die Gründe stehen oben.' : 'Für die erfolgreich geprüften Mods wurde keine neuere passende Version gefunden. Nicht prüfbare Quellen werden oben ausdrücklich genannt.'));
      else {
        body.append(el('p', '', 'Prüfe die vorgeschlagenen Versionen einzeln. Bei aktiver automatischer Freigabe folgen deine Freunde der neuen Zusammenstellung.'));
        for (const candidate of result.items) {
          const row = el('div', 'list-row'); const text = el('div', 'row-main');
          text.append(el('h3', '', candidate.item.name), el('p', '', `${candidate.installedVersion || 'Bisherige Version'} → ${candidate.version.version || candidate.version.name}`));
          row.append(text, btn('Versionen ansehen', () => modDialog(candidate.item), 'primary compact', 'arrow')); body.append(row);
        }
      }
    } catch (error) { if (body.isConnected) body.replaceChildren(notice(error.message, 'warning')); }
  }
  async function importArchive(replaceModId) {
    const p = currentProfile(); if (!p) return toast('Bitte erst ein Profil erstellen.', true);
    if (p.subscription) return toast('Bitte zuerst eine unabhängige Kopie des abonnierten Profils erstellen.', true);
    const r = await run('download.import', { profileId: p.id,...(replaceModId?{replaceModId}:{}) }); if (r) render();
  }
  function renderInstallation(c) {
    const game = currentGame(); const p = currentProfile();
    if(game.adapter==='browse'){const panel=el('section','panel');panel.append(el('h2','','Spielordner & Quellen'),el('p','path-box',game.folder||'Kein Spielordner verbunden.'),notice('Dateien werden geprüft unter Downloads abgelegt. Für dieses Spiel ist noch kein Installationsadapter vorhanden. Folge zur Einrichtung der Anleitung auf der Modseite.','warning'),btn('Spielordner wählen',()=>run('game.chooseFolder',{gameId:game.id}),'secondary','folder'),btn('Quellen erneut prüfen',()=>recheckSources(game.id),'secondary','refresh'),btn('Downloads öffnen',()=>go('downloads'),'primary','download'));c.append(panel);return;}
    const panel = el('section', 'panel'); panel.append(el('h2', '', 'Spielinstallation verbinden'), el('p', '', 'Wähle den Ordner deiner vorhandenen Installation. ModHarbor lädt keine Spiele herunter und liefert keine Spiel-Lizenzen mit.'));
    const field = el('div', 'field'); field.append(el('label', '', 'Aktueller Spielordner'), el('div', 'input text-break', game.folder || 'Noch kein Ordner ausgewählt')); panel.append(field, btn('Spielordner auswählen', async () => { const r = await run('game.chooseFolder', { gameId: game.id }, { notice: false }); if (r) { render(); toast('Spielordner gespeichert.'); } }, 'primary', 'folder'));
    panel.append(btn('Mod-Dateien zurücknehmen', async () => {
      if (await ask('Verwaltete Mod-Dateien zurücknehmen?', 'Die von ModHarbor ins Spiel übertragenen Dateien werden anhand des Wiederherstellungsprotokolls zurückgenommen. Deine Profile und Spielstände bleiben erhalten. Das Spiel muss dafür beendet sein.', 'Zurücknehmen')) {
        const result = await run('game.restore', { gameId: game.id }); if (result) render();
      }
    }, 'text', 'refresh'));
    if (game.executable) panel.append(el('p', 'small-text text-break', `Erkannte Startdatei: ${game.executable}`)); c.append(panel);
    if(game.id==='satisfactory') c.append(notice('Wähle den Ordner mit FactoryGameSteam.exe oder FactoryGameEGS.exe. ModHarbor stellt aktive Pakete in FactoryGame/Mods bereit. Deaktiviere vorher Mods anderer Manager. Spielstände und vorhandene Konfigurationen bleiben erhalten.'));
    if (game.id === 'minecraft') c.append(notice('Minecraft: Wähle eine bereits eingerichtete Java-Spielinstanz mit passender Version und Mod-Loader. Die Installation beziehungsweise Anmeldung im offiziellen Minecraft-Launcher wird in dieser Alpha nicht ersetzt.', 'warning'));
    if (game.id === 'fallout4') c.append(notice('Fallout 4: Spielversion, F4SE und Ladereihenfolge müssen zusammenpassen. Komplexe Mod-Installer benötigen gegebenenfalls manuelle Schritte. Spielstände werden nicht automatisch zurückgesetzt.', 'warning'));

  }

  function renderConfigsPage(c) {
    c.append(makeHeader('Einstellungen, ohne Dateisuche.', 'Konfigurationen deines Profils direkt anpassen und mit Sicherung speichern.'));
    const pick = el('div', 'profile-bar'); const games = select(state.bootstrap.games.map(g => ({ value: g.id, label: g.name })), state.gameId || state.bootstrap.games[0].id, 'Spiel für Konfiguration', value => { state.gameId = value; state.config = null; render(); });
    if (!state.gameId) state.gameId = games.value;
    pick.append(games, profilePicker()); c.append(pick); renderConfigPanel(c);
  }
  function renderConfigPanel(c) {
    const p = currentProfile();
    if (!p) { c.append(empty('Wähle ein Profil', 'Konfigurationen gehören zu einem Profil. Erstelle zuerst deine Mod-Zusammenstellung.', btn('Profil erstellen', () => profileDialog(), 'primary', 'plus'), 'sliders')); return; }
    const head = sectionHeading('Profil-Konfiguration', (() => { const a = el('div', 'header-actions'); a.append(btn('Ordner öffnen', () => run('config.openFolder', { profileId: p.id }, { refresh: false, notice: false }), 'secondary compact', 'folder'), btn('Neu laden', () => loadConfigFiles(true), 'secondary compact', 'refresh')); return a; })()); c.append(head);
    const host = el('div'); host.id = 'config-host'; c.append(host); loadConfigFiles();
  }
  async function loadConfigFiles(reset = false) {
    const host = $('#config-host'); if (!host) return; const p = currentProfile(); if (!p) return;
    if (reset) state.config = null;
    host.replaceChildren(loading('Konfigurationsdateien werden gesucht …'));
    try { const files = await api('config.list', { profileId: p.id }); if (!host.isConnected || currentProfile()?.id !== p.id) return; state.configFiles = Array.isArray(files) ? files : files.files || []; renderConfigFiles(host, p); }
    catch (error) { if (host.isConnected) host.replaceChildren(notice(error.message, 'warning')); }
  }
  function renderConfigFiles(host, profile) {
    host.replaceChildren();
    if (!state.configFiles.length) { host.append(empty('Noch keine Konfiguration vorhanden', 'Viele Mods erzeugen ihre Konfigurationsdateien erst beim ersten Spielstart. Es werden nur unterstützte Textdateien im Profil angezeigt.', btn('Profilordner öffnen', () => run('config.openFolder', { profileId: profile.id }, { refresh: false, notice: false }), 'secondary', 'folder'), 'file')); return; }
    const layout = el('div', 'config-layout'); const sidebar = el('div', 'config-sidebar'); sidebar.append(el('h3', '', 'DATEIEN'));
    for (const file of state.configFiles) {
      const b = el('button', `file-button${state.config?.path === file.path ? ' active' : ''}`);b.dataset.toolLabel=file.path;b.dataset.toolTitle=file.path; b.append(el('span', '', file.path), el('small', '', `${fmtNumber(file.size)} Bytes`)); b.addEventListener('click', () => readConfig(file.path)); sidebar.append(b);
    }
    const editor = el('div', 'config-editor'); editor.id = 'config-editor'; layout.append(sidebar, editor); host.append(layout);
    if (state.config) renderConfigEditor(editor, profile); else editor.append(empty('Datei auswählen', 'Öffne links eine Konfiguration. Verfügbare einfache Werte kannst du als Formular bearbeiten.', null, 'sliders'));
    renderPageTools();
  }
  function configLocale(){
    const info=state.bootstrap?.configPresentation;
    if(info)return info;
    const fallback=window.HarborConfigLanguage.resolveConfigLanguage({preference:'de',systemLocale:'de-DE'});
    return {...fallback,strings:window.HarborConfigLanguage.configStrings(fallback.language)};
  }
  function configText(de,en){return configLocale().language==='de'?de:en;}
  function configIssue(message){return window.HarborConfigLanguage.localizeConfigIssue?.(message,configLocale().language)||message;}
  function configLanguageControl(){
    const info=configLocale(),strings=info.strings,box=el('div','config-language-control');
    const language=select([{value:'system',label:`${strings.systemLanguage} (${info.systemLocale})`},{value:'de',label:strings.german},{value:'en',label:strings.english}],info.preference,strings.language,async value=>{
      const old=state.bootstrap.settings.configLanguage||info.preference;language.disabled=true;
      try{await api('settings.save',{configLanguage:value});await refreshData(false);const editor=$('#config-editor');if(editor&&state.config)renderConfigEditor(editor,currentProfile());else render();}
      catch(error){language.value=old;toast(error.message,true);}finally{language.disabled=false;}
    });box.append(el('label','',strings.language),language);return box;
  }
  async function readConfig(path) {
    const seq=++configReadSequence,profile=currentProfile(),editor=$('#config-editor');if(editor)editor.replaceChildren(loading(configText('Datei wird geöffnet …','Opening file …')));
    try{const r=await api('config.read',{profileId:profile.id,path});if(seq!==configReadSequence||currentProfile()?.id!==profile.id)return;state.config={...r,originalText:r.text,drafts:new Map(),invalidFields:new Set(),fieldErrors:new Map()};state.configMode=(r.fields||[]).some(f=>Number.isInteger(f.line))?'form':'raw';const host=$('#config-host');if(host)renderConfigFiles(host,profile);}
    catch(error){if(seq===configReadSequence)toast(error.message,true);}
  }
  function changeField(field,value){
    const config=state.config;config.drafts ||=new Map();config.invalidFields ||=new Set();config.fieldErrors ||=new Map();config.drafts.set(field.line,value);
    try{const error=window.HarborConfigValues.validateFieldValue(field,value);if(error)throw new Error(error);config.text=window.HarborConfigValues.applyConfigChanges(config.text,[{line:field.line,section:field.section,key:field.key,value}],{format:config.format});field.value=value;config.invalidFields.delete(field.line);config.fieldErrors.delete(field.line);return '';}
    catch(error){config.invalidFields.add(field.line);config.fieldErrors.set(field.line,error.message);return error.message;}
  }
  function displayConfigValue(value){
    if(typeof value==='boolean')return String(value);
    if(typeof value==='number'&&Number.isFinite(value))return new Intl.NumberFormat(configLocale().language,{maximumSignificantDigits:21}).format(value);
    return String(value??'');
  }
  function displayConfigBound(raw){
    if(/^[+-]?\d+$/.test(raw))try{return new Intl.NumberFormat(configLocale().language).format(BigInt(raw));}catch{}
    const value=Number(raw);return Number.isFinite(value)?displayConfigValue(value):raw;
  }
  function renderConfigEditor(editor,profile){
    const config=state.config,info=configLocale(),strings=info.strings;editor.replaceChildren();editor.lang=info.language;
    const header=el('div','editor-header');header.append(el('h3','',config.path));const seg=el('div','segmented'),hasFields=!config.rawEdited&&(config.fields||[]).some(f=>Number.isInteger(f.line));
    for(const [mode,name] of [['form',strings.formEditor],['raw',strings.rawEditor]]){const b=el('button',state.configMode===mode?'active':'',name);b.disabled=mode==='form'&&!hasFields||mode==='raw'&&Boolean(config.invalidFields?.size);b.addEventListener('click',()=>{state.configMode=mode;renderConfigEditor(editor,profile);});seg.append(b);}header.append(seg);editor.append(header,configLanguageControl());
    editor.append(el('p','config-help',strings.fieldHelp+' '+strings.translationNote));if(!info.supported)editor.append(notice(strings.unsupportedLanguageFallback,'warning'));
    if(profile.subscription){
      editor.append(notice(configText('Gemeinsame Dateien folgen der veröffentlichten Profilversion. Als persönlich markierte Dateien bleiben bei Gruppenupdates erhalten.','Shared files follow the published profile. Files marked personal remain unchanged during group updates.'),'warning'));
      const personal=el('div','settings-line'),text=el('div');text.append(el('h4','',strings.personal));personal.append(text,toggle(Boolean(config.personal),'',async value=>{const result=await run('config.personal',{profileId:profile.id,path:config.path,personal:value},{refresh:false,notice:false});if(result!==null)config.personal=value;else renderConfigEditor(editor,profile);},false,configText('Diese Konfigurationsdatei persönlich behalten','Keep this configuration file personal')));editor.append(personal);
    }
    if(state.configMode==='raw'){
      const area=el('textarea','code-editor');area.value=config.text;area.spellcheck=false;area.setAttribute('aria-label',`Konfiguration ${config.path}`);area.addEventListener('input',()=>{config.text=area.value;config.rawEdited=true;$('#config-dirty').textContent=configText('Ungespeicherte Änderungen','Unsaved changes');$('.segmented button',editor).disabled=true;});editor.append(area,el('p','inline-note',configText('Nach Änderungen speichern und neu öffnen, damit das Formular die neuen Zeilen korrekt erkennt. Komplexe Werte bleiben hier vollständig bearbeitbar.','Save and reopen after text edits to rebuild the form. Complex values remain editable here.')));
    }else{
      const form=el('div','config-form');let section=null;
      for(const field of config.fields||[]){
        if(!Number.isInteger(field.line))continue;if(section!==field.section){section=field.section;if(section)form.append(el('div','config-section-label',section));}
        const localized=window.HarborConfigLanguage.localizeField(field,info.language),row=el('div','config-setting'),description=el('div','config-setting-description');row.dataset.configKey=field.key;row.dataset.toolLabel=[localized.label,field.key,field.section,localized.description].filter(Boolean).join(' ');row.dataset.toolTitle=localized.label;
        description.append(el('h4','',localized.label));if(localized.labelTranslated)description.append(el('small','config-original-key',strings.originalKey+': '+field.key));
        description.append(el('p','config-description',localized.description||strings.descriptionMissing));if(localized.description)description.append(tag(localized.translated?strings.localTranslation:strings.originalDescription,'outline'));
        const details=el('details','config-original');details.append(el('summary','',strings.originalDescription),el('p','',field.description||field.comment||strings.descriptionMissing),el('small','',strings.originalKey+': '+field.key));description.append(details);
        const metadata=el('dl','config-metadata');function meta(label,value){metadata.append(el('dt','',label),el('dd','',value));}
        meta(strings.settingType,field.settingType||configText('Automatisch erkannt: ','Detected: ')+field.type);
        if(Object.hasOwn(field,'defaultRaw'))meta(strings.defaultValue,Object.hasOwn(field,'defaultValue')?displayConfigValue(field.defaultValue):field.defaultRaw);
        if(field.range)meta(strings.allowedRange,`${displayConfigBound(field.range.minRaw)} – ${displayConfigBound(field.range.maxRaw)} `+configText('(einschließlich)','(inclusive)'));
        else if(field.type==='number'||/^(?:U?Int\d+|Byte|SByte|Single|Double|Decimal)$/i.test(field.settingType||''))meta(strings.allowedRange,strings.noRangeDeclared);
        if(field.acceptableValues)meta(strings.allowedValues,(field.ambiguousValues?(field.acceptableValuesRaw||field.acceptableValues.join(', ')):field.acceptableValues.join(' · '))+(field.multipleValues?configText(' · Mehrere kombinierbar',' · Multiple values may be combined'):''));
        description.append(metadata);if(field.metadataWarnings?.length){description.append(notice(strings.constraintsWarning,'warning'));for(const warning of field.metadataWarnings)description.append(el('small','',configIssue(warning)));}
        const controls=el('div','config-setting-controls'),error=el('p','config-field-error');error.id='config-error-'+field.line;error.setAttribute('role','status');let control;
        const value=config.drafts?.has(field.line)?config.drafts.get(field.line):field.value;
        const commit=value=>{const issue=configIssue(changeField(field,value));error.textContent=issue;control?.setAttribute('aria-invalid',String(!!issue));const dirty=$('#config-dirty');if(dirty)dirty.textContent=issue||configText('Ungespeicherte Änderungen','Unsaved changes');const save=$('.editor-bottom .primary',editor);if(save)save.disabled=Boolean(config.invalidFields?.size);const rawButton=$$('.segmented button',editor)[1];if(rawButton)rawButton.disabled=Boolean(config.invalidFields?.size);};
        if(field.type==='boolean'||field.type==='bool'){const toggleControl=toggle(value===true||String(value).toLowerCase()==='true','',commit,false,field.key);control=$('input',toggleControl);controls.append(toggleControl);}
        else if(field.acceptableValues&&!field.multipleValues&&!field.ambiguousValues){const values=field.acceptableValues.map(v=>({value:v,label:v}));if(!field.acceptableValues.includes(String(value)))values.unshift({value:String(value),label:String(value)+configText(' (aktuell, nicht deklariert)',' (current, not declared)')});control=select(values,String(value),field.key,commit);controls.append(control);}
        else if(typeof value==='string'&&/[\r\n\0]/.test(value)){control=el('textarea','code-editor');control.value=value;control.readOnly=true;control.setAttribute('aria-label',field.key);controls.append(control,el('small','inline-note',configText('Mehrzeiliger Wert: zum Ändern die Textdatei öffnen.','Multiline value: open the text file to edit.')));}
        else{control=el('input','input');control.type=field.type==='number'?'number':'text';control.value=String(value??'');control.setAttribute('aria-label',field.key);if(control.type==='number'){control.required=true;control.step=/^(?:U?Int\d+|Byte|SByte)$/i.test(field.settingType||'')?'1':'any';if(field.range){control.min=field.range.minRaw;control.max=field.range.maxRaw;}}control.addEventListener('input',()=>commit(control.value));controls.append(control);}
        if(field.duplicate)control.disabled=true;control.dataset.configLine=field.line;control.setAttribute('aria-describedby',error.id);
        if(config.invalidFields?.has(field.line)){error.textContent=configIssue(config.fieldErrors?.get(field.line)||window.HarborConfigValues.validateFieldValue(field,value));control.setAttribute('aria-invalid','true');}
        else{const existing=window.HarborConfigValues.validateFieldValue(field,field.value);if(existing)controls.append(el('p','config-existing-warning',configText('Vorhandener Wert: ','Existing value: ')+configIssue(existing)));}
        if(Object.hasOwn(field,'defaultValue')){const reset=btn(strings.resetDefault,()=>{control.value=String(field.defaultValue);if(control.type==='checkbox')control.checked=!!field.defaultValue;commit(field.defaultValue);},'secondary compact','refresh');reset.disabled=field.duplicate||control.readOnly||/[\r\n\0]/.test(String(field.defaultValue))||!!window.HarborConfigValues.validateFieldValue(field,field.defaultValue);controls.append(reset);}
        controls.append(error);row.append(description,controls);form.append(row);
      }
      editor.append(form);
    }
    const bottom=el('div','editor-bottom'),dirty=el('small','',config.text!==config.originalText?configText('Ungespeicherte Änderungen','Unsaved changes'):configText('Vor dem Speichern wird gesichert','A backup is created before saving'));dirty.id='config-dirty';
    const save=btn(strings.save,async()=>{const text=config.text,hash=config.hash;save.disabled=true;try{const r=await api('config.save',{profileId:profile.id,path:config.path,text,expectedHash:hash});config.originalText=text;if(r?.hash)config.hash=r.hash;toast(messageOf(r));if(state.config===config&&config.text===text)await readConfig(config.path);}catch(error){toast(configIssue(error.message),true);}finally{if(save.isConnected)save.disabled=Boolean(config.invalidFields?.size);}},'primary','check');save.disabled=state.configMode==='form'&&Boolean(config.invalidFields?.size);bottom.append(dirty,save);editor.append(bottom);
  }

  function addSourceDialog(){
    const body=el('form'),game=select(state.bootstrap.games.map(g=>({value:g.id,label:g.name})),state.gameId||state.bootstrap.games[0]?.id,'Spiel für neue Quelle'),name=textField('Name der Webseite','','Mod-Webseite'),url=textField('HTTPS-Projektseite','','https://…'),error=el('p','form-error');
    body.append(el('label','','Spiel'),game,name.node,url.node,el('p','modal-note','Die Webseite öffnet sich in ModHarbor. Tatsächlich gestartete ZIP/JAR-Downloads folgen dem beim Öffnen gewählten Profil. Verwende eine dauerhafte Projektseite ohne Anmeldungsschlüssel.'),error);
    const save=btn('Webseite hinzufügen',async()=>{save.disabled=true;try{await api('game.addSource',{gameId:game.value,name:name.input.value.trim(),url:url.input.value.trim()});await refreshData(false);state.gameId=game.value;closeModal();render();toast('Webseite beim Spiel hinzugefügt.');}catch(e){error.textContent=e.message;save.disabled=false;}},'primary','plus');body.addEventListener('submit',e=>{e.preventDefault();save.click();});openModal('Eigene Mod-Webseite',body,[btn('Abbrechen',closeModal),save],'globe');
  }
  function renderSources(c) {
    c.append(makeHeader('Mod-Quellen', 'Direkte Kataloge und integrierte Webseiten – mit sichtbaren Möglichkeiten und Grenzen.',[btn('Webseite hinzufügen',addSourceDialog,'secondary','plus')]));
    const options = [{ value: '', label: 'Alle Spiele' }, ...state.bootstrap.games.map(g => ({ value: g.id, label: g.name }))];
    const filter = select(options, state.gameId || '', 'Quellen nach Spiel filtern', id => { state.gameId = id || null; render(); }); const head = sectionHeading('Deine Mod-Quellen', filter); c.append(head);
    c.append(notice('„Direkter Katalog“ bietet Suche und Versionsabfrage im Launcher. Bei „Webseite“ öffnet sich ein getrenntes Browserfenster innerhalb der App. Steam Workshop öffnet sich im Standardbrowser; Abos, Einrichtung und Updates übernimmt Steam. Downloads, Logins und verfügbare Angaben hängen von der jeweiligen Plattform ab.'));
    const sources = (state.bootstrap.sources || []).filter(s => !state.gameId || (s.games || []).includes(state.gameId));
    const grid = el('div', 'source-grid');
    for (const source of sources) {
      const card = el('article', 'source-card'); const header = el('div', 'source-header'); header.append(el('div', 'source-logo', source.name.slice(0, 1)), el('h3', '', source.name), tag(source.mode === 'api' ? 'Direkter Katalog' : source.mode==='external'?'Steam verwaltet':'Webseite', source.mode === 'api' ? 'api' : 'browser')); card.append(header);
      card.append(el('p', '', (['ficsit','nexus','curseforge'].includes(source.id)&&source.note) || source.gameNotes?.[state.gameId] || source.note || (source.mode === 'api' ? 'Katalogsuche und Downloads über die Plattform-Schnittstelle.' : 'Webseite im getrennten Browserfenster öffnen. Direkte Installation ist nicht für alle Inhalte möglich.')));
      const footer = el('div', 'source-footer'); const available = (source.games || []).filter(id => !state.gameId || id === state.gameId);
      const game = select(available.map(id => ({ value: id, label: gameLabel(id) || id })), state.gameId || available[0], `Spiel für ${source.name}`);
      footer.append(game, btn(source.mode==='external'?'Öffnen':'Website', () => run('source.open', { sourceId: source.id, gameId: game.value, profileId: (profilesFor(game.value).find(p => p.id === state.profileIds[game.value]) || profilesFor(game.value)[0])?.id }, { refresh: false, notice: false }), 'secondary compact', 'external'));
      if (source.mode === 'api' && ['thunderstore', 'modrinth', 'nexus', 'github', 'gamebanana', 'vintagestory', 'curseforge', 'ficsit'].includes(source.id)) footer.insertBefore(btn('Durchsuchen', () => { const id = game.value; go('game', id); state.source = source.id; state.searched = false; render(); }, 'primary compact', 'search'),footer.lastElementChild);
      card.append(footer); grid.append(card);
    }
    if (!sources.length) c.append(empty('Keine Quelle für diese Auswahl', 'Wähle ein anderes Spiel aus.', null, 'globe')); else c.append(grid);
    const mapGames=state.bootstrap.games.filter(g=>g.maps&&(!state.gameId||g.id===state.gameId));
    if(mapGames.length){c.append(sectionHeading('Kartenquellen'));const mapsGrid=el('div','source-grid');for(const g of mapGames)for(const source of state.bootstrap.mapSources?.[g.id]||[]){const card=el('article','source-card'),header=el('div','source-header');header.append(el('h3','',source.name),tag('Karten · '+g.name,'outline'));card.append(header,el('p','',source.note),btn('Karten öffnen',()=>go('game',g.id,'maps'),'primary compact','arrow'),btn('Webseite öffnen',()=>run('source.open',{gameId:g.id,sourceId:source.id,kind:'maps'},{refresh:false,notice:false}),'text compact','external'));mapsGrid.append(card);}c.append(mapsGrid);}
  }
  // Progress and the invoke result describe the same request. Keep requests
  // until other dialogs close, and never begin the same preview twice.
  const fomodPending=[],fomodSeen=new Set();
  let fomodActive=null,fomodOpening=false,fomodCleanup=null;
  function requestFomod(request){
    if(!request.downloadId&&!request.modId)return;
    if(request.selectionRequestId){if(fomodSeen.has(request.selectionRequestId))return;fomodSeen.add(request.selectionRequestId);if(fomodSeen.size>500)fomodSeen.delete(fomodSeen.values().next().value);}
    const key=(request.mode||'fomod')+'|'+(request.downloadId||request.modId)+'|'+(request.profileId||'');
    if(fomodActive?.key===key||fomodPending.some(r=>r.key===key))return;
    fomodPending.push({...request,key});drainFomod();
  }
  async function drainFomod(){
    if(fomodOpening||fomodActive||$('#modal').open||!fomodPending.length)return;
    fomodActive=fomodPending.shift();fomodOpening=true;
    try{fomodCleanup=await (fomodActive.mode==='requirements'?openDownloadRequirements:fomodActive.mode==='layout'?openDataLayout:openFomod)(fomodActive.downloadId,fomodActive.profileId,fomodActive.modId);}
    finally{fomodOpening=false;if(!$('#modal').open){fomodCleanup?.();fomodCleanup=null;fomodActive=null;setTimeout(drainFomod,0);}}
  }
  async function openDownloadRequirements(id,profileId){try{const source=await api('requirements.download',{id,profileId}),profile=allProfiles().find(p=>p.id===source.profileId);if(!profile)throw Error('Zielprofil fehlt.');await requirementsDialog(source.item,source.versionId,{},profile,source.downloadId);return()=>{};}catch(e){toast(e.message,true);}}
  async function openDataLayout(id,profileId){
    let data,closed=false,sequence=0,confirmed=false,acknowledgeExcluded=false;
    try{data=await api('download.layout.begin',{id,profileId});}catch(e){toast(e.message,true);return;}
    while($('#modal').open)await new Promise(resolve=>$('#modal').addEventListener('close',resolve,{once:true}));
    function draw(){if(closed)return;const body=el('div','data-layout-wizard');body.append(notice('Wähle den Ordner innerhalb des Archivs, dessen Inhalt laut Mod-Anleitung in den Fallout-Ordner Data gehört. Du wählst keinen Ordner auf deinem PC. Die Zuordnung bestätigt keine Spielversions-Kompatibilität.','warning'));
      const root=select([{value:'',label:'Archivordner auswählen'},...data.roots.map(r=>({value:r.id,label:r.label}))],data.rootId,'Datenordner im Archiv',async value=>{const request=++sequence;confirmed=false;acknowledgeExcluded=false;try{const next=await api('download.layout.preview',{token:data.token,rootId:value});if(!closed&&request===sequence){data=next;draw();}}catch(e){toast(e.message,true);}},'');body.append(root);
      for(const error of data.errors)body.append(notice(error,'warning'));body.append(el('h3','',`${data.fileCount} Dateien → Data`));const paths=el('ul');for(const p of data.files)paths.append(el('li','',p));body.append(paths);if(data.fileCount>data.files.length)body.append(el('p','inline-note',`… und ${data.fileCount-data.files.length} weitere Dateien.`));
      const label=el('label','fomod-option'),check=el('input');check.type='checkbox';check.checked=confirmed;check.setAttribute('aria-label','Zuordnung zum Data-Ordner laut Mod-Anleitung bestätigen');label.append(check,el('span','','Ich habe geprüft, dass der ausgewählte Archivordner in Data gehört.'));body.append(label);
      let excluded;if(data.excludedCount){const text=el('label','fomod-option');excluded=el('input');excluded.type='checkbox';excluded.checked=acknowledgeExcluded;excluded.setAttribute('aria-label','Nicht ausgewählte Archivdateien weglassen');text.append(excluded,el('span','',`${data.excludedCount} andere Archivdateien werden nicht installiert. Ich möchte nur diesen Ordner verwenden.`));body.append(text);}
      const apply=btn('Dateien einrichten',async()=>{apply.disabled=true;try{const result=await api('download.layout.apply',{token:data.token,rootId:data.rootId,confirmed,acknowledgeExcluded});if(!closed)closeModal();await refreshData();toast(messageOf(result));}catch(e){toast(e.message,true);update();}},'primary','download');
      function update(){apply.disabled=closed||data.errors.length>0||!data.fileCount||!confirmed||(data.excludedCount>0&&!acknowledgeExcluded);}
      check.addEventListener('change',()=>{confirmed=check.checked;update();});excluded?.addEventListener('change',()=>{acknowledgeExcluded=excluded.checked;update();});update();openModal('Datenordner im Archiv auswählen',body,[btn('Abbrechen',closeModal),apply],'folder');
    }
    draw();return()=>{closed=true;sequence++;api('download.layout.cancel',{token:data.token}).catch(()=>{});};
  }
  async function openFomod(id,profileId,modId){
    let data,choices={},sequence=0,acknowledgeMissing=false,closed=false;
    try{data=modId?await api('mod.fomod.begin',{modId,profileId}):await api('download.fomod.begin',{id,profileId});choices=structuredClone(data.currentChoices||{});}catch(e){toast(e.message,true);return;}
    if(data.plainArchive){await run('download.install',{id:data.downloadId,profileId:data.profileId});return()=>{};}
    while($('#modal').open)await new Promise(resolve=>$('#modal').addEventListener('close',resolve,{once:true}));
    const labels={SelectExactlyOne:'Genau eine Option wählen',SelectAtMostOne:'Höchstens eine Option wählen',SelectAtLeastOne:'Mindestens eine Option wählen',SelectAll:'Alle Optionen werden eingerichtet',SelectAny:'Optionen frei wählen'};
    function draw(){
      if(closed)return;
      const body=el('div','fomod-wizard');body.append(el('p','inline-note',data.modId?'Hier siehst du die gespeicherte Auswahl. Änderungen werden mit dem Originalarchiv geprüft. Abgewählte unveränderte Dateien werden aus dieser Mod entfernt, neu gewählte installiert. Persönlich veränderte Dateien halten die Änderung zur Sicherheit an.':'Wähle die Varianten für dieses Profil. Die Originaldatei bleibt erhalten. Beschreibungen stammen vom Mod-Autor. Diese Auswahl gilt für dein Profil; die automatische Übernahme derselben Auswahl bei Freunden ist noch nicht unterstützt.'));
      if(data.environment?.gameVersion)body.append(notice('Aus Spieldatei erkannt: Fallout '+data.environment.gameVersion+(data.environment.extenderVersion?' · geprüfter F4SE '+data.environment.extenderVersion:' · F4SE-Version nicht bestätigt.')));
      if(data.packageIssue)body.append(notice(data.packageIssue,'warning'));
      if(data.dependencyDetails){
        const panel=el('section','panel');panel.append(el('h3','','Benötigte Voraussetzungen'));
        function branch(node){const li=el('li');li.append(el('span','', (node.matched?'Erfüllt: ':'Offen: ')+node.description));if(node.children?.length){const list=el('ul');for(const child of node.children)list.append(branch(child));li.append(list);}return li;}
        const list=el('ul');list.append(branch(data.dependencyDetails));panel.append(list,el('p','inline-note','Fehlende Dateien zuerst im selben Profil installieren; deaktivierte Mods dort aktivieren. Danach die Installation erneut anpassen. Lose Dateien anderer Mod-Manager gelten nicht automatisch als aktiv.'));
        const profile=allProfiles().find(p=>p.id===data.profileId);
        if(profile){panel.append(btn('Installierte Mods öffnen',()=>{closeModal();state.profileIds[profile.gameId]=profile.id;go('game',profile.gameId,'installed');},'secondary compact'));
          if(data.nexusProjectId)panel.append(btn('Abhängigkeiten prüfen',()=>{closeModal();requirementsDialog({id:data.nexusProjectId,name:data.name,source:'nexus',gameId:profile.gameId},data.nexusVersionId||undefined,{},profile,data.downloadId);},'secondary compact','download'));}
        body.append(panel);
      }
      for(const step of data.steps.filter(s=>s.visible)){
        const section=el('section','panel');section.append(el('h3','',step.name));
        for(const group of step.groups){choices[group.id]=[...group.selected];const field=el('fieldset','fomod-group');field.append(el('legend','',group.name),el('p','inline-note',labels[group.kind]));
          for(const option of group.options){const row=el('label','fomod-option'),input=el('input');input.type=['SelectExactlyOne','SelectAtMostOne'].includes(group.kind)?'radio':'checkbox';input.name=group.id;input.value=option.id;input.checked=group.selected.includes(option.id);input.disabled=option.type==='NotUsable'||option.type==='Required'||group.kind==='SelectAll';input.setAttribute('aria-label',option.name);
            const content=el('div');content.append(el('strong','',option.name),el('p','',option.description));if(option.type==='NotUsable')content.append(el('p','inline-note','Voraussetzungen nicht erfüllt'));if(option.type==='CouldBeUsable')content.append(el('p','inline-note','Verwendbarkeit laut Installer unklar'));if(option.type==='Required')content.append(el('p','inline-note','Erforderlich'));if(option.image){const img=el('img','fomod-image');img.src=option.image;img.alt=option.name;content.append(img);}
            input.addEventListener('change',async()=>{const request=++sequence;const selected=new Set(choices[group.id]||[]);if(input.type==='radio'){selected.clear();if(input.checked)selected.add(option.id);}else input.checked?selected.add(option.id):selected.delete(option.id);choices[group.id]=[...selected];try{const next=await api('download.fomod.preview',{token:data.token,choices});if(request===sequence){data=next;acknowledgeMissing=false;draw();}}catch(e){toast(e.message,true);}});row.append(input,content);field.append(row);
          }
          if(group.kind==='SelectAtMostOne')field.append(btn('Keine auswählen',async()=>{const request=++sequence;choices[group.id]=[];acknowledgeMissing=false;try{const next=await api('download.fomod.preview',{token:data.token,choices});if(request===sequence){data=next;draw();}}catch(e){toast(e.message,true);}},'text compact'));
          section.append(field);
        }body.append(section);
      }
      const summary=el('section','panel');summary.append(el('h3','',data.errors.length?'Auswahl vervollständigen':`${data.fileCount} Dateien ausgewählt`));for(const error of data.errors)summary.append(el('p','',error));if(!data.errors.length){if(data.changes){summary.append(el('p','',`${data.changes.add.length} neu · ${data.changes.replace.length} ersetzt · ${data.changes.remove.length} aus dieser Mod entfernt · ${data.changes.keep} bleiben`));if(data.changes.remove.length){const removed=el('details');removed.append(el('summary','',`Abgewählte Dateien (${data.changes.remove.length})`));const paths=el('ul');for(const file of data.changes.remove.slice(0,30))paths.append(el('li','',file));removed.append(paths);summary.append(removed);}}summary.append(el('p','inline-note','Die Dateien werden nach erneuter Prüfung im Profil eingerichtet. Vorhandene fremde Dateien werden bei Konflikten nicht überschrieben.'));const paths=el('ul');for(const file of data.files)paths.append(el('li','',file));summary.append(paths);}body.append(summary);
      let acknowledgement;const warnings=data.warnings||[];
      if(warnings.length){const warning=el('section','panel');warning.append(el('h3','','Ausgelassene Archivdateien'));for(const message of warnings)warning.append(el('p','',message));const label=el('label','fomod-option');acknowledgement=el('input');acknowledgement.type='checkbox';acknowledgement.checked=acknowledgeMissing;acknowledgement.setAttribute('aria-label','Ausgelassene Archivdateien bestätigen');label.append(acknowledgement,el('span','','Ich habe die Hinweise geprüft und möchte die übrigen ausgewählten Dateien installieren.'));warning.append(label);body.append(warning);}
      const apply=btn(data.modId?'Änderungen übernehmen':'Auswahl installieren',async()=>{apply.disabled=true;try{const result=await api(data.modId?'mod.fomod.apply':'download.fomod.apply',{token:data.token,choices,acknowledgeMissing});if(!closed)closeModal();await refreshData();toast(messageOf(result));}catch(e){toast(e.message,true);apply.disabled=false;}},'primary','download');apply.disabled=data.errors.length>0||!data.fileCount||(warnings.length>0&&!acknowledgeMissing);if(acknowledgement)acknowledgement.addEventListener('change',()=>{acknowledgeMissing=acknowledgement.checked;apply.disabled=data.errors.length>0||!data.fileCount||!acknowledgeMissing;});
      openModal((data.modId?'Installationsauswahl ändern · ':'Installation anpassen · ')+data.name,body,[btn('Schließen',closeModal,'secondary'),apply],'settings');
    }
    draw();
    return ()=>{closed=true;sequence++;api('download.fomod.cancel',{token:data.token}).catch(()=>{});};
  }
  function renderDownloads(c) {
    c.append(makeHeader('Deine Downloads im Blick.', 'Verlauf, Dateiprüfung und Installationsstatus bleiben nachvollziehbar.', [btn('Aktualisieren', async () => { await refreshData(); }, 'secondary', 'refresh')]));
    c.append(notice('„Keine Bedrohung erkannt“ bedeutet, dass die durchgeführten Prüfungen keinen Treffer lieferten. Unbekannte oder neue Schadsoftware kann unerkannt bleiben. Nicht durchgeführte Prüfungen werden nicht als bestanden angezeigt.', 'warning'));
    renderNexusTasks(c);renderRequirementTasks(c);
    const downloads = state.bootstrap.downloads || [];
    if (!downloads.length && state.bootstrap.nexusDownloads?.length) return;
    if (!downloads.length) { c.append(empty('Noch keine Downloads', 'Hier erscheinen echte Download- und Prüfereignisse, sobald du eine Mod installierst.', btn('Zur Spielbibliothek', () => go('library'), 'primary', 'library'), 'download')); return; }
    const list = el('div', 'table-list');
    for (const d of downloads) {
      const row = el('div', 'list-row');row.dataset.toolLabel=[d.name,d.fileName,d.modName,d.sourceName,sourceNames[d.source]||d.source].filter(Boolean).join(' ');row.dataset.toolTitle=d.name||d.fileName||d.modName||'Mod-Download'; row.append(svgNode('download')); const main = el('div', 'row-main');
      main.append(el('h3', '', d.name || d.fileName || d.modName || 'Mod-Download'), el('p', '', `${fmtDate(d.createdAt || d.timestamp || d.date)} · ${d.sourceName || sourceNames[d.source] || d.source || 'Manueller Import'}${d.message ? ` · ${d.message}` : ''}`));
      if (d.status === 'installed' && d.profileId) {
        const profile = allProfiles().find(p => p.id === d.profileId);
        const mod = profile?.mods?.find(m => d.modId ? m.id === d.modId : d.sha256 && m.hashes?.sha256 === d.sha256);
        const note = !profile ? 'Profil nicht mehr vorhanden' : !mod && d.modId ? 'Nicht mehr im Profil' :
          mod && d.sha256 && mod.hashes?.sha256 && mod.hashes.sha256 !== d.sha256 ? 'Inzwischen durch eine andere Datei ersetzt' : mod?.enabled === false ? 'Im Profil deaktiviert' : 'Ob das Spiel die Mod geladen hat, ist nicht geprüft.';
        main.append(el('p', '', [profile?.name, note].filter(Boolean).join(' · ')));
      }
      if (d.sha256) main.append(el('p', 'text-break', `SHA-256: ${d.sha256}`));
      if(d.dependencyCoverage==='unverified')main.append(tag('Abhängigkeiten nicht vollständig geprüft','warn'));const status = d.status || d.phase || 'unbekannt'; row.append(main, tag(({ installed: 'Im Profil eingerichtet', checked: 'Geprüft', completed: 'Abgeschlossen', complete: 'Abgeschlossen', downloaded: 'Heruntergeladen', error: 'Angehalten', failed: 'Fehlgeschlagen', blocked: 'Blockiert', downloading: 'Download läuft' }[status] || status), ['installed', 'completed', 'complete'].includes(status) ? 'good' : ['error', 'failed', 'blocked'].includes(status) ? 'bad' : 'warn')); if(d.status==='downloaded'&&d.id?.startsWith('download-')){if(['steam-613100','fallout4'].includes(d.gameId)&&d.profileId&&d.canInstall!==false)row.append(btn('Im Profil einrichten',async()=>{await run('download.install',{id:d.id,profileId:d.profileId});},'primary compact','download'));if(d.gameId==='fallout4'&&d.profileId&&/Datenzuordnung/.test(d.message||''))row.append(btn('Datenordner wählen',()=>requestFomod({mode:'layout',downloadId:d.id,profileId:d.profileId}),'secondary compact','folder'));else if(d.gameId==='fallout4'&&d.profileId&&/Auswahl|auswahl/.test(d.message||''))row.append(btn('Installation anpassen',()=>requestFomod({downloadId:d.id,profileId:d.profileId}),'secondary compact','settings'));row.append(btn('Datei anzeigen',()=>run('download.openFolder',{id:d.id},{refresh:false}),'secondary compact','folder'));main.append(el('p','',`${gameLabel(d.gameId)} · ${d.scan?.status==='no-threat-detected'?'Keine Bedrohung erkannt':'Nicht gescannt'} · ${['steam-613100','fallout4'].includes(d.gameId)?'Einrichtung ausstehend':'Einrichtung manuell'}`));}if(d.gameId==='fallout4'&&d.status==='installed'&&allProfiles().find(p=>p.id===d.profileId)?.mods.some(m=>m.hashes?.sha256===d.sha256&&m.dataLayout))row.append(btn('Datenzuordnung ändern',()=>requestFomod({mode:'layout',downloadId:d.id,profileId:d.profileId}),'secondary compact','folder'));if(d.redistribution){const grant=btn('Dateifreigabe',()=>openModal('Dateifreigabe · '+d.name,rightsDetails(d.redistribution),[btn('Schließen',closeModal)],'shield'),'text compact','shield');row.append(grant);}list.append(row);
    }
    [...list.children].forEach((row,index)=>{const download=downloads[index];if(!download?.id)return;row.append(btn('Entfernen',async()=>{const needed=download.id.startsWith('download-')&&allProfiles().some(profile=>profile.mods?.some(mod=>mod.fomodSelection&&mod.hashes?.sha256===download.sha256));const message=(download.status==='downloaded'?'Die heruntergeladene Datei wurde noch nicht installiert. Sie wird aus der Ablage entfernt.':'Dieser Eintrag und seine gespeicherte Download-Datei werden entfernt.')+(needed?' Für eine spätere Änderung der Installationsauswahl müsstest du dieses Originalarchiv erneut importieren.':'');if(!await ask('Download entfernen?',`${download.name||download.fileName||'Download'}: ${message}`,'Entfernen',true))return;const removed=await run('download.remove',{id:download.id},{notice:false});if(removed){render();toast('Download aus der Liste entfernt.');}},'text compact','trash'));});
    c.append(list);
  }
  function updateAIStatus(){
    const panel=$('#ai-access-panel');if(!panel)return;
    const ai=state.bootstrap.aiAccess||{},label=ai.mode==='edit'?'Lesen & bearbeiten':ai.mode==='read'?'Nur lesen':'Ausgeschaltet';
    panel.querySelector('.ai-status').textContent=`${ai.running?'Bereit · ':''}${label}${ai.activeCalls?' · '+ai.activeCalls+' laufende Aufträge':''}`;
    panel.querySelector('.ai-url').textContent=ai.url||'Noch keine lokale Verbindung freigegeben';
    panel.querySelector('.ai-last').textContent=ai.lastAccess?`Letzter Zugriff: ${new Date(ai.lastAccess).toLocaleString('de-DE')}${ai.lastClient?' · '+ai.lastClient:''}`:'Noch kein KI-Client verbunden.';
    panel.querySelector('.ai-error').textContent=ai.error||'';
    const list=panel.querySelector('.ai-audit');list.replaceChildren();
    for(const entry of ai.audit||[])list.append(el('li','',`${new Date(entry.at).toLocaleTimeString('de-DE')} · ${entry.tool} · ${entry.outcome==='done'?'abgeschlossen':'angehalten'}`));
    panel.querySelector('#ai-copy').disabled=!ai.running;
    panel.querySelector('#ai-rotate').disabled=!ai.running;
  }
  function renderAISettings(c){
    const ai=state.bootstrap.aiAccess||{mode:'off',port:39386};
    const panel=el('section','panel settings-section');panel.id='ai-access-panel';
    panel.append(el('h3','','KI-Zugriff'),el('p','','Verbinde eine KI wie ChatGPT Desktop oder Codex mit den Funktionen dieses Launchers. Du bestimmst, ob sie nur lesen oder auch bearbeiten darf.'));
    panel.append(el('p','ai-status',''),el('code','path-box ai-url',''),el('p','inline-note ai-last',''));
    const row=el('div','profile-bar');
    const mode=select([{value:'off',label:'Ausgeschaltet'},{value:'read',label:'Nur lesen'},{value:'edit',label:'Lesen & bearbeiten'}],ai.mode,'KI-Zugriff erlauben',()=>{});
    const port=textField('Lokaler KI-Port',String(ai.port||39386),'39386','number');port.input.min='1024';port.input.max='65535';port.input.step='1';
    row.append(mode,port.node);
    const save=btn('KI-Freigabe übernehmen',async()=>{
      if(!port.input.checkValidity())return port.input.reportValidity();save.disabled=true;
      try{state.bootstrap.aiAccess=await api('ai.configure',{mode:mode.value,port:Number(port.input.value)});updateAIStatus();toast('KI-Freigabe übernommen.');}
      catch(error){state.bootstrap.aiAccess=await api('ai.status');updateAIStatus();toast(error.message,true);}
      finally{save.disabled=false;}
    },'primary','check');row.append(save);panel.append(row);
    const copy=btn('MCP-Konfiguration kopieren',async()=>{const r=await run('ai.copyConnection',{}, {refresh:false,notice:false});if(r)toast(r.message);},'secondary','copy');copy.id='ai-copy';
    const rotate=btn('Zugriffsschlüssel erneuern',async()=>{rotate.disabled=true;try{state.bootstrap.aiAccess=await api('ai.rotate');updateAIStatus();toast('Schlüssel erneuert. Die KI-Verbindung mit der neuen Konfiguration einrichten.');}catch(error){toast(error.message,true);}finally{updateAIStatus();}},'text compact','refresh');rotate.id='ai-rotate';
    panel.append(copy,rotate,btn('Verbindung einrichten',()=>run('ai.help',{}, {refresh:false}),'text compact','external'));
    panel.append(el('p','inline-note','Einmalig: In der ChatGPT-Desktop-App die MCP-Einstellungen öffnen und die kopierte Konfiguration in config.toml ergänzen. ModHarbor muss dabei geöffnet sein. Die Verbindung ist nur auf diesem PC erreichbar; dieser Browser-Chat bekommt dadurch allein noch keinen Zugriff.'));
    panel.append(el('p','inline-note','Configs und Moddaten bleiben durch die bisherigen Prüfungen geschützt. Erkannte Zugangsdaten und Änderungen an Virenschutz oder Freigabebelegen werden nicht als KI-Werkzeuge bereitgestellt. Löschen, Teilen und kritische Versionswechsel werden hier bestätigt. Beim Ausschalten können bereits gestartete Aufträge noch abschließen.'));
    panel.append(el('p','form-error ai-error',''));
    const details=el('details');details.append(el('summary','','Letzte KI-Aufträge'));const log=el('ul','ai-audit');details.append(log);panel.append(details);c.append(panel);updateAIStatus();
  }
  function renderMapSettings(c){
    const settings=state.bootstrap.settings||{},panel=el('section','panel settings-section');
    panel.append(el('h3','','Mod- und Kartenquellen direkt verbinden'),el('p','','Verbinde eine Quelle, um Minecraft-Mods und Karten direkt hier zu suchen. Ohne API-Zugang kannst du weiterhin die Webseite in ModHarbor öffnen und ihre Downloads übernehmen.'));
    const modio=el('div','api-connection');modio.append(el('h4','','mod.io'),tag(settings.modioConnected?'House Flipper 2 · Zugang geprüft':settings.modioKeyStored?'Erneut verbinden nötig':'Noch nicht verbunden',settings.modioConnected?'api':'outline'));
    const steps=el('ol','setup-steps');for(const step of ['„API-Zugang öffnen“ anklicken und bei mod.io anmelden.','Unter „API Access“ den „API Path“ und den „API Key“ kopieren.','Beide Angaben unten einfügen und „Prüfen & verbinden“ anklicken. House Flipper 2 wird automatisch zugeordnet.'])steps.append(el('li','',step));modio.append(steps);
    const base=textField('mod.io API-Pfad',settings.modioApiPath||'','https://u-12345.modapi.io/v1');base.input.maxLength=180;
    const key=textField('mod.io API-Schlüssel','',settings.modioKeyStored?'Gespeichert – zum Wiederverwenden leer lassen':'API Key von mod.io einfügen','password');key.input.maxLength=4000;
    modio.append(base.node,el('p','inline-note','Den vollständigen API Path übernehmen. Die Zahl im u-Pfad ist deine Benutzerkennung; eine Spiel-ID musst du nicht mehr suchen oder eingeben.'),key.node);
    function approval(parent,text){const label=el('label','inline-note'),box=el('input');box.type='checkbox';label.append(box,document.createTextNode(' '+text));parent.append(label);return box;}
    const openConditions=(label,id)=>btn(label,()=>run('legal.open',{id},{refresh:false,notice:false}),'text compact','external');
    modio.append(openConditions('Bedingungen','modioTerms'),openConditions('Datenschutz','modioPrivacy'),openConditions('API-Vertrag','modioApiTerms'));
    const modioConsent=approval(modio,'Ich habe den aktuellen mod.io-Bedingungen, der Datenschutzerklärung und den anwendbaren Plattformbedingungen zugestimmt.');
    const modioApproved=approval(modio,'Ich habe geprüft, dass mod.io die Suche und den Kartendownload mit diesem Zugang in ModHarbor erlaubt.');
    if(settings.modioKeyStored&&!settings.modioConnected)modio.append(el('p','inline-note','Dein Schlüssel bleibt gespeichert. Prüfe vor dem Verbinden die erlaubte Nutzung.'));
    if(settings.modioCheckedAt)modio.append(el('p','inline-note','Zuletzt erfolgreich geprüft: '+new Date(settings.modioCheckedAt).toLocaleString('de-DE')+'. Die nächste Suche prüft den aktuellen Zugriff erneut.'));
    const status=el('p','form-error');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    const connect=btn('Prüfen & verbinden',async()=>{
      if(!modioConsent.checked||!modioApproved.checked){status.textContent='Bitte zuerst die erlaubte Nutzung prüfen und bestätigen.';return;}
      const payload={confirmProviderUse:true,confirmModioConsent:true,modioApiPath:base.input.value.trim()};if(key.input.value.trim())payload.modioKey=key.input.value.trim();
      if(!settings.modioKeyStored&&!payload.modioKey){status.textContent='Bitte deinen API Key einfügen.';return;}
      connect.disabled=true;status.textContent='API-Zugang und House-Flipper-2-Katalog werden geprüft …';
      try{await api('settings.save',payload);key.input.value='';mapSearches.clear();await refreshData(false);render();toast('House Flipper 2 wurde erkannt. Der mod.io-Kartenkatalog ist verbunden.');}
      catch(e){status.textContent=e.message;}
      finally{connect.disabled=false;}
    },'primary compact','check');
    modio.append(btn('API-Zugang öffnen',()=>run('maps.apiHelp',{provider:'modio'},{refresh:false}),'text compact','external'),connect,status);
    if(settings.modioKeyStored)modio.append(btn('Zugang entfernen',async()=>{const r=await run('settings.save',{modioKey:''},{notice:false});if(r){mapSearches.clear();render();}},'text compact','trash'));
    panel.append(modio);
    const cf=el('div','api-connection');cf.id='curseforge-connection';
    const cfKey=textField('CurseForge API-Schlüssel','',settings.curseforgeKeyStored?'Gespeichert – zum Wiederverwenden leer lassen':'Eigenen API-Schlüssel einfügen','password');cfKey.input.maxLength=4000;
    cf.append(el('h4','','CurseForge'),tag(settings.curseforgeConnected?'Minecraft · Zugang geprüft':settings.curseforgeKeyStored?'Schlüssel gespeichert · Prüfung nötig':'Noch nicht verbunden',settings.curseforgeConnected?'api':'outline'),el('p','inline-note','Für Minecraft Java: Mods und Karten suchen und freigegebene Dateien direkt herunterladen. Eigenen CurseForge-API-Schlüssel einfügen und prüfen. Ein bereits gespeicherter Schlüssel kann mit leerem Feld erneut geprüft werden. Vom Autor gesperrte Direktdownloads bleiben im Browser.'),cfKey.node);
    cf.append(openConditions('API-Vertrag prüfen','curseforgeApiTerms'));
    const cfApproved=approval(cf,'CurseForge hat ModHarbor als Launcher einschließlich Downloads für diesen Schlüssel genehmigt. Bei Unklarheit bitte die Website verwenden.');
    const cfStatus=el('p','form-error');cfStatus.setAttribute('role','status');cfStatus.setAttribute('aria-live','polite');
    const cfConnect=btn('Prüfen & verbinden',async()=>{
      if(!cfApproved.checked){cfStatus.textContent='Bitte zuerst die Genehmigung für ModHarbor prüfen und bestätigen.';return;}
      const payload={confirmProviderUse:true,curseforgeCheck:true};if(cfKey.input.value.trim())payload.curseforgeKey=cfKey.input.value.trim();
      cfConnect.disabled=true;cfStatus.textContent='Minecraft-Zugang und Modkatalog werden geprüft …';
      try{const saved=await api('settings.save',payload);cfKey.input.value='';mapSearches.clear();discoveryCache.clear();state.searched=false;await refreshData(false);state.bootstrap.settings=saved;render();toast('CurseForge ist für Minecraft-Mods und Karten verbunden.');}
      catch(e){cfStatus.textContent=e.message;}
      finally{cfConnect.disabled=false;}
    },'primary compact','check');
    cf.append(btn('API-Zugang öffnen',()=>run('maps.apiHelp',{provider:'curseforge'},{refresh:false}),'text compact','external'),cfConnect,cfStatus);
    if(settings.curseforgeKeyStored)cf.append(btn('Zugang entfernen',async()=>{const r=await run('settings.save',{curseforgeKey:''},{notice:false});if(r){state.bootstrap.settings=r;mapSearches.clear();discoveryCache.clear();state.searched=false;render();}},'text compact','trash'));panel.append(cf);c.append(panel);
  }
  function renderLegal(c) {
    c.append(makeHeader('Quellen & Rechtliches', 'Bildnachweise, Anbieter und Lizenzhinweise an einem Ort.'));
    const grid = el('div', 'legal-grid');
    for (const source of state.bootstrap.legalSources || []) {
      const section = el('section', 'panel legal-section');
      section.append(el('h2', '', source.title), tag(source.status, 'outline'), el('p', '', source.text));
      const links = el('div', 'legal-links');
      for (const link of source.links || []) links.append(btn(link.label, () => run('legal.open', { id: link.id }, { refresh: false, notice: false }), 'text compact', 'external'));
      section.append(links); grid.append(section);
    }
    c.append(grid);
    c.append(el('p', 'inline-note', 'Externe Links öffnen sich in deinem Browser. Zugangsdaten und lokale Dateipfade werden hier nicht angezeigt.'));
  }
  function renderSettings(c) {
    c.append(makeHeader('Einstellungen', 'Plattform-Zugänge und Schutzfunktionen für euren privaten Testbetrieb.'));
    const settings = state.bootstrap.settings || {}; const grid = el('div', 'settings-grid');
    const main = el('section', 'panel settings-section'); main.append(el('h3', '', 'Nexus Mods verbinden'), el('p', '', 'Trage deinen eigenen persönlichen Nexus-API-Schlüssel ein. Er bleibt auf diesem Rechner und wird weder in Profilen noch an Freunde weitergegeben.'), tag(settings.nexusConnected ? 'Nexus-Zugang gespeichert' : 'Noch nicht verbunden', settings.nexusConnected ? 'good' : 'warn'));
    const key = textField('Persönlicher API-Schlüssel', '', settings.nexusConnected ? 'Gespeicherter Schlüssel wird nicht angezeigt' : 'Nexus API-Schlüssel einfügen', 'password'); key.input.maxLength = 4096; key.node.style.marginTop = '18px'; main.append(key.node);
    main.append(btn('Schlüssel speichern', async () => { if (!key.input.value.trim()) return toast('Bitte einen API-Schlüssel eingeben.', true); const r = await run('settings.save', { nexusKey: key.input.value.trim() }, { notice: false }); key.input.value = ''; if (r) { render(); toast('Nexus-Schlüssel lokal gespeichert.'); } }, 'primary', 'check'));
    if (settings.nexusConnected) main.append(btn('Verbindung entfernen', async () => { const r = await run('settings.save', { nexusKey: '' }, { notice: false }); if (r) { render(); toast('Gespeicherter Nexus-Schlüssel entfernt.'); } }, 'text compact', 'trash'));
    main.append(el('p','inline-note','Dein persönlicher Nexus-Schlüssel ermöglicht die Prüfung von Abhängigkeiten. Nach deiner Auswahl fragt ModHarbor bei Nexus an, ob ein Direktdownload erlaubt ist. Andernfalls bestätigst du den Download auf der Website. Ohne Schlüssel ist die Prüfung eingeschränkt.'));
    const right = el('section', 'panel settings-section'); right.append(el('h3', '', 'Dateiprüfung & Synchronisierung'));
    const scanRow = el('div', 'settings-line'); const scanText = el('div'); scanText.append(el('h4', '', 'Virenscan vor Installation verlangen'), el('p', '', 'Installation anhalten, wenn kein vollständiger Scan möglich ist.')); scanRow.append(scanText, toggle(settings.scanRequired !== false, '', async value => {
      if (!value && !(await ask('Installation ohne Virenscan erlauben?', 'Prüfsummen und Archivprüfungen bleiben aktiv. Wenn kein Virenscan verfügbar ist, könnten Dateien dann trotzdem installiert werden. Der Status bleibt ausdrücklich „nicht gescannt“.', 'Ohne Scan zulassen'))) { render(); return; }
      const r = await run('settings.save', { scanRequired: value }, { notice: false }); if (r) { render(); toast('Scan-Einstellung gespeichert.'); }
    }, false, 'Virenscan vor Installation verlangen'));
    const syncRow = el('div', 'settings-line'); const syncText = el('div'); syncText.append(el('h4', '', 'Profile von Freunden automatisch prüfen'), el('p', '', 'Veröffentlichte Änderungen regelmäßig prüfen, solange der Launcher läuft.')); syncRow.append(syncText, toggle(settings.autoSync !== false, '', async value => { const r = await run('settings.save', { autoSync: value }, { notice: false }); if (r) { render(); toast('Synchronisierungseinstellung gespeichert.'); } }, false, 'Profile von Freunden automatisch prüfen'));
    right.append(scanRow, syncRow, el('p', 'inline-note', 'Die Einstellung pro abonniertem Profil muss ebenfalls aktiviert sein. Laufende Spiele dürfen währenddessen nicht verändert werden.')); grid.append(main, right); c.append(grid);
    const installations = el('section', 'panel settings-section'); installations.append(sectionHeading('Spiele & Ordner', btn('Automatisch erkennen', detectGames, 'secondary compact', 'refresh'))); const gameGrid = el('div', 'installation-grid');
    for (const game of state.bootstrap.games.filter(g=>g.added!==false||g.detected)) {
      const card = el('div', 'installation-card'); card.append(el('h4', '', game.name), el('p', '', game.folder || 'Noch kein Spielordner verbunden'), btn('Ordner auswählen', async () => { const r = await run('game.chooseFolder', { gameId: game.id }, { notice: false }); if (r) { render(); toast('Spielordner gespeichert.'); } }, 'secondary compact', 'folder')); gameGrid.append(card);
    }
    installations.append(gameGrid); c.append(installations);
    renderMapSettings(c);
    renderAISettings(c);
    const about = el('section', 'panel'); about.append(el('h3', '', `Über ModHarbor ${state.bootstrap.version || '0.1.10'}`), el('p', '', 'Open-Source-Alpha für R.E.P.O., Minecraft Java, Fallout 4, Supermarket Together und House Flipper 2. Die verschiedenen Quellen bieten unterschiedliche Integrationsmöglichkeiten.'));
    const notes = el('ul', 'release-notes'); for (const note of ['Online-Freigaben nutzen eine integrierte verschlüsselte Verbindung. Beide Launcher müssen laufen; kein dauerhaft verfügbarer Cloud-Speicher.', 'Minecraft benötigt eine bereits eingerichtete Java-Instanz. Komplexe Fallout-Installer können manuelle Schritte erfordern.', 'Kompatibilitätsangaben beruhen auf verfügbaren Mod-Metadaten. Tatsächliches Zusammenspiel muss im Spiel geprüft werden.', 'Ein Virenscan oder passender Hash ist keine Garantie für schadsoftwarefreie Dateien.']) notes.append(el('li', '', note)); about.append(notes); c.append(about);
  }

  document.addEventListener('click', event => {
    const navigation = event.target.closest('.sidebar-bottom [data-view]'); if (navigation) go(navigation.dataset.view);
    const library = event.target.closest('.brand'); if (library) { event.preventDefault(); go('library'); }
    if(!event.target.closest('#page-tools')){const menu=$('.page-tools-menu');if(menu)menu.hidden=true;const trigger=$('#page-tools>button');if(trigger)trigger.setAttribute('aria-expanded','false');}
  });
  $('#refresh-button').addEventListener('click', async () => { try { await refreshData(); toast('Profile und Einstellungen aktualisiert.'); } catch (e) { toast(e.message, true); } });
  $('#modal').addEventListener('close',()=>{if(fomodOpening||$('#modal').open)return;fomodCleanup?.();fomodCleanup=null;fomodActive=null;setTimeout(drainFomod,0);});
  $('#modal').addEventListener('click', event => { if (event.target === $('#modal')) closeModal(); });
  window.addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && !$('#modal').open && !event.target.closest('input,textarea,[contenteditable]') && pageTargets().length) { event.preventDefault(); showPageFinder(); } });
  window.addEventListener('beforeunload', () => { if (unsubscribe) unsubscribe(); if (unsubscribeState) unsubscribeState(); clearInterval(onlineTimer); });
  async function init() {
    guide=new window.HarborGuide.Guide({document,context:()=>({view:state.view,gameId:state.gameId,tab:state.tab,games:state.bootstrap?.games||[],maps:state.bootstrap?.maps,modal:$('#modal').open?$('#modal h2')?.textContent:'',friendCodeEntered:!!$('#modal textarea[aria-label="Freundescode"]')?.value.trim()}),onEnabled:async enabled=>{const r=await run('settings.save',{guidedMode:enabled},{refresh:false,notice:false});if(r){state.bootstrap.settings={...state.bootstrap.settings,...r};guide.setEnabled(enabled);}}});
    $$('[data-icon]').forEach(n => n.innerHTML = icon(n.dataset.icon));
    if (!bridge) { $('#bridge-warning').hidden = false; render(); return; }
    try { if (bridge.onProgress) unsubscribe = bridge.onProgress(progress); if (bridge.onStateChanged) unsubscribeState = bridge.onStateChanged(requestLiveRefresh); await refreshData(); onlineTimer = setInterval(()=>{requestLiveRefresh();if(state.view==='diagnostics'&&state.diagnosticLive?.active)loadDiagnostics(true);}, 5000); }
    catch (error) { $('#bridge-warning').hidden = false; $('#bridge-warning').textContent = error.message || 'Die Anwendung konnte nicht initialisiert werden.'; render(); }
  }
  init();
})();
