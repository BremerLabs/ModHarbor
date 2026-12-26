(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.HarborGuide=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const normalize=v=>String(v||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/ß/g,'ss').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
 function intent(query){const q=normalize(query);
  if(/freund|friend/.test(q)&&/hinzu|add|verbinden|anfrag|einlad/.test(q))return'friend';
  if(/teilen|freigabe|modpack.*freund/.test(q))return'share';
  if(/karte|maps?\b|hauser|haus hinzufugen|auftrag/.test(q))return'maps';
  if(/config|konfig|einstellung.*mod|preis/.test(q))return'config';
  if(/spiel.*erkennen|suchen.*spiel|scan.*spiel/.test(q))return'detect';
  if(/spiel.*hinzu|add.*game/.test(q))return'addGame';
  if(/profil.*erstell|neues profil/.test(q))return'profile';
  if(/nexus|api zugang/.test(q))return'nexus';
  if(/ki zugriff|ki verbinden|mcp|chatgpt/.test(q))return'ai';
  if(/start|spielen/.test(q))return'launch';
  if(/download|herunter|install|mods?\b|suche/.test(q))return'mods';
  return null;
 }
 const examples=['Freund hinzufügen','Profil teilen','Karte in House Flipper 2 hinzufügen','Minecraft-Map hinzufügen','Mod suchen','Config ändern','Spiel hinzufügen','Spiele erkennen','KI-Zugriff einrichten'];
 const button=(label,scope='#content')=>({type:'button',label,scope});
 function route(query,context){
  const kind=intent(query);if(!kind)return{kind:null,steps:[],message:'Dafür habe ich noch keinen geführten Weg. Wähle ein Beispiel oder beschreibe eine der angezeigten Aufgaben.'};
  const q=normalize(query),games=context.games||[];
  const game=/minecraft/.test(q)?games.find(g=>g.id==='minecraft'):/house ?flipper(?! ?2)|\bhf1\b/.test(q)?games.find(g=>g.id==='steam-613100'):/house|flipper|haus|auftrag/.test(q)?games.find(g=>g.id==='houseflipper2'):games.find(g=>g.id===context.gameId)||games.find(g=>g.added!==false&&(kind!=='maps'||g.maps))||games.find(g=>kind!=='maps'||g.maps);
  const nav=(view,label)=>({id:'nav-'+view,text:'Öffne „'+label+'“ links in der Navigation.',target:{type:'selector',value:'[data-view="'+view+'"]'},done:c=>c.view===view});
  if(kind==='friend')return{kind,steps:[nav('profiles','Profile & Freunde'),{id:'friend-open',text:'Klicke auf „Freund hinzufügen“.',target:button('Freund hinzufügen'),done:c=>c.modal==='Freund hinzufügen'},{id:'friend-code',text:'Füge den Freundescode ein, den du von deinem Freund bekommen hast. Danach „Weiter“ wählen.',target:{type:'input',label:'Freundescode'},done:c=>c.modal==='Freund hinzufügen'&&c.friendCodeEntered},{id:'friend-send',text:'Prüfe den Code und klicke selbst auf „Anfrage senden“. Dein Freund entscheidet anschließend über die Anfrage.',target:button('Anfrage senden','#modal'),final:true}]};
  if(kind==='addGame')return{kind,steps:[nav('library','Spielbibliothek'),{id:'game-open',text:'Öffne „Spiel hinzufügen“.',target:button('Spiel hinzufügen'),done:c=>c.modal==='Spiel hinzufügen'},{id:'game-name',text:'Trage den vollständigen Spielnamen ein und wähle den Spiele-Client. Danach kannst du das Spiel hinzufügen.',target:{type:'input',label:'Spielname'},final:true}]};
  if(kind==='detect')return{kind,steps:[nav('library','Spielbibliothek'),{id:'detect',text:'Klicke „Spiele erkennen“. Gefundene Installationen kannst du anschließend mit „Hinzufügen“ übernehmen.',target:button('Spiele erkennen'),final:true}]};
  if(kind==='ai'||kind==='nexus')return{kind,steps:[nav('settings','Einstellungen'),{id:'access',text:kind==='ai'?'Wähle beim KI-Zugriff die gewünschte Freigabe und übernimm sie.':'Hier kannst du deinen eigenen Nexus-Zugang hinterlegen. Normale Browserdownloads bleiben ebenfalls möglich.',target:{type:'input',label:kind==='ai'?'KI-Zugriff erlauben':'Persönlicher API-Schlüssel'},final:true}]};
  if(kind==='share')return{kind,steps:[nav('profiles','Profile & Freunde'),{id:'share',text:'Wähle beim gewünschten Profil „Online teilen“. Anschließend wählst und bestätigst du die Empfänger. Falls noch kein Profil vorhanden ist, erstelle zuerst eines.',target:button('Online teilen'),fallback:button('Profil erstellen'),final:true}]};
  if(kind==='profile')return{kind,steps:[nav('profiles','Profile & Freunde'),{id:'profile',text:'Klicke „Profil erstellen“ und wähle Spiel, Name und gegebenenfalls Spielversion/Loader.',target:button('Profil erstellen'),final:true}]};
  if(kind==='maps'&&game?.id==='steam-613100')return{kind,steps:[],message:'House Flipper 1 hat hier keinen Kartenimport. Öffne beim Spiel „Quellen & Häuser“ für Workshop-Inhalte und Spielstände. Für HF2-Karten wähle ausdrücklich „House Flipper 2“. Suchst du Möbel, gib „House Flipper Mods suchen“ ein.'};
  if(!game||(kind==='maps'&&!game.maps))return{kind,steps:[],message:'Wähle für Karten Minecraft oder House Flipper 2, zum Beispiel „Minecraft-Map hinzufügen“.'};
  const steps=[];
  if(game.added===false)steps.push(nav('library','Spielbibliothek'),{id:'add-game',text:'Füge '+game.name+' mit „Hinzufügen“ deiner Liste hinzu.',target:{type:'selector',value:'[data-guide="game-add"][data-game="'+game.id+'"]'},done:c=>c.games.some(g=>g.id===game.id&&g.added!==false)});
  steps.push({id:'game',text:'Öffne '+game.name+' links unter „Deine Spiele“.',target:{type:'selector',value:'#nav-games [data-game="'+game.id+'"]'},done:c=>c.view==='game'&&c.gameId===game.id});
  const tab=kind==='maps'?'maps':kind==='config'?'configuration':'discover',label=kind==='maps'?'Karten':kind==='config'?'Einstellungen':'Mods entdecken';
  if(kind!=='launch')steps.push({id:'tab',text:'Öffne den Reiter „'+label+'“.',target:{type:'selector',value:'[data-tab="'+tab+'"]'},done:c=>c.view==='game'&&c.gameId===game.id&&c.tab===tab});
  if(kind==='maps'&&context.maps&&!context.maps[game.id]?.folder){const needsInstance=game.id==='minecraft'&&!game.folder,chooseProfile=(context.maps[game.id]?.candidates||[]).length>1;steps.push({id:'map-target',text:needsInstance?'Verbinde zuerst den tatsächlichen Minecraft-Instanzordner. Die Karte kommt in dessen saves-Unterordner.':chooseProfile?'Wähle den gewünschten Karten-Spielstand. Es gibt mehrere vorhandene Spielstände.':'Wähle den vorhandenen Kartenordner des Spiels. Für House Flipper 2 muss er Sandbox Houses heißen und zu deinem gewünschten Spielstand gehören.',target:needsInstance?button('Minecraft-Instanz verbinden'):chooseProfile?{type:'input',label:'Karten-Spielstand'}:button('Zielordner auswählen'),done:c=>Boolean(c.maps?.[game.id]?.folder)});}
  steps.push(kind==='maps'?{id:'map-import',text:'Nutze „Öffnen“ bei einer Kartenquelle und lade dort eine Karte herunter. Oder wähle „Karte importieren“ für eine vorhandene Datei. Falls der Zielordner fehlt, verbinde ihn zuerst.',target:button('Karte importieren'),final:true}:kind==='config'?{id:'config',text:'Wähle links die gewünschte Config-Datei. Die Werte und Beschreibungen erscheinen daneben. Falls noch kein Profil existiert, erstelle zuerst eines.',target:{type:'selector',value:'.file-button'},fallback:button('Profil erstellen'),final:true}:kind==='launch'?{id:'launch',text:'Prüfe das gewählte Profil und klicke „Spielen“. Fehlende Spielordner kannst du im Reiter Installation verbinden.',target:button('Spielen'),final:true}:{id:'mods',text:'Suche hier nach deiner gewünschten Mod. Öffne anschließend deren Versionen. Für die Installation wird ein Profil benötigt.',target:{type:'input',label:'Mods durchsuchen'},final:true});
  return{kind,gameId:game.id,steps};
 }
 class Guide{
  constructor({document,context,onEnabled=async()=>{}}){Object.assign(this,{document,context,onEnabled});this.enabled=false;this.query='';this.plan=null;this.index=0;this.highlight=null;this.lastScrolled='';this.pending=false;this.mount();}
  node(tag,cls,text){const n=this.document.createElement(tag);n.className=cls||'';if(text)n.textContent=text;return n;}
  mount(){const d=this.document,host=d.getElementById('guide-panel');if(!host)return;this.host=host;
   const form=this.node('form','guide-form'),label=this.node('label','guide-label','Geführter Modus');label.htmlFor='guide-query';const input=this.node('input','input');input.id='guide-query';input.type='search';input.maxLength=300;input.placeholder='Was möchtest du machen? Zum Beispiel: Freund hinzufügen';input.setAttribute('aria-label','Geführte Aufgabe');this.input=input;
   const start=this.node('button','button primary compact','Führe mich');start.type='submit';form.append(label,input,start);form.addEventListener('submit',e=>{e.preventDefault();this.start(input.value);});
   const suggestions=this.node('details','guide-examples');suggestions.append(this.node('summary','','Beispiele'));const choices=this.node('div','guide-choice-list');for(const example of examples){const b=this.node('button','button secondary compact',example);b.type='button';b.addEventListener('click',()=>{input.value=example;this.start(example);});choices.append(b);}suggestions.append(choices);
   const line=this.node('div','guide-progress');this.message=this.node('p','guide-message');this.message.setAttribute('role','status');this.count=this.node('span','guide-count');
   const back=this.node('button','button text compact','Zurück');back.type='button';back.addEventListener('click',()=>{if(this.index>0){this.index--;this.manualBack=true;this.update();}});this.back=back;
   const next=this.node('button','button secondary compact','Weiter');next.type='button';next.addEventListener('click',()=>{if(this.plan&&this.index<this.plan.steps.length-1){this.index++;this.manualBack=false;this.update();}});this.next=next;
   const stop=this.node('button','button text compact','Führung beenden');stop.type='button';stop.addEventListener('click',()=>this.stop());line.append(this.message,this.count,back,next,stop);host.append(form,suggestions,line);
   const toggle=d.getElementById('guide-toggle');toggle?.addEventListener('click',async()=>{await this.onEnabled(!this.enabled);});
   d.addEventListener('input',()=>this.schedule());d.addEventListener('click',event=>{if(!this.host.contains(event.target)&&!event.target.closest('.guide-modal-hint'))this.manualBack=false;this.schedule();});
   this.observer=new MutationObserver(records=>{if(records.some(r=>!this.host.contains(r.target)))this.schedule();});this.observer.observe(d.getElementById('content'),{childList:true,subtree:true});this.observer.observe(d.getElementById('modal'),{childList:true,subtree:true});this.update();
  }
  schedule(){if(this.pending)return;this.pending=true;requestAnimationFrame(()=>{this.pending=false;this.update();});}
  setEnabled(value){this.enabled=!!value;if(this.host)this.host.hidden=!this.enabled;const t=this.document.getElementById('guide-toggle');if(t){t.setAttribute('aria-pressed',String(this.enabled));t.classList.toggle('active',this.enabled);}if(!this.enabled)this.clear();else this.schedule();}
  start(query){this.query=query;this.plan=route(query,this.context());this.index=0;this.manualBack=false;this.lastScrolled='';this.update();}
  stop(){this.plan=null;this.index=0;this.manualBack=false;this.clear();this.update();}
  clear(){if(this.highlight){this.highlight.classList.remove('guide-highlight');this.highlight.removeAttribute('data-guide-current');this.highlight=null;}}
  find(target){if(!target)return null;const d=this.document;let found;
   if(target.type==='selector')found=d.querySelector(target.value);
   if(target.type==='input')found=[...d.querySelectorAll('input,textarea,select')].find(n=>n.getAttribute('aria-label')===target.label);
   if(target.type==='button')found=[...d.querySelectorAll((target.scope||'#content')+' button')].find(n=>normalize(n.textContent)===normalize(target.label));
   return found&&!found.disabled&&found.getClientRects().length?found:null;
  }
  update(){if(!this.host)return;if(!this.enabled){this.clear();this.document.querySelector('.guide-modal-hint')?.remove();return;}const ctx=this.context(),steps=this.plan?.steps||[];
   if(!this.manualBack)while(this.index<steps.length-1&&steps[this.index].done?.(ctx))this.index++;
   const step=steps[this.index];this.clear();this.back.disabled=!step||this.index===0;this.next.disabled=!step||this.index>=steps.length-1;this.count.textContent=step?`${this.index+1} / ${steps.length}`:'';
   if(!step){this.document.querySelector('.guide-modal-hint')?.remove();this.message.textContent=this.plan?.message||'Beschreibe eine Aufgabe oder wähle ein Beispiel. Ich zeige dir die nächsten Klicks.';return;}
   const modal=this.document.getElementById('modal');const n=this.find(step.target)||this.find(step.fallback);
   this.message.textContent=step.text;
   if(n&&(!modal.open||modal.contains(n))){n.classList.add('guide-highlight');n.setAttribute('data-guide-current','true');this.highlight=n;const key=this.query+':'+step.id;if(this.lastScrolled!==key){this.lastScrolled=key;n.scrollIntoView({block:'center',behavior:'auto'});}}
   else this.message.textContent+=' '+(modal.open?'Schließe zuerst den geöffneten Dialog oder vervollständige seine Angaben.':'Die Schaltfläche ist hier noch nicht verfügbar. Prüfe die angezeigten Voraussetzungen oder gehe einen Schritt zurück.');
   if(modal.open){let hint=modal.querySelector('.guide-modal-hint');if(!hint){hint=this.node('div','guide-modal-hint');hint.setAttribute('role','status');modal.querySelector('.modal-body')?.prepend(hint);}const message='Geführter Modus · '+this.count.textContent+' · '+this.message.textContent;if(hint.textContent!==message)hint.textContent=message;}else modal.querySelector('.guide-modal-hint')?.remove();
  }
 }
 return{Guide,intent,route,normalize,examples};
});
