# Architektur

CodeDock ist eine statische, origin-gebundene PWA. Der Windows-Server liefert ausschliesslich die App-Dateien aus. Sämtliche Eingaben, Kameraframes, generierten Symbole und Backups werden im Browser verarbeitet.

## Datenfluss

```mermaid
flowchart LR
  Input[Eingabe oder Vorlage] --> BW[bwip-js]
  BW --> SVG[SVG mit Ruhezone]
  SVG --> PNG[PNG-Raster]
  Frame[Kamera oder Bild] --> Pixels[Begrenzte Bilddaten]
  PNG --> Pixels
  Pixels --> ZX[Worker mit ZXing-WASM]
  ZX --> P[Payload]
  P --> Inspect[Inspektor]
  P --> BW
  ZX --> Compare[Vergleich mit Original]
  P -->|Speichern| DB[IndexedDB]
  DB --> Backup[JSON-Backup]
```

## Module und Verträge

| Bereich | Aufgabe |
| --- | --- |
| `src/types.ts` | Strikte Typen für Inhaltsdaten, Formate, Darstellungsoptionen und Sammlungseinträge. |
| `src/engine` | Formatspezifische Encoder und Bedarfsvalidierung, Formatauswahl nach Einsatzzweck, Export, ECI-/GS1-Vergleich und Duplikatidentität. |
| `src/scanner` | Kameralebenszyklus, begrenzter Rasterimport, Web Worker, lokales WASM und Normalisierung der Decoderergebnisse. |
| `src/storage` | Validierte Einträge, Transaktionen, eindeutiger Index und Sicherungsversion 1. |
| `src/ui` | Navigation, Formulare, Vorschau, Dialoge, Sammlung und Geräteübergabe. Die URL enthält nur die aktive Ansicht. |
| `src/pwa`, `scripts` | Cache-Prüfung, Build-Fingerabdruck, Service Worker, Auslieferung und HTTP-Sicherheitsheader. |
| `src/transfer.ts` | Erweiterungsvertrag für eine künftig ausdrücklich freigegebene Sitzung. In v1 gibt es ausschliesslich den QR-Transport. |

Die Gerätesprache ist `de-CH`. Navigation, Ansichten und Seitentitel werden aus dem Sprachkatalog in `src/ui/locale.ts` bezogen. Vorlagen und Erläuterungen der Fachmodule liegen bei ihren jeweiligen Funktionen. Für Englisch kann ein weiterer Katalog dieselben Schlüssel verwenden. Die Übersetzung der Fachtexte und Bedienelemente gehört zu einer späteren Sprachversion.

## Navigation und Sitzungszustand

Der Startlink und die Manifest-ID lauten weiterhin `/`. Ein kleines Display oder ein Touch-Tablet bis 1024 CSS-Pixel startet im Scanner, ein Desktop startet im Editor. Explizite Links zu einer der drei Ansichten haben Vorrang. Der alte Link `#transfer` öffnet den QR-Editor, `#home` die geräteabhängige Startansicht. Keine Route enthält Nutzdaten.

Der Scanner meldet Inhalt, optionales Originalbild und Eingabequelle. Beim Erfolg werden Kameratracks und Decoder freigegeben, und React ersetzt den Sucher durch ein fokussierbares Ergebnis. «Nächster Scan» öffnet nach einem Kameratreffer wieder die Kamera. Nach einem Bildimport bleibt die Kamera aus. Die Aktion «Als QR zeigen» prüft Bytes und Semantik durch unabhängige Rücklesung. Abweichungen erfordern eine Bestätigung.

## Identität und Nachweis

Ein Payload enthält die vom Leser ausgegebene Zeichenfolge, separate Rohbytes, den ECI-Bytestrom, die gemeldete Symbologie, Inhaltstyp und GS1-Zustand. Hex ist eine Darstellung derselben Rohbytes. Angaben zu Segmentfolgen und zusätzlicher Symbolinformation bleiben erhalten. Beim Erstellen kennt der Encoder die beabsichtigten Eingabebytes. Eine gespeicherte Erstellung wird vor einer Konvertierungsprüfung erstmals gelesen.

Ein Formatwechsel arbeitet auf einem eigenen Kandidaten. Für bekannte ASCII-GS1-Symbole bleibt FNC1 erhalten, sofern der Zielencoder und die Quelldaten dies erlauben. Auf unbekannte Kennungen, unsichere Byte-Interpretation, fehlende Originalbytes oder zusätzliche Anwendungsinformationen weist der Dialog vorab hin. Die Rücklesung bewertet Text, Rohbytes, ECI-Segmente und semantische Merkmale. Qualität, Maske, Symbolgrösse und Fehlerkorrekturstufe können bei identischen Nutzdaten unterschiedlich sein.

Eine gespeicherte Variante trägt dieselbe Gruppen-ID wie ihr Original. Die Erzeugungsanweisung und das tatsächliche Lesergebnis werden getrennt aufbewahrt, damit beispielsweise die GTIN-13-Ausgabe eines UPC-A-Lesers sichtbar bleibt. Ohne Originalbild lässt sich eine eingelesene Grafik nur rekonstruieren. CodeDock prüft die rekonstruierte Sammlungsvorschau erneut.

## Speichergrenzen und Vertrauen

- Erstellung und Scan bleiben flüchtig. Erst «Speichern» schreibt einen Sammlungseintrag. Die Farbschema-Präferenz enthält keine Nutzdaten.
- Speicherung erfolgt pro Browserprofil, Schema, Host und Port. Die Desktop- und die iPhone-Sammlung sind unabhängig. Die App bietet keine Verschlüsselung für IndexedDB oder Backups.
- Namen, Texte und Metadaten werden als Textknoten gerendert. SVG-Exporte stammen vom internen Encoder, Beschriftungen werden maskiert. Der Bildimport nimmt ausschliesslich geprüfte Rasterformate an.
- Der Bildimport prüft Dateigrösse und Dimensionen vor der Browser-Decodierung. Anschliessend begrenzt ein Rasterbudget den Arbeitsspeicher des Workers. Bilderfassungen und Berechtigungsanfragen besitzen einen Lebenszyklus, sodass auch eine verspätete Kamerafreigabe nach dem Schliessen sofort endet.
- Der JSON-Import prüft Version, Struktur, Feldtypen, IDs, Base64, Zeitstempel, Bildformat und Grössen. Kollisionen lehnen die gesamte Transaktion ab. Beim Import und Schreiben wird ein Grössenbudget eingehalten, damit akzeptierte Sammlungen weiterhin exportierbar sind.
- Das Lesen eines QR-Codes löst keine externe Aktion aus. Es gibt keine Telemetrie, Konten, Upload-Endpunkte oder URL-Freigaben. Die Produktions-CSP begrenzt Verbindungen auf den eigenen Ursprung. Der Server akzeptiert GET und HEAD für geprüfte App-Artefakte.
- Die lokale Offline-Prüfung vergleicht das geladene Einstiegsskript mit dem aktiven Cache. Das Release-Manifest bindet Ressourcen mit SHA-256. Die Manifestdatei wird zuletzt ersetzt. Beim Neubauen kann der Server bis zum vollständigen nächsten Build die vorangehende Version aus seinem Speicher liefern. Der Service Worker speichert den gesamten Build einschliesslich Encoder, Decoder-Worker, WASM und Schriften vorab. Beim Offline-Start greift er für diese Dateien auf den lokalen Cache zu. Nach Verbindungsrückkehr kann er eine unterbrochene Erstinstallation oder fehlende Ressourcen reparieren. Ein vollständiges Update wartet auf das Schliessen der alten Fenster. Aktivierung und Cache-Bereinigung betreffen ausschliesslich CodeDocks App-Ressourcen. Die Sammlung bleibt in ihrer bisherigen IndexedDB.

## Nachvollziehbarkeit

Der [Testbericht](TEST_REPORT.md) beschreibt Referenzbilder, Rücklesung, Browserprüfungen und verbleibende Hardwaretests. Details zur ECI-Zuordnung und zur API stehen im Upstream. [ZXing ECI](https://github.com/zxing-cpp/zxing-cpp/blob/master/core/src/ECI.h) · [ZXing-WASM](https://github.com/Sec-ant/zxing-wasm) · [bwip-js](https://github.com/metafloor/bwip-js)