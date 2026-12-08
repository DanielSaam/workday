/** Speicherung im Browser (localStorage). Alles bleibt auf diesem Gerät. */
import { leereDaten, leseDaten, type Daten } from '../core/daten';
import type { SyncEinstellung } from '../core/sync';

const KEY = 'workday.daten';

export function lade(): Daten {
  const roh = localStorage.getItem(KEY);
  if (!roh) return leereDaten();
  try {
    return leseDaten(roh);
  } catch {
    // Beschädigte Daten nicht stillschweigend überschreiben: Kopie ablegen
    localStorage.setItem(`${KEY}.defekt-${Date.now()}`, roh);
    return leereDaten();
  }
}

export function speichere(d: Daten): void {
  localStorage.setItem(KEY, JSON.stringify(d));
}

/** Datei herunterladen bzw. auf dem Handy über das Teilen-Menü weitergeben */
export async function gibDateiAus(name: string, inhalt: string, typ: string): Promise<void> {
  const blob = new Blob([inhalt], { type: typ });
  const file = new File([blob], name, { type: typ });
  const mobil = matchMedia('(pointer: coarse)').matches;
  if (mobil && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Einstellungen für den Abgleich (bleiben auf dem Gerät, nicht in Sicherungen) ----------


const SYNC_KEY = 'workday.sync';
const OFFEN_KEY = 'workday.sync.offen';

export function ladeSync(): SyncEinstellung | null {
  try {
    const e = JSON.parse(localStorage.getItem(SYNC_KEY) ?? 'null');
    return e && e.typ === 'gitea' ? e : null;
  } catch {
    return null;
  }
}

export function speichereSync(e: SyncEinstellung | null): void {
  if (e) localStorage.setItem(SYNC_KEY, JSON.stringify(e));
  else localStorage.removeItem(SYNC_KEY);
}

/** Merkt sich, dass lokale Änderungen noch nicht auf dem Server sind (übersteht Neustart) */
export function setzeOffen(offen: boolean): void {
  if (offen) localStorage.setItem(OFFEN_KEY, '1');
  else localStorage.removeItem(OFFEN_KEY);
}

export function istOffen(): boolean {
  return localStorage.getItem(OFFEN_KEY) === '1';
}
