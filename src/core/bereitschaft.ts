/**
 * Bereitschaftsdienst: Zeiträume (auch über Mitternacht / mehrere Tage) mit Einsätzen.
 * Wird getrennt vom regulären Arbeitstag erfasst und ausgewertet.
 * Zeitpunkte als lokale Zeit im Format „JJJJ-MM-TTTHH:MM“ (wie <input type="datetime-local">).
 */
import { csvFeld, type Daten } from './daten';
import { datumKey, datumKurz, verschiebeDatum } from './zeit';

export interface Einsatz {
  id: string;
  /** Alarmierung bzw. Abfahrt */
  beginn: string;
  art: string;
  nummer: string;
  ort: string;
  anlage: string;
  /** Hinfahrt in Minuten */
  wege: number;
  /** Arbeitszeit vor Ort in Minuten */
  arbeit: number;
  /** Rückfahrt in Minuten */
  rueckweg: number;
  notiz: string;
}

export interface Bereitschaft {
  id: string;
  beginn: string;
  ende: string;
  einsaetze: Einsatz[];
  notiz: string;
  /** Zeitpunkt der letzten Änderung (ms), für den Abgleich zwischen Geräten */
  geaendert?: number;
}

export const ZEITPUNKT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

const zwei = (n: number) => String(n).padStart(2, '0');

/** „2026-12-08T16:00“ → Date (lokale Zeit) */
export function alsDate(s: string): Date {
  const [d, t] = s.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  return new Date(y, mo - 1, da, h, mi);
}

/** Date → „2026-12-08T16:00“ */
export function alsZeitpunkt(d: Date): string {
  return `${datumKey(d)}T${zwei(d.getHours())}:${zwei(d.getMinutes())}`;
}

/** Zeitpunkt + Minuten (echte vergangene Zeit, auch über Sommer-/Winterzeit) */
export function plusMinuten(s: string, min: number): string {
  return alsZeitpunkt(new Date(alsDate(s).getTime() + min * 60000));
}

/** Minuten von a bis b (negativ, wenn b vor a liegt) */
export function minutenZwischen(a: string, b: string): number {
  return Math.round((alsDate(b).getTime() - alsDate(a).getTime()) / 60000);
}

const KURZTAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** „Di 08.12. 16:00“ */
export function zeitpunktText(s: string, mitJahr = false): string {
  const d = alsDate(s);
  const datum = datumKurz(s.slice(0, 10));
  return `${KURZTAGE[d.getDay()]} ${mitJahr ? datum : datum.slice(0, 6)} ${s.slice(11)}`;
}

/** Nur Uhrzeit, mit Datum, wenn es ein anderer Tag als `bezug` ist */
export function uhrzeitText(s: string, bezug: string): string {
  return s.slice(0, 10) === bezug.slice(0, 10) ? s.slice(11) : zeitpunktText(s);
}

export interface EinsatzZeiten {
  /** Ankunft vor Ort */
  ankunft: string;
  /** Ende der Arbeit vor Ort */
  arbeitEnde: string;
  /** Zurück (nach Rückfahrt) */
  zurueck: string;
  /** Wege + Arbeit + Rückweg */
  gesamt: number;
}

export function berechneEinsatz(e: Einsatz): EinsatzZeiten {
  const ankunft = plusMinuten(e.beginn, e.wege);
  const arbeitEnde = plusMinuten(ankunft, e.arbeit);
  return { ankunft, arbeitEnde, zurueck: plusMinuten(arbeitEnde, e.rueckweg), gesamt: e.wege + e.arbeit + e.rueckweg };
}

export interface BereitschaftsMinuten {
  gesamt: number;
  /** Montag bis Freitag */
  werktag: number;
  /** Samstag und Sonntag */
  wochenende: number;
}

/**
 * Dauer der Bereitschaft in Minuten, aufgeteilt nach Werktag und Wochenende.
 * Optional nur der Teil zwischen den Tagen `von` und `bis` (jeweils einschließlich).
 */
export function bereitschaftsMinuten(b: Bereitschaft, von?: string, bis?: string): BereitschaftsMinuten {
  const out = { gesamt: 0, werktag: 0, wochenende: 0 };
  let start = alsDate(b.beginn);
  let ende = alsDate(b.ende);
  if (von) start = new Date(Math.max(start.getTime(), alsDate(`${von}T00:00`).getTime()));
  if (bis) ende = new Date(Math.min(ende.getTime(), alsDate(`${verschiebeDatum(bis, 1)}T00:00`).getTime()));
  let t = start;
  while (t < ende) {
    const naechster = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1);
    const abschnittEnde = naechster < ende ? naechster : ende;
    const min = Math.round((abschnittEnde.getTime() - t.getTime()) / 60000);
    const we = t.getDay() === 0 || t.getDay() === 6;
    out.gesamt += min;
    if (we) out.wochenende += min;
    else out.werktag += min;
    t = abschnittEnde;
  }
  return out;
}

/** Liegt die Bereitschaft (teilweise) zwischen den Tagen `von` und `bis` (einschließlich)? */
export function ueberschneidet(b: Bereitschaft, von: string, bis: string): boolean {
  return b.beginn < `${verschiebeDatum(bis, 1)}T00:00` && b.ende > `${von}T00:00`;
}

/** Bereitschaften, die einen Kalendertag berühren, nach Beginn sortiert */
export function bereitschaftenAm(daten: Daten, datum: string): Bereitschaft[] {
  return sortiert(Object.values(daten.bereitschaften).filter((b) => ueberschneidet(b, datum, datum)));
}

export function sortiert(liste: Bereitschaft[]): Bereitschaft[] {
  return [...liste].sort((a, b) => a.beginn.localeCompare(b.beginn) || a.id.localeCompare(b.id));
}

export interface BereitschaftsAuswertung {
  bereitschaften: Bereitschaft[];
  minuten: BereitschaftsMinuten;
  einsaetze: number;
  wege: number;
  arbeit: number;
  rueckweg: number;
  /** Wege + Arbeit + Rückwege aller Einsätze */
  einsatzzeit: number;
}

/** Summen für einen Zeitraum (Tage `von` bis `bis`); Einsätze zählen nach ihrem Beginn */
export function werteAus(daten: Daten, von: string, bis: string): BereitschaftsAuswertung {
  const out: BereitschaftsAuswertung = { bereitschaften: [], minuten: { gesamt: 0, werktag: 0, wochenende: 0 }, einsaetze: 0, wege: 0, arbeit: 0, rueckweg: 0, einsatzzeit: 0 };
  for (const b of sortiert(Object.values(daten.bereitschaften))) {
    const drin = b.einsaetze.filter((e) => e.beginn.slice(0, 10) >= von && e.beginn.slice(0, 10) <= bis);
    if (!ueberschneidet(b, von, bis) && !drin.length) continue;
    out.bereitschaften.push(b);
    const m = bereitschaftsMinuten(b, von, bis);
    out.minuten.gesamt += m.gesamt;
    out.minuten.werktag += m.werktag;
    out.minuten.wochenende += m.wochenende;
    for (const e of drin) {
      out.einsaetze++;
      out.wege += e.wege;
      out.arbeit += e.arbeit;
      out.rueckweg += e.rueckweg;
    }
  }
  out.einsatzzeit = out.wege + out.arbeit + out.rueckweg;
  return out;
}

/** Vorschlag für eine neue Bereitschaft: Länge und Uhrzeiten wie die letzte, sonst 16:00 bis 07:00 am Folgetag */
export function neueBereitschaft(daten: Daten, datum: string, id: string): Bereitschaft {
  const letzte = sortiert(Object.values(daten.bereitschaften)).at(-1);
  let beginn = `${datum}T16:00`;
  let ende = `${verschiebeDatum(datum, 1)}T07:00`;
  if (letzte && minutenZwischen(letzte.beginn, letzte.ende) > 0) {
    beginn = `${datum}T${letzte.beginn.slice(11)}`;
    const tage = Math.round((alsDate(`${letzte.ende.slice(0, 10)}T00:00`).getTime() - alsDate(`${letzte.beginn.slice(0, 10)}T00:00`).getTime()) / 86400000);
    ende = `${verschiebeDatum(datum, tage)}T${letzte.ende.slice(11)}`;
    if (ende <= beginn) ende = plusMinuten(beginn, minutenZwischen(letzte.beginn, letzte.ende));
  }
  return { id, beginn, ende, einsaetze: [], notiz: '' };
}

const min = (n: number) => String(n);
const stunden = (n: number) => (n / 60).toFixed(2).replace('.', ',');

/**
 * CSV (Semikolon, für Excel auf Deutsch) für die Bereitschaften eines Zeitraums:
 * je Bereitschaft eine Summenzeile, darunter eine Zeile je Einsatz.
 */
export function bereitschaftAlsCsv(daten: Daten, von: string, bis: string): string {
  const kopf = ['Bereitschaft von', 'Bereitschaft bis', 'Typ', 'Nr.', 'Auftragsart', 'Auftragsnummer', 'Örtlichkeit', 'Anlage', 'Beginn', 'Ankunft', 'Wegezeit (min)', 'Arbeit bis', 'Arbeitszeit (min)', 'Rückweg (min)', 'Zurück', 'Einsatzzeit (min)', 'Bereitschaft (h)', 'davon Mo–Fr (h)', 'davon Sa/So (h)', 'Notiz'];
  const zeilen = [kopf];
  const f = (s: string) => `${datumKurz(s.slice(0, 10))} ${s.slice(11)}`;
  const a = werteAus(daten, von, bis);
  for (const b of a.bereitschaften) {
    const m = bereitschaftsMinuten(b, von, bis);
    const drin = b.einsaetze.filter((e) => e.beginn.slice(0, 10) >= von && e.beginn.slice(0, 10) <= bis);
    const summe = drin.reduce((s, e) => s + e.wege + e.arbeit + e.rueckweg, 0);
    zeilen.push([f(b.beginn), f(b.ende), 'Bereitschaft', '', '', '', '', '', '', '', min(drin.reduce((s, e) => s + e.wege, 0)), '', min(drin.reduce((s, e) => s + e.arbeit, 0)), min(drin.reduce((s, e) => s + e.rueckweg, 0)), '', min(summe), stunden(m.gesamt), stunden(m.werktag), stunden(m.wochenende), b.notiz]);
    [...drin]
      .sort((x, y) => x.beginn.localeCompare(y.beginn))
      .forEach((e, i) => {
        const z = berechneEinsatz(e);
        zeilen.push([f(b.beginn), f(b.ende), 'Einsatz', String(i + 1), e.art, e.nummer, e.ort, e.anlage, f(e.beginn), f(z.ankunft), min(e.wege), f(z.arbeitEnde), min(e.arbeit), min(e.rueckweg), f(z.zurueck), min(z.gesamt), '', '', '', e.notiz]);
      });
  }
  return '﻿' + zeilen.map((z) => z.map(csvFeld).join(';')).join('\r\n') + '\r\n';
}
