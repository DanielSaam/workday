/**
 * Datenbestand der App: Einstellungen + alle Tage. Prüfen, Zusammenführen, CSV.
 */
import { berechneTag, datumKurz, uhrzeit, type Eintrag, type Tag } from './zeit';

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
  };
}

export function neuerTag(datum: string, e: Einstellungen): Tag {
  return { datum, start: e.standardStart, rueckweg: e.standardRueckweg, eintraege: [], notiz: '' };
}

/** Ein Tag ohne Inhalt muss nicht gespeichert werden. */
export function tagIstLeer(tag: Tag, e: Einstellungen): boolean {
  return tag.eintraege.length === 0 && tag.notiz.trim() === '' && tag.start === e.standardStart && tag.rueckweg === e.standardRueckweg;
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
    eintraege: o.eintraege.map(pruefeEintrag).filter((e): e is Eintrag => e !== null),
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

const csvFeld = (s: string | number) => {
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
  for (const tag of Object.values(daten.tage)) {
    for (const e of tag.eintraege) {
      if (e.typ !== 'auftrag') continue;
      const v = e[feld].trim();
      if (v) zaehler.set(v, (zaehler.get(v) ?? 0) + 1);
    }
  }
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
 * Abgleich zweier Stände (z. B. Gerät und Server). Pro Tag gewinnt die jüngere Änderung,
 * ebenso bei den Einstellungen. Ein Löschen zählt als Änderung, damit gelöschte Tage
 * nicht von einem anderen Gerät zurückkommen. Bei Gleichstand gewinnt `lokal`.
 */
export function gleicheAb(lokal: Daten, fern: Daten): Daten {
  const out = leereDaten();
  const el = lokal.einstellungen.geaendert ?? 0;
  const ef = fern.einstellungen.geaendert ?? 0;
  out.einstellungen = structuredClone(ef > el ? fern.einstellungen : lokal.einstellungen);
  const alle = new Set([...Object.keys(lokal.tage), ...Object.keys(fern.tage), ...Object.keys(lokal.geloescht), ...Object.keys(fern.geloescht)]);
  for (const datum of alle) {
    type Kandidat = { zeit: number; tag: Tag | null };
    const kandidaten: Kandidat[] = [];
    // Reihenfolge = Vorrang bei Gleichstand: lokaler Tag, ferner Tag, Löschungen
    if (lokal.tage[datum]) kandidaten.push({ zeit: lokal.tage[datum].geaendert ?? 0, tag: lokal.tage[datum] });
    if (fern.tage[datum]) kandidaten.push({ zeit: fern.tage[datum].geaendert ?? 0, tag: fern.tage[datum] });
    if (datum in lokal.geloescht) kandidaten.push({ zeit: lokal.geloescht[datum], tag: null });
    if (datum in fern.geloescht) kandidaten.push({ zeit: fern.geloescht[datum], tag: null });
    const sieger = kandidaten.reduce((a, b) => (b.zeit > a.zeit ? b : a));
    if (sieger.tag) out.tage[datum] = structuredClone(sieger.tag);
    else out.geloescht[datum] = sieger.zeit;
  }
  return out;
}

/** Feste Schreibweise (sortierte Tage), damit gleiche Stände gleichen Text ergeben */
export function serialisiere(d: Daten): string {
  const sortiert = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify({ version: d.version, einstellungen: d.einstellungen, tage: sortiert(d.tage), geloescht: sortiert(d.geloescht) }, null, 1);
}
