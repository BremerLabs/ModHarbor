(function initConfigLanguage(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HarborConfigLanguage = Object.freeze(api);
})(typeof globalThis === 'object' ? globalThis : this, function createConfigLanguage() {
'use strict';

// Presentation-only translations. This module never edits configuration values,
// metadata constraints or files, and performs no network requests. Unknown prose
// remains available verbatim instead of receiving a guessed explanation.
const LANGUAGES = new Set(['de', 'en']);
const PREFERENCES = new Set(['system', ...LANGUAGES]);

function resolveConfigLanguage({ preference = 'system', systemLocale = 'de-DE' } = {}) {
  if (!PREFERENCES.has(preference)) {
    throw new Error('Ungültige Darstellungssprache für Konfigurationen.');
  }
  const inputLocale = typeof systemLocale === 'string' && systemLocale.length <= 80
    && !/[\x00-\x1f\x7f]/.test(systemLocale)
    ? systemLocale.trim().replace(/_/g, '-') : '';
  let locale = '';
  try { locale = Intl.getCanonicalLocales(inputLocale)[0] || ''; } catch { /* Invalid OS metadata: visible fallback. */ }
  const systemLanguage = locale.split('-')[0].toLowerCase();
  if (preference !== 'system') {
    return { language: preference, preference, systemLocale: locale || 'unknown', supported: true };
  }
  return {
    language: LANGUAGES.has(systemLanguage) ? systemLanguage : 'en',
    preference,
    systemLocale: locale || 'unknown',
    supported: LANGUAGES.has(systemLanguage)
  };
}

const LABELS_DE = new Map([
  ['price', 'Preis'], ['base price', 'Basispreis'], ['price multiplier', 'Preismultiplikator'], ['shop price', 'Shop-Preis'], ['item price', 'Artikelpreis'],
  ['cost', 'Kosten'], ['enable', 'Aktivieren'], ['enabled', 'Aktiviert'],
  ['minimum', 'Minimum'], ['maximum', 'Maximum'], ['min', 'Minimum'], ['max', 'Maximum'],
  ['minimum value', 'Minimalwert'], ['maximum value', 'Maximalwert'],
  ['volume', 'Lautstärke'], ['sound volume', 'Sound-Lautstärke'],
  ['cooldown', 'Abklingzeit'], ['duration', 'Dauer'], ['distance', 'Entfernung'],
  ['speed', 'Geschwindigkeit'], ['size', 'Größe'], ['amount', 'Anzahl'],
  ['count', 'Anzahl'], ['max players', 'Maximale Spielerzahl'],
  ['maximum players', 'Maximale Spielerzahl'], ['debug logging', 'Debug-Protokollierung']
]);

// All entries describe precisely the supplied text, not knowledge inferred from a
// mod name or key. Mod-specific entries must match their actual original prose.
const DESCRIPTIONS_DE = new Map([
  // VoidCart 0.4.2: exact ConfigDescription verified from the published assembly's
  // Configure method. Matching this prose never supplies defaults or constraints;
  // those must still be read from the actual user's configuration file.
  ["Base price in dollars. The game's checkout rounds up to $1,000 steps and applies its normal shop multiplier. Restart the game after changing this.",
    'Basispreis in Dollar. Die Kasse im Spiel rundet auf 1.000-Dollar-Schritte auf und wendet den normalen Shop-Multiplikator an. Starte das Spiel nach einer Änderung neu.'],
  ['Base price in dollars.', 'Basispreis in Dollar.'],
  ["The game's checkout rounds up to $1,000 steps and applies its normal shop multiplier.",
    'Die Kasse im Spiel rundet auf 1.000-Dollar-Schritte auf und wendet den normalen Shop-Multiplikator an.'],
  ['Restart the game after changing this.', 'Starte das Spiel nach einer Änderung neu.'],
  ['Enable this mod.', 'Diese Mod aktivieren.'],
  ['Enables this mod.', 'Diese Mod aktivieren.'],
  ['If true, the mod is enabled.', 'Wenn der Wert true ist, ist die Mod aktiviert.'],
  ['Enable debug logging.', 'Debug-Protokollierung aktivieren.'],
  ['Enables debug logging.', 'Debug-Protokollierung aktivieren.'],
  ['Whether to enable debug logging.', 'Ob die Debug-Protokollierung aktiviert werden soll.'],
  ['The price of the item in the shop.', 'Der Preis des Artikels im Shop.'],
  ['The price of the cart in the shop.', 'Der Preis des Wagens im Shop.'],
  ['The maximum number of players.', 'Die maximale Anzahl an Spielern.'],
  ['Maximum number of players.', 'Maximale Anzahl an Spielern.'],
  ['The minimum number of players.', 'Die minimale Anzahl an Spielern.'],
  ['The volume of the sound.', 'Die Lautstärke des Sounds.'],
  ['The cooldown in seconds.', 'Die Abklingzeit in Sekunden.'],
  ['Cooldown in seconds.', 'Abklingzeit in Sekunden.'],
  ['The duration in seconds.', 'Die Dauer in Sekunden.'],
  ['Duration in seconds.', 'Dauer in Sekunden.'],
  ['The maximum distance in meters.', 'Die maximale Entfernung in Metern.'],
  ['The minimum distance in meters.', 'Die minimale Entfernung in Metern.']
]);

const NUMERIC_LITERAL = '([-+]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][-+]?[0-9]+)?)';
const NUMERIC_PATTERNS = [
  {
    pattern: new RegExp('^The value must be between ' + NUMERIC_LITERAL + ' and ' + NUMERIC_LITERAL + '\\.$'),
    translate: match => `Der Wert muss zwischen ${match[1]} und ${match[2]} liegen.`
  },
  {
    pattern: new RegExp('^The minimum value is ' + NUMERIC_LITERAL + '\\.$'),
    translate: match => `Der Minimalwert ist ${match[1]}.`
  },
  {
    pattern: new RegExp('^The maximum value is ' + NUMERIC_LITERAL + '\\.$'),
    translate: match => `Der Maximalwert ist ${match[1]}.`
  }
];

function ownText(value, key) {
  if (!value || typeof value !== 'object') return '';
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return typeof descriptor?.value === 'string' ? descriptor.value : '';
}

function originalDescription(field) {
  const description = ownText(field, 'description');
  if (description.trim()) return description;
  return ownText(field, 'comment').replace(/^\s*[#;]+\s?/, '');
}

function labelLookup(key) {
  // Separating a key's words is used only to look up an existing translation.
  // Unrecognized keys are returned unchanged, including punctuation and casing.
  return key.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ').trim().replace(/\s+/g, ' ').toLowerCase();
}

function translateDescription(description) {
  if (!description || description.length > 12000 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(description)) {
    return null;
  }
  const trimmed = description.trim();
  const exact = DESCRIPTIONS_DE.get(trimmed)
    ?? DESCRIPTIONS_DE.get(trimmed.replace(/[ \t\r\n]+/g, ' '));
  if (exact !== undefined) return exact;
  for (const { pattern, translate } of NUMERIC_PATTERNS) {
    const match = pattern.exec(trimmed);
    if (match) return translate(match);
  }
  // A multiline block is translated only when every nonempty line is known.
  // One unknown line keeps the complete original block, avoiding mixed meanings.
  if (trimmed.includes('\n')) {
    const lines = description.split(/\r?\n/), translated = [];
    for (const line of lines) {
      if (!line.trim()) { translated.push(''); continue; }
      const value = DESCRIPTIONS_DE.get(line.trim());
      if (value === undefined) return null;
      translated.push(value);
    }
    return translated.join('\n');
  }
  return null;
}

function localizeField(field, language = 'de') {
  const key = ownText(field, 'key'), description = originalDescription(field);
  if (language !== 'de') {
    return { label: key, description, translated: false, labelTranslated: false, method: 'original' };
  }
  const translatedLabel = key.length <= 500 ? LABELS_DE.get(labelLookup(key)) : undefined;
  const translatedDescription = translateDescription(description);
  return {
    label: translatedLabel ?? key,
    description: translatedDescription ?? description,
    translated: translatedDescription !== null,
    labelTranslated: translatedLabel !== undefined,
    method: translatedDescription !== null ? 'bundled' : 'original'
  };
}

const STRINGS = {
  de: {
    settingType: 'Datentyp', restartRequired: 'Neustart kann erforderlich sein.',
    allowedRange: 'Zulässiger Wertebereich', noRangeDeclared: 'Kein gültiger Wertebereich in der Datei angegeben.',
    notTranslated: 'Nicht übersetzt', descriptionMissing: 'Keine Beschreibung in der Datei angegeben.',
    unsupportedLanguageFallback: 'Diese Systemsprache wird noch nicht unterstützt. Englisch wird verwendet; Modtexte bleiben im Original.',
    description: 'Beschreibung', originalDescription: 'Originalbeschreibung',
    originalKey: 'Originalschlüssel', defaultValue: 'Standardwert', range: 'Wertebereich',
    allowedValues: 'Zulässige Werte', minimum: 'Minimum', maximum: 'Maximum',
    value: 'Wert', type: 'Datentyp', unit: 'Einheit', general: 'Allgemein',
    personal: 'Persönliche Einstellung', resetDefault: 'Auf Standardwert zurücksetzen',
    noDescription: 'Keine Beschreibung in der Datei angegeben.',
    noRange: 'Kein gültiger Wertebereich in der Datei angegeben.',
    originalText: 'Originaltext', localTranslation: 'Lokal übersetzt',
    untranslatedDescription: 'Originalbeschreibung – lokale Übersetzung nicht verfügbar.',
    translationNote: 'Unbekannte Beschreibungen bleiben im Original. Werte und Grenzen werden nicht übersetzt.',
    unsupportedLanguage: 'Diese Systemsprache wird im Konfigurationseditor noch nicht unterstützt. Die Anzeige verwendet Englisch; Modtexte bleiben im Original.',
    language: 'Darstellungssprache der Konfigurationen', systemLanguage: 'Systemsprache verwenden',
    german: 'Deutsch', english: 'English', formEditor: 'Einfach',
    rawEditor: 'Textdatei', save: 'Speichern', cancel: 'Abbrechen',
    yes: 'Ja', no: 'Nein', enabled: 'Aktiviert', disabled: 'Deaktiviert',
    fieldHelp: 'Beschreibungen, Standardwerte und Grenzen stammen aus der Config-Datei.',
    notSpecified: 'Nicht angegeben', constraintsWarning: 'Ungültige oder widersprüchliche Metadaten – Originalbeschreibung prüfen.'
  },
  en: {
    settingType: 'Setting type', restartRequired: 'A restart may be required.',
    allowedRange: 'Allowed range', noRangeDeclared: 'No valid value range is provided in the file.',
    notTranslated: 'Not translated', descriptionMissing: 'No description is provided in the file.',
    unsupportedLanguageFallback: 'This system language is not yet supported. English is used; mod text remains original.',
    description: 'Description', originalDescription: 'Original description',
    originalKey: 'Original key', defaultValue: 'Default value', range: 'Value range',
    allowedValues: 'Allowed values', minimum: 'Minimum', maximum: 'Maximum',
    value: 'Value', type: 'Data type', unit: 'Unit', general: 'General',
    personal: 'Personal setting', resetDefault: 'Reset to default',
    noDescription: 'No description is provided in the file.',
    noRange: 'No valid value range is provided in the file.',
    originalText: 'Original text', localTranslation: 'Translated locally',
    untranslatedDescription: 'Original description — local translation unavailable.',
    translationNote: 'Unknown descriptions remain in their original language. Values and limits are not translated.',
    unsupportedLanguage: 'This system language is not yet supported in the configuration editor. The display uses English; mod text stays in its original language.',
    language: 'Configuration display language', systemLanguage: 'Use system language',
    german: 'Deutsch', english: 'English', formEditor: 'Simple',
    rawEditor: 'Text file', save: 'Save', cancel: 'Cancel',
    yes: 'Yes', no: 'No', enabled: 'Enabled', disabled: 'Disabled',
    fieldHelp: 'Descriptions, defaults and limits come from the configuration file.',
    notSpecified: 'Not specified', constraintsWarning: 'Invalid or conflicting metadata — check the original description.'
  }
};

// Translate only messages emitted by the configuration parser/editor. Provider
// text, keys, numeric literals and unrecognized failures remain unchanged.
const CONFIG_ISSUES_EN = new Map([
  ['Die Grenzen einzelner String-Auswahlwerte sind im Kommentar nicht eindeutig. Der Originaltext bleibt maßgeblich.', 'The boundaries of individual string options are ambiguous in this comment. Refer to the original text.'],
  ['Dieser Schlüssel kommt im Abschnitt mehrfach vor. Bitte die Textdatei bearbeiten.', 'This key occurs more than once in this section. Edit the text file.'],
  ['Ungültiger Konfigurationstext.', 'Invalid configuration text.'],
  ['Die Konfiguration enthält zu viele einfache Felder.', 'The configuration contains too many simple fields.'],
  ['Bitte true oder false verwenden.', 'Use true or false.'],
  ['Dieser Datentyp verlangt eine ganze Zahl.', 'This data type requires a whole number.'],
  ['Der Wert liegt außerhalb des Zahlenbereichs dieses Datentyps.', 'The value is outside the numeric range of this data type.'],
  ['Bitte eine ganze Zahl eingeben.', 'Enter a whole number.'],
  ['Bitte eine gültige endliche Zahl eingeben.', 'Enter a valid finite number.'],
  ['Der deklarierte Wertebereich verlangt einen Zahlenwert.', 'The declared range requires a numeric value.'],
  ['Bitte einen der deklarierten Auswahlwerte verwenden.', 'Use one of the declared options.'],
  ['Ungültiger Einstellungswert.', 'Invalid setting value.'],
  ['Mehrzeilige Werte bitte im Texteditor bearbeiten.', 'Edit multiline values in the text editor.'],
  ['Diesen Wert bitte im Texteditor bearbeiten.', 'Edit this value in the text editor.'],
  ['Dieser Text braucht explizite Anführungszeichen. Bitte den Texteditor verwenden.', 'This text requires explicit quotation marks. Use the text editor.'],
  ['Ungültige Einstellungsänderungen.', 'Invalid setting changes.'],
  ['Das Formular ist veraltet oder verweist auf ein anderes Feld. Datei neu öffnen.', 'The form is outdated or refers to a different field. Reopen the file.'],
  ['Dieses Feld muss im Texteditor bearbeitet werden.', 'This field must be edited in the text editor.'],
  ['Der neue Wert kann nicht als einfacher deklarierter Wert geprüft werden.', 'The new value cannot be validated as a simple declared value.'],
  ['Der deklarierte Wertebereich kann nicht eindeutig gelesen werden.', 'The declared value range cannot be read unambiguously.'],
  ['Die Auswahlliste kann nicht eindeutig gelesen werden.', 'The list of options cannot be read unambiguously.'],
  ['Der Standardwert passt nicht eindeutig zur deklarierten Auswahlliste.', 'The default value does not unambiguously match the declared options.'],
  ['Die Datei wurde inzwischen geändert. Bitte neu laden, bevor du speicherst.', 'The file has changed. Reload it before saving.']
]);
const RANGE_ISSUE_DE = new RegExp('^Zulässig sind Werte von ' + NUMERIC_LITERAL
  + ' bis ' + NUMERIC_LITERAL + ' \\(einschließlich\\)\\.$');

function localizeConfigIssue(message, language = 'de') {
  if (typeof message !== 'string') return '';
  if (language !== 'en' || message.length > 20000) return message;
  const exact = CONFIG_ISSUES_EN.get(message);
  if (exact !== undefined) return exact;
  // Searching known suffixes preserves complete keys, including keys with ': '.
  // This avoids splitting or translating any part of the user-defined key.
  for (const [original, translation] of CONFIG_ISSUES_EN) {
    if (message.endsWith(': ' + original)) {
      return message.slice(0, -original.length) + translation;
    }
  }
  const rangeStart = message.lastIndexOf('Zulässig sind Werte von ');
  if (rangeStart < 0 || (rangeStart > 0 && !message.slice(0, rangeStart).endsWith(': '))) return message;
  const range = RANGE_ISSUE_DE.exec(message.slice(rangeStart));
  return range ? message.slice(0, rangeStart)
    + `Allowed values are from ${range[1]} to ${range[2]} (inclusive).` : message;
}

function configStrings(language = 'de') {
  return { ...STRINGS[language === 'de' ? 'de' : 'en'] };
}

return { resolveConfigLanguage, localizeField, configStrings, localizeConfigIssue };
});
