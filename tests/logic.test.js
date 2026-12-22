import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

const M = ['anna', 'bene', 'cleo'].map((id) => ({ id, name: id, updatedAt: 1 }));
const exp = (o) => ({ id: L.uid(), type: 'expense', title: 'x', category: 'food', date: '2026-01-02', paidBy: 'anna', mode: 'equal', parts: { anna: 1, bene: 1, cleo: 1 }, updatedAt: 1, ...o });
const group = (entries) => ({ id: 'grp1', name: 'Test', theme: 'quitte', currency: 'EUR', updatedAt: 1, members: M, entries });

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
