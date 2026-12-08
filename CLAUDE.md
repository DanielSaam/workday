# Arbeitstag – Hinweise für Claude

- Sprache: Deutsch (Code-Kommentare, Commits, Oberfläche, Antworten).
- Jeder Push auf `main` veröffentlicht über `.github/workflows/pages.yml` nach GitHub Pages.
- Vor dem Commit: `npm test && npm run typecheck && npm run build`.
- Speicherschlüssel `workday.daten` (localStorage). Datenformat ändern nur abwärtskompatibel
  (`leseDaten` in `src/core/daten.ts`), sonst gehen Sicherungen verloren.
- Rechenlogik gehört nach `src/core` und bekommt Tests; `src/web` ist nur Oberfläche.
