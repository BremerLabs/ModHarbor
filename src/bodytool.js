'use strict';
// Explicitly reviewed BodySlide program files, never a general executable path.
// No program is launched. A native user decision is required after archive scan.
const {safeArchivePath,sha256}=require('./safety');
const executable=/^(?:BodySlide(?: x64)?|OutfitStudio(?: x64)?)\.exe$/i;
const blocked=/\.(?:com|bat|cmd|ps1|psm1|vbs|vbe|jse|wsf|wsh|scr|msi|lnk|url|reg|hta|sys|asi|so|dylib|js|py|cs|jar)$/i;
const inert=/\.(?:xml|osp|osd|bsd|nif|tri|dds|png|jpg|jpeg|tga|bmp|ico|obj|mtl|txt|md|json|ini|cfg|xrc|ttf|otf|mo|po|pot|exr|hkx|pdb|glsl|frag|vert|geom|tesc|tese|fx|fsh|vsh|mesh|dat|bin|template)$/i;
function pe(bytes){if(bytes.length<128||bytes.toString('ascii',0,2)!=='MZ')return false;const off=bytes.readUInt32LE(0x3c);return off>=64&&off+26<=bytes.length&&bytes.toString('ascii',off,off+4)==='PE\0\0'&&[0x8664,0x14c].includes(bytes.readUInt16LE(off+4));}
function plan(entries){
 entries=entries.map(e=>({...e,relative:e.relative.replace(/^Data\//i,'')}));
 const hasProgram=entries.some(e=>/^Tools\/BodySlide\/[^/]+\.exe$/i.test(e.relative));if(!hasProgram)return null;
 const files=[],programs=[],seen=new Set();
 for(const e of entries){const rel=safeArchivePath(e.relative);if(!/^Tools\/BodySlide\//i.test(rel))throw Error('Werkzeugpaket enthält zusätzliche Ziele außerhalb von Tools/BodySlide. Keine automatische Werkzeugzuordnung.');
  const part=rel.slice('Tools/BodySlide/'.length),binary=/\.(?:exe|dll)$/i.test(part);
  if(blocked.test(part)||/\.exe$/i.test(part)&&(!executable.test(part)||part.includes('/'))||!binary&&!inert.test(part)&&part.toLowerCase()!=='lang/xrctext.cpp')throw Error('Nicht unterstützte Werkzeugdatei: „'+rel+'“.');
  const data=e.entry.getData();if(data.length!==e.entry.header.size)throw Error('Beschädigte Werkzeugdatei.');if(binary&&!pe(data))throw Error('Ungültige Windows-Programmdatei: „'+rel+'“.');
  const dest='Data/'+rel;if(seen.has(dest.toLowerCase()))throw Error('Doppelte Werkzeugziele.');seen.add(dest.toLowerCase());files.push({path:dest,data});if(binary)programs.push({path:dest,sha256:sha256(data),bytes:data.length});
 }
 if(programs.length>64)throw Error('Zu viele Werkzeugprogramme im Archiv.');if(!programs.some(p=>/\/BodySlide(?: x64)?\.exe$/i.test(p.path)))throw Error('BodySlide-Hauptprogramm fehlt im Werkzeugpaket.');
 return{files,programs};
}
module.exports={plan,pe};
