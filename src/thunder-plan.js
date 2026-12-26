'use strict';
const { compareVersions, versionMatches, refreshThunderDependencies } = require('./dependencies');
const { validatePlan } = require('./compatibility');
const { dependencyConflict } = require('./conflicts');

async function resolveThunderPlan(catalog, { item, version, profile = {} }) {
  const packages = await catalog.thunderPackages(item.gameId);
  profile = refreshThunderDependencies(profile, packages.items);
  const installed = profile.mods || [];
  const cache = new Map();
  const root = { item, version };
  const rootId = item.id;
  async function details(id) {
    if (cache.has(id)) return cache.get(id);
    const pkg = packages.items.find(p => p.full_name === id || `${p.owner}-${p.name}` === id);
    if (!pkg) throw new Error(`Benötigte Zusatzmod ${id} wurde nicht gefunden.`);
    const depItem = catalog.thunderItem(pkg, item.gameId);
    const result = { item: depItem, versions: (await catalog.versions({ item: depItem, profile, checkProfile: false })).versions };
    cache.set(id, result); return result;
  }
  function conflict(id, requirements) {
    return dependencyConflict(id, requirements, { installed, packages: packages.items });
  }
  async function choose(id, directRequirements) {
    const requirements = [...directRequirements];
    // Preserve requirements of active installed dependants too. Otherwise an
    // upgrade could silently break a mod outside the newly traversed tree.
    for (const mod of installed.filter(m => m.enabled !== false)) {
      const replacement = mod.source === 'thunderstore' && selections.get(String(mod.projectId || mod.id));
      // Its selected replacement supplies its own requirements during this
      // round's walk. Keeping the old metadata too would reject valid upgrades.
      if (replacement && String(replacement.version.id) !== String(mod.versionId)) continue;
      for (const dep of mod.dependencies || []) if (dep.type === 'required' && dep.source === 'thunderstore' && dep.id === id) requirements.push({ ...dep, requestedBy: { id: mod.projectId || mod.id, name: mod.name, version: mod.version } });
    }
    if (id === rootId) {
      if (!requirements.every(d => versionMatches(version, d))) throw conflict(id, requirements);
      return root;
    }
    const data = await details(id);
    const suitable = candidate => requirements.every(d => versionMatches(candidate, d));
    const existing = installed.find(m => m.source === 'thunderstore' && String(m.projectId || m.id) === id);
    const knownExisting = existing && data.versions.find(v => String(v.id) === String(existing.versionId) || v.version === existing.version);
    // Disabled files must be returned in the plan so the main process can
    // enable them transactionally; they are never silently considered active.
    if (knownExisting && suitable(knownExisting)) return { item: data.item, version: knownExisting };
    const declared = new Set(requirements.map(d => d.version));
    const candidates = data.versions.filter(v => declared.has(v.version) && suitable(v));
    candidates.sort((a, b) => compareVersions(b.version, a.version) || 0);
    const selected = candidates[0];
    if (!selected) throw conflict(id, requirements);
    if (existing && existing.version !== selected.version) {
      const comparison = compareVersions(selected.version, existing.version);
      if (comparison === null || comparison < 0) throw new Error(`${data.item.name}: Installiert ist ${existing.version}, angefordert wird ${selected.version}. Die vorhandene Version wird nicht automatisch heruntergestuft. Bitte eine getrennte Profilkopie verwenden.`);
      // Application review/backup is required separately for branch changes.
    }
    return { item: data.item, version: selected };
  }

  let selections = new Map([[rootId, root]]);
  for (let round = 0; round < 100; round++) {
    const requests = new Map(), visited = new Set(), failures = [];
    async function walk(entry) {
      if (visited.has(entry.item.id)) return;
      visited.add(entry.item.id);
      if (visited.size > 100) throw new Error('Zu viele Mod-Abhängigkeiten. Installation wurde angehalten.');
      if (entry.version.compatible === 'no') {
        const details = entry.version.conflict;
        const error = new Error(details ? `Widersprüchliche Versionen für ${details.dependencyId} werden benötigt. ${details.summary}` : `${entry.item.name}: ${entry.version.reason}`);
        if (details) error.conflict = details;
        throw error;
      }
      for (const dep of entry.version.dependencies || []) {
        if (dep.type !== 'required') continue;
        if (dep.source !== 'thunderstore' || !dep.id) { failures.push(new Error('Eine benötigte Zusatzmod hat keine unterstützte Quelle oder Projektkennung.')); continue; }
        const list = requests.get(dep.id) || []; list.push({ ...dep, requestedBy: { id: entry.item.id, name: entry.item.name, version: entry.version.version } }); requests.set(dep.id, list);
        try { await walk(selections.get(dep.id) || await choose(dep.id, list)); }
        catch (error) { failures.push(error); }
      }
    }
    await walk(root);
    const next = new Map([[rootId, root]]);
    for (const [id, requirements] of requests) {
      try { next.set(id, await choose(id, requirements)); }
      catch (error) { failures.push(error); }
    }
    const stable = selections.size === next.size && [...next].every(([id, entry]) => selections.get(id)?.version.id === entry.version.id);
    selections = next;
    if (!stable) continue;
    if (failures.length) throw failures[0];
    const ordered = [], visiting = new Set(), done = new Set();
    function order(entry) {
      const id = entry.item.id;
      if (done.has(id)) return;
      if (visiting.has(id)) throw new Error('Zyklische Mod-Abhängigkeit erkannt. Installation wurde angehalten.');
      visiting.add(id);
      for (const dep of entry.version.dependencies || []) if (dep.type === 'required') {
        const selected = selections.get(dep.id);
        if (!selected || !versionMatches(selected.version, dep)) throw conflict(dep.id, [dep]);
        order(selected);
      }
      visiting.delete(id); done.add(id);
      const current = installed.find(m => m.source === 'thunderstore' && String(m.projectId || m.id) === id && String(m.versionId) === String(entry.version.id) && m.enabled !== false);
      if (!current) ordered.push(entry);
    }
    order(root);
    const replaced = new Set(ordered.map(entry => entry.item.id));
    const future = [...installed.filter(mod => mod.enabled !== false && !(mod.source === 'thunderstore' && replaced.has(String(mod.projectId || mod.id)))),
      ...ordered.map(entry => ({ ...entry.version, source: entry.item.source, projectId: entry.item.id, name: entry.item.name }))];
    for (const entry of ordered) {
      const requirements = future.flatMap(mod => (mod.dependencies || []).filter(dep => dep.type === 'required' && dep.source === 'thunderstore' && dep.id === entry.item.id)
        .map(dep => ({ ...dep, requestedBy: { id: mod.projectId || mod.id, name: mod.name, version: mod.version } })));
      if (requirements.some(dep => !versionMatches(entry.version, dep))) throw dependencyConflict(entry.item.id, requirements,
        { installed, packages: packages.items, selectedVersion: entry.version.version });
    }
    validatePlan(profile, ordered);
    return ordered;
  }
  throw new Error('Die Mod-Abhängigkeiten lassen sich nicht stabil auflösen. Installation wurde angehalten.');
}
module.exports = { resolveThunderPlan };
