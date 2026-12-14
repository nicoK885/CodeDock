# Roadmap

## Sichere Gerätekopplung

Eine spätere Version kann den Vertrag `PairedTransferSession` in `src/transfer.ts` implementieren. V1 überträgt einen einzelnen Text direkt als QR. Der Nutzer entscheidet auch künftig pro Sitzung und vor jedem Dateiempfang.

1. Der Rechner erstellt eine kurzlebige Einladung mit einmaligem Zufallswert, Ablaufzeit und Bindung an einen ephemeren öffentlichen Schlüssel. Der QR-Code enthält nur die nötigen Einladungsdaten. Beide Geräte bestätigen die Gerätebezeichnung und einen aus dem Sitzungstranskript abgeleiteten Vergleichscode.
2. Ein möglicher Transport ist ein WebRTC-Datenkanal mit authentisiertem Signaling im privaten Netz. Vor Annahme werden der ausgetauschte DTLS-Fingerprint und die Einladung geprüft. Gerätefreigabe, Replay-Schutz, Schlüsselbestätigung und ein getestetes Sitzungsprotokoll sind Voraussetzungen. QR-basierter Austausch der Verbindungsbeschreibungen wäre eine Variante ohne Signaling-Dienst.
3. Eine Alternative ist ein privater HTTPS-/WebSocket-Endpunkt auf einem der Geräte, erreichbar über das lokale Netz oder Tailnet. Tailnet-Mitgliedschaft ergänzt die explizite Gerätezustimmung. Bei End-to-End-Verschlüsselung zwischen den Anwendungen sind etablierte, geprüfte Protokolle und eine unabhängige Sicherheitsprüfung vorgesehen.
4. Einmalige Einladungen laufen nach Minuten ab. Verbindungsabbruch, Hintergrundwechsel, Inaktivität und manuelles Widerrufen beenden die Sitzung. Dateiübertragung benötigt Grössenlimits, Fortschritt, Abbruch, Integritätskontrolle, sichere Dateinamen und ausdrückliche Annahme. Der Empfänger öffnet empfangene Inhalte selbst.
5. Kein öffentlicher Relay-Betrieb ist Teil von v1. Vor einer nächsten Version sind Verbindungsaufbau ohne Relay, Erreichbarkeit hinter Mobilfunk/NAT, getrennte Vertrauensbereiche und Wiederverbindung auf echten Geräten zu testen. [WebRTC-Sicherheitsarchitektur](https://www.rfc-editor.org/rfc/rfc8827)

## Danach

| Erweiterung | Voraussetzung für eine Freigabe |
| --- | --- |
| Bilder und Dateien zwischen Geräten | Authentisierte, freigegebene Sitzung und geprüfte Empfangsgrenzen. |
| Optionale Synchronisation | Konfliktbehandlung, nachvollziehbare Löschung und getestete Wiederherstellung. |
| Native iPhone-App und WidgetKit | Geräteprüfung von Sperrbildschirm, Datenschutz und Freigaben. |
| Apple Kurzbefehle | Explizite Aktionen für Erstellung oder Scan mit eindeutiger Datenausgabe. |
| Stapelerstellung und druckbare Etiketten | Überprüfte Modulbreiten und Ruhezonen bei tatsächlicher Druckauflösung. |
| Erweiterte Zwischenablageintegration | Bewusste Einfüge-/Kopieraktion und Berechtigungsprüfung je Plattform. |
| Animierte Mehrteil-QR-Übertragung | Reihenfolge, Wiederholung, Vollständigkeitsprüfung und Integrität. |
| Optionaler verschlüsselter Tresor | Etabliertes Schlüsselformat, KDF, Bedrohungsmodell, Wiederherstellung und Migrationsprüfung. |
