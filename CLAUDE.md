# Arbeitstag – Hinweise für Claude

- Sprache: Deutsch (Code-Kommentare, Commits, Oberfläche, Antworten).
- Jeder Push auf `main` veröffentlicht über `.github/workflows/pages.yml` nach GitHub Pages.
- Vor dem Commit: `npm test && npm run typecheck && npm run build`.
- Speicherschlüssel `workday.daten` (localStorage). Datenformat ändern nur abwärtskompatibel
  (`leseDaten` in `src/core/daten.ts`), sonst gehen Sicherungen verloren.
- Rechenlogik gehört nach `src/core` und bekommt Tests; `src/web` ist nur Oberfläche.
- Abgleich: `src/core/sync.ts` (Gitea-Contents-API, erweiterbar über `SyncSpeicher`), Zusammenführen pro Tag
  per Zeitstempel in `gleicheAb` (`src/core/daten.ts`). Jede Änderung an Tagen/Einstellungen muss `geaendert`
  setzen bzw. Löschungen in `geloescht` eintragen, sonst gehen Änderungen beim Abgleich verloren.
  Sync-Zugangsdaten (`workday.sync`) nie in Export/Sicherung aufnehmen.
