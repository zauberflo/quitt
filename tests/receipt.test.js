import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { findPaper, parseCode, parseReceipt, straighten, upright } from '../js/receipt.js';

const read = (text, currency = 'EUR') => parseReceipt(text, { currency, today: '2026-12-25' });
const amount = (text, currency) => read(text, currency).amount;

test('Kassenbon: Summe statt Bargeld, Steuer oder Einzelpreis', () => {
  const r = read(`SPAR Österreich\nHauptstraße 5\n6922 Wolfurt\nMilch 1,49 A\nWein 45,00 B\nZwischensumme 46,49\nSUMME EUR 46,49\nBAR EUR 100,00\nRückgeld 53,51\nMwSt 20,00% 7,50\n24.12.2026 17:45`);
  assert.deepEqual(r, { amount: 4649, currency: 'EUR', sure: true, date: '2026-12-24', title: 'Spar' });
});

test('Beträge in verschiedenen Schreibweisen', () => {
  assert.equal(amount('Rechnungsbetrag 1.234,56 €'), 123456);
  assert.equal(amount('Total 1,234.56'), 123456);
  assert.equal(amount('Summe 23, 45'), 2345);
  assert.equal(amount('T0TAL 9.80'), 980);
  assert.equal(amount('Gesamtbetrag\n€ 18,20'), 1820);
  assert.equal(amount('Total inkl. MwSt 12,00'), 1200);
  assert.equal(amount('Summe 23,45\nTrinkgeld 2,55\nGesamt 26,00'), 2600);
  assert.equal(amount('Total CHF 25.–', 'CHF'), 2500);
  assert.equal(amount('Total 4 500 HUF', 'HUF'), 450000);
  assert.equal(amount('Hallo\n24.12.2026 12:30'), null);
});

test('Ohne Stichwort ist der Betrag nur geraten', () => {
  const r = read('Cafe Mitte\nKaffee 3,50\nKuchen 4,20\n7,70\nMwSt 0,70');
  assert.equal(r.amount, 770);
  assert.equal(r.sure, false);
  assert.equal(amount('2        The Red Lion\nTotal due\n\nVAT included £7.59'), null);
});

test('Ein größerer Betrag auf der Rechnung macht misstrauisch', () => {
  assert.equal(read('Zwischensumme 41,40\nTotal 4,14').sure, false);
  assert.equal(read('Total 13,15\nGegeben 20,00').sure, true);
});

test('Zettel auf dunklem Tisch finden und gerade ziehen', () => {
  const w = 200, h = 200, gray = new Uint8Array(w * h).fill(50);
  // Um 45° gedreht wäre mehrdeutig, leicht gekippt nicht.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = x + y * 0.1, v = y - x * 0.1; if (u > 60 && u < 150 && v > 20 && v < 160) gray[y * w + x] = 230; }
  const quad = findPaper(gray, w, h);
  assert.ok(quad);
  const flat = straighten(gray, w, h, quad, 90, 140);
  assert.ok(flat.filter((v) => v > 200).length > flat.length * 0.95);
  assert.equal(findPaper(new Uint8Array(w * h).fill(200), w, h), null);
});

test('Fremde Währung wird erkannt, der Betrag in eigener Währung bevorzugt', () => {
  assert.equal(read('Migros\nTotal CHF 20.00').currency, 'CHF');
  const both = 'Total CHF 20.00\nTotal EUR 19.20';
  assert.equal(amount(both), 1920);
  assert.equal(amount(both, 'CHF'), 2000);
});

test('Datum: übliche Schreibweisen, nie in der Zukunft', () => {
  const date = (s, c) => read(s, c).date;
  assert.equal(date('24.12.26 18:03'), '2026-12-24');
  assert.equal(date('3. März 2026'), '2026-03-03');
  assert.equal(date('Dec 5, 2026'), '2026-12-05');
  assert.equal(date('2026-11-30'), '2026-11-30');
  assert.equal(date('05/12/2026'), '2026-12-05');
  assert.equal(date('Total USD 5.00\n05/12/2026', 'USD'), '2026-05-12');
  assert.equal(date('fällig am 31.12.2026\nDatum 20.12.2026'), '2026-12-20');
  assert.equal(date('31.02.2026'), null);
});

test('Geschäft: Name statt Anschrift und Floskeln', () => {
  assert.equal(read('Herzlich willkommen\nGASTHAUS ADLER GmbH\nDorfstraße 3\n6900 Bregenz').title, 'Gasthaus Adler');
  assert.equal(read('2        The Red Lion\nTotal due').title, 'The Red Lion');
  assert.equal(read('~ | .\n12 34\nTel. 0123 456').title, '');
});

test('QR-Code: Kassenbon aus Österreich', () => {
  const at = (sums) => `_R1-AT1_KASSE_01_84213_2026-12-22T17:42:10_${sums}_abc=_3FA2_def=_ghi==`;
  assert.deepEqual(parseCode(at('8,99_10,06_0,00_0,00_0,00')), { amount: 1905, currency: 'EUR', date: '2026-12-22', title: '' });
  assert.equal(parseCode(at('100,00_0,00_0,00_-20,50_0,00')).amount, 7950);
  assert.equal(parseCode(at('-8,99_0,00_0,00_0,00_0,00')), null); // Storno
});

test('QR-Code: Kassenbon aus Deutschland', () => {
  const de = (data) => `V0;955002-00;Kassenbeleg-V1;${data};18;112;2026-12-22T11:42:10.000Z;2026-12-22T11:43:10.000Z;ecdsa-plain-SHA256;unixTime;a;b`;
  assert.deepEqual(parseCode(de('Beleg^8.99_10.06_0.00_0.00_0.00^5.00:Bar_14.05:Unbar')), { amount: 1905, currency: 'EUR', date: '2026-12-22', title: '' });
  assert.equal(parseCode(de('AVBelegabbruch^0.00_0.00_0.00_0.00_0.00^')), null);
});

test('QR-Code: Rechnung zum Überweisen', () => {
  const spc = (amount) => ['SPC', '0200', '1', 'CH6431961000004421557', 'S', 'Skischule Arlberg', 'Weg', '1', '8000', 'Seldwyla', 'CH', ...Array(7).fill(''), amount, 'CHF', 'S'].join('\r\n');
  assert.deepEqual(parseCode(spc('150.00')), { amount: 15000, currency: 'CHF', date: null, title: 'Skischule Arlberg' });
  assert.equal(parseCode(spc('')), null);
  assert.deepEqual(parseCode('BCD\n002\n1\nSCT\n\nHüttenwirt\nAT61\nEUR84.5\n\n\nHütte'), { amount: 8450, currency: 'EUR', date: null, title: 'Hüttenwirt' });
  assert.equal(parseCode('https://quitt.fglab.dev/#dabei=abc'), null);
});

test('Aussteller steht nur unten oder gar nicht', () => {
  const title = (s) => read(s).title;
  assert.equal(title('Hauptstraße 5\nMilch 1,49\nSUMME 1,49\nMetzgerei Hagen GmbH'), 'Metzgerei Hagen');
  assert.equal(title('Milch 1,49\nSUMME 1,49\nwww.metzgerei-hagen.at'), 'Metzgerei Hagen');
  assert.equal(title('Milch 1,49\nSUMME 1,49\nIhr SPAR Team'), 'Spar');
  assert.equal(title('2 x Wiener Schnitzel 37,80 €\n1 Bier 5,20 A\nKaffee 3,00\nGesamt 46,00\nVisa 46,00'), 'Wiener Schnitzel, Bier');
  assert.equal(title('Llllllllililxlilitiiti\nZZ 9Z0Z TZZ\nSUMME 5,00'), '');
});

test('Undeutliche Zeilen liefern keinen Namen', () => {
  assert.equal(parseReceipt('Holunder Wixat\nGasthaus Adler\nSumme 5,00', { currency: 'EUR', today: '2026-12-25', clear: 'Gasthaus Adler\nSumme 5,00' }).title, 'Gasthaus Adler');
});

test('Ecken folgen der Leserichtung des QR-Codes', () => {
  const quad = [[0, 0], [100, 5], [98, 200], [2, 198]];
  assert.deepEqual(upright(quad, [1, 0.1]), quad);
  assert.deepEqual(upright(quad, [0, 1])[0], quad[1]);
  assert.deepEqual(upright(quad, [-1, 0])[0], quad[2]);
  assert.deepEqual(upright(quad, [0, -1])[0], quad[3]);
});

test('Alle Dateien der Text- und Codeerkennung liegen bei', () => {
  const code = readFileSync(new URL('../js/receipt.js', import.meta.url), 'utf8');
  for (const f of ['tesseract.esm.min.js', 'worker.min.js', 'tesseract-core-simd-lstm.js']) {
    assert.ok(code.includes(f), f);
    assert.ok(existsSync(new URL(`../js/vendor/tesseract/${f}`, import.meta.url)), f);
  }
  for (const f of ['reader.js', 'zxing_reader.wasm']) assert.ok(existsSync(new URL(`../js/vendor/zxing/${f}`, import.meta.url)), f);
  for (const f of ['tesseract-core-simd-lstm.wasm', 'deu.traineddata.gz']) assert.ok(existsSync(new URL(`../js/vendor/tesseract/${f}`, import.meta.url)), f);
});
