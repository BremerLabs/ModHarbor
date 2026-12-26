'use strict';
const {LIMITS}=require('./safety');
const FALLOUT_LIMITS=Object.freeze({...LIMITS,download:1024**3,expanded:1536*1024**2,entry:768*1024**2,timeout:15*60*1000,checkedHighRatio:true});
const BEPINEX_LIMITS=Object.freeze({...LIMITS,entry:256*1024**2});
const SML_LIMITS=Object.freeze({...LIMITS,entry:384*1024**2,download:512*1024**2,expanded:1024**3,timeout:10*60*1000,checkedHighRatio:true});
const limitsFor=id=>id==='fallout4'?FALLOUT_LIMITS:id==='satisfactory'?SML_LIMITS:require('./games').adapterFor(id)==='bepinex'?BEPINEX_LIMITS:LIMITS;
const supported=(id,name)=>/\.zip$/i.test(name)||id==='satisfactory'&&/\.smod$/i.test(name)||id==='minecraft'&&/\.jar$/i.test(name)||id==='steam-613100'&&/\.rar$/i.test(name)||id==='fallout4'&&/\.(7z|rar)$/i.test(name);
async function entriesFor(file,gameId){
 const fs=require('node:fs/promises');
 if(gameId==='fallout4'&&/\.(rar|7z)$/i.test(file))return require('./sevenzip').entries(file,FALLOUT_LIMITS);
 const b=await fs.readFile(file);
 return /\.rar$/i.test(file)?require('./rar').rarEntries(b):require('./installer').validateZip(b,limitsFor(gameId),{caseSensitivePaths:gameId==='minecraft'&&/\.jar$/i.test(file)});
}
module.exports={limitsFor,supported,entriesFor,FALLOUT_LIMITS,BEPINEX_LIMITS};
