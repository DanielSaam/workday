/**
 * Datenbestand der App: Einstellungen + alle Tage. Prüfen, Zusammenführen, CSV.
 */
import { berechneTag, datumKurz, uhrzeit, type Eintrag, type Tag } from './zeit';
import { einsatzAusDauern, ZEITPUNKT, type Bereitschaft, type Einsatz } from './bereitschaft';

export interface Auftragsart {
  code: string;
  bezeichnung: string;
}

export interface Einstellungen {
  auftragsarten: Auftragsart[];
  /** Vorgabe für den Arbeitsbeginn neuer Tage (Minuten seit Mitternacht) */
  standardStart: number;
  /** Vorgabe für die Rückfahrt neuer Tage (Minuten) */
  standardRueckweg: number;
  /** Vorgabe für das Arbeitsende neuer Tage (Minuten); fehlt = keine */
  standardEnde?: number;
  /** Soll-Arbeitszeit pro Tag inkl. Wege, ohne Pausen (Minuten); 0 = aus */
  sollzeit: number;
  /** Zeitpunkt der letzten Änderung (ms), für den Abgleich zwischen Geräten */
  geaendert?: number;
}

export interface Daten {
  version: 1;
  einstellungen: Einstellungen;
  tage: Record<string, Tag>;
  /** Gelöschte Tage mit Zeitpunkt (ms), damit der Abgleich sie nicht zurückholt */
  geloescht: Record<string, number>;
  /** Bereitschaftsdienste nach Kennung (fehlt in älteren Sicherungen) */
  bereitschaften: Record<string, Bereitschaft>;
  /** Gelöschte Bereitschaften mit Zeitpunkt (ms) */
  bereitschaftenGeloescht: Record<string, number>;
}

export const STANDARD_ARTEN: Auftragsart[] = [
  { code: 'NI01', bezeichnung: '' },
  { code: 'NI02', bezeichnung: '' },
  { code: 'NI03', bezeichnung: '' },
  { code: 'NI04', bezeichnung: '' },
];

export function leereDaten(): Daten {
  return {
    version: 1,
    einstellungen: {
      auftragsarten: STANDARD_ARTEN.map((a) => ({ ...a })),
      standardStart: 7 * 60,
      standardRueckweg: 0,
      sollzeit: 8 * 60,
    },
    tage: {},
    geloescht: {},
    bereitschaften: {},
    bereitschaftenGeloescht: {},
  };
}

export function neuerTag(datum: string, e: Einstellungen): Tag {
  return { datum, start: e.standardStart, rueckweg: e.standardRueckweg, ...(e.standardEnde !== undefined ? { ende: e.standardEnde } : {}), eintraege: [], notiz: '' };
}

/** Ein Tag ohne Inhalt muss nicht gespeichert werden. */
export function tagIstLeer(tag: Tag, e: Einstellungen): boolean {
  return tag.eintraege.length === 0 && tag.notiz.trim() === '' && tag.start === e.standardStart && tag.rueckweg === e.standardRueckweg && tag.ende === e.standardEnde;
}

export function neueId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

const istZahl = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const text = (v: unknown) => (typeof v === 'string' ? v : '');

function pruefeEintrag(v: unknown): Eintrag | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const id = typeof o.id === 'string' && o.id ? o.id : neueId();
  if (o.typ === 'pause') return istZahl(o.dauer) ? { id, typ: 'pause', dauer: Math.round(o.dauer), notiz: text(o.notiz) } : null;
  if (o.typ === 'auftrag' && istZahl(o.wege) && istZahl(o.arbeit)) {
    return { id, typ: 'auftrag', art: text(o.art), nummer: text(o.nummer), ort: text(o.ort), anlage: text(o.anlage), wege: Math.round(o.wege), arbeit: Math.round(o.arbeit), notiz: text(o.notiz) };
  }
  return null;
}

function pruefeTag(datum: string, v: unknown): Tag | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum) || !v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!istZahl(o.start) || o.start >= 1440 || !Array.isArray(o.eintraege)) return null;
  return {
    datum,
    start: Math.round(o.start),
    rueckweg: istZahl(o.rueckweg) ? Math.round(o.rueckweg) : 0,
    ...(istZahl(o.ende) && o.ende < 1440 ? { ende: Math.round(o.ende) } : {}),
    eintraege: o.eintraege.map(pruefeEintrag).filter((e): e is Eintrag => e !== null),
    notiz: text(o.notiz),
    ...(istZahl(o.geaendert) ? { geaendert: o.geaendert } : {}),
  };
}

function pruefeEinsatz(v: unknown): Einsatz | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const zp = (x: unknown) => (typeof x === 'string' && ZEITPUNKT.test(x) ? x : '');
  let zeiten: Pick<Einsatz, 'anruf' | 'vorOrt' | 'behoben' | 'ende'>;
  if (zp(o.anruf)) {
    zeiten = { anruf: zp(o.anruf), vorOrt: zp(o.vorOrt), behoben: zp(o.behoben), ende: zp(o.ende) };
  } else if (zp(o.beginn)) {
    // Erste Fassung (08.12.2026): Beginn + Dauern in Minuten
    const zahl = (x: unknown) => (istZahl(x) ? Math.round(x) : 0);
    zeiten = einsatzAusDauern(zp(o.beginn), zahl(o.wege), zahl(o.arbeit), zahl(o.rueckweg));
  } else return null;
  return {
    id: typeof o.id === 'string' && o.id ? o.id : neueId(),
    ...zeiten,
    art: text(o.art),
    nummer: text(o.nummer),
    ort: text(o.ort),
    anlage: text(o.anlage),
    notiz: text(o.notiz),
  };
}

function pruefeBereitschaft(id: string, v: unknown): Bereitschaft | null {
  if (!id || !v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.beginn !== 'string' || !ZEITPUNKT.test(o.beginn) || typeof o.ende !== 'string' || !ZEITPUNKT.test(o.ende)) return null;
  return {
    id,
    beginn: o.beginn,
    ende: o.ende,
    einsaetze: Array.isArray(o.einsaetze) ? o.einsaetze.map(pruefeEinsatz).filter((e): e is Einsatz => e !== null) : [],
    notiz: text(o.notiz),
    ...(istZahl(o.geaendert) ? { geaendert: o.geaendert } : {}),
  };
}

/** Liest einen gespeicherten oder importierten Bestand; wirft bei unbrauchbaren Daten. */
export function leseDaten(json: string): Daten {
  let roh: unknown;
  try {
    roh = JSON.parse(json);
  } catch {
    throw new Error('Die Datei ist kein gültiges JSON.');
  }
  if (!roh || typeof roh !== 'object' || !('tage' in roh)) throw new Error('Die Datei enthält keine Arbeitstage.');
  const o = roh as Record<string, unknown>;
  const d = leereDaten();
  const e = (o.einstellungen ?? {}) as Record<string, unknown>;
  if (Array.isArray(e.auftragsarten)) {
    const arten = e.auftragsarten
      .filter((a): a is Record<string, unknown> => !!a && typeof a === 'object' && typeof (a as Auftragsart).code === 'string')
      .map((a) => ({ code: String(a.code).trim(), bezeichnung: text(a.bezeichnung) }))
      .filter((a) => a.code !== '');
    if (arten.length) d.einstellungen.auftragsarten = arten;
  }
  if (istZahl(e.standardStart) && e.standardStart < 1440) d.einstellungen.standardStart = e.standardStart;
  if (istZahl(e.standardRueckweg)) d.einstellungen.standardRueckweg = e.standardRueckweg;
  if (istZahl(e.standardEnde) && e.standardEnde < 1440) d.einstellungen.standardEnde = Math.round(e.standardEnde);
  if (istZahl(e.sollzeit)) d.einstellungen.sollzeit = e.sollzeit;
  if (istZahl(e.geaendert)) d.einstellungen.geaendert = e.geaendert;
  if (o.geloescht && typeof o.geloescht === 'object') {
    for (const [datum, t] of Object.entries(o.geloescht as Record<string, unknown>)) if (istZahl(t)) d.geloescht[datum] = t;
  }
  const tage = o.tage && typeof o.tage === 'object' ? (o.tage as Record<string, unknown>) : {};
  for (const [datum, v] of Object.entries(tage)) {
    const t = pruefeTag(datum, v);
    if (t) d.tage[datum] = t;
  }
  if (o.bereitschaften && typeof o.bereitschaften === 'object') {
    for (const [id, v] of Object.entries(o.bereitschaften as Record<string, unknown>)) {
      const b = pruefeBereitschaft(id, v);
      if (b) d.bereitschaften[id] = b;
    }
  }
  if (o.bereitschaftenGeloescht && typeof o.bereitschaftenGeloescht === 'object') {
    for (const [id, t] of Object.entries(o.bereitschaftenGeloescht as Record<string, unknown>)) if (istZahl(t)) d.bereitschaftenGeloescht[id] = t;
  }
  return d;
}

/**
 * Import in den vorhandenen Bestand: Tage aus der Datei ersetzen gleiche Tage,
 * neue Auftragsarten kommen dazu. Liefert die Anzahl übernommener Tage.
 */
export function fuehreZusammen(ziel: Daten, quelle: Daten, jetzt = Date.now()): number {
  let n = 0;
  for (const [datum, tag] of Object.entries(quelle.tage)) {
    // Als neue Änderung markieren, damit der Import auch auf andere Geräte gelangt
    ziel.tage[datum] = { ...tag, geaendert: jetzt };
    delete ziel.geloescht[datum];
    n++;
  }
  for (const [id, b] of Object.entries(quelle.bereitschaften)) {
    ziel.bereitschaften[id] = { ...b, geaendert: jetzt };
    delete ziel.bereitschaftenGeloescht[id];
  }
  const codes = new Set(ziel.einstellungen.auftragsarten.map((a) => a.code));
  let neueArt = false;
  for (const a of quelle.einstellungen.auftragsarten) {
    if (!codes.has(a.code)) {
      ziel.einstellungen.auftragsarten.push(a);
      neueArt = true;
    }
  }
  if (neueArt) ziel.einstellungen.geaendert = jetzt;
  return n;
}

export const csvFeld = (s: string | number) => {
  const t = String(s);
  return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/** CSV (Semikolon, für Excel auf Deutsch): eine Zeile je Eintrag, Zeiten als hh:mm. */
export function alsCsv(daten: Daten, von?: string, bis?: string): string {
  const kopf = ['Datum', 'Nr.', 'Typ', 'Auftragsart', 'Auftragsnummer', 'Örtlichkeit', 'Anlage', 'Fahrt von', 'Fahrt bis', 'Wegezeit (min)', 'Arbeit von', 'Arbeit bis', 'Arbeitszeit (min)', 'Notiz'];
  const zeilen = [kopf];
  const daten_ = Object.keys(daten.tage)
    .filter((k) => (!von || k >= von) && (!bis || k <= bis))
    .sort();
  for (const k of daten_) {
    const tag = daten.tage[k];
    const r = berechneTag(tag);
    tag.eintraege.forEach((e, i) => {
      const z = r.eintraege[i];
      if (e.typ === 'auftrag') {
        zeilen.push([datumKurz(k), String(i + 1), 'Auftrag', e.art, e.nummer, e.ort, e.anlage, uhrzeit(z.weg!.von), uhrzeit(z.weg!.bis), String(e.wege), uhrzeit(z.haupt.von), uhrzeit(z.haupt.bis), String(e.arbeit), e.notiz]);
      } else {
        zeilen.push([datumKurz(k), String(i + 1), 'Pause', '', '', '', '', '', '', '', uhrzeit(z.haupt.von), uhrzeit(z.haupt.bis), String(e.dauer), e.notiz]);
      }
    });
    if (r.rueckweg) zeilen.push([datumKurz(k), '', 'Rückweg', '', '', '', '', uhrzeit(r.rueckweg.von), uhrzeit(r.rueckweg.bis), String(tag.rueckweg), '', '', '', '']);
    zeilen.push([datumKurz(k), '', 'Tag', '', '', '', '', uhrzeit(tag.start), uhrzeit(r.feierabend), String(r.summeWege), '', '', String(r.summeArbeit), tag.notiz]);
  }
  return '﻿' + zeilen.map((z) => z.map(csvFeld).join(';')).join('\r\n') + '\r\n';
}

/** Bisher verwendete Werte eines Auftragsfelds, häufigste zuerst (für Vorschläge beim Tippen). */
export function vorschlaege(daten: Daten, feld: 'ort' | 'anlage' | 'nummer'): string[] {
  const zaehler = new Map<string, number>();
  const zaehle = (v: string) => {
    v = v.trim();
    if (v) zaehler.set(v, (zaehler.get(v) ?? 0) + 1);
  };
  for (const tag of Object.values(daten.tage)) {
    for (const e of tag.eintraege) if (e.typ === 'auftrag') zaehle(e[feld]);
  }
  // Einsätze aus der Bereitschaft liefern ebenfalls Vorschläge
  for (const b of Object.values(daten.bereitschaften)) for (const e of b.einsaetze) zaehle(e[feld]);
  return [...zaehler].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de')).map(([v]) => v);
}

/** Text eines Auftrags, in dem die Suche im Verlauf sucht */
export function suchtext(e: Eintrag): string {
  return e.typ === 'auftrag' ? [e.art, e.nummer, e.ort, e.anlage, e.notiz].join(' ').toLowerCase() : '';
}

/**
 * Aufträge eines Tages, die zur Suche passen (alle Wörter müssen vorkommen).
 * Leere Suche → null (= kein Filter).
 */
export function treffer(tag: Tag, suche: string): Eintrag[] | null {
  const woerter = suche.toLowerCase().split(/\s+/).filter(Boolean);
  if (!woerter.length) return null;
  const tagText = tag.notiz.toLowerCase();
  return tag.eintraege.filter((e) => {
    if (e.typ !== 'auftrag') return false;
    const t = suchtext(e) + ' ' + tagText;
    return woerter.every((w) => t.includes(w));
  });
}

/**
 * Abgleich zweier Stände (z. B. Gerät und Server). Pro Tag bzw. pro Bereitschaft gewinnt die
 * jüngere Änderung, ebenso bei den Einstellungen. Ein Löschen zählt als Änderung, damit
 * Gelöschtes nicht von einem anderen Gerät zurückkommt. Bei Gleichstand gewinnt `lokal`.
 */
export function gleicheAb(lokal: Daten, fern: Daten): Daten {
  const out = leereDaten();
  const el = lokal.einstellungen.geaendert ?? 0;
  const ef = fern.einstellungen.geaendert ?? 0;
  out.einstellungen = structuredClone(ef > el ? fern.einstellungen : lokal.einstellungen);
  [out.tage, out.geloescht] = gleicheSammlungAb(lokal.tage, lokal.geloescht, fern.tage, fern.geloescht);
  [out.bereitschaften, out.bereitschaftenGeloescht] = gleicheSammlungAb(lokal.bereitschaften, lokal.bereitschaftenGeloescht, fern.bereitschaften, fern.bereitschaftenGeloescht);
  return out;
}

function gleicheSammlungAb<T extends { geaendert?: number }>(
  lokal: Record<string, T>,
  lokalWeg: Record<string, number>,
  fern: Record<string, T>,
  fernWeg: Record<string, number>,
): [Record<string, T>, Record<string, number>] {
  const werte: Record<string, T> = {};
  const weg: Record<string, number> = {};
  const alle = new Set([...Object.keys(lokal), ...Object.keys(fern), ...Object.keys(lokalWeg), ...Object.keys(fernWeg)]);
  for (const k of alle) {
    type Kandidat = { zeit: number; wert: T | null };
    const kandidaten: Kandidat[] = [];
    // Reihenfolge = Vorrang bei Gleichstand: lokal, fern, Löschungen
    if (lokal[k]) kandidaten.push({ zeit: lokal[k].geaendert ?? 0, wert: lokal[k] });
    if (fern[k]) kandidaten.push({ zeit: fern[k].geaendert ?? 0, wert: fern[k] });
    if (k in lokalWeg) kandidaten.push({ zeit: lokalWeg[k], wert: null });
    if (k in fernWeg) kandidaten.push({ zeit: fernWeg[k], wert: null });
    const sieger = kandidaten.reduce((a, b) => (b.zeit > a.zeit ? b : a));
    if (sieger.wert) werte[k] = structuredClone(sieger.wert);
    else weg[k] = sieger.zeit;
  }
  return [werte, weg];
}

/** Feste Schreibweise (sortierte Tage), damit gleiche Stände gleichen Text ergeben */
export function serialisiere(d: Daten): string {
  const sortiert = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify(
    {
      version: d.version,
      einstellungen: d.einstellungen,
      tage: sortiert(d.tage),
      geloescht: sortiert(d.geloescht),
      bereitschaften: sortiert(d.bereitschaften),
      bereitschaftenGeloescht: sortiert(d.bereitschaftenGeloescht),
    },
    null,
    1,
  );
}
