// Rechnung lesen: QR-Code suchen, Foto aufbereiten, Text erkennen, Betrag, Datum und Geschäft heraussuchen.
// Alles läuft auf dem Gerät. `parseReceipt` und `parseCode` kommen ohne Browser aus und werden in `npm test` geprüft.
import { CURRENCIES } from './logic.js';

/* ---------- Text auswerten ---------- */

const TOTAL = [
  // Eindeutig der Endbetrag, zuerst gesucht
  [4, /zu\s?(be)?zahlen|zahlbetrag|end(betrag|summe)|gesamt(betrag|summe|preis)|rechnungs(betrag|summe)|grand total|(amount|total|balance) due|total to pay|totale|total ttc/],
  [3, /\bsu[mn][mn]e|\btotal|\bgesamt|\btotaal/],
  [2, /\bbetrag|\bamount/],
  [1, /karte|\bcard|visa|master|maestro|girocard|bankomat|\bec\b/],
];
// Zeilen, die so ähnlich aussehen, aber nicht der Endbetrag sind
const NOT_TOTAL = /zwischen\s?su|teilsu|sub\s?-?total|netto|\bnet\b|r(ü|u|ue)ck\s?geld|wechselgeld|change|gegeben|erhalten|\bbar\b|\bcash|trinkgeld|\btip\b|rabatt|discount|erspar|gespart|\bsaved|savings|punkte|points|gutschein|pfand|anzahl/;
const CASH = /geld|gegeben|erhalten|\bbar\b|\bcash|change/;
const TAX = /mwst|m\.w\.st|\bust\b|\bu\.?st\.|steuer|\btax|\bvat\b|\biva\b|\btva\b/;
const WITH_TAX = /inkl|incl|\bmit\b|ttc/;

const CODE = new RegExp(`(?<![a-z])(${CURRENCIES.join('|')})(?![a-z])`, 'gi');
const currencyIn = (s) => (s.match(CODE)?.[0].toUpperCase() ?? (s.includes('€') ? 'EUR' : /(?<![a-z])s?fr\.\s?\d/i.test(s) ? 'CHF' : null));

/** Beträge mit zwei Nachkommastellen, auch „1.234,56“, „12, 50“ und „25.–“. Datum, Uhrzeit und Prozente zählen nicht. */
function amountsIn(line) {
  const found = [];
  for (const m of line.matchAll(/(?<![\d.,:/-]|- )(\d{1,3}(?:[.,' ’]\d{3})+|\d{1,6})\s?[.,]\s?(\d{2}|[-–—]{1,2})(?![\d:]|[.,/]\d|\s?%)/g)) {
    const cents = Number(m[1].replace(/\D/g, '')) * 100 + (Number(m[2]) || 0);
    if (cents > 0) found.push(cents);
  }
  return found;
}
/** Manche Währungen kommen ohne Nachkommastellen aus: „Összesen 4 500 HUF“. */
function wholeIn(line) {
  const m = line.match(new RegExp(`(\\d{1,3}(?:[. ]\\d{3})+|\\d{1,7})\\s?(?:${CURRENCIES.join('|')})(?![a-z])`, 'i'))
    ?? line.match(new RegExp(`(?<![a-z])(?:${CURRENCIES.join('|')})\\s?(\\d{1,3}(?:[. ]\\d{3})+|\\d{1,7})(?![\\d.,])`, 'i'));
  return m ? [Number(m[1].replace(/\D/g, '')) * 100].filter(Boolean) : [];
}

function findAmount(lines, currency) {
  const text = lines.join('\n');
  const count = {};
  for (const l of lines) { const c = currencyIn(l); if (c) count[c] = (count[c] ?? 0) + 1; }
  if (!Object.keys(count).length) for (const [sign, cur] of [['£', 'GBP'], ['$', 'USD']]) if (text.split(sign).length > 2) count[cur] = 1;
  // Zeilen ohne Angabe gelten in der Währung, die am häufigsten vorkommt.
  const usual = Object.keys(count).sort((a, b) => count[b] - count[a] || (b === currency) - (a === currency))[0] ?? currency;

  const found = [];
  lines.forEach((line, i) => {
    const low = line.toLowerCase().replace(/(?<=[a-zäöü])0|0(?=[a-zäöü])/g, 'o');
    if (NOT_TOTAL.test(low) || (TAX.test(low) && !WITH_TAX.test(low))) return;
    const [score] = TOTAL.find(([, re]) => re.test(low)) ?? [];
    if (!score) return;
    let from = line, sums = amountsIn(line);
    if (!sums.length) sums = wholeIn(line);
    // Der Betrag steht manchmal erst in der Zeile darunter.
    if (!sums.length && lines[i + 1] && !/[a-z]{4}/i.test(lines[i + 1])) { from = `${line} ${lines[i + 1]}`; sums = amountsIn(lines[i + 1]); }
    if (sums.length) found.push({ score, amount: Math.max(...sums), currency: currencyIn(from) ?? usual });
  });
  const wanted = (x) => x.currency === currency && x.score > 1;
  found.sort((a, b) => wanted(b) - wanted(a) || b.score - a.score || b.amount - a.amount);
  if (found[0]) {
    // Steht irgendwo ein größerer Betrag, der kein Bargeld ist, wurde vielleicht die falsche Zeile gelesen.
    const [best] = found;
    const bigger = lines.some((l) => !CASH.test(l.toLowerCase()) && (currencyIn(l) ?? best.currency) === best.currency && amountsIn(l).some((x) => x > best.amount));
    return { ...best, sure: best.score > 1 && !bigger };
  }

  // Kein Stichwort gefunden: der größte Betrag, der nicht nach Bargeld oder Steuer aussieht.
  const rest = lines.filter((l) => !NOT_TOTAL.test(l.toLowerCase()) && !TAX.test(l.toLowerCase())).flatMap(amountsIn);
  return rest.length ? { amount: Math.max(...rest), currency: usual, sure: false } : null;
}

const MONTHS = ['jan|jän', 'feb', 'mar|mär|mrz', 'apr', 'may|mai', 'jun', 'jul', 'aug', 'sep', 'oct|okt', 'nov', 'dec|dez'];
const monthOf = (s) => MONTHS.findIndex((re) => new RegExp(`^(${re})`, 'i').test(s)) + 1;

function findDate(lines, today, currency) {
  const oldest = `${Number(today.slice(0, 4)) - 2}${today.slice(4)}`;
  const make = (y, m, d) => {
    const iso = `${String(y).length === 2 ? `20${y}` : y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const real = new Date(`${iso}T12:00Z`);
    return !Number.isNaN(real.getTime()) && real.toISOString().startsWith(iso) && iso <= today && iso >= oldest ? iso : null;
  };
  const dates = [];
  for (const line of lines) {
    const bonus = /datum|date/i.test(line) ? 1 : /fällig|due|gültig|valid|liefer|geboren/i.test(line) ? -1 : 0;
    const add = (iso) => { if (iso) dates.push({ iso, bonus }); };
    for (const [, y, m, d] of line.matchAll(/(?<!\d)(20\d\d)[-./](\d\d?)[-./](\d\d?)(?!\d)/g)) add(make(y, m, d));
    for (const [, a, sep, b, y] of line.matchAll(/(?<![\d.])(\d\d?)\s?([-./])\s?(\d\d?)\s?[-./]\s?(20\d\d|\d\d)(?!\d)/g)) {
      const american = sep === '/' && currency === 'USD';
      add(american ? make(y, a, b) ?? make(y, b, a) : make(y, b, a) ?? (sep === '/' ? make(y, a, b) : null));
    }
    for (const [, d, mon, y] of line.matchAll(/(?<!\d)(\d\d?)\.?\s?([a-zä]{3,9})\.?,?\s?(20\d\d)/gi)) add(make(y, monthOf(mon), d));
    for (const [, mon, d, y] of line.matchAll(/([a-zä]{3,9})\.?\s(\d\d?),?\s(20\d\d)/gi)) add(make(y, monthOf(mon), d));
  }
  return dates.sort((a, b) => b.bonus - a.bonus)[0]?.iso ?? null;
}

// Bekannte Namen stehen oft nur als Logo groß oben und sonst klein im Text.
const SHOPS = ['Billa', 'Hofer', 'Lidl', 'Interspar', 'Eurospar', 'Spar', 'MPreis', 'Sutterlüty', 'Penny', 'Rewe', 'Edeka', 'Aldi', 'Kaufland', 'Migros', 'Coop', 'Denner', 'Volg',
  'Bipa', 'dm drogerie markt', 'Rossmann', 'Ikea', 'Hornbach', 'Obi', 'Bauhaus', 'Decathlon', 'McDonald’s', 'Burger King', 'Starbucks', 'Shell', 'OMV', 'Aral', 'Esso', 'Tesco', 'Sainsbury’s'];
const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '');
const NOT_NAME = /rechnung|kassen|beleg|\bbon\b|quittung|receipt|invoice|willkommen|welcome|dank|thank|\btel|fon\b|\bfax|\buid|\batu|\bust|steuer|www|http|@|\.(at|de|ch|com)\b|datum|\bdate|uhr\b|tisch|table|kunde|stra(ß|ss)e|str\.|\bgasse|\bplatz\b|\bweg \d|filiale|bedien|öffnungs|kopie|copy|\beur\b|artikel|menge/i;

function findTitle(lines) {
  const head = lines.slice(0, 8);
  const inHead = plain(head.join(' ')).split(' ');
  const known = SHOPS.find((s) => { const w = plain(s).split(' '); return inHead.some((_, i) => w.every((x, j) => inHead[i + j] === x)); });
  if (known) return known;
  for (const line of head) {
    // Flecken am Rand landen mit großem Abstand in derselben Zeile.
    const name = line.split(/\s{3,}/).sort((a, b) => b.length - a.length)[0].replace(/^[^\p{L}\d]+|[^\p{L}\d.!)]+$/gu, '').replace(/\s+/g, ' ').replace(/[,\s]+(gmbh|ag|kg|og|ohg|e\.?\s?u\.?|ltd|inc|co)\b.*$/i, '');
    const letters = name.match(/\p{L}/gu)?.length ?? 0;
    if (letters < 4 || !/\p{L}{3}/u.test(name) || letters < name.replace(/ /g, '').length * 0.75) continue;
    if (NOT_NAME.test(line) || /\b\d{4,5}\s+\p{L}/u.test(line) || amountsIn(line).length) continue;
    // „GASTHAUS ADLER“ liest sich in der Liste besser als „Gasthaus Adler“.
    const nice = name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s\-&/.(])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : name;
    return nice.slice(0, 80).trim();
  }
  return '';
}

/**
 * Sucht in den erkannten Zeilen, was für eine Ausgabe gebraucht wird.
 * `sure` ist falsch, wenn der Betrag nur geraten ist. Was fehlt, ist null oder leer.
 */
export function parseReceipt(text, { currency, today }) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const total = findAmount(lines, currency);
  return { amount: total?.amount ?? null, currency: total?.currency ?? currency, sure: !!total?.sure, date: findDate(lines, today, total?.currency), title: findTitle(lines) };
}

/* ---------- QR-Codes auswerten ---------- */

const centsOf = (s) => (/^-?\d{1,9}([.,]\d{1,2})?$/.test(s ?? '') ? Math.round(Number(s.replace(',', '.')) * 100) : null);
const addUp = (parts) => { const c = parts.map(centsOf); return c.length && !c.includes(null) ? c.reduce((a, b) => a + b, 0) : null; };
const dayOf = (d) => (Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);

/**
 * Versteht die QR-Codes auf Kassenbons aus Österreich (RKSV) und Deutschland (KassenSichV)
 * sowie Zahlungscodes (QR-Rechnung der Schweiz, EPC/„Girocode“). Alles andere, etwa Webadressen, ergibt null.
 */
export function parseCode(text) {
  const found = (amount, currency, date = null, title = '') => (amount > 0 ? { amount, currency, date, title: title.trim().slice(0, 80) } : null);
  // _R1-AT1_Kasse_Belegnummer_Zeit_fünf Beträge je Steuersatz_…
  const at = text.match(/^_?R\d+-AT\d+_.*?_(\d{4}-\d\d-\d\d)T\d\d:\d\d:\d\d_((?:-?\d+,\d\d_){5})/);
  if (at) return found(addUp(at[2].split('_').slice(0, 5)), 'EUR', at[1]);
  // V0;Kasse;Kassenbeleg-V1;Beleg^fünf Beträge je Steuersatz^Zahlungen;Nummer;Zähler;Beginn;Ende;…
  const de = text.split(';');
  if (de[0] === 'V0' && de[2] === 'Kassenbeleg-V1') {
    const [kind, sums = ''] = de[3].split('^');
    return kind === 'Beleg' ? found(addUp(sums.split('_')), 'EUR', dayOf(new Date(de[7] || de[6]))) : null;
  }
  const lines = text.split(/\r?\n/);
  if (lines[0] === 'SPC') return found(centsOf(lines[18]), lines[19], null, lines[5]);
  if (lines[0] === 'BCD' && lines[3] === 'SCT') return found(centsOf(lines[7]?.replace(/^EUR/, '')), 'EUR', null, lines[5]);
  return null;
}

/* ---------- Foto lesen ---------- */

const MAX_SIDE = 2200;

const SMALL = 300; // so groß ist das Bild für die Suche nach dem Papier

/** Sucht den hellen Zettel auf dunklerem Grund. Liefert seine vier Ecken (oben links, oben rechts, unten rechts, unten links) oder null. */
export function findPaper(gray, w, h) {
  // Schwelle zwischen Hell und Dunkel nach Otsu
  const hist = new Array(256).fill(0);
  for (const v of gray) hist[v]++;
  let all = 0;
  for (let i = 0; i < 256; i++) all += i * hist[i];
  let low = 0, lowSum = 0, best = 0, limit = 0, gap = 0;
  for (let i = 0; i < 256; i++) {
    low += hist[i]; lowSum += i * hist[i];
    const high = gray.length - low;
    if (!low || !high) continue;
    const d = (all - lowSum) / high - lowSum / low;
    if (low * high * d * d > best) { best = low * high * d * d; limit = i; gap = d; }
  }
  if (gap < 40) return null;

  // Größte zusammenhängende helle Fläche
  const seen = new Uint8Array(w * h);
  let paper = [];
  for (let s = 0; s < seen.length; s++) {
    if (seen[s] || gray[s] <= limit) continue;
    const area = [s];
    seen[s] = 1;
    for (let k = 0; k < area.length; k++) {
      const p = area[k], x = p % w;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < seen.length && !seen[q] && gray[q] > limit) { seen[q] = 1; area.push(q); }
    }
    if (area.length > paper.length) paper = area;
  }
  const corner = (rate) => { const p = paper.reduce((m, q) => (rate(q % w, Math.floor(q / w)) > rate(m % w, Math.floor(m / w)) ? q : m)); return [p % w, Math.floor(p / w)]; };
  if (paper.length < w * h * 0.08) return null;
  const quad = [corner((x, y) => -x - y), corner((x, y) => x - y), corner((x, y) => x + y), corner((x, y) => y - x)];
  const size = Math.abs(quad.reduce((s, [x, y], i) => { const [u, v] = quad[(i + 1) % 4]; return s + x * v - u * y; }, 0)) / 2;
  // Schrift macht Löcher. Passt die Fläche trotzdem nicht zum Viereck, ist es kein ganzer Zettel.
  return size && paper.length / size > 0.6 && paper.length / size < 1.1 ? quad : null;
}

/** Zieht das Viereck `quad` gerade auf w × h Punkte. */
export function straighten(gray, gw, gh, quad, w, h) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = quad;
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det, k = (dx1 * sy - sx * dy1) / det;
  const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3;
  const out = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const u = i / w, v = j / h, z = g * u + k * v + 1;
      const x = Math.max(0, Math.min(gw - 1.001, (a * u + b * v + x0) / z)), y = Math.max(0, Math.min(gh - 1.001, (d * u + e * v + y0) / z));
      const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, p = yi * gw + xi;
      out[j * w + i] = (gray[p] * (1 - fx) + gray[p + 1] * fx) * (1 - fy) + (gray[p + gw] * (1 - fx) + gray[p + gw + 1] * fx) * fy;
    }
  }
  return out;
}

/** Gleicht die Helligkeit aus: Schatten stören die Erkennung sonst stark. */
export function evenOut(gray, w, h) {
  const W = w + 1, sums = new Float64Array(W * (h + 1)), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) { row += gray[y * w + x]; sums[(y + 1) * W + x + 1] = sums[y * W + x + 1] + row; }
  const r = Math.max(12, Math.round(Math.max(w, h) / 50));
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const mean = (sums[y1 * W + x1] - sums[y0 * W + x1] - sums[y1 * W + x0] + sums[y0 * W + x0]) / ((y1 - y0) * (x1 - x0));
      out[y * w + x] = Math.max(0, Math.min(255, (gray[y * w + x] / (mean || 1) - 0.45) / 0.43 * 255));
    }
  }
  return out;
}

function pixelsOf(img, side, canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })) {
  const scale = side / sideOf(img);
  const w = canvas.width = Math.max(1, Math.round(img.width * scale)), h = canvas.height = Math.max(1, Math.round(img.height * scale));
  ctx.fillStyle = '#fff'; // für Bilder mit durchsichtigem Grund
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/** Texte aller QR-Codes auf dem Bild. Klappt das nicht, geht es ohne sie weiter. */
function readCodes(img, signal) {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./code-worker.js', import.meta.url));
    const done = (texts) => { worker.terminate(); resolve(texts); };
    const timer = setTimeout(done, 15000, []);
    signal?.addEventListener('abort', () => { clearTimeout(timer); done([]); }, { once: true });
    worker.onmessage = ({ data }) => { clearTimeout(timer); if (data.error) console.warn(data.error); done(data.texts ?? []); };
    worker.onerror = (e) => { clearTimeout(timer); console.warn(e.message); done([]); };
    const pixels = pixelsOf(img, Math.min(4000, sideOf(img))); // in voller Größe, die Codes sind fein
    worker.postMessage(pixels, [pixels.data.buffer]);
  });
}

const sideOf = (img) => Math.max(img.width, img.height);

function prepare(img) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const grayAt = (side) => {
    const { data, width: w, height: h } = pixelsOf(img, side, canvas, ctx);
    const gray = new Uint8Array(w * h);
    for (let i = 0; i < gray.length; i++) gray[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
    return { gray, w, h };
  };
  const long = sideOf(img);
  const small = grayAt(SMALL);
  const quad = findPaper(small.gray, small.w, small.h);
  let { gray, w, h } = grayAt(long > 3000 ? 3000 : long < 1000 ? long * 2 : long);
  const far = ([x, y], [u, v]) => Math.hypot(x - u, y - v);
  const corners = quad?.map(([x, y]) => [(x + 0.5) * w / small.w, (y + 0.5) * h / small.h])
    ?? [[0, 0], [w, 0], [w, h], [0, h]];
  const wide = Math.max(far(corners[0], corners[1]), far(corners[3], corners[2])), high = Math.max(far(corners[0], corners[3]), far(corners[1], corners[2]));
  const scale = Math.min(1, MAX_SIDE / Math.max(wide, high));
  const W = Math.round(wide * scale), H = Math.round(high * scale);
  if (quad || scale < 1) { gray = straighten(gray, w, h, corners, W, H); w = W; h = H; }
  gray = evenOut(gray, w, h);
  canvas.width = w; canvas.height = h;
  const pixels = ctx.createImageData(w, h);
  for (let i = 0; i < gray.length; i++) { pixels.data[i * 4] = pixels.data[i * 4 + 1] = pixels.data[i * 4 + 2] = gray[i]; pixels.data[i * 4 + 3] = 255; }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

/**
 * Liest ein Foto. Ein QR-Code mit Betrag geht vor, der gedruckte Text ergänzt, was fehlt.
 * `signal` bricht ab, `progress` bekommt Werte von 0 bis 1. `code` sagt, ob der Betrag aus einem QR-Code stammt.
 */
export async function readPhoto(file, options, { signal, progress } = {}) {
  const img = await createImageBitmap(file).catch((e) => { throw Object.assign(new Error('Bild nicht lesbar', { cause: e }), { name: 'ImageError' }); });
  try {
    const code = (await readCodes(img, signal)).map((text) => parseCode(text)).find((c) => c?.amount);
    signal?.throwIfAborted();
    try {
      const printed = await readText(prepare(img), (text) => { const r = parseReceipt(text, options); return code ? { ...r, sure: true } : r; }, { signal, progress });
      if (!code) return printed;
      const date = code.date && code.date <= options.today ? code.date : printed.date;
      return { ...printed, amount: code.amount, currency: code.currency, date, title: code.title || printed.title, sure: true, code: true };
    } catch (e) {
      if (!code || signal?.aborted) throw e;
      console.warn(e);
      return { title: '', ...code, sure: true, code: true };
    }
  } finally { img.close(); }
}

/** Erkennt den gedruckten Text und wertet ihn mit `parse` aus. */
async function readText(canvas, parse, { signal, progress }) {
  const { default: Tesseract } = await import('./vendor/tesseract/tesseract.esm.min.js');
  const at = (name) => new URL(`./vendor/tesseract/${name}`, import.meta.url).href;
  let failed;
  const broken = new Promise((_, reject) => { failed = reject; });
  broken.catch(() => {});
  signal?.addEventListener('abort', () => failed(signal.reason), { once: true });
  const starting = Tesseract.createWorker('deu', 1, {
    workerPath: at('worker.min.js'), corePath: at('tesseract-core-simd-lstm.js'), langPath: at('').replace(/\/$/, ''),
    workerBlobURL: false, cacheMethod: 'none', // den Cache übernimmt sw.js
    logger: (m) => { if (m.status === 'recognizing text') progress?.(m.progress); },
    errorHandler: (e) => failed(e instanceof Error ? e : new Error(String(e))),
  });
  try {
    const worker = await Promise.race([starting, broken]);
    // Erst als Spalte mit verschieden großer Schrift. Dabei gehen manchmal die Beträge am rechten Rand verloren,
    // dann noch einmal als ein Block.
    let best;
    for (const mode of ['4', '6']) {
      await worker.setParameters({ tessedit_pageseg_mode: mode, preserve_interword_spaces: '1' });
      const late = best && new Promise((done) => { setTimeout(done, 15000); }); // der zweite Versuch darf nicht ewig dauern
      const read = await Promise.race([worker.recognize(canvas, { rotateAuto: true }), broken, ...(late ? [late] : [])]);
      if (!read) break;
      const result = parse(read.data.text);
      if (!best) best = result;
      else if (result.sure || !best.amount) best = { ...result, title: best.title || result.title, date: best.date ?? result.date };
      if (best.sure || !/\p{L}{3}/u.test(read.data.text)) break;
    }
    return best;
  } finally {
    starting.then((w) => w.terminate(), () => {});
  }
}
