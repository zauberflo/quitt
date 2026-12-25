# Quitt

Gemeinsame Ausgaben fair teilen: für WG, Urlaub oder den Abend zu viert. Geht ohne Konto und ohne Werbung.

## Was es kann

- Gruppen mit eigener Farbe und Währung
- Ausgaben gleichmäßig, nach Beträgen, Prozenten oder Anteilen aufteilen, immer auf den Cent genau
- Rechnung fotografieren, Quitt trägt Betrag, Datum und Geschäft ein, wenn möglich aus dem QR-Code. Das Lesen läuft auf dem Gerät, das Foto wird nicht übertragen.
- Salden und ein Vorschlag, wie ihr mit wenigen Überweisungen quitt seid
- Kontodaten hinterlegen (IBAN, PayPal.Me, Hinweis), beim Begleichen zum Kopieren. In der App ändert jeder nur die eigenen; technisch verhindern lässt sich das ohne Anmeldung nicht.
- Rückzahlungen eintragen, Buchungen ändern und löschen (mit Rückgängig)
- Eigene Kategorien je Gruppe, vorhandene umbenennen oder ausblenden
- Suche nach Titel, Person, Kategorie, Betrag und Monat
- Eingabezeitraum je Gruppe, etwa für die Dauer eines Urlaubs. Er verhindert Versehen, ändern kann ihn jeder in der Gruppe.
- Auswertung nach Kategorie und Person, dazu „Wer ist dran?“ für die nächste Rechnung
- Neue Einträge der anderen sind markiert, auf Wunsch mit Benachrichtigung
- Automatische Sicherung aller Gruppen, wahlweise mit Profil (E-Mail und Passwort) oder mit einem persönlichen Link
- Hilfe in einfachen Schritten, mit einem Knopf direkt zur passenden Stelle
- Auf Deutsch und Englisch, auch die E-Mails und Benachrichtigungen
- Hell und dunkel, Handy, Klapphandy und Desktop, offline nutzbar und als App installierbar

## Veröffentlichen

1. Im Repository **Settings → Pages** öffnen.
2. Bei **Source** „Deploy from a branch“ wählen, dann Branch `main` und Ordner `/ (root)`.
3. Nach kurzer Zeit läuft die App unter `https://<name>.github.io/<repository>/`.

Mit einem kostenlosen GitHub-Konto geht das nur bei öffentlichen Repositories. Eure Ausgaben landen nicht im Repository.

Installieren: am iPhone in Safari über „Teilen → Zum Home-Bildschirm“, unter Android in Chrome über „App installieren“.

## Live-Abgleich mit Firebase einrichten

Einmalig, kostenlos im Spark-Tarif und ohne Zahlungsdaten:

1. Auf [console.firebase.google.com](https://console.firebase.google.com) ein Projekt anlegen. Google Analytics wird nicht gebraucht.
2. **Firestore Database** anlegen: Standard-Edition, Standort `europe-west3` (Frankfurt), Produktionsmodus. Der Standort lässt sich später nicht ändern.
3. Im Reiter **Regeln** den Inhalt von `firestore.rules` einfügen und veröffentlichen.
4. In den Projekteinstellungen unter **Meine Apps** eine Web-App registrieren (ohne Hosting) und `apiKey`, `projectId` und `appId` in `js/firebase-config.js` eintragen.

5. Für Benutzerprofile **Authentication** öffnen und unter **Anmeldemethode** „E-Mail-Adresse/Passwort“ einschalten (ohne „E-Mail-Link“). Unter **Vorlagen** Betreff und Text nicht anpassen: Quitt fordert jede E-Mail in der Sprache der App an, und nur die Standardtexte gibt es übersetzt. Die dort eingestellte Sprache gilt nur, wenn keine mitgeschickt wird. Ohne diesen Schritt läuft alles andere, nur Profile nicht.
6. In `datenschutz.html` und `privacy.html` unter „Wer verantwortlich ist“ die eigene Anschrift und E-Mail-Adresse eintragen.

Nach jeder Änderung an `firestore.rules` Schritt 3 wiederholen. Die Werte aus Schritt 4 sind keine Geheimnisse; GitHub meldet den `apiKey` eventuell trotzdem als Fund.

## Benachrichtigungen einrichten (optional)

Eine Web-App kann selbst keine Nachrichten verschicken, das übernimmt ein kleiner Cloudflare Worker. Er speichert nichts und sieht nur Empfängeradressen und verschlüsselte Texte. Fällt er aus, läuft alles andere weiter.

1. Bei Cloudflare unter **Workers** einen neuen Worker anlegen („Hello World“) und den Code durch `worker/push-worker.js` ersetzen.
2. Die Adresse des Workers öffnen und den angezeigten Schlüssel als **Secret** `VAPID_KEY` in den Einstellungen des Workers speichern.
3. Die Adresse in `js/push-config.js` und in `index.html` (Zeile `Content-Security-Policy`, `connect-src`) eintragen.

Läuft die App unter einer anderen Adresse, müssen `APP` und `CONTACT` im Worker angepasst werden. Wird `VAPID_KEY` später ersetzt, meldet sich jedes Gerät beim nächsten Öffnen neu an.

Der Worker nutzt nur Web-Standards und lässt sich auch bei anderen Anbietern betreiben. Eingeschaltet werden die Nachrichten je Gruppe und Gerät über das Zahnrad der Gruppe, am iPhone nur in der App auf dem Home-Bildschirm.

## Gemeinsam nutzen

Über **Teilen** entsteht ein Einladungslink, auch als QR-Code zum Scannen. Wer ihn einmal öffnet, ist dabei, und neue Einträge erscheinen automatisch bei allen. Ohne Netz lässt sich weiter eintragen, der Abgleich folgt später. Wurde dieselbe Buchung an zwei Geräten geändert, gilt die jüngere Änderung.

Namen, Beträge und Titel werden auf dem Gerät verschlüsselt (AES-GCM). Der Schlüssel steckt im Link hinter dem `#` und wird nicht übertragen. Firebase sieht IP-Adressen, Zeitpunkte sowie Anzahl und Größe der Einträge.

Wer den Link hat, kann alles in der Gruppe sehen und ändern. Mit **Zugang erneuern** bekommt die Gruppe einen neuen Link, und der alte erhält keine neuen Einträge mehr. Alle anderen Geräte sehen dann einen Hinweis und brauchen den neuen Link. Geht er auf allen Geräten verloren, sind die Daten bei Firebase nicht mehr lesbar.

Ohne Firebase-Konfiguration erzeugt **Teilen** stattdessen eine Momentaufnahme, die nach neuen Einträgen erneut verschickt werden muss.

Am iPhone speichern Safari und die App auf dem Home-Bildschirm getrennt. Dasselbe gilt für verschiedene Browser. Dort hilft **QR-Code scannen oder Link einfügen** auf der Startseite: Die Gruppe landet dann genau dort, wo man gerade ist.

In den Einstellungen auf der Startseite lässt sich eine PIN einrichten. Sie ist ein Sichtschutz und verschlüsselt die Daten auf dem Gerät nicht. Dort lässt sich auch alles als Datei sichern und wieder einspielen.

## Automatische Sicherung

In den Einstellungen unter **Automatisch sichern**. Gesichert werden alle Gruppen, auch die nicht geteilten, je Gruppe als ein verschlüsselter Datensatz in Firestore (`vaults`). Mehrere Geräte an derselben Sicherung gleichen sich beim Öffnen ab.

- **Persönlicher Link:** Der Schlüssel steckt nur im Link. Geht er samt Gerät verloren, ist die Sicherung nicht mehr lesbar, auch nicht für den Betreiber.
- **Profil:** Gesichert wird erst, wenn die E-Mail-Adresse bestätigt ist. Bis dahin zeigt die Startseite einen Hinweis. Der Schlüssel liegt in `profiles/<uid>`, damit „Passwort vergessen“ funktioniert. Wer das Firebase-Projekt verwaltet, kann diese Sicherungen technisch lesen. So steht es auch in `datenschutz.html`.

Wird eine Gruppe entfernt, verschwindet sie aus der Sicherung und auf den anderen Geräten, außer dort kam inzwischen etwas dazu. Das Profil lässt sich in der App samt Sicherung löschen.

## Import und Export

**Import:** Über **Daten importieren** lässt sich jede CSV-Tabelle mit einer Ausgabe je Zeile einlesen, etwa aus Excel, anderen Apps oder von der Bank. Quitt schlägt die Spalten vor, danach lassen sich einzelne Zeilen abwählen. Bei Kontoauszügen werden nur Ausgaben übernommen.

**Splitwise:** Die Gruppe dort auf der Website als CSV exportieren. Quitt erkennt die Datei von selbst, zeigt vorher die Salden und vergleicht sie mit der Gesamtbilanz der Datei. Beim Ergänzen einer vorhandenen Gruppe kommen nur Buchungen dazu, die dort noch fehlen. Wurde eine Buchung nach dem Import geändert, gilt die alte Fassung in der Datei als neu.

**Export:** In den Einstellungen einer Gruppe über **Als Tabelle exportieren**. Die Datei öffnet sich in Excel und Numbers und lässt sich wieder importieren.

## Sprachen

Quitt richtet sich nach der Sprache des Geräts: Deutsch, sonst Englisch. Umstellen lässt es sich in den Einstellungen und auf der leeren Startseite. Die Wahl gilt für das Gerät, in einer Gruppe kann also jeder seine eigene Sprache nutzen. Benachrichtigungen kommen in der Sprache des Empfängers. Selbst Eingegebenes wird nicht übersetzt.

Im Code steht der deutsche Text, etwa ``t`Neue Gruppe` ``. Er ist der Schlüssel zur englischen Fassung in `js/en.js`. Die Hilfe steht in `js/help.en.js`, die Datenschutzerklärung in `privacy.html`. `npm test` meldet fehlende und überflüssige Übersetzungen.

## Entwickeln

Reines HTML, CSS und JavaScript, kein Build-Schritt.

```bash
npm start   # http://localhost:8080
npm test    # Tests der Rechenlogik (Node 22)
```

| Datei | Inhalt |
| --- | --- |
| `js/logic.js` | Aufteilen, Salden, Ausgleich, Zusammenführen, Teilen-Link |
| `js/store.js` | Speichern im Browser |
| `js/room.js` | Verschlüsselung für den Abgleich |
| `js/sync.js` | Live-Abgleich über Firestore |
| `js/backup.js` | Automatische Sicherung |
| `js/account.js` | Freiwilliges Benutzerprofil |
| `datenschutz.html`, `privacy.html` | Datenschutzerklärung |
| `js/push.js`, `worker/` | Benachrichtigungen |
| `js/csv.js` | CSV-Import und -Export |
| `js/receipt.js` | Rechnung scannen: QR-Code, Texterkennung und Auswertung |
| `js/lock.js` | Optionale PIN |
| `js/help.js`, `js/help.en.js` | Texte der Hilfe |
| `js/i18n.js`, `js/en.js` | Sprachen, englische Texte |
| `js/screen.js` | App-Gerüst fürs Handy, Seitenleiste am iPhone Duo |
| `js/app.js` | Oberfläche |
| `firestore.rules` | Zugriffsregeln der Datenbank |

`js/vendor/firebase.js` ist das Firebase-SDK 13.5.1 (nur App und Firestore), mit esbuild zu einer Datei gebündelt. `js/vendor/uqr.js` ist uqr 0.1.3 (MIT) und erzeugt den QR-Code auf dem Gerät, `js/vendor/jsqr.js` ist jsQR 1.4.0 (Apache-2.0) und liest ihn.

`js/vendor/tesseract/` liest Rechnungen: tesseract.js 7.0.0, tesseract.js-core 7.0.0 (nur die LSTM-Fassung mit SIMD) und die deutschen Sprachdaten aus `@tesseract.js-data/deu` 1.0.0 (`4.0.0_best_int`), alles Apache-2.0. `js/vendor/zxing/` liest die QR-Codes darauf: zxing-wasm 3.1.9 (MIT, nur der Leser, darin zxing-cpp unter Apache-2.0). jsQR ist dafür zu ungenau, es scheitert an den dichten Codes auf Kassenbons. Zusammen rund 3 MB, geladen erst beim ersten Scannen. Bei einer neuen Version `READER` in `sw.js` hochzählen.

Schriften: Bricolage Grotesque und Instrument Sans (OFL). Icons: Lucide (ISC). Lizenztexte liegen in `fonts/`, `icons/` und `js/vendor/`.
