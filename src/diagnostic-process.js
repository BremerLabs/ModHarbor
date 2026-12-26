'use strict';
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const win=require('node:path').win32;
const run=promisify(execFile);

// Neither the game directory nor the executable is interpolated into a command.
// Only the Minecraft probe requests command lines, and only for this session's JVMs.
const script=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$session=[Diagnostics.Process]::GetCurrentProcess().SessionId
$filter='SessionId='+[string]$session
$properties=@('Name','ProcessId','CreationDate','ExecutablePath')
$minecraft=$env:MODHARBOR_QUERY_NAME -eq ':java'
if ($minecraft) {
  $filter+=" AND (Name='java.exe' OR Name='javaw.exe')"
  $properties+='CommandLine'
}
$rows=@(Get-CimInstance -ClassName Win32_Process -Filter $filter -Property $properties -OperationTimeoutSec 3 |
  Where-Object { $minecraft -or $_.Name -eq $env:MODHARBOR_QUERY_NAME } |
  ForEach-Object {
    $start=if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString('o') }
    [pscustomobject]@{name=$_.Name;pid=$_.ProcessId;startedAt=$start;exe=$_.ExecutablePath;args=if ($minecraft) {$_.CommandLine}}
  })
ConvertTo-Json -InputObject $rows -Compress
`;
const unknown=status=>({status,pid:null,startedAt:null});
function canonical(file){
  if(typeof file!=='string'||!/^[a-z]:[\\/]/i.test(file)||/[\0\r\n"]/.test(file))return null;
  return win.normalize(file).replace(/[\\]+$/,'').toLowerCase();
}

// Windows argument quoting, including backslashes preceding closing quotes.
function words(line){
  if(typeof line!=='string'||!line||line.length>32768)return null;
  const out=[];let word='',quoted=false;
  for(let i=0;i<line.length;){
    if(!quoted&&/\s/.test(line[i])){if(word)out.push(word);word='';i++;continue;}
    let n=0;
    while(line[i]==='\\'){i++;n++;}
    if(line[i]==='"'){
      word+='\\'.repeat(Math.floor(n/2));
      if(n%2)word+='"';else quoted=!quoted;
      i++;
    }else{
      word+='\\'.repeat(n);
      if(!n)word+=line[i++];
    }
  }
  if(quoted)return null;
  if(word)out.push(word);
  return out;
}
const clients=new Set(['net.minecraft.client.main.Main','net.fabricmc.loader.impl.launch.knot.KnotClient',
  'net.fabricmc.loader.launch.knot.KnotClient','org.quiltmc.loader.impl.launch.knot.KnotClient',
  'net.minecraft.launchwrapper.Launch','net.minecraftforge.bootstrap.ForgeBootstrap',
  'cpw.mods.bootstraplauncher.BootstrapLauncher','cpw.mods.modlauncher.Launcher',
  'net.neoforged.bootstraplauncher.BootstrapLauncher']);
const withValue=new Set(['-cp','-classpath','--class-path','--module-path','-p','--upgrade-module-path',
  '--add-modules','--add-exports','--add-opens','--add-reads','--limit-modules','--patch-module','--enable-native-access']);
function javaInstance(command,folder){
  const args=words(command);
  if(!args||args.length<2)return null;
  let pos=1;
  for(;pos<args.length;pos++){
    const arg=args[pos];
    if(withValue.has(arg)){pos++;continue;}
    if(arg==='-jar'||arg==='-m'||arg==='--module')return null;
    if(arg[0]!=='-')break;
  }
  if(!clients.has(args[pos]))return /^(?:@|org\.prismlauncher\.|org\.multimc\.)/.test(args[pos])?null:false;
  const dirs=[];
  let target='';
  for(let i=pos+1;i<args.length;i++){
    const arg=args[i];
    if(arg==='--gameDir')dirs.push(canonical(args[++i]));
    else if(arg.startsWith('--gameDir='))dirs.push(canonical(arg.slice(10)));
    else if(arg==='--launchTarget')target=args[++i]||'';
    else if(arg.startsWith('--launchTarget='))target=arg.slice(15);
  }
  if(/server/i.test(target))return false;
  if(!/KnotClient$|^net\.minecraft\.client\.main\.Main$/.test(args[pos])&&!/client/i.test(target)&&
      !(args[pos]==='net.minecraft.launchwrapper.Launch'&&args.includes('--assetIndex')))return null;
  if(dirs.length!==1||!dirs[0])return null;
  return dirs[0]===folder;
}
async function probeProcess(game,{platform=process.platform,execute=run}={}){
  if(game?.id==='satisfactory'){
    const info=await require('./satisfactory-game').inspectGame(game.folder).catch(()=>null);
    if(!info)return unknown('unknown');
    game={...game,folder:info.processFolder,executable:info.processName};
  }
  const folder=canonical(game?.folder),mc=game?.id==='minecraft',exe=game?.executable;
  if(platform!=='win32'||!folder||(!mc&&(typeof exe!=='string'||!/^[^<>:"/\\|?*\x00-\x1f]+\.exe$/i.test(exe))))return unknown('unknown');
  try{
    const binary=win.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    const {stdout}=await execute(binary,['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{
      windowsHide:true,shell:false,timeout:6500,maxBuffer:1024*1024,encoding:'utf8',
      env:{...process.env,MODHARBOR_QUERY_NAME:mc?':java':exe}
    });
    const rows=JSON.parse(stdout.replace(/^\uFEFF/,''));
    if(!Array.isArray(rows))return unknown('unknown');
    const matches=[];let uncertain=false;
    for(const row of rows){
      if(typeof row?.name!=='string')return unknown('unknown');
      if(mc?!/^javaw?\.exe$/i.test(row.name):row.name.toLowerCase()!==exe.toLowerCase())continue;
      const actual=canonical(row.exe);
      const match=mc?javaInstance(row.args,folder):actual===null?null:actual===canonical(win.join(game.folder,exe));
      if(match===false)continue;
      if(match!==true||!Number.isSafeInteger(row.pid)||row.pid<1||typeof row.startedAt!=='string'||!Number.isFinite(Date.parse(row.startedAt))){
        uncertain=true;continue;
      }
      matches.push({status:'running',pid:row.pid,startedAt:new Date(row.startedAt).toISOString()});
    }
    if(matches.length>1)return unknown('ambiguous');
    return matches[0]||unknown(uncertain?'unknown':'stopped');
  }catch{
    // Child process errors can contain private paths or Java arguments.
    return unknown('unknown');
  }
}
module.exports={probeProcess};
