# Quitt

Gemeinsame Ausgaben fair teilen: für WG, Urlaub oder den Abend zu viert. Ohne Konto, ohne Werbung.

## Was es kann

- Gruppen mit eigener Farbe und Währung
- Ausgaben gleichmäßig, nach Beträgen, Prozenten oder Anteilen aufteilen, immer auf den Cent genau
- Salden und ein Vorschlag, wie ihr mit wenigen Überweisungen quitt seid
- Rückzahlungen eintragen, Buchungen ändern und löschen (mit Rückgängig)
- Eigene Kategorien je Gruppe, vorhandene umbenennen oder ausblenden
- Suche nach Titel, Person, Kategorie, Betrag und Monat
- Eingabezeitraum je Gruppe, etwa für die Dauer eines Urlaubs. Er verhindert Versehen, ändern kann ihn jeder in der Gruppe.
- Auswertung nach Kategorie und Person
- Hell und dunkel, Handy und Desktop, offline nutzbar und als App installierbar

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

Eine Anmeldung (Firebase Authentication) ist nicht nötig. Die Werte aus Schritt 4 sind keine Geheimnisse; GitHub meldet den `apiKey` eventuell trotzdem als Fund.

## Gemeinsam nutzen

Über **Teilen** entsteht ein Einladungslink. Wer ihn einmal öffnet, ist dabei, und neue Einträge erscheinen automatisch bei allen. Ohne Netz lässt sich weiter eintragen, der Abgleich folgt später. Wurde dieselbe Buchung an zwei Geräten geändert, gilt die jüngere Änderung.

Namen, Beträge und Titel werden auf dem Gerät verschlüsselt (AES-GCM). Der Schlüssel steckt im Link hinter dem `#` und wird nicht übertragen. Firebase sieht IP-Adressen, Zeitpunkte sowie Anzahl und Größe der Einträge.

Wer den Link hat, kann alles in der Gruppe sehen und ändern. Mit **Zugang erneuern** bekommt die Gruppe einen neuen Link, und der alte erhält keine neuen Einträge mehr. Alle anderen Geräte sehen dann einen Hinweis und brauchen den neuen Link. Geht er auf allen Geräten verloren, sind die Daten bei Firebase nicht mehr lesbar.

Ohne Firebase-Konfiguration erzeugt **Teilen** stattdessen eine Momentaufnahme, die nach neuen Einträgen erneut verschickt werden muss.

Am iPhone speichern Safari und die App auf dem Home-Bildschirm getrennt. Dort hilft **Einladungslink einfügen** auf der Startseite der App.

In den Einstellungen auf der Startseite lässt sich eine PIN einrichten. Sie ist ein Sichtschutz und verschlüsselt die Daten auf dem Gerät nicht. Dort lässt sich auch alles als Datei sichern und wieder einspielen.

## Import und Export

**Import:** Über **Daten importieren** lässt sich jede CSV-Tabelle mit einer Ausgabe je Zeile einlesen, etwa aus Excel, anderen Apps oder von der Bank. Quitt schlägt die Spalten vor, danach lassen sich einzelne Zeilen abwählen. Bei Kontoauszügen werden nur Ausgaben übernommen.

**Splitwise:** Die Gruppe dort auf der Website als CSV exportieren. Quitt erkennt die Datei von selbst, zeigt vorher die Salden und vergleicht sie mit der Gesamtbilanz der Datei. Beim Ergänzen einer vorhandenen Gruppe kommen nur Buchungen dazu, die dort noch fehlen. Wurde eine Buchung nach dem Import geändert, gilt die alte Fassung in der Datei als neu.

**Export:** In den Einstellungen einer Gruppe über **Als Tabelle exportieren**. Die Datei öffnet sich in Excel und Numbers und lässt sich wieder importieren.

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
| `js/csv.js` | CSV-Import und -Export |
| `js/lock.js` | Optionale PIN |
| `js/app.js` | Oberfläche |
| `firestore.rules` | Zugriffsregeln der Datenbank |

`js/vendor/firebase.js` ist das Firebase-SDK 13.5.1 (nur App und Firestore), mit esbuild zu einer Datei gebündelt.

Schriften: Bricolage Grotesque und Instrument Sans (OFL). Icons: Lucide (ISC). Lizenztexte liegen in `fonts/`, `icons/` und `js/vendor/`.
