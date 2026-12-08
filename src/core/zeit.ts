/**
 * Zeitrechnung für den Arbeitstag: Dauer lesen/schreiben und die Auftragskette berechnen.
 * Alle Zeiten intern in Minuten (Uhrzeit = Minuten seit Mitternacht des Tages).
 */

/** Ein Eintrag im Tagesablauf: Auftrag (Weg + Arbeit) oder Pause. */
export type Eintrag =
  | {
      id: string;
      typ: 'auftrag';
      art: string;
      nummer: string;
      /** Örtlichkeit, z. B. Standort/Gebäude */
      ort: string;
      /** Anlage, z. B. Pumpe P3, Lüftung Halle 2 */
      anlage: string;
      /** Wegezeit in Minuten (Fahrt zum Auftragsort) */
      wege: number;
      /** Arbeitszeit vor Ort in Minuten */
      arbeit: number;
      notiz: string;
    }
  | { id: string; typ: 'pause'; dauer: number; notiz: string };

export interface Tag {
  /** Datum im Format JJJJ-MM-TT */
  datum: string;
  /** Arbeitsbeginn in Minuten seit Mitternacht */
  start: number;
  /** Rückfahrt zum Betrieb / nach Hause nach dem letzten Auftrag (Minuten) */
  rueckweg: number;
  /** Geplantes Arbeitsende (Minuten seit Mitternacht); fehlt = nicht gesetzt */
  ende?: number;
  eintraege: Eintrag[];
  notiz: string;
  /** Zeitpunkt der letzten Änderung (ms), für den Abgleich zwischen Geräten */
  geaendert?: number;
}

export interface Abschnitt {
  von: number;
  bis: number;
}

export interface EintragZeiten {
  id: string;
  /** Fahrt (bei Pause: null) */
  weg: Abschnitt | null;
  /** Arbeit vor Ort bzw. Pause */
  haupt: Abschnitt;
  von: number;
  bis: number;
}

export interface Tagesrechnung {
  eintraege: EintragZeiten[];
  rueckweg: Abschnitt | null;
  /** Uhrzeit Feierabend (Minuten seit Mitternacht, kann über 24:00 hinausgehen) */
  feierabend: number;
  summeWege: number;
  summeArbeit: number;
  summePause: number;
  /** Arbeitszeit inkl. Wege, ohne Pausen */
  gesamt: number;
}

/** Rechnet die Kette: Jeder Eintrag beginnt, wenn der vorige endet. */
export function berechneTag(tag: Tag): Tagesrechnung {
  let t = tag.start;
  let summeWege = 0;
  let summeArbeit = 0;
  let summePause = 0;
  const eintraege: EintragZeiten[] = [];
  for (const e of tag.eintraege) {
    const von = t;
    if (e.typ === 'auftrag') {
      const weg = { von: t, bis: t + e.wege };
      t = weg.bis;
      const haupt = { von: t, bis: t + e.arbeit };
      t = haupt.bis;
      summeWege += e.wege;
      summeArbeit += e.arbeit;
      eintraege.push({ id: e.id, weg, haupt, von, bis: t });
    } else {
      const haupt = { von: t, bis: t + e.dauer };
      t = haupt.bis;
      summePause += e.dauer;
      eintraege.push({ id: e.id, weg: null, haupt, von, bis: t });
    }
  }
  let rueckweg: Abschnitt | null = null;
  if (tag.rueckweg > 0) {
    rueckweg = { von: t, bis: t + tag.rueckweg };
    t = rueckweg.bis;
    summeWege += tag.rueckweg;
  }
  return { eintraege, rueckweg, feierabend: t, summeWege, summeArbeit, summePause, gesamt: summeWege + summeArbeit };
}

/**
 * Zeit vom berechneten Feierabend bis zum geplanten Arbeitsende: positiv = so viel fehlt
 * noch, negativ = Arbeitsende überschritten. Liegt das Arbeitsende vor dem Beginn, gilt der
 * Folgetag (Nachtschicht). Ohne Arbeitsende → null.
 */
export function restBisEnde(tag: Tag, feierabend = berechneTag(tag).feierabend): number | null {
  if (tag.ende === undefined) return null;
  const ende = tag.ende < tag.start ? tag.ende + 1440 : tag.ende;
  return ende - feierabend;
}

/** Minuten seit Mitternacht → „07:30“ (ab 24:00 mit „+1“ für den Folgetag). */
export function uhrzeit(min: number): string {
  const tage = Math.floor(min / 1440);
  const m = ((min % 1440) + 1440) % 1440;
  const s = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return tage > 0 ? `${s} (+${tage})` : s;
}

/** „07:30“ → 450; ungültig → null */
export function leseUhrzeit(text: string): number | null {
  const m = /^\s*(\d{1,2})(?:[:.](\d{2}))?\s*$/.exec(text);
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Dauer in Minuten → „1:30 h“ bzw. „45 min“ */
export function dauer(min: number): string {
  const neg = min < 0;
  const a = Math.abs(Math.round(min));
  const s = a < 60 ? `${a} min` : `${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')} h`;
  return neg ? `−${s}` : s;
}

/** Dauer für ein Eingabefeld: „45“ oder „1:30“ */
export function dauerEingabe(min: number): string {
  return min < 60 ? String(min) : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
}

/**
 * Liest eine Dauer. Erlaubt:
 * „45“ / „45 min“ / „45m“ → 45 Minuten, „1:30“ → 90,
 * „1,5“ / „1.5“ / „1,5h“ / „2h“ / „2 std“ → Stunden, „1h 20“ / „1h20m“ → 80.
 * Leer → 0, ungültig → null.
 */
export function leseDauer(text: string): number | null {
  const s = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (s === '') return 0;
  let m = /^(\d+)\s*(?:m|min)?$/.exec(s);
  if (m) return Number(m[1]);
  m = /^(\d+):(\d{2})\s*h?$/.exec(s);
  if (m) return Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null;
  m = /^(\d+[.,]\d+)\s*(?:h|std)?$/.exec(s) ?? /^(\d+)\s*(?:h|std)$/.exec(s);
  if (m) return Math.round(Number(m[1].replace(',', '.')) * 60);
  m = /^(\d+)\s*(?:h|std)\s*(\d+)\s*(?:m|min)?$/.exec(s);
  if (m) return Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null;
  return null;
}

/** Datum JJJJ-MM-TT für ein Date-Objekt in lokaler Zeit */
export function datumKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** JJJJ-MM-TT ± Tage */
export function verschiebeDatum(key: string, tage: number): string {
  const [y, mo, d] = key.split('-').map(Number);
  return datumKey(new Date(y, mo - 1, d + tage));
}

const WOCHENTAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

/** „Dienstag, 08.12.2026“ */
export function datumLang(key: string): string {
  const [y, mo, d] = key.split('-').map(Number);
  const dt = new Date(y, mo - 1, d);
  return `${WOCHENTAGE[dt.getDay()]}, ${String(d).padStart(2, '0')}.${String(mo).padStart(2, '0')}.${y}`;
}

/** „08.12.2026“ */
export function datumKurz(key: string): string {
  const [y, mo, d] = key.split('-');
  return `${d}.${mo}.${y}`;
}
