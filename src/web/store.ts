/** Speicherung im Browser (localStorage). Alles bleibt auf diesem Gerät. */
import { leereDaten, leseDaten, type Daten } from '../core/daten';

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
