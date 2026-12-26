'use strict';

// Fixed destinations only. The renderer selects an ID, never an arbitrary URL.
const LINKS = Object.freeze({
  steam: 'https://store.steampowered.com/',
  steamWorkshop: 'https://steamcommunity.com/app/613100/workshop/',
  houseFlipperHelp: 'https://houseflipper.zendesk.com/hc/en-gb/articles/14018711655581-How-do-I-add-new-items-to-my-game',
  moddb: 'https://www.moddb.com/games/house-flipper/downloads',
  gamepressure: 'https://www.gamepressure.com/games/house-flipper/mods-trainers/ze4bd4',
  minecraft: 'https://www.minecraft.net/',
  igdb: 'https://www.igdb.com/',
  igdbDocs: 'https://api-docs.igdb.com/',
  igdbPolicy: 'https://www.igdb.com/content-policy',
  twitchTerms: 'https://legal.twitch.com/en/legal/developer-agreement/',
  thunderstore: 'https://thunderstore.io/',
  modrinth: 'https://modrinth.com/',
  ficsit: 'https://ficsit.app/mods',
  nexus: 'https://www.nexusmods.com/',
  gamebanana: 'https://gamebanana.com/',
  curseforge: 'https://www.curseforge.com/',
  modio: 'https://mod.io/',
  modioTerms:'https://mod.io/legal/terms',
  modioPrivacy:'https://mod.io/legal/privacy',
  modioApiTerms:'https://mod.io/legal/apiterms',
  curseforgeApiTerms:'https://support.curseforge.com/support/solutions/articles/9000207405',
  github: 'https://github.com/',
  electron: 'https://github.com/electron/electron/blob/main/LICENSE',
  syncthing: 'https://github.com/syncthing/syncthing/blob/main/LICENSE',
  sevenzip: 'https://www.7-zip.org/',
  xmldom: 'https://github.com/xmldom/xmldom',
  unrar: 'https://github.com/YuJianrong/node-unrar.js',
  admzip: 'https://github.com/cthackers/adm-zip/blob/master/LICENSE'
});

function linkFor(id) {
  if (typeof id !== 'string' || !Object.hasOwn(LINKS, id)) throw new Error('Unbekannter Quellenlink.');
  return LINKS[id];
}

function sourceInfo() {
  return [
    { title: 'Spielebilder', status: 'Open Source', text: 'Das Quellpaket verwendet eigene Platzhalter. Bei externen Bildern gelten die Rechte des jeweiligen Anbieters.', links: [] },
    { title: 'IGDB', status: 'Geplant · noch nicht verbunden',
      text: 'IGDB ist als künftige Quelle für Spielecover vorgesehen. In dieser Version werden keine Cover über IGDB abgerufen. Dafür fehlen noch registrierte Anwendungszugänge und eine geeignete Zugangslösung. Die API-Dokumentation erlaubt nicht kommerzielle Nutzung und lokales Speichern von Daten. Das ist keine pauschale Rechtefreigabe für alle Bilder.',
      links: [{ id: 'igdb', label: 'IGDB' }, { id: 'igdbDocs', label: 'API-Dokumentation' }, { id: 'igdbPolicy', label: 'Bildrichtlinie' }, { id: 'twitchTerms', label: 'Entwicklerbedingungen' }] },
    { title: 'Mod- und Kartenquellen', status: 'Externe Anbieter',
      text: 'Verfügbarkeit, Anmeldung, Downloadbedingungen und Nutzungsrechte richten sich nach der jeweiligen Quelle und dem einzelnen Projekt. Quellenangaben ersetzen keine Freigabe zum Teilen einer Mod. Weitere spielbezogene Webseiten findest du unter Mod-Quellen und Karten.',
      links: ['thunderstore', 'modrinth', 'nexus', 'gamebanana', 'curseforge', 'modio', 'github', 'ficsit'].map((id, i) => ({ id, label: ['Thunderstore', 'Modrinth', 'Nexus Mods', 'GameBanana', 'CurseForge', 'mod.io', 'GitHub', 'FICSIT.app'][i] })) },
    { title: 'House Flipper · Inhalte & Quellen', status: 'Geprüft am 25.10.2026',
      text: 'Für das erste House Flipper ist Steam Workshop die offiziell unterstützte Inhaltsquelle. Steam verwaltet Abos und Dateien; ModHarbor bietet keine eigene Workshop-Download-API oder Profiltrennung dafür. Nexus führt auch Spielstände; sie werden nicht automatisch in vorhandene Spielstände kopiert. ModDB hatte bei der Prüfung keine Dateien. Gamepressure führt Zusatzwerkzeuge, die ModHarbor nicht installiert. House Flipper 2 und dessen mod.io-Karten bleiben getrennt.',
      links: [{id:'steamWorkshop',label:'Steam Workshop'}, {id:'houseFlipperHelp',label:'Anleitung des Spieleentwicklers'}, {id:'moddb',label:'ModDB'}, {id:'gamepressure',label:'Gamepressure'}] },
    { title: 'Open-Source-Komponenten', status: 'Technische Grundlagen',
      text: 'ModHarbor verwendet Electron, Syncthing, adm-zip, node-unrar-js (mit UnRAR), xmldom und 7-Zip. Die zugehörigen Lizenztexte und Hinweise gehören weiterhin zur Anwendung. ModHarbor ist ein unabhängiges Projekt; die Nennung eines Anbieters bedeutet keine Partnerschaft.',
      links: [{ id: 'electron', label: 'Electron · Lizenz' }, { id: 'syncthing', label: 'Syncthing · Lizenz' }, { id: 'admzip', label: 'adm-zip · Lizenz' }, {id:'unrar',label:'RAR-Unterstützung · Hinweise'}, {id:'sevenzip',label:'7-Zip · Quelltext und Lizenz beiliegend'}, {id:'xmldom',label:'XML-Parser · Lizenz'}] }
  ];
}

module.exports = { linkFor, sourceInfo };
