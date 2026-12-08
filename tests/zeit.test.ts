import { describe, expect, it } from 'vitest';
import { berechneTag, dauer, leseDauer, leseUhrzeit, uhrzeit, verschiebeDatum, datumLang, restBisEnde, type Tag } from '../src/core/zeit';
import { alsCsv, fuehreZusammen, leereDaten, leseDaten, neuerTag, tagIstLeer, treffer, vorschlaege } from '../src/core/daten';

const tag: Tag = {
  datum: '2026-12-08',
  start: 7 * 60,
  rueckweg: 20,
  notiz: '',
  eintraege: [
    { id: 'a', typ: 'auftrag', art: 'NI01', nummer: '4711', ort: 'Werk Nord', anlage: 'Pumpe P3', wege: 25, arbeit: 90, notiz: '' },
    { id: 'p', typ: 'pause', dauer: 30, notiz: '' },
    { id: 'b', typ: 'auftrag', art: 'NI02', nummer: '4712', ort: 'Werk Süd', anlage: 'Lüftung Halle 2', wege: 15, arbeit: 120, notiz: 'Pumpe getauscht' },
  ],
};

describe('Auftragskette', () => {
  it('jeder Eintrag beginnt, wenn der vorige endet', () => {
    const r = berechneTag(tag);
    expect(r.eintraege[0].weg).toEqual({ von: 420, bis: 445 });
    expect(r.eintraege[0].haupt).toEqual({ von: 445, bis: 535 });
    expect(r.eintraege[1].haupt).toEqual({ von: 535, bis: 565 });
    expect(r.eintraege[2].weg).toEqual({ von: 565, bis: 580 });
    expect(r.eintraege[2].haupt).toEqual({ von: 580, bis: 700 });
    expect(r.rueckweg).toEqual({ von: 700, bis: 720 });
    expect(uhrzeit(r.feierabend)).toBe('12:00');
    expect(r.summeWege).toBe(60);
    expect(r.summeArbeit).toBe(210);
    expect(r.summePause).toBe(30);
    expect(r.gesamt).toBe(270);
  });

  it('ohne Einträge ist Feierabend = Start', () => {
    expect(berechneTag({ ...tag, eintraege: [], rueckweg: 0 }).feierabend).toBe(420);
  });
});

describe('Zeiten lesen und schreiben', () => {
  it.each([
    ['45', 45],
    ['45 min', 45],
    ['1:30', 90],
    ['1,5', 90],
    ['0.25', 15],
    ['1,5h', 90],
    ['2 h', 120],
    ['1h 20', 80],
    ['1h20m', 80],
    ['', 0],
    ['abc', null],
    ['1:75', null],
  ])('Dauer %s → %s', (t, m) => expect(leseDauer(t)).toBe(m));

  it('Uhrzeiten', () => {
    expect(leseUhrzeit('6:45')).toBe(405);
    expect(leseUhrzeit('7')).toBe(420);
    expect(leseUhrzeit('25:00')).toBeNull();
    expect(uhrzeit(405)).toBe('06:45');
    expect(uhrzeit(1440 + 30)).toBe('00:30 (+1)');
    expect(dauer(45)).toBe('45 min');
    expect(dauer(135)).toBe('2:15 h');
    expect(dauer(-30)).toBe('−30 min');
  });

  it('Datum', () => {
    expect(verschiebeDatum('2026-12-31', 1)).toBe('2027-01-01');
    expect(datumLang('2026-12-08')).toBe('Dienstag, 08.12.2026');
  });
});

describe('Daten', () => {
  it('Export und Import ergeben denselben Bestand', () => {
    const d = leereDaten();
    d.tage[tag.datum] = tag;
    expect(leseDaten(JSON.stringify(d))).toEqual(d);
  });

  it('Import ersetzt gleiche Tage und ergänzt Auftragsarten', () => {
    const ziel = leereDaten();
    ziel.tage['2026-12-07'] = { ...tag, datum: '2026-12-07' };
    const quelle = leereDaten();
    quelle.tage[tag.datum] = tag;
    quelle.einstellungen.auftragsarten.push({ code: 'NI09', bezeichnung: 'Test' });
    expect(fuehreZusammen(ziel, quelle)).toBe(1);
    expect(Object.keys(ziel.tage).sort()).toEqual(['2026-12-07', '2026-12-08']);
    expect(ziel.einstellungen.auftragsarten.map((a) => a.code)).toContain('NI09');
  });

  it('unbrauchbare Dateien werden abgelehnt', () => {
    expect(() => leseDaten('kein json')).toThrow();
    expect(() => leseDaten('{"a":1}')).toThrow();
  });

  it('CSV enthält Zeiten und maskiert Semikolons', () => {
    const d = leereDaten();
    d.tage[tag.datum] = { ...tag, notiz: 'a; b' };
    const csv = alsCsv(d);
    expect(csv).toContain('08.12.2026;1;Auftrag;NI01;4711;Werk Nord;Pumpe P3;07:00;07:25;25;07:25;08:55;90;');
    expect(csv).toContain('"a; b"');
  });

  it('alte Sicherungen ohne Örtlichkeit/Anlage bleiben lesbar', () => {
    const alt = '{"version":1,"tage":{"2026-12-08":{"start":420,"rueckweg":0,"notiz":"","eintraege":[{"id":"a","typ":"auftrag","art":"NI01","nummer":"1","wege":5,"arbeit":10,"notiz":""}]}}}';
    const e = leseDaten(alt).tage['2026-12-08'].eintraege[0];
    expect(e).toMatchObject({ ort: '', anlage: '', nummer: '1' });
  });

  it('Vorschläge und Suche', () => {
    const d = leereDaten();
    d.tage[tag.datum] = tag;
    d.tage['2026-12-09'] = { ...tag, datum: '2026-12-09', eintraege: [tag.eintraege[0]] };
    expect(vorschlaege(d, 'ort')).toEqual(['Werk Nord', 'Werk Süd']);
    expect(treffer(tag, '')).toBeNull();
    expect(treffer(tag, 'p3')!.map((e) => e.id)).toEqual(['a']);
    expect(treffer(tag, 'werk ni02')!.map((e) => e.id)).toEqual(['b']);
    expect(treffer(tag, 'gibtsnicht')).toEqual([]);
  });
});

describe('Arbeitsende', () => {
  const t = (start: number, ende: number | undefined, arbeit: number): Tag => ({
    datum: '2026-12-08',
    start,
    rueckweg: 0,
    ...(ende !== undefined ? { ende } : {}),
    eintraege: [{ id: 'a', typ: 'auftrag', art: 'NI01', nummer: '', ort: '', anlage: '', wege: 0, arbeit, notiz: '' }],
    notiz: '',
  });

  it('zeigt, wie viel bis zum Arbeitsende fehlt', () => {
    expect(restBisEnde(t(420, 930, 360))).toBe(150);
    expect(restBisEnde(t(420, 930, 540))).toBe(-30);
    expect(restBisEnde(t(420, undefined, 60))).toBeNull();
  });

  it('Arbeitsende vor Beginn gilt für den Folgetag', () => {
    expect(restBisEnde(t(1320, 360, 300))).toBe(180);
  });

  it('Vorgabe für neue Tage und Lesen/Schreiben', () => {
    const d = leereDaten();
    d.einstellungen.standardEnde = 930;
    const neu = neuerTag('2026-12-09', d.einstellungen);
    expect(neu.ende).toBe(930);
    expect(tagIstLeer(neu, d.einstellungen)).toBe(true);
    expect(tagIstLeer({ ...neu, ende: 960 }, d.einstellungen)).toBe(false);
    d.tage['2026-12-09'] = { ...neu, ende: 960 };
    const zurueck = leseDaten(JSON.stringify(d));
    expect(zurueck.tage['2026-12-09'].ende).toBe(960);
    expect(zurueck.einstellungen.standardEnde).toBe(930);
    expect(leseDaten(JSON.stringify(leereDaten())).einstellungen.standardEnde).toBeUndefined();
  });
});
