/**
 * Abgleich mit einem eigenen Server. Jede Person trägt ihren eigenen Speicherort ein;
 * nichts ist fest verdrahtet. Weitere Arten (z. B. WebDAV) implementieren `SyncSpeicher`.
 */
import { gleicheAb, leseDaten, serialisiere, type Daten } from './daten';

export interface GiteaEinstellung {
  typ: 'gitea';
  /** z. B. https://gitea.example.org */
  url: string;
  /** „besitzer/repo“ */
  repo: string;
  /** Pfad der Datei im Repo */
  datei: string;
  /** Persönliches Zugriffstoken (bleibt nur auf dem Gerät) */
  token: string;
}

export type SyncEinstellung = GiteaEinstellung;

export interface FernStand {
  /** Dateiinhalt, null wenn es die Datei noch nicht gibt */
  text: string | null;
  /** Kennung der Fassung (bei Gitea die Blob-SHA); nötig zum Überschreiben */
  version: string | null;
}

export interface SyncSpeicher {
  lade(): Promise<FernStand>;
  /** Schreibt nur, wenn die Fassung auf dem Server noch `version` ist; sonst `KonfliktFehler` */
  speichere(text: string, version: string | null): Promise<string>;
}

export class KonfliktFehler extends Error {
  constructor() {
    super('Die Datei wurde zwischenzeitlich von einem anderen Gerät geändert.');
  }
}

export class SyncFehler extends Error {}

type Fetch = typeof fetch;

function base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function vonBase64(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Prüft die Eingaben und liefert eine verständliche Meldung, sonst null */
export function pruefeGitea(e: GiteaEinstellung): string | null {
  if (!/^https?:\/\/[^/\s]+/i.test(e.url.trim())) return 'Server-Adresse fehlt (z. B. https://gitea.example.org).';
  if (!/^[\w.-]+\/[\w.-]+$/.test(e.repo.trim())) return 'Repository bitte als „besitzer/name“ angeben.';
  if (!e.datei.trim() || e.datei.trim().startsWith('/')) return 'Dateiname fehlt (z. B. arbeitstag.json).';
  if (!e.token.trim()) return 'Zugriffstoken fehlt.';
  return null;
}

/** Gitea-Contents-API: GET/POST/PUT /api/v1/repos/{besitzer}/{repo}/contents/{datei} */
export function giteaSpeicher(e: GiteaEinstellung, f: Fetch = fetch): SyncSpeicher {
  const basis = e.url.trim().replace(/\/+$/, '');
  const pfad = e.datei.trim().split('/').map(encodeURIComponent).join('/');
  const adresse = `${basis}/api/v1/repos/${e.repo.trim()}/contents/${pfad}`;
  const kopf = { Authorization: `token ${e.token.trim()}`, 'Content-Type': 'application/json', Accept: 'application/json' };

  async function anfrage(methode: string, body?: unknown): Promise<Response> {
    try {
      return await f(adresse, { method: methode, headers: kopf, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    } catch {
      // Netzfehler oder vom Browser blockiert (CORS) – beides sieht im Browser gleich aus
      throw new SyncFehler('Server nicht erreichbar (offline, falsche Adresse oder CORS am Server nicht freigegeben).');
    }
  }

  async function fehler(r: Response): Promise<never> {
    if (r.status === 401 || r.status === 403) throw new SyncFehler('Zugriff verweigert: Token prüfen (braucht Lese- und Schreibrecht für Repositories).');
    if (r.status === 404) throw new SyncFehler('Repository nicht gefunden: Adresse und „besitzer/name“ prüfen.');
    if (r.status === 409 || r.status === 412 || r.status === 422) throw new KonfliktFehler();
    let text = '';
    try {
      text = ((await r.json()) as { message?: string }).message ?? '';
    } catch {
      /* egal */
    }
    throw new SyncFehler(`Server meldet Fehler ${r.status}${text ? `: ${text}` : ''}`);
  }

  return {
    async lade() {
      const r = await anfrage('GET');
      if (r.status === 404) {
        // Datei fehlt – oder das ganze Repo? Das Repo selbst prüfen, sonst falsche Meldung „noch leer“
        const repo = await f(`${basis}/api/v1/repos/${e.repo.trim()}`, { headers: kopf, cache: 'no-store' }).catch(() => null);
        if (repo && repo.ok) return { text: null, version: null };
        return fehler(repo ?? r);
      }
      if (!r.ok) return fehler(r);
      const j = (await r.json()) as { content?: string; sha?: string; type?: string };
      if (j.type && j.type !== 'file') throw new SyncFehler('Der Pfad zeigt auf einen Ordner, nicht auf eine Datei.');
      return { text: vonBase64(j.content ?? ''), version: j.sha ?? null };
    },
    async speichere(text, version) {
      const body = { content: base64(text), message: 'Arbeitstag: Abgleich', ...(version ? { sha: version } : {}) };
      const r = await anfrage(version ? 'PUT' : 'POST', body);
      if (!r.ok) return fehler(r);
      const j = (await r.json()) as { content?: { sha?: string } };
      return j.content?.sha ?? '';
    },
  };
}

export function speicherFuer(e: SyncEinstellung, f: Fetch = fetch): SyncSpeicher {
  switch (e.typ) {
    case 'gitea':
      return giteaSpeicher(e, f);
  }
}

export interface SyncErgebnis {
  daten: Daten;
  /** true, wenn sich der lokale Stand durch den Server geändert hat */
  lokalGeaendert: boolean;
  /** true, wenn hochgeladen wurde */
  hochgeladen: boolean;
}

/**
 * Ein Abgleich: Server-Stand holen, mit dem lokalen zusammenführen, Ergebnis zurückschreiben.
 * Hat ein anderes Gerät dazwischen geschrieben, wird bis zu dreimal neu angesetzt.
 */
export async function synchronisiere(lokal: Daten, speicher: SyncSpeicher): Promise<SyncErgebnis> {
  for (let versuch = 0; ; versuch++) {
    const fern = await speicher.lade();
    let fernDaten: Daten | null = null;
    if (fern.text !== null && fern.text.trim() !== '') {
      try {
        fernDaten = leseDaten(fern.text);
      } catch (e) {
        throw new SyncFehler(`Die Datei auf dem Server ist nicht lesbar: ${(e as Error).message}`);
      }
    }
    const zusammen = fernDaten ? gleicheAb(lokal, fernDaten) : lokal;
    const text = serialisiere(zusammen);
    const lokalGeaendert = text !== serialisiere(lokal);
    if (fern.text !== null && fernDaten && text === serialisiere(fernDaten)) {
      return { daten: zusammen, lokalGeaendert, hochgeladen: false };
    }
    try {
      await speicher.speichere(text, fern.version);
      return { daten: zusammen, lokalGeaendert, hochgeladen: true };
    } catch (e) {
      if (e instanceof KonfliktFehler && versuch < 2) continue;
      throw e;
    }
  }
}
