<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/lockup-dark.svg">
    <img src="assets/brand/lockup-light.svg" alt="CodeDock" height="72">
  </picture>
</p>

Eine persönliche Code-Werkstatt für Windows und iPhone. Erstelle QR-Codes und Barcodes, lies Bilder oder Kameraframes, prüfe Formatwechsel und übertrage Text direkt von Bildschirm zu Kamera. Alle Nutzdaten bleiben auf dem Gerät.


## Starten

Unter Windows mit installiertem Node.js 24 LTS genügt ein Doppelklick auf [Start-CodeDock.cmd](Start-CodeDock.cmd). Beim ersten Start installiert der Starter bei Bedarf die gesperrten Paketversionen und baut die App. Anschliessend öffnet er [CodeDock auf diesem PC](http://127.0.0.1:4188).

```powershell
cd "PFAD_ZU_CODEDOCK"
npm ci
npm run build
npm start
```

Die Build-Artefakte liegen unter `dist/`. Die Entwicklungsansicht startet mit `npm run dev` auf Port 5187. Der Produktionsserver hört auf der Loopback-Adresse. Der [Installationsleitfaden](docs/INSTALL.md) beschreibt den eigenen privaten HTTPS-Port für Tailscale Serve sowie die Installation in Safari, Edge und Chrome.

## Im Alltag

Auf dem Handy öffnet sich **Scannen**, auf dem Desktop **Erstellen**. Die drei Bereiche sind jederzeit über die Navigation erreichbar.

- **Scannen** liest Codes mit der Kamera oder aus einem Bild. Nach einem Treffer stoppt die Kamera. Der Inhalt und die Aktionen «Kopieren», «Nächster Scan», «Als QR zeigen» und «Mehr» ersetzen den Sucher. Unter «Mehr» findest du Speichern, Rohbytes, ECI, GS1 und die geprüfte Formatumwandlung.
- **Erstellen** zeigt beim Tippen direkt einen QR-Code. «Vollbild» vergrössert ihn für das andere Gerät. «Optionen» öffnet alle 14 Formate, Vorlagen, Fehlerkorrektur und Formatberater. PNG und SVG findest du unter «Exportieren».
- **Sammlung** enthält ausdrücklich gespeicherte Codes. Originale und Varianten gehören zusammen. Du kannst sie benennen, bearbeiten, suchen, als Favoriten markieren und über «Backup und Speicher» sichern oder wiederherstellen.

**Zwischen Geräten übertragen:** Auf dem ersten Gerät unter «Erstellen» Text eingeben und «Vollbild» öffnen. Auf dem zweiten Gerät unter «Scannen» die Kamera starten und den Inhalt kopieren. Beide Richtungen funktionieren optisch, einschliesslich führender Nullen, Zeilenumbrüchen und Unicode.

## Was «offline bereit» bedeutet

Die installierte App bestätigt die Bereitschaft nach Prüfung des vollständigen lokalen App-Pakets einschliesslich Decoder, WASM und Schriften. Danach funktionieren die Werkzeuge auch bei ausgeschaltetem Windows-Server, solange der Browser seine Website-Daten behält. Installierte iPhone-App einmal **vom Home-Bildschirm** mit erreichbarem Server öffnen. Den Cache-Status siehst du oben neben den Geräteeinstellungen. Für Updates öffnest du dieselbe installierte App nochmals mit Verbindung zum privaten Server.

Gespeicherte Codes sind im Browserprofil und in exportierten Backups unverschlüsselt. Ein gescannter Link wird als Text angezeigt. Die App öffnet ihn nie automatisch. Ob ein Händler, eine Schranke oder ein Ticketsystem einen neu erzeugten Code akzeptiert, kann CodeDock nicht feststellen.

## Prüfen und weiterentwickeln

```powershell
npm run typecheck
npm run lint
npm test
npx playwright install chromium webkit
npm run build
npm run test:e2e
```

Für den Quellcode sind Node.js 24 und npm erforderlich. Die installierte PWA braucht weder Node.js noch einen Server für die lokale Verarbeitung. Paketbezug und Browserinstallation für die Testumgebung benötigen einmalig Internetzugang.

[Formatmatrix und Referenzbilder](docs/FORMATS.md) · [Architektur und Datenschutz](docs/ARCHITECTURE.md) · [Testbericht und manuelle Geräteprüfung](docs/TEST_REPORT.md) · [Roadmap](docs/ROADMAP.md)

## Lizenz

CodeDock steht unter der [MIT-Lizenz](LICENSE). Für Bibliotheken und Schriften gelten die jeweiligen Drittlizenzen. Der Build erstellt dazu `dist/THIRD-PARTY-NOTICES.json`.
