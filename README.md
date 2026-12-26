# ModHarbor

ModHarbor ist ein Mod-Launcher für Windows mit getrennten Spielprofilen. Er prüft Downloads und Abhängigkeiten, bereitet Mods für den Spielstart vor und zeigt Diagnoseberichte an. Die Oberfläche ist deutschsprachig.

**Alpha 0.1.92** · Dieses Repository enthält die Quellen. Das Projekt veröffentlicht hier keine fertigen Windows-Installer, API-Schlüssel, Spielinhalte oder Modpakete.

## Lokal starten

Unter Windows 11 x64 mit Node.js 24 und npm 11 im Projektordner ausführen.

```powershell
npm ci
npm test
npm start
```

Der erste Start von Electron kann einen Download erfordern. Für reine Tests ohne Electron reicht `npm ci --omit=dev --ignore-scripts` vor `npm test`. Die Tests verwenden isolierte Profile und Testantworten. Eine Prüfung von Dateiverknüpfungen benötigt ein Dateisystem mit Hardlink-Unterstützung.

Der Entwicklungsstart verwendet standardmäßig den Anwendungsordner von ModHarbor. Beende vorher andere ModHarbor-Versionen und sichere vorhandene Profile vor Tests. Für einen isolierten Start kannst du `npm start -- --user-data-dir="$env:TEMP\ModHarbor-Dev"` verwenden. Spielverzeichnisse und Steam bleiben außerhalb dieses Ordners. Teste Änderungen an der Bereitstellung nur mit einem geeigneten Profil.

## Satisfactory

1. Verbinde die Windows-Installation von Steam oder Epic und wähle ein persönliches Profil.
2. Öffne **Mods entdecken** und suche nach einer Mod auf FICSIT.app.
3. Prüfe Version und benötigte Pakete. Bei der Einrichtung berücksichtigt ModHarbor den lokalen Spielbuild, die Plattform und die Anforderungen an den Satisfactory Mod Loader.
4. Über **Spielen** wird das Profil bereitgestellt. Verwende für dieselbe Installation jeweils nur einen Modmanager.

Für FICSIT.app gelten die [Nutzungsbedingungen](https://ficsit.app/tos). Andere Quellen haben eigene Zugriffs- und Verteilungsregeln. ModHarbor umgeht keine Anmeldungen, gesperrten Downloads oder erforderlichen Bestätigungen. Verwende eigene Zugangsdaten ausschließlich für den erlaubten Einsatzzweck. Die Freigabe des Quellcodes erteilt keine Freigabe für fremde Dienste.

## Optionale lokale Komponenten

- Für 7z-Archive gehören die passenden Windows-x64-Dateien `7z.exe` und `7z.dll` von [7-Zip](https://www.7-zip.org/) in `vendor/7zip/`. Maßgeblich sind Version und SHA-256 in [archive-binary.json](src/archive-binary.json).
- Für die Online-Synchronisierung gehört die passende [Syncthing-Version](https://github.com/syncthing/syncthing/releases/tag/v2.1.7) nach `vendor/syncthing/syncthing.exe`. Siehe [transport-binary.json](src/transport-binary.json).
- Die Hilfsprogramme sind separate Prozesse und werden nicht im Repository mitgeliefert. Die jeweiligen Lizenz- und Quelltexthinweise sind bei einer Weitergabe zu beachten. Verwende nur die vorgesehenen Originaldateien.

## Lokaler Windows-Build

Nach `npm ci` erzeugt `python tools/pack.py` mit Python 3.12 oder neuer ein geprüftes `build/app.asar`. Kopiere es in das Verzeichnis `resources` einer separaten, sauberen Electron-44.9.2-x64-Distribution. Benenne dort `electron.exe` im Hauptverzeichnis in `ModHarbor.exe` um und entferne bei Bedarf das Electron-Beispielpaket. Für die portable Version liegen die optionalen Hilfsprogramme unter `resources/archive-core` und `resources/sync-core`. Behalte alle nötigen Lizenztexte und Quellen bei.

Das optionale NSIS-Skript verpackt den **gesamten** vorbereiteten Laufzeitordner. Verwende dafür niemals ein Benutzerprofil, eine benutzte Installation oder den Projektordner. Gib für beide Parameter absolute Pfade an, wähle eine neue Ausgabedatei und kontrolliere das Paket vor einer Weitergabe. Das Skript lädt nichts hoch. Beim Ausführen des Installers startet ModHarbor.

```powershell
makensis /DRUNTIME=C:\Build\ModHarbor-Runtime /DOUTPUT=C:\Build\ModHarbor-Setup.exe tools\windows.nsi
```

## Sicherheit und Datenschutz

Mods können ausführbaren Code enthalten. Ein erfolgreicher Dateiscan garantiert keine Sicherheit. Lade keine Profile, Spielstände, Logdateien, persönlichen Freigabecodes oder API-Schlüssel in dieses Repository hoch. Prüfe Diagnoseexporte, bevor du sie weitergibst.

## Lizenz

Copyright © 2026 BremerLabs. Der eigene Projektcode steht unter [GNU GPL Version 3](LICENSE) mit der [zusätzlichen Erlaubnis für UnRAR](UNRAR-EXCEPTION.md). Die Angabe `private: true` in package.json verhindert eine versehentliche npm-Veröffentlichung. Sie beschränkt die Rechte aus der GPL nicht.

Electron, adm-zip, xmldom, node-unrar-js und die UnRAR-Komponente unterliegen ihren eigenen Lizenzen. Siehe die jeweiligen npm-Pakete und [Hinweise](assets/licenses). Mods, Spieldateien und Rechte an Marken Dritter gehören den jeweiligen Rechteinhabern. ModHarbor ist ein unabhängiges Projekt.
