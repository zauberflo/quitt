// Texte der Hilfe. Regeln: ein Schritt, eine Handlung, keine Fachwörter.
// „…“ steht für Beschriftungen in der App und wird fett, {name} zeigt ein Symbol.
// `act` ist der Knopf unter den Schritten: Beschriftung und Aktion, oder `null` und der Reiter.
// `group: true` heißt, dass es dafür eine Gruppe braucht.
// Die englische Fassung steht in js/help.en.js.
import { HELP_EN } from './help.en.js';
import { lang } from './i18n.js';

export const TOPICS = [
  { key: 'beitreten', icon: 'scan-qr-code', title: 'Ich habe einen Link oder QR-Code bekommen',
    steps: [
      'Link bekommen? Tippe ihn einfach an. Quitt geht dann von selbst auf.',
      'QR-Code vor dir? Halte die normale Kamera deines Handys darauf und tippe auf das, was erscheint.',
      'Quitt fragt, wer du bist. Tippe auf deinen Namen.',
      'Tippe auf „Gruppe übernehmen“. Fertig.',
    ],
    note: 'Leg keine eigene Gruppe an, wenn es schon eine gibt. Sonst sieht jeder etwas anderes.',
    act: ['Link einfügen oder Code scannen', 'open-link'] },
  { key: 'gruppe', icon: 'users', title: 'Ich will eine neue Gruppe anlegen',
    steps: [
      'Das macht nur einer von euch. Alle anderen lädst du danach ein.',
      'Tippe auf der Startseite auf „Neue Gruppe“ oder „Gruppe anlegen“.',
      'Gib der Gruppe einen Namen, zum Beispiel Skihütte.',
      'Trag bei „Wer ist dabei?“ alle Namen ein. Der Punkt bei „Ich“ gehört zu deinem eigenen Namen.',
      'Tippe ganz unten auf „Gruppe anlegen“.',
    ],
    act: ['Jetzt Gruppe anlegen', 'new-group'] },
  { key: 'einladen', icon: 'share-2', title: 'Die anderen sollen mitmachen', group: true,
    steps: [
      'Öffne die Gruppe und tippe oben auf das Teilen-Symbol {share-2}.',
      'Steht dort „Einladungslink erstellen“? Dann tippe darauf.',
      'Tippe auf „Link kopieren“ und füge ihn in euren Chat ein. Wer neben dir steht, kann den QR-Code scannen.',
      'Jeder öffnet den Link einmal. Danach sehen alle dasselbe.',
    ],
    note: 'Wer den Link hat, kann alles in der Gruppe sehen und ändern. Schick ihn nur an Leute, die dazugehören.',
    act: ['Jetzt einladen', 'share'] },
  { key: 'ausgabe', icon: 'receipt-text', title: 'Ich habe etwas bezahlt', group: true,
    steps: [
      'Öffne die Gruppe und tippe unten rechts auf „Ausgabe“.',
      'Tippe den ganzen Betrag vom Kassenbon ein. Nicht selbst teilen, das macht Quitt.',
      'Keine Lust zu tippen? Tippe auf „Rechnung scannen“ und fotografiere den Kassenbon. Nimm die ganze Rechnung aufs Bild, auch den QR-Code. Quitt füllt aus, was es lesen kann. Prüfe es kurz.',
      'Schreib bei „Wofür?“ dazu, was es war, zum Beispiel Pizza.',
      'Schau bei „Bezahlt von“ nach, ob dein Name markiert ist.',
      'War jemand nicht dabei? Nimm bei „Aufteilen“ das Häkchen bei dieser Person weg.',
      'Tippe auf „Speichern“.',
    ],
    note: 'Das Foto bleibt auf deinem Handy und wird nicht gespeichert.',
    act: ['Jetzt Ausgabe eintragen', 'expense'] },
  { key: 'zahlen', icon: 'handshake', title: 'Ich will meine Schulden bezahlen', group: true,
    steps: [
      'Öffne die Gruppe und tippe auf „Salden“. Dort steht, wer wem wie viel zahlt.',
      'Tippe neben deinem Namen auf „Begleichen“. Hat die andere Person Kontodaten hinterlegt, siehst du sie dort.',
      'Zahl das Geld wirklich: bar, mit deiner Bank oder mit PayPal.',
      'Tippe erst danach auf „Eintragen“.',
    ],
    note: 'Quitt überweist kein Geld. Du trägst hier nur ein, dass du bezahlt hast.',
    act: ['Zeig mir, wer wem was zahlt', null, 'salden'] },
  { key: 'falsch', icon: 'pencil', title: 'Ich habe mich vertippt', group: true,
    steps: [
      'Keine Sorge, das lässt sich ändern.',
      'Öffne die Gruppe und tippe auf „Ausgaben“.',
      'Tippe in der Liste auf den falschen Eintrag.',
      'Ändere, was nicht stimmt, und tippe auf „Speichern“. Soll er ganz weg, tippe auf „Löschen“.',
      'Doch nicht löschen? Unten erscheint ein paar Sekunden lang „Rückgängig“.',
    ],
    act: ['Zeig mir die Einträge', null, 'ausgaben'] },
  { key: 'zahlen-lesen', icon: 'search', title: 'Was bedeuten Plus und Minus?',
    steps: [
      '„Du bekommst“ und Plus: Du hast mehr ausgelegt als verbraucht. Die anderen schulden dir Geld.',
      '„Du schuldest“ und Minus: Andere haben für dich mitbezahlt. Du musst noch zahlen.',
      '„Du bist quitt“: Alles erledigt.',
      'Bei einer einzelnen Ausgabe zeigt die kleine Zahl, was sie für dich ausmacht. „ohne dich“ heißt, du warst nicht beteiligt.',
      'Der kleine bunte Kreis daneben zeigt, wer sich die Ausgabe teilt. Jede Farbe ist eine Person. Tippe auf den Eintrag, dann siehst du die Namen.',
    ] },
  { key: 'abgleich', icon: 'wifi', title: 'Die anderen sehen etwas anderes als ich', group: true,
    steps: [
      'Öffne die Gruppe und schau oben rechts. Steht dort „Live“, bist du verbunden.',
      'Steht dort „Offline“ oder „Kein Abgleich“? Prüfe dein Internet, schließe Quitt und öffne es neu.',
      'Steht dort „Neuer Link nötig“? Lass dir den neuen Link schicken und öffne ihn.',
      'Steht dort gar nichts? Dann ist diese Gruppe nur auf deinem Handy. Lade die anderen ein.',
      'Haben zwei Leute je eine eigene Gruppe angelegt? Einigt euch auf eine und ladet alle dorthin ein.',
    ],
    act: ['Andere einladen', 'share'] },
  { key: 'sichern', icon: 'shield', title: 'Meine Gruppen sollen nie verloren gehen',
    steps: [
      'Öffne die Einstellungen {settings} auf der Startseite und tippe auf „Automatisch sichern“.',
      'Am einfachsten ist „Profil anlegen“: E-Mail-Adresse und ein Passwort eingeben. Du bekommst eine E-Mail. Tippe dort auf den Link, erst dann wird gesichert.',
      'Lieber ohne E-Mail? Tippe auf „Persönlichen Link erstellen“ und bewahre den Link gut auf.',
      'Neues Handy? Tippe dort auf „Sicherung wiederherstellen“. Alle Gruppen kommen zurück.',
    ],
    note: 'Schick deinen Sicherungslink niemandem. Zum Einladen hat jede Gruppe einen eigenen Link.',
    act: ['Zur Sicherung', 'vault'] },
  { key: 'weg', icon: 'smartphone', title: 'Meine Gruppe ist weg',
    steps: [
      'Hast du Quitt sonst woanders geöffnet, in einem anderen Browser oder über das Symbol auf dem Home-Bildschirm? Dann schau dort nach.',
      'Hast du die automatische Sicherung benutzt? Dann tippe in den Einstellungen {settings} auf „Sicherung wiederherstellen“.',
      'Sonst bitte jemanden aus der Gruppe, dir den Einladungslink noch einmal zu schicken.',
      'Öffne den Link und tippe auf deinen Namen. Alles ist wieder da.',
    ],
    note: 'Ohne Sicherung klappt das nur bei Gruppen, die ihr gemeinsam nutzt.',
    act: ['Link einfügen oder Code scannen', 'open-link'] },
  { key: 'app', icon: 'download', title: 'Ich will Quitt als App auf dem Handy',
    steps: [
      'iPhone: Öffne Quitt in Safari. Tippe auf „Teilen“ und dann auf „Zum Home-Bildschirm“.',
      'Android: Öffne Quitt in Chrome. Tippe oben rechts auf die drei Punkte und dann auf „App installieren“ oder „Zum Startbildschirm hinzufügen“.',
      'Öffne Quitt ab jetzt immer über das neue Symbol.',
      'Nur am iPhone: Die App ist am Anfang leer. Hol dir deine Gruppe dort noch einmal über den Einladungslink.',
    ] },
];

/** Die Themen in einer Sprache. Symbole und Aktionen sind überall gleich. */
export const topics = (l = lang) => (l !== 'en' ? TOPICS : TOPICS.map((x) => {
  const { act, ...text } = HELP_EN[x.key];
  return { ...x, ...text, ...(x.act && { act: [act, ...x.act.slice(1)] }) };
}));

/** Zerlegt einen Text in Stücke: Klartext, Beschriftung oder Symbol. */
export const pieces = (text) => text.split(/(„[^“]+“|“[^”]+”|\{[a-z0-9-]+\})/).filter(Boolean).map((s) =>
  (s[0] === '„' || s[0] === '“' ? { label: s } : s[0] === '{' ? { icon: s.slice(1, -1) } : { text: s }));
