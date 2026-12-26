'use strict';

// ModHarbor treats ordinary Thunderstore references as preferred releases.
// They do not formally guarantee compatibility with other releases. Preferred
// numeric references accept equal/newer releases, including newer majors.
// Branch changes require a reviewed backup transaction in the application.
// Explicit pins (Modrinth version IDs, modpack rules, published profile IDs)
// remain exact. A successful match never changes the UI's unknown status.
function numericVersion(value) {
  if (typeof value !== 'string' || !/^\d{1,12}\.\d{1,12}\.\d{1,12}$/.test(value)) return null;
  const parts = value.split('.').map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}
function compareVersions(a, b) {
  const x = numericVersion(a), y = numericVersion(b);
  if (!x || !y) return a === b ? 0 : null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}
function versionMatches(candidate, dependency) {
  if (dependency.versionId && String(candidate.versionId || candidate.id) !== String(dependency.versionId)) return false;
  if (!dependency.version || candidate.version === dependency.version) return true;
  if (dependency.source !== 'thunderstore' || dependency.type !== 'required' || dependency.versionRule !== 'preferred' || dependency.versionId) return false;
  const actual = numericVersion(candidate.version), wanted = numericVersion(dependency.version);
  return !!actual && !!wanted && compareVersions(candidate.version, dependency.version) >= 0;
}
function dependencyMatches(candidate, dependency) {
  if(dependency.source==='ficsit'){
    const ref=candidate.satisfactory?.reference||(candidate.source==='ficsit'?candidate.projectId:null);
    return !!ref&&ref===dependency.id&&(!dependency.versionId||candidate.versionId===dependency.versionId)
      &&(!dependency.condition||require('./ficsit').satisfies(candidate.version,dependency.condition));
  }
  return candidate.source === dependency.source && (!dependency.id || String(candidate.projectId || candidate.id) === String(dependency.id)) && versionMatches(candidate, dependency);
}
function thunderVersionRule(pkg) {
  return (pkg.categories || []).some(c => /modpacks?/i.test(typeof c === 'string' ? c : c?.name || '')) ? 'exact' : 'preferred';
}
function refreshThunderDependencies(profile, packages) {
  const byId = new Map(packages.map(pkg => [pkg.full_name || `${pkg.owner}-${pkg.name}`, pkg]));
  return { ...profile, mods: (profile.mods || []).map(mod => {
    const pkg = mod.source === 'thunderstore' && byId.get(String(mod.projectId || mod.id));
    if (!pkg) return mod;
    return { ...mod, dependencies: (mod.dependencies || []).map(dep =>
      dep.source === 'thunderstore' && dep.type === 'required' && !dep.versionRule
        ? { ...dep, versionRule: thunderVersionRule(pkg) } : dep) };
  }) };
}
function dependencyNotices(profile, plan) {
  const records = new Map((profile.mods || []).filter(mod => mod.enabled !== false)
    .map(mod => [`${mod.source}:${mod.projectId || mod.id}`, mod]));
  for (const { item, version } of plan) records.set(`${item.source}:${item.id}`,
    { ...version, source: item.source, projectId: item.id, versionId: version.id, name: item.name });
  const notices = new Set();
  const affected = new Set(plan.map(entry => `${entry.item.source}:${entry.item.id}`));
  for (const owner of records.values()) for (const dep of owner.dependencies || []) {
    if (!affected.has(`${owner.source}:${owner.projectId || owner.id}`) && !affected.has(`${dep.source}:${dep.id}`)) continue;
    if (dep.type !== 'required' || dep.source !== 'thunderstore' || dep.versionRule !== 'preferred') continue;
    const actual = records.get(`${dep.source}:${dep.id}`), wanted = numericVersion(dep.version);
    const used = actual && numericVersion(actual.version);
    if (used && wanted && (used[0] !== wanted[0] || used[1] > wanted[1]) && versionMatches(actual, dep)) {
      notices.add(`„${String(owner.name || owner.projectId).replace(/_/g, ' ')}“ ${owner.version}: Verweis auf „${String(actual.name || dep.id).replace(/_/g, ' ')}“ ${dep.version}; verwendet wird ${actual.version}. Die gemeinsame Funktion ist nicht verifiziert.`);
    }
  }
  return [...notices];
}
function branchChanges(profile, plan) {
  return plan.flatMap(({ item, version }) => {
    if (item.source !== 'thunderstore') return [];
    const old = (profile.mods || []).find(mod => mod.source === item.source && String(mod.projectId || mod.id) === item.id);
    const from = old && numericVersion(old.version), to = numericVersion(version.version);
    return from && to && (from[0] !== to[0] || (from[0] === 0 && from[1] !== to[1]))
      ? [{ id: item.id, name: item.name, from: old.version, to: version.version }] : [];
  });
}
function retainExplicitConstraints(profile, item, version) {
  const old = (profile.mods || []).find(mod => mod.source === item.source && String(mod.projectId || mod.id) === item.id && String(mod.versionId) === String(version.id));
  if (!old) return version;
  const dependencies = [...(version.dependencies || [])];
  const key = dep => JSON.stringify([dep.source, dep.id, dep.type, dep.version, dep.versionId, dep.versionRule]);
  const seen = new Set(dependencies.map(key));
  for (const dep of old.dependencies || []) {
    if (dep.type !== 'incompatible' && !(dep.type === 'required' && (dep.versionId || dep.source !== 'thunderstore' || dep.versionRule !== 'preferred'))) continue;
    if (!seen.has(key(dep))) { dependencies.push({ ...dep }); seen.add(key(dep)); }
  }
  return { ...version, dependencies };
}
module.exports = { numericVersion, compareVersions, versionMatches, dependencyMatches, thunderVersionRule, refreshThunderDependencies, dependencyNotices, branchChanges, retainExplicitConstraints };
