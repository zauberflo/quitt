// Bildschirm: App-Gerüst fürs Handy und die Uhrzeit-Spalte am iPhone Duo.
//
// Am iPhone Duo steht die Uhr nicht oben, sondern in einer 84 Punkt breiten Spalte am rechten Rand.
// Apps auf dem Home-Bildschirm bekommen von iOS nur den Platz daneben, die Spalte bleibt ein leerer Streifen.
// Mit festen Maßen im viewport-Tag reicht die Seite bis zum Rand. iOS nimmt in der Spalte keine
// Berührungen an und meldet sie nicht immer als Sicherheitsabstand, deshalb hält das CSS sie selbst frei.
const COLUMN = 84;
const POSES = [{ width: 466, height: 678 }, { width: 951, height: 669 }]; // außen hochkant, innen quer

/** Maße des ganzen Bildschirms, wenn die Spalte rechts steht, sonst null.
 *  Weniger Höhe ist erlaubt: Bei offener Tastatur darf das viewport-Tag nicht wechseln, sonst springt der Zoom. */
export const duoPose = (width, height) => POSES.find((p) => height <= p.height + 1
  && [p.width, p.width - COLUMN].some((w) => Math.abs(w - width) <= 1)) ?? null;

/** Das Duo meldet auch aufgeklappt den äußeren Bildschirm; die inneren Maße zur Sicherheit. */
export const isDuo = ({ width, height }, ratio) => ratio === 3
  && ['466x678', '669x951'].includes(`${Math.min(width, height)}x${Math.max(width, height)}`);

export function setupScreen() {
  const root = document.documentElement;
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const duo = isDuo(screen, devicePixelRatio);
  // Nur die Bereiche rollen, nicht die Seite. Sonst löst sich der Knopf unten am iPhone beim Scrollen.
  if (!duo && !(installed && matchMedia('(pointer: coarse)').matches)) return;
  root.classList.add('app');
  const typing = () => document.activeElement?.matches('input, select, textarea');
  // iOS lässt die Seite nach dem Tippen manchmal verschoben stehen.
  document.addEventListener('focusout', () => setTimeout(() => { if (!typing()) scrollTo(0, 0); }, 100));
  if (!duo || navigator.standalone !== true) return; // Safari hält die Spalte selbst frei

  const meta = document.querySelector('meta[name=viewport]');
  const original = meta.content;
  // Die Spalte nur freihalten, wenn die Seite wirklich bis zum Rand reicht. innerWidth zeigt das nicht an.
  const mark = () => {
    const pose = duoPose(innerWidth, innerHeight);
    root.classList.toggle('column', !!pose && root.clientWidth >= pose.width - 1);
  };
  new ResizeObserver(mark).observe(root);
  const fit = () => {
    if (typing() || Math.abs((window.visualViewport?.scale ?? 1) - 1) > 0.01) return;
    const pose = duoPose(innerWidth, innerHeight);
    const content = pose ? `width=${pose.width}, height=${pose.height}, initial-scale=1, minimum-scale=1, viewport-fit=cover` : original;
    if (meta.content !== content) meta.content = content;
    mark();
  };
  let timer;
  const later = () => { clearTimeout(timer); timer = setTimeout(fit, 300); }; // Auf- und Zuklappen abwarten
  for (const type of ['resize', 'orientationchange', 'pageshow']) addEventListener(type, later);
  document.addEventListener('focusout', later);
  document.addEventListener('visibilitychange', later);
  fit();
}
