import { describe, expect, it } from 'vitest';
import {
  bereitschaftAlsCsv,
  bereitschaftenAm,
  bereitschaftsMinuten,
  berechneEinsatz,
  neueBereitschaft,
  plusMinuten,
  werteAus,
  type Bereitschaft,
  type Einsatz,
} from '../src/core/bereitschaft';
import { fuehreZusammen, gleicheAb, leereDaten, leseDaten, serialisiere } from '../src/core/daten';

const einsatz = (beginn: string, wege = 30, arbeit = 60, rueckweg = 30): Einsatz => ({
  id: `e-${beginn}`,
  beginn,
  art: 'NI02',
  nummer: '4711',
  ort: 'Halle 2',
  anlage: 'Pumpe P3',
  wege,
  arbeit,
  rueckweg,
  notiz: '',
});

const bs = (id: string, beginn: string, ende: string, einsaetze: Einsatz[] = [], geaendert?: number): Bereitschaft => ({ id, beginn, ende, einsaetze, notiz: '', ...(geaendert ? { geaendert } : {}) });

describe('Bereitschaft rechnen', () => {
  it('rechnet Einsatzzeiten über Mitternacht', () => {
    const z = berechneEinsatz(einsatz('2026-12-08T23:30', 45, 90, 40));
    expect(z.ankunft).toBe('2026-12-09T00:15');
    expect(z.arbeitEnde).toBe('2026-12-09T01:45');
    expect(z.zurueck).toBe('2026-12-09T02:25');
    expect(z.gesamt).toBe(175);
  });

  it('teilt die Dauer in Werktag und Wochenende', () => {
    // Fr 11.12.2026 16:00 bis Mo 14.12.2026 07:00
    const b = bs('a', '2026-12-11T16:00', '2026-12-14T07:00');
    const m = bereitschaftsMinuten(b);
    expect(m.werktag).toBe(8 * 60 + 7 * 60);
    expect(m.wochenende).toBe(48 * 60);
    expect(m.gesamt).toBe(63 * 60);
  });

  it('beschränkt die Dauer auf einen Zeitraum (Monatswechsel)', () => {
    const b = bs('a', '2026-11-30T16:00', '2026-12-01T07:00');
    expect(bereitschaftsMinuten(b, '2026-12-01', '2026-12-31').gesamt).toBe(7 * 60);
    expect(bereitschaftsMinuten(b, '2026-11-01', '2026-11-30').gesamt).toBe(8 * 60);
  });

  it('Ende vor Beginn ergibt 0', () => {
    expect(bereitschaftsMinuten(bs('a', '2026-12-08T16:00', '2026-12-08T07:00')).gesamt).toBe(0);
  });

  it('wertet einen Monat aus', () => {
    const d = leereDaten();
    d.bereitschaften.a = bs('a', '2026-11-30T16:00', '2026-12-01T07:00', [einsatz('2026-11-30T20:00'), einsatz('2026-12-01T02:00', 20, 40, 20)]);
    d.bereitschaften.b = bs('b', '2026-12-15T16:00', '2026-12-16T07:00');
    d.bereitschaften.c = bs('c', '2027-01-05T16:00', '2027-01-06T07:00');
    const a = werteAus(d, '2026-12-01', '2026-12-31');
    expect(a.bereitschaften.map((b) => b.id)).toEqual(['a', 'b']);
    expect(a.minuten.gesamt).toBe(7 * 60 + 15 * 60);
    expect(a.einsaetze).toBe(1);
    expect(a.einsatzzeit).toBe(80);
  });

  it('findet Bereitschaften eines Tages', () => {
    const d = leereDaten();
    d.bereitschaften.a = bs('a', '2026-12-08T16:00', '2026-12-09T07:00');
    expect(bereitschaftenAm(d, '2026-12-08').length).toBe(1);
    expect(bereitschaftenAm(d, '2026-12-09').length).toBe(1);
    expect(bereitschaftenAm(d, '2026-12-10').length).toBe(0);
  });

  it('schlägt die nächste Bereitschaft nach dem Muster der letzten vor', () => {
    const d = leereDaten();
    expect(neueBereitschaft(d, '2026-12-08', 'x')).toMatchObject({ beginn: '2026-12-08T16:00', ende: '2026-12-09T07:00' });
    d.bereitschaften.a = bs('a', '2026-12-04T15:30', '2026-12-11T07:00');
    expect(neueBereitschaft(d, '2026-12-11', 'x')).toMatchObject({ beginn: '2026-12-11T15:30', ende: '2026-12-18T07:00' });
  });

  it('plusMinuten über den Monatswechsel', () => {
    expect(plusMinuten('2026-12-31T23:50', 20)).toBe('2027-01-01T00:10');
  });
});

describe('Bereitschaft im Datenbestand', () => {
  it('ältere Sicherungen ohne Bereitschaft bleiben lesbar', () => {
    const d = leseDaten(JSON.stringify({ version: 1, tage: {}, geloescht: {} }));
    expect(d.bereitschaften).toEqual({});
    expect(d.bereitschaftenGeloescht).toEqual({});
  });

  it('übersteht Speichern und Lesen, verwirft Unbrauchbares', () => {
    const d = leereDaten();
    d.bereitschaften.a = bs('a', '2026-12-08T16:00', '2026-12-09T07:00', [einsatz('2026-12-08T22:00')], 5);
    const roh = JSON.parse(serialisiere(d));
    roh.bereitschaften.kaputt = { beginn: 'gestern' };
    roh.bereitschaften.a.einsaetze.push({ beginn: 'nie' });
    const neu = leseDaten(JSON.stringify(roh));
    expect(Object.keys(neu.bereitschaften)).toEqual(['a']);
    expect(neu.bereitschaften.a).toEqual(d.bereitschaften.a);
  });

  it('Abgleich: jüngere Änderung gewinnt, Löschung kommt nicht zurück', () => {
    const lokal = leereDaten();
    const fern = leereDaten();
    lokal.bereitschaften.a = bs('a', '2026-12-08T16:00', '2026-12-09T07:00', [], 10);
    fern.bereitschaften.a = bs('a', '2026-12-08T17:00', '2026-12-09T07:00', [], 20);
    lokal.bereitschaften.b = bs('b', '2026-12-10T16:00', '2026-12-11T07:00', [], 10);
    fern.bereitschaftenGeloescht.b = 30;
    fern.bereitschaften.c = bs('c', '2026-12-12T16:00', '2026-12-13T07:00', [], 5);
    const r = gleicheAb(lokal, fern);
    expect(r.bereitschaften.a.beginn).toBe('2026-12-08T17:00');
    expect(r.bereitschaften.b).toBeUndefined();
    expect(r.bereitschaftenGeloescht.b).toBe(30);
    expect(r.bereitschaften.c).toBeDefined();
  });

  it('Import übernimmt Bereitschaften', () => {
    const ziel = leereDaten();
    ziel.bereitschaftenGeloescht.a = 1;
    const quelle = leereDaten();
    quelle.bereitschaften.a = bs('a', '2026-12-08T16:00', '2026-12-09T07:00');
    fuehreZusammen(ziel, quelle, 99);
    expect(ziel.bereitschaften.a.geaendert).toBe(99);
    expect(ziel.bereitschaftenGeloescht.a).toBeUndefined();
  });

  it('CSV mit Summen- und Einsatzzeilen', () => {
    const d = leereDaten();
    d.bereitschaften.a = bs('a', '2026-12-08T16:00', '2026-12-09T07:00', [einsatz('2026-12-08T22:00')]);
    const zeilen = bereitschaftAlsCsv(d, '2026-12-01', '2026-12-31').trim().split('\r\n');
    expect(zeilen).toHaveLength(3);
    expect(zeilen[1]).toContain('Bereitschaft;');
    expect(zeilen[1]).toContain(';15,00;15,00;0,00;');
    expect(zeilen[2]).toBe('08.12.2026 16:00;09.12.2026 07:00;Einsatz;1;NI02;4711;Halle 2;Pumpe P3;08.12.2026 22:00;08.12.2026 22:30;30;08.12.2026 23:30;60;30;09.12.2026 00:00;120;;;;');
  });
});
