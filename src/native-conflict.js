'use strict';

const {validateInstalled}=require('./compatibility');

// The caller works on a disposable profile clone. A rejected or failed import
// discards that clone; the original profile is committed only after validation.
async function importWithNativeConflictReview({installer,profiles,profile,filePath,fileName,metadata,review}){
 const reviewed=new Set();
 for(;;){
  const current=await profiles.get(profile.id);
  try{return await installer.importArchive({profile:current,filePath,fileName,metadata});}
  catch(error){
   if(error.code!=='NATIVE_FILE_CONFLICT')throw error;
   const owner=current.mods.find(m=>m.id===error.ownerId&&m.enabled!==false);
   if(!owner||reviewed.has(owner.id))throw error;
   // Do not offer a switch that would break a declared dependency.
   validateInstalled({...current,mods:current.mods.map(m=>m.id===owner.id?{...m,enabled:false}:m)});
   const accepted=await review({owner,conflict:error,profile:current});
   if(accepted!==true){const cancelled=new Error('Der DLL-Konflikt wurde nicht geändert. Beide Mods bleiben unverändert.');cancelled.code='NATIVE_CONFLICT_CANCELLED';throw cancelled;}
   const disabled=await installer.toggle({profile:current,mod:owner,enabled:false});
   await profiles.update(current.id,{mods:current.mods.map(m=>m.id===owner.id?disabled:m)});
   reviewed.add(owner.id);
  }
 }
}

module.exports={importWithNativeConflictReview};
