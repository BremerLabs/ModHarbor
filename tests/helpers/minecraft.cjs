'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const main=path.resolve(__dirname,'../../main.js');
const req=require('node:module').createRequire(main);
async function setup({catalog=new (req('./src/catalog').Catalog)(),network={},gameVersion='26.4',loaderVersion='0.20.1'}={}){
 const dataDir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'test-mc-')),folder=path.join(dataDir,'test-instance');
 const profiles=new (req('./src/profiles').Profiles)(dataDir);profiles.cleanupLater=()=>{};
 const profile=await profiles.create({gameId:'minecraft',name:'Test',loader:'fabric',gameVersion});
 const configs=new (req('./src/configs').Configs)(profiles);
 const installer=new (req('./src/installer').Installer)({dataDir,...network});
 const groups=new (req('./src/groups').Groups)({profiles,configs,catalog,installer});
 const deployment=new (req('./src/deployment').Deployment)({dataDir,profiles});
 req('./src/games').registry.get('minecraft').folder=folder;
 const id='fabric-loader-'+loaderVersion+'-'+gameVersion;
 await fs.mkdir(path.join(folder,'versions',id),{recursive:true});
 await fs.writeFile(path.join(folder,'versions',id,id+'.json'),JSON.stringify({id,inheritsFrom:gameVersion}));
 await fs.writeFile(path.join(folder,'launcher_profiles.json'),JSON.stringify({profiles:{test:{name:'Fabric-Test',lastVersionId:id}}}));
 const launches=[];
 const electron={app:{on(){},requestSingleInstanceLock:()=>false,quit(){}},ipcMain:{handle(){},on(){}},
  shell:{openPath:async target=>{launches.push(target);return '';}}};
 const code=await fs.readFile(main,'utf8');
 const mount=new Function('require','__dirname','env',code+'\n;({profiles,groups,installer,catalog,dataDir,deployment,configs}=env);modRights={inspect:async()=>({})};idle=async()=>{};minecraftLauncherFor=async()=>({name:"Minecraft Launcher",target:"test-only",kind:"file"});return {handlers,history:()=>downloadHistory};');
 const api=mount(id=>id==='electron'?electron:req(id),path.dirname(main),{profiles,groups,installer,catalog,dataDir,deployment,configs});
 async function cleanup(){
   if(path.dirname(dataDir)!==require('node:os').tmpdir()||!/^test-mc-[a-zA-Z0-9_-]+$/.test(path.basename(dataDir))||(await fs.lstat(dataDir)).isSymbolicLink())throw Error('Unerwarteter Testpfad');
   const files=await fs.readdir(dataDir,{recursive:true,withFileTypes:true});
   if(files.some(f=>f.isSymbolicLink()))throw Error('Unerwarteter Link');
   await fs.rm(dataDir,{recursive:true,force:true,maxRetries:4});
 }
 return {call:(action,params={})=>api.handlers[action]({profileId:profile.id,...params}),api,profiles,profile,installer,catalog,folder,launches,cleanup};
}
module.exports={setup,req};
