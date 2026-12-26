'use strict';
(function(root){
 function assess(review,choices,{confirmed=false,excludedReviewed=false,startError='',allowUnverified=false}={}){
  const access=(review.issues||[]).filter(i=>i.kind==='access'),accessIds=new Set(access.map(i=>i.rowId)),accessMessages=new Set(access.map(i=>i.message));const blockers=[],rowState=new Map(),get=id=>choices instanceof Map?choices.get(id):choices?.[id];
  for(const row of review.rows||[]){const value=get(row.id);let message='';
   if(value==='keep'){
    if(!row.installed?.enabled)message=row.name+': Die vorhandene Mod ist nicht aktiv.';
    else if(row.allowedInstalledIds&&!row.allowedInstalledIds.includes(String(row.installed.versionId)))message=row.name+': Die installierte Datei erfüllt die Nexus-Dateivorgabe nicht.';
    else if(row.modern&&!accessIds.has(row.id)&&String(row.installed.versionId)!==row.inspectedVersion)message=row.name+': Voraussetzungen der vorhandenen Datei erneut prüfen.';
   }else if(!value)message=row.name+': Bitte eine Datei auswählen.';
   else{const file=row.versions?.find(v=>v.id===value);if(!file||!file.supported)message=row.name+': Eine unterstützte Datei auswählen.';else if(row.modern&&!accessIds.has(row.id)&&row.inspectedVersion!==value)message=row.name+': Weitere Voraussetzungen dieser Datei werden noch benötigt. Angaben aktualisieren.';}
   if(message){blockers.push({kind:'selection',rowId:row.id,message});rowState.set(row.id,message);}
  }
  for(const error of review.errors||[]){if(accessMessages.has(error))continue;const issue=review.issues?.find(i=>i.message===error);const blocker={kind:'source',rowId:issue?.rowId||'',message:error};if(issue?.kind==='selection')blockers.push(blocker);else blockers.unshift(blocker);if(issue?.rowId&&(!rowState.has(issue.rowId)||issue.kind!=='selection'))rowState.set(issue.rowId,(rowState.get(issue.rowId)?rowState.get(issue.rowId)+'\n':'')+error);}
  if(access.length&&!allowUnverified)blockers.unshift({kind:'source',code:'nexus-access',rowId:'',message:'Optionale automatische Prüfung mit Nexus-API-Schlüssel: Für '+access.length+' Mod'+(access.length===1?'':'s')+' fehlen dateibezogene Angaben. Alternativ im Browser ohne API fortfahren; deine Dateiauswahl ist gespeichert.'});
  if(startError)blockers.unshift({kind:'source',rowId:'',message:startError});
  if(!confirmed)blockers.push({kind:'consent',message:'Dateiauswahl und Voraussetzungen bestätigen.'});
  if(review.omitted?.length&&!excludedReviewed)blockers.push({kind:'excluded',message:'Ausgelassene Anforderungen gesondert bestätigen.'});
  return{ready:blockers.length===0,blockers,rowState,selectionCount:blockers.filter(b=>b.kind==='selection').length,accessCount:access.length,sourceCount:blockers.filter(b=>b.kind==='source').length,confirmationCount:blockers.filter(b=>b.kind==='consent'||b.kind==='excluded').length};
 }
 function needsRefresh(review,row,value){return value==='omit'||Boolean(row.modern&&(!(review.issues||[]).some(i=>i.kind==='access')||(review.issues||[]).some(i=>i.rowId===row.id&&i.kind==='selection')));}
 const api={assess,needsRefresh};if(typeof module==='object'&&module.exports)module.exports=api;else root.ModHarborRequirements=api;
})(typeof globalThis==='object'?globalThis:this);
