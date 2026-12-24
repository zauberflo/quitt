import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { EN } from '../js/en.js';
import { HELP_EN } from '../js/help.en.js';
import { TOPICS, pieces, topics } from '../js/help.js';
import { pickLang, setLang, t, textIn } from '../js/i18n.js';
import * as L from '../js/logic.js';
import { parseCsv, plan, toCsv } from '../js/csv.js';

const dir = new URL('../js/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.js') && !['en.js', 'help.en.js'].includes(f));

/** Alle Vorlagen t`…` und th`…` im Code als Schlüssel, auch verschachtelte. */
function keysIn(code) {
  const found = [];
  const template = (i) => { // i steht hinter dem öffnenden `
    let key = '', n = 0;
    while (code[i] !== '`') {
      if (code.startsWith('${', i)) { i = expression(i + 2); key += `{${n++}}`; } else key += code[i++];
    }
    return [key, i + 1];
  };
  const expression = (i) => {
    let depth = 0;
    for (;;) {
      if (code[i] === '`') { i = tagged(i); continue; }
      if (code[i] === "'") { i++; while (code[i] !== "'") i += code[i] === '\\' ? 2 : 1; }
      if (code[i] === '{') depth++;
      if (code[i] === '}' && depth-- === 0) return i + 1;
      i++;
    }
  };
  const tagged = (i) => {
    const own = /(^|[^\w$.])th?$/.test(code.slice(Math.max(0, i - 4), i));
    const [key, end] = template(i + 1);
    if (own) found.push(key);
    return end;
  };
  for (const m of code.matchAll(/(?<![\w$.])th?`/g)) tagged(m.index + m[0].length - 1);
  return found;
}
const used = new Set(files.flatMap((f) => keysIn(readFileSync(new URL(f, dir), 'utf8').replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, ''))));
for (const x of [...Object.values(L.CATEGORIES), ...L.THEMES]) used.add(x);

test('Jeder Text hat eine englische Fassung, und keine ist überflüssig', () => {
  assert.ok(used.size > 300);
  assert.deepEqual([...used].filter((k) => !Object.hasOwn(EN, k)), []);
  assert.deepEqual(Object.keys(EN).filter((k) => !used.has(k)), []);
});

test('Englische Texte setzen dieselben Werte ein und enthalten kein Deutsch', () => {
  const holes = (s) => (s.match(/\{\d\}/g) ?? []).sort().join();
  for (const [de, en] of Object.entries(EN)) {
    assert.equal(holes(en), holes(de), de);
    assert.doesNotMatch(en, /[äöüß„]/i, en);
  }
});

test('Hilfe auf Englisch: gleicher Aufbau, nur vorhandene Beschriftungen', () => {
  assert.deepEqual(Object.keys(HELP_EN), TOPICS.map((x) => x.key));
  const foreign = ['Share', 'Add to Home Screen', 'Install app', 'Add to Home screen'];
  const labels = new Set([...Object.values(EN), ...foreign]);
  topics('en').forEach((x, i) => {
    const de = TOPICS[i];
    assert.equal(x.steps.length, de.steps.length, x.key);
    assert.equal(!!x.note, !!de.note, x.key);
    assert.deepEqual(x.act?.slice(1), de.act?.slice(1));
    if (de.act) assert.ok(x.act[0]);
    const icons = (y) => [...y.steps, y.note ?? ''].flatMap(pieces).map((p) => p.icon).filter(Boolean);
    assert.deepEqual(icons(x), icons(de));
    for (const { label } of [...x.steps, x.note ?? ''].flatMap(pieces)) if (label) assert.ok(labels.has(label.slice(1, -1)), label);
  });
});

test('Sprache wählen', () => {
  assert.equal(pickLang(['de-AT', 'en']), 'de');
  assert.equal(pickLang(['fr-FR', 'de-CH']), 'de');
  assert.equal(pickLang(['fr-FR']), 'en');
  assert.equal(pickLang(['de'], 'en'), 'en');
  assert.equal(pickLang(['de'], 'constructor'), 'de');
});

test('Werte einsetzen', () => {
  const x = '{0} $& {1}';
  assert.equal(t`Noch ${x} zu verteilen`, `Noch ${x} zu verteilen`);
  assert.equal(textIn('en')`Noch ${x} zu verteilen`, `${x} left to split`);
});

const english = (run) => { setLang('en'); try { run(); } finally { setLang('de'); } };
const m = (id) => ({ id, name: id, updatedAt: 1 });
const group = (entries = [], extras = []) => ({ id: 'grp1', name: 'Test', theme: 'quitte', currency: 'EUR', updatedAt: 1, members: [m('anna'), m('bene')], entries, extras });

test('Beträge auf Englisch', () => english(() => {
  for (const [s, v] of [['12.50', 1250], ['12,50', 1250], ['1,234', 123400], ['1,234.56', 123456], ['1.234,56', 123456]]) assert.equal(L.parseAmount(s), v, s);
  assert.equal(L.parseAmount('1.234'), null);
}));

test('Vorgegebene Kategorien folgen der Sprache, auch wenn sie jemand ausgeblendet hat', () => {
  const g = group([], [{ ...L.categoryRecord('fun', { name: 'Leisure', icon: 'ticket', hidden: true }), updatedAt: 1 }, { ...L.categoryRecord('food', { name: 'Futter', icon: 'tag' }), updatedAt: 1 }]);
  assert.equal(L.categoryInfo(g, 'fun').name, 'Freizeit');
  english(() => {
    assert.equal(L.categoryInfo(g, 'fun').name, 'Leisure');
    assert.equal(L.categoryInfo(g, 'home').name, 'Home');
    assert.equal(L.categoryInfo(g, 'food').name, 'Futter');
    assert.equal(L.guessCategory('Train to Vienna'), 'transport');
    assert.equal(L.guessCategory('Erdbeeren'), null);
  });
});

test('Englischer Export lässt sich in beiden Sprachen wieder einlesen', () => {
  const g = group([
    { id: 'aaaa', type: 'expense', title: 'Beer, wine', amount: 123450, paidBy: 'anna', date: '2026-01-02', category: 'fun', mode: 'equal', parts: { anna: 1, bene: 1 }, updatedAt: 1 },
    { id: 'bbbb', type: 'payment', amount: 500, paidBy: 'bene', to: 'anna', date: '2026-01-03', updatedAt: 2 },
  ]);
  let file;
  english(() => { file = toCsv(g); });
  assert.match(file, /Date,Description,Category,Cost,Currency,Paid by,anna,bene/);
  assert.match(file, /1234\.50/);
  const check = () => {
    const f = parseCsv(file);
    assert.deepEqual(f.skipped, []);
    assert.equal(f.sets[0].matches, true);
    assert.deepEqual(plan(f.people, f.sets[0], g).entries, []);
    assert.equal(f.sets[0].entries[0].category, 'fun');
  };
  check();
  english(check);
});

test('Empfangsadresse behält die Sprache, Deutsch bleibt ohne Angabe', () => {
  const x = { id: 'pushabcdefghij', type: 'push', member: 'anna', endpoint: 'https://fcm.googleapis.com/x', p256dh: 'a'.repeat(87), auth: 'b'.repeat(22), room: '0'.repeat(16), updatedAt: 1 };
  assert.equal(L.sanitizeGroup(group([], [{ ...x, lang: 'en' }])).extras[0].lang, 'en');
  assert.equal('lang' in L.sanitizeGroup(group([], [{ ...x, lang: '<b>' }])).extras[0], false);
});
