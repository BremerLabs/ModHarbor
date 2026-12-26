'use strict';

function dependencyConflict(id, requirements, { installed = [], packages = [], selectedVersion = '' } = {}) {
  const pkg = packages.find(p => (p.full_name || `${p.owner}-${p.name}`) === id);
  const name = (pkg?.name || id).replace(/_/g, ' ');
  const current = installed.find(mod => mod.source === 'thunderstore' && String(mod.projectId || mod.id) === id);
  const seen = new Set(), owners = [];
  for (const dep of requirements) {
    const owner = dep.requestedBy || {};
    const row = { modId: owner.id || '', name: (owner.name || 'Eine weitere Mod').replace(/_/g, ' '),
      version: owner.version || '', reference: dep.version || dep.versionId || 'ohne Versionsangabe',
      exact: dep.versionRule !== 'preferred' || !!dep.versionId };
    const key = JSON.stringify(row);
    if (!seen.has(key)) { seen.add(key); owners.push(row); }
  }
  const text = owners.map(owner => `„${owner.name}“${owner.version ? ` ${owner.version}` : ''} verweist auf ${name} ${owner.reference}${owner.exact ? ' (exakt)' : ''}`).join('; ');
  const summary = `${name}: ${text || 'Die Versionsvorgaben widersprechen sich'}.${selectedVersion ? ` Gewählte Ausgabe: ${selectedVersion}.` : ''} ModHarbor kann diese Vorgaben nach den aktuellen Auflösungsregeln nicht gemeinsam erfüllen. Das bestätigt keine tatsächliche Unverträglichkeit im Spiel.`;
  const error = new Error(`Widersprüchliche Versionen für ${id} werden benötigt. ${summary}`);
  error.conflict = { dependencyId: id, dependency: name, installedVersion: current?.version || '', selectedVersion, requirements: owners,
    summary, basis: 'Versionsangaben und Auflösungsregeln; Laufzeitkompatibilität nicht verifiziert.' };
  return error;
}

module.exports = { dependencyConflict };
