'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const {limitsFor,supported}=require('./archive-formats');
const { validateRemoteUrl, safeArchivePath } = require('./safety');

// Consume the original Electron DownloadItem. Re-fetching its URL loses browser
// cookies, form bodies, Referer and one-time links, so it must never be used here.
function downloadHandler({ webContents, profile, directory, kind = 'mods', confirm, importFile, authorize, allowSubscribed = false, maxConcurrent = Infinity, onProgress = () => {}, onError = () => {}, lookup, maxBytes = limitsFor(profile?.gameId).download, timeout = limitsFor(profile?.gameId).timeout }) {
  let active = 0;
  return (event, item, sender) => {
    if (sender !== webContents) return;
    let filename;
    try {
      filename = safeArchivePath(item.getFilename());
      if (filename.includes('/')) throw new Error('Ungültiger Downloadname.');
      if (!profile) throw new Error('Bitte zuerst im Launcher ein Profil für dieses Spiel erstellen und die Webansicht erneut öffnen.');
      if (profile.subscription && (!allowSubscribed || typeof authorize !== 'function')) throw new Error('Dieses Profil folgt Freunden. Bitte zuerst eine persönliche Kopie erstellen und deren Webansicht öffnen.');
      if(kind==='maps'){
        if(!['minecraft','houseflipper2'].includes(profile.gameId)||!(profile.gameId==='houseflipper2'?/\.(zip|house)$/i:/\.zip$/i).test(filename))throw new Error('Als Karte werden Minecraft-Java-Welt-ZIPs oder House-Flipper-2-ZIP/.house-Dateien unterstützt.');
      }else if (!supported(profile.gameId,filename)) throw new Error(profile.gameId==='satisfactory'?'Satisfactory benötigt ein Windows-Modpaket (.smod oder .zip). Programme und Spielstände werden nicht installiert.':'Diese Datei kann noch nicht automatisch eingerichtet werden. Unterstützt sind ZIP/Minecraft-JAR sowie für Fallout 4 ZIP, 7z und RAR. Ausführbare Installer werden nicht gestartet.');
      if (/\.jar$/i.test(filename) && profile.gameId !== 'minecraft') throw new Error('JAR-Dateien werden nur als Minecraft-Mods eingerichtet.');
      if (item.getTotalBytes() > maxBytes) throw new Error(`Die Datei überschreitet das Downloadgrößenlimit von ${Math.round(maxBytes/1024**2)} MiB für dieses Spiel.`);
      if (active >= maxConcurrent) throw new Error('Ein Nexus-Download läuft bereits. Bitte dessen Abschluss abwarten.');
    } catch (e) { event.preventDefault(); onError(e); return; }
    const destination = path.join(directory, `${crypto.randomUUID()}${path.extname(filename).toLowerCase()}`);
    let pageUrl;
    try {
      // These calls must run synchronously inside will-download.
      pageUrl = webContents.getURL();
      item.setSavePath(destination);
      item.pause();
    } catch (error) {
      event.preventDefault();
      onError(error);
      return fs.rm(destination, { force: true }).catch(onError);
    }
    active++;
    let settled = false, accepted = false, finalChain;
    let resolveDone, abort;
    const completed = new Promise(resolve => { resolveDone = resolve; });
    // A native dialog or authorizer may outlive this DownloadItem. Race each
    // pending step separately so a late confirmation cannot resume or import it.
    const stopped = new Promise((_, reject) => { abort = reject; });
    const guard = operation => Promise.race([stopped, operation]);
    const meter = () => {
      if (item.getReceivedBytes() > maxBytes || item.getTotalBytes() > maxBytes) return abort(new Error(`Die Datei überschreitet das Downloadgrößenlimit von ${Math.round(maxBytes/1024**2)} MiB für dieses Spiel.`));
      if (accepted) onProgress({ phase: 'download', profileId: profile.id, message: `${filename} → ${profile.name}`, percent: item.getTotalBytes() ? Math.min(99, item.getReceivedBytes() / item.getTotalBytes() * 100) : undefined });
    };
    const finish = (_event, state) => {
      settled = true;
      if (state !== 'completed') abort(new Error(state === 'cancelled' ? 'Webdownload wurde abgebrochen.' : 'Webdownload unterbrochen. Bitte auf der Webseite erneut starten.'));
      else {
        try { finalChain = item.getURLChain(); } catch (error) { abort(error); }
      }
      resolveDone();
    };
    item.on('updated', meter);
    item.once('done', finish);
    const timer = setTimeout(() => abort(new Error('Zeitüberschreitung beim Webdownload. Bitte erneut versuchen.')), timeout);
    const verifyChain = async () => {
      const chain = settled ? finalChain : item.getURLChain();
      if (!Array.isArray(chain) || !chain.length || chain.length > 10) throw new Error('Ungültige Weiterleitungskette des Downloads.');
      for (const url of chain) await validateRemoteUrl(url, { lookup });
      return chain;
    };
    return (async () => {
      try {
        const initialChain = await guard(verifyChain());
        const authorization = authorize ? await guard(authorize({ filename, profile, pageUrl, chain: initialChain })) : undefined;
        if (!await guard(confirm({ filename, profile }))) return;
        accepted = true;
        if (!settled) item.resume();
        await guard(completed);
        const chain = await guard(verifyChain());
        clearTimeout(timer);
        const stat = await fs.lstat(destination);
        if (!stat.isFile() || stat.isSymbolicLink() || !stat.size || stat.size > maxBytes) throw new Error('Webdownload ist leer, ungültig oder zu groß.');
        await importFile({ filePath: destination, filename, profile, pageUrl, chain, authorization });
      } catch (e) { onError(e); }
      finally {
        clearTimeout(timer); item.removeListener('updated', meter);
        if (!settled) {
          let grace;
          try {
            item.cancel();
            if (!settled) await Promise.race([completed, new Promise(resolve => { grace = setTimeout(resolve, 1000); })]);
          } catch (error) { onError(error); }
          finally { clearTimeout(grace); }
        }
        item.removeListener('done', finish);
        active--;
        await fs.rm(destination, { force: true }).catch(onError);
      }
    })();
  };
}
module.exports = { downloadHandler };
