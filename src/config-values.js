(function(root,factory){'use strict';const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.HarborConfigValues=Object.freeze(api);})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
// Pure parser and value-only editor shared by the renderer and main process.
// All constraints come from the original file, never from translated prose.
const NUMBER=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const INTEGER=/^[+-]?\d+$/;
const INT_TYPES=new Map([['byte',['0','255']],['sbyte',['-128','127']],['int16',['-32768','32767']],['uint16',['0','65535']],['int32',['-2147483648','2147483647']],['uint32',['0','4294967295']],['int64',['-9223372036854775808','9223372036854775807']],['uint64',['0','18446744073709551615']]]);
function checkText(text){if(typeof text!=='string'||text.length>1024*1024||text.includes('\0'))throw new Error('Ungültiger Konfigurationstext.');}
function syntaxFor(text,format){return format==='bepinex'||(/^\s*##\s*(?:Settings file was created by plugin|Plugin GUID:)/m.test(text)||/^\s*#\s*Setting type\s*:/m.test(text))&&format!=='json'?'bepinex':format||'ini';}
function assignment(line,syntax){
 let offset=0;while(offset<line.length&&/[\s\uFEFF]/.test(line[offset]))offset++;
 if(!line.slice(offset)||/^[#;!\[]/.test(line.slice(offset)))return null;
 let key,separator;
 if(syntax!=='bepinex'&&/^["']/.test(line.slice(offset))){const quote=line[offset];let end=offset+1,escaped=false;for(;end<line.length;end++){if(line[end]===quote&&!escaped)break;escaped=line[end]==='\\'&&!escaped;}if(end===line.length)return null;const raw=line.slice(offset,end+1);try{key=quote==='"'?JSON.parse(raw):raw.slice(1,-1);}catch{return null;}separator=end+1;while(/\s/.test(line[separator]||'')&&separator<line.length)separator++;if(line[separator]!=='=')return null;}
 else {separator=line.indexOf('=',offset);if(separator<0)return null;key=line.slice(offset,separator).trim();if(!key||/[\[\]]/.test(key))return null;}
 let start=separator+1;while(start<line.length&&/[ \t]/.test(line[start]))start++;
 let end=line.length;while(end>start&&/[ \t\r]/.test(line[end-1]))end--;
 return{key,start,end,raw:line.slice(start,end),suffix:line.slice(end)};
}
function decodeBep(text){
 // BepInEx leaves ordinary single-backslash Windows drive paths untouched.
 if(/^"?\w:\\(?!\\)(?!.+\\\\)/.test(text))return text;
 return text.replace(/\\([\\"'0abfnrtv])/g,(_m,c)=>({'\\':'\\','"':'"',"'":"'",'0':'\0',a:'\x07',b:'\b',f:'\f',n:'\n',r:'\r',t:'\t',v:'\v'}[c]));
}
function encodeBep(text){return text.replace(/[\\"'\0\x07\b\f\n\r\t\v]/g,c=>({'\\':'\\\\','"':'\\"',"'":"\\'",'\0':'\\0','\x07':'\\a','\b':'\\b','\f':'\\f','\n':'\\n','\r':'\\r','\t':'\\t','\v':'\\v'}[c]));}
function literal(raw,declared='',syntax='ini'){
 const type=declared.toLowerCase();
 if(syntax==='bepinex'&&type==='string')return{value:decodeBep(raw),type:'string',quoted:false};
 if(type==='string')return{value:raw,type:'string',quoted:false};
 if(syntax!=='bepinex'&&(raw[0]==='"'||raw[0]==="'")){
  const quote=raw[0];let end=-1,escaped=false;
  for(let i=1;i<raw.length;i++){if(raw[i]===quote&&!escaped){end=i;break;}if(quote==='"'&&raw[i]==='\\'&&!escaped)escaped=true;else escaped=false;}
  if(end<0)return null;const after=raw.slice(end+1);if(after&&!/^\s*(?:[;#].*)?$/.test(after))return null;
  try{return{value:quote==='"'?JSON.parse(raw.slice(0,end+1)):raw.slice(1,end),type:'string',quoted:true,quote,suffix:after,consumed:end+1,comment:after.trim()};}catch{return null;}
 }
 let value=raw,comment='',suffix='';
 if(syntax!=='bepinex'){const c=raw.match(/^(.*?)(\s+[;#].*)$/);if(c){value=c[1];suffix=c[2];comment=suffix.trim();}}
 if(/^(true|false)$/i.test(value)&&(type===''||type==='boolean'||type==='bool'))return{type:'boolean',value:value.toLowerCase()==='true',quoted:false,comment,suffix};
 if(INT_TYPES.has(type)&&!INTEGER.test(value))return{type:'string',value,quoted:false,comment,suffix};
 if(NUMBER.test(value)&&Number.isFinite(Number(value))&&(!INTEGER.test(value)||Number.isSafeInteger(Number(value)))&&type!=='boolean'&&type!=='bool')return{type:'number',value:Number(value),quoted:false,comment,suffix};
 if(syntax!=='bepinex'&&/[\[{]/.test(value))return null;
 return{type:'string',value,quoted:false,comment,suffix};
}
function listValues(raw){
 const values=[];let value='',quote='',escaped=false;
 for(const ch of raw){if(quote){value+=ch;if(ch===quote&&!escaped)quote='';escaped=ch==='\\'&&!escaped;continue;}if((ch==='"'||ch==="'")&&!value.trim()){quote=ch;value+=ch;}else if(ch===','){values.push(value.trim());value='';}else value+=ch;}
 if(quote)return null;values.push(value.trim());if(!values.length||values.length>200||values.some(x=>!x))return null;
 return values.map(v=>{if(v.startsWith('"')&&v.endsWith('"')){try{return JSON.parse(v);}catch{return v;}}return v.startsWith("'")&&v.endsWith("'")?v.slice(1,-1):v;});
}
function metadata(comments,syntax){
 const result={},description=[],warnings=[];
 for(const line of comments){const body=line.replace(/^\s*(?:#+|;+|!|\/\/)\s?/,'');let m;
  if((m=body.match(/^Setting type:\s*(.{1,120})\s*$/i)))result.settingType=m[1].trim();
  else if((m=body.match(/^Default value:\s?(.*)$/i)))result.defaultRaw=m[1];
  else if((m=body.match(/^Acceptable value range:\s*From\s+(.+?)\s+to\s+(.+)$/i))){const a=m[1].trim(),b=m[2].trim();if(NUMBER.test(a)&&NUMBER.test(b)&&Number.isFinite(Number(a))&&Number.isFinite(Number(b))&&(INTEGER.test(a)&&INTEGER.test(b)?BigInt(a)<=BigInt(b):Number(a)<=Number(b)))result.range={min:Number(a),max:Number(b),minRaw:a,maxRaw:b};else warnings.push('Der deklarierte Wertebereich kann nicht eindeutig gelesen werden.');}
  else if(/^Acceptable value range:/i.test(body))warnings.push('Der deklarierte Wertebereich kann nicht eindeutig gelesen werden.');
  else if((m=body.match(/^Acceptable values:\s*(.*)$/i))){const values=listValues(m[1]);if(values){result.acceptableValues=values;result.acceptableValuesRaw=m[1];}else warnings.push('Die Auswahlliste kann nicht eindeutig gelesen werden.');}
  else if(/^Multiple values can be set at the same time by separating them with\s*,/i.test(body))result.multipleValues=true;
  else description.push(body);
 }
 if(description.some(x=>x.trim()))result.description=description.join('\n').trim();
 if(Object.hasOwn(result,'defaultRaw')){const parsed=literal(result.defaultRaw,result.settingType,syntax);if(parsed)result.defaultValue=parsed.value;}
 if(result.acceptableValues){result.multipleValues=!!result.multipleValues;const stringList=(result.settingType||'').toLowerCase()==='string';if(stringList){result.ambiguousValues=true;warnings.push('Die Grenzen einzelner String-Auswahlwerte sind im Kommentar nicht eindeutig. Der Originaltext bleibt maßgeblich.');}else if(typeof result.defaultValue==='string'&&!result.multipleValues&&!result.acceptableValues.some(v=>v.toLowerCase()===result.defaultValue.toLowerCase())){warnings.push('Der Standardwert passt nicht eindeutig zur deklarierten Auswahlliste.');result.ambiguousValues=true;}}
 if(warnings.length)result.metadataWarnings=warnings;return result;
}
function parseConfig(text,{format='ini'}={}){
 checkText(text);const syntax=syntaxFor(text,format),fields=[];let section='',comments=[],multiline='',continuation=false;
 const lines=text.split('\n');
 for(let index=0;index<lines.length;index++){
  const line=lines[index].replace(/\r$/,''),trim=line.replace(/^\uFEFF/,'').trim();
  if(multiline){if(line.includes(multiline))multiline='';comments=[];continue;}
  if(continuation){continuation=/\\(?:\\\\)*$/.test(line);comments=[];continue;}
  if(syntax==='properties'&&/\\(?:\\\\)*$/.test(line)){continuation=true;comments=[];continue;}
  if(/^(?:#|;|!|\/\/)/.test(trim)){comments.push(line);continue;}
  if(!trim){comments=[];continue;}
  const sec=trim.match(/^\[([^\]]+)\]\s*(?:[;#].*)?$/);if(sec){section=sec[1];comments=[];continue;}
  const a=assignment(line,syntax);if(!a){comments=[];continue;}
  if(syntax==='toml'&&/^(?:"""|''')/.test(a.raw)){const mark=a.raw.slice(0,3);if(!a.raw.slice(3).includes(mark))multiline=mark;comments=[];continue;}
  const meta=metadata(comments,syntax);comments=[];const parsed=literal(a.raw,meta.settingType,syntax);if(!parsed)continue;
  const field={section,key:a.key,value:parsed.value,type:parsed.type,line:index,comment:parsed.comment||'',quoted:!!parsed.quoted};
  if(parsed.quote){field.quote=parsed.quote;field.suffix=parsed.suffix||'';}
  Object.assign(field,meta);if(syntax==='bepinex')field.syntax='bepinex';
  fields.push(field);if(fields.length>5000)throw new Error('Die Konfiguration enthält zu viele einfache Felder.');
 }
 const occurrences=new Map();for(const f of fields){const id=JSON.stringify([f.section,f.key]);if(!occurrences.has(id))occurrences.set(id,[]);occurrences.get(id).push(f);}for(const same of occurrences.values())if(same.length>1)for(const f of same){f.duplicate=true;f.metadataWarnings=[...(f.metadataWarnings||[]),'Dieser Schlüssel kommt im Abschnitt mehrfach vor. Bitte die Textdatei bearbeiten.'];}
 return fields;
}
function numericValue(value){const raw=String(value).trim();return NUMBER.test(raw)&&Number.isFinite(Number(raw))?{raw,number:Number(raw)}:null;}
function validateFieldValue(field,value){
 const declared=(field.settingType||'').toLowerCase(),raw=String(value),n=numericValue(value);
 if(declared==='boolean'||declared==='bool'||field.type==='boolean'){if(!/^(true|false)$/i.test(raw))return 'Bitte true oder false verwenden.';}
 if(INT_TYPES.has(declared)){
  if(!INTEGER.test(raw.trim()))return 'Dieser Datentyp verlangt eine ganze Zahl.';
  try{const num=BigInt(raw.trim()),[min,max]=INT_TYPES.get(declared).map(BigInt);if(num<min||num>max)return 'Der Wert liegt außerhalb des Zahlenbereichs dieses Datentyps.';}catch{return 'Bitte eine ganze Zahl eingeben.';}
 }
 if(['single','double','decimal','float'].includes(declared)||field.type==='number'){if(!n)return 'Bitte eine gültige endliche Zahl eingeben.';}
 if(field.range){if(!n)return 'Der deklarierte Wertebereich verlangt einen Zahlenwert.';
  let outside=false;
  if(INT_TYPES.has(declared)&&INTEGER.test(field.range.minRaw)&&INTEGER.test(field.range.maxRaw)&&INTEGER.test(n.raw)){const v=BigInt(n.raw);outside=v<BigInt(field.range.minRaw)||v>BigInt(field.range.maxRaw);}
  else outside=n.number<field.range.min||n.number>field.range.max;
  if(outside)return `Zulässig sind Werte von ${field.range.minRaw} bis ${field.range.maxRaw} (einschließlich).`;
 }
 if(field.acceptableValues&&!field.ambiguousValues){const values=field.multipleValues?raw.split(',').map(x=>x.trim()):[raw];if(!values.length||values.some(v=>!field.acceptableValues.some(option=>field.syntax==='bepinex'&&(field.settingType||'').toLowerCase()!=='string'?option.toLowerCase()===v.toLowerCase():option===v)))return 'Bitte einen der deklarierten Auswahlwerte verwenden.';}
 return '';
}
function sameValue(a,b){if(a===b)return true;return typeof a==='number'&&numericValue(b)?.number===a;}
function encodeValue(field,value,syntax){
 if(!['string','number','boolean'].includes(typeof value)||typeof value==='number'&&!Number.isFinite(value))throw new Error('Ungültiger Einstellungswert.');
 const raw=String(value);if(/[\r\n\0]/.test(raw))throw new Error('Mehrzeilige Werte bitte im Texteditor bearbeiten.');
 if(field.type==='string'){
  if(syntax==='bepinex'&&(field.settingType||'').toLowerCase()==='string')return encodeBep(raw);
  if(field.quote==='"')return JSON.stringify(raw);
  if(field.quote==="'"){if(raw.includes("'"))throw new Error('Diesen Wert bitte im Texteditor bearbeiten.');return "'"+raw+"'";}
  if(syntax!=='bepinex'&&/(?:^\s|\s$|\s[;#])/.test(raw))throw new Error('Dieser Text braucht explizite Anführungszeichen. Bitte den Texteditor verwenden.');
 }
 return raw;
}
function applyConfigChanges(text,changes,options={}){
 checkText(text);if(!Array.isArray(changes)||changes.length>5000)throw new Error('Ungültige Einstellungsänderungen.');const syntax=syntaxFor(text,options.format),fields=parseConfig(text,options),lines=text.split('\n'),seen=new Set();
 for(const change of changes){const f=fields.find(f=>f.line===change.line&&f.section===change.section&&f.key===change.key);if(!f||seen.has(change.line))throw new Error('Das Formular ist veraltet oder verweist auf ein anderes Feld. Datei neu öffnen.');seen.add(change.line);if(sameValue(f.value,change.value))continue;
  const error=validateFieldValue(f,change.value);if(error)throw new Error(f.key+': '+error);
  const body=lines[f.line].replace(/\r$/,''),a=assignment(body,syntax),parsed=literal(a.raw,f.settingType,syntax);if(!parsed)throw new Error('Dieses Feld muss im Texteditor bearbeitet werden.');
  let end=a.end;if(syntax!=='bepinex'&&parsed.suffix)end-=parsed.suffix.length;
  lines[f.line]=body.slice(0,a.start)+encodeValue(f,change.value,syntax)+body.slice(end)+(lines[f.line].endsWith('\r')?'\r':'');
 }
 return lines.join('\n');
}
function validateConfigUpdate(originalText,nextText,options={}){
 checkText(originalText);checkText(nextText);const originals=parseConfig(originalText,options),next=parseConfig(nextText,{...options,format:syntaxFor(originalText,options.format)}),map=new Map(),occurrences=new Map();
 for(const f of originals){const key=JSON.stringify([f.section,f.key]);if(!map.has(key))map.set(key,[]);map.get(key).push(f);}
 for(const f of next){const identity=JSON.stringify([f.section,f.key]),previous=map.get(identity);if(!previous?.length)continue;
  const at=occurrences.get(identity)||0;occurrences.set(identity,at+1);
  if(previous[at]&&sameValue(previous[at].value,f.value))continue;
  for(const before of previous){if(!before.settingType&&!before.range&&!before.acceptableValues)continue;const problem=validateFieldValue(before,f.value);if(problem)throw new Error(f.key+': '+problem);}
 }
 const parsedKeys=new Set(next.map(f=>JSON.stringify([f.section,f.key])));let section='';
 for(const line of nextText.split(/\r?\n/)){const sec=line.trim().match(/^\[([^\]]+)\]/);if(sec){section=sec[1];continue;}const a=assignment(line,syntaxFor(originalText,options.format));if(!a)continue;const key=JSON.stringify([section,a.key]);if(!parsedKeys.has(key)&&map.get(key)?.some(f=>f.range||f.acceptableValues||f.settingType))throw new Error(a.key+': Der neue Wert kann nicht als einfacher deklarierter Wert geprüft werden.');}
 return true;
}
return{parseConfig,applyConfigChanges,validateConfigUpdate,validateFieldValue,syntaxFor};
});
