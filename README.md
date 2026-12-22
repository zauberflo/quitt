# Quitt

Gemeinsame Ausgaben fair teilen: für WG, Urlaub oder den Abend zu viert. Ohne Konto, ohne Werbung, ohne Server.

## Was es kann

- Gruppen mit eigener Farbe und Währung
- Ausgaben gleichmäßig, nach Beträgen, Prozenten oder Anteilen aufteilen, immer auf den Cent genau
- Salden und ein Vorschlag, wie ihr mit wenigen Überweisungen quitt seid
- Rückzahlungen eintragen, Buchungen ändern und löschen (mit Rückgängig)
- Auswertung nach Kategorie und Person
- Hell und dunkel, Handy und Desktop, offline nutzbar und als App installierbar

## Veröffentlichen

1. Im Repository **Settings → Pages** öffnen.
2. Bei **Source** „Deploy from a branch“ wählen, dann Branch `main` und Ordner `/ (root)`.
3. Nach kurzer Zeit läuft die App unter `https://<name>.github.io/<repository>/`.

Mit einem kostenlosen GitHub-Konto geht das nur bei öffentlichen Repositories. Eure Ausgaben landen nicht im Repository.

Installieren: am iPhone in Safari über „Teilen → Zum Home-Bildschirm“, unter Android in Chrome über „App installieren“.

## Gemeinsam nutzen

Alle Daten liegen im Browser des jeweiligen Geräts. Über **Teilen** entsteht ein Link, der den Stand der Gruppe enthält. Beim Öffnen wird er mit dem vorhandenen Stand zusammengeführt; wurde dieselbe Buchung an zwei Geräten geändert, gilt die jüngere Änderung.

Es gibt also **keinen automatischen Abgleich**: Nach neuen Einträgen muss jemand den Link erneut schicken. Der Teil hinter dem `#` wird nicht an den Webserver übertragen, aber wer den Link hat, kann die Gruppe lesen.

Über das Download-Symbol auf der Startseite lässt sich alles als Datei sichern und wieder einspielen.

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
| `js/app.js` | Oberfläche |

Schriften: Bricolage Grotesque und Instrument Sans (OFL). Icons: Lucide (ISC). Lizenztexte liegen in `fonts/` und `icons/`.
