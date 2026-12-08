import { describe, expect, it } from 'vitest';
import { gleicheAb, leereDaten, leseDaten, serialisiere, type Daten } from '../src/core/daten';
import { giteaSpeicher, KonfliktFehler, synchronisiere, type SyncSpeicher } from '../src/core/sync';
import type { Tag } from '../src/core/zeit';

const tag = (datum: string, geaendert: number, notiz = ''): Tag => ({ datum, start: 420, rueckweg: 0, eintraege: [], notiz, geaendert });

function bestand(tage: Tag[], geloescht: Record<string, number> = {}): Daten {
  const d = leereDaten();
  for (const t of tage) d.tage[t.datum] = t;
  d.geloescht = geloescht;
  return d;
}

describe('Abgleich zweier Geräte', () => {
  it('nimmt Tage beider Seiten, bei gleichem Tag gewinnt die jüngere Änderung', () => {
    const handy = bestand([tag('2026-12-07', 100, 'Handy'), tag('2026-12-08', 300, 'Handy neu')]);
    const pc = bestand([tag('2026-12-08', 200, 'PC alt'), tag('2026-12-09', 100, 'PC')]);
    const r = gleicheAb(handy, pc);
    expect(Object.keys(r.tage).sort()).toEqual(['2026-12-07', '2026-12-08', '2026-12-09']);
    expect(r.tage['2026-12-08'].notiz).toBe('Handy neu');
    expect(gleicheAb(pc, handy).tage['2026-12-08'].notiz).toBe('Handy neu');
  });

  it('gelöschte Tage kommen nicht zurück, später neu angelegte schon', () => {
    const a = bestand([], { '2026-12-08': 500 });
    expect(gleicheAb(a, bestand([tag('2026-12-08', 400)])).tage['2026-12-08']).toBeUndefined();
    expect(gleicheAb(a, bestand([tag('2026-12-08', 600)])).tage['2026-12-08']).toBeDefined();
  });

  it('Einstellungen: jüngere gewinnen', () => {
    const a = leereDaten();
    a.einstellungen.geaendert = 10;
    const b = leereDaten();
    b.einstellungen.geaendert = 20;
    b.einstellungen.auftragsarten = [{ code: 'NI07', bezeichnung: '' }];
    expect(gleicheAb(a, b).einstellungen.auftragsarten[0].code).toBe('NI07');
  });

  it('Löschliste übersteht Speichern und Laden', () => {
    const d = bestand([tag('2026-12-08', 1)], { '2026-12-01': 5 });
    expect(leseDaten(serialisiere(d))).toEqual(d);
  });
});

/** Server im Speicher, der wie Gitea Fassungen prüft */
function testServer(start: string | null = null) {
  let text = start;
  let version = start === null ? null : 'v0';
  let n = 0;
  const s: SyncSpeicher & { text: () => string | null; schreibvorgaenge: number; dazwischen?: () => void } = {
    schreibvorgaenge: 0,
    text: () => text,
    async lade() {
      return { text, version };
    },
    async speichere(neu, v) {
      const d = s.dazwischen;
      s.dazwischen = undefined;
      d?.();
      if (v !== version) throw new KonfliktFehler();
      text = neu;
      version = `v${++n}`;
      s.schreibvorgaenge++;
      return version;
    },
  };
  return s;
}

describe('synchronisiere', () => {
  it('legt die Datei beim ersten Mal an', async () => {
    const server = testServer();
    const lokal = bestand([tag('2026-12-08', 1)]);
    const r = await synchronisiere(lokal, server);
    expect(r.hochgeladen).toBe(true);
    expect(leseDaten(server.text()!).tage['2026-12-08']).toBeDefined();
  });

  it('schreibt nicht, wenn nichts neu ist', async () => {
    const lokal = bestand([tag('2026-12-08', 1)]);
    const server = testServer(serialisiere(lokal));
    const r = await synchronisiere(lokal, server);
    expect(r).toMatchObject({ hochgeladen: false, lokalGeaendert: false });
  });

  it('holt Tage vom Server und lädt eigene hoch', async () => {
    const server = testServer(serialisiere(bestand([tag('2026-12-07', 1, 'PC')])));
    const r = await synchronisiere(bestand([tag('2026-12-08', 1, 'Handy')]), server);
    expect(r.lokalGeaendert).toBe(true);
    expect(Object.keys(leseDaten(server.text()!).tage).sort()).toEqual(['2026-12-07', '2026-12-08']);
  });

  it('schreibt ein anderes Gerät dazwischen, wird neu zusammengeführt', async () => {
    const server = testServer(serialisiere(bestand([])));
    server.dazwischen = () => {
      // anderes Gerät schreibt zwischen Laden und Speichern
      void server.speichere(serialisiere(bestand([tag('2026-12-09', 1, 'Kollege')])), 'v0');
    };
    await synchronisiere(bestand([tag('2026-12-08', 1)]), server);
    expect(Object.keys(leseDaten(server.text()!).tage).sort()).toEqual(['2026-12-08', '2026-12-09']);
  });
});

describe('Gitea-Anbindung', () => {
  it('ruft die Contents-API mit Token auf und kodiert Umlaute', async () => {
    const aufrufe: { url: string; init: RequestInit }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      aufrufe.push({ url, init });
      if (init.method === 'GET') return new Response(JSON.stringify({ type: 'file', sha: 'abc', content: btoa(String.fromCharCode(...new TextEncoder().encode('{"ä":1}'))) }));
      return new Response(JSON.stringify({ content: { sha: 'def' } }), { status: 200 });
    }) as typeof fetch;
    const s = giteaSpeicher({ typ: 'gitea', url: 'https://git.example.org/', repo: 'max/daten', datei: 'arbeit/tag.json', token: 'geheim' }, f);
    expect(await s.lade()).toEqual({ text: '{"ä":1}', version: 'abc' });
    expect(await s.speichere('Öl', 'abc')).toBe('def');
    expect(aufrufe[0].url).toBe('https://git.example.org/api/v1/repos/max/daten/contents/arbeit/tag.json');
    expect((aufrufe[0].init.headers as Record<string, string>).Authorization).toBe('token geheim');
    const body = JSON.parse(aufrufe[1].init.body as string);
    expect(aufrufe[1].init.method).toBe('PUT');
    expect(body.sha).toBe('abc');
    expect(new TextDecoder().decode(Uint8Array.from(atob(body.content), (c) => c.charCodeAt(0)))).toBe('Öl');
  });

  it('meldet fehlende Datei als leer, falsches Token als Fehler', async () => {
    const f404 = (async (url: string) => new Response('{}', { status: url.endsWith('.json') ? 404 : 200 })) as typeof fetch;
    const e = { typ: 'gitea' as const, url: 'https://g.example', repo: 'a/b', datei: 'x.json', token: 't' };
    expect(await giteaSpeicher(e, f404).lade()).toEqual({ text: null, version: null });
    const f401 = (async () => new Response('{}', { status: 401 })) as typeof fetch;
    await expect(giteaSpeicher(e, f401).lade()).rejects.toThrow(/Token/);
  });
});
