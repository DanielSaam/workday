import {
  alsZeitpunkt,
  bereitschaftAlsCsv,
  bereitschaftenAm,
  bereitschaftsMinuten,
  berechneEinsatz,
  neueBereitschaft,
  EINSATZ_ZEITEN,
  folgeZeitpunkt,
  minutenZwischen,
  type EinsatzZeit,
  werteAus,
  zeitpunktText,
  ZEITPUNKT,
  type Bereitschaft,
  type Einsatz,
} from '../core/bereitschaft';
import { alsCsv, fuehreZusammen, gleicheAb, leseDaten, serialisiere, neueId, neuerTag, tagIstLeer, treffer, vorschlaege } from '../core/daten';
import {
  berechneTag,
  datumKey,
  datumKurz,
  datumLang,
  dauer,
  dauerEingabe,
  leseDauer,
  leseUhrzeit,
  uhrzeit,
  verschiebeDatum,
  restBisEnde,
  type Eintrag,
  type Tag,
} from '../core/zeit';
import { gibDateiAus, istOffen, lade, ladeSync, setzeOffen, speichere, speichereSync } from './store';
import { KonfliktFehler, pruefeGitea, speicherFuer, synchronisiere, type SyncEinstellung } from '../core/sync';

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;

const daten = lade();
let sync: SyncEinstellung | null = ladeSync();
let aktuell = datumKey(new Date());
let tag: Tag = holeTag(aktuell);

function holeTag(datum: string): Tag {
  return daten.tage[datum] ? structuredClone(daten.tage[datum]) : neuerTag(datum, daten.einstellungen);
}

/** Speichert den aktuellen Tag (leere Tage werden entfernt) */
function sichere() {
  const jetzt = Date.now();
  if (tagIstLeer(tag, daten.einstellungen)) {
    if (daten.tage[tag.datum]) daten.geloescht[tag.datum] = jetzt;
    delete daten.tage[tag.datum];
  } else {
    tag.geaendert = jetzt;
    daten.tage[tag.datum] = structuredClone(tag);
    delete daten.geloescht[tag.datum];
  }
  speichereLokal();
}

/** Speichert im Gerät und stößt (falls eingerichtet) den Abgleich an */
function speichereLokal() {
  speichere(daten);
  if (sync) {
    setzeOffen(true);
    planeSync();
  }
}

/** Einstellungen geändert: Zeitstempel setzen, damit der Abgleich die neueste Fassung nimmt */
function einstellungGeaendert() {
  daten.einstellungen.geaendert = Date.now();
  speichereLokal();
}

// ---------- Datum ----------

function zeigeDatum() {
  const lang = datumLang(aktuell);
  $('#datum-text').innerHTML = '<span class="wt"></span><span class="wt-kurz"></span>';
  $('#datum-text .wt').textContent = lang;
  $('#datum-text .wt-kurz').textContent = lang.slice(0, 2) + lang.slice(lang.indexOf(','));
  $('.datum').classList.toggle('heute', aktuell === datumKey(new Date()));
  $<HTMLInputElement>('#datum').value = aktuell;
}

function wechsleZu(datum: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) return;
  aktuell = datum;
  tag = holeTag(datum);
  renderAlles();
}

$('#btn-prev').addEventListener('click', () => wechsleZu(verschiebeDatum(aktuell, -1)));
$('#btn-next').addEventListener('click', () => wechsleZu(verschiebeDatum(aktuell, 1)));
$('#btn-heute').addEventListener('click', () => wechsleZu(datumKey(new Date())));
$<HTMLInputElement>('#datum').addEventListener('change', (ev) => wechsleZu((ev.target as HTMLInputElement).value));
// Datumsauswahl öffnen (Chrome zeigt sonst nur bei Klick genau auf das Symbol)
$<HTMLInputElement>('#datum').addEventListener('click', (ev) => {
  try {
    (ev.target as HTMLInputElement).showPicker();
  } catch {
    /* nicht unterstützt */
  }
});

// ---------- Dauer-Eingaben ----------

/** Verknüpft ein Dauerfeld mit einem Wert; Änderungen rechnen sofort neu. */
function bindeDauer(input: HTMLInputElement, lies: () => number, schreib: (v: number) => void, geaendert: () => void = aenderung) {
  const einheit = input.parentElement!.querySelector('.einheit');
  const zeigeEinheit = () => {
    if (einheit) einheit.textContent = /:/.test(input.value) ? 'h' : /[.,]|h|std/i.test(input.value) ? '' : 'min';
  };
  input.addEventListener('input', zeigeEinheit);
  input.value = lies() ? dauerEingabe(lies()) : '';
  zeigeEinheit();
  input.addEventListener('input', () => {
    const v = leseDauer(input.value);
    input.classList.toggle('ungueltig', v === null);
    if (v !== null) {
      schreib(v);
      geaendert();
    }
  });
  input.addEventListener('change', () => {
    if (leseDauer(input.value) !== null) {
      input.value = lies() ? dauerEingabe(lies()) : '';
      input.classList.remove('ungueltig');
    }
    zeigeEinheit();
  });
  // −/+ Knöpfe daneben
  for (const b of input.parentElement!.querySelectorAll<HTMLButtonElement>('button[data-schritt]')) {
    b.addEventListener('click', () => {
      const schritt = Number(b.dataset.schritt);
      const alt = lies();
      // Auf Vielfache der Schrittweite runden, damit krumme Werte „einrasten“
      const neu = Math.max(0, schritt > 0 ? Math.floor(alt / schritt) * schritt + schritt : Math.ceil(alt / -schritt) * -schritt + schritt);
      schreib(neu);
      input.value = neu ? dauerEingabe(neu) : '';
      input.classList.remove('ungueltig');
      zeigeEinheit();
      geaendert();
    });
  }
}

// ---------- Tageskopf ----------

const startInput = $<HTMLInputElement>('#start');
startInput.addEventListener('input', () => {
  const v = leseUhrzeit(startInput.value);
  if (v !== null) {
    tag.start = v;
    aenderung();
  }
});
const endeInput = $<HTMLInputElement>('#ende');
endeInput.addEventListener('input', () => {
  // Leeres Feld = kein Arbeitsende
  const v = endeInput.value.trim() === '' ? undefined : leseUhrzeit(endeInput.value);
  if (v === null) return;
  if (v === undefined) delete tag.ende;
  else tag.ende = v;
  aenderung();
});
const notizInput = $<HTMLTextAreaElement>('#tag-notiz');
notizInput.addEventListener('input', () => {
  tag.notiz = notizInput.value;
  aenderung();
});
bindeDauer(
  $<HTMLInputElement>('#rueckweg'),
  () => tag.rueckweg,
  (v) => (tag.rueckweg = v),
);

function renderKopf() {
  startInput.value = uhrzeit(tag.start);
  endeInput.value = tag.ende !== undefined ? uhrzeit(tag.ende) : '';
  notizInput.value = tag.notiz;
  const rw = $<HTMLInputElement>('#rueckweg');
  rw.value = tag.rueckweg ? dauerEingabe(tag.rueckweg) : '';
  rw.dispatchEvent(new Event('change'));
  rw.classList.remove('ungueltig');
}

// ---------- Einträge ----------

const liste = $<HTMLOListElement>('#eintraege');

function artOptionen(select: HTMLSelectElement, wert: string) {
  select.replaceChildren();
  const arten = [...daten.einstellungen.auftragsarten];
  if (wert && !arten.some((a) => a.code === wert)) arten.push({ code: wert, bezeichnung: '(nicht mehr in der Liste)' });
  for (const a of arten) {
    const o = new Option(a.bezeichnung ? `${a.code} – ${a.bezeichnung}` : a.code, a.code);
    select.add(o);
  }
  select.value = wert;
}

/** Vorschläge für Örtlichkeit und Anlage aus allen bisherigen Aufträgen */
function fuelleVorschlaege() {
  for (const feld of ['ort', 'anlage'] as const) {
    $(`#dl-${feld}`).replaceChildren(...vorschlaege(daten, feld).slice(0, 200).map((v) => new Option(v)));
  }
}

function renderEintraege() {
  fuelleVorschlaege();
  liste.replaceChildren();
  tag.eintraege.forEach((e, i) => {
    const tpl = $<HTMLTemplateElement>(e.typ === 'auftrag' ? '#tpl-auftrag' : '#tpl-pause');
    const li = (tpl.content.firstElementChild as HTMLLIElement).cloneNode(true) as HTMLLIElement;
    li.dataset.id = e.id;
    if (e.typ === 'auftrag') {
      $('.nr', li).textContent = String(tag.eintraege.slice(0, i + 1).filter((x) => x.typ === 'auftrag').length);
      const sel = $<HTMLSelectElement>('.art', li);
      artOptionen(sel, e.art);
      sel.addEventListener('change', () => {
        e.art = sel.value;
        aenderung();
      });
      const nr = $<HTMLInputElement>('.nummer', li);
      nr.value = e.nummer;
      nr.addEventListener('input', () => {
        e.nummer = nr.value.trim();
        aenderung();
      });
      for (const feld of ['ort', 'anlage'] as const) {
        const inp = $<HTMLInputElement>(`.${feld}`, li);
        inp.value = e[feld];
        inp.addEventListener('input', () => {
          e[feld] = inp.value.trim();
          aenderung();
        });
        // Vorschlagsliste erst beim Verlassen auffrischen, damit sie beim Tippen nicht springt
        inp.addEventListener('change', fuelleVorschlaege);
      }
      bindeDauer($<HTMLInputElement>('.wege', li), () => e.wege, (v) => (e.wege = v));
      bindeDauer($<HTMLInputElement>('.arbeit', li), () => e.arbeit, (v) => (e.arbeit = v));
    } else {
      bindeDauer($<HTMLInputElement>('.dauer', li), () => e.dauer, (v) => (e.dauer = v));
    }
    const notiz = $<HTMLInputElement | HTMLTextAreaElement>('.notiz', li);
    notiz.value = e.notiz;
    notiz.addEventListener('input', () => {
      e.notiz = notiz.value;
      aenderung();
    });
    li.querySelector('[data-aktion="hoch"]')!.toggleAttribute('disabled', i === 0);
    li.querySelector('[data-aktion="runter"]')!.toggleAttribute('disabled', i === tag.eintraege.length - 1);
    li.addEventListener('click', (ev) => {
      const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-aktion]');
      if (!b) return;
      const idx = tag.eintraege.findIndex((x) => x.id === e.id);
      if (b.dataset.aktion === 'loeschen') {
        const vorher = structuredClone(tag);
        tag.eintraege.splice(idx, 1);
        meldung(e.typ === 'auftrag' ? `Auftrag ${e.art} ${e.nummer} gelöscht` : 'Pause gelöscht', () => {
          tag = vorher;
          sichere();
          renderEintraege();
          rechne();
        });
      } else {
        const ziel = b.dataset.aktion === 'hoch' ? idx - 1 : idx + 1;
        if (ziel < 0 || ziel >= tag.eintraege.length) return;
        [tag.eintraege[idx], tag.eintraege[ziel]] = [tag.eintraege[ziel], tag.eintraege[idx]];
      }
      sichere();
      renderEintraege();
      rechne();
    });
    liste.append(li);
  });
}

function neuerEintrag(e: Eintrag) {
  tag.eintraege.push(e);
  sichere();
  renderEintraege();
  rechne();
  const li = liste.lastElementChild as HTMLElement;
  li.scrollIntoView({ block: 'center', behavior: 'smooth' });
  (li.querySelector<HTMLInputElement>(e.typ === 'auftrag' ? '.nummer' : '.dauer'))?.focus({ preventScroll: true });
}

$('#btn-auftrag').addEventListener('click', () => {
  // Auftragsart vom letzten Auftrag übernehmen, sonst die erste der Liste
  const letzter = [...tag.eintraege].reverse().find((x) => x.typ === 'auftrag');
  const art = letzter?.typ === 'auftrag' ? letzter.art : (daten.einstellungen.auftragsarten[0]?.code ?? '');
  neuerEintrag({ id: neueId(), typ: 'auftrag', art, nummer: '', ort: '', anlage: '', wege: 0, arbeit: 0, notiz: '' });
});
$('#btn-pause').addEventListener('click', () => neuerEintrag({ id: neueId(), typ: 'pause', dauer: 30, notiz: '' }));

// ---------- Rechnen ----------

const span = (a: { von: number; bis: number }) => `${uhrzeit(a.von)}–${uhrzeit(a.bis)}`;

/** Aktualisiert alle berechneten Uhrzeiten und Summen, ohne Eingabefelder neu aufzubauen */
function rechne() {
  const r = berechneTag(tag);
  for (const z of r.eintraege) {
    const li = liste.querySelector<HTMLElement>(`[data-id="${z.id}"]`);
    if (!li) continue;
    if (z.weg) {
      $('.z-weg', li).textContent = span(z.weg);
      $('.z-arbeit', li).textContent = span(z.haupt);
    } else {
      $('.z-pause', li).textContent = span(z.haupt);
    }
  }
  $('#s-feierabend').textContent = uhrzeit(r.feierabend);
  $('#s-wege').textContent = dauer(r.summeWege);
  $('#s-arbeit').textContent = dauer(r.summeArbeit);
  $('#s-pause').textContent = dauer(r.summePause);
  $('#s-gesamt').textContent = dauer(r.gesamt);
  // Restzeit bis zum geplanten Arbeitsende
  const rest = restBisEnde(tag, r.feierabend);
  $('#s-rest-box').hidden = rest === null;
  const kopf = $('#rest-kopf');
  if (rest === null) kopf.textContent = '';
  else {
    const text = rest > 0 ? `noch ${dauer(rest)}` : rest < 0 ? `${dauer(-rest)} drüber` : 'passt genau';
    kopf.textContent = text;
    kopf.className = `rest ${rest > 0 ? 'offen' : rest < 0 ? 'drueber' : 'genau'}`;
    $('#s-rest-titel').textContent = rest >= 0 ? 'Bis Arbeitsende' : 'Über Arbeitsende';
    const dd = $('#s-rest');
    dd.textContent = rest >= 0 ? dauer(rest) : `+${dauer(-rest)}`;
    dd.className = rest < 0 ? 'minus' : '';
    dd.title = `Arbeitsende ${uhrzeit(tag.ende!)}`;
  }
  const soll = daten.einstellungen.sollzeit;
  $('#s-soll-box').hidden = !soll;
  if (soll) {
    const diff = r.gesamt - soll;
    const dd = $('#s-soll');
    dd.textContent = `${diff > 0 ? '+' : ''}${dauer(diff)}`;
    dd.className = diff >= 0 ? 'plus' : 'minus';
    dd.title = `Soll ${dauer(soll)}`;
  }
}

function aenderung() {
  sichere();
  rechne();
}

function renderAlles() {
  zeigeDatum();
  renderBsHinweis();
  renderKopf();
  renderEintraege();
  rechne();
}

// ---------- Meldung mit Rückgängig ----------

let toastTimer = 0;
function meldung(text: string, rueckgaengig?: () => void) {
  const t = $('#toast');
  // In einen offenen Dialog hängen, sonst liegt die Meldung unter dessen Hintergrund
  const dialoge = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
  (dialoge.length ? dialoge[dialoge.length - 1] : document.body).append(t);
  $('span', t).textContent = text;
  const b = $<HTMLButtonElement>('button', t);
  b.hidden = !rueckgaengig;
  b.onclick = () => {
    t.hidden = true;
    rueckgaengig?.();
  };
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), rueckgaengig ? 6000 : 3500);
}

// ---------- Menü ----------

const menu = $<HTMLDetailsElement>('#menu');
document.addEventListener('click', (ev) => {
  if (menu.open && !menu.contains(ev.target as Node)) menu.open = false;
});
const schliesseMenu = () => (menu.open = false);

$('#btn-export').addEventListener('click', () => {
  schliesseMenu();
  gibDateiAus(`arbeitstag-sicherung-${datumKey(new Date())}.json`, JSON.stringify(daten, null, 1), 'application/json');
});

$('#btn-csv').addEventListener('click', () => {
  schliesseMenu();
  const monat = aktuell.slice(0, 7);
  const csv = alsCsv(daten, `${monat}-01`, `${monat}-31`);
  gibDateiAus(`arbeitstag-${monat}.csv`, csv, 'text/csv');
});

$<HTMLInputElement>('#file-import').addEventListener('change', async (ev) => {
  schliesseMenu();
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const neu = leseDaten(await file.text());
    const vorher = structuredClone(daten);
    const n = fuehreZusammen(daten, neu);
    speichereLokal();
    tag = holeTag(aktuell);
    renderAlles();
    const nb = Object.keys(neu.bereitschaften).length;
    meldung(`${n} ${n === 1 ? 'Tag' : 'Tage'}${nb ? ` und ${nb} ${nb === 1 ? 'Bereitschaft' : 'Bereitschaften'}` : ''} importiert`, () => {
      Object.assign(daten, vorher);
      speichereLokal();
      tag = holeTag(aktuell);
      renderAlles();
    });
  } catch (e) {
    meldung(`Import fehlgeschlagen: ${(e as Error).message}`);
  }
});

$('#btn-tag-loeschen').addEventListener('click', () => {
  schliesseMenu();
  const vorher = structuredClone(tag);
  tag = neuerTag(aktuell, daten.einstellungen);
  sichere();
  renderAlles();
  meldung(`${datumKurz(aktuell)} gelöscht`, () => {
    tag = vorher;
    sichere();
    renderAlles();
  });
});

// ---------- Dialoge ----------

for (const d of document.querySelectorAll<HTMLDialogElement>('dialog')) {
  d.querySelector('[data-schliessen]')?.addEventListener('click', () => d.close());
  // Klick auf den abgedunkelten Hintergrund schließt
  d.addEventListener('click', (ev) => {
    if (ev.target === d) d.close();
  });
}

// Verlauf
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

const verlaufSuche = $<HTMLInputElement>('#verlauf-suche');

function auftragText(e: Eintrag) {
  return e.typ === 'auftrag' ? [[e.art, e.nummer].filter(Boolean).join(' '), e.ort, e.anlage].filter(Boolean).join(' · ') : '';
}

function renderVerlauf() {
  const box = $('#verlauf-liste');
  box.replaceChildren();
  const suche = verlaufSuche.value;
  let monat = '';
  let summe: HTMLElement | null = null;
  let mSumme = 0;
  let anzahl = 0;
  for (const k of Object.keys(daten.tage).sort().reverse()) {
    const t = daten.tage[k];
    const passend = treffer(t, suche);
    if (passend && !passend.length) continue;
    anzahl++;
    const r = berechneTag(t);
    if (k.slice(0, 7) !== monat) {
      monat = k.slice(0, 7);
      mSumme = 0;
      const h = document.createElement('h3');
      h.textContent = `${MONATE[Number(monat.slice(5)) - 1]} ${monat.slice(0, 4)}`;
      summe = document.createElement('span');
      h.append(summe);
      box.append(h);
    }
    // Mit Suche: nur die Zeit der passenden Aufträge (Weg + Arbeit) zählen
    const zeit = passend ? passend.reduce((s, e) => s + (e.typ === 'auftrag' ? e.wege + e.arbeit : 0), 0) : r.gesamt;
    mSumme += zeit;
    summe!.textContent = passend ? `${dauer(mSumme)} (Treffer)` : dauer(mSumme);
    const auftraege = t.eintraege.filter((e) => e.typ === 'auftrag');
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = '<strong></strong><span></span><small></small>';
    b.children[0].textContent = datumLang(k);
    b.children[1].textContent = passend ? dauer(zeit) : `${uhrzeit(t.start)}–${uhrzeit(r.feierabend)} · ${dauer(r.gesamt)}`;
    const klein = b.children[2];
    if (passend) {
      for (const e of passend) {
        const z = document.createElement('span');
        z.className = 'treffer';
        z.textContent = `${auftragText(e)}${e.typ === 'auftrag' && e.notiz ? ` – ${e.notiz}` : ''}`;
        klein.append(z);
      }
    } else {
      const liste = auftraege.map(auftragText).filter(Boolean).join(', ');
      klein.textContent = `${auftraege.length} ${auftraege.length === 1 ? 'Auftrag' : 'Aufträge'}${liste ? `: ${liste}` : ''}${t.notiz ? ` · ${t.notiz}` : ''}`;
    }
    b.addEventListener('click', () => {
      $<HTMLDialogElement>('#dlg-verlauf').close();
      wechsleZu(k);
    });
    box.append(b);
  }
  if (!anzahl) {
    const p = document.createElement('p');
    p.className = 'leer';
    p.textContent = suche.trim() ? 'Keine Aufträge gefunden.' : 'Noch keine Tage gespeichert.';
    box.append(p);
  }
}

verlaufSuche.addEventListener('input', renderVerlauf);
$('#btn-verlauf').addEventListener('click', () => {
  renderVerlauf();
  $<HTMLDialogElement>('#dlg-verlauf').showModal();
});

// Einstellungen
function renderArten() {
  const ul = $('#arten-liste');
  ul.replaceChildren();
  daten.einstellungen.auftragsarten.forEach((a, i) => {
    const li = document.createElement('li');
    const code = Object.assign(document.createElement('input'), { className: 'code', value: a.code, placeholder: 'NI01' });
    code.setAttribute('aria-label', 'Kürzel');
    const bez = Object.assign(document.createElement('input'), { className: 'bez', value: a.bezeichnung, placeholder: 'Bezeichnung (optional)' });
    bez.setAttribute('aria-label', 'Bezeichnung');
    const del = Object.assign(document.createElement('button'), { type: 'button', className: 'icon', textContent: '✕', title: 'Entfernen' });
    code.addEventListener('input', () => {
      a.code = code.value.trim();
      speichereArten();
    });
    bez.addEventListener('input', () => {
      a.bezeichnung = bez.value;
      speichereArten();
    });
    del.addEventListener('click', () => {
      daten.einstellungen.auftragsarten.splice(i, 1);
      speichereArten();
      renderArten();
    });
    li.append(code, bez, del);
    ul.append(li);
  });
}

function speichereArten() {
  einstellungGeaendert();
}

$('#btn-art-neu').addEventListener('click', () => {
  const arten = daten.einstellungen.auftragsarten;
  // Nächstes Kürzel vorschlagen: NI04 → NI05
  const m = /^(.*?)(\d+)$/.exec(arten.at(-1)?.code ?? '');
  const code = m ? m[1] + String(Number(m[2]) + 1).padStart(m[2].length, '0') : '';
  arten.push({ code, bezeichnung: '' });
  speichereArten();
  renderArten();
  ($('#arten-liste').lastElementChild?.querySelector('input') as HTMLInputElement)?.focus();
});

const eStart = $<HTMLInputElement>('#e-start');
const eRueck = $<HTMLInputElement>('#e-rueckweg');
const eSoll = $<HTMLInputElement>('#e-soll');
const eEnde = $<HTMLInputElement>('#e-ende');
eEnde.addEventListener('input', () => {
  const v = eEnde.value.trim() === '' ? undefined : leseUhrzeit(eEnde.value);
  if (v === null) return;
  if (v === undefined) delete daten.einstellungen.standardEnde;
  else daten.einstellungen.standardEnde = v;
  einstellungGeaendert();
});
eStart.addEventListener('input', () => {
  const v = leseUhrzeit(eStart.value);
  if (v !== null) {
    daten.einstellungen.standardStart = v;
    einstellungGeaendert();
  }
});
eRueck.addEventListener('input', () => {
  const v = leseDauer(eRueck.value);
  eRueck.classList.toggle('ungueltig', v === null);
  if (v !== null) {
    daten.einstellungen.standardRueckweg = v;
    einstellungGeaendert();
  }
});
eSoll.addEventListener('input', () => {
  // Ganze Zahl unter 24 = Stunden („8“), sonst wie jede Dauer
  const s = eSoll.value.trim();
  const v = /^\d{1,2}$/.test(s) && Number(s) < 24 ? Number(s) * 60 : leseDauer(s);
  eSoll.classList.toggle('ungueltig', v === null);
  if (v !== null) {
    daten.einstellungen.sollzeit = v;
    einstellungGeaendert();
    rechne();
  }
});

$('#btn-einstellungen').addEventListener('click', () => {
  schliesseMenu();
  renderArten();
  eStart.value = uhrzeit(daten.einstellungen.standardStart);
  eEnde.value = daten.einstellungen.standardEnde !== undefined ? uhrzeit(daten.einstellungen.standardEnde) : '';
  eRueck.value = daten.einstellungen.standardRueckweg ? dauerEingabe(daten.einstellungen.standardRueckweg) : '';
  const soll = daten.einstellungen.sollzeit;
  eSoll.value = soll ? (soll % 60 === 0 ? String(soll / 60) : dauerEingabe(soll)) : '';
  zeigeSyncFormular();
  $<HTMLDialogElement>('#dlg-einstellungen').showModal();
});
$<HTMLDialogElement>('#dlg-einstellungen').addEventListener('close', () => {
  // Leere Kürzel verwerfen, Auswahllisten aktualisieren
  const vorher = daten.einstellungen.auftragsarten.length;
  daten.einstellungen.auftragsarten = daten.einstellungen.auftragsarten.filter((a) => a.code);
  if (daten.einstellungen.auftragsarten.length !== vorher) einstellungGeaendert();
  if (tagIstLeer(tag, daten.einstellungen) || !daten.tage[tag.datum]) tag = holeTag(aktuell);
  renderAlles();
});

// ---------- Abgleich mit eigenem Server ----------

const syncKnopf = $<HTMLButtonElement>('#btn-sync');
let syncTimer = 0;
let syncLaeuft = false;
let syncNochmal = false;
let letzterFehler = '';
/** Server-Stand für den offenen Tag erst übernehmen, wenn gerade nicht getippt wird */
let neuZeichnenNachEingabe = false;

type SyncZustand = 'ok' | 'offen' | 'laeuft' | 'fehler';
function zeigeSync(zustand: SyncZustand, text?: string) {
  syncKnopf.hidden = !sync;
  syncKnopf.className = `sync-status ${zustand}`;
  const texte: Record<SyncZustand, string> = { ok: 'synchron', offen: 'nicht synchron', laeuft: 'gleiche ab …', fehler: 'Fehler' };
  $('span', syncKnopf).textContent = texte[zustand];
  syncKnopf.title = text ?? (zustand === 'fehler' ? letzterFehler : 'Jetzt abgleichen');
}

function planeSync(ms = 3000) {
  if (!sync) return;
  clearTimeout(syncTimer);
  if (!syncLaeuft) zeigeSync('offen');
  syncTimer = window.setTimeout(() => void gleicheJetztAb(), ms);
}

function tippt(): boolean {
  const a = document.activeElement;
  return !!a && a.closest('main') !== null && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
}

async function gleicheJetztAb(): Promise<boolean> {
  if (!sync) return false;
  clearTimeout(syncTimer);
  if (syncLaeuft) {
    syncNochmal = true;
    return false;
  }
  if (!navigator.onLine) {
    zeigeSync(istOffen() ? 'offen' : 'ok', 'Offline – wird nachgeholt, sobald wieder Netz da ist');
    return false;
  }
  syncLaeuft = true;
  zeigeSync('laeuft');
  try {
    const vorher = serialisiere(daten);
    const tagVorher = JSON.stringify(daten.tage[aktuell] ?? null);
    const r = await synchronisiere(structuredClone(daten), speicherFuer(sync));
    // Während des Abgleichs Getipptes bleibt erhalten (jüngerer Zeitstempel gewinnt)
    const stand = gleicheAb(daten, r.daten);
    const geaendertWaehrenddessen = serialisiere(daten) !== vorher;
    Object.assign(daten, stand);
    speichere(daten);
    setzeOffen(geaendertWaehrenddessen);
    letzterFehler = '';
    if (JSON.stringify(daten.tage[aktuell] ?? null) !== tagVorher && !geaendertWaehrenddessen) {
      if (tippt()) neuZeichnenNachEingabe = true;
      else {
        tag = holeTag(aktuell);
        renderAlles();
      }
    } else if (r.lokalGeaendert) {
      fuelleVorschlaege();
    }
    if (r.lokalGeaendert) bsNachAbgleich();
    zeigeSync(geaendertWaehrenddessen ? 'offen' : 'ok', `Zuletzt abgeglichen ${uhrzeit(new Date().getHours() * 60 + new Date().getMinutes())}`);
    if (geaendertWaehrenddessen) syncNochmal = true;
    return true;
  } catch (e) {
    letzterFehler = e instanceof KonfliktFehler ? 'Andere Geräte schreiben gerade gleichzeitig – später erneut.' : (e as Error).message;
    zeigeSync('fehler');
    return false;
  } finally {
    syncLaeuft = false;
    if (syncNochmal) {
      syncNochmal = false;
      planeSync(1000);
    }
  }
}

document.addEventListener('focusout', () => {
  setTimeout(() => {
    if (neuZeichnenNachEingabe && !tippt()) {
      neuZeichnenNachEingabe = false;
      tag = holeTag(aktuell);
      renderAlles();
    }
  }, 0);
});

syncKnopf.addEventListener('click', async () => {
  const ok = await gleicheJetztAb();
  if (ok) meldung('Abgleich fertig');
  else if (letzterFehler) meldung(`Abgleich fehlgeschlagen: ${letzterFehler}`);
});
window.addEventListener('online', () => planeSync(500));
// Alle 5 Minuten nachsehen, solange die App sichtbar ist (z. B. Änderungen vom PC)
setInterval(() => {
  if (document.visibilityState === 'visible') void gleicheJetztAb();
}, 5 * 60 * 1000);

// Formular in den Einstellungen
const sUrl = $<HTMLInputElement>('#s-url');
const sRepo = $<HTMLInputElement>('#s-repo');
const sDatei = $<HTMLInputElement>('#s-datei');
const sToken = $<HTMLInputElement>('#s-token');
const sMeldung = $('#sync-meldung');
$('.anleitung .origin').textContent = location.origin;

function zeigeSyncFormular() {
  sUrl.value = sync?.url ?? '';
  sRepo.value = sync?.repo ?? '';
  sDatei.value = sync?.datei ?? 'arbeitstag.json';
  sToken.value = sync?.token ?? '';
  $('#btn-sync-aus').hidden = !sync;
  sMeldung.className = 'sync-meldung';
  sMeldung.textContent = sync ? (letzterFehler ? `Letzter Abgleich fehlgeschlagen: ${letzterFehler}` : 'Abgleich ist eingerichtet.') : '';
}

$<HTMLFormElement>('#sync-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const neu: SyncEinstellung = { typ: 'gitea', url: sUrl.value.trim(), repo: sRepo.value.trim(), datei: sDatei.value.trim() || 'arbeitstag.json', token: sToken.value.trim() };
  const problem = pruefeGitea(neu);
  sMeldung.className = 'sync-meldung';
  if (problem) {
    sMeldung.classList.add('fehler');
    sMeldung.textContent = problem;
    return;
  }
  const alt = sync;
  sync = neu;
  setzeOffen(true);
  sMeldung.textContent = 'Verbinde …';
  const ok = await gleicheJetztAb();
  if (ok) {
    speichereSync(neu);
    sMeldung.classList.add('ok');
    sMeldung.textContent = `Verbunden, ${Object.keys(daten.tage).length === 1 ? "1 Tag" : `${Object.keys(daten.tage).length} Tage`} abgeglichen.`;
    $('#btn-sync-aus').hidden = false;
  } else {
    sync = alt;
    if (!alt) zeigeSync('ok');
    syncKnopf.hidden = !sync;
    sMeldung.classList.add('fehler');
    sMeldung.textContent = `Nicht gespeichert: ${letzterFehler || 'Abgleich nicht möglich.'}`;
  }
});

$('#btn-sync-aus').addEventListener('click', () => {
  sync = null;
  speichereSync(null);
  setzeOffen(false);
  syncKnopf.hidden = true;
  zeigeSyncFormular();
  sMeldung.textContent = 'Abgleich ausgeschaltet. Die Daten bleiben auf diesem Gerät und auf dem Server.';
});

// ---------- Bereitschaft (eigene Ansicht, getrennt vom Arbeitstag) ----------

const dlgBsListe = $<HTMLDialogElement>('#dlg-bereitschaft');
const dlgBs = $<HTMLDialogElement>('#dlg-bs-edit');
let bsMonat = aktuell.slice(0, 7);
/** Bereitschaft, die gerade bearbeitet wird */
let bs: Bereitschaft | null = null;

function monatsGrenzen(monat: string): [string, string] {
  const [y, m] = monat.split('-').map(Number);
  return [`${monat}-01`, `${monat}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`];
}

function einsatzText(e: Einsatz) {
  return [[e.art, e.nummer].filter(Boolean).join(' '), e.ort, e.anlage].filter(Boolean).join(' · ');
}

const anzahlEinsaetze = (n: number) => `${n} ${n === 1 ? 'Einsatz' : 'Einsätze'}`;

/** Hinweis über dem Arbeitstag, wenn an diesem Tag Bereitschaft ist */
function renderBsHinweis() {
  const box = $('#bs-hinweis');
  const liste = bereitschaftenAm(daten, aktuell);
  box.hidden = !liste.length;
  box.replaceChildren(
    ...liste.map((b) => {
      const knopf = document.createElement('button');
      knopf.type = 'button';
      knopf.innerHTML = '<strong>🔔 Bereitschaft</strong><span></span><small></small>';
      knopf.children[1].textContent = `${zeitpunktText(b.beginn)} – ${zeitpunktText(b.ende)}`;
      const heute = b.einsaetze.filter((e) => e.anruf.startsWith(aktuell)).length;
      knopf.children[2].textContent = `${anzahlEinsaetze(b.einsaetze.length)}${heute && heute !== b.einsaetze.length ? `, ${heute} an diesem Tag` : ''} · öffnen`;
      knopf.addEventListener('click', () => oeffneBs(b.id));
      return knopf;
    }),
  );
}

function renderBsListe() {
  const [y, m] = bsMonat.split('-').map(Number);
  $('#bs-monat-text').textContent = `${MONATE[m - 1]} ${y}`;
  const [von, bis] = monatsGrenzen(bsMonat);
  const a = werteAus(daten, von, bis);
  $('#bs-s-gesamt').textContent = dauer(a.minuten.gesamt);
  $('#bs-s-werktag').textContent = dauer(a.minuten.werktag);
  $('#bs-s-wochenende').textContent = dauer(a.minuten.wochenende);
  $('#bs-s-anzahl').textContent = String(a.einsaetze);
  $('#bs-s-wege').textContent = dauer(a.anfahrt + a.rueckweg);
  $('#bs-s-arbeit').textContent = dauer(a.arbeit);
  $('#bs-s-einsatz').textContent = dauer(a.einsatzzeit);
  const box = $('#bs-liste');
  box.replaceChildren();
  for (const b of a.bereitschaften) {
    const knopf = document.createElement('button');
    knopf.type = 'button';
    knopf.innerHTML = '<strong></strong><span></span><small></small>';
    knopf.children[0].textContent = `${zeitpunktText(b.beginn)} – ${zeitpunktText(b.ende)}`;
    knopf.children[1].textContent = dauer(bereitschaftsMinuten(b).gesamt);
    const liste = b.einsaetze.map(einsatzText).filter(Boolean).join(', ');
    knopf.children[2].textContent = `${anzahlEinsaetze(b.einsaetze.length)}${liste ? `: ${liste}` : ''}${b.notiz ? ` · ${b.notiz}` : ''}`;
    knopf.addEventListener('click', () => oeffneBs(b.id));
    box.append(knopf);
  }
  if (!a.bereitschaften.length) {
    const p = document.createElement('p');
    p.className = 'leer';
    p.textContent = 'Keine Bereitschaft in diesem Monat.';
    box.append(p);
  }
}

$('#btn-bereitschaft').addEventListener('click', () => {
  bsMonat = aktuell.slice(0, 7);
  renderBsListe();
  dlgBsListe.showModal();
});
$('#bs-prev').addEventListener('click', () => {
  const [y, m] = bsMonat.split('-').map(Number);
  bsMonat = datumKey(new Date(y, m - 2, 1)).slice(0, 7);
  renderBsListe();
});
$('#bs-next').addEventListener('click', () => {
  const [y, m] = bsMonat.split('-').map(Number);
  bsMonat = datumKey(new Date(y, m, 1)).slice(0, 7);
  renderBsListe();
});

function gibBsCsvAus(monat: string) {
  const [von, bis] = monatsGrenzen(monat);
  gibDateiAus(`bereitschaft-${monat}.csv`, bereitschaftAlsCsv(daten, von, bis), 'text/csv');
}
$('#btn-bs-csv').addEventListener('click', () => gibBsCsvAus(bsMonat));
$('#btn-bs-csv-menu').addEventListener('click', () => {
  schliesseMenu();
  gibBsCsvAus(aktuell.slice(0, 7));
});

$('#btn-bs-neu').addEventListener('click', () => {
  // Vorschlag: heute bzw. erster Tag des angezeigten Monats
  const heute = datumKey(new Date());
  const datum = heute.startsWith(bsMonat) ? heute : `${bsMonat}-01`;
  bs = neueBereitschaft(daten, datum, neueId());
  sichereBs();
  oeffneBs(bs.id);
});

/** Speichert die Bereitschaft in Bearbeitung (mit Zeitstempel für den Abgleich) */
function sichereBs() {
  if (!bs) return;
  bs.geaendert = Date.now();
  daten.bereitschaften[bs.id] = structuredClone(bs);
  delete daten.bereitschaftenGeloescht[bs.id];
  speichereLokal();
  renderBsHinweis();
}

function bsAenderung() {
  sichereBs();
  rechneBs();
}

function oeffneBs(id: string) {
  if (!daten.bereitschaften[id]) return;
  bs = structuredClone(daten.bereitschaften[id]);
  renderBs();
  if (!dlgBs.open) dlgBs.showModal();
}

const bsBeginn = $<HTMLInputElement>('#bs-beginn');
const bsEnde = $<HTMLInputElement>('#bs-ende');
const bsNotiz = $<HTMLTextAreaElement>('#bs-notiz');
const bsListe = $<HTMLOListElement>('#bs-einsaetze');

/** Wert eines datetime-local-Felds; leer/halb getippt → null */
const leseZeitpunkt = (input: HTMLInputElement) => {
  const v = input.value.slice(0, 16);
  return ZEITPUNKT.test(v) ? v : null;
};

bsBeginn.addEventListener('input', () => {
  const v = leseZeitpunkt(bsBeginn);
  if (bs && v) {
    bs.beginn = v;
    bsAenderung();
  }
});
bsEnde.addEventListener('input', () => {
  const v = leseZeitpunkt(bsEnde);
  if (bs && v) {
    bs.ende = v;
    bsAenderung();
  }
});
bsNotiz.addEventListener('input', () => {
  if (!bs) return;
  bs.notiz = bsNotiz.value;
  sichereBs();
});

function renderBs() {
  if (!bs) return;
  bsBeginn.value = bs.beginn;
  bsEnde.value = bs.ende;
  bsNotiz.value = bs.notiz;
  renderEinsaetze();
  rechneBs();
}

function renderEinsaetze() {
  if (!bs) return;
  const b = bs;
  fuelleVorschlaege();
  b.einsaetze.sort((x, y) => x.anruf.localeCompare(y.anruf));
  bsListe.replaceChildren();
  $('#bs-keine').hidden = b.einsaetze.length > 0;
  b.einsaetze.forEach((e, i) => {
    const li = ($<HTMLTemplateElement>('#tpl-einsatz').content.firstElementChild as HTMLLIElement).cloneNode(true) as HTMLLIElement;
    li.dataset.id = e.id;
    $('.nr', li).textContent = String(i + 1);
    const sel = $<HTMLSelectElement>('.art', li);
    artOptionen(sel, e.art);
    sel.addEventListener('change', () => {
      e.art = sel.value;
      sichereBs();
    });
    // Zeitpunkte: Anruf mit Datum, die übrigen nur Uhrzeit (über Mitternacht → Folgetag)
    const felder = Object.fromEntries(EINSATZ_ZEITEN.map((k) => [k, $<HTMLInputElement>(`.t-${k}`, li)])) as Record<EinsatzZeit, HTMLInputElement>;
    felder.anruf.value = e.anruf;
    for (const k of EINSATZ_ZEITEN.slice(1)) felder[k].value = e[k].slice(11);
    const uebernimm = () => {
      const anruf = leseZeitpunkt(felder.anruf);
      if (!anruf) return;
      e.anruf = anruf;
      let vorher = anruf;
      for (const k of EINSATZ_ZEITEN.slice(1)) {
        const uhr = felder[k].value.slice(0, 5);
        e[k] = /^\d{2}:\d{2}$/.test(uhr) ? folgeZeitpunkt(vorher, uhr) : '';
        if (e[k]) vorher = e[k];
      }
      bsAenderung();
    };
    for (const k of EINSATZ_ZEITEN) felder[k].addEventListener('input', uebernimm);
    for (const knopf of li.querySelectorAll<HTMLButtonElement>('button.jetzt')) {
      knopf.addEventListener('click', (ev) => {
        ev.preventDefault();
        const k = knopf.dataset.zeit as EinsatzZeit;
        const jetzt = alsZeitpunkt(new Date());
        felder[k].value = k === 'anruf' ? jetzt : jetzt.slice(11);
        uebernimm();
      });
    }
    for (const feld of ['nummer', 'ort', 'anlage'] as const) {
      const inp = $<HTMLInputElement>(`.${feld}`, li);
      inp.value = e[feld];
      inp.addEventListener('input', () => {
        e[feld] = inp.value.trim();
        sichereBs();
      });
      if (feld !== 'nummer') inp.addEventListener('change', fuelleVorschlaege);
    }
    const notiz = $<HTMLTextAreaElement>('.notiz', li);
    notiz.value = e.notiz;
    notiz.addEventListener('input', () => {
      e.notiz = notiz.value;
      sichereBs();
    });
    $('[data-aktion="loeschen"]', li).addEventListener('click', () => {
      const vorher = structuredClone(b);
      b.einsaetze = b.einsaetze.filter((x) => x.id !== e.id);
      bsAenderung();
      renderEinsaetze();
      meldung(`Einsatz ${einsatzText(e) || i + 1} gelöscht`, () => {
        if (bs?.id !== vorher.id) return;
        bs = vorher;
        sichereBs();
        renderBs();
      });
    });
    bsListe.append(li);
  });
}

/** Berechnete Uhrzeiten, Warnungen und Summen aktualisieren, ohne Felder neu aufzubauen */
function rechneBs() {
  if (!bs) return;
  const ok = bs.ende > bs.beginn;
  bsEnde.classList.toggle('ungueltig', !ok);
  const m = bereitschaftsMinuten(bs);
  $('#bs-dauer').textContent = ok
    ? `Dauer ${dauer(m.gesamt)}${m.wochenende ? ` (Mo–Fr ${dauer(m.werktag)}, Sa/So ${dauer(m.wochenende)})` : ''}`
    : 'Das Ende liegt vor dem Beginn.';
  let wege = 0;
  let arbeit = 0;
  for (const e of bs.einsaetze) {
    const z = berechneEinsatz(e);
    wege += z.anfahrt + z.rueckweg;
    arbeit += z.arbeit;
    const li = bsListe.querySelector<HTMLElement>(`[data-id="${e.id}"]`);
    if (!li) continue;
    // Neben jedem Zeitpunkt: Dauer seit dem vorigen, bei anderem Tag das Datum
    let vorher = e.anruf;
    for (const k of EINSATZ_ZEITEN.slice(1)) {
      const info = $(`.i-${k}`, li);
      if (!e[k]) {
        info.textContent = '';
        continue;
      }
      const m = minutenZwischen(vorher, e[k]);
      const tag = e[k].slice(0, 10) !== e.anruf.slice(0, 10) ? ` · ${zeitpunktText(e[k]).slice(0, 9)}` : '';
      info.textContent = `+${dauer(m)}${tag}`;
      info.classList.toggle('lang', m > 12 * 60);
      vorher = e[k];
    }
    const teile = [
      z.anfahrt && `Anfahrt ${dauer(z.anfahrt)}`,
      z.arbeit && `Arbeit ${dauer(z.arbeit)}`,
      z.rueckweg && `Rückweg ${dauer(z.rueckweg)}`,
      `${z.offen ? 'bisher' : 'Gesamt'} ${dauer(z.gesamt)}`,
    ].filter(Boolean);
    $('.einsatz-summe', li).textContent = teile.join(' · ');
    $('.warnung', li).textContent = e.anruf < bs.beginn || e.anruf > bs.ende ? 'außerhalb der Bereitschaft' : '';
  }
  $('#bs-e-anzahl').textContent = String(bs.einsaetze.length);
  $('#bs-e-wege').textContent = dauer(wege);
  $('#bs-e-arbeit').textContent = dauer(arbeit);
  $('#bs-e-gesamt').textContent = dauer(wege + arbeit);
}

$('#btn-einsatz').addEventListener('click', () => {
  if (!bs) return;
  const j = alsZeitpunkt(new Date());
  const letzter = [...bs.einsaetze].sort((a, b) => a.anruf.localeCompare(b.anruf)).at(-1);
  // Während der Bereitschaft: jetzt; sonst nach dem letzten Einsatz bzw. zu Beginn
  const anruf = j >= bs.beginn && j <= bs.ende ? j : letzter ? letzter.ende || letzter.behoben || letzter.vorOrt || letzter.anruf : bs.beginn;
  const art = letzter?.art ?? daten.einstellungen.auftragsarten[0]?.code ?? '';
  const e: Einsatz = { id: neueId(), anruf, vorOrt: '', behoben: '', ende: '', art, nummer: '', ort: '', anlage: '', notiz: '' };
  bs.einsaetze.push(e);
  sichereBs();
  renderEinsaetze();
  rechneBs();
  const li = bsListe.querySelector<HTMLElement>(`[data-id="${e.id}"]`);
  li?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  li?.querySelector<HTMLInputElement>('.nummer')?.focus({ preventScroll: true });
});

$('#btn-bs-fertig').addEventListener('click', () => dlgBs.close());

$('#btn-bs-loeschen').addEventListener('click', () => {
  if (!bs) return;
  const vorher = structuredClone(bs);
  daten.bereitschaftenGeloescht[bs.id] = Date.now();
  delete daten.bereitschaften[bs.id];
  speichereLokal();
  dlgBs.close();
  meldung(`Bereitschaft ${zeitpunktText(vorher.beginn)} gelöscht`, () => {
    bs = vorher;
    sichereBs();
    bs = null;
    if (dlgBsListe.open) renderBsListe();
  });
});

dlgBs.addEventListener('close', () => {
  bs = null;
  renderBsHinweis();
  if (dlgBsListe.open) renderBsListe();
});

/** Nach dem Abgleich: Ansichten auffrischen; offene Bearbeitung nur, wenn gerade nicht getippt wird */
function bsNachAbgleich() {
  renderBsHinweis();
  if (dlgBsListe.open && !dlgBs.open) renderBsListe();
  if (!bs || !dlgBs.open) return;
  const fern = daten.bereitschaften[bs.id];
  if (!fern) {
    dlgBs.close();
    meldung('Diese Bereitschaft wurde auf einem anderen Gerät gelöscht.');
    return;
  }
  const a = document.activeElement;
  const tipptImDialog = !!a && dlgBs.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
  if (!tipptImDialog && JSON.stringify(fern) !== JSON.stringify(bs)) {
    bs = structuredClone(fern);
    renderBs();
  }
}

// ---------- Start ----------

renderAlles();
if (sync) {
  zeigeSync(istOffen() ? 'offen' : 'ok');
  void gleicheJetztAb();
}

// Nach Mitternacht oder nach langer Pause im Hintergrund: Datum der Leiste aktualisieren und abgleichen
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    zeigeDatum();
    void gleicheJetztAb();
  } else if (sync && istOffen()) {
    // Beim Wegwischen der App noch schnell hochladen
    void gleicheJetztAb();
  }
});

// Offline-Betrieb und Installation als App (nur im fertigen Build, nicht im Entwicklungsserver)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
