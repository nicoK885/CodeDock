# Barcode-Formate und Nachweise

CodeDock verwendet bwip-js 4.11.4 für die Ausgabe und den ZXing-C++-Reader aus zxing-wasm 3.1.9 für die unabhängige Rücklesung. Die Tests rastern die SVG-Datei mit librsvg über sharp und vergleichen die tatsächlich gelesenen Bytes. Ergebnisse gelten für diese Bibliotheksversionen.

| Format | Erstellen | Rücklesung mit ZXing | Eingabe und Besonderheiten |
| --- | --- | --- | --- |
| QR Code | Ja | Bytegleich | Text und Steuerzeichen, UTF-8 mit ECI 26 bei Nicht-ASCII, ECC L/M/Q/H. 7089 Ziffern bei Version 40-L getestet. |
| Micro QR | Ja | Bytegleich im Test | Automatische M-Grösse. Text in ISO-8859-1, ohne ECI. |
| rMQR | Ja | Bytegleich | Kleinste passende Fläche aus 32 echten Rechteckgrössen. Text, UTF-8/ECI. |
| Data Matrix ECC 200, quadratisch | Ja | Bytegleich | Automatische quadratische Grösse, UTF-8/ECI. |
| Data Matrix ECC 200, rechteckig | Ja | Bytegleich | Sechs klassische Rechteckgrössen, UTF-8/ECI. |
| DMRE | Ja | Bytegleich | Automatische Auswahl aus 18 Erweiterungsgrössen ohne Rückgriff auf die sechs klassischen Rechtecke. ZXing meldet Familie Data Matrix und die erweiterte Modulgeometrie. |
| Aztec | Ja | Bytegleich | Text und UTF-8/ECI. |
| PDF417 | Ja | Bytegleich | Gestapeltes Format, Text und UTF-8/ECI. |
| Code 128 | Ja | Bytegleich im Test | ISO-8859-1 einschliesslich ASCII-Steuerzeichen. BWIPP begrenzt die Eingabelänge auf 500 Zeichen. |
| Code 39 | Ja | Bytegleich im Test | Standardalphabet mit Grossbuchstaben, Ziffern, Leerzeichen und sieben Satzzeichen. Erweiterte Code-39-Leser können Zeichenpaare wie +A umdeuten. BWIPP akzeptiert bis zu 500 Zeichen. |
| EAN-13 | Ja | Bytegleich | 13 Ziffern inklusive gültiger Prüfziffer. |
| EAN-8 | Ja | Bytegleich | 8 Ziffern inklusive gültiger Prüfziffer. |
| UPC-A | Ja | Als GTIN-13 | 12 Ziffern inklusive gültiger Prüfziffer. Ein UPC-A und die entsprechende EAN-13 mit führender Null besitzen identische Balken. Der Leser liefert 13 Ziffern. CodeDock behält diese Ausgabe bei. |
| ITF | Ja | Ab vier Ziffern in den Stichproben | Gerade Ziffernzahl. Der Encoder akzeptiert auch zwei Ziffern, für die ZXing im Test kein Ergebnis lieferte. BWIPP akzeptiert bis zu 500 Zeichen. |

CodeDock prüft den Inhalt mit dem Encoder. Der Platzbedarf hängt von Zeichensatz, Datenkompression, Korrekturstufe und Symbolgrösse ab. Bei unveränderter Fläche zeichnet bwip-js die Module gleich breit und hoch. Zusätzliche weisse Ränder umgeben den Code. QR erhält vier Module auf jeder Seite, Micro QR, rMQR und die weiteren Matrixsymbole mindestens zwei. Lineare Formate erhalten horizontal zwölf schmale Module. Eine optionale Beschriftung steht ausserhalb dieser Ruhezone.

Der Berater zeigt Modulmasse inklusive Ruhezone. Drei Bildpunkte pro schmalstem Modul dienen der Vorschauplanung. Druckauflösung, Kamera, Belichtung und Abstand beeinflussen die tatsächliche Lesbarkeit. Besonders schmale, sehr lange oder seltene Symbole benötigen einen Versuch mit dem vorgesehenen Leser. Bei ISO-8859-1 ohne ECI können Decoder eine andere Textinterpretation wählen. Die Originalbytes bleiben separat verfügbar.

## Konvertierung

Die Prüfung vergleicht Text, Rohbytes, GS1-Zustand, erkannte Anwendungsinformationen und die ECI-Nutzdaten. Im ECI-Protokoll können die ersten drei Bytes das Format kennzeichnen. Beim Formatwechsel werden die ECI-Segmente nach dieser Kennung verglichen. Unbekannte Kennungen, fehlende Belege, Structured Append, Makrodaten und zusätzliche Anwendungsinformationen ergeben eine eingeschränkte Aussage. Maskierung, Qualitätsreserve, Grösse und Korrekturstufe beschreiben das Bild und dürfen sich ändern.

Gescanntes GS1 mit FNC1 an erster Position und unverändert lesbaren ASCII-Bytes kann als QR, rMQR, Data Matrix, rechteckige Data Matrix, DMRE, Aztec oder Code 128 neu codiert werden. Gruppentrenner werden als FNC1 dargestellt. Bei einer ungeeigneten Zielart erscheint vor der Konvertierung ein Verlusthinweis. Eine erfolgreiche Rücklesung bestätigt die Nutzdaten. Für die Akzeptanz durch ein Kassen-, Ticket- oder anderes Fremdsystem ist der jeweilige Herausgeber zuständig.

## Unabhängige Referenzen

Die Dateien in `tests/fixtures/engine` sind feste synthetische Referenzen aus anderen Encodern. Ihre Sollwerte stehen im Testcode und werden beim Testlauf nicht neu erzeugt.

- `segno-eci-qr.png` entstand mit Segno 1.6.6, `make_qr(" 00Äé\n🦊 ", encoding="utf-8", eci=True, error="M")`, Skalierung 8.
- `segno-micro.png` entstand mit Segno 1.6.6, `make_micro("000716", error="L")`, Skalierung 8.
- `zint-gs1.png` stammt vom Zint-Writer in zxing-wasm 3.1.9 mit DataMatrix, `gs1`, Skalierung 8 und `[01]09501101530003[10]ABC[21]0007`. Der Scan enthält einen echten GS-Trenner vor der letzten AI.
- `zint-dmre.png` und `zint-rmqr.png` stammen vom gleichen Zint-Writer. DMRE mit `version=31` enthält «EXTENSION-31» in 8 × 48 Modulen. rMQR mit `version=12` enthält «rMQR-007» in 11 × 43 Modulen. Skalierung jeweils 8.

Details zu den Encoderoptionen und Lesergebnissen stehen in der Primärdokumentation. [bwip-js](https://github.com/metafloor/bwip-js) · [BWIPP-Formatdokumentation](https://github.com/bwipp/postscriptbarcode/wiki) · [ZXing-WASM](https://github.com/Sec-ant/zxing-wasm) · [Segno](https://segno.readthedocs.io/)
