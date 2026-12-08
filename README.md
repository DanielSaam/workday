# Arbeitstag

Webapp zum Protokollieren des Arbeitstags in der Instandhaltung: Aufträge nacheinander
erfassen (Auftragsart, Auftragsnummer, Wegezeit, Arbeitszeit, Notiz), die App rechnet die
Uhrzeiten automatisch durch und zeigt, wann Feierabend ist. Läuft am PC und auf Android,
lässt sich als App installieren und funktioniert nach dem ersten Aufruf auch offline.

## Bedienung

- **Datum** oben wählen (‹ › oder auf das Datum tippen, „Heute“ springt zurück).
- **Arbeitsbeginn** festlegen. Neue Tage starten mit der Vorgabe aus den Einstellungen.
- **Arbeitsende** (optional) eintragen: Daneben und in der blauen Leiste steht, wie viel Zeit bis
  dahin noch fehlt (bzw. wie weit es überschritten ist). Eine Vorgabe gibt es in den Einstellungen.
- **+ Auftrag** legt einen Auftrag an: Auftragsart (NI01, NI02 …), Auftragsnummer,
  Örtlichkeit, Anlage, Wegezeit (Fahrt zum Auftragsort) und Arbeitszeit vor Ort, dazu eine
  Notiz. Für Örtlichkeit und Anlage schlägt die App beim Tippen frühere Einträge vor.
- **+ Pause** fügt eine Pause an der Stelle im Ablauf ein (mit ↑ ↓ verschiebbar).
- **Rückweg** ist die Fahrt nach dem letzten Auftrag (zum Betrieb / nach Hause).
- Jeder Eintrag beginnt, wenn der vorige endet. Neben „Wegezeit“ und „Arbeitszeit“ stehen die
  berechneten Uhrzeiten; unten in der blauen Leiste Feierabend, Summen und der Vergleich zur
  Soll-Arbeitszeit.

Zeiten tippt man als Minuten (`45`), Stunden mit Komma (`1,5`) oder als `1:30`; die − / +
Knöpfe ändern in 5- bzw. 15-Minuten-Schritten. Löschen lässt sich kurz rückgängig machen.

**Verlauf** listet alle gespeicherten Tage mit Beginn, Feierabend und Monatssumme. Das
Suchfeld filtert nach Örtlichkeit, Anlage, Auftragsnummer, Auftragsart und Notizen (alle
Wörter müssen passen, z. B. `halle 3 pumpe`); die Summen zählen dann nur die passenden
Aufträge.

**🔔 Bereitschaft** öffnet eine eigene Ansicht für den Bereitschaftsdienst, getrennt vom
Arbeitstag und dessen Summen. Eine Bereitschaft hat Beginn und Ende (auch über Mitternacht oder
eine ganze Woche) und beliebig viele **Einsätze** mit Auftragsart, Auftragsnummer, Örtlichkeit,
Anlage, Notiz und den Zeitpunkten **1. Anruf, 2. Vor Ort, 3. Behoben, 4. Ende** (je mit „Jetzt“-Knopf;
Uhrzeiten nach Mitternacht zählen automatisch zum Folgetag). Daraus ergeben sich Anfahrt, Arbeit,
Rückweg und Einsatzzeit. Die Monatsübersicht zeigt die
Bereitschaftsstunden (aufgeteilt in Mo–Fr und Sa/So, über Monatsgrenzen hinweg anteilig),
Anzahl der Einsätze sowie Wege-, Arbeits- und Einsatzzeit; „Monat als CSV“ exportiert sie für
Excel. Liegt am gewählten Tag eine Bereitschaft, erscheint sie oben über dem Arbeitstag.

**Menü:** Einstellungen (Auftragsarten bearbeiten, Vorgaben für Arbeitsbeginn, Rückweg,
Soll-Arbeitszeit), Sicherung exportieren/importieren (JSON), Monat als CSV für Excel,
Bereitschaft des Monats als CSV, Tag löschen.

### Wo liegen die Daten?

Im Browser auf dem jeweiligen Gerät (localStorage); an einen Server geht nur etwas, wenn man
den Abgleich (unten) einrichtet. PC und
Handy haben daher getrennte Daten. Zum Sichern oder Übertragen „Sicherung exportieren“ und am
anderen Gerät „Sicherung importieren“: Tage aus der Datei ersetzen gleiche Tage, alle anderen
bleiben.

### Abgleich über eigenen Gitea-Server (optional)

Damit Handy und PC dieselben Daten haben, kann jede Person in den **Einstellungen** ihren
eigenen Gitea-Server eintragen: Server-Adresse, Repository (`besitzer/name`, am besten privat),
Dateiname und ein persönliches Zugriffstoken (Gitea → Einstellungen → Anwendungen, Berechtigung
*repository: Lesen und Schreiben*). Die App speichert dann alles als JSON-Datei in diesem Repo
(Gitea-Contents-API) und gleicht ab: beim Öffnen, ein paar Sekunden nach jeder Änderung, alle
5 Minuten und wenn wieder Netz da ist. Offline Erfasstes wird nachgeholt; der Wolken-Knopf oben
zeigt den Stand und gleicht beim Antippen sofort ab.

Zusammengeführt wird **pro Tag**: Die jüngere Änderung gewinnt, gelöschte Tage kommen nicht
zurück. Nur wenn derselbe Tag auf zwei Geräten gleichzeitig bearbeitet wird, gilt die zuletzt
gemachte Änderung. Das Token bleibt nur im Browser und steht nicht in der exportierten Sicherung.

Der Gitea-Server muss Anfragen von der App-Adresse erlauben (CORS), einmalig in der `app.ini`:

```ini
[cors]
ENABLED = true
ALLOW_DOMAIN = https://danielsaam.github.io
METHODS = GET,HEAD,POST,PUT,OPTIONS
HEADERS = Content-Type,User-Agent,Authorization
```

Danach Gitea neu starten. Weitere Speicherorte (z. B. WebDAV) lassen sich in `src/core/sync.ts`
über die Schnittstelle `SyncSpeicher` ergänzen.

### Als App installieren

- **Android (Chrome):** Seite öffnen → ⋮ → „Zum Startbildschirm hinzufügen“ / „App installieren“.
- **PC (Chrome/Edge):** Installieren-Symbol rechts in der Adressleiste.

## Entwicklung

```sh
npm install
npm run dev        # Entwicklungsserver
npm test           # Rechenlogik prüfen (vitest)
npm run typecheck
npm run build      # fertige Seite in dist/
```

Aufbau wie bei Stromplan: Vite + TypeScript ohne Framework. Rechenlogik in `src/core`
(getestet in `tests/`), Oberfläche in `src/web`. Der Service Worker für den Offline-Betrieb
entsteht beim Build (`vite.config.ts`).

## GitHub Pages

Der Workflow `.github/workflows/pages.yml` testet, baut und veröffentlicht bei jedem Push auf
`main` nach **https://danielsaam.github.io/workday/**.

Einmalig nötig: Repo → **Settings → Pages → Build and deployment → Source: „GitHub Actions“**.
Danach startet jeder Push auf `main` die Veröffentlichung (Fortschritt unter „Actions“). Der
Build nutzt relative Pfade und läuft deshalb unverändert unter dem Unterpfad `/workday/`.

## Ideen für die nächsten Versionen

- Uhrzeit eines Auftrags fest vorgeben (z. B. Termin um 13:00) statt nur Kette
- Wochen-/Monatsübersicht mit Überstundenkonto
- Auftragsnummern aus früheren Tagen vorschlagen
- Druckansicht / PDF eines Tages
