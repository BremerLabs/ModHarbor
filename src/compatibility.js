'use strict';
const {dependencyMatches,numericVersion}=require('./dependencies');
function validateInstalled(profile){const active=(profile.mods||[]).filter(m=>m.enabled!==false);for(const mod of active)for(const dep of mod.dependencies||[]){if(!['required','incompatible'].includes(dep.type))continue;const candidates=active.filter(m=>dep.source==='ficsit'||m.source===dep.source&&(!dep.id||String(m.projectId)===String(dep.id)));const matched=candidates.find(m=>dependencyMatches(m,dep));if(dep.type==='required'&&!matched)throw new Error(`„${mod.name}“ benötigt eine andere oder zusätzlich aktive Version von „${dep.id||dep.versionId||'einer Zusatzmod'}“. Bitte zuerst die abhängige Mod anpassen.`);if(dep.type==='incompatible'&&matched)throw new Error(`„${mod.name}“ meldet eine Unverträglichkeit mit „${matched.name}“.`);}return true;}
// This checks only constraints that a replacement can violate. Missing forward
// dependencies may be installed by the resolver and do not make a release "no".
function candidateConflict(profile, item, version) {
  const active = (profile.mods || []).filter(mod => mod.enabled !== false);
  const sameProject = mod => mod.source === item.source && String(mod.projectId || mod.id) === String(item.id);
  const replaced = active.filter(sameProject);
  const candidate = { ...version, source: item.source, projectId: item.id, versionId: version.id };
  for (const mod of active.filter(mod => !sameProject(mod))) {
    for (const dep of mod.dependencies || []) {
      if (dep.source !== item.source) continue;
      const targetsProject = dep.id ? String(dep.id) === String(item.id)
        : !!dep.versionId && replaced.some(current => dependencyMatches(current, dep));
      if (dep.type === 'required' && targetsProject && !dependencyMatches(candidate, dep)) {
        const parts = numericVersion(dep.version);
        const rule = dep.version
          ? dep.source === 'thunderstore' && dep.versionRule === 'preferred' && parts
            ? `ab der Versionsreferenz ${dep.version} (gemeinsame Funktion nicht verifiziert)`
            : `genau ${dep.version}`
          : 'eine festgelegte Dateiversion';
        return `„${mod.name || mod.projectId}“ benötigt „${item.name || item.id}“ ${rule}. Die Version ${version.version || version.id} passt nicht zu dieser Vorgabe.`;
      }
      if (dep.type === 'incompatible' && dependencyMatches(candidate, dep)) {
        return `„${mod.name || mod.projectId}“ meldet eine Unverträglichkeit mit dieser Version von „${item.name || item.id}“.`;
      }
    }
  }
  return null;
}

function validatePlan(profile, plan) {
  const replaced = new Set(plan.map(step => `${step.item.source}:${step.item.id}`));
  const remaining = (profile.mods || []).filter(mod => !replaced.has(`${mod.source}:${mod.projectId || mod.id}`));
  const prepared = plan.map(({ item, version }) => ({ ...version, source: item.source,
    projectId: item.id, versionId: version.id, name: item.name, enabled: true }));
  return validateInstalled({ ...profile, mods: [...remaining, ...prepared] });
}
module.exports={validateInstalled,candidateConflict,validatePlan};
