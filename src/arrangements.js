'use strict';
const {bindingFor}=require('./games');
const { compareVersions, dependencyMatches, versionMatches, refreshThunderDependencies, dependencyNotices, branchChanges, retainExplicitConstraints } = require('./dependencies');
const { validateInstalled } = require('./compatibility');
const { LIMITS } = require('./safety');

const DEFAULT_BOUNDS = Object.freeze({ maxStates: 20000, maxProjects: 100, timeoutMs: 8000 });
const identity = mod => `${mod.source}:${mod.projectId || mod.id}`;
const asRecord = entry => ({ ...entry.version, source: entry.item.source, projectId: entry.item.id,
  versionId: entry.version.id, name: entry.item.name, enabled: true });
const releaseSnapshot = entry => ({ item: { id: entry.item.id, source: entry.item.source, gameId: entry.item.gameId, name: entry.item.name },
  version: { id: entry.version.id, version: entry.version.version, dependencies: entry.version.dependencies || [],
    hashes: entry.version.hashes || {}, downloadUrl: entry.version.downloadUrl || '', fileName: entry.version.fileName || '', fileSize: entry.version.fileSize || 0, compatible: entry.version.compatible } });

// A metadata constraint search. It never downloads archives, edits profiles,
// removes a desired project, or promotes unknown runtime compatibility to yes.
async function findArrangement(catalog, { item, version, profile, bounds = {} }) {
  const limits = { ...DEFAULT_BOUNDS, ...bounds };
  if (item.source !== 'thunderstore' || !bindingFor(profile.gameId,'thunderstore')) return {
    status: 'unsupported', summary: 'Der automatische Versionsabgleich ist derzeit für Thunderstore verfügbar. Andere Quellen bleiben unverändert.', notes: [] };
  const data = await catalog.thunderPackages(profile.gameId);
  profile = refreshThunderDependencies(profile, data.items);
  const byId = new Map(data.items.map(pkg => [pkg.full_name || `${pkg.owner}-${pkg.name}`, pkg]));
  const installed = new Map((profile.mods || []).map(mod => [identity(mod), mod]));
  const fixed = (profile.mods || []).filter(mod => mod.enabled !== false && mod.source !== 'thunderstore');
  const desired = new Set((profile.mods || []).filter(mod => mod.enabled !== false && mod.source === 'thunderstore').map(mod => String(mod.projectId || mod.id)));
  desired.add(item.id);
  const domains = new Map();
  let states = 0, started = Date.now(), limited = false, lastReason = '', initialConflict;
  const withinTime = () => { if (Date.now() - started > limits.timeoutMs) limited = true; return !limited; };
  const tick = async () => {
    if (++states > limits.maxStates || Date.now() - started > limits.timeoutMs) { limited = true; return false; }
    if (states % 128 === 0) await new Promise(resolve => setImmediate(resolve));
    return true;
  };
  async function load(id) {
    if (!withinTime()) return null;
    if (domains.has(id)) return domains.get(id);
    if (domains.size >= limits.maxProjects) { limited = true; return null; }
    const pkg = byId.get(id), current = installed.get(`thunderstore:${id}`);
    if (!pkg) {
      if (!current) { lastReason = `Die benötigte Zusatzmod „${id}“ ist im Katalog nicht verfügbar.`; return null; }
      const entry = { item: { id, name: current.name, source: 'thunderstore', gameId: profile.gameId },
        version: { id: current.versionId, version: current.version, dependencies: current.dependencies || [], compatible: 'unknown', retainedOnly: true }, retained: true };
      domains.set(id, [entry]); return [entry];
    }
    const canonicalItem = catalog.thunderItem(pkg, profile.gameId);
    let versions = (await catalog.versions({ item: canonicalItem, profile, checkProfile: false })).versions
      .filter(v => v.compatible !== 'no' && (!v.fileSize || v.fileSize <= LIMITS.download))
      .map(v => retainExplicitConstraints(profile, canonicalItem, v));
    if (current && !versions.some(v => String(v.id) === String(current.versionId))) versions = [
      { id: current.versionId, version: current.version, dependencies: current.dependencies || [], compatible: 'unknown', retainedOnly: true }, ...versions];
    const entries = versions.map(v => ({ item: canonicalItem, version: v, retained: !!current && String(current.versionId) === String(v.id) }));
    entries.sort((a, b) => Number(b.retained) - Number(a.retained));
    domains.set(id, entries); return entries;
  }
  const rootDomain = await load(item.id);
  if (!rootDomain) return { status: limited ? 'limited' : 'none', summary: lastReason || 'Der Katalog konnte nicht vollständig geprüft werden.', notes: [], stats: { states, limits } };
  const at = rootDomain.findIndex(entry => String(entry.version.id) === String(version.id));
  if (at < 0) return { status: 'none', summary: 'Die angeforderte Version ist bei der Quelle nicht mehr verfügbar.', notes: [] };
  // Preserve the user's requested release first. Older releases of this same
  // project may be proposed, but never an unrequested newer root release.
  const requested = rootDomain[at];
  const apiOrder = (byId.get(item.id)?.versions || []).map(v => v.full_name || `${item.id}-${v.version_number}`);
  const requestedAt = apiOrder.indexOf(String(version.id));
  const roots = [requested, ...rootDomain.filter(entry => entry !== requested && !entry.version.retainedOnly
    && (compareVersions(entry.version.version, version.version) !== null
      ? compareVersions(entry.version.version, version.version) < 0
      : apiOrder.indexOf(String(entry.version.id)) > requestedAt))];
  try { await catalog.resolveInstallPlan({ item: requested.item, version: requested.version, profile }); }
  catch (error) { initialConflict = error.conflict; lastReason = error.message; }
  for (const id of desired) if (!(await load(id))) return { status: limited ? 'limited' : 'none', summary: lastReason || 'Die Auswahl konnte nicht vollständig geprüft werden.', conflicts: initialConflict ? [initialConflict] : [], notes: [], stats: { states, limits } };

  function constraints(assignment) {
    const required = new Map(), excluded = new Map();
    for (const owner of [...fixed, ...[...assignment.values()].map(asRecord)]) for (const dep of owner.dependencies || []) {
      if (dep.source !== 'thunderstore' || !dep.id || !['required', 'incompatible'].includes(dep.type)) continue;
      const map = dep.type === 'required' ? required : excluded;
      const list = map.get(dep.id) || []; list.push(dep); map.set(dep.id, list);
    }
    return { required, excluded };
  }
  function fitsForward(entry, assignment, options) {
    const record = asRecord(entry);
    for (const dep of entry.version.dependencies || []) {
      if (!['required', 'incompatible'].includes(dep.type)) continue;
      if (dep.source !== 'thunderstore') {
        const found = fixed.some(mod => dependencyMatches(mod, dep));
        if ((dep.type === 'required' && !found) || (dep.type === 'incompatible' && found)) return false;
        continue;
      }
      if (!dep.id) return false;
      const selected = dep.id === entry.item.id ? entry : assignment.get(dep.id);
      if (selected) {
        const match = dependencyMatches(dep.id === entry.item.id ? record : asRecord(selected), dep);
        if ((dep.type === 'required' && !match) || (dep.type === 'incompatible' && match)) return false;
      } else if (options.has(dep.id)) {
        const candidates = options.get(dep.id);
        if (!candidates.some(candidate => dep.type === 'required' ? versionMatches(candidate.version, dep) : !versionMatches(candidate.version, dep))) return false;
      }
    }
    return true;
  }
  function orderedSolution(assignment) {
    const ordered = [], visiting = new Set(), done = new Set();
    function visit(id) {
      if (done.has(id)) return;
      if (visiting.has(id)) throw new Error('Zyklische Abhängigkeiten werden nicht automatisch installiert.');
      visiting.add(id);
      const entry = assignment.get(id);
      for (const dep of entry.version.dependencies || []) if (dep.type === 'required' && dep.source === 'thunderstore') visit(dep.id);
      visiting.delete(id); done.add(id); ordered.push(entry);
    }
    for (const id of assignment.keys()) visit(id);
    validateInstalled({ ...profile, mods: [...fixed, ...ordered.map(asRecord)] });
    return ordered;
  }
  async function search(assignment) {
    if (!(await tick())) return null;
    const { required, excluded } = constraints(assignment);
    const needed = new Set([...desired, ...required.keys()]);
    for (const id of needed) if (!(await load(id))) return null;
    const options = new Map();
    for (const id of needed) {
      const all = assignment.has(id) ? [assignment.get(id)] : domains.get(id);
      const matches = all.filter(entry => withinTime() && (required.get(id) || []).every(dep => versionMatches(entry.version, dep))
        && (excluded.get(id) || []).every(dep => !versionMatches(entry.version, dep)));
      if (!matches.length) return null;
      options.set(id, matches);
    }
    let changed;
    do {
      changed = false;
      for (const [id, choices] of options) {
        const feasible = choices.filter(entry => withinTime() && fitsForward(entry, assignment, options));
        if (!feasible.length) return null;
        if (feasible.length !== choices.length) { options.set(id, feasible); changed = true; }
      }
    } while (changed);
    const remaining = [...needed].filter(id => !assignment.has(id));
    if (!remaining.length) {
      try { return orderedSolution(assignment); } catch (error) { lastReason = error.message; return null; }
    }
    remaining.sort((a, b) => options.get(a).length - options.get(b).length);
    const next = remaining[0];
    for (const entry of options.get(next)) {
      const branch = new Map(assignment); branch.set(next, entry);
      const result = await search(branch);
      if (result || limited) return result;
    }
    return null;
  }
  let selected;
  for (const root of roots) {
    selected = await search(new Map([[item.id, root]]));
    if (selected || limited) break;
  }
  const stats = { states, elapsedMs: Date.now() - started, projects: domains.size, limits };
  const notes = ['Die Prüfung verwendet Katalogangaben und Versionsregeln. Die gemeinsame Funktion im Spiel ist nicht verifiziert.',
    'Alle bisher aktiven Mods bleiben Teil der Auswahl. Spielversion und Loader werden nicht geändert.',
    'Bereits installierte, inzwischen nicht mehr angebotene Ausgaben bleiben gegebenenfalls erhalten. Fehlende Veröffentlichungen können nicht neu heruntergeladen oder vollständig geprüft werden.'];
  if (fixed.length) notes.push('Mods aus anderen Quellen bleiben auf ihrer vorhandenen Version; unbekannte Abhängigkeiten können nicht vollständig geprüft werden.');
  if (data.stale) notes.push('Die Vorschau verwendet zwischengespeicherte Katalogdaten. Vor dem Anwenden ist eine aktuelle Abfrage erforderlich.');
  if (!selected) return { status: limited ? 'limited' : 'none',
    summary: limited ? 'Die Suche hat ihre Zeit- oder Umfangsgrenze erreicht. Eine passende Kombination ist damit nicht ausgeschlossen.'
      : 'Für alle gewünschten Mods wurde nach den verfügbaren Versionsangaben und aktuellen Regeln keine gemeinsame Kombination gefunden. Ein Downgrade kann diesen Konflikt damit nicht auflösen.',
    conflicts: initialConflict ? [initialConflict] : [], detail: lastReason, notes, stats };
  const changes = [], plan = [];
  for (const entry of selected) {
    const old = installed.get(`thunderstore:${entry.item.id}`), same = old && String(old.versionId) === String(entry.version.id);
    if (same && old.enabled !== false) continue;
    const comparison = old ? compareVersions(entry.version.version, old.version) : null;
    changes.push({ id: entry.item.id, name: entry.item.name, from: old?.version || '', to: entry.version.version,
      kind: !old ? 'install' : same ? 'enable' : comparison === null ? 'change' : comparison < 0 ? 'downgrade' : 'upgrade',
      enabledBefore: old?.enabled !== false, enabledAfter: true });
    plan.push(entry);
  }
  return { status: 'ready', summary: changes.length ? 'Eine gemeinsame Kombination wurde nach den vorhandenen Versionsregeln gefunden.' : 'Die Auswahl benötigt keine Versionsänderung.',
    changes, notes: [...notes, ...dependencyNotices(profile, plan)], branchChanges: branchChanges(profile, plan), stats, conflicts: initialConflict ? [initialConflict] : [], plan,
    selected, requested: { id: requested.item.id, versionId: requested.version.id, version: requested.version.version },
    preserved: (profile.mods || []).filter(mod => mod.enabled !== false && !changes.some(change => mod.source === 'thunderstore' && change.id === String(mod.projectId || mod.id))).length };
}

module.exports = { findArrangement, releaseSnapshot, DEFAULT_BOUNDS };
