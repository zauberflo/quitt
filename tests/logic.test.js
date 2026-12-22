import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

const M = ['anna', 'bene', 'cleo'].map((id) => ({ id, name: id, updatedAt: 1 }));
const exp = (o) => ({ id: L.uid(), type: 'expense', title: 'x', category: 'food', date: '2026-01-02', paidBy: 'anna', mode: 'equal', parts: { anna: 1, bene: 1, cleo: 1 }, updatedAt: 1, ...o });
const group = (entries) => ({ id: 'grp1', name: 'Test', theme: 'quitte', currency: 'EUR', updatedAt: 1, members: M, entries, extras: [] });

test('Beträge lesen', () => {
  for (const [s, v] of [['12,50', 1250], ['12.5', 1250], ['1.234,56', 123456], ['1,234.56', 123456], ['1.234', 123400], ['0,07', 7], ['19.99', 1999], ['5,', 500], [',5', 50]])
    assert.equal(L.parseAmount(s), v, s);
  for (const s of ['', 'abc', '-5', '1,234', '1,2,3', '.', '1e5']) assert.equal(L.parseAmount(s), null, s);
});

test('Aufteilen geht immer auf den Cent auf', () => {
  for (let i = 0; i < 3000; i++) {
    const amount = 1 + Math.floor(Math.random() * 1e6);
    const w = Object.fromEntries(Array.from({ length: 1 + (i % 9) }, (_, k) => ['m' + k, 1 + Math.floor(Math.random() * 100)]));
    assert.equal(L.sum(L.allocate(amount, w, 's' + i)), amount);
  }
  assert.deepEqual(Object.values(L.allocate(1000, { a: 1, b: 1, c: 1 }, 'x')).sort(), [333, 333, 334]);
  assert.deepEqual(L.allocate(1000, { a: 70, b: 30 }), { a: 700, b: 300 });
});

test('Der Restcent trifft nicht immer dieselbe Person', () => {
  const hit = new Set();
  for (let i = 0; i < 60; i++) { const a = L.allocate(100, { a: 1, b: 1, c: 1 }, L.uid()); hit.add(Object.keys(a).find((k) => a[k] === 34)); }
  assert.equal(hit.size, 3);
});

test('Salden, Zahlungen, Gelöschtes', () => {
  const g = group([
    exp({ amount: 9000 }),
    exp({ amount: 5000, mode: 'exact', paidBy: 'bene', parts: { anna: 2000, cleo: 3000 } }),
    exp({ amount: 99999, deleted: true }),
    { id: 'pay1', type: 'payment', amount: 3000, paidBy: 'cleo', to: 'anna', date: '2026-01-03', updatedAt: 1 },
  ]);
  assert.deepEqual(L.balances(g), { anna: 1000, bene: 2000, cleo: -3000 });
});

test('Ausgleich bringt alle auf null, mit höchstens n − 1 Zahlungen', () => {
  for (let i = 0; i < 500; i++) {
    const n = 2 + (i % 8), net = {};
    let s = 0;
    for (let k = 0; k < n - 1; k++) s += net['m' + k] = Math.floor(Math.random() * 20000 - 10000);
    net.last = -s;
    const pays = L.settlements(net);
    assert.ok(pays.length <= n - 1);
    for (const p of pays) { assert.ok(p.amount > 0); net[p.from] += p.amount; net[p.to] -= p.amount; }
    assert.ok(Object.values(net).every((v) => v === 0));
  }
});

test('Zusammenführen: beide Richtungen gleich, neuer gewinnt, Löschung bleibt', () => {
  const e = exp({ id: 'aaaa', amount: 100 });
  const a = group([{ ...e, amount: 200, updatedAt: 5 }, exp({ id: 'bbbb', amount: 1 })]);
  const b = group([{ ...e, deleted: true, updatedAt: 9 }, exp({ id: 'cccc', amount: 2 })]);
  const norm = (g) => ({ ...g, entries: [...g.entries].sort((x, y) => (x.id < y.id ? -1 : 1)) });
  assert.deepEqual(norm(L.mergeGroups(a, b)), norm(L.mergeGroups(b, a)));
  assert.equal(L.liveEntries(L.mergeGroups(a, b)).length, 2);
  assert.deepEqual(L.mergeGroups(a, a), a);
});

test('Link hin und zurück, Umlaute inklusive', async () => {
  const g = group([exp({ amount: 1234, title: 'Käsespätzle 🧀' })]);
  assert.deepEqual(await L.decodeGroup(await L.encodeGroup(g)), g);
});

test('Fremde Daten werden bereinigt', () => {
  const g = L.sanitizeGroup({ ...group([exp({ amount: -5 }), exp({ amount: 5, paidBy: 'fremd' }), exp({ amount: 100, mode: 'exact', parts: { anna: 99 } }), exp({ amount: 5, category: 'constructor' }), null]), theme: '"><script>', extra: 1 });
  assert.equal(g.entries.length, 1);
  assert.equal(g.entries[0].category, 'other');
  assert.equal(g.theme, 'quitte');
  assert.equal('extra' in g, false);
  assert.throws(() => L.sanitizeGroup({ id: '<img>', members: [], entries: [] }));
});

test('Kategorie erraten', () => {
  assert.equal(L.guessCategory('REWE Samstag'), 'groceries');
  assert.equal(L.guessCategory('Pizza'), 'food');
  assert.equal(L.guessCategory('xyz'), null);
});

test('Kategorien: eigene, umbenannt, ausgeblendet, gelöscht', () => {
  const rec = (key, o) => ({ ...L.categoryRecord(key, { name: 'N', icon: 'tag', ...o }), updatedAt: 1 });
  const g = { ...group([exp({ amount: 100, category: 'zkinder' }), exp({ amount: 50, category: 'zweg12' }), exp({ amount: 7, category: 'other' })]),
    extras: [rec('zkinder', { name: 'Kinder' }), { ...rec('zweg12'), deleted: true }, rec('food', { name: 'Futter' }), rec('fun', { hidden: true })] };
  assert.equal(L.categoryInfo(g, 'food').name, 'Futter');
  assert.equal(L.categoryInfo(g, 'zweg12').key, 'other');
  assert.deepEqual(L.categoryTotals(g), [['zkinder', 100], ['other', 57]]);
  assert.equal(L.guessFor(g, 'Schuhe für Kinder'), 'zkinder');
  assert.equal(L.guessFor(g, 'Kino'), 'other');
  assert.equal(L.allCategories(g).at(-1).key, 'other');
  const c = L.sanitizeGroup(g);
  assert.deepEqual(c.extras, g.extras);
  assert.equal(c.entries[0].category, 'zkinder');
  assert.equal(L.sanitizeGroup({ ...g, extras: [{ id: 'catfood', type: 'category', name: '', icon: 'x' }, { id: 'catboese', type: 'category', name: 'x' }] }).extras.length, 0);
});

test('Eingabezeitraum schließt beide Randtage ein', () => {
  const g = { ...group([]), extras: [{ id: 'period', type: 'period', from: '2026-08-01', to: '2026-08-14', updatedAt: 1 }] };
  assert.deepEqual(['2026-07-31', '2026-08-01', '2026-08-14', '2026-08-15'].map((d) => L.periodState(g, d)), ['early', 'open', 'open', 'over']);
  assert.equal(L.periodState(group([]), '2026-01-01'), 'open');
});

test('Suche', () => {
  const g = group([]), e = exp({ title: 'Käsefondue', amount: 123450, date: '2026-12-03', paidBy: 'bene' });
  for (const q of ['', 'kase', 'KÄSE bene', '1234,50', '1.234,50', 'dezember', '3.12.2026', 'trinken']) assert.equal(L.matches(g, e, q), true, q);
  for (const q of ['pizza', 'käse anna', 'märz']) assert.equal(L.matches(g, e, q), false, q);
});

test('Kontodaten: IBAN, PayPal, Bereinigung', () => {
  for (const s of ['DE89 3704 0044 0532 0130 00', 'at61 1904 3002 3457 3201', 'CH93-0076-2011-6238-5295-7']) assert.ok(L.parseIban(s), s);
  for (const s of ['', 'DE89 3704 0044 0532 0130 01', 'DE98 3704 0044 0532 0130 00', 'DE89 3704 0044 0532 0130', 'hallo']) assert.equal(L.parseIban(s), null, s);
  assert.equal(L.showIban('AT611904300234573201'), 'AT61 1904 3002 3457 3201');
  for (const s of ['MaxM', '@MaxM', 'https://paypal.me/MaxM', 'www.paypal.com/paypalme/MaxM/5EUR']) assert.equal(L.parsePaypal(s), 'MaxM', s);
  for (const s of ['', 'a@b.de', 'x y', 'https://evil.example/MaxM']) assert.equal(L.parsePaypal(s), null, s);
  const g = L.sanitizeGroup({ ...group([]), extras: [{ id: 'accanna', type: 'account', holder: 'A', iban: 'DE00', paypal: '../x', note: 'bar', updatedAt: 1 }] });
  assert.deepEqual(L.accountOf(g, 'anna'), { id: 'accanna', type: 'account', holder: 'A', iban: '', paypal: '', note: 'bar', updatedAt: 1 });
  assert.equal(L.accountOf(g, 'bene'), null);
});

test('Reihenfolge der Personen ist überall gleich', () => {
  const m = (id, pos) => ({ id, name: id, updatedAt: 1, ...(pos ? { pos } : {}) });
  const ids = (list) => L.sanitizeGroup({ ...group([]), members: list }).members.map((x) => x.id);
  assert.deepEqual(ids([m('aaaa', 3), m('bbbb', 1), m('cccc', 2)]), ['bbbb', 'cccc', 'aaaa']);
  assert.deepEqual(ids([m('dddd', 1), m('cccc'), m('bbbb')]), ['bbbb', 'cccc', 'dddd']);
  assert.deepEqual(L.mergeGroups({ ...group([]), members: [m('zzzz', 1)] }, { ...group([]), members: [m('aaaa', 2)] }).members.map((x) => x.id), ['zzzz', 'aaaa']);
});

test('Wer ist dran: größter Rückstand, Rechnung gleicht genau aus', () => {
  const g = group([exp({ amount: 9000 }), exp({ amount: 3000, paidBy: 'bene' })]);
  const r = L.nextPayer(g);
  assert.deepEqual(r, { behind: [{ id: 'cleo', amount: 4000 }, { id: 'bene', amount: 1000 }], tied: ['cleo'], ahead: [{ id: 'anna', amount: 5000 }], bill: 6000 });
  g.entries.push(exp({ amount: r.bill, paidBy: 'cleo' }));
  assert.equal(L.balances(g).cleo, 0);
  assert.deepEqual(L.nextPayer(group([])), { behind: [], tied: [], ahead: [], bill: 0 });
  assert.deepEqual(L.nextPayer(group([exp({ amount: 9000 })])).tied, ['bene', 'cleo']);
  assert.deepEqual(L.nextPayer(group([exp({ amount: 10001 })])).tied.length, 2, 'Rundungscent zählt nicht');
  const gone = { ...group([exp({ amount: 9000 })]), members: M.map((m) => (m.id === 'bene' ? { ...m, deleted: true } : m)) };
  assert.deepEqual(L.nextPayer(gone).behind.map((x) => x.id), ['cleo']);
});
