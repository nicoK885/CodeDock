# CodeDock einrichten

## Windows 11

Voraussetzung für die Entwicklung ist Node.js 24 LTS mit npm. Die Produktionsanwendung läuft unter derselben Adresse in Edge und Chrome.

```powershell
cd "PFAD_ZU_CODEDOCK"
npm ci
npm run build
npm start
```

Öffne [CodeDock lokal](http://127.0.0.1:4188). Für den täglichen Start genügt ein Doppelklick auf `Start-CodeDock.cmd`. Der Starter öffnet den Browser, verwendet den vorhandenen Produktionsbuild und baut die App beim ersten Start. Lass das Konsolenfenster für weitere Geräte oder Installationen offen. Nach Änderungen `npm run build` ausführen. Der laufende Server übernimmt einen neuen Build, sobald alle Dateien mit den angekündigten SHA-256-Prüfsummen übereinstimmen. Ctrl+C beendet den Server.

Für die Entwicklung `npm run dev` ausführen und [die Entwicklungsansicht](http://127.0.0.1:5187) öffnen. Die Offline-Prüfung gehört zum Produktionsbuild. Edge und Chrome bieten nach dem Öffnen der Produktionsadresse über das Adressleisten-Symbol oder das Browsermenü die Installation als App an.

```powershell
npm run typecheck
npm run lint
npm test
npx playwright install chromium webkit
npm run build
npm run test:e2e
```

## Privater HTTPS-Zugang im Tailnet

Öffne die private HTTPS-Adresse, die dein eigenes Tailscale Serve anzeigt. Tailscale muss für die Erstinstallation verbunden sein. Die Zugriffsregeln deines Tailnets gelten auch für CodeDock.


Tailscale Serve leitet HTTPS auf Port 9443 dauerhaft an den lokalen Produktionsserver auf `127.0.0.1:4188` weiter. Die Einstellung gehört zum Tailscale-Dienst und bleibt nach dem Schliessen des Terminals bestehen. Für eine Erstinstallation oder ein Update muss auf Windows auch CodeDock laufen. Nach einem Windows-Neustart lässt es sich mit `Start-CodeDock.cmd` öffnen. [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve)

**Konfiguration prüfen**

```powershell
tailscale serve status
tailscale funnel status
```

Der Eintrag für `:9443` soll `tailnet only` und das Ziel `http://127.0.0.1:4188` zeigen.

**Rollback für CodeDock**

```powershell
tailscale serve --https=9443 off
```

Der Befehl entfernt den Serve-Eintrag auf Port 9443. Danach mit `tailscale serve status` kontrollieren, dass die übrigen Ports weiter aufgeführt sind. Um CodeDock später wieder unter derselben Adresse bereitzustellen, zuerst prüfen, dass 9443 in Serve, Funnel und den lokalen TCP-Listenern frei ist. Dann den persistenten Eintrag wieder anlegen.

```powershell
tailscale serve --bg --https=9443 http://127.0.0.1:4188
```


## Auf dem iPhone installieren und offline prüfen

1. In Safari die private HTTPS-Adresse öffnen. Im Teilen-Menü **Zum Home-Bildschirm** wählen. Falls iOS die Option **Als Web-App öffnen** zeigt, diese einschalten und **Hinzufügen** wählen. [iPhone-Benutzerhandbuch](https://support.apple.com/de-ch/guide/iphone/iphea86e5236/ios)
2. **CodeDock über das neue Symbol starten**, solange Windows und Tailscale noch erreichbar sind. Warten, bis die App die Offline-Bereitschaft bestätigt. Safari und die installierte Web-App können getrennte Speicherbereiche verwenden.
3. Für den Test einen QR-Code mit dem Text `Grüezi 0042` als PNG in «Dateien» sichern. WLAN und mobile Daten ausschalten oder den Windows-Server beenden. Die Web-App über den App-Umschalter schliessen und über das Symbol neu starten.
4. Das PNG unter **Scannen** importieren. Die Anzeige muss einschliesslich Umlaut und führenden Ziffern stimmen. Danach unter **Erstellen** einen neuen mehrzeiligen Text eingeben und **Vollbild** öffnen. Der Offline-Cache umfasst App-Code, Schriftdateien, Worker und WASM-Decoder.
5. Für die physische Kameraprüfung einen Transfer-Code auf dem PC anzeigen, mit der iPhone-Web-App scannen und das Ergebnis einschliesslich Leerzeichen kopieren. Danach mit neuem Text auf dem iPhone und der Windows-Webcam wiederholen. Nach der Erkennung muss die Kameraanzeige des Betriebssystems erlöschen. Mit «Nächster Scan» startet die Kamera erneut.

Wenn unter iOS «Offline» noch nicht bestätigt ist, die installierte App mit erreichbarem Server erneut öffnen und Speicherplatz prüfen. Für ein Update Windows und Tailscale verbinden und die bereits installierte App online öffnen. Danach alle CodeDock-Fenster dieses Ursprungs schliessen, auch einen offenen Safari-Tab. Die App erneut über ihr gewohntes Symbol starten. Die neue Version erkennst du an den drei Bereichen «Scannen», «Erstellen» und «Sammlung». Oben «Offline bereit» abwarten. Sammlung und App-Symbol bleiben am selben Ursprung erhalten. Das Löschen der Website-Daten entfernt die lokale Sammlung. Tailscale wird nur für Installation, Updates oder eine Cache-Reparatur benötigt.

## Speicher und Sicherungen

Generieren und Scannen schreiben keine Einträge in die Sammlung. Nach dem expliziten Speichern liegen die Daten in der IndexedDB des aktuellen Browserprofils und Ursprungs. CodeDock verschlüsselt sie nicht. Das Betriebssystem, Personen mit Zugriff auf das Profil und Browser-Datenbereinigung können die Daten beeinflussen. Ein Backup enthält Klartext und ausdrücklich gespeicherte Originalbilder. Ein nicht mehr benötigtes Backup auch aus «Downloads» löschen.

**Sammlung → Backup und Speicher** ermöglicht Export, Import und das bestätigte Leeren der Sammlung. Ein Import übernimmt neue Einträge in einer Transaktion. Identische Einträge mit gleicher ID werden übersprungen. Ein Konflikt oder ein ungültiger Eintrag bricht den gesamten Import ab. Originalbilder dürfen bis zu 12 MiB gross sein. CodeDock begrenzt die Sammlung auf 50 000 Einträge und ein Sicherungsvolumen von 64 MiB, damit sich jede gespeicherte Sammlung wieder importieren lässt. Die getrennte Bereinigung der Website-Daten im Browser entfernt auch die für den Offline-Betrieb benötigten App-Dateien und verlangt eine neue Initialisierung.
