# CodeDock prüfen

Voraussetzung: Node.js 24 oder neuer. Im Projektordner:

```powershell
npm ci
npm test
npm run lint
npm run build
```

Browser-Tests: `npx playwright install chromium` und `npm run test:e2e`. Die Testbilder unter `tests/` verwenden künstliche Beispielinhalte. Persönliche Screenshots und gerätespezifische QR-Codes gehören nicht ins Repository.

App auf einem echten iPhone prüfen: online installieren, auf «Offline bereit» warten, App schliessen und ohne Verbindung neu öffnen. Einen selbst erstellten Beispielcode zwischen Windows und iPhone in beide Richtungen scannen. Den lokalen Sammlungsstand nicht durch Löschen der Website-Daten zurücksetzen.
