'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('harbor',Object.freeze({
 invoke:(action,payload={})=>ipcRenderer.invoke('harbor:invoke',action,payload),
 onProgress:callback=>{if(typeof callback!=='function')return()=>{};const fn=(_event,value)=>callback(value);ipcRenderer.on('harbor:progress',fn);return()=>ipcRenderer.removeListener('harbor:progress',fn);},
 onStateChanged:callback=>{if(typeof callback!=='function')return()=>{};const fn=(_event,value)=>{if(Number.isSafeInteger(value?.revision)&&value.revision>0)callback({revision:value.revision});};ipcRenderer.on('harbor:stateChanged',fn);return()=>ipcRenderer.removeListener('harbor:stateChanged',fn);}
}));
